import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

const KEY = 'asos:entered-paths';

/**
 * True the first time a path is opened in this session, false on every later visit.
 *
 * The motion reference is explicit that a screen arrives once: content that animates every time the person comes
 * back reads as a page that is still loading. The shell sets `data-enter="1"` on the content region only while this
 * answers true, and `motion.css` does the rest. Storage is the session's, so a reload starts the sequence again and
 * a second visit inside the same session does not.
 */
export function useEnterOnce(): boolean {
  const { pathname } = useLocation();
  const [enter, setEnter] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    try {
      const seen = new Set<string>(JSON.parse(window.sessionStorage.getItem(KEY) ?? '[]'));
      if (!seen.has(pathname)) {
        seen.add(pathname);
        window.sessionStorage.setItem(KEY, JSON.stringify([...seen].slice(-60)));
        setEnter(true);
        timer = window.setTimeout(() => setEnter(false), 600);
      } else {
        setEnter(false);
      }
    } catch {
      // A browser with storage disabled gets the still version, not an error.
      setEnter(false);
    }
    return () => { if (timer) window.clearTimeout(timer); };
  }, [pathname]);
  return enter;
}
