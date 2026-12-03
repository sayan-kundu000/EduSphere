import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDb } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { closeQueueConnections, processPendingEmbeddedJobs } from './jobs/queue.js';

let server: http.Server | null = null;
let jobTimer: NodeJS.Timeout | null = null;

async function runWithDbRetry(fn: () => Promise<void>): Promise<void> {
  const maxAttempts = env.DATABASE_MODE === 'postgres' ? 4 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fn();
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      logger.warn('db_bootstrap_retry', {
        attempt,
        maxAttempts,
        error: err instanceof Error ? err.message : String(err),
      });
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
}

async function bootstrap() {
  await runWithDbRetry(async () => {
    await runMigrations();
    if (env.NODE_ENV !== 'production' || env.SEED_ON_BOOT === 'true') {
      await seedDatabase();
    }
  });

  const listenPort = env.PORT ?? env.API_PORT;
  const app = createApp();
  server = app.listen(listenPort, '0.0.0.0', () => {
    logger.info('api_server_listening', { port: listenPort, dbMode: env.DATABASE_MODE, redisMode: env.REDIS_MODE });
  });

  if (env.REDIS_MODE === 'embedded') {
    jobTimer = setInterval(() => {
      processPendingEmbeddedJobs(10).catch((err) =>
        logger.error('embedded_job_tick_failed', { error: err instanceof Error ? err.message : String(err) })
      );
    }, 3000);
  }
}

async function shutdown(signal: string) {
  logger.info('api_shutdown_initiated', { signal });
  if (jobTimer) clearInterval(jobTimer);
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  await closeQueueConnections();
  await closeDb();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

bootstrap().catch((err) => {
  logger.error('api_bootstrap_failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
