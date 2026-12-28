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

/** A label may carry `{verb:completed}` and friends; this fills them. Everything else in the label is left alone. */
export function resolveWording(label: string, gender: MemberGender | null | undefined): string {
  return label.replace(/\{verb:(completed|performed|participated)\}/g, (_match, verb: CertificateVerb) =>
    certificateVerb(verb, gender),
  );
}
