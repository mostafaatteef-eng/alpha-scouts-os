import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../../src/app/i18n';
import { PREVIEWS, PREVIEW_SENTINEL } from '../../src/app/preview/registry';
import { previewHref } from '../../src/app/preview/links';
import { PreviewScreen } from '../../src/app/pages/PreviewScreen';

/**
 * The development preview: one route that draws any screen over fixed fixtures, and the two rules that keep it honest —
 * it covers every preview page, and it never reaches a production bundle.
 */
const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dev/preview/:screen" element={<PreviewScreen />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the development preview', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('registers every preview page that exists', () => {
    // A preview page that is not in the registry is a screen nobody can review from one route.
    const pages = readdirSync('src/app/pages')
      .filter((name) => name.endsWith('Preview.tsx'))
      .map((name) => name.replace('.tsx', ''))
      .sort();
    const registered = PREVIEWS.map((entry) => entry.source).sort();
    expect(registered).toEqual(pages);
  });

  it('has one entry per key, and every entry has a label and a source', () => {
    const keys = PREVIEWS.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of PREVIEWS) {
      expect(entry.label.trim(), entry.key).not.toBe('');
      expect(entry.source.endsWith('Preview'), entry.key).toBe(true);
      expect(entry.key).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('draws the screen it was asked for, under a strip that says the data is fixed', async () => {
    at('/dev/preview/register');
    expect(await screen.findByText('معاينة تطوير')).toBeInTheDocument();
    expect(screen.getByText('كشف الحضور')).toBeInTheDocument();
    expect(screen.getByText('داتا ثابتة — مش من السيرفر')).toBeInTheDocument();
  });

  it('lists the screens instead of guessing when the key is unknown', () => {
    at('/dev/preview/does-not-exist');
    expect(screen.getByText('الشاشات اللي بتتراجع من هنا')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'كشف الحضور' })).toHaveAttribute('href', '/dev/preview/register');
  });

  it('is registered only in a development build', () => {
    const routes = readFileSync('src/app/routes.tsx', 'utf8');
    const lines = routes.split('\n').filter((line) => line.includes('dev/preview'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toContain('import.meta.env.DEV');
  });

  it('is refused in a production bundle by the bundle check', () => {
    const check = readFileSync('scripts/check-bundle.mjs', 'utf8');
    expect(check).toContain(PREVIEW_SENTINEL);
    // The registry is the only place the sentinel exists, so finding it in `dist` means the registry was built.
    const registry = readFileSync('src/app/preview/registry.tsx', 'utf8');
    expect(registry).toContain(`'${PREVIEW_SENTINEL}'`);
    expect(check).toMatch(/is a development preview chunk/);
  });
});

describe('a click inside the preview stays inside the preview', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('maps a real path to the preview that draws the same screen, keeping the query', () => {
    expect(previewHref('/leader/attendance?meeting=m-2')).toBe('/dev/preview/register?meeting=m-2');
    expect(previewHref('/admin/members')).toBe('/dev/preview/members');
    expect(previewHref('/admin/members/6f9a2c10-5a45-4d35-b10c-3c2b8c5e8d10')).toBe('/dev/preview/member-detail');
    expect(previewHref('/leader')).toBe('/dev/preview/centre');
  });

  it('leaves a path it cannot draw alone, so a real link still works', () => {
    expect(previewHref('/login')).toBeNull();
    expect(previewHref('https://example.com')).toBeNull();
    expect(previewHref('//example.com')).toBeNull();
    expect(previewHref('#anchor')).toBeNull();
  });

  it('navigates within the preview when the screen’s own link is clicked', async () => {
    render(
      <MemoryRouter initialEntries={['/dev/preview/centre']}>
        <Routes>
          <Route path="/dev/preview/:screen" element={<PreviewScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    const [link] = await screen.findAllByRole('link', { name: 'افتح الكشف' });
    await userEvent.click(link);
    // Still on the preview route, with the meeting carried over.
    expect(await screen.findByText('كشف الحضور')).toBeInTheDocument();
    expect(window.location.hash).not.toContain('/leader/attendance');
  });

  it('draws the register with rows, states and a save button that is off until something changes', async () => {
    render(
      <MemoryRouter initialEntries={['/dev/preview/register?meeting=m-2']}>
        <Routes>
          <Route path="/dev/preview/:screen" element={<PreviewScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    // The fixture's twelve members, with the four states and a corrected row.
    expect(await screen.findByText('أحمد علي')).toBeInTheDocument();
    expect(screen.getByText('صحّحها أ. هالة')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'احفظ الكشف' });
    expect(save).toBeDisabled();
    const group = screen.getByRole('group', { name: 'حالة طه رمضان' });
    await userEvent.click(within(group).getByRole('button', { name: 'غايب' }));
    expect(screen.getByRole('button', { name: 'احفظ الكشف' })).toBeEnabled();
  });
});
