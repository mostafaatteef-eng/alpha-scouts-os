import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { setPatrolsRepository, type PatrolsRepository, type RollCallEntry } from '../../src/core/patrols';
import { setMemberPortalRepository } from '../../src/core/member/portal';
import { patrolsFixture } from '../../src/app/preview/meetingsFixtures';
import { memberPortalFixture } from '../../src/app/preview/memberFixtures';
import { PatrolRollCall } from '../../src/app/pages/PatrolRollCall';
import { MemberHome } from '../../src/app/pages/MemberHome';

/**
 * The roll call a patrol leader takes, and the card that is the only way in.
 *
 * Four things are held down here, and each of them is a way this screen could quietly lie: the scout who leads no
 * patrol is told the fact and shown nothing to mark; a meeting that has not started is not offered, because the write
 * refuses it; what is saved is what was tapped, for the scouts of his own patrol; and a refusal from the server is
 * turned into the product's words instead of the server's English sentence reaching a scout in a hall.
 */
const screen_ = (repository: PatrolsRepository = patrolsFixture()) => {
  setPatrolsRepository(repository);
  return render(
    <MemoryRouter initialEntries={['/member/patrol']}>
      <Routes>
        <Route path="/member/patrol" element={<PatrolRollCall />} />
      </Routes>
    </MemoryRouter>,
  );
};

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setPatrolsRepository(null);
  setMemberPortalRepository(null);
});

