/**
 * What a failed sign-in costs before the next attempt is answered.
 *
 * The sign-in path used to stop resolving a valid membership number after five failed attempts in fifteen minutes,
 * whoever made them and from wherever. A membership number is printed on certificates and rosters, so five wrong
 * passwords from any address locked a named child out of his own account — and because nothing counted the address, one
 * client could spend five attempts on every account in the register without meeting a limit at all.
 *
 * The policy is time, not access: each consecutive failure doubles the wait, from one second to a ceiling, on both the
 * identifier and the address, and a successful sign-in clears the identifier's count. The address has a higher ceiling
 * of its own, because a spray is what many failures from one address looks like. Nothing is ever permanently locked.
 *
 * The counts come from `app.login_backoff` (0309); the ladder lives here, where it is testable without a database.
 */
export const BACKOFF_STEP_MS = 1000;
export const BACKOFF_CEILING_MS = 8000;
export const ADDRESS_FAILURES_BEFORE_CEILING = 25;
export const ADDRESS_CEILING_MS = 30000;

function count(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function backoffMilliseconds(identifierFailures: number, addressFailures: number): number {
  const identifier = count(identifierFailures);
  const address = count(addressFailures);
  const worst = Math.max(identifier, address);
  // 1s, 2s, 4s, 8s, then 8s: the first failure costs a second, and the ladder stops at the ceiling.
  const ladder = worst === 0 ? 0 : Math.min(BACKOFF_CEILING_MS, BACKOFF_STEP_MS * 2 ** (worst - 1));
  // A spray: many failures from one address, whatever the identifier. It is answered slowly rather than refused, so a
  // group behind one network still signs in — it just cannot be used as a bulk oracle.
  const addressCeiling = address >= ADDRESS_FAILURES_BEFORE_CEILING ? ADDRESS_CEILING_MS : 0;
  return Math.max(ladder, addressCeiling);
}
