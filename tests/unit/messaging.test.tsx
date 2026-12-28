import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Messages } from '../../src/app/pages/Messages';
import { MessageThread } from '../../src/app/pages/MessageThread';
import {
  setMessagingRepository,
  type InboxRow,
  type MessagingCapabilities,
  type MessagingRepository,
  type MessagingWrite,
  type Thread,
} from '../../src/core/messaging';

/**
 * The messaging screens.
 *
 * What they must not do: draw a control the server would refuse, count a message themselves, or decide who may read a
 * conversation. So the tests hold the three things they can get wrong — showing a form that is not theirs, sending
 * something other than what was typed, and presenting a refusal as a generic error — plus the receipt, which is the
 * only claim the module makes about the other person.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const row = (over: Partial<InboxRow> = {}): InboxRow => ({
  conversationId: 'c-1',
  kind: 'direct',
  subjectAr: null,
  audienceKind: null,
  audienceNameAr: null,
  otherName: 'محمود سيد',
  participantCount: 2,
  lastBody: 'وصلت أمس، والاعتماد محتاج توقيعك.',
  lastAt: '2026-12-27T08:00:00.000Z',
  lastSenderName: 'محمود سيد',
  lastIsMe: false,
  unread: 2,
  ...over,
});

const thread: Thread = {
  conversation: {
    id: 'c-1',
    kind: 'direct',
    subjectAr: null,
    audienceKind: null,
    audienceNameAr: null,
    createdAt: '2026-12-27T07:00:00.000Z',
    participants: [
      { userId: 'me', name: 'سامي عبد الرحمن', isMe: true },
      { userId: 'fin', name: 'محمود سيد', isMe: false },
    ],
  },
  messages: [
    {
      messageId: 'm-1',
      senderId: 'me',
      senderName: 'سامي عبد الرحمن',
      body: 'محتاج موقف الفاتورة.',
      createdAt: '2026-12-27T07:00:00.000Z',
      mine: true,
      readBy: [{ userId: 'fin', name: 'محمود سيد', readAt: '2026-12-27T07:05:00.000Z' }],
    },
    {
      messageId: 'm-2',
      senderId: 'fin',
      senderName: 'محمود سيد',
      body: 'وصلت أمس، والاعتماد محتاج توقيعك.',
      createdAt: '2026-12-27T08:00:00.000Z',
      mine: false,
      readBy: [],
    },
    {
      messageId: 'm-3',
      senderId: 'me',
      senderName: 'سامي عبد الرحمن',
      body: 'هوقّعها النهاردة.',
      createdAt: '2026-12-27T08:10:00.000Z',
      mine: true,
      readBy: [],
    },
  ],
};

const caps = (over: Partial<MessagingCapabilities> = {}): MessagingCapabilities => ({
  view: true,
  send: true,
  broadcast: true,
  read: true,
  ...over,
});

function fake(over: Partial<MessagingRepository> = {}): MessagingRepository {
  return {
    isConfigured: true,
    capabilities: async () => ({ ok: true as const, data: caps() }),
    summary: async () => ({
      ok: true as const,
      data: { unread: 2, unreadConversations: 1, conversations: 1, direct: 1, broadcast: 0 },
    }),
    inbox: async () => ({ ok: true as const, data: [row()] }),
    thread: async () => ({ ok: true as const, data: thread }),
    recipients: async () => ({ ok: true as const, data: [{ userId: 'fin', fullNameAr: 'محمود سيد', roleNameAr: 'أمين صندوق' }] }),
    audiences: async () => ({
      ok: true as const,
      data: [
        { kind: 'leadership' as const, targetId: null, labelAr: null, allowed: true },
        { kind: 'unit' as const, targetId: 'unit-a', labelAr: 'فرقة النيل أ', allowed: true },
        { kind: 'unit' as const, targetId: 'unit-b', labelAr: 'فرقة النيل ب', allowed: false },
      ],
    }),
    sendDirect: async () => ({ ok: true as const, data: { conversationId: 'c-1', messageId: 'm-3' } }),
    send: async () => ({ ok: true as const, data: { conversationId: 'c-1', messageId: 'm-3' } }),
    broadcast: async () => ({ ok: true as const, data: { conversationId: 'c-9', messageId: 'm-9', recipients: 3 } }),
    markRead: async () => ({ ok: true as const, data: 2 }),
    ...over,
  };
}

function renderInbox(repository: MessagingRepository) {
  setMessagingRepository(repository);
  return render(
    <MemoryRouter initialEntries={['/admin/messages']}>
      <Routes>
        <Route path="/admin/messages" element={<Messages />} />
        <Route path="/admin/messages/:conversationId" element={<div>المحادثة</div>} />
        <Route path="/admin" element={<div>لوحة المتابعة</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('the inbox', () => {
  it('shows the conversations the server returned, with the unread count it returned', async () => {
    renderInbox(fake());
    expect(await screen.findByText('محمود سيد')).toBeTruthy();
    expect(screen.getByLabelText(/رسالتان غير مقروءتين/)).toBeTruthy();
  });

  it('does not draw the module at all for an account without the capability', async () => {
    renderInbox(fake({ capabilities: async () => ({ ok: true as const, data: caps({ view: false, send: false, broadcast: false, read: false }) }) }));
    // Sent to the dashboard instead of a page that then refuses it: the module is not part of this account's product.
    expect(await screen.findByText('لوحة المتابعة')).toBeTruthy();
    expect(screen.queryByText('محمود سيد')).toBeNull();
  });

  it('offers no compose form to an account that may not write', async () => {
    renderInbox(fake({ capabilities: async () => ({ ok: true as const, data: caps({ send: false, broadcast: false }) }) }));
    await screen.findByText('محمود سيد');
    expect(screen.queryByRole('button', { name: /محادثة جديدة/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /رسالة جماعية/ })).toBeNull();
  });

  it('sends exactly the recipient and the words that were chosen', async () => {
    const sendDirect = vi.fn(async (): Promise<MessagingWrite> => ({
      ok: true as const,
      data: { conversationId: 'c-1', messageId: 'm-3' },
    }));
    renderInbox(fake({ sendDirect }));

    await userEvent.click(await screen.findByRole('button', { name: /محادثة جديدة/ }));
    await screen.findByRole('option', { name: /محمود سيد/ });
    await userEvent.selectOptions(screen.getByRole('combobox'), 'fin');
    await userEvent.type(screen.getByRole('textbox', { name: /نص الرسالة/ }), 'الفاتورة اتوقعت.');
    await userEvent.click(screen.getByRole('button', { name: /إرسال/ }));

    await waitFor(() => expect(sendDirect).toHaveBeenCalledWith('fin', 'الفاتورة اتوقعت.'));
    expect(await screen.findByText('المحادثة')).toBeTruthy();
  });

  it('puts a refusal under the field it names, in the sentence the locale gives', async () => {
    const sendDirect = vi.fn(async (): Promise<MessagingWrite> => ({
      ok: false as const,
      problem: { code: 'recipient_not_staff', params: {} },
    }));
    renderInbox(fake({ sendDirect }));

    await userEvent.click(await screen.findByRole('button', { name: /محادثة جديدة/ }));
    await userEvent.selectOptions(await screen.findByRole('combobox'), 'fin');
    await userEvent.type(screen.getByRole('textbox', { name: /نص الرسالة/ }), 'رسالة');
    await userEvent.click(screen.getByRole('button', { name: /إرسال/ }));

    expect(await screen.findByText(/المراسلات الداخلية للمستخدمين بس/)).toBeTruthy();
    // A refusal is not a navigation: the person stays on the form with their words.
    expect(screen.queryByText('المحادثة')).toBeNull();
  });

  it('offers only the audiences the server allowed', async () => {
    renderInbox(fake());
    await userEvent.click(await screen.findByRole('button', { name: /رسالة جماعية/ }));
    const select = await screen.findByRole('combobox');
    const values = Array.from(select.querySelectorAll('option')).map((option) => option.getAttribute('value'));
    expect(values).toContain('unit:unit-a');
    expect(values).toContain('leadership:');
    expect(values).not.toContain('unit:unit-b');
  });

  it('filters to the unread without asking the server again', async () => {
    renderInbox(
      fake({
        inbox: async () => ({
          ok: true as const,
          data: [row({ unread: 2 }), row({ conversationId: 'c-2', otherName: 'هدى مصطفى', unread: 0 })],
        }),
        summary: async () => ({
          ok: true as const,
          data: { unread: 2, unreadConversations: 1, conversations: 2, direct: 2, broadcast: 0 },
        }),
      }),
    );
    await screen.findByText('هدى مصطفى');
    await userEvent.click(screen.getByRole('button', { name: /غير المقروء/ }));
    expect(screen.queryByText('هدى مصطفى')).toBeNull();
    expect(screen.getByText('محمود سيد')).toBeTruthy();
  });
});

describe('one conversation', () => {
  it('marks the thread read on open, and shows who read what', async () => {
    const markRead = vi.fn(async () => ({ ok: true as const, data: 1 }));
    setMessagingRepository(fake({ markRead }));
    render(
      <MemoryRouter initialEntries={['/admin/messages/c-1']}>
        <Routes>
          <Route path="/admin/messages/:conversationId" element={<MessageThread />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('وصلت أمس، والاعتماد محتاج توقيعك.')).toBeTruthy();
    await waitFor(() => expect(markRead).toHaveBeenCalledWith('c-1'));
    // The sender's message says who read it; the reply that nobody has read yet says so.
    expect(screen.getByText(/قراها محمود سيد/)).toBeTruthy();
    expect(screen.getByText(/لسه ماقراهاش حد/)).toBeTruthy();
  });

  it('sends a reply with the words that were typed, then re-reads the thread', async () => {
    const send = vi.fn(async () => ({ ok: true as const, data: { conversationId: 'c-1', messageId: 'm-3' } }));
    const read = vi.fn(async () => ({ ok: true as const, data: thread }));
    setMessagingRepository(fake({ send, thread: read }));
    render(
      <MemoryRouter initialEntries={['/admin/messages/c-1']}>
        <Routes>
          <Route path="/admin/messages/:conversationId" element={<MessageThread />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('وصلت أمس، والاعتماد محتاج توقيعك.');
    const before = read.mock.calls.length;
    await userEvent.type(screen.getByRole('textbox', { name: /رد/ }), 'تمام، هوقّعها.');
    await userEvent.click(screen.getByRole('button', { name: /إرسال/ }));

    await waitFor(() => expect(send).toHaveBeenCalledWith('c-1', 'تمام، هوقّعها.'));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
  });

  it('shows no reply box to an account that may not write, and says why', async () => {
    setMessagingRepository(fake({ capabilities: async () => ({ ok: true as const, data: caps({ send: false }) }) }));
    render(
      <MemoryRouter initialEntries={['/admin/messages/c-1']}>
        <Routes>
          <Route path="/admin/messages/:conversationId" element={<MessageThread />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('وصلت أمس، والاعتماد محتاج توقيعك.');
    expect(screen.queryByRole('button', { name: /إرسال/ })).toBeNull();
    expect(screen.getByText(/مالكش صلاحية تكتب رد/)).toBeTruthy();
  });

  it('says the conversation is not this person\'s, rather than showing an empty thread', async () => {
    setMessagingRepository(
      fake({
        thread: async () => ({ ok: false as const, reason: 'forbidden' as const, messageKey: 'messaging.states.forbidden' }),
      }),
    );
    render(
      <MemoryRouter initialEntries={['/admin/messages/c-9']}>
        <Routes>
          <Route path="/admin/messages/:conversationId" element={<MessageThread />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('مالكش صلاحية تشوف الرسائل.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
