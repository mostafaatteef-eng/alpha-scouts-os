#!/usr/bin/env node
// Every read a screen makes must be able to fail into a state the screen can draw.
//
// `guard()` is the one place that turns a thrown read into a state (see src/app/guard.ts). This check is what keeps a
// new screen from quietly writing `const rows = await repo.list()` again: an `await` inside a page that is not wrapped
// in `guard(` is a read whose rejection nobody catches, and a screen that catches nothing keeps its spinner for ever.
//
// It is a lexical check, not a type check: it looks backwards from each `await` for an enclosing `guard(` in the same
// statement. That is enough for the shapes these screens use (`await guard(() => repo.x(), …)`, `await guard(...)`),
// and a screen it flags wrongly is a screen whose shape deserves a test of its own anyway.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.env.ASOS_ROOT ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.join(root, 'src', 'app', 'pages');
const ALLOW = new Set([
  // Screens that do not read through a repository: they await something local (a router navigation, a formatter) or
  // they were converted and carry their own try/catch. Each entry says which, so this list cannot grow silently.
]);

const offenders = [];
const LOAD_NAME = /^(load|read|reload|refresh|fetch)[A-Z]?/;

for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx')).sort()) {
  const src = readFileSync(path.join(dir, file), 'utf8');
  if (!/await\s/.test(src)) continue;
  const lines = src.split(/\r?\n/);
  // Which load-shaped function each line sits in. A declaration opens a scope; any line at or left of the declaration's
  // indent that is not blank closes it. Loads are where a screen waits on data, and the rule is about those.
  let scope = null;
  lines.forEach((line, i) => {
    const decl = /^\s*(?:const|let|function)\s+([A-Za-z0-9_]+)\s*(?::[^=]+)?=/.exec(line)
      ?? /^\s*(?:const|let)\s+([A-Za-z0-9_]+)\s*=/.exec(line)
      ?? /^\s*function\s+([A-Za-z0-9_]+)\s*\(/.exec(line);
    const indent = line.length - line.trimStart().length;
    if (decl) {
      if (scope && indent <= scope.indent) scope = null;
      if (LOAD_NAME.test(decl[1])) scope = { name: decl[1], indent };
    } else if (scope && line.trim() !== '' && indent <= scope.indent && !/^\s*[)\]}]/.test(line)) {
      scope = null;
    }
    if (!scope) return;
    const m = /\bawait\s+/.exec(line);
    if (!m) return;
    // The statement is the whole call, not just what precedes `await`: `await guard(...)` puts the guard after it.
    const from = Math.max(0, i - 6);
    const window = lines.slice(from, i).join('\n') + '\n' + line;
    const head = window.split(/[;{}]/).pop() ?? '';
    const tail = lines.slice(i, i + 4).join('\n');
    const statement = head + '\n' + tail.split(/[;{}]/)[0];
    // `.catch(…)` on the promise is the other way a read ends in a state; the badge screens use it. A read inside a
    // try/catch is the third, and it says so on its own line with `guarded: try` - the author asserts the catch is
    // there, which is the one thing a lexical check cannot see.
    if (/guard\s*\(/.test(statement) || /\.catch\s*\(/.test(statement)) return;
    if (/guarded:\s*try/.test(lines[i - 1] ?? '')) return;
    if (ALLOW.has(`${file}:${i + 1}`)) return;
    offenders.push(`${file}:${i + 1}  [${scope.name}]  ${line.trim().slice(0, 100)}`);
  });
}

if (offenders.length) {
  console.error(`FAIL  ${offenders.length} read(s) inside a load function are not wrapped in guard():`);
  offenders.forEach((o) => console.error('  ' + o));
  console.error('      A read that throws leaves the screen in whatever state it was in - usually the spinner.');
  process.exit(1);
}
console.log('PASS  every awaited read inside a load function is wrapped in guard()');
