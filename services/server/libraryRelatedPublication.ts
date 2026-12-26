import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
import {createHash} from 'node:crypto';
import {ensureMusicIdentity} from '../../utils/songDiscovery/musicIdentity.js';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import {makeRefreshedSnapshot} from '../../utils/songDiscovery/pendingCandidateRefresh.js';
import {extractSongIdentity} from '../../utils/songDiscovery/identityGenerator.js';
import {normalizeLyrics} from '../../utils/songDiscovery/lyricsNormalization.js';
import {normalizeArtist} from '../../utils/songDiscovery/artistNormalization.js';
import {getRelativeChordDocumentSignature,resolveChordContentSourceKey} from '../../utils/chordEngine.js';
import {buildGlobalSongSearchFields} from '../../utils/searchEngine.js';
import {relationReviewToken} from './libraryWorkRelations.js';
import {diagnoseIdentity} from './libraryIdentityMigrationDiagnostic.js';
import {isRightsRestricted,assertNoRightsRestriction} from './libraryRightsGuard.js';
import {VALID_ECOSYSTEM_ROLES} from './ecosystemAuth.js';

const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[\w-]{1,200}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const str=(v:unknown)=>typeof v==='string'?v:'';
const kinds=new Set(['translation','interpretation','arrangement']);
const bases=new Set(['license','public_domain','owned_work','rights_holder_permission']);
const enabled=()=>process.env.MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED==='true';
const words=(s:any)=>normalizeLyrics(str(s.lyrics))||normalizeLyrics(str(s.chords))||'';
const artists=(s:any)=>normalizeArtist(str(s.artist)).slice().sort().join('|');
const chart=(s:any)=>{
  const raw=str(s.chords);
  const r=getRelativeChordDocumentSignature(raw);
  return {count:r.chordCount,signature:(r.chordCount>=2?r.signature:raw).replace(/[ \t]+/g,' ').trim()};
};

/** Title, key and a version label alone cannot create a new arrangement. */
export function relatedVersionSignature(s:any){
  return hash([1,words(s),artists(s),chart(s).signature]);
}
export function assertDistinctRelatedVersion(source:any,target:any,kind:string){
  if(!kinds.has(kind)||relatedVersionSignature(source)===relatedVersionSignature(target))throw Error('DUPLICATE_RELATED_VERSION');
  if(kind==='translation'&&(!words(source)||!words(target)||words(source)===words(target)))throw Error('TRANSLATION_EVIDENCE_REQUIRED');
  if(kind==='interpretation'&&(!artists(source)||artists(source)===artists(target)))throw Error('INTERPRETATION_EVIDENCE_REQUIRED');
  if(kind==='arrangement'&&(chart(source).count<2||chart(target).count<2||chart(source).signature===chart(target).signature))
    throw Error('ARRANGEMENT_EVIDENCE_REQUIRED');
}
function validatedInput(body:any){
  const {candidateId,occurrenceId,targetId,kind,reviewedSourceDigest,basis,evidenceRef}=body||{};
  if(!id(candidateId)||!id(occurrenceId)||!id(targetId)||!kinds.has(kind)||!digest(reviewedSourceDigest)||
     !bases.has(basis)||typeof evidenceRef!=='string'||!/^[\w.:-]{3,200}$/.test(evidenceRef))
    throw Error('INVALID_RELATED_REQUEST');
  return {candidateId,occurrenceId,targetId,kind,reviewedSourceDigest,basis,evidenceRef};
}
type Input=ReturnType<typeof validatedInput>;

