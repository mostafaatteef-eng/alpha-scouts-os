# SECURITY.md — ALPHA SCOUTS OS (ASOS)

**Stage:** implementation in progress — some controls are present in the repository and deployed application; hosted Supabase enforcement remains gated on reviewed migrations.
**Version:** 0.2 — 2026-12-27

This system holds personal data about **children** and their families. That sets the bar: the default posture is deny, the minimum data collected, and every access to sensitive data recorded.

---

## 1. What we are protecting

| Asset | Sensitivity | Why it matters |
|---|---|---|
| Member identity data (names, birth dates, school, photos) | High | Identifies minors |
| Health records, allergies, medication, emergency contacts | Critical | Harm if leaked or wrong; used in an emergency |
| Guardian contact details | High | Enables targeting families |
| National ID copies and birth certificates | Critical | Identity theft |
| Finance records and receipts | High | Fraud, disputes |
| Attendance and location of activities | High | Reveals where children are |
| Account credentials and sessions | Critical | Full compromise if stolen |
| Audit log | High | Evidence of who did what |

---

## 2. Threat model (realistic, not exhaustive)

| Threat | Vector | Control |
|---|---|---|
| Unauthorized access to another unit's or child's data | Guessing URLs, tampering with IDs | Server-side scope checks on every request; UUID identifiers; permission matrix tests |
| Account takeover of a leader or admin | Weak password, phishing, reused password | Argon2id, password policy, MFA for admin/finance, session revocation, lockout |
| Stolen session cookie | Malware, shared device | HTTP-only + Secure + SameSite cookies, short session lifetime, device list and revoke |
| Insider misuse by a leader | Curiosity about a child outside their unit | Least privilege, health-record read logging, audit review |
| Data exposure through files | Public bucket, predictable file paths | Private storage, signed short-lived URLs, authorization before signing, no directory listing |
| Injection | Untrusted input in SQL or HTML | Parameterised queries only, schema validation, output escaping, CSP |
| Abuse of the public enrollment form | Spam, flooding | Rate limiting, bot challenge, no email enumeration, server-side validation |
| Loss of data | Provider failure, human error | Daily backups, tested restore, append-only audit |
| Supply-chain compromise | Malicious npm package | Lockfile, minimal dependency set, dependency review before adding |
| Public exposure of an admin portal | Misconfigured deploy | Authentication required at the route level; staging password-protected; no admin link on public pages |

Out of scope for v1: advanced persistent threats, physical security of the organization's devices, and denial-of-service beyond provider-level protection.

---

## 3. Authentication

- Passwords hashed with **Argon2id** (memory-hard parameters reviewed at implementation time), never reversible, never logged.
- Password policy: minimum length 10, block the top-1000 common passwords, no forced rotation (rotation causes weak passwords), forced reset on suspected compromise.
- **MFA (TOTP)** is mandatory for administration and finance roles in the target policy. PR #26 implements the Supabase Auth enrollment/challenge flow and an AAL2 gate in the central database permission functions; this is not active on production until migration 0153 is reviewed and applied. Leaders remain optional.
- Sessions: random 256-bit token, stored hashed, `HttpOnly; Secure; SameSite=Lax`, idle timeout 8 hours for members/parents and 30 minutes for privileged roles, absolute lifetime 30 days.
- Login throttling with progressive delay; no user enumeration in error messages or timing.
- Invitation links: single-use, hashed at rest, expire in 7 days, bound to the invited identifier.
- Logout revokes the session server-side. An administrator can revoke all sessions of a user.

---

## 4. Authorization (rule 14)

- **Every** server action, route handler and page loader calls a guard: `requirePermission(permission, scope)`. There is no route that relies on the UI for protection.
- Permissions are declared per module in `permissions.ts`; the matrix of role × permission lives in the database so the organization can adjust it, with the default matrix in code as the seed.
- Data scope is mandatory: `organization | sector | unit | self | own_children`. The data layer requires a scope argument; a missing scope is a compile error, not a silent full-table read.
- Row-level security in PostgreSQL is enabled as defence in depth on the most sensitive tables (health records, documents, messages).
- Privilege checks are tested: for each module, an automated test asserts that a lower role is refused, not merely hidden.
- Sensitive actions (awarding badges, approving expenses, reversing a payment, editing health data, exporting member lists) require a specific permission and are written to the audit log.

---

## 5. Data protection

