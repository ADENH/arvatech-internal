#!/bin/sh
# Docker HEALTHCHECK: healthy when the last successful backup is < 26 h old. A fresh container with no
# success yet is healthy until it has been up for 26 h (so the first 02:00 run gets its chance).
max=$((26 * 3600))
now=$(date +%s)
if [ -f /tmp/last-success ]; then
  last=$(cat /tmp/last-success)
  [ $((now - last)) -lt "$max" ] && exit 0
  echo "last successful backup is older than 26h" >&2
  exit 1
fi
started=$(cat /tmp/started 2>/dev/null || echo "$now")
[ $((now - started)) -lt "$max" ] && exit 0
echo "no successful backup since container start (>26h)" >&2
exit 1
