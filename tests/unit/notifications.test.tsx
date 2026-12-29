import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Notifications } from '../../src/app/pages/Notifications';
import { makeNotificationsRepository } from '../../src/app/preview/notificationFixtures';
import {
  factsOf,
  notificationRoute,
  notificationTitleKey,
  setNotificationsRepository,
  type NotificationsRepository,
} from '../../src/core/notifications';

/**
 * What is waiting on a person, and the four things this screen must not do: draw a link to a screen that would refuse
 * (an unknown kind gets no route), print a sentence the database invented (facts in, locale key out), show a count that
 * disagrees with the rows, or claim a clear that did not happen.
 */

const at = (ui: React.ReactElement) =>
  render(<MemoryRouter initialEntries={['/notifications']}>{ui}</MemoryRouter>);

beforeAll(async () => { await initI18n('ar'); });

describe('a notification carries facts, never a sentence', () => {
  it('reads only the facts a screen prints, so a stray key cannot reach the DOM', () => {
    const facts = factsOf({
      member_name: 'يوسف أحمد', badge_name: 'شارة المبتدئ', balance_minor: 150000, days_late: 10,
      unexpected: '<script>', nested: { a: 1 },
    });
    expect(facts.member_name).toBe('يوسف أحمد');
    expect(facts.balance_minor).toBe(150000);
    expect(facts.days_late).toBe(10);
    expect(Object.keys(facts)).not.toContain('unexpected');
    expect(Object.keys(facts)).not.toContain('nested');
  });

  it('sends each known kind to a screen that exists, and an unknown kind nowhere', () => {
    expect(notificationRoute('badge_pending')).toBe('/leader/badges');
    expect(notificationRoute('meeting_register_missing')).toBe('/leader/attendance');
    expect(notificationRoute('invoice_overdue')).toBe('/admin/finance/invoices');
    // A kind added after this build is drawn with a generic sentence and no link: never a guessed route.
    expect(notificationRoute('something_new')).toBeNull();
    expect(notificationTitleKey('something_new')).toBe('notifications.kind.unknown');
  });
});

describe('the notifications screen', () => {
  it('lists what is waiting, with the count the rows agree with', async () => {
    setNotificationsRepository(makeNotificationsRepository());
    at(<Notifications />);
    expect(await screen.findByText('شارة في انتظار الاعتماد')).toBeInTheDocument();
    expect(screen.getByText('اجتماع انتهى بلا كشف')).toBeInTheDocument();
    expect(screen.getByText('فاتورة متأخرة')).toBeInTheDocument();
    // The meeting's own time and the moment the row was written are two different instants, so both are labelled.
    expect(screen.getByText('الحدث')).toBeInTheDocument();
    expect(screen.getAllByText('أُرسل').length).toBe(3);
    // Two of the three are unread; the figure is that number, not the number of rows.
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('opens the screen that acts on the row', async () => {
    setNotificationsRepository(makeNotificationsRepository());
    at(<Notifications />);
    const links = await screen.findAllByRole('link', { name: 'افتح' });
    const hrefs = links.map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('/leader/badges');
    expect(hrefs).toContain('/leader/attendance');
    expect(hrefs).toContain('/admin/finance/invoices');
  });

  it('clears one row, and the count falls by exactly one', async () => {
    const repo = makeNotificationsRepository();
    setNotificationsRepository(repo);
    at(<Notifications />);
    await screen.findByText('شارة في انتظار الاعتماد');
    const before = await repo.feed();
    expect(before.ok && before.data.unread).toBe(2);

    const clears = await screen.findAllByRole('button', { name: /شوفتها/ });
    await userEvent.click(clears[0]);

    await waitFor(async () => {
      const after = await repo.feed();
      expect(after.ok && after.data.unread).toBe(1);
    });
    // The cleared row stays on the screen, saying it was seen, because the thing itself is still open.
    expect(await screen.findAllByText('اتشافت')).toHaveLength(2);
  });

  it('clears everything at once', async () => {
    const repo = makeNotificationsRepository();
    setNotificationsRepository(repo);
    at(<Notifications />);
    await userEvent.click(await screen.findByRole('button', { name: 'علّم الكل كمقروء' }));
    await waitFor(async () => {
      const after = await repo.feed();
      expect(after.ok && after.data.unread).toBe(0);
    });
    expect(await screen.findByText('مفيش حاجة مستنية منك')).toBeInTheDocument();
  });

  it('says what it could not do instead of pretending the list is empty', async () => {
    const refusing: NotificationsRepository = {
      isConfigured: true,
      async feed() { return { ok: false, reason: 'network', messageKey: 'notifications.states.network' }; },
      async markRead() { return { ok: false, reason: 'network', messageKey: 'notifications.states.network' }; },
      async markAllRead() { return { ok: false, reason: 'network', messageKey: 'notifications.states.network' }; },
    };
    setNotificationsRepository(refusing);
    at(<Notifications />);
    expect(await screen.findByText('الشبكة مش راجعة. جرّب تاني.')).toBeInTheDocument();
    expect(screen.queryByText('مفيش إشعارات')).not.toBeInTheDocument();
  });
});
