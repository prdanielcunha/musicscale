import { createHash } from 'node:crypto';
import { assertNoRightsRestriction } from './libraryRightsGuard.js';
import { resolveOrganizationAuthorization } from './organizationAuthorization.js';
import { isRightsRestricted } from './libraryRightsGuard.js';
import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { resolveChordContentSourceKey } from '../../utils/chordEngine.js';
import { compareLibraryRevisions } from '../../utils/songDiscovery/librarySyncComparison.js';
import { globalRevisionIntegrityDigest } from './libraryRevisionHistory.js';
import { readScaleReaderRevision } from './scale/scaleReaderRevision.js';

const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&v!=='.'&&v!=='..'&&!/[\/\x00-\x1f\x7f]/.test(v);
const validDigest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;

/** Load the same verified state for preview and apply; do not expose historical content. */
async function loadSyncState(db:any,tx:any,organizationId:string,songId:string){
  const localSnap=await tx.get(db.collection('songs').doc(songId));
  const local=localSnap.exists?localSnap.data():null;
  if(!local||local.organizationId!==organizationId||local.deleted||local.archived)throw new Error('SONG_NOT_FOUND');
  const globalId=local.originGlobalSongId;
  if(!validId(globalId))return {preview:{status:'not_linked',fields:[]}};
  const globalRef=db.collection('globalSongs').doc(globalId);
  const globalSnap=await tx.get(globalRef);
  const current=globalSnap.exists?globalSnap.data():null;
  if(!current||current.status!=='active'||isRightsRestricted(current))return {preview:{status:'catalog_unavailable',fields:[]}};
  const latest=normalizePublishedRevision(current.revision);
  const imported=local.originGlobalRevision;
  const digest=local.originGlobalSnapshotDigest;
  if(!revision(imported)||!validDigest(digest)||imported>latest)return {preview:{status:'baseline_missing',latestRevision:latest,fields:[]}};
  let base=current;
  if(imported!==latest){
    const prior=await tx.get(globalRef.collection('revisions').doc(String(imported)));
    const record=prior.exists?prior.data():null;
    if(!record||record.revision!==imported||record.digest!==digest||!record.snapshot||
      (record.schemaVersion===2&&record.integrityDigest!==globalRevisionIntegrityDigest(record.snapshot)))
      return {preview:{status:'baseline_missing',importedRevision:imported,latestRevision:latest,fields:[]}};
    base=record.snapshot;
  }
  if(sourceSnapshotDigest(base)!==digest)
    return {preview:{status:'baseline_mismatch',importedRevision:imported,latestRevision:latest,fields:[]}};
  return {local,base,current,globalId,preview:{status:imported===latest?'up_to_date':'update_available',importedRevision:imported,latestRevision:latest,
    fields:compareLibraryRevisions(base,local,current)}};
}
const enabled=()=>process.env.MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED==='true';
const writableFields=['title','artist','lyrics','chords'] as const;
type WritableField=typeof writableFields[number];
const text=(v:unknown)=>typeof v==='string'?v:'';
type SyncState=Awaited<ReturnType<typeof loadSyncState>>;

const verifiedContentKey=(song:any,global=false)=>{
  const raw=global?song.chordContentKey:song.metadata?.chordContentKey;
  const key=typeof raw==='string'?resolveChordContentSourceKey({chordContentKey:raw}):null;
  return key?.canAutoConfirm?key.key:null;
};

/** Explicit selection is required even for nonconflicting changes. Never
 * replace a locally edited chart or reinterpret an unverified source key.
 * Previously scheduled songs still require immutable performance pinning. */
