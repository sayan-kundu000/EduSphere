import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { metricsState } from '../../config/metrics.js';
import { getDb, withTx } from '../../db/index.js';
import { certificates, courses, enrollments, notifications, paymentTransactions } from '../../db/schema.js';
import { enqueueIdempotentJob } from '../../jobs/queue.js';
import { Errors } from '../../lib/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const enrollmentsRouter = Router();

const EnrollSchema = z.object({
  courseId: z.string().uuid(),
});

const CheckoutSchema = z.object({
  courseId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(120),
});

const PaymentWebhookSchema = z.object({
  eventId: z.string().min(6).max(120),
  providerSessionId: z.string().min(6),
  status: z.enum(['paid', 'failed']),
});

export function signPaymentWebhookPayload(rawJson: string): string {
  return crypto.createHmac('sha256', env.PAYMENT_WEBHOOK_SECRET).update(rawJson).digest('hex');
}

enrollmentsRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const userId = req.user!.id;

    const rows = await db
      .select({
        enrollmentId: enrollments.id,
        status: enrollments.status,
        progressPercent: enrollments.progressPercent,
        enrolledAt: enrollments.enrolledAt,
        completedAt: enrollments.completedAt,
        courseId: courses.id,
        courseSlug: courses.slug,
        courseTitle: courses.title,
        courseSubtitle: courses.subtitle,
        courseCategory: courses.category,
        courseLevel: courses.level,
        passingScorePercent: courses.passingScorePercent,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.userId, userId));

    const userCerts = await db.select().from(certificates).where(eq(certificates.userId, userId));
    const certMap = new Map(userCerts.map((c) => [c.courseId, c]));

    res.json({
      data: rows.map((r) => ({
        ...r,
        certificate: certMap.get(r.courseId) || null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

enrollmentsRouter.post('/', authenticate, validateBody(EnrollSchema), async (req, res, next) => {
  try {
    const user = req.user!;
    const created = await withTx(async (tx) => {
      const [course] = await tx.select().from(courses).where(eq(courses.id, req.body.courseId));
      if (!course || course.status !== 'published') {
        throw Errors.notFound('Published course not found.');
      }

      if (course.priceCents > 0) {
        throw Errors.badRequest('This is a paid course. Use /api/v1/enrollments/checkout to complete payment sandbox.');
      }

      if (course.prerequisiteCourseId) {
        const [prereqEnroll] = await tx
          .select()
          .from(enrollments)
          .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, course.prerequisiteCourseId)));
        if (!prereqEnroll || prereqEnroll.progressPercent < 100) {
          throw Errors.prerequisiteLocked(
            'Prerequisite course must be completed before enrolling in this advanced course.',
            { prerequisiteCourseId: course.prerequisiteCourseId }
          );
        }
      }

      const existing = await tx
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, course.id)));
      if (existing.length > 0) {
        throw Errors.conflict('You are already enrolled in this course.', { enrollmentId: existing[0].id });
      }

      const [enrollment] = await tx
        .insert(enrollments)
        .values({
          id: crypto.randomUUID(),
          userId: user.id,
          courseId: course.id,
          status: 'active',
          progressPercent: 0,
        })
        .returning();

      await tx.insert(notifications).values({
        id: crypto.randomUUID(),
        userId: user.id,
        channel: 'in_app',
        title: `Enrolled in ${course.title}`,
        body: 'Your course workspace is ready. Start Lesson 1 to unlock the module path.',
      });

      return { enrollment, course };
    });

    metricsState.enrollmentsCreatedTotal += 1;
    await enqueueIdempotentJob('send_notification_email', `enroll-email-${created.enrollment.id}`, {
      userId: user.id,
      title: `Enrollment Confirmed: ${created.course.title}`,
      body: `You are now enrolled in ${created.course.title}.`,
    });

    res.status(201).json({ data: created.enrollment });
  } catch (err) {
    next(err);
  }
});

