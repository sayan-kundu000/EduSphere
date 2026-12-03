import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { metricsState } from '../../config/metrics.js';
import { getDb, withTx } from '../../db/index.js';
import {
  assessmentAttempts,
  assessments,
  assessmentVersions,
  auditLogs,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  notifications,
  type QuestionSnapshot,
} from '../../db/schema.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const assessmentsRouter = Router();

const QuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(3),
  question_type: z.enum(['single_choice', 'multi_choice', 'short_answer']),
  options: z.array(z.string()).default([]),
  correct_answers: z.array(z.string()).default([]),
  points: z.number().int().min(1).max(1000),
  partial_credit: z.boolean().default(false),
});

const CreateAssessmentSchema = z.object({
  courseId: z.string().uuid(),
  topicId: z.string().uuid().nullable().optional(),
  title: z.string().min(4).max(180),
  description: z.string().max(2000).default(''),
  maxAttempts: z.number().int().min(1).max(20).default(3),
  timeLimitMinutes: z.number().int().min(1).max(240).default(30),
  passingScorePercent: z.number().int().min(1).max(100).default(70),
  dueAt: z.string().datetime().nullable().optional(),
  isRequiredForCertificate: z.boolean().default(true),
  questions: z.array(QuestionSchema).min(1),
});

const PublishVersionSchema = z.object({
  questions: z.array(QuestionSchema).min(1),
});

const StartAttemptSchema = z.object({
  idempotencyKey: z.string().min(6).max(120).optional(),
});

const SubmitAttemptSchema = z.object({
  idempotencyKey: z.string().min(6).max(120),
  answers: z.record(z.union([z.string(), z.array(z.string())])),
});

const GradeResponseSchema = z.object({
  score_points: z.number(),
  max_points: z.number(),
  score_percent: z.number(),
  passed: z.boolean(),
  requires_manual_review: z.boolean(),
  grading_state: z.enum(['auto_graded', 'pending_review']),
  breakdown: z.array(z.unknown()),
});

function sanitizeQuestionsForLearner(questions: QuestionSnapshot[]) {
  return questions.map(({ correct_answers: _hidden, ...rest }) => rest);
}

