import type { Song } from '../types';
import { getEffectiveKey } from './scaleSongSettings';
import { isValidKey, resolveChordContentSourceKey, resolveVerifiedChordOrigin, transposeChordDocument, validateChordContentKeyConsistency } from './chordEngine';
import { transposeChord } from '../components/songs/ChordsRenderer';

/** Read-only chart preparation. Never mutate the repertoire or scale settings. */
export function prepareTemporaryLiveChart(song: Song, semitones: number) {
  const source = song.chords || '';
  const statedKey = resolveChordContentSourceKey(song.metadata)?.key || getEffectiveKey(song);
  const origin = resolveVerifiedChordOrigin(source, statedKey);
  const canTranspose = !!source.trim() && isValidKey(origin.key) && (origin.check.status !== 'MISMATCH' || origin.corrected);
  const unchanged = { chords: source, key: canTranspose ? origin.key : '', baseKey: canTranspose ? origin.key : '', canTranspose, shifted: false };
  if (!canTranspose || !semitones || !Number.isInteger(semitones)) return unchanged;
  try {
    const target = transposeChord(origin.key, semitones);
    if (!isValidKey(target)) return { ...unchanged, canTranspose: false };
    const chords = transposeChordDocument(source, origin.key, target).chords;
    if (validateChordContentKeyConsistency(chords, target).status === 'MISMATCH') return { ...unchanged, canTranspose: false };
    return { chords, key: target, baseKey: origin.key, canTranspose: true, shifted: true };
  } catch {
    return { ...unchanged, canTranspose: false };
  }
}
