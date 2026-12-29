import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The route check, against the case that got past it.
 *
 * `portals.ts` carried a note saying the parent portal's «الموافقات» screen lives on `/parent/consents`. No such route
 * has ever existed, and the check passed for a day because it read string literals and not comments. A comment is a claim
 * about the system written by the hand that did the work, so it is exactly the kind of record that has to be read against
 * the artefact — this test holds the check to that.
 */
const tree = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), 'routes-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(root, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
};

const run = (root: string): { status: number; out: string } => {
  try {
    const out = execFileSync('node', [path.resolve('scripts/check-routes.mjs')], {
      env: { ...process.env, ASOS_ROOT: root },
      encoding: 'utf8',
    });
    return { status: 0, out };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

const ROUTER = `export const router = [
  { path: '/', element: <Root /> },
  { path: 'parent', lazy: async () => ({ Component: ParentHome }) },
  { path: '*', element: <NotFound />, handle: { notFound: true } },
];`;

const NAV = `export const PORTALS = {
  parent: { nav: [
    { key: 'children', path: '/parent', labelKey: 'nav.myChildren', screen: true },
  ] },
};`;

describe('the route check', () => {
  it('passes a tree whose every comment names a route that exists', () => {
    const root = tree({
      'src/app/routes.tsx': ROUTER,
      'src/app/portals.ts': NAV,
      'src/app/pages/ParentHome.tsx': `// The dashboard lives on /parent.\nexport const ParentHome = () => null;\n`,
    });
    const { status, out } = run(root);
    expect(status).toBe(0);
    expect(out).toContain('OK:');
  });

  it('reports a path a comment names that the router does not declare', () => {
    const root = tree({
      'src/app/routes.tsx': ROUTER,
      'src/app/portals.ts': NAV,
      'src/app/pages/ParentHome.tsx': `// The parent portal keeps its own «الموافقات» entry on \`/parent/consents\`.\nexport const ParentHome = () => null;\n`,
    });
    const { status, out } = run(root);
    // It reports and does not block: the deploy gate must not stop on a static reading.
    expect(status).toBe(0);
    expect(out).toContain('REPORTED');
    expect(out).toContain('/parent/consents');
  });

  it('fails on the same tree when a person runs it strictly', () => {
    const root = tree({
      'src/app/routes.tsx': ROUTER,
      'src/app/portals.ts': NAV,
      'src/app/pages/ParentHome.tsx': `// The parent portal keeps its own «الموافقات» entry on \`/parent/consents\`.\nexport const ParentHome = () => null;\n`,
    });
    const script = path.resolve('scripts/check-routes.mjs');
    let status = 0;
    try {
      execFileSync('node', [script, '--strict'], { env: { ...process.env, ASOS_ROOT: root }, encoding: 'utf8' });
    } catch (error) {
      status = (error as { status?: number }).status ?? 1;
    }
    expect(status).toBe(1);
  });
});
