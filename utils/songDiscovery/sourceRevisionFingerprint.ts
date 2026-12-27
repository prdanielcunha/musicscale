import { getRelativeChordDocumentSignature } from '../chordEngine.js';
import { createHash } from 'node:crypto';

// Node-only, versioned digest of shareable musical fields. No private annotations,
// selected performance key, BPM, user metadata, URLs or file paths enter the hash.
// Uniform transposition is intentionally equivalent. This is a contribution
// fingerprint, NOT an exact snapshot approval digest, work ID or rights grant.
const text = (value: unknown): string => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
export function sourceRevisionFingerprint(song: Record<string, unknown>): string {
  const fields = ['title', 'artist', 'lyrics', 'language', 'version', 'rhythm'];
  const chart = text(song.chords);
  const relative = getRelativeChordDocumentSignature(chart);
  const chartEvidence = relative.chordCount >= 2 ? ['relative', relative.signature] : ['literal', chart];
  const sections = Array.isArray(song.sections) ? song.sections.filter(v => typeof v === 'string') : [];
  const canonical = JSON.stringify([1, ...fields.map(field => text(song[field])), sections, chartEvidence]);
  return createHash('sha256').update(canonical).digest('hex');
}

/** Exact source content at discovery time; separate from the relative comparison digest. */
export function sourceSnapshotDigest(song: Record<string, unknown>): string {
  const fields = ['title', 'artist', 'lyrics', 'chords', 'language', 'version', 'rhythm', 'key', 'originalKey', 'videoUrl', 'chordsUrl'];
  const sections = Array.isArray(song.sections) ? song.sections.filter(v => typeof v === 'string') : [];
  const bpm = typeof song.bpm === 'number' && Number.isFinite(song.bpm) ? song.bpm : null;
  return createHash('sha256').update(JSON.stringify([1, ...fields.map(field => text(song[field])), sections, bpm])).digest('hex');
}
