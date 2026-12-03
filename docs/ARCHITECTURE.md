# EduSphere System Architecture & Design Decisions

## 1. Service Boundaries & Authoritative Data Ownership
EduSphere separates concerns across three runtime services and one authoritative relational system of record:
1. **Next.js App Router Portal (`apps/web`, Port 3000)**:
   - Renders learner, instructor/course-author, assessor, and administrator interfaces.
   - Uses React Hook Form + Zod for client responsiveness and TanStack Query for synchronized server-state caching.
   - **Zero business-rule authority**: UI lock indicators and score displays reflect server responses and cannot bypass backend authorization.
2. **Express.js Core Domain API & Worker (`apps/api`, Port 4000)**:
   - **Authoritative owner** of user identities, RBAC roles, course hierarchies, enrollments, payment transactions, lesson progress, attempt lifecycles, submissions, certificates, audit logs, and background job state.
   - Enforces JWT authentication, refresh token rotation/revocation, course ownership, sequential prerequisites, concurrency locking, and idempotency keys.
3. **Python FastAPI Grading & Analytics Service (`services/analytics`, Port 8000)**:
   - **Stateless compute boundary** responsible for deterministic MCQ/multi-select scoring (integer basis-point math), weighted rubric aggregation, CSV question-bank validation, assignment metadata extraction, certificate HMAC payload preparation, and rule-based cohort/at-risk analytics.
   - Never owns or mutates PostgreSQL records directly; Express validates inputs and persists FastAPI outputs transactionally.
4. **PostgreSQL & Redis**:
   - **PostgreSQL** is the single source of truth across 20 normalized tables (`apps/api/src/db/migrations/0001_init.sql`).
   - **Redis + BullMQ** handles asynchronous retries and dead-letter recovery in container/production setups, with a PostgreSQL-backed idempotent job queue (`background_jobs`) available for zero-daemon local execution.

## 2. Architecture Diagrams
### System & Network Topology
```mermaid
flowchart LR
  User["Browser (Learner / Instructor / Assessor / Admin)"] -->|HTTPS / Port 3000| Nginx["Nginx Reverse Proxy (TLS)"]
  Nginx -->|UI & Proxy /api/v1| Web["Next.js App Router (:3000)"]
  Nginx -->|API & Streaming| API["Express.js REST API (:4000)"]
  Web -->|Internal Proxy| API
  API -->|SQL Transactions & FOR UPDATE| PG[("PostgreSQL 16 (Private Network)")]
  API -->|Signed HTTP + X-Internal-Token| FastAPI["Python FastAPI Analytics & Grading (:8000)"]
  API -->|Enqueue Idempotent Jobs| Redis[("Redis 7 / BullMQ")]
  Worker["EduSphere Worker"] -->|Consume & Retry| Redis
  Worker -->|Update Delivery & Audit| PG
```

### Entity Relationship Overview
```mermaid
erDiagram
  USERS ||--o{ REFRESH_TOKENS : owns
  USERS ||--o{ ENROLLMENTS : holds
  COURSES ||--o{ COURSE_VERSIONS : snapshots
  COURSES ||--o{ TOPICS : contains
  TOPICS ||--o{ LESSONS : contains
  LESSONS ||--o{ LESSON_PREREQUISITES : requires
  ENROLLMENTS ||--o{ LESSON_PROGRESS : tracks
  COURSES ||--o{ ASSESSMENTS : defines
  ASSESSMENTS ||--o{ ASSESSMENT_VERSIONS : snapshots
  ASSESSMENT_VERSIONS ||--o{ ASSESSMENT_ATTEMPTS : pins
  COURSES ||--o{ ASSIGNMENTS : defines
  ASSIGNMENTS ||--o{ ASSIGNMENT_SUBMISSIONS : receives
  USERS ||--o{ CERTIFICATES : earns
```

## 3. Concurrency, Idempotency & Data Integrity Decisions
- **ORM Choice (Drizzle ORM)**: Selected for zero-runtime-overhead SQL control, compile-time TypeScript schema safety, explicit transaction management (`withTx`), and seamless dual-driver compatibility (`pg` in Docker/production and `@electric-sql/pglite` WASM PostgreSQL for standalone local execution).
- **Attempt Limit Race Prevention**: `POST /api/v1/assessments/:id/attempts/start` executes inside a PostgreSQL transaction using `SELECT ... FOR UPDATE` on the learner's `enrollments` row, paired with a partial unique index `uq_active_attempt_per_user` on `assessment_attempts (assessment_id, user_id) WHERE status = 'in_progress'`.
- **Idempotency Keys**: Applied across payment checkouts (`payment_transactions.idempotency_key`), payment webhooks (`webhook_event_id`), attempt submissions, assignment submissions, and background jobs.

## 4. Sandboxed / Local Trade-offs (Honest Disclosure)
- **Payment Provider**: Implemented as a signed HMAC-SHA256 Sandbox Checkout + Webhook simulator rather than live Stripe/card processing (per Section 13 responsible-use guidelines).
- **Email & Calendar**: Email delivery writes structured outbound delivery logs to `notifications` (`channel='email_sandbox'`) rather than hitting a live SMTP relay; `.ics` calendar export produces valid RFC 5545 feeds.
- **Standalone Local Mode vs Docker Mode**: On Windows machines without local PostgreSQL or Redis services running, `.env` defaults to `DATABASE_MODE=pglite` (real compiled PostgreSQL WASM engine) and `REDIS_MODE=embedded` (PostgreSQL `background_jobs` queue). Running `docker compose up` automatically runs full `postgres:16-alpine` and `redis:7-alpine` containers.
