/**
 * Development harness for «إضافة أعضاء»: the members bar, the three methods, and the screen behind each one.
 *
 * The three method screens are the same components the app renders; two of them come with their own fixtures, and the
 * bulk method gets one here. Anything captured from this page is a harness with fixed rows, not a live read.
 */
import { MembersTabs } from './MembersTabs';
import { AddMethodTabs, type AddMethod } from './MemberAdd';
import { AdmissionFormPreview } from './AdmissionFormPreview';
import { MemberImportPreview } from './MemberImportPreview';
import { BulkEntry } from './BulkEntry';
import { setOrgRepository, type OrgRepository, type OrgUnitRow } from '../../core/org';
import { setMembersRepository, type MembersRepository } from '../../core/members';
import { setBulkRepository, type BulkRepository } from '../../core/bulk';

const unit = (i: number): OrgUnitRow => ({
  sectionId: 'sec-1', sectionCode: 'north-1', sectionNameAr: 'شمال القاهرة', sectionNameEn: 'North Cairo',
  sectionSynthetic: false,
  stageId: 'st-2', stageCode: 'ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Ashbal', stageGender: 'male',
  unitId: `u-${i}`, unitCode: `U-${i}`, unitNameAr: `فرقة النيل ${i}`, unitNameEn: `Nile ${i}`, unitGender: 'male',
  capacity: 40, active: true, synthetic: false, parentUnitId: null, activeMembers: 18, subunits: 0, capacityLeft: 22,
});

const org: OrgRepository = {
  isConfigured: true,
  async load() {
    return { ok: true as const, snapshot: { organization: null, rows: [unit(1), unit(2)], positions: [] } };
  },
} as unknown as OrgRepository;

const member = (i: number, nameAr: string) => ({
  memberId: `m${i}`, scoutCode: `AS-${1000 + i}`, nameAr, nameEn: null,
  gender: 'male' as const, birthDate: '2012-04-01', status: 'active' as const,
  stageCode: 'ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Ashbal',
  unitCode: 'U-1', unitNameAr: 'فرقة النيل 1', unitNameEn: 'Nile 1', synthetic: false,
});

const members: MembersRepository = {
  isConfigured: true,
  async search() {
    return { ok: true as const, page: { rows: [member(1, 'أحمد سيد إبراهيم'), member(2, 'يوسف طارق عبد الله'), member(3, 'مريم خالد حسن')], total: 3 } };
  },
};

const bulk: BulkRepository = {
  isConfigured: true,
  async missingGuardians() {
    return {
      ok: true as const,
      data: [
        { memberId: 'm1', scoutCode: 'AS-1001', fullNameAr: 'أحمد سيد إبراهيم', stageNameAr: 'الأشبال', unitNameAr: 'فرقة النيل 1', status: 'active' },
        { memberId: 'm3', scoutCode: 'AS-1003', fullNameAr: 'مريم خالد حسن', stageNameAr: 'الأشبال', unitNameAr: 'فرقة النيل 1', status: 'active' },
      ],
    };
  },
  async assignUnit() { return { ok: true as const, data: { applied: 0 } }; },
  async linkGuardian() { return { ok: true as const, data: { applied: 0 } }; },
  async createGuardians() { return { ok: true as const, data: { applied: 0 } }; },
  async upsertHealth() { return { ok: true as const, data: { applied: 0 } }; },
  async subscribe() { return { ok: true as const, data: { applied: 0 } }; },
};

setOrgRepository(org);
setMembersRepository(members);
setBulkRepository(bulk);

/** The method the harness was asked for: `#/dev/preview/member-add?method=import`. */
const asked = (): AddMethod => {
  const query = window.location.hash.split('?')[1] ?? '';
  const value = new URLSearchParams(query).get('method');
  return value === 'import' || value === 'bulk' ? value : 'single';
};

export function MemberAddPreview() {
  const method = asked();
  return (
    <>
      <MembersTabs at="/admin/members/add" />
      <div className="aa-area">
        <AddMethodTabs active={method} />
        {method === 'import' ? <MemberImportPreview /> : method === 'bulk' ? <BulkEntry /> : <AdmissionFormPreview />}
      </div>
    </>
  );
}
