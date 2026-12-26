import type { Song } from '../types';
import { getEffectiveKey } from './scaleSongSettings';
import { isValidKey, normalizeKey, resolveChordContentSourceKey, transposeChordDocument, validateTransposedPreview, validateChordContentKeyConsistency } from './chordEngine';

/** Always build repertoire writes from the canonical song, never a scale's display copy. */
export function buildPerformanceSongKeyPatch(song: Song, targetKey: string): Partial<Song> {
  const key = normalizeKey(targetKey);
  const source = resolveChordContentSourceKey(song.metadata);
  const sourceKey = source?.key || getEffectiveKey(song);
  if (!isValidKey(key) || !isValidKey(sourceKey)) throw new Error('INVALID_CHORD_KEY');
  const patch: Partial<Song> = { key, selectedKey: key };
  if (song.chords?.trim()) {
    if (source?.source === 'shapeKey' || validateChordContentKeyConsistency(song.chords, sourceKey).status === 'MISMATCH') {
      throw new Error('CHORD_KEY_REVIEW_REQUIRED');
    }
    const result = transposeChordDocument(song.chords, sourceKey, key);
    if (validateChordContentKeyConsistency(result.chords, key).status === 'MISMATCH') {
      throw new Error('CHORD_KEY_REVIEW_REQUIRED');
    }
    if (!validateTransposedPreview(song.chords, result.chords, sourceKey, key).valid) {
      throw new Error('INVALID_CHORD_TRANSPOSITION');
    }
    patch.chords = result.chords;
    patch.metadata = { ...song.metadata, chordContentKey: key, normalizedToConcertKey: true };
  }
  return patch;
}

/** Only successful writes override the current reading session. Other scales'
 * explicit persisted settings remain authoritative; no implicit scale write. */
export type ConfirmedReaderKey = {
  key: string;
  scaleKey?: string;
  repertoire?: { expectedKey: string; expectedChords: string; patch: Partial<Song> };
};
export function resolveReaderPerformanceKey(input: {
  confirmedKey?: string; scaleKey?: string | null; canonicalKey?: string;
  snapshotKey?: string; scaleKnown: boolean;
}): string {
  if (input.confirmedKey) return input.confirmedKey;
  if (input.scaleKnown) return input.scaleKey || input.canonicalKey || input.snapshotKey || 'C';
  return input.snapshotKey || input.canonicalKey || 'C';
}
