#!/usr/bin/env bash
# A database that restores its rows and loses its policies looks healthy and leaks everything.
#
# This is the gate's own assertion, run against the restored copy: an identity with no role reads the member table and must
# see nothing. `anon` is created by the drill before the restore and holds no grant on members, so a zero here means row
# level security came back with the data. Any non-zero count fails the drill - a warning would be the wrong shape for a
# leak.
set -euo pipefail

URL="${1:?usage: restore-drill-rls.sh <restore-url>}"

seen() {
  docker run --rm --network host postgres:17 psql -At "$URL" -c "set role anon; select count(*) from public.members" \
    | tr -d '[:space:]'
}

MEMBERS=$(seen)
echo "an identity with no role reads ${MEMBERS} rows from members"
{
  echo "### Row level security after restore"
  echo ""
  echo "an identity with no role reads members and sees **${MEMBERS}** rows."
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"

if [ "${MEMBERS}" != "0" ]; then
  echo "LEAK: an identity with no role can read ${MEMBERS} member rows from the restored copy"
  exit 1
fi
echo "row level security came back with the data"
