/**
 * Fixed data for the certificate previews: one design, one portrait design, five certificates, and a small group.
 *
 * The numbers here are synthetic and clearly labelled as such on the preview strip. The fixture repository answers the
 * same interface the Supabase one does, and refuses with the same codes, so a screen can be reviewed in its refusal
 * state — and reviewed at 390 and 1440 — without a database and without a session.
 */
import {
  type ActivityOption,
  type CertificateFilter,
  type CertificateDecision,
  type CertificateRepository,
  type CertificateRequestRow,
  type CertificateRow,
  type CertificateTemplate,
  type IssueInput,
  type IssueResult,
  type MemberOption,
  type NamedOption,
  type PrintDocument,
  type Problem,
  type Read,
  type TemplateField,
  type UnitOption,
  type VerifyResult,
  type Write,
  type WriteResult,
} from '../../core/certificates';

const field = (
  fieldKey: TemplateField['fieldKey'],
  xPct: number,
  yPct: number,
  widthPct: number,
  fontSize: number,
  fontWeight: TemplateField['fontWeight'],
  align: TemplateField['align'],
  color: string,
  sortOrder: number,
  labelAr: string | null = null,
): TemplateField => ({
  fieldKey, labelAr, labelEn: null, xPct, yPct, widthPct, fontSize, fontWeight, align, color, sortOrder,
});

export const FIXTURE_FIELDS: TemplateField[] = [
  field('header', 20, 7, 60, 12, 400, 'center', '#5b6b68', 1, 'بسم الله الرحمن الرحيم'),
  field('org_name', 20, 14, 60, 16, 600, 'center', '#0f5c53', 2),
  field('subject', 15, 24, 70, 22, 700, 'center', '#12211f', 3),
  field('member_name', 15, 38, 70, 30, 700, 'center', '#12211f', 4),
  field('rank', 15, 51, 70, 16, 500, 'center', '#12211f', 5),
  field('activity', 15, 58, 70, 14, 400, 'center', '#5b6b68', 6),
  field('date', 15, 70, 70, 13, 400, 'center', '#12211f', 7),
  field('serial', 6, 89, 30, 10, 400, 'start', '#5b6b68', 8),
  field('verification_code', 64, 89, 30, 10, 400, 'end', '#5b6b68', 9),
  field('signature', 62, 78, 30, 12, 500, 'center', '#12211f', 10, 'قائد المجموعة'),
  field('footer', 10, 93, 80, 9, 400, 'center', '#5b6b68', 11, 'تُتحقّق صحة الشهادة بالرقم التسلسلي وكود التحقق على موقع المجموعة'),
];

export const FIXTURE_TEMPLATE: CertificateTemplate = {
  id: 'tpl-1',
  code: 'asos-standard',
  nameAr: 'شهادة المجموعة',
  nameEn: 'Group certificate',
  orientation: 'landscape',
  borderStyle: 'double',
  borderColor: '#0f5c53',
  backgroundColor: '#ffffff',
  accentColor: '#b8860b',
  backgroundPath: null,
  seal: true,
  logo: true,
  isActive: true,
  fields: FIXTURE_FIELDS,
};

export const FIXTURE_PORTRAIT: CertificateTemplate = {
  ...FIXTURE_TEMPLATE,
  id: 'tpl-2',
  code: 'asos-portrait',
  nameAr: 'شهادة تقدير طولية',
  orientation: 'portrait',
  borderStyle: 'ornament',
  isActive: false,
};

const row = (
  n: number,
  name: string,
  code: string,
  kind: CertificateRow['kind'],
  subject: string,
  state: CertificateRow['state'],
  issuedOn: string,
): CertificateRow => ({
  id: `cert-${n}`,
  serial: `ASOS-2027-${String(n).padStart(6, '0')}`,
  verificationCode: `K7M2PQ9XR${n}`,
  memberId: `mb-${n}`,
  memberName: name,
  scoutCode: code,
  kind,
  subjectAr: subject,
  issuedOn,
  state,
  batchId: 'batch-1',
  templateNameAr: 'شهادة المجموعة',
  revokedOn: state === 'revoked' ? '2027-03-09' : null,
  revokeReason: state === 'revoked' ? 'الاسم مطبوع غلط' : null,
  canRevoke: true,
});

