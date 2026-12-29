#!/usr/bin/env bash
# A database that restores its rows and loses its policies looks healthy and leaks everything.
#
# This is the gate's own assertion, run against the restored copy: an identity with no role reads the member table and must
# see nothing. Two outcomes both prove that - a zero count, or the database refusing the read outright ("permission
# denied for table members"), which is the stronger of the two. Any count above zero fails the drill: a leak is not a
# warning.
set -euo pipefail

URL="${1:?usage: restore-drill-rls.sh <restore-url>}"

# psql exits non-zero when the read is refused, which is a pass here, so the status is captured rather than inherited.
set +e
OUT=$(docker run --rm --network host postgres:17 psql -At "$URL" \
        -c "set role anon; select count(*) from public.members" 2>&1)
STATUS=$?
set -e

echo "restored copy, read as an identity with no role: ${OUT} (psql exit ${STATUS})"

case "${OUT}" in
  ''|*[!0-9]*)
    if printf '%s' "${OUT}" | grep -qi 'permission denied'; then
      VERDICT="the read was refused, which is the policy holding"
    else
      echo "the drill could not establish what an identity with no role sees: ${OUT}"
      exit 1
    fi
    ;;
  *)
    if [ "${OUT}" != "0" ]; then
      echo "LEAK: an identity with no role can read ${OUT} member rows from the restored copy"
      exit 1
    fi
    VERDICT="an identity with no role reads members and sees 0 rows"
    ;;
esac

{
  echo "### Row level security after restore"
  echo ""
  echo "${VERDICT}."
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
echo "${VERDICT}"
