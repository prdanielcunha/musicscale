import type { PopulatedScale, PopulatedSong } from '../../types';
import { STAGE_CACHE_MAX_AGE_MS, isValidScaleRow, isValidSongRow, sanitizeStageScale, sanitizeStageSong } from './stageReadCache';
import { medleySourceRevision } from '../../utils/medleyModel';
import { sanitizeCachedReaderSong } from '../../utils/scaleReaderRevisionProjection';
import { offlineDB, type OfflineResourcePack } from './database';

const STAGE_CACHE_VERSION = 1;

function scopedEntityKey(userId: string, organizationId: string, entityId: string) {
  return `${userId}::${organizationId}::${entityId}`;
}

function packKey(userId: string, organizationId: string, kind: 'library' | 'scale', targetId?: string) {
  return `${userId}::${organizationId}::${kind}${targetId ? `::${targetId}` : ''}`;
}

function timestampRevision(value: any): string {
  if (!value) return '';
  if (typeof value?.toMillis === 'function') return String(value.toMillis());
  if (value instanceof Date) return String(value.getTime());
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return `${value.seconds}:${value.nanoseconds || 0}`;
  }
  return String(value);
}

export function getOfflineSongRevision(song: PopulatedSong): string {
  const data = song as PopulatedSong & {
    lastModifiedAt?: unknown;
    chordsLastModifiedAt?: unknown;
    updatedAt?: unknown;
  };
  return [
    timestampRevision(data.lastModifiedAt),
    timestampRevision(data.chordsLastModifiedAt),
    timestampRevision(data.updatedAt),
    song.key || '',
    String(song.bpm ?? ''),
    medleySourceRevision(song),
    ...(song.readerRevisionId?[song.readerRevisionId]:[]),
  ].join('|');
}

export function getOfflineScaleRevision(scale: Pick<PopulatedScale,
  'publishRevision' | 'lastModifiedAt' | 'date' | 'time' | 'status' | 'eventName' | 'eventType' |
  'location' | 'observations' | 'songs' | 'songSettings' | 'medleys' | 'readerRevisionIds'
>): string {
  return JSON.stringify([
    scale.publishRevision ?? null,
    timestampRevision(scale.lastModifiedAt),
    scale.date,
    scale.time,
    scale.status,
    scale.eventName?.name || scale.eventType?.name,
    scale.location?.name,
    scale.observations,
    scale.songs.map(song => [song.id, scale.songSettings?.[song.id]?.key, scale.songSettings?.[song.id]?.bpm]),
    scale.medleys || [],
    ...(scale.readerRevisionIds?[scale.songs.map(song=>[song.id,song.readerRevisionId])]:[]),
  ]);
}

function buildSongRow(userId: string, organizationId: string, song: PopulatedSong, updatedAt: number) {
  const sanitized = sanitizeStageSong(song, organizationId);
  return {
    id: scopedEntityKey(userId, organizationId, sanitized.id),
    entityId: sanitized.id,
    userId,
    organizationId,
    version: STAGE_CACHE_VERSION,
    updatedAt,
    data: sanitized,
    title: sanitized.title,
    author: sanitized.artist,
  };
}

function buildScaleRow(userId: string, organizationId: string, scale: PopulatedScale, updatedAt: number) {
  const sanitized = sanitizeStageScale(scale, organizationId);
  return {
    id: scopedEntityKey(userId, organizationId, sanitized.id),
    entityId: sanitized.id,
    userId,
    organizationId,
    version: STAGE_CACHE_VERSION,
    updatedAt,
    data: sanitized,
    date: sanitized.date,
    eventTypeId: sanitized.eventType?.id,
  };
}

function assertScope(userId: string, organizationId: string) {
  if (!userId || !organizationId) throw new Error('OFFLINE_SCOPE_REQUIRED');
}

function scopedSongs(songs: PopulatedSong[], organizationId: string) {
  return songs.filter((song) => song?.id && song.organizationId === organizationId);
}

function scaleBelongsToOrganization(scale: PopulatedScale, organizationId: string) {
  const scaleOrg = (scale as PopulatedScale & { organizationId?: string }).organizationId;
  return (
    !!scale?.id &&
    scaleOrg === organizationId &&
    Array.isArray(scale.songs) &&
    scale.songs.every((song) => song.organizationId === organizationId)
  );
}

export interface OfflinePackWriteResult {
  pack: OfflineResourcePack;
  downloadedSongs: number;
  reusedSongs: number;
}

