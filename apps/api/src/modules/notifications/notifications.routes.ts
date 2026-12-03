import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { assessments, assignments, courses, enrollments, notifications } from '../../db/schema.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate } from '../../middleware/auth.js';

export const notificationsRouter = Router();

notificationsRouter.get('/', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.user!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/:id/read', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, getParam(req.params.id)), eq(notifications.userId, req.user!.id)))
      .returning();

    if (!updated) return next(Errors.notFound('Notification not found.'));
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

notificationsRouter.get('/calendar.ics', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const myEnrollments = await db
      .select({ courseId: enrollments.courseId, title: courses.title })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.userId, req.user!.id));

    const courseTitleMap = new Map(myEnrollments.map((e) => [e.courseId, e.title]));
    const allAssessments = await db.select().from(assessments);
    const allAssignments = await db.select().from(assignments);

    const events: string[] = [];
    for (const a of allAssessments) {
      if (a.dueAt && courseTitleMap.has(a.courseId)) {
        const dt = formatIcsDate(a.dueAt);
        events.push(
          [
            'BEGIN:VEVENT',
            `UID:assess-${a.id}@edusphere.local`,
            `DTSTAMP:${formatIcsDate(new Date())}`,
            `DTSTART:${dt}`,
            `DTEND:${dt}`,
            `SUMMARY:Assessment Due: ${a.title} (${courseTitleMap.get(a.courseId)})`,
            'END:VEVENT',
          ].join('\r\n')
        );
      }
    }

    for (const asg of allAssignments) {
      if (asg.dueAt && courseTitleMap.has(asg.courseId)) {
        const dt = formatIcsDate(asg.dueAt);
        events.push(
          [
            'BEGIN:VEVENT',
            `UID:assign-${asg.id}@edusphere.local`,
            `DTSTAMP:${formatIcsDate(new Date())}`,
            `DTSTART:${dt}`,
            `DTEND:${dt}`,
            `SUMMARY:Assignment Due: ${asg.title} (${courseTitleMap.get(asg.courseId)})`,
            'END:VEVENT',
          ].join('\r\n')
        );
      }
    }

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//EduSphere LMS//Calendar Sandbox//EN',
      ...events,
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="edusphere-deadlines.ics"');
    res.send(ics);
  } catch (err) {
    next(err);
  }
});
