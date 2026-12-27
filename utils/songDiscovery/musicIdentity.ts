/**
 * Stable initial identity envelope. IDs are derived from the immutable catalog
 * record ID, never from title, artist, language or mutable fingerprints.
 * A provisional work root is not proof that two catalog records are distinct.
 * Relations between existing works require a curator and a future graph migration.
 */
export interface MusicIdentity {
  schemaVersion: 1;
  workId: string;
  lyricsId: string | null;
  versionId: string;
  arrangementId: string | null;
  resolution: 'provisional' | 'verified';
}
type IdentityContent = { lyrics?: unknown; chords?: unknown; musicIdentity?: MusicIdentity };
const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

export function ensureMusicIdentity(globalSongId: string, content: IdentityContent): MusicIdentity {
  if (!globalSongId || globalSongId.includes('/')) throw new Error('INVALID_GLOBAL_SONG_ID');
  const existing = content.musicIdentity;
  // Preserve an established identity, including a relationship set by a curator.
  if (existing?.schemaVersion === 1 && existing.workId && existing.versionId) {
    return {
      ...existing,
      lyricsId: existing.lyricsId || (hasText(content.lyrics) ? 'lyrics_' + globalSongId : null),
      arrangementId: existing.arrangementId || (hasText(content.chords) ? 'arrangement_' + globalSongId : null),
    };
  }
  return {
    schemaVersion: 1,
    workId: 'work_' + globalSongId,
    lyricsId: hasText(content.lyrics) ? 'lyrics_' + globalSongId : null,
    versionId: 'version_' + globalSongId,
    arrangementId: hasText(content.chords) ? 'arrangement_' + globalSongId : null,
    resolution: 'provisional',
  };
}

export function normalizePublishedRevision(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : 1;
}
