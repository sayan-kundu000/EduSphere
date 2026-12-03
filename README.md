# EduSphere — Learning Management, Course Authoring & Assessment Platform (Project 05)

EduSphere is a full-stack, multi-service Learning Management System built for **Orion LMS Project 05**, covering all 15 mandatory assessments across frontend UX, backend security, PostgreSQL transactions, Python FastAPI grading & analytics, EdTech integrations, containerization, CI/CD, and incident root-cause analysis.

## Architecture Overview
- **Frontend (`apps/web`, Port 3000)**: Next.js App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod.
- **Core Backend (`apps/api`, Port 4000)**: Node.js, Express.js, TypeScript, Drizzle ORM (`pg` + standalone `@electric-sql/pglite` support), JWT + Refresh Token Rotation/Revocation, BullMQ / PostgreSQL idempotent worker, Swagger OpenAPI 3.1.
- **Analytics & Grading Service (`services/analytics`, Port 8000)**: Python 3.11, FastAPI, Pydantic v2, deterministic integer basis-point MCQ grading, weighted rubric aggregation, CSV validation, rule-based at-risk cohort analytics.
- **Documentation & Visual Assets**:
  - [Architecture & Diagrams](docs/ARCHITECTURE.md) (`docs/diagrams/architecture.svg`, `er-diagram.svg`, `data-flow.svg`)
  - [Deployment & Backups](docs/DEPLOYMENT.md)
  - [Governance & Versioning](docs/GOVERNANCE.md)
  - [Assessment Matrix](docs/assessments/README.md) & [Incident RCA](docs/assessments/assessment-15-incident-rca.md)
  - [Postman Collection](docs/postman/EduSphere.postman_collection.json)
  - [37-Page Documentation PDF](docs/EduSphere_Documentation.pdf)
  - [Website Tour Video (Male Voice Narration)](docs/media/EduSphere_Tour_Video.mp4)

## Local Quick Start (Port 3000)
1. Copy `.env.example` to `.env` (standalone local mode works out of the box with embedded PGlite PostgreSQL WASM and embedded job queue, or set `DATABASE_MODE=postgres` & `REDIS_MODE=redis` for Docker).
2. Install dependencies:
   ```bash
   npm install
   uv venv services/analytics/.venv --python 3.11
   uv pip install --python services/analytics/.venv/Scripts/python.exe -e "services/analytics[dev]"
   ```
3. Run database migrations & seed demo data:
   ```bash
   npm --workspace=apps/api run db:migrate
   npm --workspace=apps/api run db:seed
   ```
4. Start all three services:
   - FastAPI (`:8000`): `uvicorn app.main:app --host 127.0.0.1 --port 8000` (from `services/analytics`)
   - Express API (`:4000`): `npm --workspace=apps/api run dev`
   - Next.js Web (`:3000`): `npm --workspace=apps/web run dev`

## Demo Credentials (Local Synthetic Seed Only)
Password for all demo accounts: `Password123!`
- **Learner**: `learner@edusphere.dev`
- **Instructor**: `instructor@edusphere.dev`
- **Course Author**: `author@edusphere.dev`
- **Assessor**: `assessor@edusphere.dev`
- **Administrator**: `admin@edusphere.dev`

## Automated Verification Suites
- Python FastAPI tests & benchmark: `services/analytics/.venv/Scripts/pytest.exe -v services/analytics/tests`
- Express API & Incident tests: `npm --workspace=apps/api run test`
- Next.js RTL component tests: `npm --workspace=apps/web run test`
- Docker full stack: `docker compose up --build -d`
