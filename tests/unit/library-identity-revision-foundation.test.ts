import { describe, expect, it } from 'vitest';
import { ensureMusicIdentity, normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity';
import { changedContributionFields, changedPublishedFields } from '../../utils/songDiscovery/revisionComparison';
import { transposeChordDocument } from '../../utils/chordEngine';

describe('MusicScale catalog identity', () => {
  it('does not derive IDs from titles, languages, artists or text revisions', () => {
    const first = ensureMusicIdentity('global1', { lyrics: 'Letra', chords: 'C G' });
    const revised = ensureMusicIdentity('global1', { lyrics: 'Otra letra', chords: 'D A', musicIdentity: first });
    expect(revised).toEqual(first);
    expect(ensureMusicIdentity('global2', { lyrics: 'Letra', chords: 'C G' }).workId).not.toBe(first.workId);
    expect(first.resolution).toBe('provisional');
  });
  it('adds missing child identities without replacing an existing curated relationship', () => {
    const seed = ensureMusicIdentity('global1', {});
    const linked = { ...seed, workId: 'existing-work', resolution: 'verified' as const };
    const result = ensureMusicIdentity('global1', { lyrics: 'Letra', chords: 'C G', musicIdentity: linked });
    expect(result.workId).toBe('existing-work');
    expect(result.versionId).toBe(seed.versionId);
    expect(result.lyricsId).toBe('lyrics_global1');
    expect(result.arrangementId).toBe('arrangement_global1');
    expect(normalizePublishedRevision(undefined)).toBe(1);
    expect(normalizePublishedRevision(7)).toBe(7);
  });
});

describe('Library contribution changes', () => {
  const before = { title: 'Canto', artist: 'Artista', lyrics: 'Uma canção', chords: '[C]Uma [G/B]canção\n[Am]de [F]esperança', key: 'C', selectedKey: 'C', bpm: 72 };
  it('ignores private execution metadata and a complete transposition', () => {
    const chords = transposeChordDocument(before.chords, 'C', 'D').chords;
    expect(changedContributionFields(before, { ...before, key: 'D', selectedKey: 'D', chords, bpm: 80, bandNotes: 'Ensaio privado', tagIds: ['internal'] })).toEqual([]);
  });
  it('identifies lyrics, harmony, inversions and sections that really changed', () => {
    expect(changedContributionFields(before, { ...before, lyrics: 'Outra letra' })).toEqual(['lyrics']);
    expect(changedContributionFields(before, { ...before, chords: before.chords.replace('G/B', 'G/D') })).toEqual(['chords']);
    expect(changedContributionFields(before, { ...before, sections: ['Intro', 'Refrão'] })).toEqual(['sections']);
    expect(changedContributionFields(before, { ...before, language: 'es' })).toEqual(['language']);
  });
  it('does not mistake one chord, unknown text, or missing content for verified transposition', () => {
    expect(changedContributionFields({ chords: '[C]Canto' }, { chords: '[D]Canto' })).toEqual(['chords']);
    expect(changedContributionFields({ chords: '' }, { chords: 'C G' })).toEqual(['chords']);
  });
  it('increments admin revisions only for changed published fields, including key or BPM', () => {
    expect(changedPublishedFields(before, { ...before, key: 'D', bpm: 80 })).toEqual(['key', 'bpm']);
    expect(changedPublishedFields(before, { ...before, selectedKey: 'D' })).toEqual([]);
  });
});
