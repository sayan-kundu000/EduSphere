import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withTx } from '../../db/index.js';
import {
  assessmentAttempts,
  auditLogs,
  backgroundJobs,
  certificates,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  users,
} from '../../db/schema.js';
import { enqueueIdempotentJob, processPendingEmbeddedJobs } from '../../jobs/queue.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const adminRouter = Router();

const UpdateRoleSchema = z.object({
  role: z.enum(['learner', 'instructor', 'course_author', 'assessor', 'administrator']),
  isActive: z.boolean().optional(),
});

adminRouter.get('/users', authenticate, requireRoles('administrator'), async (_req, res, next) => {
  try {
    const db = await getDb();
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));

    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch(
  '/users/:id/role',
  authenticate,
  requireRoles('administrator'),
  validateBody(UpdateRoleSchema),
  async (req, res, next) => {
    try {
      const admin = req.user!;
      const updated = await withTx(async (tx) => {
        const [user] = await tx
          .update(users)
          .set({
            role: req.body.role,
            ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.id, getParam(req.params.id)))
          .returning({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            role: users.role,
            isActive: users.isActive,
          });

        if (!user) throw Errors.notFound('User not found.');

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: admin.id,
          actorRole: admin.role,
          action: 'admin.user_role_updated',
          resourceType: 'user',
          resourceId: user.id,
          requestId: req.requestId,
          detailsJson: { newRole: req.body.role, isActive: user.isActive },
        });
        return user;
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/audit-logs',
  authenticate,
  requireRoles('administrator', 'instructor'),
  async (_req, res, next) => {
    try {
      const db = await getDb();
      const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get('/jobs', authenticate, requireRoles('administrator'), async (_req, res, next) => {
  try {
    const db = await getDb();
    const rows = await db.select().from(backgroundJobs).orderBy(desc(backgroundJobs.createdAt)).limit(100);
    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/jobs/simulate-failure', authenticate, requireRoles('administrator'), async (_req, res, next) => {
  try {
    const key = `sim-fail-${Date.now()}`;
    const enq = await enqueueIdempotentJob(
      'simulate_transient_failure',
      key,
      { recovered: false, note: 'Intentional test job failure for recovery demo' },
      1
    );
    await processPendingEmbeddedJobs(10);
    const db = await getDb();
    const [job] = await db.select().from(backgroundJobs).where(eq(backgroundJobs.id, enq.jobId));
    res.json({ data: job });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/jobs/:id/retry', authenticate, requireRoles('administrator'), async (req, res, next) => {
  try {
    const db = await getDb();
    const [job] = await db.select().from(backgroundJobs).where(eq(backgroundJobs.id, getParam(req.params.id)));
    if (!job) return next(Errors.notFound('Background job not found.'));

    await db
      .update(backgroundJobs)
      .set({
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        nextRunAt: new Date(),
        payloadJson: { ...job.payloadJson, recovered: true },
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.id, job.id));

    await processPendingEmbeddedJobs(10);
    const [refreshed] = await db.select().from(backgroundJobs).where(eq(backgroundJobs.id, job.id));
    res.json({ data: refreshed });
  } catch (err) {
    next(err);
  }
});

adminRouter.get(
  '/analytics/overview',
  authenticate,
  requireRoles('administrator', 'instructor', 'course_author', 'assessor'),
  async (req, res, next) => {
    try {
      const db = await getDb();
      const allEnrollments = await db.select().from(enrollments);
      const allCourses = await db.select().from(courses);
      const allUsers = await db.select().from(users);
      const allLessons = await db.select().from(lessons);
      const allProgress = await db.select().from(lessonProgress);
      const allAttempts = await db.select().from(assessmentAttempts);
      const allCerts = await db.select().from(certificates);

      const courseMap = new Map(allCourses.map((c) => [c.id, c]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const liveRecords = allEnrollments.map((enr) => {
        const course = courseMap.get(enr.courseId);
        const learner = userMap.get(enr.userId);
        const totalLessons = Math.max(1, allLessons.filter((l) => l.courseId === enr.courseId).length);
        const userProg = allProgress.filter((p) => p.userId === enr.userId && p.courseId === enr.courseId);
        const completedLessons = userProg.filter((p) => p.status === 'completed').length;
        const latestActivity = userProg.reduce(
          (latest, p) => (p.lastAccessedAt > latest ? p.lastAccessedAt : latest),
          enr.enrolledAt
        );
        const daysInactive = Math.max(0, Math.floor((Date.now() - latestActivity.getTime()) / (24 * 60 * 60 * 1000)));
        const userAttempts = allAttempts.filter(
          (a) => a.userId === enr.userId && a.courseId === enr.courseId && a.submittedAt !== null
        );
        const avgScore =
          userAttempts.length > 0
            ? userAttempts.reduce((s, a) => s + a.scorePercent, 0) / userAttempts.length
            : 80;
        const hasCert = allCerts.some(
          (c) => c.userId === enr.userId && c.courseId === enr.courseId && c.status === 'issued'
        );

        return {
          learner_id: enr.userId,
          learner_name: learner?.fullName ?? 'Learner',
          course_id: enr.courseId,
          course_title: course?.title ?? 'Course',
          progress_percent: enr.progressPercent,
          avg_assessment_percent: Math.round(avgScore * 10) / 10,
          missed_deadlines: 0,
          days_since_last_activity: daysInactive,
          completed_lessons: completedLessons,
          total_lessons: totalLessons,
          certificate_issued: hasCert,
        };
      });

      const cohortPerf = await callAnalyticsService<{ records: typeof liveRecords }, Record<string, unknown>>(
        '/analytics/cohorts/performance',
        { records: liveRecords },
        'POST',
        { requestId: req.requestId }
      );

      const synthetic = await callAnalyticsService<undefined, Record<string, unknown>>(
        '/analytics/synthetic-cohort?size=24&seed=42',
        undefined,
        'GET',
        { requestId: req.requestId }
      );

      const atRisk =
        liveRecords.length > 0
          ? await callAnalyticsService<unknown, Record<string, unknown>>(
              '/analytics/cohorts/at-risk',
              { records: liveRecords, inactivity_threshold_days: 7, low_score_threshold: 70 },
              'POST',
              { requestId: req.requestId }
            )
          : synthetic.at_risk;

      res.json({
        data: {
          liveEnrollmentsCount: liveRecords.length,
          liveCohort: cohortPerf,
          liveAtRisk: atRisk,
          syntheticBenchmark: synthetic,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get('/backup/export', authenticate, requireRoles('administrator'), async (_req, res, next) => {
  try {
    const db = await getDb();
    const [courseRows, enrollRows, certRows] = await Promise.all([
      db.select().from(courses),
      db.select().from(enrollments),
      db.select().from(certificates),
    ]);
    res.json({
      data: {
        exportedAt: new Date().toISOString(),
        counts: {
          courses: courseRows.length,
          enrollments: enrollRows.length,
          certificates: certRows.length,
        },
        snapshot: { courses: courseRows, enrollments: enrollRows, certificates: certRows },
      },
    });
  } catch (err) {
    next(err);
  }
});
