#!/usr/bin/env node
// Every route in the tree has a way in, and every menu entry reaches a route that renders.
//
// Twice now a screen was built, imported and shipped, and nobody could get to it: `MeetingsArea` was imported into the
// router and never mounted, and three screens sat in the bundle answering «الصفحة غير موجودة». A green build cannot see
// either, because both compile. This check reads the tree instead of the build: it lists the routes the router declares,
// the entries the portals offer, and the paths the source names, and it fails when a route is named nowhere or a menu
// entry has nothing at the end of it.
//
// It is static on purpose. The live sweep — open each screen on the deployed build and look at it — is `npm run
// test:live`, which needs production and does not belong in the deploy gate.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..');

const failures = [];
const failCheck = (name, detail) => { failures.push(`${name} — ${detail}`); console.log(`FAIL  ${name}  (${detail})`); };
const passCheck = (name, detail = '') => console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);

// ---------------------------------------------------------------- the routes
const routesSrc = readFileSync(path.join(root, 'src/app/routes.tsx'), 'utf8');

/**
 * Each route as the router declares it: its path, and what is at the end of it.
 *
 * A route object is written over several lines, so the unit is the object, not the line: the text runs from the `{`
 * that opens the declaration to the `{` that opens the next one. Reading line by line mistakes a route whose element
 * sits on the next line for one with no element, and it reads the `import.meta.env.DEV` of the route below as if it
 * belonged to this one.
 */
function declarations(src, pattern) {
  const matches = [...src.matchAll(pattern)];
  return matches.map((m, i) => {
    const open = src.lastIndexOf('{', m.index);
    // The declaration ends where the next one begins — at its `path:`, not at its brace, because a route written inside
    // a spread (`...(import.meta.env.DEV ? [{ path: …`) carries its condition before the brace.
    const next = i + 1 < matches.length ? matches[i + 1].index : src.length;
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const lineEnd = src.indexOf('\n', m.index) === -1 ? src.length : src.indexOf('\n', m.index);
    return {
      value: m[1],
      chunk: src.slice(open === -1 ? m.index : open, next),
      line: src.slice(lineStart, lineEnd),
    };
  });
}

const routes = declarations(routesSrc, /path:\s*'([^']+)'/g).map((d) => {
  const raw = d.value;
  const full = raw === '/' ? '/' : raw.startsWith('/') ? raw : `/${raw}`;
  const redirect = /<Navigate\b/.test(d.chunk);
  return {
    path: full,
    // A dev-only route is written on one line, condition and all. Reading the whole declaration would read the dev
    // spread that follows it as if it belonged to this route.
    dev: /import\.meta\.env\.DEV/.test(d.line),
    redirect,
    notFound: /handle:\s*\{\s*notFound:\s*true/.test(d.chunk),
    renders: (/lazy:/.test(d.chunk) || /element:\s*\(?\s*<(?!Navigate)/.test(d.chunk) || /Component:/.test(d.chunk)) && !redirect,
  };
});

const realRoutes = routes.filter((r) => !r.dev && !r.notFound && !r.redirect && r.renders);
const redirects = routes.filter((r) => r.redirect);
const notFoundRoute = routes.find((r) => r.notFound);

// ---------------------------------------------------------------- the menu
const portalsSrc = readFileSync(path.join(root, 'src/app/portals.ts'), 'utf8');
const navEntries = declarations(portalsSrc, /path:\s*'([^']+)'/g).map((d) => ({
  path: d.value,
  screen: /screen:\s*true/.test(d.chunk),
}));

// ---------------------------------------------------------------- the paths the source names
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}
const sourceFiles = walk(path.join(root, 'src')).filter((f) => !f.endsWith('routes.tsx') && !f.endsWith('portals.ts'));

/**
 * A path the source writes, as the shape it can land on.
 *
 * Links are not always literals: a tab bar writes `to: '/admin/permissions'`, an area writes `to={`${base}/patrols`}`,
 * and a detail screen writes `to={`/admin/members/${id}`}`. A template hole, an id and a slug are one segment of
 * anything; a hole at the front can stand for any prefix, because `base` is a path defined in the same file.
 */