export async function downloadLibraryPack(params: {
  userId: string;
  organizationId: string;
  songs: PopulatedSong[];
}): Promise<OfflinePackWriteResult> {
  const { userId, organizationId } = params;
  assertScope(userId, organizationId);
  const songs = scopedSongs(params.songs, organizationId);
  const updatedAt = Date.now();
  const songRevisions = Object.fromEntries(songs.map((song) => [song.id, getOfflineSongRevision(song)]));
  const pack: OfflineResourcePack = {
    id: packKey(userId, organizationId, 'library'),
    userId,
    organizationId,
    kind: 'library',
    songIds: songs.map((song) => song.id),
    songRevisions,
    scaleIds: [],
    updatedAt,
  };

  await offlineDB.transaction('rw', offlineDB.cachedSongs, offlineDB.offlineResourcePacks, async () => {
    if (songs.length > 0) {
      await offlineDB.cachedSongs.bulkPut(
        songs.map((song) => buildSongRow(userId, organizationId, song, updatedAt)),
      );
    }
    await offlineDB.offlineResourcePacks.put(pack);
  });

  return { pack, downloadedSongs: songs.length, reusedSongs: 0 };
}

export async function downloadScalePack(params: {
  userId: string;
  organizationId: string;
  scale: PopulatedScale;
}): Promise<OfflinePackWriteResult> {
  const { userId, organizationId, scale } = params;
  assertScope(userId, organizationId);
  if (!scaleBelongsToOrganization(scale, organizationId)) throw new Error('OFFLINE_SCALE_SCOPE_MISMATCH');

  const updatedAt = Date.now();
  const songs = scopedSongs(scale.songs || [], organizationId);
  if(scale.readerRevisionIds&&songs.some(song=>!song.readerRevisionId||sanitizeCachedReaderSong(song,updatedAt).readerRevisionUnavailable))
    throw new Error('OFFLINE_READER_REVISION_UNAVAILABLE');
  // A per-scale chart must never replace the shared repertoire cache row.
  const repertoireSongs=songs.filter(song=>!song.readerRevisionId);
  const songRevisions = Object.fromEntries(songs.map((song) => [song.id, getOfflineSongRevision(song)]));
  const pack: OfflineResourcePack = {
    id: packKey(userId, organizationId, 'scale', scale.id),
    userId,
    organizationId,
    kind: 'scale',
    targetId: scale.id,
    songIds: songs.map((song) => song.id),
    songRevisions,
    scaleIds: [scale.id],
    scaleRevision: getOfflineScaleRevision(scale),
    updatedAt,
    label: `${scale.eventName?.name || scale.eventType?.name || 'Scale'} · ${scale.date}`,
  };

  const downloadedSongs = await offlineDB.transaction(
    'rw',
    offlineDB.cachedSongs,
    offlineDB.cachedScales,
    offlineDB.offlineResourcePacks,
    async () => {
      const cachedSongs = await offlineDB.cachedSongs.bulkGet(repertoireSongs.map(song => scopedEntityKey(userId, organizationId, song.id)));
      const missingFromLibrary = repertoireSongs.filter((song, index) => {
        const row = cachedSongs[index];
        return !isValidSongRow(row, userId, organizationId, updatedAt) ||
          getOfflineSongRevision(row.data) !== songRevisions[song.id];
      });
      if (missingFromLibrary.length > 0) {
        await offlineDB.cachedSongs.bulkPut(
          missingFromLibrary.map((song) => buildSongRow(userId, organizationId, song, updatedAt)),
        );
      }
      await offlineDB.cachedScales.put(buildScaleRow(userId, organizationId, scale, updatedAt));
      await offlineDB.offlineResourcePacks.put(pack);
      return missingFromLibrary.length;
    },
  );

  return {
    pack,
    downloadedSongs,
    reusedSongs: songs.length - downloadedSongs,
  };
}

