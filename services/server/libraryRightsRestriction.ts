import { createHash } from 'node:crypto';
import { normalizePublishedRevision, ensureMusicIdentity } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { prepareGlobalRevisionHistory } from './libraryRevisionHistory.js';
import { RIGHTS_BLOCK_COLLECTION, rightsRestrictionKeys } from './libraryRightsGuard.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';

const id=(v:unknown):v is string=>typeof v==='string'&&/^[\w-]{1,128}$/.test(v);
const str=(v:unknown)=>typeof v==='string'?v:'';
const reasons=new Set(['rights_holder_request','license_expired','rights_review']);
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');

/** Replace rather than merge: no unknown content fields survive in the public record. */
export function restrictedCatalogRecord(songId:string,prior:any,caseId:string,stamp:any) {
  const identity=ensureMusicIdentity(songId,prior);
  const musicIdentity={schemaVersion:identity.schemaVersion,workId:identity.workId,lyricsId:identity.lyricsId,versionId:identity.versionId,arrangementId:identity.arrangementId,resolution:identity.resolution};
  return {title:str(prior.title),artist:str(prior.artist),normalizedTitle:str(prior.normalizedTitle),
    normalizedArtist:str(prior.normalizedArtist),language:str(prior.language)||'unknown',
    status:'archived',rightsStatus:'restricted',rightsCaseId:caseId,
    musicIdentity,revision:normalizePublishedRevision(prior.revision)+1,
    hasLyrics:false,hasChords:false,isComplete:false,
    importCount:typeof prior.importCount==='number'&&Number.isFinite(prior.importCount)?prior.importCount:0,
    createdAt:prior.createdAt??stamp,updatedAt:stamp};
}

export function registerLibraryRightsRestriction(app:any,db:any,admin:any,requireRole:any) {
  app.post('/api/curation/global-songs/:id/restrict-rights',requireRole,async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actor=req.ecosystemContext;
    if(!id(actor?.uid)||!VALID_ECOSYSTEM_ROLES.includes(actor?.systemRole))return res.status(403).json({error:'FORBIDDEN'});
    if(!db)return res.status(503).json({error:'DB_UNAVAILABLE'});
    const songId=req.params.id,{expectedRevision,reason,evidenceRef}=req.body||{};
    if(!id(songId)||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||!reasons.has(reason)||
       typeof evidenceRef!=='string'||!(/^[\w.:-]{3,200}$/).test(evidenceRef))
      return res.status(400).json({error:'INVALID_RIGHTS_CASE'});
    // Evidence itself must be independently verified by the administrator.
    // Only an internal case reference is accepted, never complaint text or personal data.
    const caseId=hash(JSON.stringify([songId,reason,evidenceRef]));
    try{
      const result=await db.runTransaction(async(tx:any)=>{
        const ref=db.collection('globalSongs').doc(songId);
        const caseRef=db.collection('globalLibraryRightsCases').doc(caseId);
        const [snap,existingCase]=await Promise.all([tx.get(ref),tx.get(caseRef)]);
        if(!snap.exists)throw new Error('SONG_NOT_FOUND');
        const prior=snap.data();
        if(prior.rightsStatus==='restricted'||prior.rightsStatus==='removed'){
          if(prior.rightsCaseId===caseId&&existingCase.exists)return {success:true,alreadyRestricted:true,caseId};
          throw new Error('RIGHTS_CASE_ALREADY_OPEN');
        }
        if(existingCase.exists||normalizePublishedRevision(prior.revision)!==expectedRevision)throw new Error('GLOBAL_REVISION_CHANGED');
        if(!['active','archived','draft'].includes(prior.status))throw new Error('SONG_NOT_EDITABLE');
        const stamp=admin.firestore.FieldValue.serverTimestamp();
        const keys=rightsRestrictionKeys(prior);
        const writeHistory=await prepareGlobalRevisionHistory(tx,ref,prior,stamp);
        const blockRefs=keys.map(key=>db.collection(RIGHTS_BLOCK_COLLECTION).doc(key));
        const blockSnaps=await Promise.all(blockRefs.map(block=>tx.get(block)));
        writeHistory();
        tx.set(ref,restrictedCatalogRecord(songId,prior,caseId,stamp));
        tx.create(caseRef,{songId,caseId,reason,evidenceRef,actorUid:actor.uid,status:'restricted',
          sourceDigest:sourceSnapshotDigest(prior),previousRevision:expectedRevision,revision:expectedRevision+1,
          blockKeys:keys,createdAt:stamp});
        blockRefs.forEach((block,index)=>{
          if(!blockSnaps[index].exists)tx.create(block,{status:'blocked',firstCaseId:caseId,createdAt:stamp});
        });
        tx.set(db.collection('globalCurationAudit').doc(),{action:'restrict_global_song_rights',songId,caseId,
          actorUid:actor.uid,reason,previousRevision:expectedRevision,revision:expectedRevision+1,timestamp:stamp});
        return {success:true,caseId,revision:expectedRevision+1};
      });
      return res.json(result);
    }catch(err:any){
      if(err?.message==='SONG_NOT_FOUND')return res.status(404).json({error:'SONG_NOT_FOUND'});
      if(['RIGHTS_CASE_ALREADY_OPEN','GLOBAL_REVISION_CHANGED','SONG_NOT_EDITABLE','HISTORY_CONFLICT'].includes(err?.message))
        return res.status(409).json({error:err.message});
      return res.status(500).json({error:'RIGHTS_RESTRICTION_FAILED'});
    }
  });
}
