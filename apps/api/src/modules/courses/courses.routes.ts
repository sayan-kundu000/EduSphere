import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withTx } from '../../db/index.js';
import {
  assessments,
  assessmentVersions,
  assignments,
  auditLogs,
  courses,
  courseVersions,
  lessonPrerequisites,
  lessons,
  topics,
  users,
} from '../../db/schema.js';
import { enqueueIdempotentJob } from '../../jobs/queue.js';
import { callAnalyticsService } from '../../lib/analyticsClient.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate, optionalAuthenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const coursesRouter = Router();

const CreateCourseSchema = z.object({
  title: z.string().min(4).max(160),
  slug: z
    .string()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
  subtitle: z.string().max(240).optional().default(''),
  description: z.string().min(10).max(4000),
  category: z.string().min(2).max(80),
  level: z.enum(['beginner', 'intermediate', 'advanced']).default('beginner'),
  priceCents: z.number().int().min(0).max(500000).default(0),
  passingScorePercent: z.number().int().min(1).max(100).default(70),
  prerequisiteCourseId: z.string().uuid().nullable().optional(),
  sequentialLock: z.boolean().default(true),
});

const UpdateCourseSchema = CreateCourseSchema.partial().extend({
  changeSummary: z.string().min(3).max(400).default('Course metadata updated'),
});

const CreateTopicSchema = z.object({
  title: z.string().min(3).max(160),
  summary: z.string().max(1000).default(''),
  position: z.number().int().min(1).optional(),
});

const CreateLessonSchema = z.object({
  topicId: z.string().uuid(),
  title: z.string().min(3).max(180),
  lessonType: z.enum(['video', 'reading', 'lab', 'quiz_gate']).default('reading'),
  contentMarkdown: z.string().max(30000).default(''),
  videoAssetId: z.string().uuid().nullable().optional(),
  attachmentAssetId: z.string().uuid().nullable().optional(),
  durationSeconds: z.number().int().min(0).max(36000).default(300),
  position: z.number().int().min(1).optional(),
  isRequired: z.boolean().default(true),
  isPreview: z.boolean().default(false),
  requiredLessonIds: z.array(z.string().uuid()).default([]),
});

const CsvImportBodySchema = z.object({
  assessmentId: z.string().uuid(),
  csvText: z.string().min(10),
});

function assertCourseOwnership(course: { ownerId: string; instructorId: string }, userId: string, role: string): void {
  if (role === 'administrator') return;
  if (course.ownerId === userId || course.instructorId === userId) return;
  throw Errors.forbidden('You do not own or instruct this course.');
}

coursesRouter.get('/', optionalAuthenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize || 12)));
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const level = typeof req.query.level === 'string' ? req.query.level.trim() : '';
    const includeDrafts =
      req.query.includeDrafts === 'true' &&
      req.user &&
      ['administrator', 'course_author', 'instructor'].includes(req.user.role);

    const conditions = [];
    if (!includeDrafts) {
      conditions.push(eq(courses.status, 'published'));
    }
    if (category) {
      conditions.push(eq(courses.category, category));
    }
    if (level) {
      conditions.push(eq(courses.level, level));
    }
    if (search) {
      conditions.push(or(ilike(courses.title, `%${search}%`), ilike(courses.description, `%${search}%`)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = await db
      .select({
        id: courses.id,
        slug: courses.slug,
        title: courses.title,
        subtitle: courses.subtitle,
        description: courses.description,
        category: courses.category,
        level: courses.level,
        priceCents: courses.priceCents,
        currency: courses.currency,
        passingScorePercent: courses.passingScorePercent,
        status: courses.status,
        currentVersion: courses.currentVersion,
        sequentialLock: courses.sequentialLock,
        prerequisiteCourseId: courses.prerequisiteCourseId,
        ownerId: courses.ownerId,
        instructorId: courses.instructorId,
        instructorName: users.fullName,
        createdAt: courses.createdAt,
      })
      .from(courses)
      .leftJoin(users, eq(courses.instructorId, users.id))
      .where(whereClause)
      .orderBy(asc(courses.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(courses)
      .where(whereClause);

    res.json({
      data: rows,
      pagination: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) },
    });
  } catch (err) {
    next(err);
  }
});

