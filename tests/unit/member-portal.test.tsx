import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberHome } from '../../src/app/pages/MemberHome';
import { MemberProfile } from '../../src/app/pages/MemberProfile';
import { MemberActivities } from '../../src/app/pages/MemberActivities';
import { MemberHomePreview } from '../../src/app/pages/MemberHomePreview';
import { MemberProfilePreview } from '../../src/app/pages/MemberProfilePreview';
import { MemberActivitiesPreview } from '../../src/app/pages/MemberActivitiesPreview';
import { memberPortalFixture } from '../../src/app/preview/memberFixtures';
import { PORTALS } from '../../src/app/portals';
import {
  resolveHomePath,
  setMemberPortalRepository,
  type MemberPortal,
  type MemberPortalRead,
  type MemberPortalRepository,
} from '../../src/core/member/portal';

const portalFixture: MemberPortal = await memberPortalFixture.load().then((result) => {
  if (!result.ok) throw new Error('the fixture must load');
  return result.data;
});

const repository = (result: MemberPortalRead<MemberPortal>): MemberPortalRepository => ({
  isConfigured: true,
  load: async () => result,
  portal: async () => ({ ok: true, data: 'member' }),
});

const portalRepository = (portal: 'member' | 'admin'): MemberPortalRepository => ({
  isConfigured: true,
  load: async () => ({ ok: true, data: portalFixture }),
  portal: async () => ({ ok: true, data: portal }),
});

const renderHome = () =>
  render(
    <MemoryRouter>
      <MemberHome />
    </MemoryRouter>,
  );

const renderProfile = () =>
  render(
    <MemoryRouter>
      <MemberProfile />
    </MemoryRouter>,
  );

const renderActivities = () =>
  render(
    <MemoryRouter>
      <MemberActivities />
    </MemoryRouter>,
  );

afterEach(() => setMemberPortalRepository(null));

