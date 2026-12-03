import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withTx } from '../../db/index.js';
import {
  assessmentAttempts,
  assessments,
  assignments,
  assignmentSubmissions,
  auditLogs,
  courses,
  notifications,
  users,
} from '../../db/schema.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const gradingRouter = Router();

const GradeSubmissionSchema = z.object({
  scores: z
    .array(
      z.object({
        criterion_id: z.string().min(1),
        awarded_points: z.number().int().min(0).max(500),
        comment: z.string().max(1000).default(''),
      })
    )
    .min(1),
  feedback: z.string().min(2).max(4000),
});

const GradeAttemptManualSchema = z.object({
  scorePoints: z.number().int().min(0).max(5000),
  feedback: z.string().min(2).max(4000),
});

gradingRouter.get(
  '/queue',
  authenticate,
  requireRoles('assessor', 'instructor', 'administrator'),
  async (_req, res, next) => {
    try {
      const db = await getDb();
      const submissions = await db
        .select({
          id: assignmentSubmissions.id,
          assignmentId: assignmentSubmissions.assignmentId,
          assignmentTitle: assignments.title,
          courseId: assignmentSubmissions.courseId,
          courseTitle: courses.title,
          userId: assignmentSubmissions.userId,
          learnerName: users.fullName,
          learnerEmail: users.email,
          status: assignmentSubmissions.status,
          scorePercent: assignmentSubmissions.scorePercent,
          passed: assignmentSubmissions.passed,
          isLate: assignmentSubmissions.isLate,
          contentText: assignmentSubmissions.contentText,
          submissionUrl: assignmentSubmissions.submissionUrl,
          metadataJson: assignmentSubmissions.metadataJson,
          rubricJson: assignments.rubricJson,
          rubricScoresJson: assignmentSubmissions.rubricScoresJson,
          feedback: assignmentSubmissions.feedback,
          submittedAt: assignmentSubmissions.submittedAt,
        })
        .from(assignmentSubmissions)
        .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
        .innerJoin(courses, eq(assignmentSubmissions.courseId, courses.id))
        .innerJoin(users, eq(assignmentSubmissions.userId, users.id))
        .orderBy(desc(assignmentSubmissions.submittedAt));

      const pendingAttempts = await db
        .select({
          id: assessmentAttempts.id,
          assessmentId: assessmentAttempts.assessmentId,
          assessmentTitle: assessments.title,
          courseId: assessmentAttempts.courseId,
          userId: assessmentAttempts.userId,
          learnerName: users.fullName,
          status: assessmentAttempts.status,
          scorePoints: assessmentAttempts.scorePoints,
          maxPoints: assessmentAttempts.maxPoints,
          scorePercent: assessmentAttempts.scorePercent,
          answersJson: assessmentAttempts.answersJson,
          submittedAt: assessmentAttempts.submittedAt,
        })
        .from(assessmentAttempts)
        .innerJoin(assessments, eq(assessmentAttempts.assessmentId, assessments.id))
        .innerJoin(users, eq(assessmentAttempts.userId, users.id))
        .where(inArray(assessmentAttempts.status, ['pending_review', 'submitted']))
        .orderBy(desc(assessmentAttempts.submittedAt));

      res.json({ data: { submissions, pendingAttempts } });
    } catch (err) {
      next(err);
    }
  }
);

