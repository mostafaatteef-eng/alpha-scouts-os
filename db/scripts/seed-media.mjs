#!/usr/bin/env node
// Uploads the seed media into the public bucket.
//
// The migration creates the rows and the bucket; this script puts the bytes there. It runs once, with a
// service role key, from a machine that has the files — the application never holds that key, and the
// browser uploads as a signed-in user under the bucket's own policy.
//
// Usage:
//   SUPABASE_URL=https://<project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> node db/scripts/seed-media.mjs
//
// Idempotent: an object that already exists with the same byte size is left alone.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..', '..');
const dir = path.join(root, 'db', 'seed-media');
const bucket = 'media-public';

const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY ?? '';

if (!url || !key) {
  console.error('seed-media: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}

const files = (await readdir(dir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
if (!files.length) {
  console.error(`seed-media: no images in ${dir}`);
  process.exit(2);
}

let uploaded = 0;
let skipped = 0;
let failed = 0;

for (const file of files) {
  const body = await readFile(path.join(dir, file));
  const head = await fetch(`${url}/storage/v1/object/public/${bucket}/${file}`, { method: 'HEAD' });
  const existing = Number(head.headers.get('content-length') ?? '0');
  if (head.ok && existing === body.byteLength) {
    console.log(`skip    ${file} (already stored, ${body.byteLength} bytes)`);
    skipped++;
    continue;
  }

  const res = await fetch(`${url}/storage/v1/object/${bucket}/${file}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'image/jpeg',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-upsert': 'true',
    },
    body,
  });
  if (!res.ok) {
    failed++;
    console.error(`FAIL    ${file}: ${res.status} ${await res.text()}`);
    continue;
  }

  const check = await fetch(`${url}/storage/v1/object/public/${bucket}/${file}`, { method: 'HEAD' });
  const size = Number(check.headers.get('content-length') ?? '0');
  if (!check.ok || size !== body.byteLength) {
    failed++;
    console.error(`FAIL    ${file}: uploaded but the public object reads ${size} bytes (expected ${body.byteLength})`);
    continue;
  }
  console.log(`upload  ${file} (${size} bytes, verified public)`);
  uploaded++;
}

console.log(`\nseed-media: ${uploaded} uploaded, ${skipped} already present, ${failed} failed of ${files.length}`);
process.exit(failed ? 1 : 0);