assessmentsRouter.post(
  '/',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CreateAssessmentSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const created = await withTx(async (tx) => {
        const [course] = await tx.select().from(courses).where(eq(courses.id, req.body.courseId));
        if (!course) throw Errors.notFound('Course not found.');
        if (user.role !== 'administrator' && course.ownerId !== user.id && course.instructorId !== user.id) {
          throw Errors.forbidden('Not authorized to author assessments for this course.');
        }

        const assessmentId = crypto.randomUUID();
        const [assessment] = await tx
          .insert(assessments)
          .values({
            id: assessmentId,
            courseId: course.id,
            topicId: req.body.topicId ?? null,
            title: req.body.title,
            description: req.body.description,
            maxAttempts: req.body.maxAttempts,
            timeLimitMinutes: req.body.timeLimitMinutes,
            passingScorePercent: req.body.passingScorePercent,
            dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
            activeVersionNumber: 1,
            isRequiredForCertificate: req.body.isRequiredForCertificate,
            createdBy: user.id,
          })
          .returning();

        const totalPoints = (req.body.questions as QuestionSnapshot[]).reduce((s, q) => s + q.points, 0);
        const [version] = await tx
          .insert(assessmentVersions)
          .values({
            id: crypto.randomUUID(),
            assessmentId,
            versionNumber: 1,
            questionsSnapshot: req.body.questions,
            totalPoints,
            createdBy: user.id,
          })
          .returning();

        return { assessment, version };
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.post(
  '/:id/versions',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(PublishVersionSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const created = await withTx(async (tx) => {
        const [assessment] = await tx.select().from(assessments).where(eq(assessments.id, getParam(req.params.id)));
        if (!assessment) throw Errors.notFound('Assessment not found.');

        const [course] = await tx.select().from(courses).where(eq(courses.id, assessment.courseId));
        if (
          course &&
          user.role !== 'administrator' &&
          course.ownerId !== user.id &&
          course.instructorId !== user.id
        ) {
          throw Errors.forbidden('Not authorized to publish new versions for this assessment.');
        }

        const nextVersion = assessment.activeVersionNumber + 1;
        const totalPoints = (req.body.questions as QuestionSnapshot[]).reduce((s, q) => s + q.points, 0);
        const [version] = await tx
          .insert(assessmentVersions)
          .values({
            id: crypto.randomUUID(),
            assessmentId: assessment.id,
            versionNumber: nextVersion,
            questionsSnapshot: req.body.questions,
            totalPoints,
            createdBy: user.id,
          })
          .returning();

        await tx
          .update(assessments)
          .set({ activeVersionNumber: nextVersion })
          .where(eq(assessments.id, assessment.id));

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: user.id,
          actorRole: user.role,
          action: 'assessment.version_published',
          resourceType: 'assessment',
          resourceId: assessment.id,
          requestId: req.requestId,
          detailsJson: { versionNumber: nextVersion, totalPoints },
        });

        return version;
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.get('/:id', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const user = req.user!;
    const [assessment] = await db.select().from(assessments).where(eq(assessments.id, getParam(req.params.id)));
    if (!assessment) return next(Errors.notFound('Assessment not found.'));

    const isStaff = ['administrator', 'course_author', 'instructor', 'assessor'].includes(user.role);
    if (!isStaff) {
      const [enrollment] = await db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, assessment.courseId)));
      if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
        return next(Errors.forbidden('Active course enrollment required to view this assessment.'));
      }
    }

    const [version] = await db
      .select()
      .from(assessmentVersions)
      .where(
        and(
          eq(assessmentVersions.assessmentId, assessment.id),
          eq(assessmentVersions.versionNumber, assessment.activeVersionNumber)
        )
      );

    const attempts = await db
      .select()
      .from(assessmentAttempts)
      .where(and(eq(assessmentAttempts.assessmentId, assessment.id), eq(assessmentAttempts.userId, user.id)))
      .orderBy(desc(assessmentAttempts.attemptNumber));

    res.json({
      data: {
        assessment,
        activeVersion: version
          ? {
              ...version,
              questionsSnapshot: isStaff ? version.questionsSnapshot : sanitizeQuestionsForLearner(version.questionsSnapshot),
            }
          : null,
        attempts,
      },
    });
  } catch (err) {
    next(err);
  }
});

