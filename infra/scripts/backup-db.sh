#!/bin/sh
set -eu

BACKUP_DIR="/backups"
STORAGE_SELFIE_DIR="/app/storage/selfies"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-90}"
SELFIE_RETENTION_DAYS="${SELFIE_RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/barbersuite-${STAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Starting local VPS PostgreSQL backup -> ${OUT_FILE}"
pg_dump --no-owner --no-acl | gzip > "${OUT_FILE}"
echo "[$(date -Iseconds)] Backup finished: $(du -h "${OUT_FILE}" | cut -f1)"

# Rotate local VPS backups older than BACKUP_RETENTION_DAYS
find "${BACKUP_DIR}" -type f -name "barbersuite-*.sql.gz" -mtime "+${BACKUP_RETENTION_DAYS}" -delete

# Auto-cleanup attendance selfie photos older than 30 days (DB attendance records remain intact)
if [ -d "${STORAGE_SELFIE_DIR}" ]; then
  find "${STORAGE_SELFIE_DIR}" -type f -mtime "+${SELFIE_RETENTION_DAYS}" -delete
  echo "[$(date -Iseconds)] Cleaned up attendance selfies older than ${SELFIE_RETENTION_DAYS} days"
fi
