import { LIBRARY_SHARING_NOTICE_VERSION, hasSharingPermission, sharingPreferenceRef, validSharingId } from '../../utils/songDiscovery/librarySharingPolicy.js';
import { resolveOrganizationAuthorization } from './organizationAuthorization.js';

const revision=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const project=(data:any,organizationId:string)=>({
  enabled:hasSharingPermission(data,organizationId),
  revision:revision(data?.revision)?data.revision:0,
  noticeVersion:LIBRARY_SHARING_NOTICE_VERSION
});
export async function changeLibrarySharingPreference(db:any,tx:any,organizationId:string,actorUid:string,input:any,stamp:any){
  const {enabled,expectedRevision,noticeVersion,acknowledged}=input||{};
  if(typeof enabled!=='boolean'||!revision(expectedRevision)||!validSharingId(actorUid)||
    (enabled&&(noticeVersion!==LIBRARY_SHARING_NOTICE_VERSION||acknowledged!==true)))throw Error('INVALID_SHARING_PREFERENCE');
  const ref=sharingPreferenceRef(db,organizationId);
  const snap=await tx.get(ref);
  const previous=project(snap.exists?snap.data():null,organizationId);
  if(previous.revision!==expectedRevision)throw Error('SHARING_PREFERENCE_CHANGED');
  if(previous.enabled===enabled)return previous;
  if(expectedRevision===Number.MAX_SAFE_INTEGER)throw Error('SHARING_PREFERENCE_CHANGED');
  const data={organizationId,enabled,revision:expectedRevision+1,noticeVersion:LIBRARY_SHARING_NOTICE_VERSION,updatedBy:actorUid,updatedAt:stamp};
  tx.set(ref,data);
  tx.set(db.collection('globalLibrarySharingAudit').doc(),{
    action:'musicscale.library.sharing.preference',organizationId,actorUid,enabled,
    noticeVersion:LIBRARY_SHARING_NOTICE_VERSION,revision:data.revision,createdAt:stamp
  });
  return project(data,organizationId);
}
export function registerLibrarySharingPreferences(app:any,db:any,auth:any,authorize=resolveOrganizationAuthorization,stamp:()=>unknown=()=>new Date().toISOString()){
  const route=(write:boolean)=>async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const organizationId=req.params.organizationId;
    if(!validSharingId(organizationId))return res.status(400).json({error:'INVALID_ORGANIZATION'});
    if(!db||!auth)return res.status(503).json({error:'SERVICE_UNAVAILABLE'});
    try{
      const a=await authorize(req.headers.authorization,organizationId,db,auth);
      if(a.statusCode)return res.status(a.statusCode).json({error:a.error});
      const actor=a.context;
      if(!actor?.isActive||!validSharingId(actor.uid)||(!actor.isOwner&&!['admin','owner'].includes(actor.organizationRole||'')))
        return res.status(403).json({error:'FORBIDDEN'});
      if(write)return res.json(await db.runTransaction((tx:any)=>changeLibrarySharingPreference(db,tx,organizationId,actor.uid,req.body,stamp())));
      const snap=await sharingPreferenceRef(db,organizationId).get();
      return res.json(project(snap.exists?snap.data():null,organizationId));
    }catch(e:any){
      if(e?.message==='INVALID_SHARING_PREFERENCE')return res.status(400).json({error:e.message});
      if(e?.message==='SHARING_PREFERENCE_CHANGED')return res.status(409).json({error:e.message});
      return res.status(500).json({error:'LIBRARY_SHARING_FAILED'});
    }
  };
  app.get('/api/orgs/:organizationId/library-sharing',route(false));
  app.post('/api/orgs/:organizationId/library-sharing',route(true));
}
