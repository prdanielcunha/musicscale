import { describe, expect, it } from 'vitest';
import { getOfflineScaleRevision, getOfflineSongRevision } from '../../services/offline/resourcePackManager';
import type { PopulatedSong } from '../../types';

const songs = [{ id: 'intro', chords: 'C  G', lyrics: 'Texto' }, { id: 'ending' }] as PopulatedSong[];
const scale = {
  songs, songSettings: { intro: { key: 'C', bpm: 100 } }, date: '2026-12-01', observations: '',
  eventType: { id: 'event', name: 'Culto' }, location: { id: 'place', name: 'Igreja' },
} satisfies Parameters<typeof getOfflineScaleRevision>[0];

describe('offline package revisions', () => {
  it('detects set changes even when song membership and publish revision stay the same', () => {
    const revision = getOfflineScaleRevision(scale);
    expect(getOfflineScaleRevision({ ...scale, songs: [...songs].reverse() })).not.toBe(revision);
    expect(getOfflineScaleRevision({ ...scale, songSettings: { intro: { key: 'D', bpm: 100 } } })).not.toBe(revision);
    expect(getOfflineScaleRevision({ ...scale, songSettings: { intro: { key: 'C', bpm: 90 } } })).not.toBe(revision);
  });

  it('detects copy edits of the same length and added tabs', () => {
    const [song] = songs;
    expect(getOfflineSongRevision({ ...song, chords: 'D  A' })).not.toBe(getOfflineSongRevision(song));
    expect(getOfflineSongRevision({ ...song, tabs: [{ section: 'Intro', content: 'E|--0--' }] })).not.toBe(getOfflineSongRevision(song));
  });
});
