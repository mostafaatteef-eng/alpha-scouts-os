/**
 * The gendered wording, for the design previews.
 *
 * This mirrors `src/core/certificates/wording.ts` — the app decides the wording, and the preview has to print the same
 * words or the sheet the owner approves is not the sheet the product draws. `tests/unit/certificates.test.tsx` asserts
 * the two maps are identical, so they cannot drift apart quietly.
 */
export const VERB_FORMS = {
  completed: { male: 'قد أتم', female: 'قد أتمّت' },
  performed: { male: 'قد أدّى', female: 'قد أدّت' },
  participated: { male: 'قد شارك', female: 'قد شاركت' },
};

export const ORDINALS = {
  1: { male: 'أول', female: 'أولى' },
  2: { male: 'ثانٍ', female: 'ثانية' },
  3: { male: 'ثالث', female: 'ثالثة' },
  4: { male: 'رابع', female: 'رابعة' },
  5: { male: 'خامس', female: 'خامسة' },
  6: { male: 'سادس', female: 'سادسة' },
  7: { male: 'سابع', female: 'سابعة' },
  8: { male: 'ثامن', female: 'ثامنة' },
  9: { male: 'تاسع', female: 'تاسعة' },
  10: { male: 'عاشر', female: 'عاشرة' },
};

export function ordinal(level, gender) {
  const form = ORDINALS[level];
  if (!form) return '';
  return gender === 'female' ? form.female : form.male;
}

/** «مرشدة ثانية». The feminine stage is read from the record, never derived here. */
export function rankName(rank, gender) {
  if (!rank) return '';
  const stage = String((gender === 'female' ? rank.stageFemaleAr ?? rank.stageAr : rank.stageAr) ?? '').trim();
  if (stage === '') return '';
  return [stage, ordinal(rank.level, gender)].filter((part) => String(part).trim() !== '').join(' ');
}

/** «رتبة مرشدة ثانية». */
export function rankLabel(rank, gender) {
  const name = rankName(rank, gender);
  return name === '' ? '' : `رتبة ${name}`;
}

export function resolveWording(label, gender, rank = null) {
  return String(label ?? '')
    .replace(/\{verb:(completed|performed|participated)\}/g, (_m, verb) =>
      VERB_FORMS[verb][gender === 'female' ? 'female' : 'male'],
    )
    .replace(/\{rank\}/g, () => rankLabel(rank, gender));
}
