import { describe, expect, it } from 'vitest';
import type { Song } from '../../types';
import { buildLiveRepertoireIndex, searchLiveRepertoire } from '../../utils/liveRepertoireSearch';

function song(id: string, title: string, options: Partial<Song> = {}): Song {
  return {
    id, title, organizationId: 'org_a', artist: 'Banda Teste',
    key: 'C', status: 'active', tagIds: [], lyrics: '', chords: '',
    chordsUrl: '', videoUrl: '', createdAt: '2026-12-01T00:00:00Z',
    lastPlayed: null, createdBy: { uid: 'test', displayName: 'Test', photoURL: null },
    ...options,
  };
}

describe('live repertoire search — read-only stage foundation', () => {
  it('finds title, artist and lyrics in the active organization without duplicates', () => {
    const a = song('a', 'Coração em paz', { lyrics: 'Cantamos juntos no ensaio', chords: 'C G' });
    const b = song('b', 'Esperança', { artist: 'Grupo Especial' });
    const index = buildLiveRepertoireIndex('org_a', [a, b, a], []);
    expect(searchLiveRepertoire(index, 'org_a', 'coracao')[0]?.song.id).toBe('a');
    expect(searchLiveRepertoire(index, 'org_a', 'grupo espe')[0]?.song.id).toBe('b');
    expect(searchLiveRepertoire(index, 'org_a', 'juntos no ensaio').map(r => r.song.id)).toEqual(['a']);
    expect(searchLiveRepertoire(index, 'org_a', 'coracao')[0]).toMatchObject({
      hasLocalChords: true, hasReadableLyrics: true, hasExternalChords: false,
      inActiveRepertoire: true, occurrences: [],
    });
  });

  it('preserves every occurrence and scale-specific key, and shows scale order when query is empty', () => {
    const a = song('a', 'Alfa', { selectedKey: 'C' });
    const b = song('b', 'Beta');
    const index = buildLiveRepertoireIndex('org_a', [a, b], [
      b, { ...a, selectedKey: 'D' }, { ...a, selectedKey: 'E' },
    ]);
    expect(searchLiveRepertoire(index, 'org_a', '').map(r => r.song.id)).toEqual(['b', 'a']);
    const result = searchLiveRepertoire(index, 'org_a', 'alfa')[0];
    expect(result.occurrences).toEqual([{ index: 1, key: 'D' }, { index: 2, key: 'E' }]);
    expect(result.key).toBe('D');
    result.occurrences[0].key = 'G';
    expect(searchLiveRepertoire(index, 'org_a', 'alfa')[0].occurrences[0].key).toBe('D');
    expect(a.selectedKey).toBe('C');
  });

  it('excludes stale tenant entries and inactive repertoire except songs already in the scale', () => {
    const foreign = song('foreign', 'Alvo estrangeiro', { organizationId: 'org_b' });
    const inactive = song('inactive', 'Alvo inativo', { status: 'inactive' });
    const existing = song('existing', 'Alvo existente', { status: 'inactive' });
    const index = buildLiveRepertoireIndex('org_a', [foreign, inactive, existing], [foreign, existing]);
    expect(searchLiveRepertoire(index, 'org_a', 'alvo').map(r => r.song.id)).toEqual(['existing']);
    expect(searchLiveRepertoire(index, 'org_a', '')[0]).toMatchObject({
      inActiveRepertoire: false, occurrences: [{ index: 1, key: 'C' }],
    });
    expect(searchLiveRepertoire(index, 'org_b', 'alvo')).toEqual([]);
    expect(searchLiveRepertoire(buildLiveRepertoireIndex('', [existing], [existing]), '', '')).toEqual([]);
  });

  it('distinguishes an external chart from local readable content and bounds result rows', () => {
    const songs = Array.from({ length: 30 }, (_, i) => song(String(i), 'Canção ' + i, { chordsUrl: 'https://example.com/chart' }));
    const index = buildLiveRepertoireIndex('org_a', songs, []);
    const result = searchLiveRepertoire(index, 'org_a', 'cancao');
    expect(result).toHaveLength(12);
    expect(result[0]).toMatchObject({ hasLocalChords: false, hasExternalChords: true, hasReadableLyrics: false });
    expect(searchLiveRepertoire(index, 'org_a', '')).toEqual([]);
  });
});
