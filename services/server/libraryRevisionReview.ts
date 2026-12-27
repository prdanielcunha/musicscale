import { registerLibraryRevisionRestore } from './libraryRevisionRestore.js';
import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
import { assertNoRightsRestriction, isRightsRestricted } from './libraryRightsGuard.js';
import { prepareGlobalRevisionHistory } from './libraryRevisionHistory.js';
import { createHash } from 'node:crypto';
import { normalizePublishedRevision, ensureMusicIdentity } from '../../utils/songDiscovery/musicIdentity.js';
import { changedContributionFields } from '../../utils/songDiscovery/revisionComparison.js';
import { sourceRevisionFingerprint, sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { isValidKey, normalizeKey, resolveChordContentSourceKey } from '../../utils/chordEngine.js';
import { extractSongIdentity } from '../../utils/songDiscovery/identityGenerator.js';
import { buildGlobalSongSearchFields } from '../../utils/searchEngine.js';

const QUEUE = 'globalLibraryRevisionProposals';
const fields = ['title','artist','lyrics','chords','language','version','rhythm','sections'] as const;
const fieldSet = new Set<string>(fields);
const statuses = new Set(['awaiting_authorization','authorized','rejected','approved','withdrawn','no_changes','target_unavailable']);
const roles = new Set(['ceo','admin','global_admin','ecosystem_owner','founder']);
const bases = new Set(['license','public_domain','owned_work','rights_holder_permission']);
const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && v !== '.' && v !== '..' && !/[\/\x00-\x1f\x7f]/.test(v);
const proposalId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const positiveRevision = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const str = (v: unknown) => typeof v === 'string' ? v : '';
const time = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const enabled = () => process.env.MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED === 'true';

class ReviewError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
const fail = (status: number, code: string): never => { throw new ReviewError(status, code); };
const requireActor = (req: any, write = false): string => {
  const actor = req.ecosystemContext;
  if (!actor?.hasCurationAccess || !validId(actor.uid) || (write && !roles.has(actor.systemRole))) fail(403, 'FORBIDDEN');
  return actor.uid;
};

/** List projection must never spread raw queue or source documents. */
export function projectRevisionRow(id: string, data: any, target: any = null) {
  return {
    id,
    organizationId: str(data.organizationId),
    songId: str(data.songId),
    targetGlobalSongId: validId(data.targetGlobalSongId) ? data.targetGlobalSongId : null,
    title: target?.status === 'active' ? str(target.title) : '',
    artist: target?.status === 'active' ? str(target.artist) : '',
    kind: data.kind === 'published_song_update' ? 'published_song_update' : 'pending_candidate_edit',
    status: statuses.has(data.status) ? data.status : 'target_unavailable',
    proposalRevision: positiveRevision(data.proposalRevision) ? data.proposalRevision : 0,
    baseGlobalRevision: positiveRevision(data.baseGlobalRevision) ? data.baseGlobalRevision : null,
    changedFields: Array.isArray(data.changedFields) ? [...new Set<string>(data.changedFields.filter((f: any) => typeof f === 'string' && fieldSet.has(f)))] : [],
    updatedAt: time(data.updatedAt),
  };
}

function eligibleSource(s: any, orgId: string, targetId: string) {
  return s && s.organizationId === orgId && s.originGlobalSongId === targetId &&
    typeof s.title === 'string' && s.title.trim() && !s.deleted && !s.archived && !s.isDraft && s.sourceType !== 'medley';
}

function chartKey(s: any): string {
  const metadata = s.metadata && typeof s.metadata === 'object' ? s.metadata : {};
  // Explicit source-key metadata is required for publishing changed charts.
  // A selected performance key or a fallback guess is never accepted.
  const value = resolveChordContentSourceKey(metadata);
  return value?.canAutoConfirm ? normalizeKey(value.key) : '';
}
function exactDigest(s: any): string {
  return createHash('sha256').update(JSON.stringify([sourceSnapshotDigest(s), chartKey(s)])).digest('hex');
}
function publicSnapshot(s: any) {
  return { title: str(s.title), artist: str(s.artist), lyrics: str(s.lyrics), chords: str(s.chords),
    language: str(s.language), version: str(s.version), rhythm: str(s.rhythm),
    sections: Array.isArray(s.sections) ? s.sections.filter((v: any) => typeof v === 'string') : [],
    key: str(s.key), bpm: typeof s.bpm === 'number' && Number.isFinite(s.bpm) ? s.bpm : null };
}

/** Only content corrections within an existing musical identity may be applied here. */
export function buildRevisionCorrection(target: any, source: any) {
  const diff = changedContributionFields(target, source);
  if (!diff.length) fail(409, 'NO_CHANGES');
  if (diff.some(f => !['lyrics','chords','rhythm','sections'].includes(f))) fail(409, 'RELATED_VERSION_REQUIRED');
  const patch: Record<string, any> = {};
  for (const f of diff) {
    if (f === 'sections') {
      if (!Array.isArray(source.sections) || source.sections.length > 50 ||
          source.sections.some((s: any) => typeof s !== 'string' || s.length > 250)) fail(400, 'INVALID_CONTENT');
      patch.sections = source.sections.slice();
    } else {
      const v = source[f];
      const max = f === 'lyrics' ? 5000 : f === 'chords' ? 15000 : 250;
      if (typeof v !== 'string' || v.length > max) fail(400, 'INVALID_CONTENT');
      // Empty edits must be handled separately as rights restriction/removal.
      if ((f === 'lyrics' || f === 'chords') && !v.trim()) fail(409, 'CONTENT_REMOVAL_REQUIRES_REVIEW');
      patch[f] = v;
    }
  }
  if (diff.includes('chords')) {
    const key = chartKey(source);
    if (!key || !isValidKey(key)) fail(409, 'CHART_KEY_UNVERIFIED');
    patch.key = key;
    patch.originalKey = key;
    patch.chordContentKey = key;
  }
  return { diff, patch };
}

async function readLive(tx: any, db: any, id: string, expectedRevision: number) {
  const ref = db.collection(QUEUE).doc(id);
  const snap = await tx.get(ref);
  if (!snap.exists) fail(404, 'PROPOSAL_NOT_FOUND');
  const p = snap.data();
  if (p.proposalRevision !== expectedRevision) fail(409, 'REVISION_CHANGED');
  if (!validId(p.organizationId) || !validId(p.songId) || !validId(p.targetGlobalSongId) ||
      p.kind !== 'published_song_update') fail(409, 'RELATED_VERSION_REQUIRED');
  if(!await organizationAllowsLibrarySharing(db,p.organizationId,tx))fail(409,'SHARING_NOT_AUTHORIZED');
  const sourceRef = db.collection('songs').doc(p.songId);
  const targetRef = db.collection('globalSongs').doc(p.targetGlobalSongId);
  const sourceSnap = await tx.get(sourceRef);
  const targetSnap = await tx.get(targetRef);
  const source = sourceSnap.exists ? sourceSnap.data() : null;
  const target = targetSnap.exists ? targetSnap.data() : null;
  if (!eligibleSource(source, p.organizationId, p.targetGlobalSongId) ||
      sourceRevisionFingerprint(source) !== p.sourceFingerprint) fail(409, 'REVISION_CHANGED');
  if (!target || target.status !== 'active' || isRightsRestricted(target) ||
      normalizePublishedRevision(target.revision) !== p.baseGlobalRevision) fail(409, 'GLOBAL_REVISION_CHANGED');
  return { ref, p, source, target, targetRef };
}

function rightsCurrent(p: any, source: any, target: any) {
  const r = p.rights;
  return p.status === 'authorized' && r?.status === 'authorized' && r.scope === 'global_publication' &&
    bases.has(r.basis) && validId(r.actorUid) && typeof r.evidenceRef === 'string' && r.evidenceRef.length > 0 &&
    r.sourceDigest === exactDigest(source) && r.targetDigest === sourceSnapshotDigest(target) &&
    (r.validUntil === null || (Number.isFinite(r.validUntil) && r.validUntil > Date.now()));
}

export function registerLibraryRevisionReview(app: any, db: any, admin: any, requireRole: any) {
  registerLibraryRevisionRestore(app, db, admin, requireRole);
  const route = (handler: (req: any, res: any) => Promise<any>) => async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (!db) fail(503, 'DB_UNAVAILABLE');
      return await handler(req, res);
    } catch (e) {
      if (e instanceof ReviewError) return res.status(e.status).json({ error: e.code });
      // Never log raw source content, rights evidence, or Firestore payloads.
      console.error('[LibraryRevisionReview] operation failed');
      return res.status(500).json({ error: 'REVISION_REVIEW_FAILED' });
    }
  };

  app.get('/api/curation/revision-proposals', requireRole, route(async (req, res) => {
    requireActor(req);
    const cursor = req.query.after;
    if (cursor !== undefined && !proposalId(cursor)) fail(400, 'INVALID_CURSOR');
    const status = req.query.status;
    if (status !== undefined && !statuses.has(status)) fail(400, 'INVALID_STATUS');
    const count = Math.max(1, Math.min(25, Math.floor(Number(req.query.limit) || 20)));
    let q = db.collection(QUEUE);
    if (status) q = q.where('status', '==', status);
    q = q.orderBy(admin.firestore.FieldPath.documentId()).limit(count + 1);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    const docs = snap.docs.slice(0, count);
    const targets = [...new Set<string>(docs.map((d: any) => d.data().targetGlobalSongId).filter(validId))];
    const loaded = await Promise.all(targets.map(id => db.collection('globalSongs').doc(id).get()));
    const lookup = new Map(loaded.filter((d: any) => d.exists).map((d: any) => [d.id, d.data()]));
    return res.json({
      proposals: docs.map((d: any) => projectRevisionRow(d.id, d.data(), lookup.get(d.data().targetGlobalSongId))),
      hasMore: snap.docs.length > count, nextCursor: docs.length ? docs[docs.length - 1].id : null,
      publicationEnabled: enabled() && roles.has(req.ecosystemContext.systemRole),
      canReject: roles.has(req.ecosystemContext.systemRole)
    });
  }));

  // Rebase an outstanding linked proposal, without moving content into the
  // queue or silently reusing an authorization for a different revision.
  app.post('/api/curation/revision-proposals/:id/reconcile', requireRole, route(async (req, res) => {
    const actorUid = requireActor(req, true);
    const id = req.params.id, proposalRevision = req.body?.proposalRevision;
    if (!proposalId(id) || !positiveRevision(proposalRevision)) fail(400, 'INVALID_REVISION');
    const ref = db.collection(QUEUE).doc(id);
    const result = await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail(404, 'PROPOSAL_NOT_FOUND');
      const p = snap.data();
      if (p.proposalRevision !== proposalRevision) fail(409, 'REVISION_CHANGED');
      if (!['awaiting_authorization','authorized','target_unavailable'].includes(p.status)) fail(409, 'INVALID_STATUS');
      if (p.kind !== 'published_song_update' || !validId(p.organizationId) || !validId(p.songId) ||
          !validId(p.targetGlobalSongId)) fail(409, 'RELATED_VERSION_REQUIRED');
      if(!await organizationAllowsLibrarySharing(db,p.organizationId,tx))fail(409,'SHARING_NOT_AUTHORIZED');
      const sourceSnap = await tx.get(db.collection('songs').doc(p.songId));
      const targetSnap = await tx.get(db.collection('globalSongs').doc(p.targetGlobalSongId));
      const source = sourceSnap.exists ? sourceSnap.data() : null;
      const target = targetSnap.exists ? targetSnap.data() : null;
      if (!eligibleSource(source, p.organizationId, p.targetGlobalSongId)) fail(409, 'REVISION_CHANGED');
      const active = target?.status === 'active';
      const changedFields = active ? changedContributionFields(target, source).sort() : [];
      const nextStatus = !active ? 'target_unavailable' : changedFields.length ? 'awaiting_authorization' : 'no_changes';
      const nextRevision = proposalRevision + 1;
      tx.update(ref, { status: nextStatus, sourceFingerprint: sourceRevisionFingerprint(source),
        baseGlobalRevision: active ? normalizePublishedRevision(target.revision) : null,
        changedFields, proposalRevision: nextRevision, rights: null, updatedAt: Date.now() });
      tx.set(db.collection('globalCurationAudit').doc(), { action: 'reconcile_revision_proposal', proposalId: id,
        actorUid, proposalRevision: nextRevision, timestamp: admin.firestore.FieldValue.serverTimestamp() });
      return { success: true, proposalRevision: nextRevision };
    });
    return res.json(result);
  }));

  app.post('/api/curation/revision-proposals/:id/reject', requireRole, route(async (req, res) => {
    const actorUid = requireActor(req, true);
    const id = req.params.id, revision = req.body?.proposalRevision;
    if (!proposalId(id) || !positiveRevision(revision)) fail(400, 'INVALID_REVISION');
    const ref = db.collection(QUEUE).doc(id);
    await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail(404, 'PROPOSAL_NOT_FOUND');
      const p = snap.data();
      if (p.proposalRevision !== revision) fail(409, 'REVISION_CHANGED');
      if (p.status === 'rejected') return;
      if (!['awaiting_authorization','authorized','target_unavailable'].includes(p.status)) fail(409, 'INVALID_STATUS');
      tx.update(ref, { status: 'rejected', rights: null, rejectedBy: actorUid, updatedAt: Date.now() });
      tx.set(db.collection('globalCurationAudit').doc(), { action: 'reject_revision_proposal', proposalId: id,
        proposalRevision: revision, actorUid, timestamp: admin.firestore.FieldValue.serverTimestamp() });
    });
    return res.json({ success: true });
  }));

  // Legal activation is fail-closed by default; a user-facing notice alone
  // is never treated as authorization. Evidence is reviewed externally by
  // an accountable global admin; this record does not certify a license.
  app.post('/api/curation/revision-proposals/:id/authorize', requireRole, route(async (req, res) => {
    const actorUid = requireActor(req, true);
    if (!enabled()) fail(503, 'RIGHTS_POLICY_NOT_ACTIVE');
    const id = req.params.id;
    const { proposalRevision, basis, evidenceRef, validUntil } = req.body || {};
    if (!proposalId(id) || !positiveRevision(proposalRevision) || !bases.has(basis) ||
        typeof evidenceRef !== 'string' || !/^[\w.:-]{3,200}$/.test(evidenceRef) ||
        (validUntil !== null && (!Number.isSafeInteger(validUntil) || validUntil <= Date.now()))) fail(400, 'INVALID_RIGHTS_EVIDENCE');
    await db.runTransaction(async (tx: any) => {
      const { ref, p, source, target } = await readLive(tx, db, id, proposalRevision);
      if (!['awaiting_authorization','authorized'].includes(p.status)) fail(409, 'INVALID_STATUS');
      buildRevisionCorrection(target, source);
      tx.update(ref, { status: 'authorized', updatedAt: Date.now(), rights: { status: 'authorized',
        scope: 'global_publication', basis, evidenceRef, validUntil, actorUid,
        sourceDigest: exactDigest(source), targetDigest: sourceSnapshotDigest(target), recordedAt: Date.now() } });
      tx.set(db.collection('globalCurationAudit').doc(), { action: 'authorize_revision_proposal',
        proposalId: id, proposalRevision, actorUid, basis, timestamp: admin.firestore.FieldValue.serverTimestamp() });
    });
    return res.json({ success: true });
  }));

  app.get('/api/curation/revision-proposals/:id/preview', requireRole, route(async (req, res) => {
    requireActor(req, true);
    if (!enabled()) fail(503, 'RIGHTS_POLICY_NOT_ACTIVE');
    const id = req.params.id, revision = Number(req.query.revision);
    if (!proposalId(id) || !positiveRevision(revision)) fail(400, 'INVALID_REVISION');
    const result = await db.runTransaction(async (tx: any) => {
      const { p, source, target } = await readLive(tx, db, id, revision);
      if (!rightsCurrent(p, source, target)) fail(409, 'RIGHTS_REVIEW_REQUIRED');
      const { diff, patch } = buildRevisionCorrection(target, source);
      return { changedFields: diff, before: publicSnapshot(target), after: publicSnapshot({ ...target, ...patch }),
        reviewDigest: exactDigest(source), targetDigest: sourceSnapshotDigest(target) };
    });
    return res.json(result);
  }));

  app.post('/api/curation/revision-proposals/:id/approve', requireRole, route(async (req, res) => {
    const actorUid = requireActor(req, true);
    if (!enabled()) fail(503, 'RIGHTS_POLICY_NOT_ACTIVE');
    const id = req.params.id;
    const { proposalRevision, reviewDigest, targetDigest } = req.body || {};
    if (!proposalId(id) || !positiveRevision(proposalRevision) || !proposalId(reviewDigest) || !proposalId(targetDigest)) fail(400, 'INVALID_REVISION');
    const result = await db.runTransaction(async (tx: any) => {
      const { ref, p, source, target, targetRef } = await readLive(tx, db, id, proposalRevision);
      if (!rightsCurrent(p, source, target) || reviewDigest !== exactDigest(source) ||
          targetDigest !== sourceSnapshotDigest(target)) fail(409, 'RIGHTS_REVIEW_REQUIRED');
      const { diff, patch } = buildRevisionCorrection(target, source);
      const updated = { ...target, ...patch };
      try { await assertNoRightsRestriction(db,tx,updated); } catch(err) { if(err instanceof Error && err.message==='RIGHTS_RESTRICTION_REVIEW_REQUIRED') fail(409,'RIGHTS_RESTRICTION_REVIEW_REQUIRED'); throw err; }
      if(p.rights.validUntil!==null) fail(409,'TIME_LIMITED_RIGHTS_REQUIRES_EXPIRY_ENFORCEMENT');
      const previousRevision = normalizePublishedRevision(target.revision);
      const revision = previousRevision + 1;
      const stamp = admin.firestore.FieldValue.serverTimestamp();
      let writeHistory: () => void;
      try { writeHistory = await prepareGlobalRevisionHistory(tx, targetRef, target, stamp); }
      catch (error) { if (error instanceof Error && error.message === 'HISTORY_CONFLICT') fail(409, 'HISTORY_CONFLICT'); throw error; }
      const identity = extractSongIdentity({ title: updated.title, artist: str(updated.artist), lyrics: str(updated.lyrics),
        chords: str(updated.chords), key: str(updated.key), chordsUrl: '', videoUrl: str(updated.videoUrl) });
      writeHistory();
      tx.update(targetRef, { ...patch, ...buildGlobalSongSearchFields(updated),
        normalizedLyrics: identity.normalizedLyrics, lyricsFingerprint: identity.lyricsFingerprint,
        contentFingerprint: identity.contentFingerprint, openingLyrics: identity.openingLyrics, chorusLyrics: identity.chorusLyrics,
        openingFingerprint: identity.openingFingerprint, chorusFingerprint: identity.chorusFingerprint,
        musicIdentity: ensureMusicIdentity(targetRef.id, updated), revision, updatedAt: stamp, updatedBy: actorUid });
      tx.update(ref, { status: 'approved', approvedBy: actorUid, approvedGlobalRevision: revision, updatedAt: Date.now() });
      tx.set(db.collection('globalCurationAudit').doc(), { action: 'approve_revision_proposal', proposalId: id,
        proposalRevision, globalSongId: targetRef.id, actorUid, previousRevision, revision, changedFields: diff, timestamp: stamp });
      return { success: true, revision };
    });
    return res.json(result);
  }));
}
