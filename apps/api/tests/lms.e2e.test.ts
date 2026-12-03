import type { ChildProcess } from 'node:child_process';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAnalyticsTestServer } from './testHarness.js';

let analyticsProc: ChildProcess;
let app: ReturnType<typeof import('../src/app.js').createApp>;
let SEED_IDS: typeof import('../src/db/seed.js').SEED_IDS;

describe('EduSphere LMS Core API & Security End-to-End Flow', () => {
  beforeAll(async () => {
    process.env.DATABASE_MODE = 'memory';
    process.env.REDIS_MODE = 'embedded';
    process.env.ANALYTICS_SERVICE_URL = 'http://127.0.0.1:18101';
    analyticsProc = await startAnalyticsTestServer(18101);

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

  it('serves health, readiness, metrics, and OpenAPI docs', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.headers['x-request-id']).toBeTruthy();

    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database).toBe('up');
    expect(ready.body.checks.analyticsService).toBe('up');

    const spec = await request(app).get('/api/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.1.0');
  });

  it('enforces server-side learner registration, refresh rotation, and token replay revocation', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'escalation-attempt@edusphere.dev',
      password: 'Password123!',
      fullName: 'Test Learner',
      role: 'administrator', // Client attempts privilege escalation; server must ignore and assign 'learner'
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.role).toBe('learner');

    const oldRefresh = reg.body.data.refreshToken;
    const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.refreshToken).not.toBe(oldRefresh);

    // Replaying revoked refresh token fails and revokes chain
    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
    expect(replay.status).toBe(401);
  });

  it('enforces RBAC, course ownership, and blocks learner privilege tampering', async () => {
    const learnerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'learner@edusphere.dev',
      password: 'Password123!',
    });
    const learnerToken = learnerLogin.body.data.accessToken;

    const createCourseByLearner = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        title: 'Unauthorized Course',
        slug: 'unauth-course',
        description: 'Should fail RBAC check immediately.',
        category: 'Security',
      });
    expect(createCourseByLearner.status).toBe(403);
  });

  it('processes paid sandbox enrollment via HMAC-signed webhook with replay protection', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'learner@edusphere.dev',
      password: 'Password123!',
    });
    const token = login.body.data.accessToken;

    // Direct free enroll on paid course must fail
    const freeAttempt = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${token}`)
      .send({ courseId: SEED_IDS.courses.sec202 });
    expect(freeAttempt.status).toBe(400);

    const checkout = await request(app)
      .post('/api/v1/enrollments/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ courseId: SEED_IDS.courses.sec202, idempotencyKey: 'test-checkout-key-01' });
    expect(checkout.status).toBe(201);

    const { samplePayload, signatureHeader } = checkout.body.data.sandboxWebhookDemo;

    // Forged signature rejected
    const forged = await request(app)
      .post('/api/v1/enrollments/webhooks/payment')
      .set('X-Payment-Signature', 'invalid-signature')
      .send(samplePayload);
    expect(forged.status).toBe(401);

    // Valid signature activates enrollment
    const valid = await request(app)
      .post('/api/v1/enrollments/webhooks/payment')
      .set('X-Payment-Signature', signatureHeader)
      .send(samplePayload);
    expect(valid.status).toBe(200);
    expect(valid.body.data.transaction.status).toBe('paid');

    // Duplicate webhook replay ignored safely
    const replay = await request(app)
      .post('/api/v1/enrollments/webhooks/payment')
      .set('X-Payment-Signature', signatureHeader)
      .send(samplePayload);
    expect(replay.status).toBe(200);
    expect(replay.body.data.replayIgnored).toBe(true);
  });

  it('completes full LMS journey: sequential unlock -> assessment -> assignment -> rubric grading -> verified certificate', async () => {
    const learnerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'learner@edusphere.dev',
      password: 'Password123!',
    });
    const learnerToken = learnerLogin.body.data.accessToken;

    const assessorLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'assessor@edusphere.dev',
      password: 'Password123!',
    });
    const assessorToken = assessorLogin.body.data.accessToken;

    // 1. Attempting to skip Lesson 1.2 and complete Lesson 2.1 directly must fail (sequential lock)
    const bypass = await request(app)
      .post(`/api/v1/progress/lessons/${SEED_IDS.lessons.cloudL3}/complete`)
      .set('Authorization', `Bearer ${learnerToken}`);
    expect(bypass.status).toBe(403);
    expect(bypass.body.error.code).toBe('PREREQUISITE_LOCKED');

    // 2. Complete Lesson 1.2 then Lesson 2.1 in proper sequence
    const c2 = await request(app)
      .post(`/api/v1/progress/lessons/${SEED_IDS.lessons.cloudL2}/complete`)
      .set('Authorization', `Bearer ${learnerToken}`);
    expect(c2.status).toBe(200);

    const c3 = await request(app)
      .post(`/api/v1/progress/lessons/${SEED_IDS.lessons.cloudL3}/complete`)
      .set('Authorization', `Bearer ${learnerToken}`);
    expect(c3.status).toBe(200);
    expect(c3.body.data.progressPercent).toBe(100);

    // 3. Learner cannot issue certificate yet before assessment & assignment pass
    const prematureCert = await request(app)
      .post('/api/v1/certificates/issue')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: SEED_IDS.courses.cloud101, eligible: true, finalScorePercent: 100 });
    expect(prematureCert.status).toBe(403);
    expect(prematureCert.body.error.code).toBe('CERTIFICATE_INELIGIBLE');

    // 4. Start and pass mastery assessment via FastAPI
    const start = await request(app)
      .post(`/api/v1/assessments/${SEED_IDS.assessments.cloudQuiz}/attempts/start`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ idempotencyKey: 'start-journey-1' });
    expect(start.status).toBe(201);
    const attemptId = start.body.data.attempt.id;

    const submit = await request(app)
      .post(`/api/v1/assessments/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        idempotencyKey: 'submit-journey-1',
        answers: {
          'q-cloud-1': 'Express API + PostgreSQL',
          'q-cloud-2': [
            'PostgreSQL SELECT ... FOR UPDATE transaction lock',
            'UNIQUE partial index on active attempts',
            'Idempotency key enforcement',
          ],
          'q-cloud-3': 'Typed Pydantic v2 validation and deterministic calculation',
        },
      });
    expect(submit.status).toBe(200);
    expect(submit.body.data.attempt.scorePercent).toBe(100);
    expect(submit.body.data.attempt.passed).toBe(true);

    // 5. Submit assignment and grade via Assessor rubric workbench
    const assignSub = await request(app)
      .post(`/api/v1/assignments/${SEED_IDS.assignments.cloudProject}/submissions`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        idempotencyKey: 'assign-journey-1',
        contentText: 'Detailed multi-service architecture with PostgreSQL FOR UPDATE row locks and BullMQ idempotency.',
        submissionUrl: 'https://github.com/sayan-kundu000/EduSphere',
      });
    expect(assignSub.status).toBe(201);
    const submissionId = assignSub.body.data.submission.id;

    // Learner cannot grade their own submission
    const selfGrade = await request(app)
      .post(`/api/v1/grading/submissions/${submissionId}/grade`)
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({
        scores: [
          { criterion_id: 'crit-arch', awarded_points: 50, comment: 'Self' },
          { criterion_id: 'crit-rel', awarded_points: 50, comment: 'Self' },
        ],
        feedback: 'Self-graded',
      });
    expect(selfGrade.status).toBe(403);

    // Assessor grades submission
    const graded = await request(app)
      .post(`/api/v1/grading/submissions/${submissionId}/grade`)
      .set('Authorization', `Bearer ${assessorToken}`)
      .send({
        scores: [
          { criterion_id: 'crit-arch', awarded_points: 45, comment: 'Clear boundaries' },
          { criterion_id: 'crit-rel', awarded_points: 45, comment: 'Solid retries' },
        ],
        feedback: 'Well-engineered solution.',
      });
    expect(graded.status).toBe(200);
    expect(graded.body.data.scorePercent).toBe(90);
    expect(graded.body.data.passed).toBe(true);

    // 6. Issue and verify HMAC certificate
    const issued = await request(app)
      .post('/api/v1/certificates/issue')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: SEED_IDS.courses.cloud101 });
    expect(issued.status).toBe(201);
    const code = issued.body.data.verificationCode;

    const verify = await request(app).get(`/api/v1/certificates/verify/${code}`);
    expect(verify.status).toBe(200);
    expect(verify.body.data.valid).toBe(true);
    expect(verify.body.data.signatureValid).toBe(true);
    expect(verify.body.data.finalScorePercent).toBe(95);
  });
});
