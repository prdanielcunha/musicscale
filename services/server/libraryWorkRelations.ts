import { createHash } from 'node:crypto';
import { ensureMusicIdentity, normalizePublishedRevision, type MusicIdentity } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { diagnoseIdentity } from './libraryIdentityMigrationDiagnostic.js';
import { assertCatalogEditable } from './libraryCatalogEditPolicy.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';

const id = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,128}$/.test(v);
const token = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const kinds = new Set(['translation','interpretation','arrangement','same_work']);
type RelationKind = 'translation' | 'interpretation' | 'arrangement' | 'same_work';

export function relationReviewToken(songId: string, data: any) {
  const i = data.musicIdentity;
  return createHash('sha256').update(JSON.stringify([1,songId,sourceSnapshotDigest(data),
    normalizePublishedRevision(data.revision),i?.schemaVersion ?? null,i?.workId ?? null,i?.lyricsId ?? null,
    i?.versionId ?? null,i?.arrangementId ?? null,i?.resolution ?? null])).digest('hex');
}

/** Only an unresolved singleton root may be attached. Never merge verified works or children. */
export function planWorkRelation(sourceId: string, source: any, targetId: string, target: any, kind: RelationKind) {
  if (!id(sourceId) || !id(targetId) || sourceId === targetId || !kinds.has(kind)) throw new Error('INVALID_RELATION');
  assertCatalogEditable(source,normalizePublishedRevision(source?.revision));
  assertCatalogEditable(target,normalizePublishedRevision(target?.revision));
  if (diagnoseIdentity(source) === 'manual_review' || diagnoseIdentity(target) === 'manual_review') throw new Error('IDENTITY_REVIEW_REQUIRED');
  const a = ensureMusicIdentity(sourceId,source);
  const b = ensureMusicIdentity(targetId,target);
  if (a.workId === b.workId) throw new Error('ALREADY_RELATED');
  if (a.resolution !== 'provisional' || a.workId !== 'work_'+sourceId ||
      (b.resolution === 'provisional' && b.workId !== 'work_'+targetId)) throw new Error('VERIFIED_WORK_MERGE_REQUIRED');
  if (kind === 'translation' && (!a.lyricsId || !b.lyricsId)) throw new Error('LYRICS_REQUIRED');
  // Language alone is not evidence of a translation; a human decides.
  const sourceIdentity: MusicIdentity = {...a,workId:b.workId,resolution:'verified'};
  const targetIdentity: MusicIdentity = {...b,resolution:'verified'};
  return {sourceIdentity,targetIdentity,previousWorkId:a.workId,kind};
}

export function registerLibraryWorkRelations(app:any,db:any,admin:any,requireRole:any) {
  app.post('/api/curation/work-relations',requireRole,async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actorUid=req.ecosystemContext?.uid;
    if (!actorUid || !VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({error:'FORBIDDEN'});
    if (!db) return res.status(503).json({error:'DB_UNAVAILABLE'});
    const {sourceId,targetId,kind,sourceToken,targetToken}=req.body || {};
    if (!id(sourceId) || !id(targetId) || sourceId===targetId || !kinds.has(kind) || !token(sourceToken) || !token(targetToken))
      return res.status(400).json({error:'INVALID_RELATION'});
    try {
      const result=await db.runTransaction(async(tx:any)=>{
        const sourceRef=db.collection('globalSongs').doc(sourceId),targetRef=db.collection('globalSongs').doc(targetId);
        const [a,b]=await Promise.all([tx.get(sourceRef),tx.get(targetRef)]);
        if (!a.exists || !b.exists) throw new Error('SONG_NOT_EDITABLE');
        const source=a.data(),target=b.data();
        if (relationReviewToken(sourceId,source)!==sourceToken || relationReviewToken(targetId,target)!==targetToken)
          throw new Error('RELATION_REVIEW_CHANGED');
        const plan=planWorkRelation(sourceId,source,targetId,target,kind);
        const members=await tx.get(db.collection('globalSongs').where('musicIdentity.workId','==',plan.previousWorkId).limit(2));
        if (members.docs.some((doc:any)=>doc.id!==sourceId)) throw new Error('VERIFIED_WORK_MERGE_REQUIRED');
        const aliasRef=db.collection('globalLibraryWorkAliases').doc(plan.previousWorkId);
        const alias=await tx.get(aliasRef);
        if (alias.exists) throw new Error('WORK_ALIAS_CONFLICT');
        const stamp=admin.firestore.FieldValue.serverTimestamp();
        tx.update(sourceRef,{musicIdentity:plan.sourceIdentity,revision:normalizePublishedRevision(source.revision)});
        tx.update(targetRef,{musicIdentity:plan.targetIdentity,revision:normalizePublishedRevision(target.revision)});
        tx.create(aliasRef,{fromWorkId:plan.previousWorkId,toWorkId:plan.targetIdentity.workId,sourceId,targetId,actorUid,createdAt:stamp});
        tx.set(db.collection('globalCurationAudit').doc(),{action:'relate_global_works',sourceId,targetId,kind,actorUid,
          previousWorkId:plan.previousWorkId,workId:plan.targetIdentity.workId,timestamp:stamp});
        return {success:true,workId:plan.targetIdentity.workId};
      });
      return res.json(result);
    } catch(err:any) {
      if (['SONG_NOT_EDITABLE','RELATION_REVIEW_CHANGED','IDENTITY_REVIEW_REQUIRED','ALREADY_RELATED','VERIFIED_WORK_MERGE_REQUIRED','LYRICS_REQUIRED','WORK_ALIAS_CONFLICT'].includes(err?.message))
        return res.status(409).json({error:err.message});
      return res.status(500).json({error:'RELATION_FAILED'});
    }
  });
}
