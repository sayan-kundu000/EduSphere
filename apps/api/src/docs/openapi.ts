import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'EduSphere Learning Management Platform API',
    version: '1.0.0',
    description:
      'Modular REST API for Orion LMS Project 05 (EduSphere): Authentication, Course Hierarchy, Enrollments & Payment Sandbox, Sequential Progress, Versioned Assessments, Rubric Grading, Certificates, Integrations, and Incident RCA.',
  },
  servers: [
    { url: 'http://localhost:4000', description: 'Direct Express API' },
    { url: 'http://localhost:3000', description: 'Proxied via Next.js Web App' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  paths: {
    '/health': { get: { tags: ['Operations'], summary: 'Liveness probe', responses: { '200': { description: 'OK' } } } },
    '/ready': { get: { tags: ['Operations'], summary: 'Database readiness probe', responses: { '200': { description: 'Ready' } } } },
    '/metrics': { get: { tags: ['Operations'], summary: 'Prometheus text metrics', responses: { '200': { description: 'Prometheus metrics' } } } },
    '/api/v1/auth/register': {
      post: { tags: ['Auth'], summary: 'Register a new learner account (assigns learner role server-side)', responses: { '201': { description: 'Registered' }, '409': { description: 'Email exists' } } },
    },
    '/api/v1/auth/login': {
      post: { tags: ['Auth'], summary: 'Authenticate and receive JWT access + refresh token pair', responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } } },
    },
    '/api/v1/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Rotate refresh token and issue new access token', responses: { '200': { description: 'Rotated' }, '401': { description: 'Revoked or expired' } } },
    },
    '/api/v1/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke active refresh token', responses: { '200': { description: 'Logged out' } } },
    },
    '/api/v1/auth/me': {
      get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Get authenticated user profile', responses: { '200': { description: 'Profile' } } },
    },
    '/api/v1/courses': {
      get: { tags: ['Courses'], summary: 'Paginated & filterable course catalog', responses: { '200': { description: 'Courses list' } } },
      post: { tags: ['Courses'], security: [{ bearerAuth: [] }], summary: 'Create draft course (author/instructor/admin)', responses: { '201': { description: 'Created' } } },
    },
    '/api/v1/courses/{idOrSlug}': {
      get: { tags: ['Courses'], summary: 'Get full course hierarchy, prerequisites, assessments, and version history', responses: { '200': { description: 'Course details' } } },
    },
    '/api/v1/courses/{id}/publish': {
      post: { tags: ['Courses'], security: [{ bearerAuth: [] }], summary: 'Publish course and snapshot course_versions', responses: { '200': { description: 'Published' } } },
    },
    '/api/v1/courses/{id}/topics': {
      post: { tags: ['Courses'], security: [{ bearerAuth: [] }], summary: 'Add topic module to course', responses: { '201': { description: 'Topic created' } } },
    },
    '/api/v1/courses/{id}/lessons': {
      post: { tags: ['Courses'], security: [{ bearerAuth: [] }], summary: 'Add lesson and prerequisites to topic', responses: { '201': { description: 'Lesson created' } } },
    },
    '/api/v1/courses/{id}/import-questions-csv': {
      post: { tags: ['Courses'], security: [{ bearerAuth: [] }], summary: 'Validate & import CSV question bank via Python FastAPI', responses: { '200': { description: 'Imported version' } } },
    },
    '/api/v1/enrollments/me': {
      get: { tags: ['Enrollments'], security: [{ bearerAuth: [] }], summary: 'List current user enrollments & certificates', responses: { '200': { description: 'Enrollments' } } },
    },
    '/api/v1/enrollments': {
      post: { tags: ['Enrollments'], security: [{ bearerAuth: [] }], summary: 'Enroll in a free course after prerequisite verification', responses: { '201': { description: 'Enrolled' } } },
    },
    '/api/v1/enrollments/checkout': {
      post: { tags: ['Enrollments'], security: [{ bearerAuth: [] }], summary: 'Create idempotent sandbox checkout session for paid course', responses: { '201': { description: 'Checkout session' } } },
    },
    '/api/v1/enrollments/webhooks/payment': {
      post: { tags: ['Enrollments'], summary: 'Verify HMAC-signed sandbox payment webhook & activate enrollment', responses: { '200': { description: 'Processed' } } },
    },
    '/api/v1/progress/courses/{courseId}': {
      get: { tags: ['Progress'], security: [{ bearerAuth: [] }], summary: 'Get server-computed lesson unlock & progress states', responses: { '200': { description: 'Progress state' } } },
    },
    '/api/v1/progress/lessons/{lessonId}/heartbeat': {
      post: { tags: ['Progress'], security: [{ bearerAuth: [] }], summary: 'Record watch-time heartbeat (enforces prerequisite unlock)', responses: { '200': { description: 'Recorded' } } },
    },
    '/api/v1/progress/lessons/{lessonId}/complete': {
      post: { tags: ['Progress'], security: [{ bearerAuth: [] }], summary: 'Complete lesson monotonically and recalculate course progress', responses: { '200': { description: 'Completed' } } },
    },
    '/api/v1/assessments/{id}': {
      get: { tags: ['Assessments'], security: [{ bearerAuth: [] }], summary: 'Get assessment questions (answer keys stripped for learners)', responses: { '200': { description: 'Assessment' } } },
    },
    '/api/v1/assessments/{id}/attempts/start': {
      post: { tags: ['Assessments'], security: [{ bearerAuth: [] }], summary: 'Start version-pinned attempt inside FOR UPDATE lock transaction', responses: { '201': { description: 'Started' }, '409': { description: 'Attempt limit reached' } } },
    },
    '/api/v1/assessments/attempts/{attemptId}/submit': {
      post: { tags: ['Assessments'], security: [{ bearerAuth: [] }], summary: 'Idempotently submit answers for deterministic FastAPI grading', responses: { '200': { description: 'Graded' } } },
    },
    '/api/v1/assessments/attempts/{attemptId}/reevaluate': {
      post: { tags: ['Assessments'], security: [{ bearerAuth: [] }], summary: 'Re-evaluate attempt against active version & record audit log', responses: { '200': { description: 'Re-evaluated' } } },
    },
    '/api/v1/assignments/{id}/submissions': {
      post: { tags: ['Assignments'], security: [{ bearerAuth: [] }], summary: 'Submit assignment idempotently with FastAPI metadata extraction', responses: { '201': { description: 'Submitted' } } },
    },
    '/api/v1/grading/queue': {
      get: { tags: ['Grading'], security: [{ bearerAuth: [] }], summary: 'Assessor grading queue for assignments & short-answer attempts', responses: { '200': { description: 'Queue' } } },
    },
    '/api/v1/grading/submissions/{submissionId}/grade': {
      post: { tags: ['Grading'], security: [{ bearerAuth: [] }], summary: 'Submit rubric scores aggregated by FastAPI with feedback & audit trail', responses: { '200': { description: 'Graded' } } },
    },
    '/api/v1/certificates/eligibility/{courseId}': {
      get: { tags: ['Certificates'], security: [{ bearerAuth: [] }], summary: 'Check strict server-computed certificate eligibility', responses: { '200': { description: 'Eligibility report' } } },
    },
    '/api/v1/certificates/issue': {
      post: { tags: ['Certificates'], security: [{ bearerAuth: [] }], summary: 'Issue HMAC-signed certificate if all requirements pass', responses: { '201': { description: 'Issued' }, '403': { description: 'Ineligible' } } },
    },
    '/api/v1/certificates/verify/{code}': {
      get: { tags: ['Certificates'], summary: 'Publicly verify certificate authenticity & HMAC signature', responses: { '200': { description: 'Verification result' } } },
    },
    '/api/v1/notifications': {
      get: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'Fetch user in-app & email sandbox notifications', responses: { '200': { description: 'Notifications' } } },
    },
    '/api/v1/notifications/calendar.ics': {
      get: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'Export enrolled course deadlines as iCalendar (.ics)', responses: { '200': { description: 'ICS feed' } } },
    },
    '/api/v1/integrations/video/playback-token': {
      post: { tags: ['Integrations'], security: [{ bearerAuth: [] }], summary: 'Issue signed short-lived playback token after unlock check', responses: { '200': { description: 'Signed URLs' } } },
    },
    '/api/v1/integrations/video/stream/{assetId}': {
      get: { tags: ['Integrations'], summary: 'Stream MP4 lesson video with HTTP 206 Range support', responses: { '206': { description: 'Partial Content' } } },
    },
    '/api/v1/admin/analytics/overview': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'Fetch live & synthetic cohort analytics from FastAPI', responses: { '200': { description: 'Analytics' } } },
    },
    '/api/v1/incidents/playbook': {
      get: { tags: ['Incidents'], security: [{ bearerAuth: [] }], summary: 'Retrieve Assessment 15 incident root-cause analysis playbook', responses: { '200': { description: 'Playbook' } } },
    },
  },
};

export function mountApiDocs(app: Express): void {
  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
}
