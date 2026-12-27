import { describe, expect, it, vi } from 'vitest';
import { parseLibraryImportIds, readPublishedLibrarySongs, libraryImportBaseline, libraryImportChartProvenance } from '../../services/server/libraryImportIntegrity';
import { globalRevisionSnapshot, prepareGlobalRevisionHistory } from '../../services/server/libraryRevisionHistory';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint';

const song = { id: 'spoofed', status: 'active', title: 'Canto', artist: 'Autor', lyrics: 'Original', chords: 'C G', revision: 3, originalKey: 'C', videoUrl: 'https://example.com/video', bandNotes: 'private', organizationId: 'private' };
const db = { collection: (name: string) => ({ doc: (id: string) => ({ path: name+'/'+id }) }) };
const reader = (value: any) => ({ get: async () => ({ exists: Boolean(value), data: () => value }) });
describe('Published library import integrity', () => {
  it('rejects duplicates, path injection, oversized batches and invalid IDs', () => {
    for (const value of [[], ['a','a'], ['a/b'], [null], Array.from({length:201}, (_, i) => String(i))]) {
      expect(() => parseLibraryImportIds(value)).toThrow('INVALID_LIBRARY_SELECTION');
    }
  });
  it('reads canonical data and takes the ID from the document path', async () => {
    const [result] = await readPublishedLibrarySongs(db, reader(song), ['g1']);
    expect(result.id).toBe('g1');
    expect(libraryImportBaseline(result)).toEqual({ originGlobalSongId: 'g1', originGlobalRevision: 3, originGlobalSnapshotDigest: sourceSnapshotDigest(song) });
  });
  it('denies unavailable records without relying on client status', async () => {
    for (const value of [null, {...song,status:'archived'}, {...song,status:'draft'}, {...song,rightsStatus:'restricted'}, {...song,rightsValidUntil:1}]) {
      await expect(readPublishedLibrarySongs(db, reader(value), ['g1'])).rejects.toThrow('LIBRARY_SONG_UNAVAILABLE');
    }
  });
});
describe('Global revision history', () => {
  it('projects only global musical fields and preserves original key', () => {
    const snapshot = globalRevisionSnapshot(song);
    expect(snapshot.originalKey).toBe('C');
    expect(snapshot.videoUrl).toBe(song.videoUrl);
    expect(snapshot).not.toHaveProperty('bandNotes');
    expect(snapshot).not.toHaveProperty('organizationId');
  });
  it('creates history only when missing and refuses divergent snapshots', async () => {
    const ref = { id: 'g1', collection: () => ({ doc: (id: string) => ({ id }) }) };
    const tx = { get: vi.fn(async () => ({ exists: false, data: () => null })), create: vi.fn() };
    const write = await prepareGlobalRevisionHistory(tx, ref, song, 'stamp');
    expect(tx.create).not.toHaveBeenCalled();
    write();
    expect(tx.create).toHaveBeenCalledWith({id:'3'}, expect.objectContaining({revision:3, digest:sourceSnapshotDigest(song), snapshot:globalRevisionSnapshot(song)}));
    const existing = { get: async () => ({ exists:true, data: () => ({digest:sourceSnapshotDigest(song),snapshot:globalRevisionSnapshot(song)}) }), create: vi.fn() };
    (await prepareGlobalRevisionHistory(existing, ref, song, 'stamp'))();
    expect(existing.create).not.toHaveBeenCalled();
    await expect(prepareGlobalRevisionHistory({...existing, get:async()=>({exists:true,data:()=>({digest:'different'})})}, ref, song, 'stamp')).rejects.toThrow('HISTORY_CONFLICT');
  });
});

it('imports only explicit consistent public chart provenance, never private metadata',()=>{
  expect(libraryImportChartProvenance({chords:'C G',key:'C',originalKey:'C',chordContentKey:'C',metadata:{private:'secret'}}))
    .toEqual({originalKey:'C',metadata:{chordContentKey:'C'}});
  expect(libraryImportChartProvenance({chords:'C G',key:'D',originalKey:'C',chordContentKey:'C'})).toEqual({});
  expect(libraryImportChartProvenance({chords:'C G',key:'C',originalKey:'C'})).toEqual({});
});
