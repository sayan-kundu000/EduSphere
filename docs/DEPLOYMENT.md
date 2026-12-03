# EduSphere Deployment, Security, Backup & Operations Guide

## 1. Local Development Setup
Prerequisites: Node.js 22+, Python 3.11+ (or `uv`).

1. Copy `.env.example` to `.env` and populate non-placeholder secrets for local/staging testing.
2. Install Node workspace packages: `npm install`
3. Install Python analytics dependencies: `uv pip install -e "services/analytics[dev]"`
4. Run migrations and seed synthetic data:
   - `npm --workspace=apps/api run db:migrate`
   - `npm --workspace=apps/api run db:seed`
5. Start services:
   - FastAPI Analytics (`:8000`): `uvicorn app.main:app --host 0.0.0.0 --port 8000`
   - Express API (`:4000`): `npm --workspace=apps/api run dev`
   - Next.js Web (`:3000`): `npm --workspace=apps/web run dev`

## 2. Docker & Production-Like Staging Topology
Run the full containerized stack (`postgres`, `redis`, `analytics`, `api`, `worker`, `web`):
```bash
docker compose up --build -d
```
For staging with TLS reverse proxy (`infra/nginx/edusphere.conf`) and Prometheus (`infra/monitoring/prometheus.yml`):
```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d
```
Notice `edusphere_private` is declared `internal: true` in `docker-compose.yml` so PostgreSQL (`5432`) and Redis (`6379`) are never published to the public internet.

## 3. Backups & Disaster Recovery (Assessment 14)
- **Automated Backup**: `infra/scripts/backup.sh` creates a compressed `pg_dump` archive and `.sha256` verification digest.
- **Verified Restore**: `infra/scripts/restore.sh` validates the SHA-256 digest before replaying SQL into a clean PostgreSQL database (`ON_ERROR_STOP=1`).
- **Admin Snapshot Export**: Administrators can also export logical JSON snapshots via `GET /api/v1/admin/backup/export`.

## 4. Observability & Incident Readiness
- **Health & Readiness**: `/health` and `/ready` on both Express (`:4000`) and FastAPI (`:8000`).
- **Metrics**: Prometheus exposition at `/metrics` tracking request volume, 5xx errors, logins, enrollments, attempts, certificates, and job failures.
- **Structured Logging**: JSON logs with `requestId` correlation and automatic redaction of passwords, tokens, and secrets.