- **Minimisation:** the enrollment form and member profile collect only fields the programme uses. Optional sensitive fields (national ID) are optional, encrypted, and excluded from exports by default.
- **Field-level encryption** for health data and national ID: AES-256-GCM with keys held in the platform's secret store, never in the database. Encrypted columns are excluded from logs and from generic exports.
- **Access logging:** every read of a health record or a document is recorded (who, when, which member, which fields) — not only writes.
- **Retention:** finance records retained per Egyptian accounting practice *(assumed 5 years)*; withdrawn members' personal data retained 12 months then anonymised; health records deleted when the member leaves, unless a legal requirement says otherwise; audit log retained 5 years.
- **Exports:** any export of member data is permission-gated, logged, and watermarked with the exporter's identity and timestamp.
- **No third-party analytics or AI** receives personal data. No external script tags beyond what is strictly required; ideally none.

---

## 6. Transport and application hardening

- HTTPS only, HSTS with a long max-age once the stable domain is in place; HTTP redirects to HTTPS.
- Security headers: strict Content-Security-Policy (no inline script beyond a hashed allowance), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` denying camera/microphone/geolocation except where a feature needs it.
- CSRF: server actions use framework-level protection plus origin checks; any hand-written mutation endpoint requires an anti-CSRF token.
- Input validation on the server with shared schemas; output escaping by default; no `dangerouslySetInnerHTML` except for sanitised, authored content.
- Uploads: type and size validated on the server by content inspection, not extension; images re-encoded; files served only through signed URLs; no execution path for uploaded content.
- Rate limiting on authentication, the public form, exports and search.
- Errors: users see a reference code; details go to server logs without personal data.

---

## 7. Secrets and configuration

- All secrets in environment variables of the hosting platform, injected at runtime; `.env` is git-ignored and `.env.example` documents the required keys with no values.
- Separate secrets per environment; production secrets are never used locally.
- No secret in a document, a chat, a screenshot or a commit — and none is ever requested through conversation (rule 9).
- Rotation procedure documented for database credentials, session signing keys and encryption keys; rotating the data encryption key requires a re-encryption migration, planned and tested.

---

## 8. Backups and recovery

- Daily automated database backups, 30-day retention; weekly encrypted logical dump to object storage.
- **Restore is tested** at the stage that first deploys, and after any schema change that touches finance.
- Backup access restricted to the owner's accounts; backups contain personal data, so they are encrypted and never downloaded to a laptop casually.

---

## 9. Development-time rules (rule 8 and 9)

- No real member data in development, tests, demos, screenshots or examples. Synthetic data only, clearly marked.
- Synthetic data generator produces realistic Arabic names and plausible records; it must never be mixed with real imports.
- Production imports happen once, into production, by an authorised administrator, from the owner's source file, with a dry-run report first.
- Screenshots shared with the owner during development contain synthetic data only.

---

## 10. Incident response

1. Detect — provider alerts, audit review, a report from a user.
2. Contain — revoke sessions, disable the affected account, rotate secrets, take the affected route offline if needed.
3. Assess — which data, whose, how many, what exposure.
4. Notify — the owner immediately; affected guardians without undue delay where their child's data is involved.
5. Fix — patch, test, deploy, verify.
6. Record — an entry in `CHANGELOG.md` and a post-incident note; audit entries preserved.

---

## 11. Security work that must precede production (gate list)

- [ ] All permission matrix tests green.
- [ ] Health-record and document read logging verified.
- [ ] MFA enforced for administration and finance.
- [ ] Backups running and a restore drill completed.
- [ ] Security headers and CSP verified on the deployed URL.
- [ ] No secret in the repository (scanned).
- [ ] Rate limits verified on login and the public form.
- [ ] Staging protected by authentication.
- [ ] Penetration-style manual pass on the four portals (authorization, IDOR, upload, export).
- [ ] Owner's written approval to expose the admin portal publicly (rule 11).

None of these are done at stage 0.

## Execute grants: revoke first, then grant

A PostgreSQL function is executable by `PUBLIC` the moment it is created. `grant execute ... to
authenticated` does not take that away, so every new function follows three lines in this order:

```sql
revoke all on function <signature> from public;
revoke all on function <signature> from anon, service_role;
grant execute on function <signature> to authenticated;
```

Migration `0023` applies this to the `app.` functions that `0021` and `0022` had left wider, and
`verify-schema.mjs` asserts that no `app.` function is executable by `PUBLIC` or by `anon`.
