#!/usr/bin/env node
// Pre-verify guard: the manifest and the code agree.
//
// Two failures this catches, both of which have already happened here:
//   * a package declared and never imported. It costs install time, download size and audit surface for nothing, and it
//     makes "what does this application depend on" unanswerable from the code. Fourteen of twenty-five runtime
//     dependencies were in that state when this check was written, because the Stage-0 baseline listed a stack the
//     implementation did not take.
//   * a package imported and not declared. That resolves today only because some other package happens to depend on it,
//     and it breaks the day that package stops — a phantom dependency.
//
// Usage: node scripts/check-deps.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const declared = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

// Packages used somewhere this scan cannot see, each with the reason. Keep this list short and justified: it is the
// place where "we know better than the scanner" is written down and reviewed.
const ALLOWLIST = {
  // Loaded by the runtime and the toolchain, never imported by application code.
  typescript: 'the compiler, invoked by tsc',
  vite: 'the dev server and bundler, invoked by its CLI',
  vitest: 'the test runner, invoked by its CLI',
  '@playwright/test': 'the browser test runner, invoked by its CLI',
  '@vitest/coverage-v8': 'the coverage provider, selected by configuration',
  tailwindcss: 'the stylesheet engine, consumed from CSS rather than imported',
  'tw-animate-css': 'a CSS plugin, imported from CSS',
  '@tailwindcss/vite': 'the Vite plugin, registered by the build configuration',
  '@types/node': 'types for the Node APIs used by scripts and configuration',
  '@types/react': 'types for React, no runtime import',
  '@types/react-dom': 'types for React DOM, no runtime import',
  eslint: 'the linter, invoked by its CLI',
  globals: 'consumed by the linter configuration',
  'typescript-eslint': 'consumed by the linter configuration',
  'eslint-plugin-react-hooks': 'consumed by the linter configuration',
  'eslint-plugin-react-refresh': 'consumed by the linter configuration',
  jsdom: 'the test environment, selected by configuration',
  '@testing-library/dom': 'a peer of @testing-library/react, which is what the tests import',
  playwright: 'imported by the E2E harness; ships as a dependency of @playwright/test',
  'playwright-core': 'the same driver, imported by the harness beside it',
};

/** A specifier is a package when it looks like one. Prose in a comment is not an import. */
const PACKAGE_NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i;

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'playwright-report', 'test-results']);
const SCANNED = /\.(ts|tsx|mjs|cjs|js|jsx|css|html)$/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SCANNED.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(root);
const specifierPatterns = [
  /from\s+['"]([^'"]+)['"]/g,
  /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /@import\s+(?:url\()?['"]([^'"]+)['"]/g,
  /@plugin\s+['"]([^'"]+)['"]/g,
  /^\s*import\s+['"]([^'"]+)['"]/gm,
];

const used = new Set();
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const pattern of specifierPatterns) {
    for (const match of text.matchAll(pattern)) {
      const specifier = match[1];
      if (!specifier || specifier.startsWith('.') || specifier.startsWith('/')) continue;
      if (specifier.startsWith('node:') || specifier.includes('://')) continue;
      const segments = specifier.split('/');
      const name = specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0];
      if (!PACKAGE_NAME.test(name)) continue;
      used.add(name);
    }
  }
}

const problems = [];

const unused = Object.keys(declared)
  .filter((name) => !used.has(name) && !(name in ALLOWLIST))
  .sort();
for (const name of unused) problems.push(`declared and never imported: ${name}`);

const undeclared = [...used]
  .filter((name) => !(name in declared) && !(name in ALLOWLIST))
  .filter((name) => !['node', 'react', 'react-dom', 'react-is'].includes(name))
  .sort();
for (const name of undeclared) problems.push(`imported and not declared: ${name}`);

const staleAllowlist = Object.keys(ALLOWLIST).filter((name) => !(name in declared) && !used.has(name));
for (const name of staleAllowlist) problems.push(`allowlisted but not declared any more: ${name}`);

if (problems.length > 0) {
  console.log('check-deps: the manifest and the code disagree');
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exit(1);
}
console.log(`check-deps: ${Object.keys(declared).length} declared, ${used.size} imported, none unaccounted for`);
