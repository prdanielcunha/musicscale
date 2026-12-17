import { resolveOrganizationAuthorization } from './organizationAuthorization.js';
import { isRightsRestricted } from './libraryRightsGuard.js';
import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { compareLibraryRevisions } from '../../utils/songDiscovery/librarySyncComparison.js';

const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&v!=='.'&&v!=='..'&&!/[\/\x00-\x1f\x7f]/.test(v);
const validDigest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;

/** The private history stays on the server. Return field states, not historical or local lyrics. */
export async function readLibrarySyncPreview(db:any,tx:any,organizationId:string,songId:string){
  const localSnap=await tx.get(db.collection('songs').doc(songId));
  const local=localSnap.exists?localSnap.data():null;
  if(!local||local.organizationId!==organizationId||local.deleted||local.archived)throw new Error('SONG_NOT_FOUND');
  const globalId=local.originGlobalSongId;
  if(!validId(globalId))return {status:'not_linked',fields:[]};
  const globalRef=db.collection('globalSongs').doc(globalId);
  const globalSnap=await tx.get(globalRef);
  const current=globalSnap.exists?globalSnap.data():null;
  if(!current||current.status!=='active'||isRightsRestricted(current))return {status:'catalog_unavailable',fields:[]};
  const latest=normalizePublishedRevision(current.revision);
  const imported=local.originGlobalRevision;
  const digest=local.originGlobalSnapshotDigest;
  if(!revision(imported)||!validDigest(digest)||imported>latest)return {status:'baseline_missing',latestRevision:latest,fields:[]};
  let base=current;
  if(imported!==latest){
    const prior=await tx.get(globalRef.collection('revisions').doc(String(imported)));
    const record=prior.exists?prior.data():null;
    if(!record||record.revision!==imported||record.digest!==digest||!record.snapshot)
      return {status:'baseline_missing',importedRevision:imported,latestRevision:latest,fields:[]};
    base=record.snapshot;
  }
  if(sourceSnapshotDigest(base)!==digest)
    return {status:'baseline_mismatch',importedRevision:imported,latestRevision:latest,fields:[]};
  return {status:imported===latest?'up_to_date':'update_available',importedRevision:imported,latestRevision:latest,
    fields:compareLibraryRevisions(base,local,current)};
}
export function registerLibrarySyncPreview(app:any,db:any,auth:any,authorize=resolveOrganizationAuthorization){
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
}
