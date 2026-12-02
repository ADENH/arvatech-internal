#!/usr/bin/env bash
# Self-check for retention.sh with fake listings (no rclone, no network): retention-test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=retention.sh
. "$here/retention.sh"

fail=0
check() { # check <label> <expected> <actual>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$2] got [$3]"; fail=1; fi
}
rejects() { if validate_retention "$1" 2>/dev/null; then echo "FAIL accepted '$1'"; fail=1; else echo "ok   rejects '$1'"; fi; }

rejects 30
rejects 30s
rejects ""
rejects d
rejects 6d
rejects -5d
validate_retention 7d && echo "ok   accepts 7d"
validate_retention 30d && echo "ok   accepts 30d"

# 10 backups dated 2026-11-01..2026-11-10, cutoff far in the future: everything is "old", newest 7 must survive.
list="$(for d in 01 02 03 04 05 06 07 08 09 10; do echo "2026-11-$d.dump.age"; done)"
got="$(echo "$list" | select_deletions 2027-01-01 2026-11-10.dump.age | sort | tr '\n' ' ')"
check "10 old objects: only the 3 oldest are deletable" "2026-11-01.dump.age 2026-11-02.dump.age 2026-11-03.dump.age " "$got"

# Fewer than 8 objects: nothing is ever deleted.
got="$(echo "$list" | head -n 7 | select_deletions 2027-01-01 2026-11-07.dump.age | tr '\n' ' ')"
check "7 objects: nothing deletable" "" "$got"

# Age still applies: cutoff 2026-11-02 only makes 2026-11-01 eligible.
got="$(echo "$list" | select_deletions 2026-11-02 2026-11-10.dump.age | tr '\n' ' ')"
check "cutoff respected" "2026-11-01.dump.age " "$got"

# The object just uploaded is excluded; partials and strays are ignored.
extra="$(printf '%s\n' "$list" "2026-11-11.dump.age.partial" "notes.txt")"
got="$(echo "$extra" | select_deletions 2027-01-01 2026-11-01.dump.age | sort | tr '\n' ' ')"
check "fresh/partial/stray excluded" "2026-11-02.dump.age 2026-11-03.dump.age " "$got"

exit "$fail"
