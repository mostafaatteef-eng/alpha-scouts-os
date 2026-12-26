#!/usr/bin/env node
// design-system/tokens.json is the source; design-system/tokens.css is generated from it.
// The owner can change the palette (or return to the prompt's provisional one) by editing one
// JSON file, and the stylesheet follows — no screen contains a literal colour.
//
//   node scripts/build-tokens.mjs           write tokens.css from tokens.json
//   node scripts/build-tokens.mjs --check   fail if the two have drifted
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const jsonPath = path.join(root, 'design-system/tokens.json');
const cssPath = path.join(root, 'design-system/tokens.css');

/** Renders the stylesheet. Pure: the same spec always produces the same text. */
export function renderTokensCss(spec) {
  const out = [];
  for (const item of spec.body) {
    if (item.selector) {
      out.push(`${item.selector} {`);
      for (const entry of item.entries) {
        out.push(entry.raw !== undefined ? entry.raw : `  ${entry.name}: ${entry.value};`);
      }
      out.push('}');
    } else {
      out.push(item.raw);
    }
  }
  return `${out.join('\n')}\n`;
}

export function readSpec() {
  return JSON.parse(readFileSync(jsonPath, 'utf8'));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const generated = renderTokensCss(readSpec());
  if (process.argv.includes('--check')) {
    if (readFileSync(cssPath, 'utf8') !== generated) {
      console.error('tokens.css does not match tokens.json. Run: node scripts/build-tokens.mjs');
      process.exit(1);
    }
    console.log('tokens: tokens.css matches tokens.json');
  } else {
    writeFileSync(cssPath, generated);
    console.log(`tokens: wrote ${path.relative(root, cssPath)} from tokens.json`);
  }
}
