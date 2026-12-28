/**
 * The one place a certificate sentence's gendered wording is decided.
 *
 * Arabic changes the verb with the person, and a certificate prints one person's name above one verb: «قد أتمّ» for a
 * male member, «قد أتمّت» for a female one. Before this file the verb was typed into the design, so the paper said one
 * form for everybody. Now the design carries a **token** (`{verb:completed}`) and this map supplies the words.
 *
 * Two rules, both deliberate:
 *
 *  * **Unknown prints the masculine form.** That is what every certificate printed until now, so an existing record and
 *    a record with no gender on file keep the paper they already have, and nothing is claimed about a person the
 *    database knows nothing about. A name is never used to guess a gender.
 *  * **The wording is frozen with the certificate.** The verb reads `snapshot.memberGender`, which the database writes
 *    at issue time, so correcting a member's record later does not silently rewrite a paper already on a wall.
 */

export type MemberGender = 'male' | 'female';

/** The gendered verbs the paper can print. A kind that has no gendered verb (appreciation) uses none of these. */
export type CertificateVerb = 'completed' | 'performed' | 'participated';

export const VERB_FORMS: Record<CertificateVerb, Record<MemberGender, string>> = {
  completed: { male: 'قد أتم', female: 'قد أتمّت' },
  performed: { male: 'قد أدّى', female: 'قد أدّت' },
  participated: { male: 'قد شارك', female: 'قد شاركت' },
};

/**
 * The verb, in the person's form. `null` and `undefined` mean "not on file", which prints the masculine form — the
 * paper's behaviour before this existed.
 */
export function certificateVerb(verb: CertificateVerb, gender: MemberGender | null | undefined): string {
  return VERB_FORMS[verb][gender === 'female' ? 'female' : 'male'];
}

/**
 * A label may carry `{verb:completed}` and friends, and `{rank}`; this fills them. Everything else is left alone.
 *
 * `{rank}` is filled only when the snapshot carries the rank's parts; a design that places it on a kind with no rank
 * prints nothing there rather than the word «rank».
 */
export function resolveWording(
  label: string,
  gender: MemberGender | null | undefined,
  rank?: RankWording | null,
): string {
  return label
    .replace(/\{verb:(completed|performed|participated)\}/g, (_match, verb: CertificateVerb) => certificateVerb(verb, gender))
    .replace(/\{rank\}/g, () => rankLabel(rank ?? null, gender));
}

/**
 * A rank, as the record holds it: the stage it belongs to in both forms, and its level.
 *
 * The feminine stage name is **read, never derived here**: which stage a female member belongs to («أشبال» → «زهرة»,
 * «كشافة» → «مرشدة») is the organisation's own vocabulary and lives in the rank table. This module only decides which
 * of the two forms a given person's paper prints, and how the level's ordinal follows it.
 */
export interface RankWording {
  /** The stage name as the record holds it today, in its masculine form. */
  stageAr: string;
  /** The same stage in its feminine form, or null when the record carries none yet. */
  stageFemaleAr: string | null;
  /** 1 = first, 2 = second. Null when the rank carries no level. */
  level: number | null;
}

/** Arabic ordinals, both forms. Beyond ten the numeral is used rather than a broken ordinal. */
export const ORDINALS: Record<number, { male: string; female: string }> = {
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

/** The ordinal word for a level, in the person's form. Empty for no level or one past ten. */
export function ordinal(level: number | null | undefined, gender: MemberGender | null | undefined): string {
  if (level === null || level === undefined) return '';
  const form = ORDINALS[level];
  if (!form) return '';
  return gender === 'female' ? form.female : form.male;
}

/**
 * The rank's name on its own: «مرشدة ثانية». A female member whose record carries no feminine stage name keeps the
 * masculine one — the same rule as an unknown gender, and never a guess from a name.
 */
export function rankName(rank: RankWording | null | undefined, gender: MemberGender | null | undefined): string {
  if (!rank) return '';
  const female = gender === 'female';
  const stage = ((female ? rank.stageFemaleAr ?? rank.stageAr : rank.stageAr) ?? '').trim();
  // No stage, no name. An ordinal on its own («ثانية») is not a rank, and a paper that prints one is worse than a paper
  // that leaves the line out — the same rule that keeps an empty field off the sheet.
  if (stage === '') return '';
  return [stage, ordinal(rank.level, gender)].filter((part) => part.trim() !== '').join(' ');
}

/** The rank as a certificate names it: «رتبة مرشدة ثانية». */
export function rankLabel(rank: RankWording | null | undefined, gender: MemberGender | null | undefined): string {
  const name = rankName(rank, gender);
  return name === '' ? '' : `رتبة ${name}`;
}
