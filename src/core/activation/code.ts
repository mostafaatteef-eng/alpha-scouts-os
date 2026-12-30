/**
 * The activation code, generated and hashed in the browser.
 *
 * `supabase/functions/_shared/activation.ts` owns these rules for the member path, where the edge function
 * does the work. A guardian is registered from the admin's screen, and this environment has no route to
 * deploy a new edge function, so the browser is where the code is made. The rules are therefore stated
 * twice, and the second copy is the risk: a code hashed here with a different alphabet, normalisation or
 * iteration count would still look like a code and would never activate.
 *
 * `tests/unit/activation-code.test.ts` is the answer to that risk: it hashes here and verifies with the
 * shared module's own `verifyCode`, so the two copies cannot drift apart without a red test.
 */

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_PREFIX = 'pbkdf2-sha256';

const encoder = new TextEncoder();

/** The same alphabet as the shared module: no 0/O, no 1/I/l, because the code is typed by hand. */
export function generateActivationCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function normaliseActivationCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

async function derive(code: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = new Uint8Array(new ArrayBuffer(salt.byteLength));
  saltBytes.set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$<iterations>$<salt>$<derived>`, the format `_shared/activation.ts` verifies. */
export async function hashActivationCode(code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derive(normaliseActivationCode(code), salt);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}
