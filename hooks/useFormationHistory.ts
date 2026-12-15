import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// The dedicated page owns one history entry. Embedded editors inside another
// scale keep their parent's navigation and only use the discard guard.
export function useFormationHistory(open: boolean, canClose: () => boolean, close: () => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const entry = useRef<{ parent: string; active: boolean } | null>(null);
  const callbacks = useRef({ canClose, close });
  callbacks.current = { canClose, close };

  // Handle each actual history traversal, rather than relying on a React
  // render of the restored child entry before a second Back can occur.
  useLayoutEffect(() => {
    if (!open || location.pathname !== '/band-scales') return;
    const handlePop = (event: PopStateEvent) => {
      const current = entry.current;
      if (!current || window.location.pathname !== '/band-scales') return;
      if (event.state?.usr?.formationParent === current.parent) {
        current.active = true;
      } else if (current.active && (event.state?.key ?? 'default') === current.parent) {
        current.active = false;
        if (callbacks.current.canClose()) callbacks.current.close();
        else window.history.forward();
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [open, location.pathname]);

  useLayoutEffect(() => {
    if (location.pathname !== '/band-scales') return;
    const current = entry.current;
    if (!open) {
      entry.current = null;
      if (current?.active && window.history.state?.usr?.formationParent === current.parent) navigate(-1);
      return;
    }
    if (!current) {
      entry.current = { parent: location.key, active: false };
      navigate(location.pathname + location.search + location.hash, {
        state: { ...location.state, formationParent: location.key },
      });
      // BrowserRouter's push updates native history synchronously.
      entry.current.active = window.history.state?.usr?.formationParent === location.key;
    } else if (window.history.state?.usr?.formationParent === current.parent) {
      current.active = true;
    }
  }, [open, location, navigate]);
}