async function loadPlan(db:any,tx:any,input:Input){
  const candidateRef=db.collection('globalLibraryCandidates').doc(input.candidateId);
  const occurrenceRef=candidateRef.collection('occurrences').doc(input.occurrenceId);
  const targetRef=db.collection('globalSongs').doc(input.targetId);
  const [c,o,t,all]=await Promise.all([tx.get(candidateRef),tx.get(occurrenceRef),tx.get(targetRef),tx.get(candidateRef.collection('occurrences').limit(2))]);
  if(!c.exists||!o.exists||!t.exists)throw Error('RELATED_SOURCE_UNAVAILABLE');
  const candidate=c.data(),occurrence=o.data(),target=t.data();
  if(candidate.status!=='pending_review'||candidate.occurrenceCount!==1||candidate.organizationCount!==1||
     all.docs.length!==1||all.docs[0].id!==input.occurrenceId)throw Error('SINGLETON_REVIEW_REQUIRED');
  const sourceId=occurrence.source?.songId,organizationId=occurrence.source?.organizationId;
  if(!id(sourceId)||!id(organizationId)||occurrence.discovery?.sourceSnapshotDigest!==input.reviewedSourceDigest)
    throw Error('RELATED_SOURCE_CHANGED');
  if(!await organizationAllowsLibrarySharing(db,organizationId,tx))throw Error('SHARING_NOT_AUTHORIZED');
  const sourceRef=db.collection('songs').doc(sourceId);
  const sourceSnap=await tx.get(sourceRef);
  const source=sourceSnap.exists?sourceSnap.data():null;
  if(!source||source.organizationId!==organizationId||source.originGlobalSongId||source.archived||source.deleted||
    source.isDraft||source.sourceType==='medley'||sourceSnapshotDigest(source)!==input.reviewedSourceDigest)
    throw Error('RELATED_SOURCE_CHANGED');
  if(target.status!=='active'||isRightsRestricted(target)||diagnoseIdentity(target)==='manual_review')throw Error('RELATED_TARGET_UNAVAILABLE');
  const snapshot=makeRefreshedSnapshot(source);
  // The chart's verified content key is not the user's selected performance key.
  if(snapshot.chords.trim()){
    const key=resolveChordContentSourceKey(source.metadata);
    if(!key?.canAutoConfirm)throw Error('CHART_KEY_UNVERIFIED');
    snapshot.key=key.key;snapshot.originalKey=key.key;
  }
  const identity=extractSongIdentity(snapshot);
  if(!identity.normalizedTitle)throw Error('INVALID_CONTENT');
  assertDistinctRelatedVersion(snapshot,target,input.kind);
  await assertNoRightsRestriction(db,tx,snapshot);
  await assertNoRightsRestriction(db,tx,target);
  const work=ensureMusicIdentity(input.targetId,target);
  if(work.resolution==='provisional'&&work.workId!=='work_'+input.targetId)throw Error('RELATED_TARGET_UNAVAILABLE');
  const signature=relatedVersionSignature(snapshot);
  const globalSongId='related_'+hash([input.candidateId,input.occurrenceId]).slice(0,48);
  const globalRef=db.collection('globalSongs').doc(globalSongId);
  const reservationRef=db.collection('globalSongs_reservations').doc('related_'+hash([work.workId,signature]));
  const uniqueRef=db.collection('globalSongUniqueKeys').doc(createHash('sha256').update(identity.normalizedTitle+'|'+identity.normalizedArtists.join('|')).digest('hex'));
  const [members,titleMatches,reservation,unique,existing]=await Promise.all([
    tx.get(db.collection('globalSongs').where('musicIdentity.workId','==',work.workId).limit(101)),
    tx.get(db.collection('globalSongs').where('normalizedTitle','==',identity.normalizedTitle).limit(101)),
    tx.get(reservationRef),tx.get(uniqueRef),tx.get(globalRef)
  ]);
  if(members.docs.length>100||titleMatches.docs.length>100)throw Error('RELATED_SEARCH_LIMITED');
  if(reservation.exists||existing.exists)throw Error('DUPLICATE_RELATED_VERSION');
  if([...members.docs,...titleMatches.docs].some((d:any)=>relatedVersionSignature(d.data())===signature))
    throw Error('DUPLICATE_RELATED_VERSION');
  // Keep the old title/artist reservation for legacy writers. It may be shared
  // only with an already verified member of this same work, never overwritten.
  if(unique.exists&&unique.data()?.globalSongId!==input.targetId&&
      !members.docs.some((d:any)=>d.id===unique.data()?.globalSongId))throw Error('RELATED_RESERVATION_CONFLICT');
  const token=hash([1,input,sourceSnapshotDigest({...snapshot}),relationReviewToken(input.targetId,target),signature]);
  return {input,token,candidateRef,sourceRef,organizationId,sourceId,targetRef,target,work,snapshot,identity,signature,globalRef,globalSongId,reservationRef,uniqueRef,uniqueExists:unique.exists};
}
const view=(s:any)=>({title:str(s.title),artist:str(s.artist),language:str(s.language)||'unknown',lyrics:str(s.lyrics),chords:str(s.chords),key:str(s.originalKey||s.key)});

