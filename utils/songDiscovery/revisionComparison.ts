import { getRelativeChordDocumentSignature } from '../chordEngine.js';

type SongContent = Record<string, unknown>;
const text = (value: unknown) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
const sameText = (a: unknown, b: unknown) => text(a) === text(b);
const sections = (value: unknown) => Array.isArray(value) ? value.filter(v => typeof v === 'string') : [];

/** Exact editable global fields; admin edits and local changes have different semantics. */
export function changedPublishedFields(before: SongContent, after: SongContent): string[] {
  const fields = ['title', 'artist', 'lyrics', 'chords', 'key', 'language', 'chordsUrl', 'videoUrl'] as const;
  const changed: string[] = fields.filter(field => !sameText(before[field], after[field]));
  if ((before.bpm ?? null) !== (after.bpm ?? null)) changed.push('bpm');
  return changed;
}

/**
 * Detect musical contributions rather than selected key, BPM of execution,
 * tags, annotations, usage counters and other private organization fields.
 * This is conservative comparison, not proof of musical identity or rights.
 */
export function changedContributionFields(before: SongContent, after: SongContent): string[] {
  const fields = ['title', 'artist', 'lyrics', 'language', 'version', 'rhythm'] as const;
  const changed: string[] = fields.filter(field => !sameText(before[field], after[field]));
  if (JSON.stringify(sections(before.sections)) !== JSON.stringify(sections(after.sections))) changed.push('sections');
  const previousChart = text(before.chords);
  const nextChart = text(after.chords);
  if (previousChart !== nextChart) {
    const a = getRelativeChordDocumentSignature(previousChart);
    const b = getRelativeChordDocumentSignature(nextChart);
    // A uniform transposition can preserve the full chart signature.
    // At least two recognized chords are required; unknown/tab text remains literal.
    if (a.chordCount < 2 || a.chordCount !== b.chordCount || a.signature !== b.signature) changed.push('chords');
  }
  return changed;
}
