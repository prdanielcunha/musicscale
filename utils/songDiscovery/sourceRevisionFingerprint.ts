import { createHash } from 'node:crypto';

// Node-only, versioned digest of shareable musical fields. No private annotations,
// selected performance key, BPM, user metadata, URLs or file paths enter the hash.
// Not a work ID and not a grant of publishing rights.
const text = (value: unknown): string => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
export function sourceRevisionFingerprint(song: Record<string, unknown>): string {
  const fields = ['title', 'artist', 'lyrics', 'chords', 'language', 'version', 'rhythm', 'key', 'originalKey'];
  const sections = Array.isArray(song.sections) ? song.sections.filter(v => typeof v === 'string') : [];
  const canonical = JSON.stringify([1, ...fields.map(field => text(song[field])), sections]);
  return createHash('sha256').update(canonical).digest('hex');
}
