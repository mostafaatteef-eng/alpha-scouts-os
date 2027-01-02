import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { PORTALS } from '../../src/app/portals';
import { AccessTabs } from '../../src/app/pages/AccessTabs';
import { MemberImport } from '../../src/app/pages/MemberImport';
import { IMPORT_COLUMNS, parseCsv, toRows } from '../../src/core/import';
import { permissionLabelAr, permissionModuleAr } from '../../src/core/permissions/labels';
import ar from '../../src/app/locales/ar.json';
import en from '../../src/app/locales/en.json';

/**
 * The owner's batch of 2026-12-28, one test per item, so a later change that quietly undoes one of them fails here.
 *
 * Each test names the instruction it holds in place. The screens themselves are exercised in their own files
 * (`transport`, `fees`, `badges`, `member-requirements`, `permissions`, `roles`); this file holds the decisions that
 * are visible in the data the screens are built from — the menu, the catalogue, the template file.
 */
beforeAll(async () => {
  await initI18n('ar');
});

describe('1. «النقل والرحلات» is the camps area now', () => {
  it('names the menu entry and the screen «المعسكرات» in both languages', () => {
    expect(ar.nav.transport).toBe('المعسكرات');
    expect(en.nav.transport).toBe('Camps');
    expect(ar.transport.eyebrow).toBe('المعسكرات');
    expect(ar.transport.tabs.trips).toBe('المعسكرات');
    expect(ar.transport.trips.title).toBe('المعسكرات');
    expect(en.transport.tabs.trips).toBe('Camps');
  });

  it('leaves no trace of the transport-and-trips wording in the menu or the area', () => {
    expect(JSON.stringify({ nav: ar.nav.transport, area: ar.transport })).not.toContain('النقل والرحلات');
    expect(JSON.stringify({ nav: en.nav.transport, area: en.transport })).not.toContain('Transport and trips');
  });

  it('keeps the vehicles and the routes: the content changed, no function did', () => {
    expect(ar.transport.tabs.vehicles).toBe('المركبات والسائقين');
    expect(ar.transport.tabs.routes).toBe('المسارات والمحطات');
    expect(ar.transport.vehicles.title).toBe('المركبات والسائقين');
    expect(ar.transport.routes.title).toBe('المسارات والمحطات');
    expect(ar.transport.participant.boarded).toBe('حضر');
  });
});

describe('2. the money area has subscriptions, not plans', () => {
  it('has no plans tab and no plans texts left', () => {
    expect(Object.keys(ar.fees.tabs)).toEqual(['label', 'subscriptions', 'invoices', 'payment', 'arrears']);
    expect(Object.keys(en.fees.tabs)).toEqual(['label', 'subscriptions', 'invoices', 'payment', 'arrears']);
    expect('plans' in ar.fees).toBe(false);
    expect('plans' in en.fees).toBe(false);
  });

  it('keeps the work under the subscription types, inside the subscriptions screen', () => {
    expect(ar.fees.types.title).toBe('أنواع الاشتراك');
    expect(ar.fees.types.amount).toBe('المبلغ (جنيه)');
    expect(ar.fees.types.instalments).toBe('عدد الأقساط');
    expect(ar.fees.subscriptions.plan).toBe('نوع الاشتراك');
    expect(en.fees.types.title).toBe('Subscription types');
  });
});

describe('3. roles and permissions are one menu entry', () => {
  it('drops the second entry and keeps both screens behind one', () => {
    // The rule is that the roles screen has one entry, not that the capability owns one row: 0401 gave the
    // accounts screen its own entry under the same capability, which is a different screen.
    const entries = PORTALS.admin.nav.filter((item) => item.capability === 'roles');
    const rolesEntries = entries.filter((item) => item.path === '/admin/roles');
    expect(rolesEntries.map((item) => item.key)).toEqual(['roles']);
    expect(rolesEntries[0].path).toBe('/admin/roles');
    expect(entries.filter((item) => item.path === '/admin/accounts').map((item) => item.key)).toEqual(['accounts']);
    expect(ar.nav.roles).toBe('الأدوار والصلاحيات');
  });

  it('draws both screens as tabs, each on the path it always had', () => {
    render(<MemoryRouter initialEntries={['/admin/roles']}><AccessTabs /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'الأدوار' })).toHaveAttribute('href', '/admin/roles');
    expect(screen.getByRole('link', { name: 'الصلاحيات' })).toHaveAttribute('href', '/admin/permissions');
  });
});

describe('4. the permission catalogue reads in Arabic, and the keys do not move', () => {
  const catalogue = readFileSync('supabase/migrations/0012_permission_catalog.sql', 'utf8');
  // Only the module list: the same file seeds the system roles further down, and those are not catalogue modules.
  const moduleBlock = catalogue.slice(catalogue.indexOf('from (values'), catalogue.indexOf('as m(code, name_en)'));
  const modules = [...moduleBlock.matchAll(/\('([a-z_]+)'/g)].map((match) => match[1]);
  const actions = ['view', 'create', 'update', 'archive', 'submit', 'review', 'approve', 'reject', 'export', 'assign', 'manage'];

  it('holds a module in the catalogue for every module the migration seeds', () => {
    expect(modules.length).toBeGreaterThan(15);
    for (const module of modules) expect(permissionModuleAr(module), module).not.toBeNull();
  });

  it('writes every module and action the catalogue holds in Arabic, with no Latin letter', () => {
    for (const module of modules) {
      for (const action of actions) {
        const label = permissionLabelAr(`${module}.${action}`);
        expect(label, `${module}.${action}`).not.toBeNull();
        expect(label as string, `${module}.${action}`).not.toMatch(/[A-Za-z]/);
      }
    }
  });
});

describe('5. the import screen offers the template the validator reads', () => {
  const template = readFileSync('public/templates/member-import-template.csv', 'utf8');

  it('carries exactly the columns the validator reads, in its order', () => {
    const headers = parseCsv(template)[0];
    expect(headers).toEqual([...IMPORT_COLUMNS]);
  });

  it('is read by the same reader the upload uses, with nothing missing and nothing unknown', () => {
    const read = toRows(parseCsv(template));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.missing).toEqual([]);
    expect(read.file.unknown).toEqual([]);
    // A template is a form to fill in, not a roster: it carries no rows of its own.
    expect(read.file.rows).toEqual([]);
  });

  it('is offered from the import screen as a download', () => {
    render(<MemoryRouter><MemberImport /></MemoryRouter>);
    const link = screen.getByRole('link', { name: /حمّل النموذج/ });
    expect(link.getAttribute('href')).toMatch(/templates\/member-import-template\.csv$/);
    expect(link).toHaveAttribute('download', 'member-import-template.csv');
  });
});

describe('7. one name for badges and awards in the member portal', () => {
  it('uses «الشارات والأوسمة» for the menu entry and the screen title', () => {
    // The leader's two screens keep their own names: «الشارات والترقيات» is the progression screen and «الشارات
    // والأوسمة» is the badge screen, and giving them one name would put two identical entries in one menu.
    expect(ar.nav.progression).toBe('الشارات والترقيات');
    expect(ar.nav.myProgressRanks).toBe('الشارات والأوسمة');
    expect(ar.progression.portal.title).toBe('الشارات والأوسمة');
    expect(en.progression.portal.title).toBe('Badges and awards');
  });
});
