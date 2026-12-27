import { resolveChordContentSourceKey } from '../../utils/chordEngine.js';
import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';

// Bound the number of reads and writes per transaction, including per-song audits.
// A request contains IDs, never authoritative musical content.
export const MAX_LIBRARY_IMPORT_BATCH = 200;
export function parseLibraryImportIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_LIBRARY_IMPORT_BATCH ||
      value.some(id => typeof id !== 'string' || !id.length || id.length > 512 ||
        id === '.' || id === '..' || /[\/\x00-\x1f\x7f]/.test(id)) ||
      new Set(value).size !== value.length) throw new Error('INVALID_LIBRARY_SELECTION');
  return value as string[];
}
export async function readPublishedLibrarySongs(db: any, reader: any, ids: string[]): Promise<any[]> {
  const checked = parseLibraryImportIds(ids);
  const docs = await Promise.all(checked.map(id => reader.get(db.collection('globalSongs').doc(id))));
  return docs.map((snap, index) => {
    const data = snap.exists ? snap.data() : null;
    if (!data || data.status !== 'active' || typeof data.title !== 'string' || !data.title.trim() ||
        data.rightsStatus === 'restricted' || data.rightsStatus === 'removed' ||
        (typeof data.rightsValidUntil === 'number' && data.rightsValidUntil <= Date.now())) {
      throw new Error('LIBRARY_SONG_UNAVAILABLE');
    }
    return { ...data, id: checked[index] };
  });
}

/** Baseline for future opt-in merge; no content or local notes are overwritten. */
export function libraryImportBaseline(song: any) {
  return {
    originGlobalSongId: song.id,
    originGlobalRevision: normalizePublishedRevision(song.revision),
    originGlobalSnapshotDigest: sourceSnapshotDigest(song),
  };
}

/** Carry only verified public chart provenance, never another tenant's metadata. */
export function libraryImportChartProvenance(song: any) {
  if(typeof song.chordContentKey!=='string'||typeof song.chords!=='string'||!song.chords.trim())return {};
  const verified=resolveChordContentSourceKey({chordContentKey:song.chordContentKey});
  if(!verified?.canAutoConfirm||verified.key!==song.key||verified.key!==song.originalKey)return {};
  return {originalKey:verified.key,metadata:{chordContentKey:verified.key}};
}
