#!/usr/bin/env bash
# Restore one backup object into TARGET_DATABASE_URL:  restore.sh <object-name>
# Env: TARGET_DATABASE_URL, AGE_IDENTITY_FILE (age private key), R2_BUCKET, RCLONE_CONFIG_R2_*.
set -euo pipefail

obj="${1:?usage: restore.sh <object-name>  (e.g. 2026-12-01.dump.age)}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is not set}"
: "${AGE_IDENTITY_FILE:?AGE_IDENTITY_FILE is not set}"
: "${R2_BUCKET:?R2_BUCKET is not set}"

rclone cat "r2:${R2_BUCKET}/arvatech-internal/${obj}" \
  | age -d -i "$AGE_IDENTITY_FILE" \
  | pg_restore --clean --if-exists --no-owner -d "$TARGET_DATABASE_URL"
echo "restore: done (${obj})"