async function prepareApply(db:any,tx:any,state:SyncState,organizationId:string,songId:string){
  if(!enabled()||state.preview.status!=='update_available'||!state.local||!state.current||!state.base)
    return null;
  const {local,current,globalId,base}=state;
  // A rights notice alone is not permission to distribute a new revision.
  if(current.rightsStatus!=='authorized'||current.rightsValidUntil!==null||
    local.isDraft||local.sourceType==='medley')return null;
  // No tenant scan; globally unique song IDs and indexed array membership.
  // Fail closed even for a draft, historic scale or an inconsistent tenant record.
  const allowPinned=process.env.MUSICSCALE_LIBRARY_SYNC_FOR_PINNED_SCALES_ENABLED==='true';
  if(!allowPinned&&(local.lastScheduledAt||local.lastPlayed))return null;
  const refs=await tx.get(db.collection('scales').where('songIds','array-contains',songId).limit(allowPinned?51:1));
  if(!refs.empty){
    if(!allowPinned||!Array.isArray(refs.docs)||refs.docs.length>50)return null;
    for(const doc of refs.docs){
      const scale={...doc.data(),id:doc.id};
      const pin=scale.readerRevisionIds?.[songId];
      // Fail closed for historic references, cross-tenant anomalies and
      // legacy/draft scales without a verified immutable revision.
      if(scale.organizationId!==organizationId||!pin||
        !await readScaleReaderRevision(db,tx,organizationId,scale,songId,pin))return null;
    }
  }else if(local.lastScheduledAt||local.lastPlayed)return null;
  await assertNoRightsRestriction(db,tx,current);
  const localKey=verifiedContentKey(local),catalogKey=verifiedContentKey(current,true);
  const chartEligible=!!localKey&&localKey===catalogKey&&
    text(base.chords)===text(local.chords)&&text(base.chords)!==text(current.chords)&&
    text(base.key)===text(current.key)&&text(base.originalKey)===text(current.originalKey);
  const changes=state.preview.fields.filter(f=>writableFields.includes(f.field as WritableField)&&
    (f.field==='chords'?chartEligible:f.state==='catalog_only'||f.state==='conflict'))
    .filter(f=>typeof current[f.field]==='string'&&current[f.field].trim().length>0&&
      current[f.field].length<=(f.field==='chords'?50000:f.field==='lyrics'?15000:200))
    .map(f=>({field:f.field as WritableField,before:text(local[f.field]),after:text(current[f.field]),
      ...(f.state==='conflict'?{conflict:true}:{})}));
  if(!changes.length)return null;
  const token=createHash('sha256').update(JSON.stringify([2,organizationId,songId,globalId,
    state.preview.importedRevision,state.preview.latestRevision,sourceSnapshotDigest(base),
    sourceSnapshotDigest(local),sourceSnapshotDigest(current),localKey,catalogKey,changes])).digest('hex');
  return {token,changes};
}

export async function readLibrarySyncPreview(db:any,tx:any,organizationId:string,songId:string){
  const state=await loadSyncState(db,tx,organizationId,songId);
  // Default rollout preserves the existing metadata-only preview.
  if(!enabled())return state.preview;
  try{
    const applyPlan=await prepareApply(db,tx,state,organizationId,songId);
    return {...state.preview,...(applyPlan?{applyPlan}:{})};
  }catch(err:any){
    if(err?.message==='RIGHTS_RESTRICTION_REVIEW_REQUIRED')return state.preview;
    throw err;
  }
}
export async function applyLibrarySync(db:any,tx:any,organizationId:string,songId:string,actorUid:string,token:string,fields:unknown,stamp:any){
  if(!enabled())throw Error('SYNC_APPLY_DISABLED');
  if(!validDigest(token)||!Array.isArray(fields)||!fields.length||fields.length>writableFields.length||
     fields.some(f=>!writableFields.includes(f as WritableField))||new Set(fields).size!==fields.length)
    throw Error('INVALID_SYNC_SELECTION');
  const state=await loadSyncState(db,tx,organizationId,songId);
  const plan=await prepareApply(db,tx,state,organizationId,songId);
  if(!plan||plan.token!==token)throw Error('SYNC_PLAN_CHANGED');
  const selected=plan.changes.filter(f=>fields.includes(f.field));
  if(selected.length!==fields.length)throw Error('INVALID_SYNC_SELECTION');
  const patch=Object.fromEntries(selected.map(f=>[f.field,f.after]));
  // Advance the import baseline only when every changed global field is
  // accounted for by the selected or already-converged fields.
  // Otherwise keep the original base for future reconciliation.
  const base=state.base!,current=state.current!,local=state.local!;
  const resolved={...base};
  for(const f of writableFields){
    if(f==='chords'&&text(base.chords)!==text(current.chords)){
      // Only a verified chart application can reconcile a changed chart.
      if(!selected.some(change=>change.field==='chords')&&
        !(verifiedContentKey(local)&&verifiedContentKey(local)===verifiedContentKey(current,true)&&text(local.chords)===text(current.chords)))continue;
    }
    if(text(patch[f]??local[f])===text(current[f]))resolved[f]=current[f];
  }
  const baselineAdvanced=sourceSnapshotDigest(resolved)===sourceSnapshotDigest(current);
  const baseline=baselineAdvanced?{originGlobalRevision:state.preview.latestRevision,originGlobalSnapshotDigest:sourceSnapshotDigest(current)}:{};
  tx.update(db.collection('songs').doc(songId),{...patch,...baseline,updatedAt:stamp});
  tx.set(db.collection('organizations').doc(organizationId).collection('audit_logs').doc(),{
    action:'musicscale.library.sync.apply',organizationId,songId,globalSongId:state.globalId,
    actorUid,fields:selected.map(f=>f.field),fromRevision:state.preview.importedRevision,
    toRevision:state.preview.latestRevision,baselineAdvanced,createdAt:stamp});
  return {success:true,baselineAdvanced,appliedFields:selected.map(f=>f.field)};
}

