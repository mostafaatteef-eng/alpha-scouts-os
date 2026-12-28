import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

/**
 * The screen's own failure state.
 *
 * A render error inside a screen used to take out the content area and leave the shell and the nav standing, which reads
 * as an empty system rather than a broken one — the worst failure mode this product has, because nothing tells the person
 * to stop and nothing reaches us. There was no boundary anywhere in the app, so this is it: a screen that throws shows a
 * visible message with the error's own text, a retry, and the route, instead of nothing.
 *
 * The route is part of the reset key: navigating away from a broken screen clears the error rather than carrying it to the
 * next screen the person opens.
 */
class Boundary extends Component<{ children: ReactNode; routeKey: string; retryLabel: string; title: string; note: string; onRetry: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Kept in the console on purpose: this is the only place the full stack exists, and support will ask for it.
    console.error('screen failed', this.props.routeKey, error, info.componentStack);
  }

  componentDidUpdate(previous: { routeKey: string }) {
    if (previous.routeKey !== this.props.routeKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mg-state mg-state--card" role="alert" data-testid="screen-failed">
        <h1>{this.props.title}</h1>
        <p className="mg-state__note">{this.props.note}</p>
        <p className="mg-state__note" dir="ltr" style={{ opacity: 0.75 }}>{this.state.error.message}</p>
        <button type="button" className="as-btn as-btn--primary" onClick={() => { this.setState({ error: null }); this.props.onRetry(); }}>
          {this.props.retryLabel}
        </button>
      </div>
    );
  }
}

export function ScreenBoundary({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  return (
    <Boundary
      routeKey={location.pathname}
      title={t('shell.screenFailed.title')}
      note={t('shell.screenFailed.note')}
      retryLabel={t('shell.screenFailed.retry')}
      onRetry={() => window.location.reload()}
    >
      {children}
    </Boundary>
  );
}

/**
 * The shell's own boundary, one level up.
 *
 * `ScreenBoundary` sits inside the layout, so it catches a screen that throws and nothing else. A throw in the header, the
 * nav or the new-build bar happens above it and would blank every portal — the same «الشاشة فاضية» the screen boundary
 * exists to prevent. This wraps the layout itself, and its fallback is deliberately plain: a way home and a retry, drawn
 * without the shell it just lost.
 */
export function ShellBoundary({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Boundary
      routeKey="shell"
      title={t('shell.shellFailed.title')}
      note={t('shell.shellFailed.note')}
      retryLabel={t('shell.screenFailed.retry')}
      onRetry={() => window.location.reload()}
    >
      {children}
    </Boundary>
  );
}
