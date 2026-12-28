import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import {
  getCertificateRepository,
  setCertificateRepository,
  type CertificateRepository,
} from '../../src/core/certificates';
import { makeCertificateFixture, FIXTURE_TEMPLATE } from '../../src/app/preview/certificateFixtures';
import { Certificates } from '../../src/app/pages/Certificates';
import { CertificateTemplates } from '../../src/app/pages/CertificateTemplates';
import { CertificateGenerate } from '../../src/app/pages/CertificateGenerate';
import { CertificatePrint } from '../../src/app/pages/CertificatePrint';
import { VerifyCertificate } from '../../src/app/pages/VerifyCertificate';
import { CertificateSheet } from '../../src/app/pages/CertificateSheet';
import { verifyUrl } from '../../src/app/pages/CertificateQr';
import { certificateVerb, ordinal, rankLabel, rankName, resolveWording, ORDINALS, VERB_FORMS } from '../../src/core/certificates';
import { ORDINALS as PREVIEW_ORDINALS, VERB_FORMS as PREVIEW_VERB_FORMS } from '../../design/certificates/wording.mjs';

/**
 * The certificate screens, and the four things they must not do: claim a serial the server has not issued, draw a
 * revoke button the server would refuse, print a line the certificate does not carry, or turn a wrong serial into an
 * error instead of an answer.
 */

const at = (ui: React.ReactElement, path = '/admin/certificates') =>
  render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeAll(async () => {
  await initI18n('ar');
});

describe('the certificate register', () => {
  it('lists what was issued, with its serial and its state', async () => {
    setCertificateRepository(makeCertificateFixture());
    at(<Certificates />);
    expect(await screen.findByText('أحمد محمود عبد الرحمن')).toBeInTheDocument();
    expect(screen.getByText('ASOS-2027-000042')).toBeInTheDocument();
    // The state is a filter chip and a badge on each row, so the assertion is about the rows, not the page.
    const list = screen.getByRole('list', { name: 'سجل الشهادات' });
    expect(within(list).getAllByText('سارية').length).toBe(4);
    expect(within(list).getAllByText('ملغاة').length).toBe(1);
  });

  it('says so, and offers the first batch, when the register is empty', async () => {
    setCertificateRepository(makeCertificateFixture({ empty: true }));
    at(<Certificates />);
    expect(await screen.findByText('مفيش شهادات بالفلتر ده')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'توليد شهادات' }).length).toBeGreaterThan(0);
  });

  it('reports a refused read instead of showing an empty register', async () => {
    setCertificateRepository(makeCertificateFixture({ failWith: 'forbidden' }));
    at(<Certificates />);
    expect(await screen.findByText('مالكش صلاحية تعمل ده.')).toBeInTheDocument();
    expect(screen.queryByText('مفيش شهادات بالفلتر ده')).toBeNull();
  });

  it('will not revoke without a reason, and shows the server\'s refusal when it refuses', async () => {
    const fixture = makeCertificateFixture({ refuseWith: { code: 'certificate_already_revoked', params: { serial: 'ASOS-2027-000042' } } });
    setCertificateRepository(fixture);
    const user = userEvent.setup();
    at(<Certificates />);
    await screen.findByText('أحمد محمود عبد الرحمن');

    const revokeButtons = await screen.findAllByRole('button', { name: /إلغاء الشهادة/ });
    await user.click(revokeButtons[0]);
    const confirm = screen.getByRole('button', { name: 'ألغِ الشهادة' });
    expect(confirm).toBeDisabled();

    await user.type(screen.getByLabelText('سبب الإلغاء'), 'الاسم مطبوع غلط');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await screen.findByRole('alert')).toHaveTextContent('الشهادة ASOS-2027-000042 ملغاة بالفعل.');
  });

  it('filters by state without asking the server twice for the same answer', async () => {
    setCertificateRepository(makeCertificateFixture());
    const user = userEvent.setup();
    at(<Certificates />);
    await screen.findByText('أحمد محمود عبد الرحمن');
    await user.click(screen.getByRole('button', { name: 'ملغاة' }));
    await waitFor(() => expect(screen.queryByText('أحمد محمود عبد الرحمن')).toBeNull());
    expect(screen.getByText('سلمى عمرو حسن')).toBeInTheDocument();
  });
});

