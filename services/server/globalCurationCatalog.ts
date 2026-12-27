import {publicationRightsRequired,parsePublicationAttestation} from './libraryPublicationAttestation.js';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { assertNoRightsRestriction } from './libraryRightsGuard.js';
import { relationReviewToken } from './libraryWorkRelations.js';
import { parseCatalogEdit, assertCatalogEditable, parseCatalogMetadata } from './libraryCatalogEditPolicy.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';
import { prepareGlobalRevisionHistory } from './libraryRevisionHistory.js';
import { ensureMusicIdentity, normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { changedPublishedFields } from '../../utils/songDiscovery/revisionComparison.js';
import { createHash } from 'node:crypto';
import { buildGlobalSongSearchFields } from '../../utils/searchEngine.js';
import { extractSongIdentity } from '../../utils/songDiscovery/identityGenerator.js';

const hash = (input: string) => createHash('sha256').update(input).digest('hex');
const isId = (value: unknown) => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const iso = (value: any) => value?.toDate ? value.toDate().toISOString()
  : (typeof value === 'string' ? value : null);

export function registerGlobalCurationCatalog(app: any, db: any, admin: any, requireRole: any) {
  // The canonical MillionsNest global role middleware gates every endpoint,
  // regardless of which organization the curator currently has selected.
  app.get('/api/curation/global-songs', requireRole, async (req: any, res: any) => {
    try {
      if (!db) return res.status(503).json({ error: 'DB_UNAVAILABLE' });
      const limit = Math.max(1, Math.min(25, Number(req.query.limit) || 25));
      const cursor = req.query.after;
      if (cursor !== undefined && !isId(cursor)) return res.status(400).json({ error: 'INVALID_CURSOR' });
      let q = db.collection('globalSongs').where('status', '==', 'active')
        .orderBy(admin.firestore.FieldPath.documentId()).limit(limit + 1);
      if (cursor) q = q.startAfter(cursor);
      const snap = await q.get();
      const docs = snap.docs.slice(0, limit);
      const originRecords=await Promise.all(docs.map((d:any)=>db.collection('globalLibraryContributionOrigins').doc(d.id).get()));
      const origins=new Map(docs.map((d:any,index:number)=>[d.id,originRecords[index].exists?originRecords[index].data():d.data().contribution||{}]));
      const orgIds = [...new Set(docs.map((d: any) => (origins.get(d.id) as any)?.organizationId).filter(isId))] as string[];
      const orgDocs = await Promise.all(orgIds.map((id: string) => db.collection('organizations').doc(id).get()));
      const names = new Map(orgDocs.filter((d: any) => d.exists).map((d: any) => [d.id, d.data().name || d.id]));
      const rows = docs.map((doc: any) => {
        const data = doc.data();
        const origin:any = origins.get(doc.id) || {};
        return {
          id: doc.id, title: data.title || '', artist: data.artist || '',
          key: data.key || 'C', bpm: data.bpm ?? null, revision: normalizePublishedRevision(data.revision),
          lyrics: data.lyrics || '', chords: data.chords || '',
          language: data.language || 'unknown', workId: data.musicIdentity?.workId || null,
          identityResolution: data.musicIdentity?.resolution || 'provisional', relationToken: relationReviewToken(doc.id,data),
          organizationId: origin.organizationId || '',
          organizationName: names.get(origin.organizationId) || origin.organizationId || '',
          addedBy: origin.userName || '', addedByUid: origin.userId || '',
          publicationMethod: data.publicationMethod || 'historical',
          addedAt: iso(data.createdAt), updatedAt: iso(data.updatedAt)
        };
      });
      return res.json({ songs: rows, hasMore: snap.docs.length > limit,
        nextCursor: docs.length ? docs[docs.length - 1].id : null });
    } catch (err) {
      console.error('[CurationCatalog] list failed', err);
      return res.status(500).json({ error: 'GLOBAL_SONG_LIST_FAILED' });
    }
  });

  app.patch('/api/curation/global-songs/:id', requireRole, async (req: any, res: any) => {
    try {
      if (!db) return res.status(503).json({ error: 'DB_UNAVAILABLE' });
      if (!isId(req.params.id)) return res.status(400).json({ error: 'INVALID_ID' });
      if (!VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({error:'FORBIDDEN'});
      let parsed;
      try { parsed = parseCatalogEdit(req.body); }
      catch (err: any) { return res.status(400).json({error:err.message}); }
      const { expectedRevision, body: rawBody } = parsed;
      const { freshnessStatus, ...body } = rawBody;
      const ref = db.collection('globalSongs').doc(req.params.id);
      const actorUid = req.ecosystemContext?.uid;
      if (!actorUid) return res.status(403).json({ error: 'FORBIDDEN' });
      await db.runTransaction(async (tx: any) => {
        const oldSnap = await tx.get(ref);
        const prior = oldSnap.exists ? oldSnap.data() : null;
        assertCatalogEditable(prior, expectedRevision);
        const updated = { ...prior, ...body };
        if (!updated.title?.trim()) throw new Error('MISSING_TITLE');
        await assertNoRightsRestriction(db,tx,updated);
        const identity = extractSongIdentity({
          title: updated.title, artist: updated.artist || '', lyrics: updated.lyrics || '',
          chords: updated.chords || '', key: updated.key || 'C',
          chordsUrl: '', videoUrl: ''
        });
        const titleMatches = await tx.get(db.collection('globalSongs')
          .where('normalizedTitle', '==', identity.normalizedTitle));
        for (const other of titleMatches.docs) {
          if (other.id === ref.id || other.data().status !== 'active') continue;
          const artists = other.data().normalizedArtists ||
            (other.data().normalizedArtist ? [other.data().normalizedArtist] : []);
          if (artists.length && identity.normalizedArtists.length &&
            artists.some((artist: string) => identity.normalizedArtists.includes(artist))) {
            throw new Error('DUPLICATE_GLOBAL_SONG');
          }
        }
        const uniqueKey = db.collection('globalSongUniqueKeys').doc(hash(identity.normalizedTitle +
          '|' + identity.normalizedArtists.join('|')));
        const keySnap = await tx.get(uniqueKey);
        if (keySnap.exists && keySnap.data().globalSongId !== ref.id)
          throw new Error('DUPLICATE_GLOBAL_SONG');
        const previousArtistNames = prior.normalizedArtists ||
          (prior.normalizedArtist ? [prior.normalizedArtist] : []);
        const oldUniqueKey = db.collection('globalSongUniqueKeys').doc(hash(
          String(prior.normalizedTitle || '') + '|' + previousArtistNames.join('|')));
        const oldUniqueSnap = oldUniqueKey.id !== uniqueKey.id ? await tx.get(oldUniqueKey) : null;
        const changedFields = changedPublishedFields(prior, updated);
        // Fresh authorization for edited content. Metadata-only edits do not
        // constitute a rights grant or remove a prior restriction.
        const substantive = changedFields.some(field=>!['language','bpm'].includes(field));
        const rights = substantive && (publicationRightsRequired() || parsed.rights !== undefined)
          ? parsePublicationAttestation(parsed.rights) : null;
        const previousRevision = normalizePublishedRevision(prior.revision);
        const revision = previousRevision + (changedFields.length ? 1 : 0);
        const writeHistory = changedFields.length ? await prepareGlobalRevisionHistory(tx, ref, prior, admin.firestore.FieldValue.serverTimestamp()) : () => {};
        const patch = {
          ...body,
          ...(rights?{rightsStatus:'authorized',rightsValidUntil:null}:{}),
          ...(['chords','key','originalKey'].some(field=>prior[field]!==updated[field])?{chordContentKey:null}:{}),
          ...(freshnessStatus !== undefined ? { freshness: { ...(prior.freshness || {}), status: freshnessStatus, source: 'manual', manualResetAt: new Date().toISOString() } } : {}),
          musicIdentity: ensureMusicIdentity(ref.id, updated),
          revision,
          ...buildGlobalSongSearchFields(updated),
          normalizedTitle: identity.normalizedTitle,
          normalizedArtist: identity.normalizedArtists[0] || '',
          normalizedArtists: identity.normalizedArtists,
          normalizedLyrics: identity.normalizedLyrics,
          lyricsFingerprint: identity.lyricsFingerprint,
          contentFingerprint: identity.contentFingerprint,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: actorUid
        };
        const logRef = db.collection('globalCurationAudit').doc();
        writeHistory();
        tx.update(ref, patch);
        if(rights) tx.set(db.collection('globalLibraryRightsGrants').doc(ref.id).collection('revisions').doc(String(revision)),{
          ...rights,globalSongId:ref.id,actorUid,previousRevision,revision,
          sourceDigest:sourceSnapshotDigest(prior),publishedDigest:sourceSnapshotDigest(updated),
          createdAt:admin.firestore.FieldValue.serverTimestamp()
        });
        tx.set(uniqueKey, { globalSongId: ref.id, updatedBy: actorUid,
          updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        if (oldUniqueSnap?.exists && oldUniqueSnap.data()?.globalSongId === ref.id) {
          // Release only this document's former identity when editing title/artist.
          tx.delete(oldUniqueKey);
        }
        tx.set(logRef, { action: 'edit_global_song', songId: ref.id, actorUid,
          fields: Object.keys(rawBody), changedFields, previousRevision, revision,
          timestamp: admin.firestore.FieldValue.serverTimestamp() });
      });
      return res.json({ success: true });
    } catch (err: any) {
      if (['SONG_NOT_EDITABLE', 'DUPLICATE_GLOBAL_SONG', 'MISSING_TITLE', 'HISTORY_CONFLICT', 'GLOBAL_REVISION_CHANGED', 'RIGHTS_RESTRICTION_REVIEW_REQUIRED','PUBLICATION_RIGHTS_REQUIRED'].includes(err?.message))
        return res.status(409).json({ error: err.message });
      console.error('[CurationCatalog] update failed', err);
      return res.status(500).json({ error: 'GLOBAL_SONG_UPDATE_FAILED' });
    }
  });

  // Bounded metadata batches, authorized and audited. Language here means
  // correction of a label, not creation of a translated lyric.
  app.post('/api/curation/global-songs/bulk-metadata', requireRole, async (req: any, res: any) => {
    if (!db) return res.status(503).json({error:'DB_UNAVAILABLE'});
    const actorUid = req.ecosystemContext?.uid;
    if (!actorUid || !VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({error:'FORBIDDEN'});
    let request;
    try { request = parseCatalogMetadata(req.body); }
    catch (err: any) { return res.status(400).json({error:err.message}); }
    try {
      const {ids,language,freshnessStatus} = request;
      const count = await db.runTransaction(async (tx: any) => {
        const refs = ids.map(id => db.collection('globalSongs').doc(id));
        const snaps = await Promise.all(refs.map(ref => tx.get(ref)));
        const prepared = await Promise.all(refs.map(async (ref,index) => {
          const prior = snaps[index].exists ? snaps[index].data() : null;
          const previousRevision = normalizePublishedRevision(prior?.revision);
          assertCatalogEditable(prior,previousRevision);
          const changed = language !== undefined && prior.language !== language;
          const stamp = admin.firestore.FieldValue.serverTimestamp();
          const writeHistory = changed ? await prepareGlobalRevisionHistory(tx,ref,prior,stamp) : () => {};
          return {ref,prior,previousRevision,changed,stamp,writeHistory};
        }));
        for (const item of prepared) {
          item.writeHistory();
          const patch = language !== undefined ? {language, ...buildGlobalSongSearchFields({...item.prior,language}), revision:item.previousRevision + (item.changed ? 1 : 0), musicIdentity:ensureMusicIdentity(item.ref.id,item.prior)} : {freshness:{...(item.prior.freshness || {}),status:freshnessStatus,source:'manual',manualResetAt:new Date().toISOString()}};
          tx.update(item.ref,{...patch,updatedAt:item.stamp,updatedBy:actorUid});
          tx.set(db.collection('globalCurationAudit').doc(),{action:'edit_global_song_metadata',songId:item.ref.id,actorUid,fields:[language !== undefined ? 'language' : 'freshness'],previousRevision:item.previousRevision,revision:item.previousRevision+(item.changed?1:0),timestamp:item.stamp});
        }
        return prepared.length;
      });
      return res.json({success:true,updatedCount:count});
    } catch (err: any) {
      if (['HISTORY_CONFLICT','SONG_NOT_EDITABLE'].includes(err?.message)) return res.status(409).json({error:err.message});
      return res.status(500).json({error:'GLOBAL_SONG_UPDATE_FAILED'});
    }
  });

  // Soft archive only. Never delete the customer's tenant-scoped repertoire,
  // existing published scales, or other organizations' copies.
  app.post('/api/curation/global-songs/bulk-archive', requireRole, async (req: any, res: any) => {
    if (!db) return res.status(503).json({ error: 'DB_UNAVAILABLE' });
    if (!VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({ error: 'FORBIDDEN' });
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 25 ||
        ids.some(id => !isId(id)) || new Set(ids).size !== ids.length)
      return res.status(400).json({ error: 'INVALID_SELECTION' });
    const actorUid = req.ecosystemContext?.uid;
    if (!actorUid) return res.status(403).json({ error: 'FORBIDDEN' });
    const results = [];
    for (const id of ids) {
      try {
        const ref = db.collection('globalSongs').doc(id);
        const action = await db.runTransaction(async (tx: any) => {
          const snap = await tx.get(ref);
          if (!snap.exists || snap.data().status !== 'active') return 'already_inactive';
          const logRef = db.collection('globalCurationAudit').doc();
          tx.update(ref, { status: 'archived', archivedBy: actorUid,
            archivedAt: admin.firestore.FieldValue.serverTimestamp() });
          tx.set(logRef, { action: 'archive_global_song', songId: id, actorUid,
            timestamp: admin.firestore.FieldValue.serverTimestamp() });
          return 'archived';
        });
        results.push({ id, status: action });
      } catch {
        results.push({ id, status: 'failed' });
      }
    }
    return res.json({ results });
  });
}