export function registerLibrarySyncPreview(app:any,db:any,auth:any,authorize=resolveOrganizationAuthorization,stamp:()=>unknown=()=>new Date().toISOString()){
  app.get('/api/orgs/:organizationId/songs/:songId/library-sync-preview',async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const {organizationId,songId}=req.params;
    if(!validId(organizationId)||!validId(songId))return res.status(400).json({error:'INVALID_SELECTION'});
    if(!db||!auth)return res.status(503).json({error:'SERVICE_UNAVAILABLE'});
    try{
      const result=await authorize(req.headers.authorization,organizationId,db,auth);
      if(result.statusCode)return res.status(result.statusCode).json({error:result.error});
      const actor=result.context;
      // Restrict this initial review flow to active tenant owners/admins.
      // Global support access alone is not a tenant membership or a license.
      if(!actor?.isActive||(!actor.isOwner&&!['owner','admin'].includes(actor.organizationRole||'')))
        return res.status(403).json({error:'FORBIDDEN'});
      const preview=await db.runTransaction((tx:any)=>readLibrarySyncPreview(db,tx,organizationId,songId));
      return res.json(preview);
    }catch(err:any){
      if(err?.message==='SONG_NOT_FOUND')return res.status(404).json({error:'SONG_NOT_FOUND'});
      return res.status(500).json({error:'LIBRARY_SYNC_PREVIEW_FAILED'});
    }
  });
  app.post('/api/orgs/:organizationId/songs/:songId/library-sync-apply',async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const {organizationId,songId}=req.params;
    if(!validId(organizationId)||!validId(songId))return res.status(400).json({error:'INVALID_SELECTION'});
    if(!db||!auth)return res.status(503).json({error:'SERVICE_UNAVAILABLE'});
    if(!enabled())return res.status(503).json({error:'SYNC_APPLY_DISABLED'});
    try{
      const result=await authorize(req.headers.authorization,organizationId,db,auth);
      if(result.statusCode)return res.status(result.statusCode).json({error:result.error});
      const actor=result.context;
      if(!actor?.isActive||!validId(actor.uid)||(!actor.isOwner&&!['owner','admin'].includes(actor.organizationRole||'')))
        return res.status(403).json({error:'FORBIDDEN'});
      const {token,fields}=req.body||{};
      const output=await db.runTransaction((tx:any)=>applyLibrarySync(db,tx,organizationId,songId,actor.uid,token,fields,stamp()));
      return res.json(output);
    }catch(err:any){
      if(err?.message==='SONG_NOT_FOUND')return res.status(404).json({error:'SONG_NOT_FOUND'});
      if(err?.message==='INVALID_SYNC_SELECTION')return res.status(400).json({error:err.message});
      if(['SYNC_PLAN_CHANGED','RIGHTS_RESTRICTION_REVIEW_REQUIRED'].includes(err?.message))return res.status(409).json({error:err.message});
      return res.status(500).json({error:'LIBRARY_SYNC_APPLY_FAILED'});
    }
  });
}