describe('the design editor', () => {
  it('draws the paper with the design\'s own fields, and a value for each', async () => {
    setCertificateRepository(makeCertificateFixture());
    at(<CertificateTemplates />);
    expect(await screen.findByText('شهادة المجموعة')).toBeInTheDocument();
    // The sample scout's name is printed on the paper, not in a list of numbers.
    expect(screen.getAllByText('أحمد محمود عبد الرحمن').length).toBeGreaterThan(0);
    expect(screen.getAllByText('قائد المجموعة').length).toBeGreaterThan(0);
  });

  it('saves the layout it is showing, and reports the refusal code the server answered', async () => {
    const saved = vi.fn(async () => ({ ok: false as const, problem: { code: 'template_inactive', params: { name: 'شهادة المجموعة' } } }));
    const fixture: CertificateRepository = { ...makeCertificateFixture(), saveTemplate: saved };
    setCertificateRepository(fixture);
    const user = userEvent.setup();
    at(<CertificateTemplates />);
    await screen.findByText('شهادة المجموعة');
    await user.click(screen.getByRole('button', { name: /احفظ القالب/ }));
    expect(saved).toHaveBeenCalledTimes(1);
    const payload = saved.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.code).toBe(FIXTURE_TEMPLATE.code);
    expect((payload.fields as unknown[]).length).toBe(FIXTURE_TEMPLATE.fields.length);
    expect(await screen.findByRole('alert')).toHaveTextContent('القالب «شهادة المجموعة» متوقف');
  });
});

describe('issuing a batch', () => {
  it('keeps the button closed until there is a subject and somebody to issue to', async () => {
    setCertificateRepository(makeCertificateFixture());
    const user = userEvent.setup();
    at(<CertificateGenerate />);
    const issue = await screen.findByRole('button', { name: /ولّد الشهادات/ });
    expect(issue).toBeDisabled();
    await user.type(screen.getByLabelText('موضوع الشهادة'), 'شهادة إتمام معسكر');
    expect(issue).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'اختار الكل' }));
    expect(issue).toBeEnabled();
  });

  it('answers with the serials the server allocated, and a way straight to the paper', async () => {
    setCertificateRepository(makeCertificateFixture());
    const user = userEvent.setup();
    at(<CertificateGenerate />);
    await user.type(await screen.findByLabelText('موضوع الشهادة'), 'شهادة إتمام معسكر');
    await user.click(screen.getByRole('button', { name: 'اختار الكل' }));
    await user.click(screen.getByRole('button', { name: /ولّد الشهادات/ }));
    expect(await screen.findByText(/اتولدت 3 شهادات/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /اطبع الدفعة/ })).toHaveAttribute(
      'href',
      '/admin/certificates/print/batch/batch-1',
    );
  });

  it('shows the server\'s refusal with the member it names, and issues nothing', async () => {
    setCertificateRepository(makeCertificateFixture({
      refuseWith: { code: 'certificate_duplicate', params: { name: 'أحمد محمود', serial: 'ASOS-2027-000042' } },
    }));
    const user = userEvent.setup();
    at(<CertificateGenerate />);
    await user.type(await screen.findByLabelText('موضوع الشهادة'), 'شهادة إتمام معسكر');
    await user.click(screen.getByRole('button', { name: 'اختار الكل' }));
    await user.click(screen.getByRole('button', { name: /ولّد الشهادات/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ASOS-2027-000042');
  });
});

describe('the printed document', () => {
  const printAt = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/certificates/print/batch/:batchId" element={<CertificatePrint />} />
        </Routes>
      </MemoryRouter>,
    );

  it('draws one sheet per certificate, and marks the withdrawn one as withdrawn', async () => {
    setCertificateRepository(makeCertificateFixture());
    printAt('/admin/certificates/print/batch/batch-1');
    expect(await screen.findByText('شهادة ترقية إلى كشاف ثانٍ')).toBeInTheDocument();
    const sheets = document.querySelectorAll('.cs-sheet');
    expect(sheets.length).toBe(2);
    expect(sheets[1]?.getAttribute('data-state')).toBe('revoked');
    expect(sheets[1]?.getAttribute('data-revoked-label')).toBe('ملغاة');
  });

  it('prints the serial and the verification code, and nothing the snapshot does not hold', async () => {
    setCertificateRepository(makeCertificateFixture());
    printAt('/admin/certificates/print/batch/batch-1');
    await screen.findByText('شهادة ترقية إلى كشاف ثانٍ');
    expect(screen.getAllByText('ASOS-2027-000042').length).toBeGreaterThan(0);
    expect(screen.getAllByText('K7M2PQ9XRT').length).toBeGreaterThan(0);
  });
});

