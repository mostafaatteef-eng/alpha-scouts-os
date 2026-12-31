import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Feedback } from '../../src/app/pages/Feedback';
import { MeetingFeedback } from '../../src/app/pages/MeetingFeedback';
import {
  setFeedbackRepository,
  type FeedbackForm,
  type FeedbackRepository,
  type FeedbackSummary,
} from '../../src/core/feedback';

const form: FeedbackForm = { meetingTitle: 'اجتماع الفرقة', startsAt: '2026-12-29T17:00:00Z', closed: false };
const summary: FeedbackSummary = {
  meeting: 'm-1',
  attendees: 12,
  responses: 8,
  smallSample: false,
  averages: { clarity: 4.25, usefulness: 3.5, timekeeping: 2.75, heard: 3, overall: 4 },
  weakest: 'timekeeping',
};

const repository = (overrides: Partial<FeedbackRepository>): FeedbackRepository => ({
  isConfigured: true,
  open: async () => ({ ok: true, data: form }),
  submit: async () => ({ ok: true, data: true }),
  link: async () => ({ ok: true, data: { token: 'tok-1', closed: false } }),
  summary: async () => ({ ok: true, data: summary }),
  ...overrides,
});

const renderForm = () =>
  render(
    <MemoryRouter initialEntries={['/feedback/tok-1']}>
      <Routes>
        <Route path="/feedback/:token" element={<Feedback />} />
      </Routes>
    </MemoryRouter>,
  );

const renderAdmin = () =>
  render(
    <MemoryRouter initialEntries={['/admin/meetings/m-1/feedback']}>
      <Routes>
        <Route path="/admin/meetings/:meetingId/feedback" element={<MeetingFeedback />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => setFeedbackRepository(null));

describe('the members evaluation of a meeting', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('opens by token alone and asks the five items', async () => {
    setFeedbackRepository(repository({}));
    renderForm();
    expect(screen.getByTestId('feedback-loading')).toBeInTheDocument();
    const list = await screen.findByTestId('feedback-form');
    expect(screen.getByText('اجتماع الفرقة')).toBeInTheDocument();
    expect(list.textContent).toContain('وضوح هدف الاجتماع');
    expect(list.textContent).toContain('الإحساس إن رأيك اتسمع');
  });

  it('will not send until all five are answered, then thanks the member', async () => {
    setFeedbackRepository(repository({}));
    renderForm();
    const list = await screen.findByTestId('feedback-form');
    const send = screen.getByRole('button', { name: 'إرسال التقييم' });
    expect(send).toBeDisabled();
    for (const group of Array.from(list.querySelectorAll('[role="radiogroup"]'))) {
      fireEvent.click(group.querySelectorAll('input')[3]);
    }
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(await screen.findByTestId('feedback-sent')).toBeInTheDocument();
  });

  it('a link that is not known is said plainly, not drawn as an empty form', async () => {
    setFeedbackRepository(repository({ open: async () => ({ ok: false, reason: 'unknown_link', messageKey: 'feedback.states.unknownLink' }) }));
    renderForm();
    expect(await screen.findByTestId('feedback-failed')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-form')).toBeNull();
  });

  it('the administration sees answers out of the people who were there, item by item, with the weakest named', async () => {
    setFeedbackRepository(repository({}));
    renderAdmin();
    expect(await screen.findByTestId('feedback-admin-items')).toBeInTheDocument();
    const counts = screen.getByTestId('feedback-admin-counts').textContent ?? '';
    expect(counts).toContain('8');
    expect(counts).toContain('12');
    const items = screen.getByTestId('feedback-admin-items').textContent ?? '';
    expect(items).toContain('إدارة الوقت');
    expect(items).toContain('أضعف بند');
    // Eight answers is not a small sample, so the warning is absent.
    expect(screen.queryByTestId('feedback-admin-small')).toBeNull();
  });

  it('a small sample is named, and no answers at all is an empty state with its reason', async () => {
    setFeedbackRepository(repository({
      summary: async () => ({ ok: true, data: { ...summary, responses: 2, smallSample: true } }),
    }));
    const { unmount } = renderAdmin();
    expect((await screen.findByTestId('feedback-admin-small')).textContent).toContain('2');
    unmount();
    setFeedbackRepository(repository({
      summary: async () => ({ ok: true, data: { ...summary, responses: 0, smallSample: true, averages: null, weakest: null } }),
    }));
    renderAdmin();
    expect(await screen.findByTestId('feedback-admin-empty')).toBeInTheDocument();
  });

  it('a meeting that is not there says so and goes back, and is not offered a retry', async () => {
    setFeedbackRepository(repository({
      summary: async () => ({ ok: false, reason: 'not_found', messageKey: 'feedback.states.meetingNotFound' }),
    }));
    renderAdmin();
    const failed = await screen.findByTestId('feedback-admin-failed');
    expect(failed.textContent).toContain('الاجتماع مش موجود');
    expect(screen.getByRole('link', { name: 'رجوع للاجتماعات' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'جرّب تاني' })).toBeNull();
  });

  it('a failed read on the administration screen offers a retry', async () => {
    setFeedbackRepository(repository({ summary: async () => ({ ok: false, reason: 'forbidden', messageKey: 'feedback.states.forbidden' }) }));
    renderAdmin();
    expect(await screen.findByTestId('feedback-admin-failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'جرّب تاني' })).toBeInTheDocument();
  });
});
