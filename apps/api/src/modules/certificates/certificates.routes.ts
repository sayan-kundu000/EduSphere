import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { metricsState } from '../../config/metrics.js';
import { getDb, withTx } from '../../db/index.js';
import {
  assessmentAttempts,
  assessments,
  assignments,
  assignmentSubmissions,
  auditLogs,
  certificates,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  notifications,
  users,
} from '../../db/schema.js';
import { enqueueIdempotentJob } from '../../jobs/queue.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const certificatesRouter = Router();

const IssueCertificateSchema = z.object({
  courseId: z.string().uuid(),
});

const RevokeSchema = z.object({
  reason: z.string().min(5).max(500),
});

export async function evaluateCertificateEligibility(userId: string, courseId: string, requestId?: string) {
  const db = await getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (!user || !course) throw Errors.notFound('User or course not found.');

  const [enrollment] = await db
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId)));

  const reasons: string[] = [];
  if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
    reasons.push('No active course enrollment exists.');
  }

  // Recompute lesson completion directly from authoritative lesson_progress table (never trust cached flags blindly)
  const requiredLessons = await db
    .select()
    .from(lessons)
    .where(and(eq(lessons.courseId, courseId), eq(lessons.isRequired, true)));
  const completedRows = await db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.courseId, courseId), eq(lessonProgress.status, 'completed')));
  const completedLessonSet = new Set(completedRows.map((c) => c.lessonId));
  const completedCount = requiredLessons.filter((l) => completedLessonSet.has(l.id)).length;
  const completionPercent = requiredLessons.length > 0 ? Math.round((completedCount / requiredLessons.length) * 100) : 100;

  if (completionPercent < 100) {
    reasons.push(`Required lessons progress is ${completionPercent}% (100% required).`);
  }

  // Required assessments check
  const requiredAssessments = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.courseId, courseId), eq(assessments.isRequiredForCertificate, true)));
  const attemptRows = await db
    .select()
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.userId, userId), eq(assessmentAttempts.courseId, courseId)));

  const bestAssessmentScores: number[] = [];
  for (const a of requiredAssessments) {
    const matching = attemptRows.filter(
      (att) => att.assessmentId === a.id && ['auto_graded', 'graded', 're_evaluated'].includes(att.status)
    );
    const best = matching.reduce((max, att) => Math.max(max, att.scorePercent), 0);
    const anyPassed = matching.some((att) => att.passed);
    if (!anyPassed) {
      reasons.push(`Assessment "${a.title}" has no passing graded attempt.`);
    }
    bestAssessmentScores.push(best);
  }
  const avgAssessment =
    bestAssessmentScores.length > 0
      ? Math.round(bestAssessmentScores.reduce((s, v) => s + v, 0) / bestAssessmentScores.length)
      : 100;

  // Required assignments check
  const requiredAssignments = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.courseId, courseId), eq(assignments.isRequiredForCertificate, true)));
  const subRows = await db
    .select()
    .from(assignmentSubmissions)
    .where(and(eq(assignmentSubmissions.userId, userId), eq(assignmentSubmissions.courseId, courseId)));

  const bestAssignmentScores: number[] = [];
  for (const asg of requiredAssignments) {
    const gradedSubs = subRows.filter((s) => s.assignmentId === asg.id && s.status === 'graded');
    const best = gradedSubs.reduce((max, s) => Math.max(max, s.scorePercent ?? 0), 0);
    const anyPassed = gradedSubs.some((s) => s.passed);
    if (!anyPassed) {
      reasons.push(`Assignment "${asg.title}" has not been graded with a passing score.`);
    }
    bestAssignmentScores.push(best);
  }
  const avgAssignment =
    bestAssignmentScores.length > 0
      ? Math.round(bestAssignmentScores.reduce((s, v) => s + v, 0) / bestAssignmentScores.length)
      : 100;

  const prep = await callAnalyticsService<
    unknown,
    {
      eligible: boolean;
      reasons: string[];
      final_score_percent: number;
      verification_code: string | null;
      signature_hmac: string | null;
    }
  >(
    '/certificates/prepare',
    {
      user_id: user.id,
      learner_name: user.fullName,
      course_id: course.id,
      course_title: course.title,
      completion_percent: completionPercent,
      assessment_score_percent: avgAssessment,
      assignment_score_percent: avgAssignment,
      passing_threshold: course.passingScorePercent,
      signing_secret: env.CERTIFICATE_HMAC_SECRET,
    },
    'POST',
    { requestId }
  );

  const allReasons = [...reasons, ...prep.reasons.filter((r) => !reasons.includes(r))];
  return {
    eligible: allReasons.length === 0 && prep.eligible,
    reasons: allReasons,
    completionPercent,
    assessmentScorePercent: avgAssessment,
    assignmentScorePercent: avgAssignment,
    finalScorePercent: prep.final_score_percent,
    verificationCode: prep.verification_code,
    signatureHmac: prep.signature_hmac,
    user,
    course,
  };
}

certificatesRouter.get('/eligibility/:courseId', authenticate, async (req, res, next) => {
  try {
    const result = await evaluateCertificateEligibility(req.user!.id, getParam(req.params.courseId, 'courseId'), req.requestId);
    res.json({
      data: {
        eligible: result.eligible,
        reasons: result.reasons,
        completionPercent: result.completionPercent,
        assessmentScorePercent: result.assessmentScorePercent,
        assignmentScorePercent: result.assignmentScorePercent,
        finalScorePercent: result.finalScorePercent,
      },
    });
  } catch (err) {
    next(err);
  }
});