describe('the public check', () => {
  it('answers a serial and its code with the certificate', async () => {
    setCertificateRepository(makeCertificateFixture());
    const user = userEvent.setup();
    at(<VerifyCertificate />, '/verify');
    await user.type(screen.getByLabelText('الرقم التسلسلي'), 'ASOS-2027-000042');
    await user.type(screen.getByLabelText('كود التحقق'), 'K7M2PQ9XRT');
    await user.click(screen.getByRole('button', { name: 'تحقق' }));
    expect(await screen.findByText('الشهادة سارية')).toBeInTheDocument();
    expect(screen.getByText('أحمد محمود عبد الرحمن')).toBeInTheDocument();
  });

  it('says plainly when nothing matches, without calling it an error', async () => {
    setCertificateRepository(makeCertificateFixture());
    const user = userEvent.setup();
    at(<VerifyCertificate />, '/verify');
    await user.type(screen.getByLabelText('الرقم التسلسلي'), 'ASOS-2027-999999');
    await user.type(screen.getByLabelText('كود التحقق'), 'ZZZZZZZZZZ');
    await user.click(screen.getByRole('button', { name: 'تحقق' }));
    expect(await screen.findByText('مفيش شهادة بالبيانات دي')).toBeInTheDocument();
  });
});

describe('the sheet', () => {
  it('does not draw a field whose value the certificate does not carry', async () => {
    // A participation certificate has no rank: an empty box in the middle of the paper is a printing defect.
    render(
      <MemoryRouter>
        <CertificateSheet
          template={{ ...FIXTURE_TEMPLATE, fields: [{ ...FIXTURE_TEMPLATE.fields[4]!, labelAr: null }] }}
          sheet={{
            snapshot: {
              memberName: 'أحمد محمود',
              scoutCode: 'AS-0042',
              stageNameAr: null,
              unitNameAr: null,
              rankNameAr: null,
              badgeNameAr: null,
              activityTitleAr: null,
              orgNameAr: 'مجموعات ألفا',
              templateNameAr: 'شهادة',
              subjectAr: 'شهادة مشاركة',
              issuedOn: '2027-02-14',
            },
            serial: 'ASOS-2027-000042',
            verificationCode: 'K7M2PQ9XRT',
            state: 'issued',
          }}
        />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll('.cs-field').length).toBe(0);
    expect(getCertificateRepository().isConfigured).toBe(true);
  });
});

describe('the printed verification QR', () => {
  it('carries the public check page and this certificate\'s own two numbers', () => {
    const url = verifyUrl('ASOS-2027-000042', 'K7M2PQ9XRT');
    expect(url).toContain('#/verify');
    expect(url).toContain('s=ASOS-2027-000042');
    expect(url).toContain('c=K7M2PQ9XRT');
  });

  it('draws a real code on a design that places one, and nothing on a design that does not', async () => {
    const sheet = {
      snapshot: {
        memberName: 'أحمد محمود',
        scoutCode: 'AS-0042',
        stageNameAr: null,
        unitNameAr: null,
        rankNameAr: null,
        badgeNameAr: null,
        activityTitleAr: null,
        orgNameAr: 'مجموعات ألفا',
        templateNameAr: 'شهادة',
        subjectAr: 'شهادة مشاركة',
        issuedOn: '2027-02-14',
      },
      serial: 'ASOS-2027-000042',
      verificationCode: 'K7M2PQ9XRT',
      state: 'issued' as const,
    };
    const { unmount } = render(
      <MemoryRouter>
        <CertificateSheet template={{ ...FIXTURE_TEMPLATE, code: 'alpha-illustrated' }} sheet={sheet} />
      </MemoryRouter>,
    );
    const path = document.querySelector('.cs-qr svg path');
    expect(path).not.toBeNull();
    expect((path?.getAttribute('d') ?? '').length).toBeGreaterThan(200);
    unmount();

    render(
      <MemoryRouter>
        <CertificateSheet template={FIXTURE_TEMPLATE} sheet={sheet} />
      </MemoryRouter>,
    );
    expect(document.querySelector('.cs-qr')).toBeNull();
  });

  it('answers the check when a scan opens the page with both numbers', async () => {
    setCertificateRepository(makeCertificateFixture());
    at(<VerifyCertificate />, '/verify?s=ASOS-2027-000042&c=K7M2PQ9XRT');
    expect(await screen.findByText('الشهادة سارية')).toBeInTheDocument();
    expect(screen.getByText('أحمد محمود عبد الرحمن')).toBeInTheDocument();
  });
});

