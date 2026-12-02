#!/usr/bin/env bash
# Encrypted Postgres backup to R2 (S3-compatible). The plaintext dump never touches disk:
#   pg_dump | age | rclone rcat
# The object is uploaded under a ".partial" name and only renamed after the pipeline succeeded and the
# object is non-empty, so a failed run can never overwrite a good backup made earlier the same day.
# After a fully successful run: /tmp/last-success gets the epoch (used by the Docker HEALTHCHECK) and the
# optional BACKUP_HEARTBEAT_URL (dead-man's switch, e.g. an Uptime Kuma push monitor) is pinged.
# Env: DATABASE_URL, BACKUP_AGE_RECIPIENT (age public key), R2_BUCKET, RCLONE_CONFIG_R2_* (remote named "r2"),
#      optional BACKUP_RETENTION (default 30d, format <N>d, minimum 7d), optional BACKUP_HEARTBEAT_URL.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=retention.sh
. "$here/retention.sh"

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT is not set}"
: "${R2_BUCKET:?R2_BUCKET is not set}"
RETENTION="${BACKUP_RETENTION:-30d}"
validate_retention "$RETENTION"   # fail before touching anything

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

# Retention: only dated *.dump.age objects older than RETENTION, never the one just uploaded, never the newest 7.
apply_retention "$dest" "$RETENTION" "$name"

# Success: record it, then ping the dead-man's switch. A failed ping is logged but does not fail the backup.
date +%s > /tmp/last-success
if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
  if wget -q -T 15 -O /dev/null "$BACKUP_HEARTBEAT_URL"; then
    echo "backup: heartbeat sent"
  else
    echo "backup: WARNING heartbeat ping failed (backup itself succeeded)" >&2
  fi
fi
echo "backup: done (retention ${RETENTION})"