export const FIXTURE_ROWS: CertificateRow[] = [
  row(42, 'أحمد محمود عبد الرحمن', 'AS-0042', 'rank', 'شهادة ترقية إلى كشاف ثانٍ', 'issued', '2027-02-14'),
  row(43, 'منة سامي فؤاد', 'AS-0043', 'badge', 'شهادة شارة الطيار الشراعي', 'issued', '2027-02-14'),
  row(44, 'يوسف رشدي كامل', 'AS-0044', 'activity', 'شهادة إتمام معسكر الشتاء', 'issued', '2027-02-20'),
  row(45, 'سلمى عمرو حسن', 'AS-0045', 'participation', 'شهادة مشاركة في معسكر الشتاء', 'revoked', '2027-02-20'),
  row(46, 'كريم فؤاد سعيد', 'AS-0046', 'service', 'شهادة خدمة مجتمع — 24 ساعة', 'issued', '2027-03-01'),
];

export const FIXTURE_UNITS: UnitOption[] = [
  { id: 'u-1', nameAr: 'فرقة النور' },
  { id: 'u-2', nameAr: 'فرقة الفجر' },
];

export const FIXTURE_MEMBERS: MemberOption[] = [
  { id: 'mb-1', scoutCode: 'AS-0042', name: 'أحمد محمود عبد الرحمن', unitId: 'u-1' },
  { id: 'mb-2', scoutCode: 'AS-0043', name: 'منة سامي فؤاد', unitId: 'u-1' },
  { id: 'mb-3', scoutCode: 'AS-0044', name: 'يوسف رشدي كامل', unitId: 'u-1' },
  { id: 'mb-4', scoutCode: 'AS-0046', name: 'كريم فؤاد سعيد', unitId: 'u-2' },
];

export const FIXTURE_ACTIVITIES: ActivityOption[] = [
  { id: 'act-1', titleAr: 'معسكر الشتاء التدريبي' },
  { id: 'act-2', titleAr: 'يوم الخدمة المجتمعية' },
];

export const FIXTURE_RANKS: NamedOption[] = [
  { id: 'rank-1', nameAr: 'كشاف ثانٍ', level: 2 },
  { id: 'rank-2', nameAr: 'كشاف أول', level: 2 },
  { id: 'rank-3', nameAr: 'متقدم', level: 3 },
];

export const FIXTURE_BADGES: NamedOption[] = [
  { id: 'badge-1', nameAr: 'شارة الطيار الشراعي', level: 4 },
  { id: 'badge-2', nameAr: 'شارة المترجم', level: 4 },
  { id: 'badge-3', nameAr: 'شارة صديق بنك الدم', level: 3 },
];

export const FIXTURE_DOCUMENT: PrintDocument = {
  template: FIXTURE_TEMPLATE,
  certificates: [
    {
      id: 'cert-42',
      serial: 'ASOS-2027-000042',
      verificationCode: 'K7M2PQ9XRT',
      state: 'issued',
      snapshot: {
        memberName: 'أحمد محمود عبد الرحمن',
        scoutCode: 'AS-0042',
        stageNameAr: 'الكشافة',
        unitNameAr: 'فرقة النور',
        rankNameAr: 'كشاف ثانٍ',
        badgeNameAr: null,
        activityTitleAr: null,
        orgNameAr: 'مجموعات ألفا الكشافة والإرشادية',
        templateNameAr: 'شهادة المجموعة',
        subjectAr: 'شهادة ترقية إلى كشاف ثانٍ',
        issuedOn: '2027-02-14',
      },
    },
    {
      id: 'cert-43',
      serial: 'ASOS-2027-000043',
      verificationCode: 'Q4TR8WXZK2',
      state: 'revoked',
      snapshot: {
        memberName: 'منة سامي فؤاد',
        scoutCode: 'AS-0043',
        stageNameAr: 'الكشافة',
        unitNameAr: 'فرقة النور',
        rankNameAr: null,
        badgeNameAr: 'شارة الطيار الشراعي',
        activityTitleAr: null,
        orgNameAr: 'مجموعات ألفا الكشافة والإرشادية',
        templateNameAr: 'شهادة المجموعة',
        subjectAr: 'شهادة شارة الطيار الشراعي',
        issuedOn: '2027-02-14',
      },
    },
  ],
};

export const FIXTURE_VERIFY: VerifyResult = {
  serial: 'ASOS-2027-000042',
  state: 'issued',
  memberName: 'أحمد محمود عبد الرحمن',
  subjectAr: 'شهادة ترقية إلى كشاف ثانٍ',
  issuedOn: '2027-02-14',
  orgNameAr: 'مجموعات ألفا الكشافة والإرشادية',
  kind: 'rank',
  revokedOn: null,
};

const refuse = (code: string, params: Record<string, string> = {}): Write => ({ ok: false, problem: { code, params } });

