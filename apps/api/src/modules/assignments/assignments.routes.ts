import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withTx } from '../../db/index.js';
import {
  assignments,
  assignmentSubmissions,
  courses,
  enrollments,
  mediaAssets,
  notifications,
} from '../../db/schema.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const assignmentsRouter = Router();

const CreateAssignmentSchema = z.object({
  courseId: z.string().uuid(),
  topicId: z.string().uuid().nullable().optional(),
  title: z.string().min(4).max(180),
  instructions: z.string().min(10).max(8000),
  maxPoints: z.number().int().min(1).max(1000).default(100),
  passingScorePercent: z.number().int().min(1).max(100).default(70),
  dueAt: z.string().datetime().nullable().optional(),
  allowLate: z.boolean().default(true),
  isRequiredForCertificate: z.boolean().default(true),
  rubric: z
    .array(
      z.object({
        criterion_id: z.string().min(1),
        title: z.string().min(2),
        description: z.string().default(''),
        max_points: z.number().int().min(1).max(500),
        weight: z.number().positive().default(1.0),
      })
    )
    .min(1),
});

const SubmitAssignmentSchema = z.object({
  idempotencyKey: z.string().min(6).max(120),
  contentText: z.string().max(25000).default(''),
  submissionUrl: z.string().url().nullable().optional(),
  attachmentAssetId: z.string().uuid().nullable().optional(),
});

assignmentsRouter.post(
  '/',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CreateAssignmentSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();
      const [course] = await db.select().from(courses).where(eq(courses.id, req.body.courseId));
      if (!course) return next(Errors.notFound('Course not found.'));
      if (user.role !== 'administrator' && course.ownerId !== user.id && course.instructorId !== user.id) {
        return next(Errors.forbidden('Not authorized to create assignments for this course.'));
      }

      const [created] = await db
        .insert(assignments)
        .values({
          id: crypto.randomUUID(),
          courseId: course.id,
          topicId: req.body.topicId ?? null,
          title: req.body.title,
          instructions: req.body.instructions,
          maxPoints: req.body.maxPoints,
          passingScorePercent: req.body.passingScorePercent,
          dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
          allowLate: req.body.allowLate,
          rubricJson: req.body.rubric,
          isRequiredForCertificate: req.body.isRequiredForCertificate,
          createdBy: user.id,
        })
        .returning();

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  }
);

assignmentsRouter.get('/:id', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const user = req.user!;
    const [assignment] = await db.select().from(assignments).where(eq(assignments.id, getParam(req.params.id)));
    if (!assignment) return next(Errors.notFound('Assignment not found.'));

    const isStaff = ['administrator', 'course_author', 'instructor', 'assessor'].includes(user.role);
    if (!isStaff) {
      const [enrollment] = await db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, assignment.courseId)));
      if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
        return next(Errors.forbidden('Active enrollment required to view this assignment.'));
      }
    }

    const submissions = await db
      .select()
      .from(assignmentSubmissions)
      .where(and(eq(assignmentSubmissions.assignmentId, assignment.id), eq(assignmentSubmissions.userId, user.id)))
      .orderBy(desc(assignmentSubmissions.submissionNumber));

    res.json({ data: { assignment, mySubmissions: submissions } });
  } catch (err) {
    next(err);
  }
});

assignmentsRouter.post(
  '/:id/submissions',
  authenticate,
  validateBody(SubmitAssignmentSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();

      // Idempotent duplicate check
      const [existingIdem] = await db
        .select()
        .from(assignmentSubmissions)
        .where(eq(assignmentSubmissions.idempotencyKey, req.body.idempotencyKey));
      if (existingIdem) {
        if (existingIdem.userId !== user.id) {
          return next(Errors.conflict('Idempotency key belongs to another submission.'));
        }
        res.json({ data: { submission: existingIdem, deduplicated: true } });
        return;
      }

      const [assignment] = await db.select().from(assignments).where(eq(assignments.id, getParam(req.params.id)));
      if (!assignment) return next(Errors.notFound('Assignment not found.'));

      const [enrollment] = await db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, assignment.courseId)));
      if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
        return next(Errors.forbidden('Active enrollment required to submit assignments.'));
      }

      if (!req.body.contentText.trim() && !req.body.submissionUrl && !req.body.attachmentAssetId) {
        return next(Errors.badRequest('Provide submission text, URL, or file attachment.'));
      }

      const now = new Date();
      if (assignment.dueAt && now > assignment.dueAt && !assignment.allowLate) {
        return next(Errors.conflict('Submission deadline has passed and late submissions are disabled.'));
      }

      let attachmentMeta: { originalName?: string; mimeType?: string; sizeBytes?: number } = {};
      if (req.body.attachmentAssetId) {
        const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.body.attachmentAssetId));
        if (!asset || asset.ownerId !== user.id) {
          return next(Errors.forbidden('Referenced attachment asset does not belong to you.'));
        }
        attachmentMeta = {
          originalName: asset.originalName,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
        };
      }

      const submissionId = crypto.randomUUID();
      const metadata = await callAnalyticsService<unknown, Record<string, unknown>>(
        '/content/assignments/metadata',
        {
          submission_id: submissionId,
          content_text: req.body.contentText,
          submission_url: req.body.submissionUrl ?? null,
          attachment_name: attachmentMeta.originalName ?? null,
          attachment_mime: attachmentMeta.mimeType ?? null,
          attachment_size_bytes: attachmentMeta.sizeBytes ?? null,
          submitted_at: now.toISOString(),
          due_at: assignment.dueAt ? assignment.dueAt.toISOString() : null,
        },
        'POST',
        { requestId: req.requestId }
      );

      const saved = await withTx(async (tx) => {
        const prior = await tx
          .select()
          .from(assignmentSubmissions)
          .where(and(eq(assignmentSubmissions.assignmentId, assignment.id), eq(assignmentSubmissions.userId, user.id)));

        const [submission] = await tx
          .insert(assignmentSubmissions)
          .values({
            id: submissionId,
            assignmentId: assignment.id,
            courseId: assignment.courseId,
            userId: user.id,
            submissionNumber: prior.length + 1,
            idempotencyKey: req.body.idempotencyKey,
            contentText: req.body.contentText,
            submissionUrl: req.body.submissionUrl ?? null,
            attachmentAssetId: req.body.attachmentAssetId ?? null,
            metadataJson: metadata,
            isLate: Boolean(metadata.is_late),
            status: 'submitted',
          })
          .returning();

        await tx.insert(notifications).values({
          id: crypto.randomUUID(),
          userId: user.id,
          channel: 'in_app',
          title: `Assignment Submitted: ${assignment.title}`,
          body: 'Your submission was recorded and queued for assessor rubric grading.',
        });

        return submission;
      });

      res.status(201).json({ data: { submission: saved, deduplicated: false } });
    } catch (err) {
      next(err);
    }
  }
);
