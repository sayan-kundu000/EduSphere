import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withTx } from '../../db/index.js';
import { courses, enrollments, lessonPrerequisites, lessonProgress, lessons, topics } from '../../db/schema.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const progressRouter = Router();

const HeartbeatSchema = z.object({
  watchedSecondsDelta: z.number().int().min(1).max(600),
});

export async function getOrderedCourseLessons(courseId: string) {
  const db = await getDb();
  const topicRows = await db.select().from(topics).where(eq(topics.courseId, courseId)).orderBy(asc(topics.position));
  const topicOrder = new Map(topicRows.map((t, i) => [t.id, i]));
  const lessonRows = await db.select().from(lessons).where(eq(lessons.courseId, courseId)).orderBy(asc(lessons.position));

  lessonRows.sort((a, b) => {
    const ta = topicOrder.get(a.topicId) ?? 9999;
    const tb = topicOrder.get(b.topicId) ?? 9999;
    if (ta !== tb) return ta - tb;
    return a.position - b.position;
  });
  return lessonRows;
}

export async function assertLessonUnlockedForUser(userId: string, role: string, lessonId: string) {
  const db = await getDb();
  const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
  if (!lesson) throw Errors.notFound('Lesson not found.');

  const [course] = await db.select().from(courses).where(eq(courses.id, lesson.courseId));
  if (!course) throw Errors.notFound('Course not found.');

  const isStaff = ['administrator', 'course_author', 'instructor', 'assessor'].includes(role);
  if (isStaff) {
    return { lesson, course, enrollment: null };
  }

  const [enrollment] = await db
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.userId, userId), eq(enrollments.courseId, course.id)));

  if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
    throw Errors.forbidden('Active enrollment is required to access or track progress for this lesson.');
  }

  const progressRows = await db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.courseId, course.id)));
  const completedSet = new Set(progressRows.filter((p) => p.status === 'completed').map((p) => p.lessonId));

  // Explicit prerequisite lessons check
  const explicitPrereqs = await db
    .select()
    .from(lessonPrerequisites)
    .where(eq(lessonPrerequisites.lessonId, lesson.id));

  for (const prereq of explicitPrereqs) {
    if (!completedSet.has(prereq.requiredLessonId)) {
      throw Errors.prerequisiteLocked('Prerequisite lesson must be completed before accessing this lesson.', {
        requiredLessonId: prereq.requiredLessonId,
      });
    }
  }

  // Sequential lock check across ordered course lessons
  if (course.sequentialLock) {
    const ordered = await getOrderedCourseLessons(course.id);
    const idx = ordered.findIndex((l) => l.id === lesson.id);
    if (idx > 0) {
      const prevLesson = ordered[idx - 1];
      if (prevLesson.isRequired && !completedSet.has(prevLesson.id)) {
        throw Errors.prerequisiteLocked(
          `Sequential unlock active: complete "${prevLesson.title}" before opening "${lesson.title}".`,
          { requiredLessonId: prevLesson.id }
        );
      }
    }
  }

  return { lesson, course, enrollment };
}

progressRouter.get('/courses/:courseId', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const userId = req.user!.id;
    const courseId = getParam(req.params.courseId, 'courseId');

    const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
    if (!course) return next(Errors.notFound('Course not found.'));

    const [enrollment] = await db
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId)));

    const orderedLessons = await getOrderedCourseLessons(courseId);
    const progressRows = await db
      .select()
      .from(lessonProgress)
      .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.courseId, courseId)));
    const progressMap = new Map(progressRows.map((p) => [p.lessonId, p]));
    const completedSet = new Set(progressRows.filter((p) => p.status === 'completed').map((p) => p.lessonId));

    const lessonIds = orderedLessons.map((l) => l.id);
    const allPrereqs =
      lessonIds.length > 0
        ? await db.select().from(lessonPrerequisites).where(inArray(lessonPrerequisites.lessonId, lessonIds))
        : [];
    const prereqMap = new Map<string, string[]>();
    for (const p of allPrereqs) {
      const list = prereqMap.get(p.lessonId) || [];
      list.push(p.requiredLessonId);
      prereqMap.set(p.lessonId, list);
    }

    const isStaff = ['administrator', 'course_author', 'instructor', 'assessor'].includes(req.user!.role);

    const lessonsWithState = orderedLessons.map((lesson, index) => {
      const lockReasons: string[] = [];
      if (!isStaff) {
        if (!enrollment || !['active', 'completed'].includes(enrollment.status)) {
          if (!lesson.isPreview) {
            lockReasons.push('Enroll in the course to unlock this lesson.');
          }
        } else {
          const explicit = prereqMap.get(lesson.id) || [];
          for (const reqId of explicit) {
            if (!completedSet.has(reqId)) {
              lockReasons.push('Complete required prerequisite lesson first.');
              break;
            }
          }
          if (course.sequentialLock && index > 0) {
            const prev = orderedLessons[index - 1];
            if (prev.isRequired && !completedSet.has(prev.id)) {
              lockReasons.push(`Complete "${prev.title}" first.`);
            }
          }
        }
      }
      const prog = progressMap.get(lesson.id);
      return {
        lessonId: lesson.id,
        title: lesson.title,
        lessonType: lesson.lessonType,
        status: prog?.status ?? 'not_started',
        watchedSeconds: prog?.watchedSeconds ?? 0,
        completedAt: prog?.completedAt ?? null,
        unlocked: lockReasons.length === 0,
        lockReasons,
      };
    });

    res.json({
      data: {
        courseId,
        enrollment: enrollment || null,
        lessons: lessonsWithState,
      },
    });
  } catch (err) {
    next(err);
  }
});

