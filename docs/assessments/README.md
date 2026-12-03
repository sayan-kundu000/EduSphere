# Mandatory Assessments Matrix (Assessments 01 – 15)

| # | Assessment | Primary Implementation | Automated Verification |
|---|---|---|---|
| 01 | LMS Learner & Author Frontend | `apps/web/src/app/*` (Catalog, Lesson Player, Quiz, Assignment, Studio, Assessor, Admin) | `apps/web/src/__tests__/ui.test.tsx`, `apps/web/e2e/lms.spec.ts` |
| 02 | LMS Backend APIs | `apps/api/src/modules/*` | `apps/api/tests/lms.e2e.test.ts` |
| 03 | Learning Data Model | `apps/api/src/db/schema.ts`, `0001_init.sql` (20 tables, constraints, indexes) | `apps/api/tests/lms.e2e.test.ts` |
| 04 | Learning Authorization | `apps/api/src/middleware/auth.ts`, ownership, enrollment & cert server checks | `apps/api/tests/lms.e2e.test.ts`, `incidents.test.ts` |
| 05 | Python Grading & Content Utilities | `services/analytics/app/grading.py`, `csv_importer.py`, `benchmark.py` | `services/analytics/tests/test_analytics_and_grading.py` |
| 06 | FastAPI Learning Analytics | `services/analytics/app/analytics_engine.py`, `main.py` | `services/analytics/tests/test_analytics_and_grading.py` |
| 07 | Progress & Assessment Engine | `progress.routes.ts`, `assessments.routes.ts`, `certificates.routes.ts` | `apps/api/tests/lms.e2e.test.ts`, `incidents.test.ts` |
| 08 | EdTech Integrations | `integrations.routes.ts` (Range video, checksum storage), `enrollments.routes.ts` (payment sandbox), `notifications.routes.ts` (email/ICS) | `apps/api/tests/lms.e2e.test.ts` |
| 09 | Docker LMS Environment | `docker-compose.yml`, `Dockerfile*`, `.env.example` | `ci.yml` `docker-build-validation` |
| 10 | Git & Course-Content Governance | `.github/CODEOWNERS`, `course_versions`, `assessment_versions`, `docs/GOVERNANCE.md` | `apps/api/tests/lms.e2e.test.ts` |
| 11 | LMS CI/CD | `.github/workflows/ci.yml`, `.github/workflows/cd.yml` | GitHub Actions definitions |
| 12 | Learning Workflow Testing | Supertest, Vitest, RTL, Pytest, HTTPX, Playwright E2E | `apps/api/tests/*`, `apps/web/e2e/*` |
| 13 | LMS API Documentation | `apps/api/src/docs/openapi.ts` (`/api/docs`, `/api/openapi.json`), `docs/postman/EduSphere.postman_collection.json` | Live Swagger UI & JSON endpoint |
| 14 | LMS Deployment | `docker-compose.staging.yml`, `infra/nginx/edusphere.conf`, `infra/scripts/backup.sh`, `restore.sh`, `infra/monitoring/prometheus.yml` | `docs/DEPLOYMENT.md` |
| 15 | LMS Incident Simulation | `apps/api/src/modules/incidents/`, `docs/assessments/assessment-15-incident-rca.md` | `apps/api/tests/incidents.test.ts` |
