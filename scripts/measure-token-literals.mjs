#!/usr/bin/env node
/**
 * How many colour values the app's stylesheets spell out instead of taking from the token layer.
 *
 *   node scripts/measure-token-literals.mjs            print the number and where it lives
 *   node scripts/measure-token-literals.mjs --write    record it as the baseline the test compares against
 *
 * The ratchet has to be measured, not remembered. A literal in the test is a number somebody typed on a tree that no
 * longer exists — the first version of this was calibrated at 209 on a branch and read 405 on main, so the gate failed
 * for the wrong reason on its first run. This script is the only way the number is written: it reads the tree in front
 * of it, records the commit it measured, and the test compares the tree against that record and names this command in
 * its failure message. Run it after a pass that lowers the count; never edit the baseline by hand.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LITERAL = /(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))/g;
const BASELINE = join(process.cwd(), 'tests/unit/tokens-leak.baseline.json');

const files = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file.endsWith('.css'));

let total = 0;
const perFile = [];
for (const file of files) {
  const count = (readFileSync(join(process.cwd(), file), 'utf8').match(LITERAL) ?? []).length;
  if (count > 0) perFile.push([file, count]);
  total += count;
}

const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
console.log(`hard-coded colour values: ${total} in ${perFile.length} of ${files.length} stylesheets`);
for (const [file, count] of perFile.sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${String(count).padStart(4)}  ${file}`);

if (process.argv.includes('--write')) {
  writeFileSync(BASELINE, `${JSON.stringify({ literals: total, files: perFile.length, measuredOn: head, measuredAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
  console.log(`baseline written: ${total} at ${head}`);
}