gradingRouter.post(
  '/submissions/:submissionId/grade',
  authenticate,
  requireRoles('assessor', 'instructor', 'administrator'),
  validateBody(GradeSubmissionSchema),
  async (req, res, next) => {
    try {
      const assessor = req.user!;
      const db = await getDb();
      const [submission] = await db
        .select()
        .from(assignmentSubmissions)
        .where(eq(assignmentSubmissions.id, getParam(req.params.submissionId, 'submissionId')));
      if (!submission) return next(Errors.notFound('Submission not found.'));

      const [assignment] = await db
        .select()
        .from(assignments)
        .where(eq(assignments.id, submission.assignmentId));
      if (!assignment) return next(Errors.notFound('Assignment not found.'));

      const aggregated = await callAnalyticsService<
        unknown,
        {
          total_awarded_points: number;
          total_max_points: number;
          weighted_percent: number;
          passed: boolean;
          criterion_results: unknown[];
        }
      >(
        '/grading/rubrics/aggregate',
        {
          assignment_id: assignment.id,
          submission_id: submission.id,
          passing_score_percent: assignment.passingScorePercent,
          criteria: assignment.rubricJson,
          scores: req.body.scores,
        },
        'POST',
        { requestId: req.requestId }
      );

      const graded = await withTx(async (tx) => {
        const [saved] = await tx
          .update(assignmentSubmissions)
          .set({
            status: 'graded',
            scorePoints: aggregated.total_awarded_points,
            scorePercent: aggregated.weighted_percent,
            passed: aggregated.passed,
            rubricScoresJson: aggregated.criterion_results,
            feedback: req.body.feedback,
            gradedBy: assessor.id,
            gradedAt: new Date(),
          })
          .where(eq(assignmentSubmissions.id, submission.id))
          .returning();

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: assessor.id,
          actorRole: assessor.role,
          action: 'grading.assignment_graded',
          resourceType: 'assignment_submission',
          resourceId: submission.id,
          requestId: req.requestId,
          detailsJson: {
            previousPercent: submission.scorePercent,
            newPercent: aggregated.weighted_percent,
            passed: aggregated.passed,
          },
        });

        await tx.insert(notifications).values({
          id: crypto.randomUUID(),
          userId: submission.userId,
          channel: 'in_app',
          title: `Assignment Graded: ${assignment.title}`,
          body: `Score: ${aggregated.weighted_percent}% (${aggregated.passed ? 'Passed' : 'Needs revision'}). Feedback: ${req.body.feedback}`,
        });

        return saved;
      });

      res.json({ data: graded });
    } catch (err) {
      next(err);
    }
  }
);

gradingRouter.post(
  '/attempts/:attemptId/grade',
  authenticate,
  requireRoles('assessor', 'instructor', 'administrator'),
  validateBody(GradeAttemptManualSchema),
  async (req, res, next) => {
    try {
      const assessor = req.user!;
      const db = await getDb();
      const [attempt] = await db
        .select()
        .from(assessmentAttempts)
        .where(eq(assessmentAttempts.id, getParam(req.params.attemptId, 'attemptId')));
      if (!attempt) return next(Errors.notFound('Attempt not found.'));

      const [assessment] = await db.select().from(assessments).where(eq(assessments.id, attempt.assessmentId));
      if (!assessment) return next(Errors.notFound('Assessment not found.'));

      if (req.body.scorePoints > attempt.maxPoints) {
        return next(Errors.badRequest(`scorePoints (${req.body.scorePoints}) cannot exceed maxPoints (${attempt.maxPoints}).`));
      }

      const scorePercent = attempt.maxPoints > 0 ? Math.round((req.body.scorePoints / attempt.maxPoints) * 100) : 0;
      const passed = scorePercent >= assessment.passingScorePercent;

      const updated = await withTx(async (tx) => {
        const [saved] = await tx
          .update(assessmentAttempts)
          .set({
            status: 'graded',
            scorePoints: req.body.scorePoints,
            scorePercent,
            passed,
            feedback: req.body.feedback,
            gradedBy: assessor.id,
            gradedAt: new Date(),
          })
          .where(eq(assessmentAttempts.id, attempt.id))
          .returning();

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: assessor.id,
          actorRole: assessor.role,
          action: 'grading.attempt_graded',
          resourceType: 'assessment_attempt',
          resourceId: attempt.id,
          requestId: req.requestId,
          detailsJson: { scorePercent, passed },
        });
        return saved;
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);
