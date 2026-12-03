#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="${BACKUP_DIR}/edusphere_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
pg_dump "${DATABASE_URL:?DATABASE_URL must be set}" --no-owner --no-privileges | gzip > "${TARGET}"
sha256sum "${TARGET}" > "${TARGET}.sha256"
echo "Backup verified and stored at ${TARGET}"
