import { resolveOrganizationAuthorization } from '../organizationAuthorization.js';
import { readScaleReaderRevision } from './scaleReaderRevision.js';
import { canUseLiveInsertion } from './liveScaleInsertRoute.js';
import { buildEffectiveAccessContext, hasMusicScaleCapability } from '../../../utils/rbac.js';

const validId=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
const validDigest=(id:unknown)=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
export function registerScaleReaderRevisionRoute(app:any,db:any,auth:any,authorize=resolveOrganizationAuthorization,entitled=canUseLiveInsertion){
  app.post('/api/orgs/:organizationId/scale-reader-revisions',async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    const organizationId=req.params.organizationId,items=req.body?.items;
    if(!validId(organizationId)||!Array.isArray(items)||!items.length||items.length>16||
       items.some(i=>!validId(i?.scaleId)||!validId(i?.songId)||!validDigest(i?.revisionId))||
       new Set(items.map(i=>JSON.stringify([i.scaleId,i.songId]))).size!==items.length)
      return res.status(400).json({error:'INVALID_READER_REVISION_REQUEST'});
    try{
      const result=await authorize(req.headers.authorization,organizationId,db,auth);
      if(result.statusCode||!result.context?.isActive)return res.status(result.statusCode||403).json({error:result.error||'FORBIDDEN'});
      const actor=result.context;
      const access=buildEffectiveAccessContext(actor.uid,organizationId,actor.systemRole,
        actor.isOwner?'owner':actor.organizationRole||null,'active');
      if(!hasMusicScaleCapability(access,'songs.read')||!hasMusicScaleCapability(access,'scales.read')||
        !await entitled(db,organizationId))return res.status(403).json({error:'FORBIDDEN'});
      const revisions=await db.runTransaction(async(tx:any)=>{
        const scales=new Map<string,any>();
        for(const scaleId of new Set<string>(items.map(i=>i.scaleId))){
          const snap=await tx.get(db.collection('scales').doc(scaleId));
          if(snap.exists&&snap.data()?.organizationId===organizationId)scales.set(scaleId,{...snap.data(),id:scaleId});
        }
        return Promise.all(items.map(async i=>({
          scaleId:i.scaleId,songId:i.songId,revisionId:i.revisionId,
          version:scales.has(i.scaleId)?await readScaleReaderRevision(db,tx,organizationId,scales.get(i.scaleId),i.songId,i.revisionId):null
        })));
      });
      return res.json({success:true,organizationId,revisions});
    }catch{
      console.error('[ScaleReaderRevision] read failed');
      return res.status(503).json({error:'READER_REVISION_UNAVAILABLE'});
    }
  });
}
