## Summary
Describe the assessment milestone or feature change.

## Governance & Migration Checklist
- [ ] All schema changes include an immutable SQL migration under `apps/api/src/db/migrations/`.
- [ ] Assessment/course changes preserve historical attempt snapshots (`assessment_versions`, `course_versions`).
- [ ] Authorization is enforced server-side (RBAC + ownership/enrollment checks).
- [ ] Automated unit, API, and failure-path tests pass locally.
- [ ] Zero secrets or credentials are included in committed files.
