import { ensureMusicIdentity, normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { createHash } from 'node:crypto';
import { isValidKey, normalizeKey } from '../../utils/chordEngine.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';

const text = (v: unknown) => typeof v === 'string' ? v : '';
/** Explicit global-only projection, never the whole source document. */
export function globalRevisionSnapshot(s: any) {
  return { title: text(s.title), artist: text(s.artist), lyrics: text(s.lyrics), chords: text(s.chords),
    language: text(s.language), version: text(s.version), rhythm: text(s.rhythm),
    sections: Array.isArray(s.sections) ? s.sections.filter((v: unknown) => typeof v === 'string') : [],
    key: text(s.key), originalKey: text(s.originalKey), videoUrl: text(s.videoUrl), chordsUrl: text(s.chordsUrl),
    bpm: typeof s.bpm === 'number' && Number.isFinite(s.bpm) ? s.bpm : null,
    chordContentKey: typeof s.chordContentKey === 'string' && isValidKey(s.chordContentKey) ? normalizeKey(s.chordContentKey) : null };
}

/** Version two binds the verified chart key without changing the older baseline digest. */
export function globalRevisionIntegrityDigest(snapshot: any) {
  return createHash('sha256').update(JSON.stringify([2, sourceSnapshotDigest(snapshot), snapshot.chordContentKey ?? null])).digest('hex');
}

/** Read before any writes; return the immutable write to be applied in the same transaction. */
export async function prepareGlobalRevisionHistory(tx: any, ref: any, prior: any, stamp: any) {
  const revision = normalizePublishedRevision(prior.revision);
  const digest = sourceSnapshotDigest(prior);
  const historyRef = ref.collection('revisions').doc(String(revision));
  const historySnap = await tx.get(historyRef);
  const snapshot = globalRevisionSnapshot(prior);
  const integrityDigest = globalRevisionIntegrityDigest(snapshot);
  const existing = historySnap.exists ? historySnap.data() : null;
  if (historySnap.exists && (existing?.digest !== digest || sourceSnapshotDigest(existing.snapshot || {}) !== digest ||
      (existing.integrityDigest && (existing.integrityDigest !== globalRevisionIntegrityDigest(existing.snapshot) || existing.integrityDigest !== integrityDigest)))) throw new Error('HISTORY_CONFLICT');
  return () => {
    if (!historySnap.exists) tx.create(historyRef, { revision, digest, snapshot, integrityDigest, schemaVersion: 2,
      musicIdentity: ensureMusicIdentity(ref.id, prior), recordedAt: stamp });
  };
}
