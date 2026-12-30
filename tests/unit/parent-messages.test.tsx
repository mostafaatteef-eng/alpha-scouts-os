import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ParentMessages } from '../../src/app/pages/ParentMessages';
import {
  setGuardianMessageRepository,
  type GuardianMessage,
  type GuardianMessageRepository,
} from '../../src/core/guardians/messages';

/**
 * The guardian's messages.
 *
 * The screen is a broadcast read back, not a conversation: it shows the subject, the body and who wrote it, and it
 * says plainly when nothing has been sent. What it must not do is draw an empty screen that reads as a failure — a
 * guardian who has been written to nothing yet is told so.
 */

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setGuardianMessageRepository(null);
});

const message = (over: Partial<GuardianMessage> = {}): GuardianMessage => ({
  conversationId: 'conv-1',
  subjectAr: 'موعد المعسكر',
  body: 'المعسكر يوم ٢٠ ديسمبر في مركز التدريب.',
  sentAt: '2026-12-10T09:00:00Z',
  senderName: 'أ. كريم',
  ...over,
});

function fake(messages: GuardianMessage[]) {
  const repo = {
    isConfigured: true,
    load: vi.fn(async () => ({ ok: true as const, data: messages })),
  } as unknown as GuardianMessageRepository;
  setGuardianMessageRepository(repo);
  return repo;
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <ParentMessages />
    </MemoryRouter>,
  );
}

describe('the guardian messages screen', () => {
  it('shows what was sent, with who wrote it', async () => {
    fake([message()]);
    renderScreen();
    await waitFor(() => expect(screen.getByText('موعد المعسكر')).toBeTruthy());
    expect(screen.getByText(/المعسكر يوم/)).toBeTruthy();
    expect(screen.getByText(/أ\. كريم/)).toBeTruthy();
  });

  it('says nothing has been sent yet instead of drawing an empty page', async () => {
    fake([]);
    renderScreen();
    await waitFor(() => expect(screen.getByText('لسه مفيش رسائل موجهة لأولياء الأمور.')).toBeTruthy());
  });

  it('shows the refusal the server sent, not a blank screen', async () => {
    const repo = {
      isConfigured: true,
      load: vi.fn(async () => ({ ok: false as const, reason: 'forbidden', messageKey: 'parent.states.forbidden' })),
    } as unknown as GuardianMessageRepository;
    setGuardianMessageRepository(repo);
    renderScreen();
    await waitFor(() => expect(screen.getByText('الحساب دا مش مسموح له يقرأ البيانات دي.')).toBeTruthy());
  });
});
