import { Suspense } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { PREVIEWS } from '../preview/registry';
import { previewHref } from '../preview/links';
import './preview-screen.css';

/**
 * One development preview: a real screen, drawn over fixed fixtures, with no backend and no session.
 *
 * It renders outside the application shell on purpose. A screen inside the shell brings the shell's own bars, and the
 * last defect this would have hidden was a button underneath the shell's bottom bar — so the preview draws the screen
 * and nothing else, and the strip above it says what is being looked at and that the data is fixed.
 *
 * This route exists only in a development build: it is registered under `import.meta.env.DEV` and the production
 * bundle check fails if this module or its registry ever reaches `dist`.
 */
export function PreviewScreen() {
  const { screen } = useParams();
  const navigate = useNavigate();
  const entry = PREVIEWS.find((candidate) => candidate.key === screen);

  if (!entry) {
    return (
      <div className="pv-page" dir="rtl">
        <header className="pv-strip">
          <Eye size={14} aria-hidden="true" />
          <span className="pv-strip__title">معاينة تطوير</span>
          <span className="pv-strip__note">داتا ثابتة — مش من السيرفر</span>
        </header>
        <div className="pv-list">
          <h1 className="pv-list__title">الشاشات اللي بتتراجع من هنا</h1>
          <ul>
            {PREVIEWS.map((candidate) => (
              <li key={candidate.key}>
                <Link to={`/dev/preview/${candidate.key}`}>{candidate.label}</Link>
                <code dir="ltr">/dev/preview/{candidate.key}</code>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  const Screen = entry.component;
  return (
    <div className="pv-page" dir="rtl">
      <header className="pv-strip">
        <Eye size={14} aria-hidden="true" />
        <span className="pv-strip__title">معاينة تطوير</span>
        <span className="pv-strip__label">{entry.label}</span>
        <span className="pv-strip__note">داتا ثابتة — مش من السيرفر</span>
        <span className="pv-strip__spacer" />
        <Link className="pv-strip__link" to="/dev/preview">
          كل الشاشات
        </Link>
      </header>
      <main
        className="pv-frame"
        // A click on one of the screen's own links stays in the preview when the preview can draw that screen.
        onClickCapture={(event) => {
          const anchor = (event.target as HTMLElement).closest('a');
          const href = anchor?.getAttribute('href');
          if (!href) return;
          const inside = previewHref(href);
          if (!inside) return;
          event.preventDefault();
          navigate(inside);
        }}
      >
        <Suspense fallback={<p className="pv-loading">…</p>}>
          <Screen />
        </Suspense>
      </main>
    </div>
  );
}
