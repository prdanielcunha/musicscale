import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// The dedicated page owns one history entry. Embedded editors inside another
// scale keep their parent's navigation and only use the discard guard.
export function useFormationHistory(open: boolean, canClose: () => boolean, close: () => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const entry = useRef<{ parent: string; active: boolean } | null>(null);
  useEffect(() => {
    if (location.pathname !== '/band-scales') return;
    const current = entry.current;
    if (!open) {
      entry.current = null;
      if (current?.active && location.state?.formationParent === current.parent) navigate(-1);
      return;
    }
    if (!current) {
      entry.current = { parent: location.key, active: false };
      navigate(location.pathname + location.search + location.hash, {
        state: { ...location.state, formationParent: location.key },
      });
    } else if (location.state?.formationParent === current.parent) {
      current.active = true;
    } else if (current.active && location.key === current.parent) {
      current.active = false;
      if (canClose()) close();
      else navigate(1);
    }
  }, [open, location, navigate, canClose, close]);
}