assessmentsRouter.post('/:id/attempts/start', authenticate, validateBody(StartAttemptSchema), async (req, res, next) => {
  try {
    const user = req.user!;
    const started = await withTx(async (tx) => {
      const [assessment] = await tx.select().from(assessments).where(eq(assessments.id, getParam(req.params.id)));
      if (!assessment) throw Errors.notFound('Assessment not found.');

      if (assessment.dueAt && new Date() > assessment.dueAt) {
        throw Errors.conflict('Assessment deadline has passed.');
      }

      // Row-level lock on enrollment prevents concurrent double-clicks from exceeding max_attempts!
      const lockedRows = await tx.execute(
        sql`SELECT id, status FROM enrollments WHERE user_id = ${user.id} AND course_id = ${assessment.courseId} FOR UPDATE`
      );
      const enrollmentRow = (lockedRows.rows ?? [])[0] as { id: string; status: string } | undefined;
      if (!enrollmentRow || !['active', 'completed'].includes(enrollmentRow.status)) {
        throw Errors.forbidden('Active course enrollment is required to start an assessment.');
      }

      const [course] = await tx.select().from(courses).where(eq(courses.id, assessment.courseId));
      if (course?.sequentialLock) {
        const requiredLessons = await tx
          .select()
          .from(lessons)
          .where(and(eq(lessons.courseId, course.id), eq(lessons.isRequired, true)));
        const completed = await tx
          .select()
          .from(lessonProgress)
          .where(
            and(
              eq(lessonProgress.userId, user.id),
              eq(lessonProgress.courseId, course.id),
              eq(lessonProgress.status, 'completed')
            )
          );
        const completedIds = new Set(completed.map((c) => c.lessonId));
        const incomplete = requiredLessons.filter((l) => !completedIds.has(l.id));
        if (incomplete.length > 0) {
          throw Errors.prerequisiteLocked(
            `Complete all required lessons (${incomplete.length} remaining) before starting this assessment.`
          );
        }
      }

      const existingAttempts = await tx
        .select()
        .from(assessmentAttempts)
        .where(and(eq(assessmentAttempts.assessmentId, assessment.id), eq(assessmentAttempts.userId, user.id)))
        .orderBy(desc(assessmentAttempts.attemptNumber));

      const activeAttempt = existingAttempts.find((a) => a.status === 'in_progress');
      if (activeAttempt) {
        return { attempt: activeAttempt, resumed: true };
      }

      if (existingAttempts.length >= assessment.maxAttempts) {
        throw Errors.attemptLimitExceeded(
          `Maximum attempts (${assessment.maxAttempts}) reached for this assessment.`
        );
      }

      const [version] = await tx
        .select()
        .from(assessmentVersions)
        .where(
          and(
            eq(assessmentVersions.assessmentId, assessment.id),
            eq(assessmentVersions.versionNumber, assessment.activeVersionNumber)
          )
        );
      if (!version) throw Errors.notFound('Active assessment version not found.');

      const nextNum = existingAttempts.length + 1;
      const [attempt] = await tx
        .insert(assessmentAttempts)
        .values({
          id: crypto.randomUUID(),
          assessmentId: assessment.id,
          assessmentVersionId: version.id,
          userId: user.id,
          courseId: assessment.courseId,
          attemptNumber: nextNum,
          idempotencyKey: req.body.idempotencyKey ?? null,
          status: 'in_progress',
          maxPoints: version.totalPoints,
        })
        .returning();

      return { attempt, resumed: false };
    });

    if (!started.resumed) {
      metricsState.attemptsStartedTotal += 1;
    }

    res.status(started.resumed ? 200 : 201).json({ data: started });
  } catch (err) {
    next(err);
  }
});