describe('the scout\'s own portal', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the three numbers from one read, with the rate as the server computed it', async () => {
    setMemberPortalRepository(memberPortalFixture);
    renderHome();

    expect(await screen.findByRole('heading', { name: 'يوسف طارق عبد الله إبراهيم' })).toBeInTheDocument();
    // The rate is 100% over 5 meetings in the fixture: the screen prints the server's number, not its own division.
    expect(screen.getByText('100٪')).toBeInTheDocument();
    // Five meetings is the `few` form in Arabic: «5 اجتماعات», never «5 اجتماع».
    expect(screen.getByText('حضرت 5 من 5 اجتماعات')).toBeInTheDocument();
    expect(screen.getByText('105')).toBeInTheDocument();
    // Pending hours go through the counter too: ten of them is the `few` form.
    expect(screen.getByText('10 ساعات مستنية الاعتماد')).toBeInTheDocument();
    expect(screen.getByText('3 / 4')).toBeInTheDocument();
  });

  it('shows a badge that is not earned with the number still missing', async () => {
    setMemberPortalRepository(memberPortalFixture);
    renderHome();

    // The name is on the badge card and again on its ring, so the card is found by its own class rather than by the
    // text alone: two elements now carry the same words, which is the point of the ring fix.
    const badge = (await screen.findAllByText('عضو نشط'))
      .map((node) => node.closest('article'))
      .find((node): node is HTMLElement => node !== null);
    expect(badge).toBeTruthy();
    expect(within(badge as HTMLElement).getByText('الأنشطة: 2 من 3')).toBeInTheDocument();
    expect(within(badge as HTMLElement).getByText('لسه')).toBeInTheDocument();

    const earned = screen.getAllByText('حضور منتظم')
      .map((node) => node.closest('article'))
      .find((node): node is HTMLElement => node !== null) as HTMLElement;
    expect(within(earned).getByText('كسبتها')).toBeInTheDocument();
  });

  it('names a badge in the ring instead of printing its code', async () => {
    setMemberPortalRepository(memberPortalFixture);
    renderHome();

    const names = await screen.findAllByText('حضور منتظم');
    // Once on the badge card, once on its ring.
    expect(names.length).toBeGreaterThan(1);
    expect(screen.queryByText('regular_attendance')).toBeNull();
  });

  it('says a rate is unknown rather than zero when nothing has been recorded', async () => {
    setMemberPortalRepository(
      repository({
        ok: true,
        data: {
          ...portalFixture,
          attendance: { ...portalFixture.attendance, meetings: 0, present: 0, late: 0, ratePercent: null, recent: [] },
        },
      }),
    );
    renderHome();

    expect(await screen.findByText('—')).toBeInTheDocument();
    expect(screen.getByText('مفيش اجتماعات مسجّلة لسه')).toBeInTheDocument();
    expect(screen.getByText('مفيش اجتماعات مسجّلة لفرقتك لسه.')).toBeInTheDocument();
  });

  it('tells "no meeting has happened" apart from "the meetings were held and you were never marked"', async () => {
    // The two facts a scout and his parent must be able to tell apart. The second is the one somebody has to fix, and
    // one sentence for both would hide it behind a screen that looks finished.
    const meeting = { id: 'm-1', titleAr: 'اجتماع', titleEn: null, startsAt: '2026-12-17T17:00:00Z', place: null, reason: null };
    setMemberPortalRepository(
      repository({
        ok: true,
        data: {
          ...portalFixture,
          attendance: {
            ...portalFixture.attendance,
            meetings: 2,
            present: 0,
            late: 0,
            absent: 0,
            excused: 0,
            ratePercent: null,
            recent: [
              { ...meeting, state: null },
              { ...meeting, id: 'm-2', state: null },
            ],
          },
        },
      }),
    );
    renderHome();

    expect(
      await screen.findByText('الاجتماعات اتسجّلت، وحضورك لسه ما اتسجّل — كلّم قائدك.'),
    ).toBeInTheDocument();
    // And it is not the "nothing has happened yet" sentence, which is the other state.
    expect(screen.queryByText('مفيش اجتماعات مسجّلة لفرقتك لسه.')).not.toBeInTheDocument();
  });

  it('draws the record when the scout does have marks, one state per meeting', async () => {
    const meeting = { id: 'm-1', titleAr: 'اجتماع التحضير', titleEn: null, startsAt: '2026-12-17T17:00:00Z', place: 'مقر المجموعة' };
    setMemberPortalRepository(
      repository({
        ok: true,
        data: {
          ...portalFixture,
          attendance: {
            ...portalFixture.attendance,
            meetings: 2,
            present: 1,
            absent: 1,
            ratePercent: 50,
            recent: [
              { ...meeting, state: 'present', reason: null },
              { ...meeting, id: 'm-2', titleAr: 'اجتماع تاني', state: 'absent', reason: 'مرض' },
            ],
          },
        },
      }),
    );
    renderHome();

    expect(await screen.findByText('اجتماع التحضير')).toBeInTheDocument();
    expect(screen.getByText('اجتماع تاني')).toBeInTheDocument();
    expect(screen.getAllByText('حاضر').length).toBeGreaterThan(0);
    expect(screen.getAllByText('غايب').length).toBeGreaterThan(0);
    expect(screen.queryByText('الاجتماعات اتسجّلت، وحضورك لسه ما اتسجّل — كلّم قائدك.')).not.toBeInTheDocument();
  });

  it('names the state of the account when the server refuses the page', async () => {
    setMemberPortalRepository({
      isConfigured: true,
      load: async () => ({ ok: false, reason: 'forbidden', messageKey: 'memberPortal.states.forbidden' }),
      portal: async () => ({ ok: true, data: 'member' }),
    });
    renderHome();

    expect(await screen.findByRole('heading', { name: 'الحساب ده مش مربوط بعضو، فمفيش صفحة شخصية يعرضها.' })).toBeInTheDocument();
  });

  it('draws the member\'s own file and their guardian, and no one else', async () => {
    setMemberPortalRepository(memberPortalFixture);
    renderProfile();

    expect(await screen.findByRole('heading', { name: 'ملف العضو' })).toBeInTheDocument();
    expect(screen.getByText('AS-1042')).toBeInTheDocument();
    expect(screen.getByText('فرقة الفجر')).toBeInTheDocument();
    expect(screen.getByText('يوسف طارق عبد الله إبراهيم')).toBeInTheDocument();
    expect(screen.getByText('Youssef Tarek Abdullah Ibrahim')).toBeInTheDocument();
    expect(screen.getByText('طارق عبد الله')).toBeInTheDocument();
    expect(screen.getByText('الأب')).toBeInTheDocument();
    // One member's file, drawn once: a second name would mean the page was handed a list.
    expect(screen.queryByText('سارة محمد')).not.toBeInTheDocument();
  });

  it('splits the activities into coming and past, and keeps the registration state', async () => {
    setMemberPortalRepository(memberPortalFixture);
    renderActivities();

    expect(await screen.findByRole('heading', { name: 'الأنشطة' })).toBeInTheDocument();
    expect(screen.getByText('معسكر نصف العام')).toBeInTheDocument();
    expect(screen.getByText('يوم النظافة')).toBeInTheDocument();
    // Two registered activities, one attended, and the camp still to come.
    expect(screen.getAllByText('مسجّل').length).toBeGreaterThan(0);
    expect(screen.getAllByText('حضر').length).toBeGreaterThan(0);
  });

  it('carries the state as an empty list when there is nothing recorded, never a blank screen', async () => {
    setMemberPortalRepository(
      repository({
        ok: true,
        data: { ...portalFixture, announcements: [], activities: [], service: { ...portalFixture.service, recent: [] } },
      }),
    );
    renderHome();

    expect(await screen.findByText('مفيش إعلانات نازلة دلوقتي.')).toBeInTheDocument();
    expect(screen.getByText('مفيش أنشطة نازلة لفرقتك دلوقتي.')).toBeInTheDocument();
    expect(screen.getByText('مفيش ساعات مسجّلة لسه.')).toBeInTheDocument();
  });

  it('sends a scout account to /member and everyone else to /admin', async () => {
    setMemberPortalRepository(portalRepository('member'));
    expect(await resolveHomePath()).toBe('/member');

    setMemberPortalRepository(portalRepository('admin'));
    expect(await resolveHomePath()).toBe('/admin');

    // A failed answer keeps the old behaviour instead of trapping the person at the sign-in screen.
    setMemberPortalRepository({
      isConfigured: true,
      load: async () => ({ ok: true, data: portalFixture }),
      portal: async () => ({ ok: false, reason: 'error', messageKey: 'memberPortal.states.error' }),
    });
    expect(await resolveHomePath()).toBe('/admin');
  });

  it('offers a scout only the member screens, and every one of them exists', () => {
    const member = PORTALS.member;
    expect(member.home).toBe('/member');
    expect(member.nav.every((item) => item.screen)).toBe(true);
    for (const item of member.nav) {
      expect(item.path.startsWith('/member')).toBe(true);
    }
    // Nothing administrative leaks into the scout's menu.
    expect(member.nav.some((item) => item.path.startsWith('/admin'))).toBe(false);
  });

  it('draws the same three screens from the harness the screenshots come from', async () => {
    const home = render(<MemoryRouter><MemberHomePreview /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'يوسف طارق عبد الله إبراهيم' })).toBeInTheDocument();
    home.unmount();

    const profile = render(<MemoryRouter><MemberProfilePreview /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'ملف العضو' })).toBeInTheDocument();
    profile.unmount();

    const activities = render(<MemoryRouter><MemberActivitiesPreview /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'الأنشطة' })).toBeInTheDocument();
    activities.unmount();
  });
});
