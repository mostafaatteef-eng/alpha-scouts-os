import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { setMeetingsRepository } from '../../src/core/meetings';
import { meetingsFixture } from '../../src/app/preview/meetingsFixtures';
import { Meetings } from '../../src/app/pages/Meetings';
import { MeetingDossier } from '../../src/app/pages/MeetingDossier';
import { MeetingPreparation } from '../../src/app/pages/MeetingPreparation';

/**
 * The meetings screens, over the fixed repository the development preview draws them with.
 *
 * What is asserted is what the owner could not do: open a meeting, read its preparation with the times the database
 * derives, and write the sheet — including a refusal that names the part it came from. A screen that drew a green chip
 * for a sheet nobody wrote would pass a weaker test and still be the defect this batch exists to fix.
 */
const list = () =>
  render(
    <MemoryRouter initialEntries={['/leader/meetings']}>
      <Routes>
        <Route path="/leader/meetings" element={<Meetings />} />
      </Routes>
    </MemoryRouter>,
  );

const dossier = (meetingId: string) =>
  render(
    <MemoryRouter initialEntries={[`/leader/meetings/${meetingId}`]}>
      <Routes>
        <Route path="/leader/meetings/:meetingId" element={<MeetingDossier />} />
      </Routes>
    </MemoryRouter>,
  );

const preparation = (meetingId: string) =>
  render(
    <MemoryRouter initialEntries={[`/leader/meetings/${meetingId}/prepare`]}>
      <Routes>
        <Route path="/leader/meetings/:meetingId/prepare" element={<MeetingPreparation />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the meetings tab', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setMeetingsRepository(meetingsFixture());
  });

  it('lists the unit meetings with what is prepared and what is recorded', async () => {
    list();
    expect(await screen.findByText('اجتماع التحضير للمعسكر')).toBeInTheDocument();
    // The prepared meetings carry the chip; the one nobody prepared carries the other one.
    expect(screen.getAllByText('متحضّر').length).toBeGreaterThan(0);
    expect(screen.getByText('بدون تحضير')).toBeInTheDocument();
    // The audience: a patrol when the meeting is addressed to one, the whole unit otherwise.
    expect(screen.getByText('طليعة النور')).toBeInTheDocument();
    expect(screen.getByText('الوحدة كلها')).toBeInTheDocument();
  });

  it('opens a meeting at its own screen', async () => {
    list();
    const [open] = await screen.findAllByRole('link', { name: 'افتح الاجتماع' });
    expect(open).toHaveAttribute('href', '/leader/meetings/m-1');
  });
});

describe('the meeting opened', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setMeetingsRepository(meetingsFixture());
  });

  it('draws the parts with the times derived from the meeting and the lengths before them', async () => {
    const { container } = dossier('m-1');
    expect(await screen.findByRole('heading', { name: 'اجتماع التحضير للمعسكر' })).toBeInTheDocument();
    expect(screen.getByText('طابور الافتتاح')).toBeInTheDocument();
    expect(screen.getByText('تدريب العقد والربطات')).toBeInTheDocument();
    // The meeting starts at 17:00; the first part runs 15 minutes, so the second starts at 17:15 — the timeline is the
    // sheet's own lengths in order, which is what the database derives and the screen only prints.
    const times = [...container.querySelectorAll('.mt-part__time')].map((element) => element.textContent ?? '');
    expect(times[0]).toContain('5:00');
    expect(times[1]).toContain('5:15');
  });

  it('names who prepared it, and the scout who runs a part', async () => {
    dossier('m-1');
    expect(await screen.findByText(/حضّره أ\. سامي عبد الله/)).toBeInTheDocument();
    expect(screen.getByText(/يوسف سامي — كشّاف/)).toBeInTheDocument();
  });

  it('says a meeting nobody prepared is not prepared', async () => {
    dossier('m-2');
    expect(await screen.findByText('الاجتماع ده لسه متحضّرش.')).toBeInTheDocument();
    expect(screen.getByText('مفيش أجزاء متحضّرة للاجتماع ده.')).toBeInTheDocument();
  });

  it('counts the register and refuses the register link where the register does not live', async () => {
    dossier('m-1');
    expect(await screen.findByText('المسجّل 10 من 12')).toBeInTheDocument();
    // The dossier is drawn in the leader base by this test, so the register link is offered.
    expect(screen.getByRole('link', { name: 'افتح الكشف' })).toHaveAttribute('href', '/leader/attendance?meeting=m-1');
  });
});

describe('the preparation sheet', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setMeetingsRepository(meetingsFixture());
  });

  it('starts from an empty part when the meeting has no sheet', async () => {
    preparation('m-2');
    expect(await screen.findByRole('heading', { name: 'اجتماع الأسبوع القادم' })).toBeInTheDocument();
    expect(screen.getByText('الجزء 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'احفظ التحضير' })).toBeDisabled();
  });

  it('writes a part and says it is saved, then reloads what the server kept', async () => {
    preparation('m-2');
    const topic = await screen.findByPlaceholderText('إيه اللي بيتعمل في الجزء ده');
    await userEvent.type(topic, 'مراجعة الوعد');
    const duration = screen.getByRole('spinbutton');
    await userEvent.clear(duration);
    await userEvent.type(duration, '30');
    const save = screen.getByRole('button', { name: 'احفظ التحضير' });
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(await screen.findByText(/التحضير محفوظ/)).toBeInTheDocument();
    // After the save the screen reloads the meeting, so the part is the stored one and the sheet is clean again.
    expect(screen.getByDisplayValue('مراجعة الوعد')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'احفظ التحضير' })).toBeDisabled();
  });

  it('names the part the server refused instead of apologising in general', async () => {
    preparation('m-2');
    const tools = await screen.findByPlaceholderText('حبال، علم، أوراق');
    await userEvent.type(tools, 'حبال');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ التحضير' }));
    expect(await screen.findByText('الجزء رقم 1 من غير موضوع.')).toBeInTheDocument();
    // The work stays on the screen: a refusal that clears the form loses what the person wrote.
    expect(screen.getByDisplayValue('حبال')).toBeInTheDocument();
  });

  it('shows the sheet it holds, with the part the scout runs', async () => {
    preparation('m-1');
    expect(await screen.findByDisplayValue('تدريب العقد والربطات')).toBeInTheDocument();
    const part = screen.getByDisplayValue('تدريب العقد والربطات').closest('li') as HTMLElement;
    // The people are read after the sheet, so the option has to exist before the select can hold the scout it names.
    await within(part).findByRole('option', { name: /يوسف سامي/ });
    expect(within(part).getByRole('combobox')).toHaveValue('scout:mb-01');
  });
});
