import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDb } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { closeQueueConnections, processPendingEmbeddedJobs, startBullWorker } from './jobs/queue.js';

let timer: NodeJS.Timeout | null = null;

async function startWorker() {
  await runMigrations();
  if (env.REDIS_MODE === 'redis') {
    const worker = startBullWorker();
    logger.info('bullmq_worker_started', { redisUrl: env.REDIS_URL });
    const shutdown = async () => {
      if (worker) await worker.close();
      await closeQueueConnections();
      await closeDb();
      process.exit(0);
    };
    process.on('SIGINT', () => void shutdown());
    process.on('SIGTERM', () => void shutdown());
    return;
  }

  logger.info('embedded_worker_started');
  timer = setInterval(() => {
    processPendingEmbeddedJobs(20).catch((err) =>
      logger.error('worker_tick_error', { error: err instanceof Error ? err.message : String(err) })
    );
  }, 2000);

  const shutdown = async () => {
    if (timer) clearInterval(timer);
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

startWorker().catch((err) => {
  logger.error('worker_start_failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
