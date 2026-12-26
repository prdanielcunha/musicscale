import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
import { planPendingCandidateRefresh } from '../../utils/songDiscovery/pendingCandidateRefresh.js';
import { sourceRevisionFingerprint } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';

const id=(v:unknown):v is string=>typeof v==='string'&&/^[\w-]{1,200}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const bases=new Set(['license','public_domain','owned_work','rights_holder_permission']);
const positive=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export function registerPendingCandidateRefresh(app:any,db:any,admin:any,requireRole:any) {
  // Returns metadata only before the administrator records permission for the revision.
  const route=(fn:any)=>async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actor=req.ecosystemContext;
    if(!id(actor?.uid)||!VALID_ECOSYSTEM_ROLES.includes(actor?.systemRole))return res.status(403).json({error:'FORBIDDEN'});
    if(!db)return res.status(503).json({error:'DB_UNAVAILABLE'});
    if(process.env.MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED!=='true')return res.status(503).json({error:'RIGHTS_POLICY_NOT_ACTIVE'});
    try{return await fn(req,res,actor);}catch(err:any){
      if(['SINGLETON_REVIEW_REQUIRED','REVISION_CHANGED','SOURCE_UNAVAILABLE','NO_CHANGES','INVALID_CONTENT','MATCH_RECONCILIATION_REQUIRED','SHARING_NOT_AUTHORIZED'].includes(err?.message))
        return res.status(409).json({error:err.message});
      return res.status(500).json({error:'SOURCE_REFRESH_FAILED'});
    }
  };
  async function load(tx:any,candidateId:string,occurrenceId:string,expectedDigest:string) {
    const ref=db.collection('globalLibraryCandidates').doc(candidateId);
    const occurrenceRef=ref.collection('occurrences').doc(occurrenceId);
    const [c,o,all]=await Promise.all([tx.get(ref),tx.get(occurrenceRef),tx.get(ref.collection('occurrences').limit(2))]);
    if(!c.exists||!o.exists||all.docs.length!==1||all.docs[0].id!==occurrenceId)throw new Error('SINGLETON_REVIEW_REQUIRED');
    const candidate=c.data(),occurrence=o.data();
    if(!id(occurrence.source?.organizationId)||!id(occurrence.source?.songId))throw new Error('SOURCE_UNAVAILABLE');
    if(!await organizationAllowsLibrarySharing(db,occurrence.source.organizationId,tx))throw Error('SHARING_NOT_AUTHORIZED');
    const sourceSnap=await tx.get(db.collection('songs').doc(occurrence.source.songId));
    const source=sourceSnap.exists?sourceSnap.data():null;
    const plan=planPendingCandidateRefresh(candidate,occurrence,source,expectedDigest);
    const proposalRef=db.collection('globalLibraryRevisionProposals').doc(plan.queueId);
    const p=await tx.get(proposalRef),proposal=p.exists?p.data():null;
    if(!proposal||proposal.kind!=='pending_candidate_edit'||proposal.status!=='awaiting_authorization'||
       proposal.organizationId!==occurrence.source.organizationId||proposal.songId!==occurrence.source.songId||
       proposal.sourceFingerprint!==sourceRevisionFingerprint(source)||!positive(proposal.proposalRevision))throw new Error('REVISION_CHANGED');
    return {ref,occurrenceRef,candidate,occurrence,plan,proposal,proposalRef};
  }
  app.get('/api/curation/candidates/:id/refresh-source',requireRole,route(async(req:any,res:any)=>{
    const candidateId=req.params.id,{occurrenceId,expectedDigest}=req.query;
    if(!id(candidateId)||!id(occurrenceId)||!digest(expectedDigest))return res.status(400).json({error:'INVALID_REVISION'});
    const result=await db.runTransaction(async(tx:any)=>{
      const {plan,proposal}=await load(tx,candidateId,occurrenceId,expectedDigest);
      return {sourceDigest:plan.digest,proposalRevision:proposal.proposalRevision};
    });
    return res.json(result);
  }));
  app.post('/api/curation/candidates/:id/refresh-source',requireRole,route(async(req:any,res:any,actor:any)=>{
    const candidateId=req.params.id;
    const {occurrenceId,expectedDigest,sourceDigest,proposalRevision,basis,evidenceRef,validUntil}=req.body||{};
    if(!id(candidateId)||!id(occurrenceId)||!digest(expectedDigest)||!digest(sourceDigest)||!positive(proposalRevision)||!bases.has(basis)||
       typeof evidenceRef!=='string'||!(/^[\w.:-]{3,200}$/).test(evidenceRef)||
       (validUntil!==null&&(!Number.isSafeInteger(validUntil)||validUntil<=Date.now())))return res.status(400).json({error:'INVALID_RIGHTS_EVIDENCE'});
    const result=await db.runTransaction(async(tx:any)=>{
      const {ref,occurrenceRef,candidate,occurrence,plan,proposal,proposalRef}=await load(tx,candidateId,occurrenceId,expectedDigest);
      if(plan.digest!==sourceDigest||proposal.proposalRevision!==proposalRevision)throw new Error('REVISION_CHANGED');
      const oldMatches=await tx.get(ref.collection('matches').limit(51));
      if(oldMatches.docs.length>50)throw new Error('MATCH_RECONCILIATION_REQUIRED');
      const title=await tx.get(db.collection('globalSongs').where('normalizedTitle','==',plan.identity.normalizedTitle).limit(51));
      const lyrics=plan.identity.lyricsFingerprint?await tx.get(db.collection('globalSongs').where('lyricsFingerprint','==',plan.identity.lyricsFingerprint).limit(51)):null;
      const similar=await tx.get(db.collection('globalLibraryCandidates').where('canonicalIdentity.normalizedTitle','==',plan.identity.normalizedTitle).limit(51));
      const limited=[title,lyrics,similar].some(q=>q&&q.docs.length>50);
      const other=similar.docs.some((d:any)=>d.id!==candidateId&&d.data().status==='pending_review');
      const classification=limited?'insufficient_data':title.docs.length||lyrics?.docs.length||other?'possible_duplicate':'likely_unique';
      const now=Date.now(),candidateRevision=(Number.isSafeInteger(candidate.sourceRefreshRevision)?candidate.sourceRefreshRevision:0)+1;
      const processing={algorithmVersion:'2.1-refresh',classification,overallScore:0,reasonCodes:[],warningCodes:limited?['SEARCH_LIMITED_NO_GLOBAL_MATCH']:[]};
      tx.update(ref,{title:plan.snapshot.title,artist:plan.snapshot.artist,normalizedTitle:plan.identity.normalizedTitle,snapshot:plan.snapshot,
        canonicalIdentity:plan.identity,classification,analysisSummary:{...processing,possibleMatchCount:title.docs.length+(lyrics?.docs.length||0)},
        sourceRefreshRevision:candidateRevision,refreshProposalId:plan.queueId,isolatedRefreshedCandidate:true,updatedAt:now});
      tx.update(occurrenceRef,{snapshot:plan.snapshot,normalizedIdentity:plan.identity,
        discovery:{...occurrence.discovery,sourceContentFingerprint:plan.identity.contentFingerprint,sourceSnapshotDigest:plan.digest},
        processing,updatedAt:now});
      for(const match of oldMatches.docs)tx.delete(match.ref);
      tx.update(proposalRef,{status:'authorized',refreshedCandidateId:candidateId,rights:{status:'authorized',scope:'global_publication',
        basis,evidenceRef,validUntil,actorUid:actor.uid,sourceDigest:plan.digest,recordedAt:now},updatedAt:now});
      tx.set(ref.collection('reviewLogs').doc(),{eventType:'source_refreshed',actorType:'admin',actorId:actor.uid,
        schemaVersion:1,timestamp:admin.firestore.FieldValue.serverTimestamp(),metadata:{candidateRevision,occurrenceId}});
      return {success:true,candidateRevision,classification};
    });
    return res.json(result);
  }));
}
