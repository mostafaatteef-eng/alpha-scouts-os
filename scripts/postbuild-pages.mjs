#!/usr/bin/env node
// GitHub Pages post-build step.
//
// 1. Copies index.html to 404.html: Pages serves that file for an unknown path, so a
//    deep link or a refresh still loads the application instead of a Pages 404. The
//    app uses a hash router today and does not need it, but it costs nothing and it
//    keeps the deploy correct if routing ever moves to the History API.
// 2. Confirms the base path the build actually used, so a wrong VITE_BASE_PATH shows
//    up here rather than as a blank page on the live URL.
// Usage: node scripts/postbuild-pages.mjs [distDir]
import { copyFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const indexPath = path.join(dist, 'index.html');

await stat(indexPath).catch(() => {
  console.error(`postbuild-pages: ${indexPath} does not exist — run the build first`);
  process.exit(2);
});
await copyFile(indexPath, path.join(dist, '404.html'));

const html = await readFile(indexPath, 'utf8');
const assets = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((m) => m[1]);
const base = assets.length > 0 ? assets[0].replace(/assets\/.*$/, '') : '(no assets found)';
console.log(`postbuild-pages: 404.html written; asset base "${base}"`);
if (assets.some((a) => a.startsWith('/assets/'))) {
  console.log('  note: assets are referenced from the site root. Set VITE_BASE_PATH for a sub-path deployment.');
}
