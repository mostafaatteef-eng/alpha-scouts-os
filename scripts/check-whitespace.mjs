#!/usr/bin/env node
// Whitespace has cost two deploy reviews already: a blank line at the end of a document and a single trailing
// space in a script both came back after being fixed by hand at deploy time. Hand-fixing is not a process.
//
// This runs over every tracked text file and refuses three things:
//   * trailing spaces or tabs on a line,
//   * more than one newline at the end of a file,
//   * CRLF line endings.
// It uses `git ls-files`, so it checks what ships, not whatever happens to be in the working tree.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const BINARY = /\.(png|jpe?g|webp|gif|ico|pdf|zip|woff2?|ttf|otf|mp4|mp3)$/i;

/**
 * The list of files to check: what git tracks, or — in a build directory with no `.git` — the tree itself,
 * minus the directories that never ship. A copy of the repository that is not a checkout must still be
 * checkable, otherwise this step silently passes exactly where it is run.
 */
function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'coverage', '.vite'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full.replace(/^\.\//, ''));
  }
  return found;
}

let files;
try {
  files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\0').filter(Boolean);
} catch {
  files = walk('.');
}

const problems = [];
for (const file of files) {
  if (BINARY.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // deleted but still listed, or unreadable: not this check's business
  }
  if (text.includes('\r\n')) problems.push(`${file}: CRLF line endings`);

  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (line !== line.replace(/[ \t]+$/, '')) {
      problems.push(`${file}:${index + 1}: trailing whitespace`);
    }
  });

  if (text.length > 0) {
    const trailingNewlines = text.match(/\n+$/)?.[0].length ?? 0;
    if (trailingNewlines > 1) problems.push(`${file}: ${trailingNewlines} newlines at the end of the file`);
    if (!text.endsWith('\n')) problems.push(`${file}: no newline at the end of the file`);
  }
}

if (problems.length > 0) {
  for (const problem of problems.slice(0, 40)) console.error(`FAIL  ${problem}`);
  if (problems.length > 40) console.error(`... and ${problems.length - 40} more`);
  process.exit(1);
}
console.log(`check-whitespace: ${files.length} files clean`);
