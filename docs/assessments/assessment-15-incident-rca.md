# Assessment 15 – LMS Incident Simulation & Root-Cause Analysis (RCA)

Every incident scenario below has a corresponding automated reproduction and regression test in `apps/api/tests/incidents.test.ts` and API playbook metadata at `GET /api/v1/incidents/playbook`.

## INC-01: Incorrect Grades & Stale Answer Keys
- **Symptom**: Floating-point rounding dropped boundary scores (`69.9999 -> 69`), and live edits to assessment questions invalidated historical learner attempts.
- **Root Cause**: Unversioned mutable question records and IEEE-754 float math.
- **Resolution**: Pinned every `assessment_attempts` row to immutable `assessment_versions.id`, and moved scoring to Python FastAPI integer basis-point arithmetic (`points * 100`).
- **Prevention**: Automated regression tests verify deterministic boundary rounding and historical snapshot isolation when `v2` is published.

## INC-02: Duplicated Attempts Exceeding Max Attempts
- **Symptom**: Concurrent double-clicks on "Start Attempt" bypassed `maxAttempts = 1`.
- **Root Cause**: Non-transactional read-then-insert race condition.
- **Resolution**: Wrapped attempt creation inside a PostgreSQL transaction locking the parent enrollment row with `SELECT ... FOR UPDATE`, reinforced by partial unique index `uq_active_attempt_per_user`.
- **Prevention**: Concurrency test fires `Promise.all` parallel start requests and asserts only 1 attempt is created.

## INC-03: Progress Desynchronization & Prerequisite Bypass
- **Symptom**: Direct `POST /progress/lessons/:id/complete` calls completed locked modules out of sequence, and heartbeats regressed completed lessons back to `in_progress`.
- **Root Cause**: Relying on frontend UI locks without server-side route guards and non-monotonic status overwrites.
- **Resolution**: Enforced `assertLessonUnlockedForUser()` across playback tokens and progress routes; implemented monotonic status preservation (`completed` cannot revert).

## INC-04: Broken Video Access & Missing Seeking
- **Symptom**: Video players failed to seek and unauthenticated requests leaked media assets.
- **Root Cause**: Missing `Accept-Ranges` / `206 Partial Content` slicing and unsigned asset endpoints.
- **Resolution**: Added short-lived lesson-bound JWT playback tokens (`VIDEO_SIGNING_SECRET`) and compliant HTTP `206` byte-range streaming (`integrations.routes.ts`).

## INC-05: Unauthorized / Premature Certificate Issuance
- **Symptom**: Sending `{ "eligible": true, "score": 100 }` or requesting a certificate before an assignment was graded allowed premature credential issuance.
- **Root Cause**: Trusting client request body flags instead of recomputing server state.
- **Resolution**: Implemented server-only `evaluateCertificateEligibility()` reading authoritative `lesson_progress`, `assessment_attempts`, and `assignment_submissions`, plus HMAC-SHA256 signature verification and admin revocation.
