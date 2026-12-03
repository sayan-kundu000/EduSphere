import type { ChildProcess } from 'node:child_process';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAnalyticsTestServer } from './testHarness.js';

let analyticsProc: ChildProcess;
let app: ReturnType<typeof import('../src/app.js').createApp>;
let SEED_IDS: typeof import('../src/db/seed.js').SEED_IDS;

describe('Assessment 15 – Incident Simulation, Concurrency & Failure-Path Regressions', () => {
  beforeAll(async () => {
    process.env.DATABASE_MODE = 'memory';
    process.env.REDIS_MODE = 'embedded';
    process.env.ANALYTICS_SERVICE_URL = 'http://127.0.0.1:18102';
    analyticsProc = await startAnalyticsTestServer(18102);

    const { createApp } = await import('../src/app.js');
    const { seedDatabase, SEED_IDS: ids } = await import('../src/db/seed.js');
    SEED_IDS = ids;
    await seedDatabase();
    app = createApp();
  });

  afterAll(async () => {
    const { closeDb } = await import('../src/db/index.js');
    await closeDb();
    if (analyticsProc) analyticsProc.kill();
  });

  it('INC-01 & INC-02: prevents duplicate concurrent attempts and isolates historical assessment versions', async () => {
    const authorLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'author@edusphere.dev',
      password: 'Password123!',
    });
    const authorToken = authorLogin.body.data.accessToken;

    const learnerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'learner2@edusphere.dev',
      password: 'Password123!',
    });
    const learnerToken = learnerLogin.body.data.accessToken;

    // Complete prerequisites for learner2 on cloud101
    for (const lid of [SEED_IDS.lessons.cloudL1, SEED_IDS.lessons.cloudL2, SEED_IDS.lessons.cloudL3]) {
      const r = await request(app)
        .post(`/api/v1/progress/lessons/${lid}/complete`)
        .set('Authorization', `Bearer ${learnerToken}`);
      expect(r.status).toBe(200);
    }

    // Create assessment with maxAttempts=1
    const assessRes = await request(app)
      .post('/api/v1/assessments')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        courseId: SEED_IDS.courses.cloud101,
        title: 'Concurrency Lock Quiz',
        maxAttempts: 1,
        passingScorePercent: 70,
        isRequiredForCertificate: false,
        questions: [
          {
            id: 'q1',
            prompt: 'Which lock prevents race?',
            question_type: 'single_choice',
            options: ['FOR UPDATE', 'None'],
            correct_answers: ['FOR UPDATE'],
            points: 10,
            partial_credit: false,
          },
        ],
      });
    expect(assessRes.status).toBe(201);
    const assessId = assessRes.body.data.assessment.id;

    // Fire 3 concurrent start requests simultaneously
    const results = await Promise.all([
      request(app).post(`/api/v1/assessments/${assessId}/attempts/start`).set('Authorization', `Bearer ${learnerToken}`).send({}),
      request(app).post(`/api/v1/assessments/${assessId}/attempts/start`).set('Authorization', `Bearer ${learnerToken}`).send({}),
      request(app).post(`/api/v1/assessments/${assessId}/attempts/start`).set('Authorization', `Bearer ${learnerToken}`).send({}),
    ]);

    const attemptIds = new Set(results.filter((r) => r.status < 300).map((r) => r.body.data.attempt.id));
    expect(attemptIds.size).toBe(1);
    const [attemptId] = [...attemptIds];

    // Author publishes v2 changing answer key AFTER learner2 started v1
    const v2 = await request(app)
      .post(`/api/v1/assessments/${assessId}/versions`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            id: 'q1',
            prompt: 'Which lock prevents race?',
            question_type: 'single_choice',
            options: ['FOR UPDATE', 'None'],
            correct_answers: ['None'],
            points: 10,
            partial_credit: false,
          },
        ],
      });
    expect(v2.status).toBe(201);

    // Learner2 submits v1 attempt -> graded accurately against v1 snapshot ('FOR UPDATE')
    const sub = await request(app)
      .post(`/api/v1/assessments/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ idempotencyKey: `idem-${attemptId}`, answers: { q1: 'FOR UPDATE' } });
    expect(sub.status).toBe(200);
    expect(sub.body.data.attempt.scorePercent).toBe(100);

    // Starting a 2nd attempt must fail with 409 ATTEMPT_LIMIT_EXCEEDED
    const secondStart = await request(app)
      .post(`/api/v1/assessments/${assessId}/attempts/start`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({});
    expect(secondStart.status).toBe(409);
    expect(secondStart.body.error.code).toBe('ATTEMPT_LIMIT_EXCEEDED');
  });

  it('INC-03 & INC-04: enforces monotonic lesson progress and HTTP 206 signed video range streaming', async () => {
    const learnerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'learner2@edusphere.dev',
      password: 'Password123!',
    });
    const token = learnerLogin.body.data.accessToken;

    // Heartbeat after completion must preserve completed status
    const hb = await request(app)
      .post(`/api/v1/progress/lessons/${SEED_IDS.lessons.cloudL1}/heartbeat`)
      .set('Authorization', `Bearer ${token}`)
      .send({ watchedSecondsDelta: 30 });
    expect(hb.status).toBe(200);
    expect(hb.body.data.status).toBe('completed');

    // Unsigned video access fails with 401
    const unauthStream = await request(app).get(`/api/v1/integrations/video/stream/${SEED_IDS.assets.sampleVideo}`);
    expect(unauthStream.status).toBe(401);

    // Signed playback token + HTTP 206 Range request succeeds
    const tokRes = await request(app)
      .post('/api/v1/integrations/video/playback-token')
      .set('Authorization', `Bearer ${token}`)
      .send({ lessonId: SEED_IDS.lessons.cloudL1 });
    expect(tokRes.status).toBe(200);

    const rangeRes = await request(app).get(tokRes.body.data.streamUrl).set('Range', 'bytes=0-15');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-15\//);
  });

  it('INC-05 & Failure Path: recovers failed background jobs and returns safe 503 when analytics dependency fails', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@edusphere.dev',
      password: 'Password123!',
    });
    const adminToken = adminLogin.body.data.accessToken;

    // Simulate failed job and recover via admin endpoint
    const failSim = await request(app)
      .post('/api/v1/admin/jobs/simulate-failure')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(failSim.status).toBe(200);
    expect(failSim.body.data.status).toBe('failed');

    const retry = await request(app)
      .post(`/api/v1/admin/jobs/${failSim.body.data.id}/retry`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(retry.status).toBe(200);
    expect(retry.body.data.status).toBe('completed');

    // Failure path: dependency outage returns safe 503 without stack traces
    const { env } = await import('../src/config/env.js');
    const prevUrl = env.ANALYTICS_SERVICE_URL;
    env.ANALYTICS_SERVICE_URL = 'http://127.0.0.1:19999';
    try {
      const outageRes = await request(app)
        .get('/api/v1/admin/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(outageRes.status).toBe(503);
      expect(outageRes.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
      expect(JSON.stringify(outageRes.body)).not.toContain('at ');
    } finally {
      env.ANALYTICS_SERVICE_URL = prevUrl;
    }
  });
});
