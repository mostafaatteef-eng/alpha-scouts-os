/**
 * The caller's address, as the platform saw it — not as the caller claims it.
 *
 * `x-forwarded-for` is a list that each proxy appends to, and the caller writes the first entry: a request that sends
 * `X-Forwarded-For: 1.2.3.4` reaches the function as `1.2.3.4, <the address the edge saw>`. Reading the first entry is
 * therefore reading a value the caller chose. Both public functions did exactly that, and every decision keyed on the
 * address — the flood ceiling in `activation-activate`, the recorded address in `membership-signin` — was optional for
 * anyone who typed a header.
 *
 * The order below reads the headers a proxy sets and overwrites first, and then the last hop of the chain, which is the
 * one the nearest proxy appended. A caller can add entries to the left; it cannot remove the entry added for it.
 */
export function clientAddress(request: Request): string | null {
  const cloudflare = request.headers.get('cf-connecting-ip')?.trim();
  if (cloudflare) return cloudflare;

  const chain = request.headers.get('x-forwarded-for');
  if (chain) {
    const hops = chain
      .split(',')
      .map((hop) => hop.trim())
      .filter((hop) => hop.length > 0);
    // The last hop is the address the edge added. It is the only entry in the list the caller did not write.
    if (hops.length > 0) return hops[hops.length - 1];
  }

  // A reverse proxy that replaces rather than appends sets this one. It is read last because a proxy that merely
  // passes it through would make it the caller's value again.
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp && realIp.length > 0 ? realIp : null;
}
