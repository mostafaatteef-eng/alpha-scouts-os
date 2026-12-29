/**
 * Fixed fixtures for the notifications preview.
 *
 * Three rows, one per kind, each built from facts a real event would carry: a badge recorded and waiting, a meeting
 * that finished with no register, an invoice ten days past its date. The arithmetic is in the payload, not typed to
 * look plausible — the amount is the balance the sweep would compute, and the days are counted from the due date.
 *
 * The feed is stateful in one direction only: clearing a row sets its `read_at` and lowers the count, so a clear
 * button that does nothing is visible in the preview instead of in production.
 */
import type { NotificationFeed, NotificationRow, NotificationsRepository, NotificationsRead } from '../../core/notifications';

const rows: NotificationRow[] = [
  {
    id: 'n1',
    kind: 'badge_pending',
    subjectId: 'mb-1',
    createdAt: '2026-12-28T18:20:00.000Z',
    readAt: null,
    facts: {
      member_id: 'm1',
      member_name: 'يوسف أحمد',
      badge_id: 'b1',
      badge_name: 'شارة المبتدئ',
      unit_id: 'u1',
      unit_name: 'أشبال النور',
      // The same minute as the row itself: the card must show one time, not two that read alike.
      awarded_at: '2026-12-28T18:20:00.000Z',
    },
  },
  {
    id: 'n2',
    kind: 'meeting_register_missing',
    subjectId: 'mt-1',
    createdAt: '2026-12-27T16:05:00.000Z',
    readAt: null,
    facts: {
      meeting_id: 'mt-1',
      meeting_title: 'اجتماع الجمعة',
      unit_id: 'u1',
      unit_name: 'أشبال النور',
      starts_at: '2026-12-27T14:00:00.000Z',
    },
  },
  {
    id: 'n3',
    kind: 'invoice_overdue',
    subjectId: 'i3',
    createdAt: '2026-12-26T09:00:00.000Z',
    readAt: '2026-12-28T09:30:00.000Z',
    facts: {
      invoice_id: 'i3',
      invoice_number: '2026/2027-0003',
      member_code: 'AS-0003',
      member_name: 'عمر خالد',
      due_on: '2026-10-15',
      balance_minor: 150000,
      days_late: 10,
    },
  },
];

export function makeNotificationsRepository(): NotificationsRepository {
  const state = rows.map((row) => ({ ...row }));
  const feed = (): NotificationFeed => ({
    unread: state.filter((row) => row.readAt === null).length,
    rows: state.map((row) => ({ ...row })),
  });
  return {
    isConfigured: true,
    async feed(): Promise<NotificationsRead<NotificationFeed>> { return { ok: true, data: feed() }; },
    async markRead(id: string): Promise<NotificationsRead<boolean>> {
      const row = state.find((candidate) => candidate.id === id);
      if (!row || row.readAt !== null) return { ok: true, data: false };
      row.readAt = new Date().toISOString();
      return { ok: true, data: true };
    },
    async markAllRead(): Promise<NotificationsRead<number>> {
      let cleared = 0;
      for (const row of state) {
        if (row.readAt === null) { row.readAt = new Date().toISOString(); cleared += 1; }
      }
      return { ok: true, data: cleared };
    },
  };
}