export interface FixtureOptions {
  /** Start in the empty state, so the empty screens can be reviewed. */
  empty?: boolean;
  /** Refuse the next write with this code, so the refusal state can be reviewed. */
  refuseWith?: Problem;
  /** Answer every read with a failure, so the error state can be reviewed. */
  failWith?: 'forbidden' | 'unknown';
}

export function makeCertificateFixture(options: FixtureOptions = {}): CertificateRepository {
  let designs = options.empty ? [] : [FIXTURE_TEMPLATE, FIXTURE_PORTRAIT];
  let rows = options.empty ? [] : [...FIXTURE_ROWS];

  const read = <T,>(data: T): Read<T> =>
    options.failWith
      ? { ok: false, reason: options.failWith, messageKey: `certificates.states.${options.failWith}` }
      : { ok: true, data };

  const filterRows = (filter: CertificateFilter) =>
    rows.filter((row) => {
      const search = filter.search.trim();
      const matchesSearch = search === ''
        || row.serial.includes(search)
        || row.memberName.includes(search)
        || row.scoutCode.includes(search);
      return matchesSearch
        && (filter.kind === null || row.kind === filter.kind)
        && (filter.state === null || row.state === filter.state);
    });

  return {
    isConfigured: true,
    async capabilities() {
      return { view: true, print: true, issue: true, revoke: true, design: true, request: true, approve: true };
    },
    async requests() {
      return read([] as CertificateRequestRow[]);
    },
    async request() {
      return { ok: true, data: { id: 'preview-request' } } as { ok: true; data: { id: string } };
    },
    async decide() {
      return {
        ok: true,
        data: { id: 'preview-request', state: 'approved', certificateId: null, serial: null },
      } as { ok: true; data: CertificateDecision };
    },
    async templates() {
      return read(designs);
    },
    async saveTemplate(payload) {
      if (options.refuseWith) return { ok: false, problem: options.refuseWith };
      const id = String(payload.id ?? `tpl-${designs.length + 1}`);
      const fields = (payload.fields as TemplateField[]) ?? [];
      const next: CertificateTemplate = {
        ...FIXTURE_TEMPLATE,
        id,
        code: String(payload.code ?? 'design'),
        nameAr: String(payload.name_ar ?? ''),
        orientation: payload.orientation === 'portrait' ? 'portrait' : 'landscape',
        isActive: payload.is_active !== false,
        fields,
      };
      designs = [...designs.filter((design) => design.id !== id), next];
      return { ok: true };
    },
    async certificates(filter) {
      return read(filterRows(filter));
    },
    async issue(input: IssueInput): Promise<WriteResult<IssueResult>> {
      if (options.refuseWith) return { ok: false, problem: options.refuseWith };
      const first = rows.length + 1;
      const added = input.memberIds.map((memberId, position) => {
        const member = FIXTURE_MEMBERS.find((candidate) => candidate.id === memberId);
        return {
          ...row(first + position, member?.name ?? 'عضو', member?.scoutCode ?? 'AS-0000', input.kind,
            input.subjectAr, 'issued', input.issuedOn),
          memberId,
        };
      });
      rows = [...added, ...rows];
      return {
        ok: true,
        data: {
          batchId: 'batch-1',
          count: added.length,
          firstSerial: added[0]?.serial ?? null,
          lastSerial: added[added.length - 1]?.serial ?? null,
        },
      };
    },
    async revoke(certificateId, reason) {
      if (options.refuseWith) return { ok: false, problem: options.refuseWith };
      if (reason.trim() === '') return refuse('revoke_reason_required');
      rows = rows.map((row) => (row.id === certificateId
        ? { ...row, state: 'revoked' as const, revokedOn: '2027-03-09', revokeReason: reason }
        : row));
      return { ok: true };
    },
    async printDocument() {
      return read(FIXTURE_DOCUMENT);
    },
    async backgroundUrl() {
      return null;
    },
    async units() {
      return read(FIXTURE_UNITS);
    },
    async members(unitId) {
      return read(FIXTURE_MEMBERS.filter((member) => member.unitId === unitId));
    },
    async activities() {
      return read(FIXTURE_ACTIVITIES);
    },
    async ranks() {
      return read(FIXTURE_RANKS);
    },
    async badges() {
      return read(FIXTURE_BADGES);
    },
    async verify(serial, code) {
      if (serial.trim() !== FIXTURE_VERIFY.serial || code.trim() !== 'K7M2PQ9XRT') return null;
      return FIXTURE_VERIFY;
    },
    async defaultFields() {
      return read(FIXTURE_FIELDS);
    },
    async uploadBackground() {
      return { ok: true, data: { path: 'templates/fixture.png' } };
    },
  };
}
