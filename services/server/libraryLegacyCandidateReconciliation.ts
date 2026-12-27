import {createHash} from 'node:crypto';
import {VALID_ECOSYSTEM_ROLES} from './ecosystemAuth.js';
import {organizationAllowsLibrarySharing,validSharingId} from '../../utils/songDiscovery/librarySharingPolicy.js';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import {buildSanitizedSnapshot} from '../../utils/songDiscovery/snapshotSanitizer.js';

export function legacyOccurrenceDigest(occurrence:any,source:any){
  if(!source||!occurrence?.snapshot||source.organizationId!==occurrence.source?.organizationId||
    source.archived||source.deleted||source.isDraft||source.originGlobalSongId||
    source.sourceType==='medley')throw Error('SOURCE_UNAVAILABLE');
  // This is not a reconstruction: only a byte-equivalent sanitized musical
  // snapshot may be reconciled. Changed or incomplete origins need manual review.
  const expected=sourceSnapshotDigest({...buildSanitizedSnapshot(source)});
  if(expected!==sourceSnapshotDigest(occurrence.snapshot))throw Error('SOURCE_REVISION_CHANGED');
  const digest=sourceSnapshotDigest(source);
  if(occurrence.discovery?.sourceSnapshotDigest&&occurrence.discovery.sourceSnapshotDigest!==digest)
    throw Error('SOURCE_REVISION_CHANGED');
  return digest;
}

export function registerLibraryLegacyCandidateReconciliation(app:any,db:any,admin:any,requireRole:any){
  const operation=(apply:boolean)=>async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actor=req.ecosystemContext;
    if(!validSharingId(actor?.uid)||!actor.hasCurationAccess||!VALID_ECOSYSTEM_ROLES.includes(actor.systemRole))
      return res.status(403).json({error:'FORBIDDEN'});
    if(!db)return res.status(503).json({error:'DB_UNAVAILABLE'});
    if(!validSharingId(req.params.id))return res.status(400).json({error:'INVALID_ID'});
    if(apply&&(!/^[a-f0-9]{64}$/.test(req.body?.planToken||'')))return res.status(400).json({error:'INVALID_PLAN'});
    try{
      const result=await db.runTransaction(async(tx:any)=>{
        const candidateRef=db.collection('globalLibraryCandidates').doc(req.params.id);
        const [c,occurrences]=await Promise.all([tx.get(candidateRef),tx.get(candidateRef.collection('occurrences').limit(101))]);
        if(!c.exists||!['pending_review','likely_unique'].includes(c.data().status)||c.data().isolatedRefreshedCandidate||
          !occurrences.docs.length||occurrences.docs.length>100)throw Error('RECONCILIATION_MANUAL_REVIEW');
        const rows=[];
        const consent=new Map<string,boolean>();
        for(const doc of occurrences.docs){
          const occ=doc.data(),org=occ.source?.organizationId,id=occ.source?.songId;
          if(!validSharingId(org)||!validSharingId(id))throw Error('RECONCILIATION_MANUAL_REVIEW');
          if(!consent.has(org))consent.set(org,await organizationAllowsLibrarySharing(db,org,tx));
          if(!consent.get(org))throw Error('SHARING_NOT_AUTHORIZED');
          const source=await tx.get(db.collection('songs').doc(id));
          const digest=legacyOccurrenceDigest(occ,source.exists?source.data():null);
          rows.push({ref:doc.ref,id:doc.id,digest,previous:occ.discovery?.sourceSnapshotDigest||null});
        }
        const token=createHash('sha256').update(JSON.stringify([req.params.id,rows.map(r=>[r.id,r.digest,r.previous])])).digest('hex');
        const pending=rows.filter(r=>!r.previous);
        if(!apply)return {planToken:token,eligible:pending.length};
        if(!pending.length)return {success:true,reconciled:0};
        if(req.body.planToken!==token)throw Error('MIGRATION_PLAN_CHANGED');
        for(const row of pending)tx.update(row.ref,{'discovery.sourceSnapshotDigest':row.digest});
        tx.set(candidateRef.collection('reviewLogs').doc(),{eventType:'source_reconciled',actorType:'admin',actorId:actor.uid,
          schemaVersion:1,timestamp:admin.firestore.FieldValue.serverTimestamp(),metadata:{occurrences:pending.length}});
        return {success:true,reconciled:pending.length};
      });
      return res.json(result);
    }catch(e:any){
      const safe=['RECONCILIATION_MANUAL_REVIEW','SOURCE_UNAVAILABLE','SOURCE_REVISION_CHANGED','SHARING_NOT_AUTHORIZED','MIGRATION_PLAN_CHANGED'].includes(e?.message);
      return res.status(safe?409:503).json({error:safe?e.message:'RECONCILIATION_FAILED'});
    }
  };
  app.get('/api/curation/candidates/:id/reconcile-legacy',requireRole,operation(false));
  app.post('/api/curation/candidates/:id/reconcile-legacy',requireRole,operation(true));
}