enrollmentsRouter.post('/checkout', authenticate, validateBody(CheckoutSchema), async (req, res, next) => {
  try {
    const user = req.user!;
    const session = await withTx(async (tx) => {
      const [existingTx] = await tx
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.idempotencyKey, req.body.idempotencyKey));
      if (existingTx) {
        return { transaction: existingTx, deduplicated: true };
      }

      const [course] = await tx.select().from(courses).where(eq(courses.id, req.body.courseId));
      if (!course || course.status !== 'published') {
        throw Errors.notFound('Published course not found.');
      }

      const [existingEnroll] = await tx
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, course.id)));
      if (existingEnroll && existingEnroll.status === 'active') {
        throw Errors.conflict('Already actively enrolled in this course.');
      }

      const sessionId = `sandbox_sess_${crypto.randomBytes(12).toString('hex')}`;
      const [transaction] = await tx
        .insert(paymentTransactions)
        .values({
          id: crypto.randomUUID(),
          userId: user.id,
          courseId: course.id,
          idempotencyKey: req.body.idempotencyKey,
          provider: 'sandbox_pay',
          providerSessionId: sessionId,
          amountCents: course.priceCents,
          currency: course.currency,
          status: 'pending',
        })
        .returning();

      return { transaction, deduplicated: false };
    });

    // Include a sandbox helper signature ONLY for test/sandbox verification flow.
    const sandboxConfirmBody = JSON.stringify({
      eventId: `evt_${session.transaction.id.slice(0, 12)}`,
      providerSessionId: session.transaction.providerSessionId,
      status: 'paid',
    });

    res.status(session.deduplicated ? 200 : 201).json({
      data: {
        ...session.transaction,
        deduplicated: session.deduplicated,
        sandboxWebhookDemo: {
          samplePayload: JSON.parse(sandboxConfirmBody),
          signatureHeader: signPaymentWebhookPayload(sandboxConfirmBody),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

enrollmentsRouter.post('/webhooks/payment', validateBody(PaymentWebhookSchema), async (req, res, next) => {
  try {
    const signature = req.header('X-Payment-Signature') || '';
    const canonical = JSON.stringify(req.body);
    const expected = signPaymentWebhookPayload(canonical);

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return next(Errors.unauthorized('Invalid payment webhook HMAC signature.'));
    }

    const result = await withTx(async (tx) => {
      const [replay] = await tx
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.webhookEventId, req.body.eventId));
      if (replay) {
        return { transaction: replay, replayIgnored: true };
      }

      const [payment] = await tx
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.providerSessionId, req.body.providerSessionId));
      if (!payment) {
        throw Errors.notFound('Payment session not found.');
      }

      let enrollmentId = payment.enrollmentId;
      if (req.body.status === 'paid') {
        const [existingEnroll] = await tx
          .select()
          .from(enrollments)
          .where(and(eq(enrollments.userId, payment.userId), eq(enrollments.courseId, payment.courseId)));

        if (existingEnroll) {
          enrollmentId = existingEnroll.id;
          await tx
            .update(enrollments)
            .set({ status: 'active' })
            .where(eq(enrollments.id, existingEnroll.id));
        } else {
          enrollmentId = crypto.randomUUID();
          await tx.insert(enrollments).values({
            id: enrollmentId,
            userId: payment.userId,
            courseId: payment.courseId,
            status: 'active',
            progressPercent: 0,
          });
        }

        await tx.insert(notifications).values({
          id: crypto.randomUUID(),
          userId: payment.userId,
          channel: 'in_app',
          title: 'Payment Verified & Course Unlocked',
          body: `Sandbox payment (${payment.providerSessionId}) succeeded and activated your enrollment.`,
        });
      }

      const [updated] = await tx
        .update(paymentTransactions)
        .set({
          status: req.body.status,
          webhookEventId: req.body.eventId,
          enrollmentId,
          updatedAt: new Date(),
        })
        .where(eq(paymentTransactions.id, payment.id))
        .returning();

      return { transaction: updated, replayIgnored: false };
    });

    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});
