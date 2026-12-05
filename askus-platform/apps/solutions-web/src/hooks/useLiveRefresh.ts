import { useEffect, useRef } from 'react';

/**
 * Calls `fn` again on an interval, and the moment the tab becomes visible or regains focus — so a dashboard that
 * was left open, or a tab the user switched back to, never shows counts from before a ticket was created elsewhere.
 * `fn` itself decides how to merge the result (for example, ignore it if the component has since unmounted).
 */
export function useLiveRefresh(fn: () => void, intervalMs = 30_000) {
  const ref = useRef(fn);
  ref.current = fn;

  useEffect(() => {
    const tick = () => ref.current();
    const timer = setInterval(tick, intervalMs);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs]);
}
