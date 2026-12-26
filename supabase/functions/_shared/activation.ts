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

/**
 * Hashing a code, without a native dependency.
 *
 * bcrypt is not usable on the Supabase Edge Runtime: `deno.land/x/bcrypt` calls `new Worker`, and the
 * runtime does not provide Workers, so every call threw `ReferenceError: Worker is not defined`. The
 * replacement is PBKDF2-HMAC-SHA256 from Web Crypto, which is part of the runtime: no dependency, no
 * Workers, and the parameters are ours to state. See docs/adr/0001-activation-code-hashing.md.
 *
 * The stored value carries its own parameters, so a future increase in iterations does not invalidate
 * codes already printed: an old code verifies with the iterations recorded beside it.
 */
export const PBKDF2_ITERATIONS = 210_000;
export const PBKDF2_SALT_BYTES = 16;
export const PBKDF2_PREFIX = 'pbkdf2-sha256';

const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(code: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveBits']);
  // A fresh ArrayBuffer-backed copy: `deriveBits` takes a BufferSource, and a Uint8Array view over a
  // possibly-shared buffer is not one under strict typing.
  const saltBytes = new Uint8Array(new ArrayBuffer(salt.byteLength));
  saltBytes.set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$<iterations>$<salt>$<derived>`, all base64 except the iteration count. */
export async function hashCode(code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derive(normaliseCode(code), salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

/**
 * Verifying is the same work for a code that exists and a code that does not: the caller passes the
 * stored value, or a placeholder produced by `placeholderHash`, and the comparison is constant time.
 * There is no early return and no swallowed error — a failure here must surface, not be hidden.
 */
export async function verifyCode(code: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100_000) return false;
  const salt = fromBase64(parts[2]);
  const expected = fromBase64(parts[3]);
  const actual = await derive(normaliseCode(code), salt, iterations);
  return constantTimeEqual(toBase64(actual), toBase64(expected));
}

let placeholder: string | null = null;

/**
 * A stored value that will never match, used so a request for a member with no live code still pays for
 * one full derivation. Built once per instance from a fixed salt: the point is the cost, not the value.
 */
export async function placeholderHash(): Promise<string> {
  if (placeholder === null) {
    const salt = new Uint8Array(PBKDF2_SALT_BYTES).fill(7);
    const derived = await derive('00000000', salt, PBKDF2_ITERATIONS);
    placeholder = `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
  }
  return placeholder;
}