export function registerLibraryRelatedPublication(app:any,db:any,admin:any,requireRole:any){
  const route=(publish:boolean)=>async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actor=req.ecosystemContext;
    if(!actor?.hasCurationAccess||!id(actor.uid)||!VALID_ECOSYSTEM_ROLES.includes(actor.systemRole))
      return res.status(403).json({error:'FORBIDDEN'});
    if(!db)return res.status(503).json({error:'DB_UNAVAILABLE'});
    if(!enabled())return res.status(503).json({error:'RIGHTS_POLICY_NOT_ACTIVE'});
    try{
      const input=validatedInput(req.body);
      if(publish&&!digest(req.body?.token))throw Error('INVALID_RELATED_REQUEST');
      const result=await db.runTransaction(async(tx:any)=>{
        // Exact repeated submit is a no-op, including after the source has linked.
        if(publish){
          const snap=await tx.get(db.collection('globalLibraryCandidates').doc(input.candidateId));
          const prior=snap.exists?snap.data():null;
          if(prior?.status==='approved'&&prior.relatedApprovalToken===req.body.token&&prior.relatedApprovalInputHash===hash(input))
            return {success:true,alreadyApproved:true,globalSongId:prior.resultingGlobalSongId};
        }
        const plan=await loadPlan(db,tx,input);
        if(!publish)return {token:plan.token,target:view(plan.target),proposed:view(plan.snapshot),workId:plan.work.workId};
        if(plan.token!==req.body.token)throw Error('RELATED_SOURCE_CHANGED');
        const stamp=admin.firestore.FieldValue.serverTimestamp();
        const musicIdentity={...ensureMusicIdentity(plan.globalSongId,plan.snapshot),workId:plan.work.workId,resolution:'verified'};
        const song={...plan.snapshot,...(plan.snapshot.chords.trim()?{chordContentKey:plan.snapshot.key}:{}),normalizedTitle:plan.identity.normalizedTitle,normalizedArtist:plan.identity.normalizedArtists[0]||'',
          normalizedArtists:plan.identity.normalizedArtists,normalizedLyrics:plan.identity.normalizedLyrics,
          lyricsFingerprint:plan.identity.lyricsFingerprint,contentFingerprint:plan.identity.contentFingerprint,
          openingLyrics:plan.identity.openingLyrics,chorusLyrics:plan.identity.chorusLyrics,
          musicIdentity,revision:1,status:'active',importCount:0,rightsStatus:'authorized',rightsValidUntil:null,
          publicationMethod:'manual_related_version',relatedToGlobalSongId:input.targetId,relationKind:input.kind};
        const published={...song,...buildGlobalSongSearchFields(song),createdAt:stamp,updatedAt:stamp,createdBy:actor.uid};
        tx.create(plan.globalRef,published);
        tx.create(plan.reservationRef,{candidateId:input.candidateId,globalSongId:plan.globalSongId,createdAt:stamp});
        if(!plan.uniqueExists)tx.create(plan.uniqueRef,{candidateId:input.candidateId,globalSongId:plan.globalSongId,createdAt:stamp});
        if(plan.work.resolution!=='verified')tx.update(plan.targetRef,{musicIdentity:{...plan.work,resolution:'verified'}});
        tx.create(db.collection('globalLibraryRightsGrants').doc(plan.globalSongId),{
          globalSongId:plan.globalSongId,scope:'global_publication',basis:input.basis,evidenceRef:input.evidenceRef,
          actorUid:actor.uid,status:'authorized',validUntil:null,sourceDigest:input.reviewedSourceDigest,
          publishedDigest:sourceSnapshotDigest(song),createdAt:stamp});
        tx.update(plan.candidateRef,{status:'approved',resultingGlobalSongId:plan.globalSongId,relatedApprovalToken:plan.token,
          relatedApprovalInputHash:hash(input),updatedAt:Date.now()});
        tx.update(plan.sourceRef,{originGlobalSongId:plan.globalSongId,originGlobalRevision:1,originGlobalSnapshotDigest:sourceSnapshotDigest(song),updatedAt:stamp});
        tx.set(plan.candidateRef.collection('reviewLogs').doc(),{eventType:'approved',action:'approved_as_related',actorType:'admin',
          actorId:actor.uid,resultingGlobalSongId:plan.globalSongId,schemaVersion:1,timestamp:stamp,
          metadata:{targetGlobalSongId:input.targetId,workId:plan.work.workId,kind:input.kind}});
        return {success:true,globalSongId:plan.globalSongId};
      });
      return res.json(result);
    }catch(err:any){
      if(err?.message==='INVALID_RELATED_REQUEST')return res.status(400).json({error:err.message});
      if(['RELATED_SOURCE_UNAVAILABLE','SINGLETON_REVIEW_REQUIRED','RELATED_SOURCE_CHANGED','RELATED_TARGET_UNAVAILABLE','CHART_KEY_UNVERIFIED','INVALID_CONTENT',
        'DUPLICATE_RELATED_VERSION','TRANSLATION_EVIDENCE_REQUIRED','INTERPRETATION_EVIDENCE_REQUIRED','ARRANGEMENT_EVIDENCE_REQUIRED','RIGHTS_RESTRICTION_REVIEW_REQUIRED',
        'RELATED_SEARCH_LIMITED','RELATED_RESERVATION_CONFLICT','SHARING_NOT_AUTHORIZED'].includes(err?.message))return res.status(409).json({error:err.message});
      return res.status(500).json({error:'RELATED_PUBLICATION_FAILED'});
    }
  };
  app.post('/api/curation/related-version/prepare',requireRole,route(false));
  app.post('/api/curation/related-version/publish',requireRole,route(true));
}