coursesRouter.get('/:idOrSlug', optionalAuthenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const idOrSlug = getParam(req.params.idOrSlug, 'idOrSlug');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    const [course] = await db
      .select()
      .from(courses)
      .where(isUuid ? eq(courses.id, idOrSlug) : eq(courses.slug, idOrSlug));

    if (!course) {
      return next(Errors.notFound('Course not found.'));
    }
    const isStaff = req.user && ['administrator', 'course_author', 'instructor', 'assessor'].includes(req.user.role);
    if (course.status !== 'published' && !isStaff) {
      return next(Errors.notFound('Course is not published.'));
    }

    const courseTopics = await db.select().from(topics).where(eq(topics.courseId, course.id)).orderBy(asc(topics.position));
    const courseLessons = await db
      .select()
      .from(lessons)
      .where(eq(lessons.courseId, course.id))
      .orderBy(asc(lessons.position));
    const prereqs = await db.select().from(lessonPrerequisites);
    const prereqMap = new Map<string, string[]>();
    for (const p of prereqs) {
      const list = prereqMap.get(p.lessonId) || [];
      list.push(p.requiredLessonId);
      prereqMap.set(p.lessonId, list);
    }

    const courseAssessments = await db.select().from(assessments).where(eq(assessments.courseId, course.id));
    const courseAssignments = await db.select().from(assignments).where(eq(assignments.courseId, course.id));
    const versions = await db
      .select()
      .from(courseVersions)
      .where(eq(courseVersions.courseId, course.id))
      .orderBy(desc(courseVersions.versionNumber));

    res.json({
      data: {
        ...course,
        topics: courseTopics.map((t) => ({
          ...t,
          lessons: courseLessons
            .filter((l) => l.topicId === t.id)
            .map((l) => ({
              ...l,
              requiredLessonIds: prereqMap.get(l.id) || [],
            })),
        })),
        assessments: courseAssessments,
        assignments: courseAssignments,
        versions,
      },
    });
  } catch (err) {
    next(err);
  }
});

coursesRouter.post(
  '/',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CreateCourseSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const courseId = crypto.randomUUID();
      const created = await withTx(async (tx) => {
        const [course] = await tx
          .insert(courses)
          .values({
            id: courseId,
            slug: req.body.slug,
            title: req.body.title,
            subtitle: req.body.subtitle,
            description: req.body.description,
            category: req.body.category,
            level: req.body.level,
            priceCents: req.body.priceCents,
            passingScorePercent: req.body.passingScorePercent,
            prerequisiteCourseId: req.body.prerequisiteCourseId ?? null,
            sequentialLock: req.body.sequentialLock,
            ownerId: user.id,
            instructorId: user.id,
            status: 'draft',
            currentVersion: 1,
          })
          .returning();

        await tx.insert(courseVersions).values({
          id: crypto.randomUUID(),
          courseId,
          versionNumber: 1,
          changeSummary: 'Course draft created',
          snapshotJson: course as unknown as Record<string, unknown>,
          createdBy: user.id,
        });

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: user.id,
          actorRole: user.role,
          action: 'course.create',
          resourceType: 'course',
          resourceId: courseId,
          requestId: req.requestId,
        });
        return course;
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  }
);

coursesRouter.patch(
  '/:id',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(UpdateCourseSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const updated = await withTx(async (tx) => {
        const [existing] = await tx.select().from(courses).where(eq(courses.id, getParam(req.params.id)));
        if (!existing) throw Errors.notFound('Course not found.');
        assertCourseOwnership(existing, user.id, user.role);

        const nextVersion = existing.currentVersion + 1;
        const { changeSummary, ...patchFields } = req.body;
        const [course] = await tx
          .update(courses)
          .set({
            ...patchFields,
            currentVersion: nextVersion,
            updatedAt: new Date(),
          })
          .where(eq(courses.id, existing.id))
          .returning();

        await tx.insert(courseVersions).values({
          id: crypto.randomUUID(),
          courseId: existing.id,
          versionNumber: nextVersion,
          changeSummary,
          snapshotJson: course as unknown as Record<string, unknown>,
          createdBy: user.id,
        });

        await tx.insert(auditLogs).values({
          id: crypto.randomUUID(),
          actorId: user.id,
          actorRole: user.role,
          action: 'course.update',
          resourceType: 'course',
          resourceId: existing.id,
          requestId: req.requestId,
          detailsJson: { version: nextVersion, changeSummary },
        });
        return course;
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

coursesRouter.post(
  '/:id/publish',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const published = await withTx(async (tx) => {
        const [existing] = await tx.select().from(courses).where(eq(courses.id, getParam(req.params.id)));
        if (!existing) throw Errors.notFound('Course not found.');
        assertCourseOwnership(existing, user.id, user.role);

        const nextVersion = existing.currentVersion + 1;
        const [course] = await tx
          .update(courses)
          .set({ status: 'published', currentVersion: nextVersion, updatedAt: new Date() })
          .where(eq(courses.id, existing.id))
          .returning();

        await tx.insert(courseVersions).values({
          id: crypto.randomUUID(),
          courseId: existing.id,
          versionNumber: nextVersion,
          changeSummary: 'Published course to learner catalog',
          snapshotJson: course as unknown as Record<string, unknown>,
          createdBy: user.id,
        });
        return course;
      });

      await enqueueIdempotentJob('course_published_digest', `publish-${published.id}-v${published.currentVersion}`, {
        courseId: published.id,
        actorId: user.id,
        version: published.currentVersion,
      });

      res.json({ data: published });
    } catch (err) {
      next(err);
    }
  }
);

coursesRouter.post(
  '/:id/topics',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CreateTopicSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();
      const [course] = await db.select().from(courses).where(eq(courses.id, getParam(req.params.id)));
      if (!course) return next(Errors.notFound('Course not found.'));
      assertCourseOwnership(course, user.id, user.role);

      const existingTopics = await db.select().from(topics).where(eq(topics.courseId, course.id));
      const position = req.body.position ?? existingTopics.length + 1;

      const [topic] = await db
        .insert(topics)
        .values({
          id: crypto.randomUUID(),
          courseId: course.id,
          title: req.body.title,
          summary: req.body.summary,
          position,
        })
        .returning();

      res.status(201).json({ data: topic });
    } catch (err) {
      next(err);
    }
  }
);

