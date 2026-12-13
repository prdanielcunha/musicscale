import { describe, expect, it } from 'vitest';
import type { Scale, ScaleMedley, Song } from '../../types';
import { parseLiveScaleInsertRequest, planLiveScaleInsert } from '../../services/server/scale/liveScaleInsertPlan';

const scale = (extra: Partial<Scale> = {}) => ({
  organizationId: 'org_a', status: 'published' as const, songIds: ['a', 'b', 'c'], ...extra,
});
const song = (id: string, extra: Partial<Song> = {}) => ({
  id, organizationId: 'org_a', status: 'active' as const, lyrics: 'Letra sintética', chords: 'C G', ...extra,
});
const medley: ScaleMedley = {
  id: 'm', anchorSongId: 'a', revision: 1,
  steps: ['a', 'b', 'a'].map((songId, index) => ({
    id: 'step' + index, songId, sourceRevision: 'fixture', startLine: 0, endLine: 0,
    title: 'Trecho', repetitions: 1, snapshot: 'C G',
  })),
};

describe('live scale insertion planner', () => {
  it('inserts immediately after the current anchor or appends without modifying other data', () => {
    const current = scale({ songSettings: { a: { key: 'D' } }, publishRevision: 4 });
    const before = JSON.stringify(current);
    expect(planLiveScaleInsert('org_a', current, song('x'), { songId: 'x', placement: 'next', anchorSongId: 'a' }))
      .toEqual({ songIds: ['a', 'x', 'b', 'c'], changed: true });
    expect(planLiveScaleInsert('org_a', current, song('x'), { songId: 'x', placement: 'end' }).songIds)
      .toEqual(['a', 'b', 'c', 'x']);
    expect(JSON.stringify(current)).toBe(before);
  });

  it('retains both concurrent additions when each transaction replans from the latest snapshot', () => {
    const first = planLiveScaleInsert('org_a', scale(), song('x'), { songId: 'x', placement: 'end' });
    const second = planLiveScaleInsert('org_a', scale({ songIds: first.songIds }), song('y'), { songId: 'y', placement: 'end' });
    expect(second.songIds).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect(planLiveScaleInsert('org_a', scale({ songIds: second.songIds }), song('x'), { songId: 'x', placement: 'end' }))
      .toEqual({ songIds: second.songIds, changed: false });
  });

  it('keeps repeated medley excerpts together regardless of the selected source anchor', () => {
    const current = scale({ medleys: [medley] });
    const before = JSON.stringify(current);
    for (const anchorSongId of ['a', 'b']) {
      expect(planLiveScaleInsert('org_a', current, song('x'), { songId: 'x', placement: 'next', anchorSongId }).songIds)
        .toEqual(['a', 'b', 'x', 'c']);
    }
    expect(JSON.stringify(current)).toBe(before);
    expect(() => planLiveScaleInsert('org_a', scale({ songIds: ['a', 'c', 'b'], medleys: [medley] }), song('x'), { songId: 'x', placement: 'end' }))
      .toThrow('INVALID_SETLIST');
  });

  it('rejects stale anchors, inactive songs, missing local content, foreign tenants and immutable scales', () => {
    const req = { songId: 'x', placement: 'end' } as const;
    expect(() => planLiveScaleInsert('org_a', scale(), song('x'), { songId: 'x', placement: 'next', anchorSongId: 'gone' })).toThrow('ANCHOR_CHANGED');
    expect(() => planLiveScaleInsert('org_a', scale(), song('x', { status: 'inactive' }), req)).toThrow('SONG_UNAVAILABLE');
    expect(() => planLiveScaleInsert('org_a', scale(), song('x', { chords: '', lyrics: '' }), req)).toThrow('SONG_UNAVAILABLE');
    expect(() => planLiveScaleInsert('org_a', scale(), song('x', { organizationId: 'org_b' }), req)).toThrow('TENANT_MISMATCH');
    expect(() => planLiveScaleInsert('org_a', scale({ organizationId: 'org_b' }), song('x'), req)).toThrow('TENANT_MISMATCH');
    for (const status of ['draft', 'cancelled', 'completed'] as const) {
      expect(() => planLiveScaleInsert('org_a', scale({ status }), song('x'), req)).toThrow('SCALE_NOT_PUBLISHED');
    }
  });

  it('rejects arbitrary patches, invalid IDs and missing anchors', () => {
    for (const input of [
      null, [], { songId: 'x', placement: 'end', songIds: ['x'] },
      { songId: 'x', placement: 'next' }, { songId: '../x', placement: 'end' },
      { songId: 'x', placement: 'end', anchorSongId: 'a' },
    ]) expect(() => parseLiveScaleInsertRequest(input)).toThrow('INVALID_REQUEST');
  });
});