const isHole = (seg) => seg.includes('${') || seg.startsWith(':');
function toRegex(p) {
  const clean = p.split('?')[0].split('#')[0];
  const segments = clean.split('/').filter(Boolean);
  // A hole in the first position stands for the whole prefix — `base` is a portal path, not a segment — so it is
  // replaced by an any-prefix rather than by one segment of anything.
  const head = segments.length && isHole(segments[0]) ? segments.shift() : null;
  const body = segments
    .map((seg) => (isHole(seg) ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  const lead = head !== null ? '(?:.*/)?' : '/';
  return new RegExp(`^${lead}${body}$`);
}

const namedPaths = [];
for (const file of sourceFiles) {
  const src = readFileSync(file, 'utf8');
  // A file's own base path, so `${base}/new` is read as the path it is rather than as a hole and a word.
  const bases = {};
  for (const m of src.matchAll(/const\s+([A-Za-z0-9_]+)\s*=\s*['"`](\/[^'"`$]*)['"`]/g)) bases[m[1]] = m[2];
  const resolved = src.replace(/\$\{([A-Za-z0-9_]+)\}(\/[A-Za-z0-9_\-/]*)?/g, (whole, name, tail) =>
    bases[name] !== undefined ? `${bases[name]}${tail ?? ''}` : whole);
  // A template that begins with a hole (`${base}/new`) names a path too: `base` is the portal, chosen at render.
  for (const m of resolved.matchAll(/['"`]((?:\$\{[A-Za-z0-9_.]+\})?\/[A-Za-z0-9_\-/${}.:]*)['"`]/g)) {
    const value = m[1];
    if (value.length < 2 || value === '/') continue;
    namedPaths.push({ value, file: path.relative(root, file), re: toRegex(value) });
  }
}

/**
 * Paths named in a comment.
 *
 * A comment is a claim about the system written by the hand that did the work, and it is how the parent portal's
 * «الموافقات» screen survived a route check for a day: `portals.ts` said the entry lives on `/parent/consents`, and no
 * such route has ever existed. A comment must therefore be checked against the router — but it must never count as a way
 * in, because nobody can click a comment. So these are collected separately: they feed the dead-end check, and they are
 * deliberately absent from `namedPaths`.
 */
const commentedPaths = [];
for (const file of sourceFiles) {
  const src = readFileSync(file, 'utf8');
  const comments = [...src.matchAll(/\/\*([\s\S]*?)\*\/|(^|[^:])\/\/([^\n]*)/g)].map((m) => m[1] ?? m[3] ?? '');
  for (const comment of comments) {
    for (const m of comment.matchAll(/(?:^|[\s(`'"])(\/(?:admin|leader|member|parent|login|mfa|change-password|activate|notifications)(?:\/[A-Za-z0-9_\-:]*)*)/g)) {
      commentedPaths.push({ value: m[1], file: path.relative(root, file), re: toRegex(m[1]) });
    }
  }
}

const routeSegments = (p) => p.split('/').filter(Boolean);
const normaliseRoute = (p) => '/' + routeSegments(p).map((s) => (s.startsWith(':') ? 'x' : s)).join('/');

/**
 * The path with its portal taken off.
 *
 * One screen serves two portals, and the link that names it is written once: `CertificatesTabs` writes `${base}/new`
 * with `base` computed from the portal it is drawing, so the literal in the tree is `/certificates/new` and the routes
 * are `/admin/certificates/new` and `/leader/certificates/new`. Comparing the paths below the portal keeps that link
 * counted for both, which is what it is for.
 */
const PORTAL = /^\/(admin|leader|member|parent)(?=\/|$)/;
const belowPortal = (p) => normaliseRoute(p).replace(PORTAL, '').replace(/^\//, '');
const names = (routePath) => {
  const full = normaliseRoute(routePath);
  const below = belowPortal(routePath);
  return namedPaths.some((n) => n.re.test(full) || (below !== '' && belowPortal(n.value) === below));
};

// ---------------------------------------------------------------- checks

// 1. Every menu entry that renders has a route that renders behind it.
const navRendered = navEntries.filter((n) => n.screen);
const navMissing = navRendered.filter((n) => !realRoutes.some((r) => r.path === n.path));
if (navMissing.length) failCheck('every menu entry reaches a route that renders', navMissing.map((n) => n.path).join(', '));
else passCheck('every menu entry reaches a route that renders', `${navRendered.length} entries`);

// 2. A menu entry that is only a redirect is a promise kept somewhere else.
const navRedirect = navRendered.filter((n) => redirects.some((r) => r.path === n.path));
if (navRedirect.length) failCheck('no menu entry is only a redirect', navRedirect.map((n) => n.path).join(', '));
else passCheck('no menu entry is only a redirect');

// 3. Every route has a way in: a menu entry, or a path the source names.
//    These are the screens that are the way in themselves, so no route above them can offer one.
// `/feedback/:token` is a way in of the same kind as `/activate`: a member opens it from a link a leader sent, with no
// account and no route above it that could offer one. The token in the address is the whole key (0336).
const ENTRY = new Set(['/login', '/mfa', '/change-password', '/activate', '/feedback/:token', '/', '/admin', '/leader', '/member', '/parent', '/notifications']);
// Paths kept alive for links written elsewhere, each with the reason it has no entry of its own. An entry here is a
// decision that the route is meant to be typed, not a way of silencing the check.
const KEPT = new Map([
  ['/admin/settings', 'the settings screen, which still draws the administration portal home below the account card so a saved link lands where it did'],
]);
const unreachable = realRoutes
  .filter((r) => !ENTRY.has(r.path))
  .filter((r) => !KEPT.has(r.path))
  .filter((r) => !navRendered.some((n) => n.path === r.path))
  .filter((r) => !names(r.path))
  .map((r) => r.path);
if (unreachable.length) failCheck('every route in the tree has a menu entry or a link that reaches it', unreachable.join(', '));
else passCheck('every route in the tree has a menu entry or a link that reaches it', `${realRoutes.length} routes`);

// 4. A path the source names that lands on no route is a dead end the same way round.
// Dev routes are declared too: they exist in the dev build, and a preview link that names one is not a dead end.
const declared = [...realRoutes, ...redirects, ...routes.filter((r) => r.notFound || r.dev)].map((r) => r.path);
// Only a path written in the application's own namespace is a route. A path-shaped string inside an xlsx zip entry or a
// published asset is not one, and neither is a design preview's index of screens that are not in the app.
const APP_NAMESPACE = /^\/(admin|leader|member|parent|login|mfa|change-password|activate|notifications|dev)(\/|$)/;
const deadEnds = [];
for (const named of namedPaths) {
  if (!APP_NAMESPACE.test(named.value)) continue;
  if (named.file.startsWith('src/app/preview/')) continue;
  if (!declared.some((d) => named.re.test(normaliseRoute(d)))) deadEnds.push(`${named.value} (${named.file})`);
}
if (deadEnds.length) failCheck('every in-app path lands on a route the router declares', [...new Set(deadEnds)].join(', '));
else passCheck('every in-app path lands on a route the router declares', `${namedPaths.length} paths`);

// 6. A path named in a comment that the router does not declare. This is the check that would have caught
//    `/parent/consents`: the comment described a screen nobody had built.
const declaredPaths = [...realRoutes, ...redirects, ...routes.filter((r) => r.notFound || r.dev)].map((r) => r.path);
const commentedDeadEnds = [];
for (const named of commentedPaths) {
  if (!declaredPaths.some((d) => named.re.test(normaliseRoute(d)))) commentedDeadEnds.push(`${named.value} (${named.file})`);
}
if (commentedDeadEnds.length) {
  failCheck('every path a comment names is a route the router declares', [...new Set(commentedDeadEnds)].join(', '));
} else passCheck('every path a comment names is a route the router declares', `${commentedPaths.length} commented paths`);

// 5. The catch-all is declared.
if (!notFoundRoute) failCheck('the router declares a catch-all', 'no path "*" found');
else passCheck('the router declares a catch-all', notFoundRoute.path);

// It reports; it does not block the deploy. A static reading of the tree can be wrong in the direction of a false alarm
// — a path built from a value no file spells out — and a gate that stops a deploy on a guess teaches people to skip it.
// `--strict` makes the same reading fail, for a person running it by hand.
const strict = process.argv.includes('--strict');
console.log(`\n${failures.length === 0 ? 'OK' : 'REPORTED'}: ${realRoutes.length} routes, ${navRendered.length} menu entries, ${namedPaths.length} named paths`);
if (failures.length) {
  console.log(failures.join('\n'));
  if (strict) process.exit(1);
}
