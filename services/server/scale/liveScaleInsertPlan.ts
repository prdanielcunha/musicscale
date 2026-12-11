import type { Scale, Song } from '../../../types';

export type LiveScaleInsertRequest =
  | { songId: string; placement: 'end' }
  | { songId: string; placement: 'next'; anchorSongId: string };

export class LiveScaleInsertError extends Error {
  constructor(readonly code: 'INVALID_REQUEST' | 'SCALE_NOT_PUBLISHED' | 'TENANT_MISMATCH' | 'SONG_UNAVAILABLE' | 'ANCHOR_CHANGED' | 'INVALID_SETLIST') {
    super(code);
    this.name = 'LiveScaleInsertError';
  }
}

const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 1500 &&
  value.trim() === value && !value.includes('/') && value !== '.' && value !== '..';

/** Reject extra fields rather than allowing a generic scale patch. */
export function parseLiveScaleInsertRequest(value: unknown): LiveScaleInsertRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LiveScaleInsertError('INVALID_REQUEST');
  const input = value as Record<string, unknown>;
  if (!validId(input.songId)) throw new LiveScaleInsertError('INVALID_REQUEST');
  if (input.placement === 'end' && Object.keys(input).every(key => ['songId', 'placement'].includes(key))) {
    return { songId: input.songId, placement: 'end' };
  }
  if (input.placement === 'next' && validId(input.anchorSongId) &&
      Object.keys(input).every(key => ['songId', 'placement', 'anchorSongId'].includes(key))) {
    return { songId: input.songId, placement: 'next', anchorSongId: input.anchorSongId };
  }
  throw new LiveScaleInsertError('INVALID_REQUEST');
}

/**
 * Pure setlist planner. Call only after canonical authorization, with fresh
 * scale/song snapshots inside a server transaction. This is not authorization.
 * Never return a full scale patch or mutate medley snapshots.
 */
export function planLiveScaleInsert(
  organizationId: string,
  scale: Pick<Scale, 'organizationId' | 'status' | 'songIds' | 'medleys'>,
  song: Pick<Song, 'id' | 'organizationId' | 'status' | 'lyrics' | 'chords'>,
  request: LiveScaleInsertRequest,
): { songIds: string[]; changed: boolean } {
  if (!organizationId || scale.organizationId !== organizationId || song.organizationId !== organizationId) {
    throw new LiveScaleInsertError('TENANT_MISMATCH');
  }
  if (scale.status !== 'published') throw new LiveScaleInsertError('SCALE_NOT_PUBLISHED');
  const input = parseLiveScaleInsertRequest(request);
  if (song.id !== input.songId || song.status !== 'active' || !(song.chords?.trim() || song.lyrics?.trim())) {
    throw new LiveScaleInsertError('SONG_UNAVAILABLE');
  }
  const ids = scale.songIds;
  if (!Array.isArray(ids) || !ids.length || !ids.every(validId) || new Set(ids).size !== ids.length) {
    throw new LiveScaleInsertError('INVALID_SETLIST');
  }
  // The canonical stored list has one ID per source. Medley excerpts can repeat
  // within their own immutable arrangement; inserting must never split a group.
  const groupBySong = new Map<string, string[]>();
  if (scale.medleys !== undefined && !Array.isArray(scale.medleys)) throw new LiveScaleInsertError('INVALID_SETLIST');
  for (const medley of scale.medleys || []) {
    if (!medley || !Array.isArray(medley.steps) || medley.steps.length < 2 ||
        medley.steps.some(step => !step || !validId(step.songId))) throw new LiveScaleInsertError('INVALID_SETLIST');
    const members = [...new Set(medley.steps.map(step => step.songId))];
    const start = ids.indexOf(medley.anchorSongId);
    if (start < 0 || members[0] !== medley.anchorSongId ||
        members.some((id, offset) => ids[start + offset] !== id || groupBySong.has(id))) {
      throw new LiveScaleInsertError('INVALID_SETLIST');
    }
    for (const id of members) groupBySong.set(id, members);
  }
  if (ids.includes(input.songId)) return { songIds: [...ids], changed: false };
  if (input.placement === 'end') return { songIds: [...ids, input.songId], changed: true };
  if (!ids.includes(input.anchorSongId)) throw new LiveScaleInsertError('ANCHOR_CHANGED');
  const group = groupBySong.get(input.anchorSongId);
  const anchor = group ? group[group.length - 1] : input.anchorSongId;
  const next = [...ids];
  next.splice(ids.indexOf(anchor) + 1, 0, input.songId);
  return { songIds: next, changed: true };
}
