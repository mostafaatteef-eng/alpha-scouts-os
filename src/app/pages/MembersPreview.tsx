import { useEffect, useState } from 'react';
import { Members } from './Members';
import { setMembersRepository, type MembersRepository } from '../../core/members';

/**
 * Development harness for the members registry.
 *
 * Fixture data, not a live read: the registry needs a signed-in session, and a build with no
 * backend cannot show it. Every screenshot taken from this page is a harness screenshot.
 */
const member = (i: number, nameAr: string, stageCode: string, stageNameAr: string, unitNameAr: string, status: 'active' | 'applicant' | 'suspended') => ({
  memberId: `m${i}`, scoutCode: `AS-${1000 + i}`, nameAr, nameEn: null,
  gender: 'male' as const, birthDate: '2012-04-01', status,
  stageCode, stageNameAr, stageNameEn: stageNameAr,
  unitCode: `U-${i % 4}`, unitNameAr, unitNameEn: unitNameAr, synthetic: false,
});

const STUB: MembersRepository = {
  isConfigured: true,
  async search() {
    const rows = [
      member(1, 'أحمد سيد إبراهيم', 'ashbal', 'الأشبال', 'فرقة النور', 'active'),
      member(2, 'أ. منى سعيد', 'kashafa', 'الكشافة', 'فرقة الفجر', 'active'),
      member(3, 'يوسف طارق عبد الله', 'kashafa', 'الكشافة', 'فرقة الفجر', 'active'),
      member(4, 'مريم خالد حسن', 'zahrat', 'الزهرات', 'فرقة السلام', 'active'),
      member(5, 'عمر مصطفى فؤاد', 'jawala', 'الجوالة', 'فرقة الجوالة', 'active'),
      member(6, 'سلمى عادل محمود', 'murshidat', 'المرشدات', 'فرقة الأمل', 'active'),
      member(7, 'كريم حسام الدين', 'baraem', 'البراعم', 'فرقة النيل', 'applicant'),
      member(8, 'نور الدين سامي', 'kashaf-motaqadem', 'الكشاف المتقدم', 'فرقة النيل', 'suspended'),
    ];
    return { ok: true, page: { rows, total: 428 } };
  },
};

/** `#/dev/members?empty=1` renders the registry against an empty page. */
const EMPTY: MembersRepository = {
  isConfigured: true,
  async search() {
    return { ok: true, page: { rows: [], total: 0 } };
  },
};

export function MembersPreview() {
  const [ready, setReady] = useState(false);
  const empty = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('empty') === '1';
  useEffect(() => {
    setMembersRepository(empty ? EMPTY : STUB);
    setReady(true);
    return () => setMembersRepository(null);
  }, [empty]);
  return ready ? <Members /> : null;
}
