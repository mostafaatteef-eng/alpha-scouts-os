import { useTranslation } from 'react-i18next';
import type { Position, ScopeType } from '../../core/appointments';

/**
 * The post form, in one place.
 *
 * A post is a person, a position, a place and a period. The appointments screen picks the person; the person's own
 * record arrives with them already chosen and locked. Both write the same row through the same repository call, so the
 * two entry points cannot drift apart — which is the whole reason this is a component and not two forms.
 *
 * The database decides what a post means (it derives the permissions from it), so this form sends what was chosen and
 * shows the answer; it does not second-guess the refusals.
 */
export interface AppointmentDraft {
  positionCode: string;
  scopeType: ScopeType;
  scopeId: string;
  startsOn: string;
  endsOn: string;
  reason: string;
}

export const emptyDraft = (): AppointmentDraft => ({
  positionCode: '',
  scopeType: 'unit',
  scopeId: '',
  startsOn: new Date().toISOString().slice(0, 10),
  endsOn: '',
  reason: '',
});

export function AppointmentForm({
  person,
  draft,
  onChange,
  positions,
  sections,
  units,
  canAssignAt,
  busy,
  problem,
  onSubmit,
  onCancel,
  title,
}: {
  /** The person, already chosen. Null only if the caller lets the form pick one, which this one never does. */
  person: { profileId: string; nameAr: string } | null;
  draft: AppointmentDraft;
  onChange: (next: AppointmentDraft) => void;
  positions: Position[];
  sections: { id: string; nameAr: string }[];
  units: { id: string; nameAr: string }[];
  canAssignAt(scope: { type: string; id: string | null }): boolean;
  busy: boolean;
  problem: string | null;
  onSubmit: () => void;
  onCancel: () => void;
  title: string;
}) {
  const { t } = useTranslation();
  const outOfScope = draft.scopeType !== 'organization' && draft.scopeId !== '' && !canAssignAt({ type: draft.scopeType, id: draft.scopeId });

  return (
    <form
      className="ap-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h2 className="ap-form__title">{title}</h2>
      <div className="ap-form__grid">
        {person && (
          <label className="ap-field">
            <span>{t('appointments.form.person')}</span>
            {/* Locked: this form is reached from the person's own record, and the person is the reason it was opened. */}
            <input className="as-input" value={person.nameAr} readOnly aria-readonly="true" />
          </label>
        )}
        <label className="ap-field">
          <span>{t('appointments.form.position')}</span>
          <select className="as-input" value={draft.positionCode} onChange={(e) => onChange({ ...draft, positionCode: e.target.value })} required>
            <option value="">—</option>
            {positions.map((post) => (
              <option key={post.code} value={post.code}>
                {post.titleAr ?? post.code}
              </option>
            ))}
          </select>
        </label>
        <label className="ap-field">
          <span>{t('appointments.form.scopeType')}</span>
          <select className="as-input" value={draft.scopeType} onChange={(e) => onChange({ ...draft, scopeType: e.target.value as ScopeType, scopeId: '' })}>
            <option value="organization">{t('appointments.scope.organization')}</option>
            <option value="section">{t('appointments.scope.section')}</option>
            <option value="unit">{t('appointments.scope.unit')}</option>
          </select>
        </label>
        {draft.scopeType !== 'organization' && (
          <label className="ap-field">
            <span>{draft.scopeType === 'section' ? t('appointments.form.section') : t('appointments.form.unit')}</span>
            <select className="as-input" value={draft.scopeId} onChange={(e) => onChange({ ...draft, scopeId: e.target.value })} required>
              <option value="">—</option>
              {(draft.scopeType === 'section' ? sections : units).map((node) => (
                <option key={node.id} value={node.id}>
                  {node.nameAr}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="ap-field">
          <span>{t('appointments.form.startsOn')}</span>
          <input
            className="as-input"
            type="text"
            dir="ltr"
            inputMode="numeric"
            placeholder="2026-09-26"
            pattern="\d{4}-\d{2}-\d{2}"
            value={draft.startsOn}
            onChange={(e) => onChange({ ...draft, startsOn: e.target.value })}
            required
          />
        </label>
        <label className="ap-field">
          <span>{t('appointments.form.endsOn')}</span>
          <input
            className="as-input"
            type="text"
            dir="ltr"
            inputMode="numeric"
            placeholder="2027-08-31"
            pattern="\d{4}-\d{2}-\d{2}"
            value={draft.endsOn}
            onChange={(e) => onChange({ ...draft, endsOn: e.target.value })}
          />
        </label>
        <label className="ap-field ap-field--wide">
          <span>{t('appointments.form.reason')}</span>
          <input className="as-input" value={draft.reason} onChange={(e) => onChange({ ...draft, reason: e.target.value })} />
        </label>
      </div>
      {outOfScope && <p className="ap-readonly">{t('appointments.form.outOfScope')}</p>}
      {problem && (
        <p className="ap-problem" role="alert" dir="auto">
          {problem.startsWith('appointments.') ? t(problem) : problem}
        </p>
      )}
      <div className="ap-form__buttons">
        <button type="button" className="as-btn" onClick={onCancel} disabled={busy}>
          {t('appointments.form.cancel')}
        </button>
        <button type="submit" className="as-btn as-btn--primary" disabled={busy || outOfScope}>
          {busy ? t('appointments.form.saving') : t('appointments.form.save')}
        </button>
      </div>
    </form>
  );
}
