#!/usr/bin/env node
// Pre-deploy guard: the browser bundle is public. Fail the build if a privileged
// credential reached it, and confirm the host files the deployment depends on exist.
// Usage: node scripts/check-bundle.mjs [distDir]
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const problems = [];
const notes = [];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const files = await walk(dist).catch(() => {
  console.error(`check-bundle: ${dist} does not exist — run the build first`);
  process.exit(2);
});

// The Supabase client library legitimately contains the words "service_role" and
// "sb_secret_" as part of its own key handling, so a bare word match would fail every
// build. These patterns match a real credential, not the library's vocabulary.
const FORBIDDEN = [
  { pattern: /sb_secret_[A-Za-z0-9_-]{16,}/, label: 'a secret API key (sb_secret_...)' },
  { pattern: /SUPABASE_SERVICE_ROLE_KEY/, label: 'the service role environment variable' },
  { pattern: /SUPABASE_DB_PASSWORD/, label: 'the database password variable' },
  { pattern: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/, label: 'a database connection string with a password' },
];

let scanned = 0;
for (const file of files) {
  if (!/\.(js|mjs|css|html|json|map)$/.test(file)) continue;
  const text = await readFile(file, 'utf8');
  scanned += 1;
  for (const { pattern, label } of FORBIDDEN) {
    if (pattern.test(text)) problems.push(`${path.relative(dist, file)} contains ${label}`);
  }
  // The development preview renders every screen with fixed fixtures. It must not reach a public bundle: a page that
  // draws invented members is exactly the fake data the project forbids, and it would be reachable by URL.
  if (text.includes('asos-dev-preview-only')) {
    problems.push(`${path.relative(dist, file)} contains the development preview registry`);
  }
  // Any JWT in the bundle must be an anon/publishable key, never a service role token.
  for (const match of text.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g)) {
    try {
      const payload = JSON.parse(Buffer.from(match[0].split('.')[1], 'base64url').toString('utf8'));
      if (payload.role && payload.role !== 'anon') {
        problems.push(`${path.relative(dist, file)} embeds a JWT with role "${payload.role}"`);
      } else {
        notes.push(`${path.relative(dist, file)} embeds an anon key (public by design)`);
      }
    } catch {
      /* not a decodable JWT: ignore */
    }
  }
}

// A chunk named after a preview is a preview that was built. Names are checked as well as contents, because a lazy
// import that escaped the `import.meta.env.DEV` guard produces a chunk even when the sentinel is tree-shaken.
for (const file of files) {
  if (/Preview[-.]/.test(path.basename(file))) {
    problems.push(`${path.relative(dist, file)} is a development preview chunk`);
  }
}

for (const required of ['index.html', '404.html', '.nojekyll']) {
  const present = await stat(path.join(dist, required)).then(() => true).catch(() => false);
  if (!present) problems.push(`missing ${required} in the build output`);
}

console.log(`check-bundle: scanned ${scanned} files in ${path.basename(dist)}`);
for (const note of [...new Set(notes)]) console.log(`  note: ${note}`);
if (problems.length) {
  for (const problem of problems) console.error(`  FAIL: ${problem}`);
  process.exit(1);
}
console.log('check-bundle: no privileged credential in the bundle; no development preview; host files present');
