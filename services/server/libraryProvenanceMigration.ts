import {createHash} from 'node:crypto';
import {VALID_ECOSYSTEM_ROLES} from './ecosystemAuth.js';
import {hasSharingPermission,validSharingId} from '../../utils/songDiscovery/librarySharingPolicy.js';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import {normalizePublishedRevision} from '../../utils/songDiscovery/musicIdentity.js';
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const isMap=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=['organizationId','songId','userId','userName'] as const;

/** Never infer historical consent, source ownership, or publishing rights from today's preference. */
type ProvenancePlan={currentConsent:string;rights:string;classification:'eligible'|'manual_review'|'private_origin'|'unknown_origin';patch?:Record<string,unknown>;planToken?:string};
export function planProvenanceMigration(id:string,song:any,origin:any,preference:any,grant:any):ProvenancePlan{
  const legacy=song?.contribution;
  const currentConsent=hasSharingPermission(preference,origin?.organizationId||legacy?.organizationId)?'currently_enabled':'not_verified';
  const rights=grant?.status==='authorized'&&grant.scope==='global_publication'&&grant.validUntil===null&&
    grant.publishedDigest===sourceSnapshotDigest(song||{})&&song?.rightsStatus==='authorized'?'verified_record':'review_required';
  const result={currentConsent,rights};
  if(!song||!validSharingId(id))return {...result,classification:'manual_review' as const};
  if(legacy===undefined)return {...result,classification:origin?'private_origin':'unknown_origin' as const};
  if(!isMap(legacy)||!validSharingId(legacy.organizationId))return {...result,classification:'manual_review' as const};
  if(origin&&(!isMap(origin)||fields.some(f=>origin[f]&&legacy[f]&&origin[f]!==legacy[f])||
      (origin.legacyContribution&&hash(origin.legacyContribution)!==hash(legacy))))return {...result,classification:'manual_review' as const};
  // Preserve the complete historical map under server-only ACL; no inferred
  // dates/consent and no changes to title, chart, lyrics, identities, or copies.
  const patch={...Object.fromEntries(fields.filter(f=>typeof legacy[f]==='string'&&!origin?.[f]).map(f=>[f,legacy[f]])),
    legacyContribution:legacy,provenanceMigrationVersion:1};
  return {...result,classification:'eligible' as const,patch,planToken:hash([1,id,legacy,origin||null,
    preference||null,grant||null,song.revision??null,sourceSnapshotDigest(song)])};
}

async function inspect(db:any,tx:any,id:string){
  const ref=db.collection('globalSongs').doc(id),originRef=db.collection('globalLibraryContributionOrigins').doc(id);
  const [songSnap,originSnap]=await Promise.all([tx.get(ref),tx.get(originRef)]);
  const song=songSnap.exists?songSnap.data():null,origin=originSnap.exists?originSnap.data():null;
  if(!song)return {ref,originRef,plan:planProvenanceMigration(id,null,null,null,null)};
  const org=origin?.organizationId||song.contribution?.organizationId;
  const grantRef=db.collection('globalLibraryRightsGrants').doc(id);
  const rev=normalizePublishedRevision(song.revision);
  const [preference,root,revision]=await Promise.all([
    validSharingId(org)?tx.get(db.collection('globalLibrarySharingPreferences').doc(org)):null,
    tx.get(grantRef),rev>1?tx.get(grantRef.collection('revisions').doc(String(rev))):null
  ]);
  const grant=revision?.exists?revision.data():root.exists?root.data():null;
  return {ref,originRef,plan:planProvenanceMigration(id,song,origin,preference?.exists?preference.data():null,grant)};
}

export function registerLibraryProvenanceMigration(app:any,db:any,admin:any,requireRole:any){
  function guard(req:any,res:any){
    res.setHeader('Cache-Control','private, no-store');
    if(!validSharingId(req.ecosystemContext?.uid)||!req.ecosystemContext?.hasCurationAccess||
      !VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext.systemRole)){res.status(403).json({error:'FORBIDDEN'});return false;}
    if(!db){res.status(503).json({error:'DB_UNAVAILABLE'});return false;}return true;
  }
  app.get('/api/curation/provenance-migration/dry-run',requireRole,async(req:any,res:any)=>{
    if(!guard(req,res))return;
    if(req.query.after!==undefined&&!validSharingId(req.query.after))return res.status(400).json({error:'INVALID_CURSOR'});
    try{
      const limit=Math.max(1,Math.min(50,Math.floor(Number(req.query.limit)||20)));
      let q=db.collection('globalSongs').orderBy(admin.firestore.FieldPath.documentId()).limit(limit+1);
      if(req.query.after)q=q.startAfter(req.query.after);
      const page=await q.get(),docs=page.docs.slice(0,limit),rows=[];
      for(const doc of docs){
        const {plan}=await db.runTransaction((tx:any)=>inspect(db,tx,doc.id));
        rows.push({id:doc.id,classification:plan.classification,currentConsent:plan.currentConsent,rights:plan.rights,
          ...(plan.planToken?{planToken:plan.planToken}:{})});
      }
      return res.json({dryRun:true,rows,hasMore:page.docs.length>limit,nextCursor:docs[docs.length-1]?.id||null});
    }catch{return res.status(503).json({error:'PROVENANCE_DIAGNOSTIC_FAILED'});}
  });
  app.post('/api/curation/provenance-migration/apply',requireRole,async(req:any,res:any)=>{
    if(!guard(req,res))return;
    const {songId,planToken,backupRef}=req.body||{};
    if(!validSharingId(songId)||typeof planToken!=='string'||!/^[a-f0-9]{64}$/.test(planToken)||
      typeof backupRef!=='string'||!backupRef.trim()||backupRef.length>400)return res.status(400).json({error:'INVALID_MIGRATION_PLAN'});
    if(process.env.MUSICSCALE_LIBRARY_PROVENANCE_MIGRATION_ENABLED!=='true'||
       backupRef!==process.env.MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF)return res.status(503).json({error:'MIGRATION_DISABLED'});
    try{
      const result=await db.runTransaction(async(tx:any)=>{
        const receiptRef=db.collection('globalLibraryProvenanceMigrationReceipts').doc(hash([songId,planToken]));
        if((await tx.get(receiptRef)).exists)return {success:true,status:'already_applied'};
        const {ref,originRef,plan}=await inspect(db,tx,songId);
        if(plan.classification!=='eligible'||plan.planToken!==planToken||!plan.patch)throw Error('MIGRATION_PLAN_CHANGED');
        const stamp=admin.firestore.FieldValue.serverTimestamp();
        tx.set(originRef,plan.patch,{merge:true});
        tx.update(ref,{contribution:admin.firestore.FieldValue.delete()});
        tx.create(receiptRef,{songId,planToken,backupRef,currentConsent:plan.currentConsent,rights:plan.rights,
          actorUid:req.ecosystemContext.uid,createdAt:stamp});
        return {success:true,status:'migrated'};
      });
      return res.json(result);
    }catch(e:any){return res.status(e?.message==='MIGRATION_PLAN_CHANGED'?409:503).json({error:e?.message==='MIGRATION_PLAN_CHANGED'?e.message:'MIGRATION_FAILED'});}
  });
}
