import { describe, expect, it } from 'vitest';
import type { PopulatedSong, Scale, ScaleSongNavigationContext } from '../../types';
import { reconcileLiveSetlist } from '../../utils/reconcileLiveSetlist';

const song = (id: string, organizationId = 'org_a'): PopulatedSong => ({
  id, organizationId, title: id, artist: 'Banda', key: 'C', status: 'active',
  tagIds: [], tags: [], lyrics: 'Letra', chords: 'C G', chordsUrl: '', videoUrl: '',
  createdAt: '2026-12-08T00:00:00Z', lastPlayed: null,
  createdBy: { uid: 'test', displayName: 'Test', photoURL: null },
});
const old = song('old'), playing = { ...song('playing'), selectedKey: 'D' }, extra = song('extra'), concurrent = song('concurrent');
const current: ScaleSongNavigationContext = { scaleId: 'scale_a', songs: [old, playing], currentIndex: 1, assignmentNames: ['Vocal'] };
const savedScale: Scale = {
  id: 'scale_a', organizationId: 'org_a', date: '2026-12-08', status: 'published',
  songIds: ['old', 'concurrent', 'playing', 'extra'], observations: '',
  eventTypeId: 'event', locationId: 'loc', createdBy: playing.createdBy, createdAt: playing.createdAt,
  songSettings: { extra: { key: 'E' } },
};
const input = { organizationId: 'org_a', savedScale, current, library: [old, playing, extra, concurrent], insertedId: 'extra' };

describe('live setlist reconciliation', () => {
  it('uses the confirmed order, retains concurrent songs, current song and assignment context', () => {
    const result = reconcileLiveSetlist(input);
    expect(result?.songs.map(s => s.id)).toEqual(savedScale.songIds);
    expect(result?.currentIndex).toBe(2);
    expect(result?.songs[2]).toBe(playing);
    expect(result?.songs[3].selectedKey || result?.songs[3].key).toBe('E');
    expect(result?.assignmentNames).toEqual(['Vocal']);
    expect(current.songs).toEqual([old, playing]);
  });
  it('preserves upcoming content even when the library publishes a new revision', () => {
    const result = reconcileLiveSetlist({ ...input, library: [{...old, lyrics: 'New content'}, playing, extra, concurrent] });
    expect(result?.songs[0].lyrics).toBe(old.lyrics);
    expect(result?.songs[3].id).toBe(extra.id);
  });
  it('rejects another organization, missing song or stale/deleted scale', () => {
    expect(reconcileLiveSetlist({ ...input, savedScale: { ...savedScale, organizationId: 'org_b' } })).toBeNull();
    expect(reconcileLiveSetlist({ ...input, library: [old, playing, song('extra', 'org_b'), concurrent] })).toBeNull();
    expect(reconcileLiveSetlist({ ...input, savedScale: { ...savedScale, songIds: ['old', 'playing'] } })).toBeNull();
    expect(reconcileLiveSetlist({ ...input, savedScale: { ...savedScale, status: 'completed' } })).toBeNull();
  });
  it('does not flatten duplicate occurrence contexts or guess missing concurrent songs', () => {
    expect(reconcileLiveSetlist({ ...input, current: { ...current, songs: [playing, playing] } })).toBeNull();
    expect(reconcileLiveSetlist({ ...input, library: [old, playing, extra] })).toBeNull();
  });
});