export async function listOfflineResourcePacks(userId: string, organizationId: string) {
  if (!userId || !organizationId) return [] as OfflineResourcePack[];
  return offlineDB.transaction('rw', offlineDB.offlineResourcePacks, offlineDB.cachedSongs, offlineDB.cachedScales, async () => {
    const now = Date.now();
    const scoped = (await offlineDB.offlineResourcePacks.toArray())
      .filter(row => row.userId === userId && row.organizationId === organizationId);
    const expired = scoped.filter(pack => now - pack.updatedAt > STAGE_CACHE_MAX_AGE_MS);
    const packs = scoped.filter(pack => now - pack.updatedAt <= STAGE_CACHE_MAX_AGE_MS);
    if (expired.length) await discardPacks(userId, organizationId, expired, packs);
    const ids = [...new Set(packs.flatMap(pack => pack.songIds))];
    const songRows = await offlineDB.cachedSongs.bulkGet(ids.map(id => scopedEntityKey(userId, organizationId, id)));
    const songRevisions = Object.fromEntries(songRows.filter(row => isValidSongRow(row, userId, organizationId, now))
      .map(row => [row.entityId, getOfflineSongRevision(row.data)]));
    const scalePacks = await Promise.all(packs.map(async pack => {
      if (pack.kind === 'library') return pack;
      if (!pack.targetId || !pack.scaleRevision) return null;
      const row = await offlineDB.cachedScales.get(scopedEntityKey(userId, organizationId, pack.targetId));
      if(!isValidScaleRow(row,userId,organizationId,now)||getOfflineScaleRevision(row.data)!==pack.scaleRevision)return null;
      if(row.data.readerRevisionIds){
        const valid=pack.songIds.every(id=>{
          const song=row.data.songs.find(item=>item.id===id);
          return !!song&&!!song.readerRevisionId&&!sanitizeCachedReaderSong(song,now).readerRevisionUnavailable&&
            getOfflineSongRevision(song)===pack.songRevisions?.[id];
        });
        return valid?pack:null;
      }
      return pack.songIds.every(id=>!!songRevisions[id]&&songRevisions[id]===pack.songRevisions?.[id])?pack:null;
    }));
    return scalePacks
      .filter((pack): pack is OfflineResourcePack => !!pack && (pack.kind!=='library'||pack.songIds.every(id => !!songRevisions[id] && songRevisions[id] === pack.songRevisions?.[id])))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

export async function removeOfflineResourcePack(
  userId: string,
  organizationId: string,
  kind: 'library' | 'scale',
  targetId?: string,
) {
  assertScope(userId, organizationId);
  const { offlineResourcePacks, cachedScales, cachedSongs } = offlineDB;
  const key = packKey(userId, organizationId, kind, targetId);
  await offlineDB.transaction('rw', offlineResourcePacks, cachedScales, cachedSongs, async () => {
    const removed = await offlineResourcePacks.get(key);
    if (!removed || removed.userId !== userId || removed.organizationId !== organizationId) return;
    const remaining = (await offlineResourcePacks.toArray()).filter(pack =>
      pack.id !== key && pack.userId === userId && pack.organizationId === organizationId);
    await discardPacks(userId, organizationId, [removed], remaining);
  });
}

// Run inside the caller's read/write transaction. Multiple expired manifests
// may own the same row, so compare it with the newest removed copy.
async function discardPacks(userId: string, organizationId: string,
  removed: OfflineResourcePack[], remaining: OfflineResourcePack[]) {
  const { offlineResourcePacks, cachedScales, cachedSongs } = offlineDB;
  const keepScales = new Set(remaining.flatMap(pack => pack.scaleIds));
  const keepSongs = new Set(remaining.flatMap(pack => pack.songIds));
  const owned = (row: any) => row?.userId === userId && row?.organizationId === organizationId;
  const removedScales = new Map<string, number>();
  const removedSongs = new Map<string, number>();
  for (const pack of removed) {
    for (const id of pack.scaleIds) removedScales.set(id, pack.updatedAt);
    for (const id of pack.songIds) removedSongs.set(id, Math.max(removedSongs.get(id) ?? 0, pack.updatedAt));
  }
  for (const row of await cachedScales.toArray()) {
    if (!owned(row)) continue;
    if (removedScales.has(row.entityId) && !keepScales.has(row.entityId) &&
        row.updatedAt === removedScales.get(row.entityId)) {
      await cachedScales.delete(row.id);
    } else {
      for (const song of row.data?.songs ?? []) keepSongs.add(song.id);
    }
  }
  const candidates = [...removedSongs.keys()].filter(id => !keepSongs.has(id));
  const rows = await cachedSongs.bulkGet(candidates.map(id => scopedEntityKey(userId, organizationId, id)));
  const keys = rows.flatMap((row, index) =>
    owned(row) && row.updatedAt <= removedSongs.get(candidates[index])! ? [row.id] : []);
  if (keys.length) await cachedSongs.bulkDelete(keys);
  for (const pack of removed) await offlineResourcePacks.delete(pack.id);
}

export async function getOfflineStorageEstimate() {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usage: 0, quota: 0 };
  }
  const estimate = await navigator.storage.estimate();
  return { usage: estimate.usage || 0, quota: estimate.quota || 0 };
}
