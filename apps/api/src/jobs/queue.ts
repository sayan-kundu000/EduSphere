import crypto from 'node:crypto';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { and, eq, lte, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { metricsState } from '../config/metrics.js';
import { getDb, withTx } from '../db/index.js';
import { auditLogs, backgroundJobs, notifications } from '../db/schema.js';

export type JobName =
  | 'send_notification_email'
  | 'prepare_certificate_artifact'
  | 'course_published_digest'
  | 'simulate_transient_failure';

let bullQueue: Queue | null = null;
let redisConn: Redis | null = null;

function getBullQueue(): Queue | null {
  if (env.REDIS_MODE !== 'redis') return null;
  if (!bullQueue) {
    redisConn = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    bullQueue = new Queue('edusphere-jobs', { connection: redisConn });
  }
  return bullQueue;
}

export async function enqueueIdempotentJob(
  jobName: JobName,
  idempotencyKey: string,
  payload: Record<string, unknown>,
  maxAttempts = 3
): Promise<{ jobId: string; deduplicated: boolean }> {
  const db = await getDb();
  const existing = await db
    .select({ id: backgroundJobs.id })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.idempotencyKey, idempotencyKey));

  if (existing.length > 0) {
    return { jobId: existing[0].id, deduplicated: true };
  }

  const jobId = crypto.randomUUID();
  await db
    .insert(backgroundJobs)
    .values({
      id: jobId,
      jobName,
      idempotencyKey,
      payloadJson: payload,
      status: 'pending',
      attempts: 0,
      maxAttempts,
    })
    .onConflictDoNothing({ target: backgroundJobs.idempotencyKey });

  metricsState.jobsEnqueuedTotal += 1;

  const q = getBullQueue();
  if (q) {
    await q.add(
      jobName,
      { dbJobId: jobId, ...payload },
      {
        jobId: idempotencyKey,
        attempts: maxAttempts,
        backoff: { type: 'exponential', delay: 1000 },
      }
    );
  }

  return { jobId, deduplicated: false };
}

export async function executeJobLogic(jobName: string, payload: Record<string, unknown>): Promise<void> {
  const db = await getDb();
  if (jobName === 'send_notification_email') {
    const userId = String(payload.userId || '');
    const title = String(payload.title || 'EduSphere Notification');
    const body = String(payload.body || '');
    if (userId) {
      await db.insert(notifications).values({
        id: crypto.randomUUID(),
        userId,
        channel: 'email_sandbox',
        title: `[Email Sandbox] ${title}`,
        body,
        deliveryStatus: 'delivered',
        metadataJson: { source: 'background_worker' },
      });
    }
    return;
  }

  if (jobName === 'prepare_certificate_artifact') {
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorId: payload.userId ? String(payload.userId) : null,
      actorRole: 'system',
      action: 'certificate.artifact_prepared',
      resourceType: 'certificate',
      resourceId: String(payload.verificationCode || 'unknown'),
      detailsJson: payload,
    });
    return;
  }

  if (jobName === 'course_published_digest') {
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorId: payload.actorId ? String(payload.actorId) : null,
      actorRole: 'system',
      action: 'course.digest_dispatched',
      resourceType: 'course',
      resourceId: String(payload.courseId || 'unknown'),
      detailsJson: payload,
    });
    return;
  }

  if (jobName === 'simulate_transient_failure') {
    if (!payload.recovered) {
      throw new Error('Simulated downstream webhook timeout (recoverable via admin retry).');
    }
  }
}

export async function processPendingEmbeddedJobs(limit = 10): Promise<number> {
  const now = new Date();
  const claimed = await withTx(async (tx) => {
    const rows = await tx
      .select()
      .from(backgroundJobs)
      .where(and(eq(backgroundJobs.status, 'pending'), lte(backgroundJobs.nextRunAt, now)))
      .limit(limit);

    for (const row of rows) {
      await tx
        .update(backgroundJobs)
        .set({ status: 'processing', attempts: row.attempts + 1, updatedAt: new Date() })
        .where(eq(backgroundJobs.id, row.id));
    }
    return rows;
  });

  for (const job of claimed) {
    try {
      await executeJobLogic(job.jobName, job.payloadJson);
      const db = await getDb();
      await db
        .update(backgroundJobs)
        .set({ status: 'completed', completedAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(backgroundJobs.id, job.id));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nextAttempt = job.attempts + 1;
      const exhausted = nextAttempt >= job.maxAttempts;
      if (exhausted) {
        metricsState.jobsFailedTotal += 1;
      }
      const backoffMs = Math.pow(2, nextAttempt) * 1000;
      const db = await getDb();
      await db
        .update(backgroundJobs)
        .set({
          status: exhausted ? 'failed' : 'pending',
          lastError: msg,
          nextRunAt: new Date(Date.now() + backoffMs),
          updatedAt: new Date(),
        })
        .where(eq(backgroundJobs.id, job.id));
      logger.warn('background_job_error', { jobId: job.id, jobName: job.jobName, exhausted, error: msg });
    }
  }

  return claimed.length;
}

export function startBullWorker(): Worker | null {
  if (env.REDIS_MODE !== 'redis') return null;
  const conn = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const worker = new Worker(
    'edusphere-jobs',
    async (job: Job) => {
      await executeJobLogic(job.name, job.data as Record<string, unknown>);
      const db = await getDb();
      if (job.data?.dbJobId) {
        await db
          .update(backgroundJobs)
          .set({ status: 'completed', completedAt: new Date(), updatedAt: new Date() })
          .where(eq(backgroundJobs.id, String(job.data.dbJobId)));
      }
    },
    { connection: conn }
  );
  worker.on('failed', async (job, err) => {
    metricsState.jobsFailedTotal += 1;
    if (job?.data?.dbJobId) {
      const db = await getDb();
      await db
        .update(backgroundJobs)
        .set({
          status: 'failed',
          attempts: sql`${backgroundJobs.attempts} + 1`,
          lastError: err.message,
          updatedAt: new Date(),
        })
        .where(eq(backgroundJobs.id, String(job.data.dbJobId)));
    }
  });
  return worker;
}

export async function closeQueueConnections(): Promise<void> {
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
  if (redisConn) {
    await redisConn.quit();
    redisConn = null;
  }
}
