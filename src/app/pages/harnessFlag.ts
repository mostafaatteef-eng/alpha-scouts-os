
/** The harness flags live in the hash, because the router owns the path. */
export function harnessFlag(name: string): string | null {
  const hash = window.location.hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : window.location.search.replace(/^\?/, '');
  return new URLSearchParams(query).get(name);
}