coursesRouter.post(
  '/:id/lessons',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CreateLessonSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const lesson = await withTx(async (tx) => {
        const [course] = await tx.select().from(courses).where(eq(courses.id, getParam(req.params.id)));
        if (!course) throw Errors.notFound('Course not found.');
        assertCourseOwnership(course, user.id, user.role);

        const [topic] = await tx
          .select()
          .from(topics)
          .where(and(eq(topics.id, req.body.topicId), eq(topics.courseId, course.id)));
        if (!topic) throw Errors.badRequest('Topic does not belong to this course.');

        const existingLessons = await tx.select().from(lessons).where(eq(lessons.topicId, topic.id));
        const position = req.body.position ?? existingLessons.length + 1;
        const lessonId = crypto.randomUUID();

        const [created] = await tx
          .insert(lessons)
          .values({
            id: lessonId,
            topicId: topic.id,
            courseId: course.id,
            title: req.body.title,
            lessonType: req.body.lessonType,
            contentMarkdown: req.body.contentMarkdown,
            videoAssetId: req.body.videoAssetId ?? null,
            attachmentAssetId: req.body.attachmentAssetId ?? null,
            durationSeconds: req.body.durationSeconds,
            position,
            isRequired: req.body.isRequired,
            isPreview: req.body.isPreview,
          })
          .returning();

        for (const reqId of req.body.requiredLessonIds as string[]) {
          await tx.insert(lessonPrerequisites).values({
            id: crypto.randomUUID(),
            lessonId,
            requiredLessonId: reqId,
          });
        }
        return created;
      });

      res.status(201).json({ data: lesson });
    } catch (err) {
      next(err);
    }
  }
);

coursesRouter.post(
  '/:id/import-questions-csv',
  authenticate,
  requireRoles('course_author', 'instructor', 'administrator'),
  validateBody(CsvImportBodySchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const db = await getDb();
      const [course] = await db.select().from(courses).where(eq(courses.id, getParam(req.params.id)));
      if (!course) return next(Errors.notFound('Course not found.'));
      assertCourseOwnership(course, user.id, user.role);

      const parsed = await callAnalyticsService<
        { csv_text: string },
        {
          total_rows: number;
          valid_count: number;
          error_count: number;
          valid_questions: Array<{
            prompt: string;
            question_type: 'single_choice' | 'multi_choice' | 'short_answer';
            options: string[];
            correct_answers: string[];
            points: number;
            partial_credit: boolean;
          }>;
          errors: Array<{ line: number; errors: string[] }>;
        }
      >('/content/csv/import-questions', { csv_text: req.body.csvText }, 'POST', { requestId: req.requestId });

      if (parsed.valid_count === 0) {
        return next(Errors.badRequest('CSV contained zero valid questions.', parsed.errors));
      }

      const [assessment] = await db
        .select()
        .from(assessments)
        .where(and(eq(assessments.id, req.body.assessmentId), eq(assessments.courseId, course.id)));
      if (!assessment) return next(Errors.notFound('Assessment not found in this course.'));

      const nextVer = assessment.activeVersionNumber + 1;
      const questions = parsed.valid_questions.map((q) => ({
        id: `q-${crypto.randomUUID().slice(0, 8)}`,
        ...q,
      }));
      const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);

      await withTx(async (tx) => {
        await tx.insert(assessmentVersions).values({
          id: crypto.randomUUID(),
          assessmentId: assessment.id,
          versionNumber: nextVer,
          questionsSnapshot: questions,
          totalPoints,
          createdBy: user.id,
        });
        await tx
          .update(assessments)
          .set({ activeVersionNumber: nextVer })
          .where(eq(assessments.id, assessment.id));
      });

      res.json({
        data: {
          assessmentId: assessment.id,
          newVersionNumber: nextVer,
          importedCount: parsed.valid_count,
          errorCount: parsed.error_count,
          errors: parsed.errors,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
