/**
 * The gendered verb forms, for the design previews.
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

export function resolveWording(label, gender) {
  return String(label ?? '').replace(/\{verb:(completed|performed|participated)\}/g, (_m, verb) =>
    VERB_FORMS[verb][gender === 'female' ? 'female' : 'male'],
  );
}
