/**
 * Development harness for the parent's answers screen: the real component over a fixed repository.
 *
 * The four rows are the four cases the screen has to survive: an answer nobody has given yet (which must not read as a
 * refusal), an answer the guardian gave here, an answer the administration recorded on paper, and a refusal. The
 * fourth row is the one that matters most — a parent reading «مرفوض» about a trip he never saw would be a lie about
 * his own decision, so a pending row and a refused row must never look alike.
 */
import { setGuardianConsentsRepository, type GuardianConsentsRepository } from '../../core/consents/guardian';
import { ParentConsents } from './ParentConsents';

const now = Date.now();
const iso = (days: number) => new Date(now + days * 86400000).toISOString();

const repository: GuardianConsentsRepository = {
  isConfigured: true,
  async list() {
    return {
      ok: true,
      data: [
        {
          memberId: 'mb-01',
          childName: 'أحمد علي محمود',
          scoutCode: 'AS-2026-0142',
          activityId: 'ac-01',
          activityTitle: 'معسكر الفهود الشتوي',
          startsAt: iso(12),
          endsAt: iso(15),
          location: 'مركز التدريب — الإسماعيلية',
          costMinor: 45000,
          registrationState: 'registered',
          answer: null,
          answeredAt: null,
          answeredByStaff: false,
        },
        {
          memberId: 'mb-01',
          childName: 'أحمد علي محمود',
          scoutCode: 'AS-2026-0142',
          activityId: 'ac-02',
          activityTitle: 'رحلة اليوم الواحد — وادي الريان',
          startsAt: iso(30),
          endsAt: iso(30),
          location: 'وادي الريان',
          costMinor: 12000,
          registrationState: 'registered',
          answer: 'granted',
          answeredAt: iso(-2),
          answeredByStaff: false,
        },
        {
          memberId: 'mb-02',
          childName: 'سارة محمد إبراهيم',
          scoutCode: 'AS-2026-0143',
          activityId: 'ac-01',
          activityTitle: 'معسكر الفهود الشتوي',
          startsAt: iso(12),
          endsAt: iso(15),
          location: 'مركز التدريب — الإسماعيلية',
          costMinor: 45000,
          registrationState: 'registered',
          answer: 'granted',
          answeredAt: iso(-6),
          answeredByStaff: true,
        },
        {
          memberId: 'mb-02',
          childName: 'سارة محمد إبراهيم',
          scoutCode: 'AS-2026-0143',
          activityId: 'ac-03',
          activityTitle: 'معسكر الاستعداد للشارة الكبرى',
          startsAt: iso(45),
          endsAt: iso(50),
          location: 'مركز التدريب — الإسماعيلية',
          costMinor: 80000,
          registrationState: 'registered',
          answer: 'refused',
          answeredAt: iso(-1),
          answeredByStaff: false,
        },
      ],
    };
  },
  async answer(_memberId, _activityId, answer) {
    return { ok: true, data: answer };
  },
};

setGuardianConsentsRepository(repository);

export function ParentConsentsPreview() {
  return <ParentConsents />;
}