certificatesRouter.post('/issue', authenticate, validateBody(IssueCertificateSchema), async (req, res, next) => {
  try {
    // Note: intentionally ignores any client-supplied userId, score, or eligible flag!
    const user = req.user!;
    const db = await getDb();

    const [existing] = await db
      .select()
      .from(certificates)
      .where(and(eq(certificates.userId, user.id), eq(certificates.courseId, req.body.courseId)));

    if (existing) {
      if (existing.status === 'revoked') {
        return next(Errors.forbidden('Certificate for this course was revoked by an administrator.'));
      }
      res.json({ data: existing });
      return;
    }

    const evalResult = await evaluateCertificateEligibility(user.id, req.body.courseId, req.requestId);
    if (!evalResult.eligible || !evalResult.verificationCode || !evalResult.signatureHmac) {
      return next(
        Errors.certificateIneligible(
          'Server verification failed: certificate requirements are not yet satisfied.',
          evalResult.reasons
        )
      );
    }

    const issued = await withTx(async (tx) => {
      const [cert] = await tx
        .insert(certificates)
        .values({
          id: crypto.randomUUID(),
          userId: user.id,
          courseId: req.body.courseId,
          verificationCode: evalResult.verificationCode!,
          signatureHmac: evalResult.signatureHmac!,
          finalScorePercent: evalResult.finalScorePercent,
          status: 'issued',
        })
        .returning();

      await tx
        .update(enrollments)
        .set({ status: 'completed', progressPercent: 100, completedAt: new Date() })
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, req.body.courseId)));

      await tx.insert(notifications).values({
        id: crypto.randomUUID(),
        userId: user.id,
        channel: 'in_app',
        title: `Certificate Issued: ${evalResult.course.title}`,
        body: `Verification code: ${cert.verificationCode}`,
      });

      await tx.insert(auditLogs).values({
        id: crypto.randomUUID(),
        actorId: user.id,
        actorRole: user.role,
        action: 'certificate.issued',
        resourceType: 'certificate',
        resourceId: cert.id,
        requestId: req.requestId,
        detailsJson: { verificationCode: cert.verificationCode, finalScorePercent: cert.finalScorePercent },
      });

      return cert;
    });

    metricsState.certificatesIssuedTotal += 1;
    await enqueueIdempotentJob('prepare_certificate_artifact', `cert-art-${issued.id}`, {
      userId: user.id,
      verificationCode: issued.verificationCode,
      courseTitle: evalResult.course.title,
    });

    res.status(201).json({ data: issued });
  } catch (err) {
    next(err);
  }
});

certificatesRouter.get('/verify/:code', async (req, res, next) => {
  try {
    const db = await getDb();
    const [row] = await db
      .select({
        id: certificates.id,
        verificationCode: certificates.verificationCode,
        signatureHmac: certificates.signatureHmac,
        finalScorePercent: certificates.finalScorePercent,
        status: certificates.status,
        revocationReason: certificates.revocationReason,
        issuedAt: certificates.issuedAt,
        revokedAt: certificates.revokedAt,
        learnerName: users.fullName,
        courseTitle: courses.title,
        courseSlug: courses.slug,
        userId: certificates.userId,
        courseId: certificates.courseId,
      })
      .from(certificates)
      .innerJoin(users, eq(certificates.userId, users.id))
      .innerJoin(courses, eq(certificates.courseId, courses.id))
      .where(eq(certificates.verificationCode, getParam(req.params.code, 'code')));

    if (!row) return next(Errors.notFound('Certificate verification code not found.'));

    const canonical = `${row.userId}:${row.courseId}:${row.finalScorePercent}`;
    const expectedSig = crypto
      .createHmac('sha256', env.CERTIFICATE_HMAC_SECRET)
      .update(canonical)
      .digest('hex');
    const signatureValid = row.signatureHmac === expectedSig;

    res.json({
      data: {
        valid: row.status === 'issued' && signatureValid,
        signatureValid,
        status: row.status,
        revocationReason: row.revocationReason,
        verificationCode: row.verificationCode,
        learnerName: row.learnerName,
        courseTitle: row.courseTitle,
        finalScorePercent: row.finalScorePercent,
        issuedAt: row.issuedAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

certificatesRouter.post(
  '/:id/revoke',
  authenticate,
  requireRoles('administrator'),
  validateBody(RevokeSchema),
  async (req, res, next) => {
    try {
      const admin = req.user!;
      const revoked = await withTx(async (tx) => {
        const [cert] = await tx
          .update(certificates)
          .set({
            status: 'revoked',
            revocationReason: req.body.reason,
            revokedAt: new Date(),
          })
          .where(eq(certificates.id, getParam(req.params.id)))
          .returning();
        if (!cert) throw Errors.notFound('Certificate not found.');

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: admin.id,
          actorRole: admin.role,
          action: 'certificate.revoked',
          resourceType: 'certificate',
          resourceId: cert.id,
          requestId: req.requestId,
          detailsJson: { reason: req.body.reason },
        });
        return cert;
      });

      res.json({ data: revoked });
    } catch (err) {
      next(err);
    }
  }
);
