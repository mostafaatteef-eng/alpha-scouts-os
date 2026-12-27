/**
 * Why a request failed, said once.
 *
 * Every screen used to collapse every failure into one sentence — «حصلت مشكلة مش معروفة» — because the repository that
 * talked to the database only knew two answers: "forbidden" and "unknown". A member link with a mistyped id, a row that
 * does not exist, a dropped connection and a refused permission all read the same, so the person could not tell a
 * broken link from a broken network from a permission they do not hold, and the only advice was to try again.
 *
 * The classification is made here, from the error the server actually returned, and each screen turns the answer into
 * its own sentence. PostgREST answers with a SQLSTATE in `code`; a fetch that never reached the server has no code and
 * a message from the browser instead, which is why the message is read as well as the code.
 */
export type FailureKind =
  | 'not_configured'
  | 'no_session'
  | 'forbidden'
  | 'invalid_identifier'
  | 'not_found'
  | 'network'
  | 'unknown';

/** The part of a PostgREST or fetch error this module reads. */
export interface FailureError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

const NETWORK_MESSAGE = /failed to fetch|fetch failed|networkerror|network request failed|load failed|err_internet|timed? ?out|abort(ed)?|connection (closed|reset|refused)|econnrefused|enotfound/i;

/**
 * A row that was asked for and is not there. PostgREST answers `PGRST116` when `.single()` finds none or several;
 * `PGRST202` when the function does not exist, which is a deployment fault, not a missing row.
 */
const NOT_FOUND_CODES = new Set(['PGRST116']);

/** SQLSTATE values that mean the connection, not the request. */
const NETWORK_CODES = new Set(['08000', '08003', '08006', '08001', '08004', '57P01']);

export function classifyFailure(error: FailureError | null | undefined): FailureKind {
  if (!error) return 'unknown';
  const code = (error.code ?? '').trim();
  const message = error.message ?? '';

  // The server said no. This is the only classification that is also a decision, so it is checked first.
  if (code === '42501' || /permission denied|row-level security|not allowed/i.test(message)) return 'forbidden';

  // A uuid that is not a uuid: the identifier in the address is wrong, and no retry will fix it.
  if (code === '22P02' || /invalid input syntax for type uuid/i.test(message)) return 'invalid_identifier';

  if (NOT_FOUND_CODES.has(code)) return 'not_found';
  if (code === '02000' || /no rows|0 rows/i.test(message)) return 'not_found';

  if (NETWORK_CODES.has(code) || NETWORK_MESSAGE.test(message)) return 'network';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'network';

  return 'unknown';
}

/** The message key a surface names, from the failure it was given. One vocabulary for every screen. */
export function failureKey(namespace: string, kind: FailureKind): string {
  return `${namespace}.${kind}`;
}
