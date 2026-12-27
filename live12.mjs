import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svc = JSON.parse(readFileSync('/tmp/svc.json', 'utf8')).password;
const BASE = 'https://mostafaatteef-eng.github.io/alpha-scouts-os/';
const b = await chromium.launch({ channel: 'chrome' });
const out = [];
for (const [label, w, h] of [['320', 320, 568], ['390', 390, 844], ['1440', 1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  await p.goto(BASE + '?x=' + Date.now(), { waitUntil: 'load' });
  const signIn = await p.evaluate(async (key) => {
    const base = 'https://stuqksfglmttcgidjbhs.supabase.co';
    const gl = await fetch(base + '/auth/v1/admin/generate_link', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'mostafa.atteef@gmail.com', type: 'magiclink' }) });
    const g = await gl.json();
    const v = await fetch(base + '/auth/v1/verify', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', token_hash: g.hashed_token }) });
    const vj = await v.json();
    if (!vj.access_token) return 'fail';
    localStorage.setItem('sb-stuqksfglmttcgidjbhs-auth-token', JSON.stringify({ access_token: vj.access_token, refresh_token: vj.refresh_token, expires_in: vj.expires_in, expires_at: vj.expires_at, token_type: 'bearer', user: vj.user }));
    return 'ok';
  }, svc);
  for (const [name, hash] of [['messages', '#/admin/messages'], ['members', '#/admin/members']]) {
    await p.goto(BASE + '?y=' + Date.now() + hash, { waitUntil: 'load' });
    await p.waitForTimeout(4000);
    const m = await p.evaluate(() => {
      const txt = document.body.innerText;
      const nav = [...document.querySelectorAll('nav a, aside a')].map((a) => (a.textContent || '').trim()).filter(Boolean);
      return {
        heading: (document.querySelector('h1') || {}).innerText || null,
        messagesInNav: nav.includes('الرسائل'),
        navSample: nav.slice(0, 12),
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        hasError: txt.includes('Unexpected Application Error') || txt.includes('حدث خطأ'),
        firstLines: txt.split('\n').slice(0, 6),
      };
    });
    await p.screenshot({ path: `/downloads/live12-${label}-${name}.png` });
    out.push({ label, name, signIn, ...m });
  }
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close();
