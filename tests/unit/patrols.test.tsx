import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { setPatrolsRepository } from '../../src/core/patrols';
import { patrolsFixture } from '../../src/app/preview/meetingsFixtures';
import { Patrols } from '../../src/app/pages/Patrols';
import { PatrolDetail } from '../../src/app/pages/PatrolDetail';

/**
 * The patrol screens: the patrol as an entity with its own leader, naming that leader, and moving a scout.
 *
 * The rule the owner asked for — the leader comes from the patrol's own stage — is the database's, and the screens
 * show the stage on every row so the rule can be read. What these tests hold is that a patrol with no leader is drawn
 * as one that needs a leader (not as an empty field), that naming a leader places him in the patrol, and that taking a
 * scout out of the patrol he leads empties the seat.
 */
const list = () =>
  render(
    <MemoryRouter initialEntries={['/leader/patrols']}>
      <Routes>
        <Route path="/leader/patrols" element={<Patrols />} />
      </Routes>
    </MemoryRouter>,
  );

const detail = (subunitId: string) =>
  render(
    <MemoryRouter initialEntries={[`/leader/patrols/${subunitId}`]}>
      <Routes>
        <Route path="/leader/patrols/:subunitId" element={<PatrolDetail />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the patrols tab', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setPatrolsRepository(patrolsFixture());
  });

  it('names the leader of each patrol, and says which patrol has none', async () => {
    list();
    expect(await screen.findByText('طليعة النور')).toBeInTheDocument();
    expect(screen.getByText('القائد: يوسف سامي')).toBeInTheDocument();
    expect(screen.getByText('بدون قائد')).toBeInTheDocument();
    // The stage travels with the patrol: without it the rule about the leader cannot be read.
    expect(screen.getAllByText('السن: الأشبال').length).toBeGreaterThan(0);
  });

  it('opens a patrol at its own screen', async () => {
    list();
    const [open] = await screen.findAllByRole('link', { name: 'افتح الطليعة' });
    expect(open).toHaveAttribute('href', '/leader/patrols/s-1');
  });
});

describe('one patrol', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setPatrolsRepository(patrolsFixture());
  });

  it('draws a patrol with no leader as one that needs a leader', async () => {
    detail('s-2');
    expect(await screen.findByRole('heading', { name: 'طليعة الفجر' })).toBeInTheDocument();
    expect(screen.getByText('الطليعة دي محتاجة قائد.')).toBeInTheDocument();
    expect(screen.queryByText('القائد: يوسف سامي')).not.toBeInTheDocument();
  });

  it('names a leader, and the scout is placed in the patrol he leads', async () => {
    detail('s-2');
    const pick = await screen.findByLabelText('عيّن قائدًا');
    // The pool is read after the patrol itself: wait for the option rather than selecting into an empty list.
    await screen.findAllByRole('option', { name: /زياد طارق/ });
    // mb-06 is in no patrol: naming him puts him in this one.
    await userEvent.selectOptions(pick, 'mb-06');
    await userEvent.click(screen.getByRole('button', { name: 'عيّن' }));
    expect(await screen.findByText('تم الحفظ.')).toBeInTheDocument();
    const members = screen.getByRole('list', { name: '' });
    expect(within(members).getByText('زياد طارق')).toBeInTheDocument();
    expect(within(members).getByText('قائد')).toBeInTheDocument();
    expect(screen.queryByText('الطليعة دي محتاجة قائد.')).not.toBeInTheDocument();
  });

  it('takes a scout out of the patrol, and empties the seat when he was its leader', async () => {
    detail('s-1');
    // The leader is named above the list as well as in it, so the row is found by the scout code, which is unique.
    const row = (await screen.findByText('AS-0001')).closest('li') as HTMLElement;
    expect(within(row).getByText('قائد')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'اخرج من الطليعة' }));
    expect(await screen.findByText('تم الحفظ.')).toBeInTheDocument();
    // The leader left the patrol, so the patrol now reads as one that needs a leader — the state 0252 makes
    // impossible to leave behind.
    expect(screen.getByText('الطليعة دي محتاجة قائد.')).toBeInTheDocument();
    expect(screen.queryByText('يوسف سامي')).not.toBeInTheDocument();
  });
});
