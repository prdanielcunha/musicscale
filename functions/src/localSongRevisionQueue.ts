import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
import { createHash } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { changedContributionFields } from '../../utils/songDiscovery/revisionComparison.js';
import { sourceRevisionFingerprint } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';

type SongData = Record<string, unknown>;
type Outcome = 'queued' | 'already_queued' | 'unchanged' | 'stale_event' | 'ineligible' | 'withdrawn';
const collection = 'globalLibraryRevisionProposals';
const validId = (value: unknown): value is string => typeof value === 'string' &&
  value.length > 0 && value.length <= 512 && value !== '.' && value !== '..' && !value.includes('/');
const eligible = (song: SongData | null | undefined): song is SongData => Boolean(song &&
  typeof song.title === 'string' && song.title.trim() && !song.deleted && !song.archived &&
  !song.isDraft && song.sourceType !== 'medley');

export function revisionProposalId(organizationId: string, songId: string): string {
  return createHash('sha256').update(JSON.stringify([organizationId, songId])).digest('hex');
}

/**
 * Durable, server-only queue of change metadata. One current proposal per
 * tenant-owned song. No lyrics/charts/snapshots are copied into this queue.
 * A separate, authorized curation action must resolve content rights and fetch
 * the exact current revision before it can be considered for publication.
 * The contribution digest is transposition-invariant, not an approval token.
 */
export async function queueLocalSongRevision(
  songId: string,
  organizationId: string,
  before: SongData,
  after: SongData | null,
  db: any = getFirestore(),
): Promise<Outcome> {
  if (!validId(songId) || !validId(organizationId) || before.organizationId !== organizationId ||
      (after && after.organizationId !== organizationId)) return 'ineligible';

  const isWithdrawal = !eligible(after);
  const changed = isWithdrawal ? [] : changedContributionFields(before, after!);
  if (!isWithdrawal && !changed.length) return 'unchanged';

  const localRef = db.collection('songs').doc(songId);
  const proposalRef = db.collection(collection).doc(revisionProposalId(organizationId, songId));
  return db.runTransaction(async (tx: any): Promise<Outcome> => {
    const localSnap = await tx.get(localRef);
    const proposalSnap = await tx.get(proposalRef);
    const current: SongData | null = localSnap.exists ? localSnap.data() : null;
    const prior = proposalSnap.exists ? proposalSnap.data() : null;
    if (current && current.organizationId !== organizationId) return 'ineligible';
    if (prior && (prior.organizationId !== organizationId || prior.songId !== songId)) return 'ineligible';

    if (isWithdrawal) {
      if (eligible(current)) return 'stale_event';
      if (!prior || prior.status === 'withdrawn') return 'unchanged';
      tx.update(proposalRef, { status: 'withdrawn', updatedAt: Date.now() });
      return 'withdrawn';
    }
    if (!await organizationAllowsLibrarySharing(db,organizationId,tx)) return 'ineligible';
    if (!eligible(current)) return 'stale_event';
    const fingerprint = sourceRevisionFingerprint(current);
    if (fingerprint !== sourceRevisionFingerprint(after!)) return 'stale_event';

    const targetId = validId(current.originGlobalSongId) ? current.originGlobalSongId : null;
    const targetSnap = targetId ? await tx.get(db.collection('globalSongs').doc(targetId)) : null;
    const target: SongData | null = targetSnap?.exists ? targetSnap.data() : null;
    const baseRevision = target ? normalizePublishedRevision(target.revision) : null;
    const baseDiff = target?.status === 'active' ? changedContributionFields(target, current) : null;
    const status = targetId && (!target || target.status !== 'active')
      ? 'target_unavailable'
      : baseDiff && !baseDiff.length ? 'no_changes' : 'awaiting_authorization';
    if (!prior && status === 'no_changes') return 'unchanged';

    if (prior && prior.sourceFingerprint === fingerprint && prior.targetGlobalSongId === targetId &&
        prior.baseGlobalRevision === baseRevision && prior.status !== 'withdrawn') {
      return 'already_queued';
    }
    const priorFields = Array.isArray(prior?.changedFields) && prior.status !== 'withdrawn' &&
      prior.status !== 'no_changes' && prior.targetGlobalSongId === targetId ? prior.changedFields : [];
    const allowed = ['title', 'artist', 'lyrics', 'chords', 'language', 'version', 'rhythm', 'sections'];
    // For linked songs, compute the complete difference against the current
    // published revision. Event-only fields could miss earlier out-of-order edits.
    const changedFields = (baseDiff ?? [...new Set([...priorFields, ...changed])])
      .filter(field => allowed.includes(field)).sort();
    const revision = (Number.isSafeInteger(prior?.proposalRevision) ? prior.proposalRevision : 0) + 1;
    const now = Date.now();
    tx.set(proposalRef, {
      id: proposalRef.id, organizationId, songId,
      kind: targetId ? 'published_song_update' : 'pending_candidate_edit',
      targetGlobalSongId: targetId,
      baseGlobalRevision: baseRevision,
      sourceFingerprint: fingerprint,
      proposalRevision: revision,
      changedFields,
      status,
      ...(prior?.refreshedCandidateId ? {refreshedCandidateId:prior.refreshedCandidateId} : {}),
      schemaVersion: 1,
      createdAt: prior?.createdAt ?? now,
      updatedAt: now,
    });
    return 'queued';
  });
}
