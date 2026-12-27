/**
 * The messaging fixtures.
 *
 * Times are relative to now, not fixed dates: a preview that says "yesterday" from a date written into the file is
 * telling the reviewer something untrue about the screen. Everything else — the counts, the receipts, the audiences —
 * is the fixture's own numbers, and the strip and the rows are computed from the same arrays so they cannot disagree
 * on screen any more than they can in the product.
 */
import type { Audience, InboxRow, MessagingRepository, Recipient, Thread } from '../../core/messaging';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const inboxRows: InboxRow[] = [
  {
    conversationId: 'c-direct-1',
    kind: 'direct',
    subjectAr: null,
    audienceKind: null,
    audienceNameAr: null,
    otherName: 'محمود سيد',
    participantCount: 2,
    lastBody: 'حوّلت المبلغ، والفاتورة مرفوعة في المخزن.',
    lastAt: minutesAgo(18),
    lastSenderName: 'محمود سيد',
    lastIsMine: false,
    unread: 2,
  },
  {
    conversationId: 'c-broadcast-1',
    kind: 'broadcast',
    subjectAr: 'تعليمات كشف الحضور',
    audienceKind: 'unit',
    audienceNameAr: 'فرقة النيل أ',
    otherName: null,
    participantCount: 3,
    lastBody: 'كشف الحضور يتسلّم قبل خميس كل أسبوع، والتأخير يتسجل بسبب.',
    lastAt: minutesAgo(95),
    lastSenderName: 'سامي عبد الرحمن',
    lastIsMine: false,
    unread: 1,
  },
  {
    conversationId: 'c-direct-2',
    kind: 'direct',
    subjectAr: null,
    audienceKind: null,
    audienceNameAr: null,
    otherName: 'هدى مصطفى',
    participantCount: 2,
    lastBody: 'الصور جاهزة، هراجعها وأبعتلك.',
    lastAt: minutesAgo(300),
    lastSenderName: 'أنت',
    lastIsMine: true,
    unread: 0,
  },
  {
    conversationId: 'c-broadcast-2',
    kind: 'broadcast',
    subjectAr: 'تقرير ساعات الخدمة',
    audienceKind: 'leadership',
    audienceNameAr: null,
    otherName: null,
    participantCount: 5,
    lastBody: 'إجمالي الفرقة 14 ساعة خدمة في نوفمبر.',
    lastAt: minutesAgo(1500),
    lastSenderName: 'سامي عبد الرحمن',
    lastIsMine: true,
    unread: 0,
  },
];

const directThread: Thread = {
  conversation: {
    id: 'c-direct-1',
    kind: 'direct',
    subjectAr: null,
    audienceKind: null,
    audienceNameAr: null,
    createdAt: minutesAgo(240),
    participants: [
      { userId: 'u-me', name: 'سامي عبد الرحمن', isMe: true },
      { userId: 'u-fin', name: 'محمود سيد', isMe: false },
    ],
  },
  messages: [
    {
      messageId: 'm-1',
      senderId: 'u-me',
      senderName: 'سامي عبد الرحمن',
      body: 'محمود، محتاج أعرف موقف فاتورة أدوات الفرقة قبل الاجتماع.',
      createdAt: minutesAgo(240),
      mine: true,
      readBy: [{ userId: 'u-fin', name: 'محمود سيد', readAt: minutesAgo(232) }],
    },
    {
      messageId: 'm-2',
      senderId: 'u-fin',
      senderName: 'محمود سيد',
      body: 'وصلت أمس، والاعتماد محتاج توقيعك.',
      createdAt: minutesAgo(120),
      mine: false,
      readBy: [{ userId: 'u-me', name: 'سامي عبد الرحمن', readAt: minutesAgo(60) }],
    },
    {
      messageId: 'm-3',
      senderId: 'u-me',
      senderName: 'سامي عبد الرحمن',
      body: 'هوقّعها النهاردة وأرجعلك.',
      createdAt: minutesAgo(40),
      mine: true,
      readBy: [],
    },
    {
      messageId: 'm-4',
      senderId: 'u-fin',
      senderName: 'محمود سيد',
      body: 'حوّلت المبلغ، والفاتورة مرفوعة في المخزن.',
      createdAt: minutesAgo(18),
      mine: false,
      readBy: [],
    },
  ],
};

const recipients: Recipient[] = [
  { userId: 'u-fin', fullNameAr: 'محمود سيد', roleNameAr: 'أمين صندوق المجموعة' },
  { userId: 'u-media', fullNameAr: 'هدى مصطفى', roleNameAr: 'مفوض الإعلام والاتصال' },
  { userId: 'u-gsl', fullNameAr: 'سامي عبد الرحمن', roleNameAr: 'قائد المجموعة الكشفية' },
];

const audiences: Audience[] = [
  { kind: 'leadership', targetId: null, labelAr: null, allowed: true },
  { kind: 'unit', targetId: 'unit-a', labelAr: 'فرقة النيل أ', allowed: true },
  { kind: 'unit', targetId: 'unit-b', labelAr: 'فرقة النيل ب', allowed: false },
  { kind: 'section', targetId: 'sec-1', labelAr: 'قطاع الأشبال', allowed: false },
];

export const messagingFixture: MessagingRepository = {
  isConfigured: true,
  async capabilities() {
    return { ok: true as const, data: { view: true, send: true, broadcast: true, read: true } };
  },
  async summary() {
    return {
      ok: true as const,
      data: {
        unread: inboxRows.reduce((sum, row) => sum + row.unread, 0),
        unreadConversations: inboxRows.filter((row) => row.unread > 0).length,
        conversations: inboxRows.length,
        direct: inboxRows.filter((row) => row.kind === 'direct').length,
        broadcast: inboxRows.filter((row) => row.kind === 'broadcast').length,
      },
    };
  },
  async inbox() {
    return { ok: true as const, data: inboxRows };
  },
  async thread() {
    return { ok: true as const, data: directThread };
  },
  async recipients() {
    return { ok: true as const, data: recipients };
  },
  async audiences() {
    return { ok: true as const, data: audiences };
  },
  async sendDirect() {
    return { ok: true as const, data: { conversationId: 'c-direct-1', messageId: 'm-5' } };
  },
  async send() {
    return { ok: true as const, data: { conversationId: 'c-direct-1', messageId: 'm-5' } };
  },
  async broadcast() {
    return { ok: true as const, data: { conversationId: 'c-broadcast-3', messageId: 'm-6', recipients: 2 } };
  },
  async markRead() {
    return { ok: true as const, data: 2 };
  },
};
