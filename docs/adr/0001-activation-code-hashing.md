# ADR 0001 — Activation codes are hashed with PBKDF2-HMAC-SHA256, not bcrypt

**Date:** 2026-12-26 · **Status:** accepted · **Supersedes:** the bcrypt choice recorded in `0029` and in the edge functions

## Context

Activation codes become accounts, so the database stores a hash and never the code. The first
implementation used `deno.land/x/bcrypt@v0.4.1` in the edge functions, which is the conventional answer
for password-like secrets.

On the deployed Supabase Edge Runtime that library does not work at all. It calls `new Worker`, and the
runtime does not provide Workers, so both functions threw `ReferenceError: Worker is not defined` on the
first hash. Nothing was issued and nothing could be activated. The failure was invisible in the local
tests, which run the pure rules in Vitest and never load the library.

## Decision

Hash activation codes with **PBKDF2-HMAC-SHA256 from Web Crypto** (`crypto.subtle.deriveBits`).

| Parameter | Value | Why |
|---|---|---|
| Hash | SHA-256 | Available in the runtime, no dependency |
| Iterations | 210,000 | Above the 100,000 floor the owner set; OWASP's current guidance for PBKDF2-SHA256 |
| Salt | 16 random bytes per code | Two members with the same code never share a stored value |
| Derived length | 256 bits | Full digest |
| Comparison | constant time over base64 of the derived bytes | A `===` on a secret is a timing oracle |
| Stored format | `pbkdf2-sha256$<iterations>$<salt>$<derived>` | The parameters travel with the hash, so raising iterations later does not invalidate printed codes |

The code alphabet is 32 symbols over 8 characters, so a code carries 40 bits of entropy and expires
within 7 to 30 days. PBKDF2 at 210,000 iterations is more than enough for that secret; the cost matters
because an attacker who obtains the table would otherwise try codes at full speed.

## Consequences

- No third-party dependency in the hashing path. The only import left in the functions is the Supabase
  client.
- A refusal for a member with no live code still performs one full derivation against a placeholder
  value, so "wrong number" and "wrong code" cost the same time.
- Changing the algorithm later is a migration of stored hashes, not a code change alone. That is cheap
  today (no codes exist in production) and expensive once sheets are printed, which is why the decision
  is recorded now.
- The parameters are asserted by unit tests, and the stored format is tested for tampering.

## Alternatives considered

- **bcrypt via `deno.land/x/bcrypt`** — rejected: unusable on the runtime (Workers).
- **bcrypt via a pure-JS package** — rejected: adds a dependency, and the runtime's Web Crypto is already
  present and faster.
- **Argon2** — rejected for now: no first-party support in the runtime without a WASM dependency, and
  the secret is a short-lived, 40-bit code rather than a long-lived password.
- **SHA-256 with a salt** — rejected: a single fast hash is not acceptable for a value that becomes an
  account.