describe('the patrol roll call', () => {
  it('tells a scout who leads no patrol the fact, and offers him nothing to mark', async () => {
    screen_(patrolsFixture({ leads: false }));
    expect(await screen.findByText('إنت مش قائد طليعة.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'احفظ الحضور' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('draws the patrol he leads, and only the meetings that have started', async () => {
    screen_();
    expect(await screen.findByRole('heading', { name: 'طليعة النور' })).toBeInTheDocument();
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options.map((option) => option.textContent)).not.toContain(
      expect.stringContaining('اجتماع الأسبوع القادم'),
    );
  });

  it('saves what was tapped, for the scouts of his patrol, and says it was saved', async () => {
    const fixture = patrolsFixture();
    const save = vi.spyOn(fixture, 'saveAttendance');
    screen_(fixture);

    const [first] = await screen.findAllByRole('group');
    await userEvent.click(within(first).getByRole('button', { name: 'حاضر' }));
    const second = screen.getAllByRole('group')[1];
    await userEvent.click(within(second).getByRole('button', { name: 'غايب' }));
    // An absence asks why, and the reason travels with the entry.
    await userEvent.type(screen.getByRole('textbox', { name: 'سبب غياب كريم فؤاد' }), 'مريض');

    await userEvent.click(screen.getByRole('button', { name: 'احفظ الحضور' }));

    expect(await screen.findByText('اتسجل الحضور.')).toBeInTheDocument();
    const [, entries] = save.mock.calls[0];
    expect(entries).toEqual<RollCallEntry[]>([
      { memberId: 'mb-01', state: 'present', reason: null },
      { memberId: 'mb-02', state: 'absent', reason: 'مريض' },
    ]);
  });

  // The screen reads back what it wrote (0285), so the buttons and the "unsaved" note no longer come from the same
  // place: the buttons follow the marks, the note follows the edits. Measured on the live build 2026-12-29 — a saved
  // meeting came back with «فيه تغيير لسه ما اتحفظش» beside a button that had nothing to save.
  it('does not call a mark it read back from the server an unsaved change', async () => {
    const fixture = patrolsFixture();
    screen_({
      ...fixture,
      rollCall: async () => ({ ok: true, data: [{ memberId: 'mb-01', state: 'present', reason: null }] }),
    });

    const [first] = await screen.findAllByRole('group');
    expect(await within(first).findByRole('button', { name: 'حاضر' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('مفيش تغيير.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'احفظ الحضور' })).toBeDisabled();
  });

  // ASOS-04-026: the header counted the patrol while the register drew the selected meeting, so a meeting with nothing
  // recorded came back as blank buttons above «المسجّل 1 من 1». The header now counts what the register draws.
  it('counts the meeting on screen in the header, not the whole patrol', async () => {
    const fixture = patrolsFixture();
    const meetings = await fixture.myMeetings();
    const one = meetings.ok ? meetings.data[0] : null;
    screen_({
      ...fixture,
      myMeetings: async () => ({ ok: true, data: [{ ...one!, myRecorded: 1, myMembers: 1 }] }),
      rollCall: async () => ({ ok: true, data: [] }),
    });

    const header = await screen.findByText((text) => text.includes('المسجّل'));
    // The fixture claims one recorded for the patrol; the meeting on screen has none, and the header must say so.
    expect(header.textContent).toMatch(/المسجّل 0 من /);
    expect(header.textContent).not.toMatch(/المسجّل 1 من /);
  });

  it('stops saying there is an unsaved change once it is saved', async () => {
    screen_();

    const [first] = await screen.findAllByRole('group');
    await userEvent.click(within(first).getByRole('button', { name: 'حاضر' }));
    expect(screen.getByText('فيه تغيير لسه ما اتحفظش.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'احفظ الحضور' }));
    expect(await screen.findByText('اتسجل الحضور.')).toBeInTheDocument();
    expect(await screen.findByText('مفيش تغيير.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'احفظ الحضور' })).toBeDisabled();
  });

  it('says the fact when the server refuses, never the server sentence', async () => {
    const refusing = patrolsFixture();
    screen_({
      ...refusing,
      saveAttendance: async () => ({ ok: false, problem: { code: 'forbidden', params: {} } }),
    });

    const [first] = await screen.findAllByRole('group');
    await userEvent.click(within(first).getByRole('button', { name: 'حاضر' }));
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الحضور' }));

    expect(await screen.findByText('مش مسموح تسجل حضور الطليعة دي.')).toBeInTheDocument();
    expect(screen.queryByText(/does not lead a patrol/)).not.toBeInTheDocument();
  });

  it('says no meeting has started rather than drawing an empty register', async () => {
    const fixture = patrolsFixture();
    const future = (await fixture.myMeetings()).ok ? (await fixture.myMeetings()) : null;
    screen_({
      ...fixture,
      myMeetings: async () => {
        const all = future && future.ok ? future.data : [];
        return { ok: true, data: all.filter((row) => row.meetingId === 'm-2') };
      },
    });
    expect(await screen.findByText('مفيش اجتماع بدأ لسه.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'احفظ الحضور' })).not.toBeInTheDocument();
  });
});

describe('the save row', () => {
  // The bar is the preparation sheet's, and at 390 the sentence and the button were touching because the screen never
  // imported the stylesheet that lays the bar out. Both halves of that are held here: the bar is borrowed, and the
  // rule that stacks it on a phone exists.
  it('borrows the preparation sheet\'s bar, and stacks it on a phone', async () => {
    const { readFileSync } = await import('node:fs');
    const page = readFileSync('src/app/pages/PatrolRollCall.tsx', 'utf8');
    expect(page).toMatch(/import '\.\/meetings\.css';/);
    expect(page).toMatch(/className="mt-savebar"/);
    const css = readFileSync('src/app/pages/meetings.css', 'utf8');
    expect(css).toMatch(/@media \(max-width: 560px\) \{[\s\S]*?\.mt-savebar \{ flex-direction: column; align-items: stretch; \}/);
    expect(css).toMatch(/@media \(max-width: 560px\) \{[\s\S]*?\.mt-savebar__state \{ margin-inline-end: 0; \}/);
  });
});

describe('the way into the roll call', () => {
  beforeEach(() => setMemberPortalRepository(memberPortalFixture));

  it('is drawn on the member home for the scout who leads a patrol', async () => {
    setPatrolsRepository(patrolsFixture());
    render(
      <MemoryRouter>
        <MemberHome />
      </MemoryRouter>,
    );
    const link = await screen.findByRole('link', { name: /كشف طلعتك/ });
    expect(link).toHaveAttribute('href', '/member/patrol');
    expect(within(link).getByText(/إنت قائد طليعة النور/)).toBeInTheDocument();
  });

  it('is not drawn for the scout who leads none', async () => {
    setPatrolsRepository(patrolsFixture({ leads: false }));
    render(
      <MemoryRouter>
        <MemberHome />
      </MemoryRouter>,
    );
    // The page has drawn (its own link to the scout's file is there), and the card is not on it.
    await screen.findByRole('link', { name: /ملفي/ });
    expect(screen.queryByRole('link', { name: /كشف طلعتك/ })).not.toBeInTheDocument();
  });
});
