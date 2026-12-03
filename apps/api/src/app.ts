import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { renderPrometheusMetrics } from './config/metrics.js';
import { checkDbHealth } from './db/index.js';
import { mountApiDocs } from './docs/openapi.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { assessmentsRouter } from './modules/assessments/assessments.routes.js';
import { assignmentsRouter } from './modules/assignments/assignments.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { certificatesRouter } from './modules/certificates/certificates.routes.js';
import { coursesRouter } from './modules/courses/courses.routes.js';
import { enrollmentsRouter } from './modules/enrollments/enrollments.routes.js';
import { gradingRouter } from './modules/grading/grading.routes.js';
import { incidentsRouter } from './modules/incidents/incidents.routes.js';
import { integrationsRouter } from './modules/integrations/integrations.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { progressRouter } from './modules/progress/progress.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  const configuredOrigins = env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = configuredOrigins.some((pattern) => {
          if (pattern === origin) return true;
          if (pattern === 'https://*.vercel.app' && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
            return true;
          }
          if (pattern === 'https://*.up.railway.app' && /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i.test(origin)) {
            return true;
          }
          return false;
        });
        callback(null, allowed);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(requestContextMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'edusphere-api', timestamp: new Date().toISOString() });
  });

  app.get('/ready', async (_req, res) => {
    const dbOk = await checkDbHealth();
    let analyticsOk = false;
    try {
      const resp = await fetch(`${env.ANALYTICS_SERVICE_URL.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      analyticsOk = resp.ok;
    } catch {
      analyticsOk = false;
    }
    const statusCode = dbOk ? 200 : 503;
    res.status(statusCode).json({
      status: dbOk ? 'ready' : 'degraded',
      checks: { database: dbOk ? 'up' : 'down', analyticsService: analyticsOk ? 'up' : 'down' },
    });
  });

  app.get('/metrics', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.send(renderPrometheusMetrics());
  });

  mountApiDocs(app);

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/courses', coursesRouter);
  app.use('/api/v1/enrollments', enrollmentsRouter);
  app.use('/api/v1/progress', progressRouter);
  app.use('/api/v1/assessments', assessmentsRouter);
  app.use('/api/v1/assignments', assignmentsRouter);
  app.use('/api/v1/grading', gradingRouter);
  app.use('/api/v1/certificates', certificatesRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/integrations', integrationsRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/incidents', incidentsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  });

  app.use(errorHandler);
  return app;
}
