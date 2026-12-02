#!/usr/bin/env bash
# Retention helpers, sourced by backup.sh (and exercised by retention-test.sh with fake listings).

MIN_RETENTION_DAYS=7
KEEP_NEWEST=7

# Fail unless $1 looks like "<days>d" with days >= MIN_RETENTION_DAYS. "30" (no unit) would mean 30 seconds to rclone.
validate_retention() {
  local value="$1"
  if ! [[ "$value" =~ ^[0-9]+d$ ]]; then
    echo "backup: BACKUP_RETENTION must look like 30d (digits plus 'd'), got '${value}'" >&2
    return 1
  fi
  if [ "${value%d}" -lt "$MIN_RETENTION_DAYS" ]; then
    echo "backup: BACKUP_RETENTION must be at least ${MIN_RETENTION_DAYS}d, got '${value}'" >&2
    return 1
  fi
}

# Read object names (one per line) on stdin; print the names that may be deleted.
#   $1 cutoff date YYYY-MM-DD : only backups dated strictly before it are old enough
#   $2 name just uploaded     : never deleted
# Only complete "<YYYY-MM-DD>.dump.age" names are considered (.partial and strays are ignored).
# The newest KEEP_NEWEST complete objects are always kept, however old they are.
select_deletions() {
  local cutoff="$1" fresh="$2"
  grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.dump\.age$' | sort -r \
    | awk -v keep="$KEEP_NEWEST" -v cutoff="${cutoff}.dump.age" -v fresh="$fresh" \
        'NR > keep && $0 < cutoff && $0 != fresh'
}

# Apply the retention policy to remote $1 (e.g. r2:bucket/arvatech-internal); $2 = days like "30d"; $3 = fresh name.
apply_retention() {
  local dest="$1" days="${2%d}" fresh="$3" cutoff old
  cutoff="$(date -d "@$(( $(date +%s) - days * 86400 ))" +%Y-%m-%d)"
  while IFS= read -r old; do
    [ -n "$old" ] || continue
    echo "backup: deleting old backup ${old}"
    rclone deletefile "${dest}/${old}"
  done < <(rclone lsf "$dest" | select_deletions "$cutoff" "$fresh")
}
