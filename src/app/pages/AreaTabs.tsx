import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useCapabilities } from '../useCapabilities';
import type { Capability } from '../../core/capabilities';
import './area-tabs.css';

export interface AreaTab {
  key: string;
  to: string;
  labelKey: string;
  /** The area this tab needs. `null` means the area's own landing tab, shown to anyone who reached the area. */
  capability: Capability | null;
}

/**
 * The bar above a group of screens that are one subject.
 *
 * Five menu entries about members read as five subjects; three about the store read as three. They are one subject
 * each, with tabs. Every old path still works — the bar moves between screens, it is not a router.
 *
 * A tab whose area this account does not hold is **not rendered at all** (0075): the same server answer the screen's
 * own gate reads, so the bar and the screens cannot disagree. It wraps on a phone: eight tabs do not fit in a 390
 * screen, and a bar that scrolls sideways hides three of them behind a gesture with nothing on screen to announce it.
 * Wrapping costs one row of height and keeps every destination one tap away, which is the trade that holds as the bar
 * grows.
 */
export function AreaTabs({ labelKey, tabs, active }: { labelKey: string; tabs: AreaTab[]; active: string }) {
  const { t } = useTranslation();
  const capabilities = useCapabilities();

  return (
    <nav className="at-bar" aria-label={t(labelKey)}>
      {tabs
        .filter((tab) => tab.capability === null || capabilities[tab.capability])
        .map((tab) => (
          // A plain link, not `NavLink`: the bar is told which tab is open by the screen that draws it, and a tab can
          // stand for more than one address (2027-01-02: «إضافة أعضاء» is one tab over three method paths, and
          // `/admin/members/import` is one of them). `NavLink` decides "current" by matching its own `to`, which would
          // drop the mark from the tab that really is open — the tab lit by `active` and the tab a screen reader is
          // told about must be the same tab.
          <Link
            key={tab.key}
            to={tab.to}
            className={`at-tab${active === tab.key ? ' is-on' : ''}`}
            aria-current={active === tab.key ? 'page' : undefined}
          >
            {t(tab.labelKey)}
          </Link>
        ))}
    </nav>
  );
}
