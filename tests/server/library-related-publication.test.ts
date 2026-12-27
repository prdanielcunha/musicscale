import {describe,expect,it,vi,afterEach} from 'vitest';
import {assertDistinctRelatedVersion,relatedVersionSignature,registerLibraryRelatedPublication} from '../../services/server/libraryRelatedPublication';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint';
import {ensureMusicIdentity} from '../../utils/songDiscovery/musicIdentity';
const base={title:'Canto',artist:'Autor',lyrics:'A esperança está presente na nossa canção de todos os dias',chords:'C G Am F',language:'pt',status:'active',revision:1};
const source={title:'Song',artist:'Autor',lyrics:'Our hope is present in the music that we sing every day',chords:'',language:'en',organizationId:'org1',status:'active',bandNotes:'private'};
afterEach(()=>vi.unstubAllEnvs());
describe('Related version publication',()=>{
 it('does not treat title or transposition as a new arrangement',()=>{
   expect(relatedVersionSignature(base)).toBe(relatedVersionSignature({...base,title:'Different title',chords:'D A Bm G'}));
   expect(()=>assertDistinctRelatedVersion({...base,chords:'D A Bm G'},base,'arrangement')).toThrow('DUPLICATE_RELATED_VERSION');
   expect(()=>assertDistinctRelatedVersion({...base,language:'en'},base,'translation')).toThrow('DUPLICATE_RELATED_VERSION');
   expect(()=>assertDistinctRelatedVersion(source,base,'translation')).not.toThrow();
 });
 it('requires permission, a current reviewed plan and preserves the original content and local ID',async()=>{
   const sd=sourceSnapshotDigest(source);
   const target={...base,musicIdentity:ensureMusicIdentity('g1',base)};
   const docs=new Map<string,any>([['globalLibrarySharingPreferences/org1',{organizationId:'org1',enabled:true,noticeVersion:'library-sharing-v1',updatedBy:'owner',revision:1}],['globalSongs/g1',target],['songs/s1',source],['globalLibraryCandidates/c1',{status:'pending_review',occurrenceCount:1,organizationCount:1}],
     ['globalLibraryCandidates/c1/occurrences/o1',{source:{songId:'s1',organizationId:'org1'},discovery:{sourceSnapshotDigest:sd}}]]);
   let count=0;const handlers=new Map<string,any>();
   const ref=(path:string):any=>({path,id:path.split('/').pop(),collection:(name:string)=>coll(path+'/'+name)});
   const coll=(path:string):any=>({doc:(id?:string)=>ref(path+'/'+(id||'auto'+ ++count)),limit:()=>({query:path}),where:()=>({limit:()=>({query:path})})});
   const db={collection:coll,runTransaction:async(fn:any)=>{
     let wrote=false;const writes:Array<()=>void>=[];
     const set=(r:any,d:any)=>{wrote=true;writes.push(()=>docs.set(r.path,d));};
     const result=await fn({get:async(r:any)=>{
       if(wrote)throw Error('READ_AFTER_WRITE');
       if(r.query)return {docs:[...docs].filter(([k])=>k.startsWith(r.query+'/')&&k.split('/').length===r.query.split('/').length+1).map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))};
       return {exists:docs.has(r.path),data:()=>docs.get(r.path)};
     },create:set,set,update:(r:any,p:any)=>set(r,{...docs.get(r.path),...p})});
     writes.forEach(w=>w());return result;
   }};
   registerLibraryRelatedPublication({post:(path:string,_m:any,fn:any)=>handlers.set(path,fn)},db,{firestore:{FieldValue:{serverTimestamp:()=> 'stamp'}}},()=>{});
   const request={candidateId:'c1',occurrenceId:'o1',targetId:'g1',kind:'translation',reviewedSourceDigest:sd,basis:'license',evidenceRef:'grant-1'};
   async function call(action:string,body:any,role='ceo'){
     const res:any={code:200,setHeader:vi.fn(),status(n:number){this.code=n;return this;},json(v:any){this.payload=v;return this;}};
     await handlers.get('/api/curation/related-version/'+action)({body,ecosystemContext:{uid:'curator',systemRole:role,hasCurationAccess:true}},res);return res;
   }
   vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED','false');
   expect((await call('prepare',request)).code).toBe(503);
   vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED','true');
   expect((await call('prepare',request,'ecosystem_support')).code).toBe(403);
   const plan=await call('prepare',request);
   expect(plan.code).toBe(200);
   expect(JSON.stringify(plan.payload)).not.toContain('private');
   expect((await call('publish',{...request,token:'a'.repeat(64)})).code).toBe(409);
   const pref=docs.get('globalLibrarySharingPreferences/org1');
   docs.set('globalLibrarySharingPreferences/org1',{...pref,enabled:false});
   expect((await call('publish',{...request,token:plan.payload.token})).payload.error).toBe('SHARING_NOT_AUTHORIZED');
   docs.set('globalLibrarySharingPreferences/org1',pref);
   const approved=await call('publish',{...request,token:plan.payload.token});
   expect(approved.code).toBe(200);
   const gid=approved.payload.globalSongId;
   expect(docs.get('globalSongs/'+gid)).toMatchObject({lyrics:source.lyrics,rightsStatus:'authorized',musicIdentity:{workId:target.musicIdentity.workId,resolution:'verified'}});
   expect(docs.get('globalSongs/g1').lyrics).toBe(base.lyrics);
   expect(docs.get('songs/s1')).toMatchObject({bandNotes:'private',originGlobalSongId:gid});
   expect(docs.get('globalLibraryRightsGrants/'+gid).evidenceRef).toBe('grant-1');
   expect((await call('publish',{...request,token:plan.payload.token})).payload.alreadyApproved).toBe(true);
 });
});
