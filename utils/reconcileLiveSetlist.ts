import type { PopulatedSong, Scale, ScaleSongNavigationContext } from '../types';
import { applyScaleSongSettings } from './scaleSongSettings';

/** Reconcile only from an authoritative server read, never an optimistic append. */
export function reconcileLiveSetlist(input: {
  organizationId: string; savedScale: Scale; current: ScaleSongNavigationContext;
  library: readonly PopulatedSong[]; insertedId: string;
}): ScaleSongNavigationContext | null {
  const { organizationId, savedScale, current, library, insertedId } = input;
  const playing = current.songs[current.currentIndex];
  const ids = savedScale.songIds;
  if (!organizationId || savedScale.organizationId !== organizationId || savedScale.id !== current.scaleId ||
      !playing || playing.organizationId !== organizationId || savedScale.status !== 'published' ||
      !Array.isArray(ids) || !ids.includes(insertedId) || !ids.includes(playing.id) ||
      new Set(ids).size !== ids.length || new Set(current.songs.map(song => song.id)).size !== current.songs.length) return null;
  const byId = new Map(library.filter(song => song.organizationId === organizationId).map(song => [song.id, song]));
  const retained = new Map(current.songs.filter(song => song.organizationId === organizationId).map(song => [song.id, song]));
  const order: PopulatedSong[] = [];
  for (const id of ids) {
    if (id === playing.id) { order.push(playing); continue; }
    const canonical = retained.get(id) || byId.get(id);
    if (!canonical) return null;
    // Newly inserted members of a pinned setlist must have been resolved
    // from the authoritative revision response, never the mutable library.
    if(savedScale.readerRevisionIds&&!retained.has(id)&&
      (canonical.readerRevisionUnavailable||canonical.readerRevisionId!==savedScale.readerRevisionIds[id]))return null;
    order.push(applyScaleSongSettings(canonical, savedScale.songSettings?.[id]));
  }
  return { ...current, songs: order, currentIndex: ids.indexOf(playing.id) };
}
