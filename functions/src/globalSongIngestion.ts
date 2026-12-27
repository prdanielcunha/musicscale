import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
import { SOURCE_DISCOVERY_RESERVATIONS, sourceDiscoveryReservationId, sourceDiscoveryReservation, validSourceDiscoveryReservation } from '../../utils/songDiscovery/sourceDiscoveryReservation.js';
import { pendingSourceQueueId } from '../../utils/songDiscovery/pendingCandidateRefresh.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { extractSongIdentity } from '../../utils/songDiscovery/identityGenerator.js';

const MAX_SCAN = 50;
const hash = (input: string) => createHash('sha256').update(input).digest('hex');

export async function ingestNewLocalSong(
  songId: string, organizationId: string, songData: any, injectedDb: any = getFirestore()
): Promise<'pending' | 'already_processed' | 'ignored'> {
  if (!songData || !songData.title || songData.deleted || songData.archived ||
      songData.isDraft || songData.originGlobalSongId || songData.sourceType === 'medley') return 'ignored';

  // Events may be delayed. Analyze the current authoritative source, never a
  // superseded creation payload, and recheck it inside the persistence transaction.
  const db = injectedDb;
  if(!await organizationAllowsLibrarySharing(db,organizationId))return 'ignored';
  const localRef = db.collection('songs').doc(songId);
  const liveSnap = await localRef.get();
  const live = liveSnap.exists ? liveSnap.data() : null;
  if (!live || live.organizationId !== organizationId || !live.title || live.deleted || live.archived ||
      live.isDraft || live.originGlobalSongId || live.sourceType === 'medley') return 'ignored';
  const refreshPointerRef=db.collection('globalLibraryRevisionProposals').doc(pendingSourceQueueId(organizationId,songId));
  const refreshPointer=await refreshPointerRef.get();
  if(refreshPointer.exists&&refreshPointer.data()?.refreshedCandidateId)return 'already_processed';
  songData = live;
  const exactSourceDigest = sourceSnapshotDigest(songData);
  const snapshot = {
    title: String(songData.title), artist: String(songData.artist || ''),
    lyrics: String(songData.lyrics || ''), chords: String(songData.chords || ''),
    key: String(songData.key || 'C'), bpm: songData.bpm || null,
    rhythm: songData.rhythm || '', language: songData.language || 'pt',
    chordsUrl: '', videoUrl: ''
  };
  const identity = extractSongIdentity(snapshot);
  if (!identity.normalizedTitle) return 'ignored';

  const globalByTitle = await db.collection('globalSongs')
    .where('normalizedTitle', '==', identity.normalizedTitle).limit(MAX_SCAN + 1).get();
  const globalByLyrics = identity.lyricsFingerprint ? await db.collection('globalSongs')
    .where('lyricsFingerprint', '==', identity.lyricsFingerprint).limit(MAX_SCAN + 1).get() : null;
  const candidatesByTitle = await db.collection('globalLibraryCandidates')
    .where('canonicalIdentity.normalizedTitle', '==', identity.normalizedTitle)
    .limit(MAX_SCAN + 1).get();
  const candidatesByLyrics = identity.lyricsFingerprint ? await db.collection('globalLibraryCandidates')
    .where('canonicalIdentity.lyricsFingerprint', '==', identity.lyricsFingerprint)
    .limit(MAX_SCAN + 1).get() : null;

  const globals = new Map<string, any>();
  for (const doc of [...globalByTitle.docs, ...(globalByLyrics?.docs || [])]) globals.set(doc.id, doc.data());
  const candidates = new Map<string, any>();
  for (const doc of [...candidatesByTitle.docs, ...(candidatesByLyrics?.docs || [])]) candidates.set(doc.id, doc.data());

  const scanLimited = [globalByTitle, globalByLyrics, candidatesByTitle, candidatesByLyrics]
    .some(q => q && q.docs.length > MAX_SCAN);
  const sameArtist = (a: string[]) => a.length === 0 || identity.normalizedArtists.length === 0 ||
    a.some(x => identity.normalizedArtists.includes(x));
  const globalMatch = [...globals.values()].some(g =>
    (g.status !== 'archived' && g.status !== 'deleted') &&
    ((g.normalizedTitle === identity.normalizedTitle &&
      sameArtist(g.normalizedArtists || (g.normalizedArtist ? [g.normalizedArtist] : []))) ||
      Boolean(identity.lyricsFingerprint && (g.lyricsFingerprint || g.fingerprints?.lyrics) === identity.lyricsFingerprint))
  );
  const candidateMatch = [...candidates.values()].some(c => c.status === 'pending_review' &&
    ((c.canonicalIdentity?.normalizedTitle === identity.normalizedTitle &&
      sameArtist(c.canonicalIdentity?.normalizedArtists || [])) ||
      Boolean(identity.lyricsFingerprint &&
        c.canonicalIdentity?.lyricsFingerprint === identity.lyricsFingerprint)));

  const fingerprint = identity.contentFingerprint;
  // Candidate IDs are stable after refresh; their current fingerprint may differ
  // from the original document ID and may not appear in the indexed queries.
  const exactCandidate=await db.collection('globalLibraryCandidates').doc(fingerprint).get();
  const resolvedOriginal=exactCandidate.exists?exactCandidate.data():candidates.get(fingerprint);
  const candidateId = resolvedOriginal && (resolvedOriginal.status !== 'pending_review' || resolvedOriginal.isolatedRefreshedCandidate)
    ? hash('duplicate:' + organizationId + ':' + songId) : fingerprint;
  const candidateRef = db.collection('globalLibraryCandidates').doc(candidateId);
  const occurrenceId = hash(organizationId + ':' + songId);
  const reservationRef = db.collection(SOURCE_DISCOVERY_RESERVATIONS).doc(sourceDiscoveryReservationId(organizationId, songId));
  const occurrenceRef = candidateRef.collection('occurrences').doc(occurrenceId);
  // A replay can select a different candidate after a reviewer resolves the
  // original. Check both possible locations before creating another occurrence.
  const alternateCandidateId = candidateId === fingerprint
    ? hash('duplicate:' + organizationId + ':' + songId) : fingerprint;
  const alternateOccurrenceRef = db.collection('globalLibraryCandidates')
    .doc(alternateCandidateId).collection('occurrences').doc(occurrenceId);
  const orgRef = candidateRef.collection('organizations').doc(organizationId);
  const classification = scanLimited ? 'insufficient_data' :
    (globalMatch || candidateMatch) ? 'possible_duplicate' : 'likely_unique';
  const now = Date.now();

  return db.runTransaction(async (tx: any) => {
    if(!await organizationAllowsLibrarySharing(db,organizationId,tx))return 'ignored';
    const [localSnap, candidateSnap, occurrenceSnap, orgSnap, alternateOccurrenceSnap] = await Promise.all([
      tx.get(localRef), tx.get(candidateRef), tx.get(occurrenceRef),
      tx.get(orgRef),
      tx.get(alternateOccurrenceRef)
    ]);
    const currentPointer=await tx.get(refreshPointerRef);
    if(currentPointer.exists&&currentPointer.data()?.refreshedCandidateId)return 'already_processed';
    if (!localSnap.exists || localSnap.data()?.organizationId !== organizationId) return 'ignored';
    const current = localSnap.data();
    if (current?.originGlobalSongId) return 'already_processed';
    if (!current?.title || current.deleted || current.archived || current.isDraft || current.sourceType === 'medley') return 'ignored';
    const reservation = await tx.get(reservationRef);
    if (reservation.exists) {
      if (!validSourceDiscoveryReservation(reservation.data(), organizationId, songId)) throw new Error('SOURCE_DISCOVERY_RESERVATION_CONFLICT');
      return 'already_processed';
    }
    // Legacy Cloud Run occurrences used a different document hash. Preserve
    // existing IDs and detect both known paths instead of creating a duplicate.
    const legacyId = hash(organizationId + '_' + songId);
    const knownOccurrences = [
      { snap: occurrenceSnap, candidate: candidateId, id: occurrenceId },
      { snap: alternateOccurrenceSnap, candidate: alternateCandidateId, id: occurrenceId },
      { snap: await tx.get(candidateRef.collection('occurrences').doc(legacyId)), candidate: candidateId, id: legacyId },
      { snap: await tx.get(db.collection('globalLibraryCandidates').doc(alternateCandidateId).collection('occurrences').doc(legacyId)), candidate: alternateCandidateId, id: legacyId },
    ].filter(entry => entry.snap.exists);
    if (knownOccurrences.length) {
      if (knownOccurrences.length !== 1 || knownOccurrences.some(({ snap }) => snap.data()?.source?.organizationId !== organizationId || snap.data()?.source?.songId !== songId)) {
        throw new Error('SOURCE_DISCOVERY_RESERVATION_CONFLICT');
      }
      // Do not mutate already-confirmed legacy occurrences or counters.
      return 'already_processed';
    }
    if (sourceSnapshotDigest(localSnap.data()) !== exactSourceDigest) {
      throw new Error('SOURCE_REVISION_CHANGED_RETRY');
    }

    // The classification queries precede this transaction: a curator may have
    // resolved the candidate in the meantime. Retry selection instead of adding
    // occurrences to an approved/rejected candidate or changing its counters.
    if (candidateSnap.exists && (candidateSnap.data()?.status !== 'pending_review' ||
        candidateSnap.data()?.isolatedRefreshedCandidate)) throw new Error('SOURCE_REVISION_CHANGED_RETRY');
    const newCandidate = {
      id: candidateId, title: snapshot.title, artist: snapshot.artist,
      normalizedTitle: identity.normalizedTitle, status: 'pending_review',
      classification, snapshot,
      canonicalIdentity: {
        normalizedTitle: identity.normalizedTitle,
        compactTitle: identity.compactTitle,
        normalizedArtists: identity.normalizedArtists,
        titleFingerprint: identity.titleFingerprint,
        lyricsFingerprint: identity.lyricsFingerprint,
        contentFingerprint: identity.contentFingerprint,
        openingFingerprint: identity.openingFingerprint,
        chorusFingerprint: identity.chorusFingerprint
      },
      analysisSummary: {
        algorithmVersion: '2.0', classification, overallScore: 0,
        possibleMatchCount: globals.size, reasonCodes: [],
        warningCodes: scanLimited ? ['SEARCH_LIMITED_NO_GLOBAL_MATCH'] : []
      },
      occurrenceCount: 1, organizationCount: 1,
      firstDiscoveredAt: now, lastDiscoveredAt: now, createdAt: now,
      updatedAt: now, processing: { state: 'idle', attempts: 0 }, review: {},
      schemaVersion: 1
    };
    if (!candidateSnap.exists) tx.set(candidateRef, newCandidate);
    else tx.update(candidateRef, {
      occurrenceCount: FieldValue.increment(1),
      ...(orgSnap.exists ? {} : { organizationCount: FieldValue.increment(1) }),
      updatedAt: now, lastDiscoveredAt: now
    });
    tx.set(occurrenceRef, {
      id: occurrenceRef.id, candidateId, source: { organizationId, songId },
      snapshot, normalizedIdentity: identity,
      discovery: { discoveredAt: now, sourceContentFingerprint: fingerprint, sourceSnapshotDigest: exactSourceDigest },
      processing: { algorithmVersion: '2.0', classification, overallScore: 0,
        reasonCodes: [], warningCodes: scanLimited ? ['SEARCH_LIMITED_NO_GLOBAL_MATCH'] : [] },
      idempotencyKey: organizationId + '_' + songId, schemaVersion: 1,
      createdAt: now, updatedAt: now
    });
    tx.set(reservationRef, sourceDiscoveryReservation(organizationId, songId, candidateId, occurrenceId));
    tx.set(orgRef, { addedAt: now }, { merge: true });
    const logRef = candidateRef.collection('reviewLogs').doc();
    tx.set(logRef, {
      id: logRef.id, candidateId, eventType: candidateSnap.exists ? 'occurrence_added' : 'candidate_created',
      actorType: 'system', actorId: 'millionsnest-auto-curation',
      action: 'queued_for_review',
      timestamp: FieldValue.serverTimestamp(), schemaVersion: 1,
      metadata: { organizationId, songId }
    });

    // A discovery classification is not a publication authorization.
    return 'pending';
  });
}
