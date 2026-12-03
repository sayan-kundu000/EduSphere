# Git, Branch Protection & Course Content Governance (Assessment 10)

## 1. Branch & Review Policy
- `main` is protected: direct pushes bypassed; pull requests require CI pass (`python-analytics`, `node-api-and-web`, `docker-build-validation`) and `.github/CODEOWNERS` sign-off.
- Migration files under `apps/api/src/db/migrations/` are append-only; schema updates create sequential files (`0001_init.sql`, `0002_*.sql`) tracked in `schema_migrations`.

## 2. Versioned Curriculum & Assessment Integrity
- **Course Versions (`course_versions`)**: Every course creation, metadata edit, and publish event records an immutable JSON snapshot + `change_summary` + `created_by`.
- **Assessment Versions (`assessment_versions`)**: Publishing updated questions or CSV imports increments `active_version_number` and inserts a new snapshot row. In-progress and completed `assessment_attempts` store `assessment_version_id` so learners are always graded against the exact questions they answered.
- **Audit Logging (`audit_logs`)**: Role changes, grade overrides, re-evaluations, certificate issuances, and revocations emit immutable audit entries with `actorId`, `actorRole`, and `requestId`.