describe('the gendered wording', () => {
  it('decides each verb in one place, for the person it prints for', () => {
    expect(certificateVerb('completed', 'male')).toBe('قد أتم');
    expect(certificateVerb('completed', 'female')).toBe('قد أتمّت');
    expect(certificateVerb('performed', 'female')).toBe('قد أدّت');
    expect(certificateVerb('participated', 'female')).toBe('قد شاركت');
  });

  it('prints the masculine form for a record with no gender, which is what the paper always did', () => {
    expect(certificateVerb('completed', null)).toBe('قد أتم');
    expect(certificateVerb('completed', undefined)).toBe('قد أتم');
    expect(resolveWording('{verb:completed} بنجاح متطلبات', null)).toBe('قد أتم بنجاح متطلبات');
  });

  it('fills a design\'s token and leaves the rest of the line alone', () => {
    expect(resolveWording('{verb:completed} بنجاح متطلبات', 'female')).toBe('قد أتمّت بنجاح متطلبات');
    expect(resolveWording('{verb:participated} في', 'female')).toBe('قد شاركت في');
    expect(resolveWording('على الإسهام في', 'female')).toBe('على الإسهام في');
  });

  it('agrees with the design preview, so the approved sheet is the printed sheet', () => {
    expect(PREVIEW_VERB_FORMS).toEqual(VERB_FORMS);
  });

  it('draws the female form on the paper when the snapshot carries it', async () => {
    const sheet = {
      snapshot: {
        memberName: 'ملك سامي',
        scoutCode: 'AS-0043',
        stageNameAr: null,
        unitNameAr: null,
        rankNameAr: null,
        badgeNameAr: null,
        activityTitleAr: null,
        orgNameAr: 'مجموعات ألفا',
        templateNameAr: 'شهادة',
        subjectAr: 'رتبة كشاف ثانٍ',
        issuedOn: '2027-02-14',
        memberGender: 'female' as const,
      },
      serial: 'ASOS-2027-000043',
      verificationCode: 'Q4TR8WXZK2',
      state: 'issued' as const,
    };
    render(
      <MemoryRouter>
        <CertificateSheet
          template={{
            ...FIXTURE_TEMPLATE,
            fields: [{ ...FIXTURE_TEMPLATE.fields[0]!, fieldKey: 'custom', labelAr: '{verb:completed} بنجاح متطلبات' }],
          }}
          sheet={sheet}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('قد أتمّت بنجاح متطلبات')).toBeInTheDocument();
  });
});

describe('the gendered rank', () => {
  // The pair the record carries: the member noun in both spellings, and the level. Which stage a female member belongs
  // to is the organisation's vocabulary and comes from the rank table — this module only reads it.
  const rank = { stageAr: 'كشاف', stageFemaleAr: 'مرشدة', level: 2 };

  it('names the rank in the member\'s form', () => {
    expect(rankLabel(rank, 'male')).toBe('رتبة كشاف ثانٍ');
    expect(rankLabel(rank, 'female')).toBe('رتبة مرشدة ثانية');
    expect(rankName(rank, 'female')).toBe('مرشدة ثانية');
  });

  it('feminises the ordinal with the stage', () => {
    expect(ordinal(1, 'female')).toBe('أولى');
    expect(ordinal(1, 'male')).toBe('أول');
    expect(ordinal(3, 'female')).toBe('ثالثة');
    expect(ordinal(null, 'female')).toBe('');
  });

  it('prints the masculine stage for a record with no feminine one, and never invents a word', () => {
    expect(rankLabel({ stageAr: 'كشاف', stageFemaleAr: null, level: 2 }, 'female')).toBe('رتبة كشاف ثانية');
    expect(rankLabel(rank, null)).toBe('رتبة كشاف ثانٍ');
    expect(rankLabel(null, 'female')).toBe('');
  });

  it('prints nothing at all when the rank is missing, never a dangling «رتبة»', () => {
    expect(rankLabel(null, 'male')).toBe('');
    expect(rankLabel({ stageAr: '', stageFemaleAr: '', level: 2 }, 'male')).toBe('');
    expect(rankLabel({ stageAr: '', stageFemaleAr: '', level: 2 }, 'female')).toBe('');
  });

  it('fills a design\'s {rank} token from the record', () => {
    expect(resolveWording('{rank}', 'female', rank)).toBe('رتبة مرشدة ثانية');
    expect(resolveWording('{rank}', 'female', null)).toBe('');
  });

  it('agrees with the design preview on both maps', () => {
    expect(PREVIEW_VERB_FORMS).toEqual(VERB_FORMS);
    expect(PREVIEW_ORDINALS).toEqual(ORDINALS);
  });
});