assessmentsRouter.post(
  '/attempts/:attemptId/submit',
  authenticate,
  validateBody(SubmitAttemptSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();

      // Idempotent replay check
      const [existingIdem] = await db
        .select()
        .from(assessmentAttempts)
        .where(eq(assessmentAttempts.idempotencyKey, req.body.idempotencyKey));
      if (existingIdem && existingIdem.userId === user.id && existingIdem.status !== 'in_progress') {
        res.json({ data: { attempt: existingIdem, deduplicated: true } });
        return;
      }

      const [attempt] = await db
        .select()
        .from(assessmentAttempts)
        .where(eq(assessmentAttempts.id, getParam(req.params.attemptId, 'attemptId')));
      if (!attempt) return next(Errors.notFound('Attempt not found.'));
      if (attempt.userId !== user.id) {
        return next(Errors.forbidden('You cannot submit another learner attempt.'));
      }
      if (attempt.status !== 'in_progress') {
        return next(Errors.conflict(`Attempt is already in state '${attempt.status}'.`));
      }

      const [assessment] = await db.select().from(assessments).where(eq(assessments.id, attempt.assessmentId));
      const [version] = await db
        .select()
        .from(assessmentVersions)
        .where(eq(assessmentVersions.id, attempt.assessmentVersionId));
      if (!assessment || !version) return next(Errors.notFound('Assessment version missing.'));

      // Check time limit window (allow 60s clock-skew grace)
      const elapsedMs = Date.now() - attempt.startedAt.getTime();
      if (elapsedMs > (assessment.timeLimitMinutes * 60 + 60) * 1000) {
        return next(Errors.conflict('Assessment attempt time limit expired.'));
      }

      // Deterministic server-side grading via Python FastAPI service using pinned version snapshot
      const rawGraded = await callAnalyticsService<unknown, unknown>(
        '/grading/assessments',
        {
          assessment_id: assessment.id,
          attempt_id: attempt.id,
          passing_score_percent: assessment.passingScorePercent,
          questions: version.questionsSnapshot,
          submitted_answers: req.body.answers,
        },
        'POST',
        { requestId: req.requestId }
      );
      const graded = GradeResponseSchema.parse(rawGraded);

      const updated = await withTx(async (tx) => {
        const [saved] = await tx
          .update(assessmentAttempts)
          .set({
            idempotencyKey: req.body.idempotencyKey,
            status: graded.grading_state,
            answersJson: req.body.answers,
            scorePoints: Math.round(graded.score_points),
            maxPoints: Math.round(graded.max_points),
            scorePercent: Math.round(graded.score_percent),
            passed: graded.passed,
            gradingBreakdownJson: graded.breakdown,
            submittedAt: new Date(),
            gradedAt: graded.grading_state === 'auto_graded' ? new Date() : null,
          })
          .where(and(eq(assessmentAttempts.id, attempt.id), eq(assessmentAttempts.status, 'in_progress')))
          .returning();

        await tx.insert(notifications).values({
          id: crypto.randomUUID(),
          userId: user.id,
          channel: 'in_app',
          title: `Assessment Submitted: ${assessment.title}`,
          body:
            graded.grading_state === 'auto_graded'
              ? `Score: ${graded.score_percent}% (${graded.passed ? 'Passed' : 'Did not meet passing score'}).`
              : 'Submitted for manual short-answer review by an assessor.',
        });

        return saved;
      });

      metricsState.attemptsSubmittedTotal += 1;
      res.json({ data: { attempt: updated, deduplicated: false } });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.post(
  '/attempts/:attemptId/reevaluate',
  authenticate,
  requireRoles('instructor', 'assessor', 'administrator'),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();
      const [attempt] = await db
        .select()
        .from(assessmentAttempts)
        .where(eq(assessmentAttempts.id, getParam(req.params.attemptId, 'attemptId')));
      if (!attempt) return next(Errors.notFound('Attempt not found.'));

      const [assessment] = await db.select().from(assessments).where(eq(assessments.id, attempt.assessmentId));
      if (!assessment) return next(Errors.notFound('Assessment not found.'));

      const [activeVer] = await db
        .select()
        .from(assessmentVersions)
        .where(
          and(
            eq(assessmentVersions.assessmentId, assessment.id),
            eq(assessmentVersions.versionNumber, assessment.activeVersionNumber)
          )
        );
      if (!activeVer) return next(Errors.notFound('Active assessment version not found.'));

      const rawGraded = await callAnalyticsService<unknown, unknown>(
        '/grading/assessments',
        {
          assessment_id: assessment.id,
          attempt_id: attempt.id,
          passing_score_percent: assessment.passingScorePercent,
          questions: activeVer.questionsSnapshot,
          submitted_answers: attempt.answersJson,
        },
        'POST',
        { requestId: req.requestId }
      );
      const graded = GradeResponseSchema.parse(rawGraded);

      const updated = await withTx(async (tx) => {
        const [saved] = await tx
          .update(assessmentAttempts)
          .set({
            assessmentVersionId: activeVer.id,
            status: 're_evaluated',
            scorePoints: Math.round(graded.score_points),
            maxPoints: Math.round(graded.max_points),
            scorePercent: Math.round(graded.score_percent),
            passed: graded.passed,
            gradingBreakdownJson: graded.breakdown,
            gradedBy: user.id,
            gradedAt: new Date(),
          })
          .where(eq(assessmentAttempts.id, attempt.id))
          .returning();

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: user.id,
          actorRole: user.role,
          action: 'assessment.attempt_reevaluated',
          resourceType: 'assessment_attempt',
          resourceId: attempt.id,
          requestId: req.requestId,
          detailsJson: {
            previousScorePercent: attempt.scorePercent,
            newScorePercent: Math.round(graded.score_percent),
          },
        });
        return saved;
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);
