import { createHash } from 'node:crypto';
import { VALID_ECOSYSTEM_ROLES } from '../ecosystemAuth.js';
import { prepareScaleReaderRevisionPins } from './scaleReaderRevision.js';
import type { Scale } from '../../../types.js';

const validId=(value:unknown):value is string=>typeof value==='string'&&/^[\w-]{1,200}$/.test(value);
const digest=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stampFor=(admin:any)=>admin.firestore.FieldValue.serverTimestamp();
const ready=(scale:Scale,ids:Record<string,string>)=>scale.songIds.length===Object.keys(ids).length&&
  scale.songIds.every(id=>scale.readerRevisionIds?.[id]===ids[id]);
async function inspectScale(db:any,tx:any,scaleId:string,admin:any){
  const ref=db.collection('scales').doc(scaleId);
  const snap=await tx.get(ref);
  if(!snap.exists)return {classification:'missing' as const,ref};
  const scale={...snap.data(),id:scaleId} as Scale;
  // We cannot claim that today's library is the exact chart performed years
  // ago. Completed/legacy historical scales require an explicit decision.
  if(scale.status!=='published'||!validId(scale.organizationId))return {classification:'manual_review' as const,ref};
  try{
    const plan=await prepareScaleReaderRevisionPins(db,tx,scale.organizationId,scale,scale.songIds,stampFor(admin),true);
    if(!plan)return {classification:'manual_review' as const,ref};
    const token=hash([1,scaleId,scale.organizationId,scale.publishRevision||0,scale.songIds.map(id=>[id,
      scale.readerRevisionIds?.[id]||null,plan.readerRevisionIds[id]])]);
    return {classification:ready(scale,plan.readerRevisionIds)?'ready' as const:'eligible' as const,ref,scale,plan,token};
  }catch(e:any){
    if(typeof e?.message==='string'&&e.message.startsWith('READER_PIN_'))return {classification:'manual_review' as const,ref,reason:e.message};
    throw e;
  }
}

export function registerScaleReaderMigration(app:any,db:any,admin:any,requireRole:any){
  const guard=(req:any,res:any)=>{
    if(!validId(req.ecosystemContext?.uid)||!req.ecosystemContext?.hasCurationAccess||
      !VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext.systemRole)){
      res.status(403).json({error:'FORBIDDEN'});return false;
    }
    if(!db){res.status(503).json({error:'DB_UNAVAILABLE'});return false;}return true;
  };
  app.get('/api/curation/scale-reader-migration/dry-run',requireRole,async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(!guard(req,res))return;
    if(req.query.after!==undefined&&!validId(req.query.after))return res.status(400).json({error:'INVALID_CURSOR'});
    try{
      const limit=Math.max(1,Math.min(20,Math.floor(Number(req.query.limit)||10)));
      let query=db.collection('scales').orderBy(admin.firestore.FieldPath.documentId()).limit(limit+1);
      if(req.query.after)query=query.startAfter(req.query.after);
      const page=await query.get(),docs=page.docs.slice(0,limit);
      const rows=[];
      for(const doc of docs){
        const result=await db.runTransaction((tx:any)=>inspectScale(db,tx,doc.id,admin));
        rows.push({id:doc.id,classification:result.classification,
          ...(result.classification==='eligible'?{planToken:result.token,songCount:result.scale?.songIds.length}:{}),
          ...(result.reason?{reason:result.reason}:{})});
      }
      return res.json({dryRun:true,rows,hasMore:page.docs.length>limit,nextCursor:docs[docs.length-1]?.id||null});
    }catch{return res.status(503).json({error:'MIGRATION_DIAGNOSTIC_FAILED'});}
  });
  app.post('/api/curation/scale-reader-migration/apply',requireRole,async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(!guard(req,res))return;
    const {scaleId,planToken,backupRef}=req.body||{};
    if(!validId(scaleId)||!digest(planToken)||typeof backupRef!=='string'||!backupRef.trim()||backupRef.length>400)
      return res.status(400).json({error:'INVALID_MIGRATION_PLAN'});
    // Operation-specific feature gate and verified backup reference, populated
    // by the release operator only after actual export and reviewed dry-run.
    if(process.env.MUSICSCALE_SCALE_READER_MIGRATION_ENABLED!=='true'||
       !process.env.MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF||backupRef!==process.env.MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF)
      return res.status(503).json({error:'MIGRATION_DISABLED'});
    try{
      const result=await db.runTransaction(async(tx:any)=>{
        const receiptRef=db.collection('scaleReaderMigrationReceipts').doc(hash([scaleId,planToken]));
        const receipt=await tx.get(receiptRef);
        if(receipt.exists)return {success:true,status:'already_applied'};
        const inspected=await inspectScale(db,tx,scaleId,admin);
        if(inspected.classification!=='eligible'||inspected.token!==planToken||!inspected.plan||!inspected.scale)throw Error('MIGRATION_PLAN_CHANGED');
        const stamp=stampFor(admin);
        inspected.plan.write();
        tx.update(inspected.ref,{readerRevisionIds:inspected.plan.readerRevisionIds});
        tx.create(receiptRef,{scaleId,organizationId:inspected.scale.organizationId,planToken,
          previousPins:inspected.scale.readerRevisionIds||null,newPins:inspected.plan.readerRevisionIds,
          publishRevision:inspected.scale.publishRevision||null,backupRef,actorUid:req.ecosystemContext.uid,
          createdAt:stamp});
        return {success:true,status:'initialized'};
      });
      return res.json(result);
    }catch(e:any){
      return res.status(e?.message==='MIGRATION_PLAN_CHANGED'?409:503).json({error:e?.message==='MIGRATION_PLAN_CHANGED'?e.message:'MIGRATION_FAILED'});
    }
  });
}
