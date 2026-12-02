#!/usr/bin/env bash
# Encrypted Postgres backup to R2 (S3-compatible). The plaintext dump never touches disk:
#   pg_dump | age | rclone rcat
# The object is uploaded under a ".partial" name and only renamed after the pipeline succeeded and the
# object is non-empty, so a failed run can never overwrite a good backup made earlier the same day.
# Env: DATABASE_URL, BACKUP_AGE_RECIPIENT (age public key), R2_BUCKET, RCLONE_CONFIG_R2_* (remote named "r2").
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT is not set}"
: "${R2_BUCKET:?R2_BUCKET is not set}"
RETENTION="${BACKUP_RETENTION:-30d}"

name="$(date +%Y-%m-%d).dump.age"
dest="r2:${R2_BUCKET}/arvatech-internal"
partial="${dest}/${name}.partial"

cleanup_partial() { rclone deletefile "$partial" >/dev/null 2>&1 || true; }
trap 'status=$?; if [ "$status" -ne 0 ]; then cleanup_partial; echo "backup: FAILED" >&2; fi' EXIT

echo "backup: writing ${dest}/${name}"
pg_dump --format=custom "$DATABASE_URL" | age -r "$BACKUP_AGE_RECIPIENT" | rclone rcat "$partial"

size="$(rclone size --json "$partial" | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')"
if [ -z "$size" ] || [ "$size" -le 0 ]; then
  echo "backup: uploaded object is missing or empty" >&2
  exit 1
fi
rclone moveto "$partial" "${dest}/${name}"
echo "backup: uploaded ${size} bytes"

# Remove old backups (and any stray .partial files) older than the retention window.
rclone delete --min-age "$RETENTION" "${dest}"
echo "backup: done (retention ${RETENTION})"
