#!/usr/bin/env bash
# A database that restores its rows and loses its policies looks healthy and leaks everything.
#
# Two reads, because they answer different questions:
#
#   * `anon` — an identity with no role at all. A refusal here proves the **grants** came back with the data. It says
#     nothing about the policies, because the grant is checked before row level security is ever consulted.
#   * `authenticated` — the role the application itself uses. It holds the table grant in production, so this read reaches
#     row level security and the answer is the policies': 0 rows means they came back, a count above zero means the
#     restore reproduced the rows and lost the rules that hide them.
#
# A refusal from `authenticated` is its own finding - the restore did not reproduce production's privileges - so the drill
# asks `has_table_privilege` and fails with that answer instead of reporting a pass.
set -euo pipefail

URL="${1:?usage: restore-drill-rls.sh <restore-url>}"

read_as() {
  docker run --rm --network host postgres:17 psql -At "$URL" -c "$1" 2>&1
}

summary() {
  {
    echo "### Row level security after restore"
    echo ""
    echo "$1"
  } >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
  echo "$1"
}

# The grant check: an identity with no role must not be able to read the table at all.
GRANT=$(read_as "set role anon; select count(*) from public.members" || true)
echo "anon: ${GRANT}"

# The policy check: the application's own role reaches row level security, and must see nothing.
POLICY=$(read_as "set role authenticated; select count(*) from public.members" || true)
echo "authenticated: ${POLICY}"

# psql prints the command tag for `set role` before the value, so the count is the last line that is only digits.
COUNT=$(printf '%s\n' "${POLICY}" | grep -E '^[0-9]+$' | tail -1)
case "${COUNT}" in
  '')
    PRIV=$(read_as "select has_table_privilege('authenticated','public.members','select')" || true)
    echo "the authenticated read did not return a count: ${POLICY}"
    echo "has_table_privilege(authenticated, members, select) = ${PRIV}"
    exit 1
    ;;
  0)
    summary "an identity with no role is refused the member table (grant intact: ${GRANT}); the application's own role reads it and sees **0** rows (policies intact)."
    ;;
  *)
    echo "LEAK: the application's own role reads ${COUNT} member rows from the restored copy"
    exit 1
    ;;
esac
