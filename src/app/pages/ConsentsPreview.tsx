/**
 * Development harness for the consent register: five members covering every state, one wording version in force.
 *
 * The counters are the fixture's own numbers, and the list is the same rows, so what the strip says and what the list
 * holds cannot disagree on screen — the real screen has that property because both come from one function.
 */
import {
  setConsentsRepository,
  type ConsentHistory,
  type ConsentRow,
  type ConsentSettings,
  type ConsentSummary,
  type ConsentTextVersion,
  type ConsentsRepository,
} from '../../core/consents';
import { Consents } from './Consents';

const rows: ConsentRow[] = [
  { memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', guardianId: 'g-1', guardianName: 'حسن محمود', guardianPhone: '+201198765432', state: 'granted', textVersion: 1, recordedAt: '2026-12-20T10:12:00Z', withdrawnAt: null, linkOpen: false },
  { memberId: 'm-2', scoutCode: 'AS-2026-0143', firstNameAr: 'يوسف', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', guardianId: 'g-1', guardianName: 'حسن محمود', guardianPhone: '+201198765432', state: 'outdated', textVersion: 1, recordedAt: '2026-12-02T09:40:00Z', withdrawnAt: null, linkOpen: false },
  { memberId: 'm-3', scoutCode: 'AS-2026-0151', firstNameAr: 'سارة', lastNameAr: 'محمد', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال', guardianId: 'g-2', guardianName: 'سارة عبد الله', guardianPhone: '+201001112223', state: 'none', textVersion: null, recordedAt: null, withdrawnAt: null, linkOpen: true },
  { memberId: 'm-4', scoutCode: 'AS-2026-0160', firstNameAr: 'أحمد', lastNameAr: 'علي', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال', guardianId: 'g-3', guardianName: 'أحمد فتحي', guardianPhone: '+201223334445', state: 'refused', textVersion: 2, recordedAt: '2026-12-21T18:05:00Z', withdrawnAt: null, linkOpen: false },
  { memberId: 'm-5', scoutCode: 'AS-2026-0171', firstNameAr: 'طه', lastNameAr: 'رمضان', unitNameAr: 'فرقة النيل ب', stageNameAr: 'البراعم', guardianId: 'g-4', guardianName: 'رمضان سيد', guardianPhone: '+201556667778', state: 'withdrawn', textVersion: 2, recordedAt: '2026-12-18T07:20:00Z', withdrawnAt: '2026-12-24T12:00:00Z', linkOpen: false },
];

const summary: ConsentSummary = { members: 5, granted: 1, outdated: 1, refused: 1, withdrawn: 1, none: 1, currentVersion: 2 };
const settings: ConsentSettings = { birthDateRequired: true, refusalEffect: 'blocks_electronic', guardianVerification: 'declaration' };
const versions: ConsentTextVersion[] = [
  { version: 2, status: 'published', publishedAt: '2026-12-20T08:00:00Z', changeReason: 'تعديل بند البريد الإلكتروني', consentsRecorded: 2 },
  { version: 1, status: 'superseded', publishedAt: '2026-12-18T08:00:00Z', changeReason: 'الإصدار الأول: نص ولي الأمر كما أرسله', consentsRecorded: 2 },
];
const history: ConsentHistory = {
  state: { state: 'withdrawn', current_version: 2, text_version: 2, status: 'withdrawn', health_scope: 'essential', media_scope: 'internal', channel: 'link', recorded_at: '2026-12-18T07:20:00Z', withdrawn_at: '2026-12-24T12:00:00Z', withdrawal: { requested_at: '2026-12-24T12:00:00Z', requested_by: 'رمضان سيد', channel: 'link', reason: 'طلب ولي الأمر', stopped: { future_registrations_cancelled: 1 } } },
  consents: [
    { id: 'c-2', text_version: 2, status: 'withdrawn', health_scope: 'essential', media_scope: 'internal', channel: 'link', verification: 'declaration', recorded_at: '2026-12-18T07:20:00Z', withdrawn_at: '2026-12-24T12:00:00Z' },
  ],
  withdrawals: [{ id: 'w-1', requested_at: '2026-12-24T12:00:00Z', requested_by: 'رمضان سيد', channel: 'link', reason: 'طلب ولي الأمر' }],
  requests: [],
};

const fixture: ConsentsRepository = {
  isConfigured: true,
  async loadSummary() { return { ok: true as const, data: summary }; },
  async loadSettings() { return { ok: true as const, data: settings }; },
  async loadVersions() { return { ok: true as const, data: versions }; },
  async loadRegister() { return { ok: true as const, data: rows }; },
  async loadHistory() { return { ok: true as const, data: history }; },
  async issueLink() { return { ok: true as const, data: { path: '/consent/8f2c…', expiresAt: '2027-01-10T00:00:00Z', guardianName: 'حسن محمود' } }; },
  async recordPaper() { return { ok: true as const, data: { status: 'granted', textVersion: 2 } }; },
  async withdraw() { return { ok: true as const, data: { stopped: 1 } }; },
};

export function ConsentsPreview() {
  setConsentsRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Consents />
    </div>
  );
}