progressRouter.post(
  '/lessons/:lessonId/heartbeat',
  authenticate,
  validateBody(HeartbeatSchema),
  async (req, res, next) => {
    try {
      const user = req.user!;
      const { lesson } = await assertLessonUnlockedForUser(user.id, user.role, getParam(req.params.lessonId, 'lessonId'));

      const updated = await withTx(async (tx) => {
        const [existing] = await tx
          .select()
          .from(lessonProgress)
          .where(and(eq(lessonProgress.userId, user.id), eq(lessonProgress.lessonId, lesson.id)));

        if (!existing) {
          const [inserted] = await tx
            .insert(lessonProgress)
            .values({
              id: crypto.randomUUID(),
              userId: user.id,
              courseId: lesson.courseId,
              lessonId: lesson.id,
              watchedSeconds: req.body.watchedSecondsDelta,
              status: 'in_progress',
              lastAccessedAt: new Date(),
            })
            .returning();
          return inserted;
        }

        // Monotonic progress update: never regress completed status back to in_progress.
        const [row] = await tx
          .update(lessonProgress)
          .set({
            watchedSeconds: existing.watchedSeconds + req.body.watchedSecondsDelta,
            status: existing.status === 'completed' ? 'completed' : 'in_progress',
            lastAccessedAt: new Date(),
          })
          .where(eq(lessonProgress.id, existing.id))
          .returning();
        return row;
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

progressRouter.post('/lessons/:lessonId/complete', authenticate, async (req, res, next) => {
  try {
    const user = req.user!;
    const { lesson } = await assertLessonUnlockedForUser(user.id, user.role, getParam(req.params.lessonId, 'lessonId'));

    const result = await withTx(async (tx) => {
      const [existing] = await tx
        .select()
        .from(lessonProgress)
        .where(and(eq(lessonProgress.userId, user.id), eq(lessonProgress.lessonId, lesson.id)));

      if (!existing) {
        await tx.insert(lessonProgress).values({
          id: crypto.randomUUID(),
          userId: user.id,
          courseId: lesson.courseId,
          lessonId: lesson.id,
          watchedSeconds: lesson.durationSeconds,
          status: 'completed',
          completedAt: new Date(),
          lastAccessedAt: new Date(),
        });
      } else if (existing.status !== 'completed') {
        await tx
          .update(lessonProgress)
          .set({
            status: 'completed',
            watchedSeconds: Math.max(existing.watchedSeconds, lesson.durationSeconds),
            completedAt: new Date(),
            lastAccessedAt: new Date(),
          })
          .where(eq(lessonProgress.id, existing.id));
      }

      const requiredLessons = await tx
        .select()
        .from(lessons)
        .where(and(eq(lessons.courseId, lesson.courseId), eq(lessons.isRequired, true)));
      const completedRows = await tx
        .select()
        .from(lessonProgress)
        .where(
          and(
            eq(lessonProgress.userId, user.id),
            eq(lessonProgress.courseId, lesson.courseId),
            eq(lessonProgress.status, 'completed')
          )
        );
      const completedIds = new Set(completedRows.map((c) => c.lessonId));
      const requiredCompleted = requiredLessons.filter((l) => completedIds.has(l.id)).length;
      const progressPercent =
        requiredLessons.length > 0 ? Math.round((requiredCompleted / requiredLessons.length) * 100) : 100;

      const [updatedEnrollment] = await tx
        .update(enrollments)
        .set({
          progressPercent,
          status: progressPercent >= 100 ? 'completed' : 'active',
          completedAt: progressPercent >= 100 ? new Date() : null,
        })
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, lesson.courseId)))
        .returning();

      return {
        lessonId: lesson.id,
        progressPercent,
        enrollment: updatedEnrollment,
      };
    });

    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});
