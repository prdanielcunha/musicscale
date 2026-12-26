import { useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../contexts/AuthContext';

const EVENT = 'musicscale:song-favorites';
const fallback = new Map<string, string>();
const EMPTY = '[]';
export function favoriteStorageKey(uid?: string | null, organizationId?: string | null, supportMode?: boolean): string | null {
  return uid && organizationId && !supportMode ? 'musicScale.songFavorites.v1:' + JSON.stringify([uid, organizationId]) : null;
}
export function parseFavoriteIds(raw: string): Set<string> {
  try { const value: unknown = JSON.parse(raw); return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && !!id) : []); }
  catch { return new Set(); }
}
function read(key: string | null): string {
  if (!key) return EMPTY;
  if (fallback.has(key)) return fallback.get(key)!;
  try { return localStorage.getItem(key) || EMPTY; } catch { return EMPTY; }
}
function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', callback);
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener('storage', callback); };
}
export function useSongFavorites() {
  const { user, effectiveOrganizationId, isSupportMode } = useAuth();
  const key = favoriteStorageKey(user?.uid, effectiveOrganizationId, isSupportMode);
  const snapshot = useSyncExternalStore(subscribe, () => read(key), () => EMPTY);
  const ids = useMemo(() => parseFavoriteIds(snapshot), [snapshot]);
  const toggle = (songId: string) => {
    if (!key || !songId) return;
    const next = parseFavoriteIds(read(key));
    if (next.has(songId)) next.delete(songId); else next.add(songId);
    const serialized = JSON.stringify([...next]);
    try { localStorage.setItem(key, serialized); fallback.delete(key); }
    catch { fallback.set(key, serialized); }
    window.dispatchEvent(new Event(EVENT));
  };
  return { ids, toggle, enabled: !!key, organizationId: effectiveOrganizationId };
}
