// Production-only inventory. Never writes to Firestore; never outputs musical
// content, source/org/customer IDs, names, tokens or evidence references.
import {admin,adminDb} from '../services/firebaseAdmin.js';
import {diagnoseIdentity} from '../services/server/libraryIdentityMigrationDiagnostic.js';
import {planProvenanceMigration} from '../services/server/libraryProvenanceMigration.js';
import {normalizePublishedRevision} from '../utils/songDiscovery/musicIdentity.js';
import {validSharingId} from '../utils/songDiscovery/librarySharingPolicy.js';
import fs from 'node:fs';

const MAX_PAGE=100;
const increment=(map:Record<string,number>,key:string)=>map[key]=(map[key]||0)+1;
async function main(){
  if(!adminDb||admin.app().options.projectId!=='millionsnest'||process.env.FIRESTORE_EMULATOR_HOST)
    throw Error('WRONG_PRODUCTION_PROJECT');
  const db=adminDb;
  const summary={globalSongs:0,identities:{} as Record<string,number>,provenance:{} as Record<string,number>,
    consent:{} as Record<string,number>,rights:{} as Record<string,number>,scales:0,scalePins:{} as Record<string,number>,
    pendingCandidates:0,candidateSchemas:{} as Record<string,number>};
  async function scan(collection:string,consume:(docs:any[])=>Promise<void>,fields?:string[]){
    let cursor:any=null;
    for(;;){
      let q=db.collection(collection).orderBy(admin.firestore.FieldPath.documentId()).limit(MAX_PAGE);
      if(fields)q=q.select(...fields);
      if(cursor)q=q.startAfter(cursor);
      const page=await q.get();
      if(!page.docs.length)break;
      await consume(page.docs);cursor=page.docs.at(-1);
      if(page.docs.length<MAX_PAGE)break;
    }
  }
  await scan('globalSongs',async docs=>{
    // Bound parallel reads to avoid serial timeouts or excessive fanout.
    for(let index=0;index<docs.length;index+=8)await Promise.all(docs.slice(index,index+8).map(async doc=>{
      const data=doc.data();summary.globalSongs++;
      increment(summary.identities,diagnoseIdentity(data));
      const originSnap=await db.collection('globalLibraryContributionOrigins').doc(doc.id).get();
      const origin=originSnap.exists?originSnap.data():null;
      const org=origin?.organizationId||data.contribution?.organizationId;
      const grantRef=db.collection('globalLibraryRightsGrants').doc(doc.id),revision=normalizePublishedRevision(data.revision);
      const [preference,rootGrant,revisionGrant]=await Promise.all([
        validSharingId(org)?db.collection('globalLibrarySharingPreferences').doc(org).get():null,
        grantRef.get(),revision>1?grantRef.collection('revisions').doc(String(revision)).get():null
      ]);
      const plan=planProvenanceMigration(doc.id,data,origin,preference?.exists?preference.data():null,
        revisionGrant?.exists?revisionGrant.data():rootGrant.exists?rootGrant.data():null);
      increment(summary.provenance,plan.classification);increment(summary.consent,plan.currentConsent);increment(summary.rights,plan.rights);
    }));
  });
  await scan('scales',async docs=>{
    for(const doc of docs){
      const s=doc.data();summary.scales++;
      const fullyPinned=Array.isArray(s.songIds)&&!!s.readerRevisionIds&&s.songIds.every((id:string)=>
        typeof s.readerRevisionIds[id]==='string'&&s.readerRevisionIds[id].length>0);
      increment(summary.scalePins,fullyPinned?'has_pin_metadata':s.status==='published'?'published_needs_dry_run':'historical_or_unpublished');
    }
  },['songIds','readerRevisionIds','status']);
  await scan('globalLibraryCandidates',async docs=>{
    for(const doc of docs){
      const c=doc.data();
      if(!['pending_review','likely_unique'].includes(c.status))continue;
      summary.pendingCandidates++;
      increment(summary.candidateSchemas,c.snapshot||c.canonicalIdentity||c.schemaVersion?'nested_review':'legacy_flat_review');
    }
  },['status','canonicalIdentity.normalizedTitle','schemaVersion']);
  const report={schemaVersion:1,project:'millionsnest',readOnly:true,generatedAt:new Date().toISOString(),
    commit:process.env.GITHUB_SHA||null,summary,
    limits:['Has-pin metadata is not an integrity certification.','Current consent does not establish historical consent.',
      'A grant record is an attestation, not a legal license.','Backup must be independently verified before any migration.']};
  fs.mkdirSync('tmp/library-viva-audit',{recursive:true});
  fs.writeFileSync('tmp/library-viva-audit/inventory.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
main().catch(()=>{console.error('LIVING_LIBRARY_INVENTORY_FAILED');process.exitCode=1});
