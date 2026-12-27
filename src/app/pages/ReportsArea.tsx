import { createContext, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getReportsRepository, REPORT_KINDS, type ReportFilters, type ReportRead } from '../../core/reports';
import { ReportsTabs } from './ReportsTabs';
import './reports.css';

/**
 * The reports area: one menu entry, five reports, and the one server answer (`report_filters`, 0139) that decides
 * which of them this account may open.
 *
 * The menu entry carries no capability key — `portals.ts` allows one key per entry and the truth here is "any one of
 * five areas" — so this screen is what decides, and it says so in words when the answer is "none". A bare empty tab
 * bar would read as a broken product rather than as a permission the person does not hold.
 */
export interface FiltersContextValue {
  filters: ReportFilters;
  reload: () => void;
}

export const FiltersContext = createContext<FiltersContextValue | null>(null);

type FiltersAnswer = ReportRead<ReportFilters> | { ok: 'loading' };

/** The area's one read of `report_filters`, shared by the tab bar and the screen inside it. */
export function useFiltersAnswer(): FiltersAnswer {
  const repo = getReportsRepository();
  const [answer, setAnswer] = useState<FiltersAnswer>({ ok: 'loading' });
  useEffect(() => {
    let alive = true;
    void repo.filters().then((value) => { if (alive) setAnswer(value); });
    return () => { alive = false; };
  }, [repo]);
  return answer;
}

export function ReportsArea() {
  const { t } = useTranslation();
  const answer = useFiltersAnswer();

  if (answer.ok === 'loading') {
    return <div className="rp-area"><p className="rp-state" aria-live="polite">{t('reports.states.loading')}</p></div>;
  }

  if (!answer.ok) {
    return (
      <div className="rp-area">
        <div className="rp-card rp-state--card">
          <h2>{t(answer.reason === 'forbidden' ? 'reports.states.noReports' : answer.messageKey)}</h2>
          <p className="rp-hint">{t('reports.states.noReportsHint')}</p>
        </div>
      </div>
    );
  }

  const open = REPORT_KINDS.filter((kind) => answer.data.can[kind]);

  if (open.length === 0) {
    return (
      <div className="rp-area">
        <div className="rp-card rp-state--card">
          <h2>{t('reports.states.noReports')}</h2>
          <p className="rp-hint">{t('reports.states.noReportsHint')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rp-area">
      <ReportsTabs open={open} />
      <FiltersContext.Provider value={{ filters: answer.data, reload: () => undefined }}>
        <Outlet />
      </FiltersContext.Provider>
    </div>
  );
}
