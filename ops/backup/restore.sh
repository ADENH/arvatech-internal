#!/usr/bin/env bash
# Restore one backup object into an EMPTY database:  restore.sh <object-name>
# Env: TARGET_DATABASE_URL, AGE_IDENTITY_FILE (age private key), R2_BUCKET, RCLONE_CONFIG_R2_*,
#      optional RESTORE_FORCE=1 (allow a target that already has tables in schema public).
# NEVER point TARGET_DATABASE_URL at the production database.
set -euo pipefail

obj="${1:?usage: restore.sh <object-name>  (e.g. 2026-12-01.dump.age)}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is not set}"
: "${AGE_IDENTITY_FILE:?AGE_IDENTITY_FILE is not set}"
: "${R2_BUCKET:?R2_BUCKET is not set}"

# "host:port/db" of a postgres URL (credentials and query string stripped).
url_target() { printf '%s' "$1" | sed -E 's#^[a-z]+://([^@/]*@)?##; s#\?.*$##'; }
target="$(url_target "$TARGET_DATABASE_URL")"

echo "restore: target host/database: ${target}"

if [ -n "${DATABASE_URL:-}" ]; then
  if [ "$TARGET_DATABASE_URL" = "$DATABASE_URL" ] || [ "$target" = "$(url_target "$DATABASE_URL")" ]; then
    echo "restore: REFUSED, TARGET_DATABASE_URL is the same database as DATABASE_URL (production)" >&2
    exit 1
  fi
fi

tables="$(psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -At \
  -c "select count(*) from information_schema.tables where table_schema = 'public'")"
if [ "$tables" != "0" ] && [ "${RESTORE_FORCE:-}" != "1" ]; then
  echo "restore: REFUSED, ${target} already has ${tables} table(s) in schema public. Use an empty database, or set RESTORE_FORCE=1 if you really mean to overwrite it." >&2
  exit 1
fi

rclone cat "r2:${R2_BUCKET}/arvatech-internal/${obj}" \
  | age -d -i "$AGE_IDENTITY_FILE" \
  | pg_restore --single-transaction --clean --if-exists --no-owner --no-acl -d "$TARGET_DATABASE_URL"
echo "restore: done (${obj})"
