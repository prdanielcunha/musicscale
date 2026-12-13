import { useLayoutEffect, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';

// Snapshot the active Hub context. This only selects the query scope.
// Firestore still decides access to each requested read and write.
export function useBackupScope() {
  const { effectiveOrganizationId, user } = useAuth();
  const uid = user?.uid;
  const scope = useMemo(() => ({ uid, organizationId: effectiveOrganizationId, active: false }),
    [uid, effectiveOrganizationId]);
  useLayoutEffect(() => {
    scope.active = true;
    return () => { scope.active = false; };
  }, [scope]);
  return scope;
}
