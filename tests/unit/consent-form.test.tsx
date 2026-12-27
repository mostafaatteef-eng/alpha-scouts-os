import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ConsentForm } from '../../src/app/pages/ConsentForm';
import {
  setConsentLinkRepository,
  type ConsentFormBody,
  type ConsentLinkRepository,
} from '../../src/core/consents';

/**
 * The guardian's form draws what the wording says and records one answer.
 *
 * Two properties are worth a test of their own: the form is built from the *stored* structure (so a heading or an
 * option cannot exist on the screen and not in the text), and a submission without the final declaration never reaches
 * the server — the section-5 answer is the signature, and a form that sends without it records a consent nobody gave.
 */
const body: ConsentFormBody = {
  used: false,
  expiresAt: '2027-01-10T00:00:00Z',
  member: { display_name: 'سارة محمد', scout_code: 'AS-2026-0151', stage_name_ar: 'الأشبال', unit_name_ar: 'فرقة الأشبال أ', birth_date: '2016-03-04' },
  guardian: { name: 'سارة عبد الله', phone: '+201001112223', email: null },
  text: {
    version: 3,
    body_text: '…',
    structure: {
      title: 'ALPHA SCOUTS',
      description: 'وصف',
      sections: [
        { key: 'member', heading: 'القسم الأول — بيانات العضو', fields: [{ key: 'full_name', label: 'الاسم الرباعي للعضو *', required: true }] },
        {
          key: 'data',
          heading: 'القسم الثاني — الموافقة على معالجة البيانات',
          body: 'أقر بأنني ولي الأمر…',
          options: [
            { value: 'granted', label: 'أوافق على تسجيل وإدارة بيانات العضو وفق التوضيح أعلاه.' },
            { value: 'refused', label: 'لا أوافق.' },
          ],
        },
        {
          key: 'declaration',
          heading: 'القسم الخامس — الإقرار النهائي',
          options: [{ value: 'confirmed', label: 'أؤكد أنني ولي الأمر أو الممثل القانوني للعضو…' }],
        },
      ],
    },
  },
  settings: { birth_date_required: true, refusal_effect: 'blocks_electronic', guardian_verification: 'declaration' },
  recorded: null,
};

function repository(overrides: Partial<ConsentLinkRepository> = {}): ConsentLinkRepository {
  return {
    isConfigured: true,
    async open() { return { ok: true as const, data: body }; },
    async submit() { return { ok: true as const, data: { status: 'granted', textVersion: 3, recordedAt: '2026-12-27T09:00:00Z' } }; },
    async withdraw() { return { ok: true as const, data: { stopped: 0 } }; },
    ...overrides,
  } as ConsentLinkRepository;
}

const draw = () =>
  render(
    <MemoryRouter>
      <ConsentForm token="t" />
    </MemoryRouter>,
  );

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByRole('textbox'), 'AS-2026-0151');
  await user.click(screen.getByRole('button', { name: 'افتح النموذج' }));
};

describe('the guardian consent form', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('opens with the membership code and nothing else', () => {
    setConsentLinkRepository(repository());
    draw();
    expect(screen.getByRole('button', { name: 'افتح النموذج' })).toBeInTheDocument();
    expect(screen.queryByText('القسم الثاني — الموافقة على معالجة البيانات')).not.toBeInTheDocument();
  });

  it('draws the sections, their paragraphs and their choices from the stored wording', async () => {
    const user = userEvent.setup();
    setConsentLinkRepository(repository());
    draw();
    await open(user);

    expect(await screen.findByText('القسم الأول — بيانات العضو')).toBeInTheDocument();
    expect(screen.getByText('القسم الثاني — الموافقة على معالجة البيانات')).toBeInTheDocument();
    expect(screen.getByText('أقر بأنني ولي الأمر…')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'لا أوافق.' })).toBeInTheDocument();
    expect(screen.getByText('سارة محمد')).toBeInTheDocument();
  });

  it('sends the answer the guardian chose, against the version it was shown', async () => {
    const user = userEvent.setup();
    const submit = vi.fn(async () => ({ ok: true as const, data: { status: 'granted', textVersion: 3, recordedAt: '2026-12-27T09:00:00Z' } }));
    setConsentLinkRepository(repository({ submit: submit as unknown as ConsentLinkRepository['submit'] }));
    draw();
    await open(user);

    const declaration = await screen.findByRole('radio', { name: /أؤكد أنني ولي الأمر/ });
    await user.click(declaration);
    await user.click(screen.getByRole('button', { name: 'أرسل الموافقة' }));

    expect(submit).toHaveBeenCalledTimes(1);
    const [, answer] = submit.mock.calls[0];
    expect(answer).toMatchObject({ declaration: true, data_processing: true, health_scope: 'essential', media_scope: 'internal' });
    expect(await screen.findByText('تم تسجيل إجابتك')).toBeInTheDocument();
  });

  it('refuses to send without the final declaration, and shows the sentence beside it', async () => {
    const user = userEvent.setup();
    const submit = vi.fn(async () => ({ ok: false as const, problem: { code: 'declaration_required', params: {} } }));
    setConsentLinkRepository(repository({ submit: submit as unknown as ConsentLinkRepository['submit'] }));
    draw();
    await open(user);

    await user.click(screen.getByRole('button', { name: 'أرسل الموافقة' }));
    const alerts = await screen.findAllByRole('alert');
    expect(within(alerts[0].parentElement ?? document.body).queryByText(/لازم تأكيد الإقرار النهائي/)).not.toBeNull();
    expect(screen.queryByText('تم تسجيل إجابتك')).not.toBeInTheDocument();
  });

  it('keeps a refusal a refusal: the section-2 answer decides the record', async () => {
    const user = userEvent.setup();
    const submit = vi.fn(async () => ({ ok: true as const, data: { status: 'refused', textVersion: 3, recordedAt: '2026-12-27T09:00:00Z' } }));
    setConsentLinkRepository(repository({ submit: submit as unknown as ConsentLinkRepository['submit'] }));
    draw();
    await open(user);

    await user.click(await screen.findByRole('radio', { name: 'لا أوافق.' }));
    await user.click(screen.getByRole('radio', { name: /أؤكد أنني ولي الأمر/ }));
    await user.click(screen.getByRole('button', { name: 'أرسل الموافقة' }));

    const [, answer] = submit.mock.calls[0];
    expect(answer).toMatchObject({ data_processing: false });
    expect(await screen.findByText(/لن يتم التسجيل الإلكتروني/)).toBeInTheDocument();
  });
});
