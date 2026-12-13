import type { Song } from '../types';
import { buildSearchIndex, normalizeSearchText, searchSongs, type SongSearchDocument } from './searchEngine';
import { getEffectiveKey } from './scaleSongSettings';
import { getReadableLyrics } from './readableLyrics';

const RESULT_LIMIT = 12;

interface ScaleOccurrence {
  index: number;
  key: string;
}

interface LiveSearchEntry<T extends Song> {
  song: T;
  occurrences: ScaleOccurrence[];
  /** True only for an active canonical repertoire entry, not a synthetic scale item. */
  inActiveRepertoire: boolean;
}

export interface LiveRepertoireIndex<T extends Song> {
  organizationId: string;
  documents: SongSearchDocument<T>[];
  entries: ReadonlyMap<string, LiveSearchEntry<T>>;
  scaleOrder: string[];
}

export interface LiveSearchResult<T extends Song> extends LiveSearchEntry<T> {
  key: string;
  hasLocalChords: boolean;
  hasExternalChords: boolean;
  hasReadableLyrics: boolean;
}

/**
 * Build only when opening the search surface; reuse while typing.
 * Defense in depth against stale client data after an organization switch.
 * This index is read-only: it never grants permission to write a scale.
 */
export function buildLiveRepertoireIndex<T extends Song>(
  organizationId: string,
  library: readonly T[],
  scaleSongs: readonly T[],
): LiveRepertoireIndex<T> {
  const entries = new Map<string, LiveSearchEntry<T>>();
  const scaleOrder: string[] = [];
  const belongsHere = (song: T) => !!organizationId && !!song.id && song.organizationId === organizationId;

  for (const song of library) {
    if (!belongsHere(song) || song.status !== 'active' || entries.has(song.id)) continue;
    entries.set(song.id, { song, occurrences: [], inActiveRepertoire: true });
  }

  scaleSongs.forEach((song, index) => {
    if (!belongsHere(song)) return;
    let entry = entries.get(song.id);
    if (!entry) {
      // Preserve navigation for a song already in the scale, even if inactive.
      entry = { song, occurrences: [], inActiveRepertoire: false };
      entries.set(song.id, entry);
    }
    if (!entry.occurrences.length) scaleOrder.push(song.id);
    entry.occurrences.push({ index, key: getEffectiveKey(song) });
  });

  return {
    organizationId,
    documents: buildSearchIndex(Array.from(entries.values(), entry => entry.song)),
    entries,
    scaleOrder,
  };
}

/** An empty search shows the existing set order, not thousands of library rows. */
export function searchLiveRepertoire<T extends Song>(
  index: LiveRepertoireIndex<T>,
  currentOrganizationId: string,
  query: string,
): LiveSearchResult<T>[] {
  if (!currentOrganizationId || index.organizationId !== currentOrganizationId) return [];
  const ids = normalizeSearchText(query)
    ? searchSongs(index.documents, query).slice(0, RESULT_LIMIT).map(match => match.document.song.id)
    : index.scaleOrder.slice(0, RESULT_LIMIT);

  return ids.flatMap(id => {
    const entry = index.entries.get(id);
    if (!entry) return [];
    const { song, occurrences } = entry;
    return [{
      ...entry,
      // Copy occurrence metadata so consumers cannot alter the cached index.
      occurrences: occurrences.map(item => ({ ...item })),
      key: occurrences[0]?.key || getEffectiveKey(song),
      hasLocalChords: !!song.chords?.trim(),
      hasExternalChords: !!song.chordsUrl?.trim(),
      hasReadableLyrics: !!getReadableLyrics(song),
    }];
  });
}
