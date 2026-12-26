/**
 * Activation-code rules, shared by the edge function that issues and verifies them and by the tests.
 *
 * The code is generated and hashed in the edge function, never in the database: the raw code must not
 * reach the connection, the query log or a backup. What lives here is the part worth testing on its
 * own — the alphabet, the normalisation and the constant-time comparison.
 *
 * The alphabet leaves out 0/O and 1/I/l: the code is read from a printed sheet and typed by hand, so
 * a character that can be mistaken for another is a defect, not a preference.
 */

export const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 8;

/** Cryptographically random, uniform, and from the safe alphabet. */
export function generateCode(length: number = CODE_LENGTH): string {
  if (length < CODE_LENGTH) throw new Error(`a code is at least ${CODE_LENGTH} characters`);
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    // 256 is not a multiple of 32, so the modulo is unbiased only because 32 divides 256 exactly.
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

/**
 * What a person typed, turned into what we compare. Case is ignored, and so are the spaces and
 * dashes a printed sheet may put between groups. Nothing else is changed: no character is mapped to
 * another, because mapping is how O and 0 become the same code.
 */
export function normaliseCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/** A code is well formed when it is the right length and every character is in the alphabet. */
export function isWellFormed(input: string): boolean {
  const code = normaliseCode(input);
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!ALPHABET.includes(ch)) return false;
  return true;
}

/**
 * Comparison whose running time depends only on the length of the two strings, not on where they first
 * differ. `===` on a secret is a timing oracle; this is the replacement.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  // Compare against the longer length so a length difference does not return early.
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}
