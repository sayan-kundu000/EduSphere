import { Router } from 'express';
import { authenticate, requireRoles } from '../../middleware/auth.js';

export const incidentsRouter = Router();

const INCIDENT_PLAYBOOK = [
  {
    id: 'INC-01',
    title: 'Incorrect MCQ Grades from Float Drift & Stale Answer Keys',
    symptom: 'Learners scored 69% instead of 70% due to binary float precision, or existing attempts changed when authors edited questions.',
    rootCause: 'Floating-point arithmetic combined with live mutating question rows instead of versioned immutable snapshots.',
    fixImplemented: 'Pinned attempts to immutable assessment_versions.questions_snapshot and computed scores in integer basis points in FastAPI.',
    regressionTest: 'apps/api/tests/incidents.test.ts#INC-01',
  },
  {
    id: 'INC-02',
    title: 'Duplicate Concurrent Assessment Attempts Bypassing Max Attempts',
    symptom: 'Double-clicking Start Attempt allowed 2 parallel in_progress rows and exceeded max_attempts=1.',
    rootCause: 'Read-then-insert without row locking or partial unique constraints.',
    fixImplemented: 'Wrapped attempt creation in PostgreSQL transaction with SELECT ... FOR UPDATE on enrollments + uq_active_attempt_per_user partial unique index.',
    regressionTest: 'apps/api/tests/incidents.test.ts#INC-02',
  },
  {
    id: 'INC-03',
    title: 'Progress Desynchronization & Sequential Prerequisite Bypass',
    symptom: 'Direct API calls to later lessons logged completion out of order and regressed completed lessons back to in_progress.',
    rootCause: 'Client UI hid locked lessons without server-side prerequisite enforcement; heartbeat overwrote completed status.',
    fixImplemented: 'Enforced assertLessonUnlockedForUser() on both stream tokens and progress routes plus monotonic status updates.',
    regressionTest: 'apps/api/tests/incidents.test.ts#INC-03',
  },
  {
    id: 'INC-04',
    title: 'Broken Video Access & Missing HTTP 206 Range Seeking',
    symptom: 'Seek bar failed on video playback and expired/forged tokens leaked raw asset files.',
    rootCause: 'Static file serving omitted Range/Content-Range headers and lacked HMAC/JWT asset binding.',
    fixImplemented: 'Short-lived lesson-bound JWT playback tokens + compliant HTTP 206 Partial Content Range streaming.',
    regressionTest: 'apps/api/tests/incidents.test.ts#INC-04',
  },
  {
    id: 'INC-05',
    title: 'Unauthorized / Premature Certificate Issuance',
    symptom: 'Forged POST body { eligible: true, score: 100 } or ungraded assignments triggered certificate issuance.',
    rootCause: 'Endpoint trusted client payload flags instead of recomputing completion and rubric grades from authoritative DB tables.',
    fixImplemented: 'Server-only evaluateCertificateEligibility() recomputing lesson_progress, assessment_attempts, and graded assignment_submissions + HMAC digest.',
    regressionTest: 'apps/api/tests/incidents.test.ts#INC-05',
  },
];

incidentsRouter.get(
  '/playbook',
  authenticate,
  requireRoles('administrator', 'instructor', 'assessor'),
  (_req, res) => {
    res.json({ data: INCIDENT_PLAYBOOK });
  }
);
