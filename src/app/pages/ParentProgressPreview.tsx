/**
 * Development harness for the parent's badges-and-evaluations screen: the real component over fixed repositories.
 *
 * The three children are the three states the screen must not blur together:
 *  * a child with awarded badges and evaluations where one score was never written — it has to read «غير معروف», not 0;
 *  * a child with nothing awarded and nothing evaluated yet — two empty lists, and no zero anywhere;
 *  * a child whose badge row has no award date — the date is unknown, not today.
 */
import { setParentRepository, type ParentRepository } from '../../core/parent';
import { setParentProgressRepository, type ParentProgressRepository } from '../../core/parent/progress';
import { ParentProgress } from './ParentProgress';

const now = Date.now();
const iso = (days: number) => new Date(now - days * 86400000).toISOString();

const children: ParentRepository = {
  isConfigured: true,
  async children() {
    return {
      ok: true,
      data: {
        linked: true,
        children: [
          { memberId: 'mb-01', scoutCode: 'AS-2026-0142', name: 'أحمد علي محمود', stageNameAr: 'مرحلة الكشافة', unitNameAr: 'فرقة الفهود', status: 'active', birthDate: null, joinedOn: null, relation: 'father', isPrimary: true, hasAccount: true },
          { memberId: 'mb-02', scoutCode: 'AS-2026-0143', name: 'سارة محمد إبراهيم', stageNameAr: 'مرحلة الزهرات', unitNameAr: 'فرقة الزهور', status: 'active', birthDate: null, joinedOn: null, relation: 'mother', isPrimary: false, hasAccount: false },
          { memberId: 'mb-03', scoutCode: 'AS-2026-0150', name: 'يوسف حسن طارق', stageNameAr: 'مرحلة الأشبال', unitNameAr: 'فرقة النجوم', status: 'active', birthDate: null, joinedOn: null, relation: 'father', isPrimary: true, hasAccount: false },
        ],
      },
    };
  },
  async fees() {
    return { ok: true, data: { linked: true, children: [], outstandingMinor: 0 } };
  },
};

const progress: ParentProgressRepository = {
  isConfigured: true,
  async progress(memberId) {
    if (memberId === 'mb-02') {
      return {
        ok: true,
        data: { memberId, name: 'سارة محمد إبراهيم', scoutCode: 'AS-2026-0143', unitNameAr: 'فرقة الزهور', badges: [], badgesPending: 0, evaluations: [] },
      };
    }
    if (memberId === 'mb-03') {
      return {
        ok: true,
        data: {
          memberId,
          name: 'يوسف حسن طارق',
          scoutCode: 'AS-2026-0150',
          unitNameAr: 'فرقة النجوم',
          badgesPending: null,
          badges: [{ badgeId: 'bd-9', code: 'PIONEER', nameAr: 'شارة الرائد', nameEn: 'Pioneer', awardedAt: null, evidence: null }],
          evaluations: [],
        },
      };
    }
    return {
      ok: true,
      data: {
        memberId,
        name: 'أحمد علي محمود',
        scoutCode: 'AS-2026-0142',
        unitNameAr: 'فرقة الفهود',
        badgesPending: 1,
        badges: [
          { badgeId: 'bd-1', code: 'FIRST_AID', nameAr: 'شارة الإسعافات الأولية', nameEn: 'First aid', awardedAt: iso(40), evidence: 'اجتاز الاختبار العملي' },
          { badgeId: 'bd-2', code: 'CAMPS', nameAr: 'شارة التخييم', nameEn: 'Camping', awardedAt: iso(12), evidence: null },
        ],
        evaluations: [
          { meetingId: 'mt-9', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(3), satisfaction: 4, gained: 5, note: 'شارك في التخطيط للنشاط القادم.', answeredAt: iso(3) },
          { meetingId: 'mt-8', titleAr: 'تدريب المهارات الكشفية', startsAt: iso(10), satisfaction: null, gained: 4, note: null, answeredAt: null },
        ],
      },
    };
  },
};

setParentRepository(children);
setParentProgressRepository(progress);

export function ParentProgressPreview() {
  return <ParentProgress />;
}
