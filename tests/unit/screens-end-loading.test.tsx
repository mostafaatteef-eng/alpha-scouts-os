import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { AuditLog } from '../../src/app/pages/AuditLog';
import { Organization } from '../../src/app/pages/Organization';
import { Appointments } from '../../src/app/pages/Appointments';
import { setAuditRepository } from '../../src/core/audit';
import { setOrgRepository } from '../../src/core/org';
import { setAppointmentsRepository } from '../../src/core/appointments';
import { makeAuditRepository } from '../../src/app/preview/auditFixtures';

/**
 * One table for the batch: a screen whose read throws ends in the text it owns, never on its spinner.
 *
 * `guard()` has its own contract and its own test; what these rows prove is that each screen actually calls it on the
 * reads it makes. A screen whose shape is different (PromiseLaw's race, ProgressionLevels' three-way load) keeps its
 * own file, because a table row cannot say what is special about it.
 *
 * Adding a row is the last step of converting a screen: give it a repository that throws, name the text the screen
 * shows when its read fails, and the spinner it must have left.
 */

type Row = {
  name: string;
  spinner: string;
  failed: string;
  setup: () => void;
  draw: () => React.ReactElement;
};

const rows: Row[] = [
  {
    name: 'audit log',
    spinner: 'بيحمّل…',
    failed: 'حصلت مشكلة. جرّب تاني.',
    setup: () => setAuditRepository({
      ...makeAuditRepository(),
      modules: () => { throw new Error('client gone'); },
      page: () => { throw new Error('client gone'); },
    }),
    draw: () => <AuditLog />,
  },
  {
    name: 'organization',
    spinner: 'جارٍ تحميل الهيكل…',
    failed: 'تعذّر تحميل الهيكل',
    setup: () => setOrgRepository({
      isConfigured: true,
      chart: () => { throw new Error('client gone'); },
      stages: () => { throw new Error('client gone'); },
    } as never),
    draw: () => <Organization />,
  },
  {
    name: 'appointments',
    spinner: 'جارٍ تحميل التعيينات…',
    failed: 'تعذّر تحميل التعيينات',
    setup: () => setAppointmentsRepository({
      isConfigured: true,
      load: () => { throw new Error('client gone'); },
    } as never),
    draw: () => <Appointments />,
  },
];

beforeAll(async () => { await initI18n('ar'); });
afterEach(() => {
  setAuditRepository(null);
  setOrgRepository(null);
  setAppointmentsRepository(null);
});

describe('a screen whose read throws ends on its own failure text', () => {
  it.each(rows)('$name', async (row) => {
    row.setup();
    render(<MemoryRouter>{row.draw()}</MemoryRouter>);
    await waitFor(() => expect(screen.queryByText(row.spinner)).toBeNull());
    expect(screen.getAllByText(row.failed).length).toBeGreaterThan(0);
  });
});
