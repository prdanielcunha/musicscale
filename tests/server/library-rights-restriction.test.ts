import {describe,expect,it,vi} from 'vitest';
import {rightsRestrictionKeys,assertNoRightsRestriction} from '../../services/server/libraryRightsGuard';
import {restrictedCatalogRecord,registerLibraryRightsRestriction} from '../../services/server/libraryRightsRestriction';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint';
const lyrics='A luz da manhã renova nossa esperança e a voz da comunidade se levanta em harmonia para celebrar o novo dia';
const song={title:'Canção',artist:'Autor',lyrics,chords:'C G',status:'active',revision:2,videoUrl:'private-url',metadata:{private:true},searchContentTokens:['private'],contribution:{userId:'private'},scores:['private']};
describe('Global catalog rights restriction',()=>{
 it('uses normalized title/artist and substantial lyrics from both lyric and chart fields',()=>{
  const keys=rightsRestrictionKeys(song);
  expect(keys.some(k=>k.startsWith('metadata_'))).toBe(true);
  const lyricKey=keys.find(k=>k.startsWith('lyrics_'));
  expect(lyricKey).toBeTruthy();
  expect(rightsRestrictionKeys({title:'Different',artist:'Another',lyrics:'',chords:lyrics})).toContain(lyricKey);
  expect(rightsRestrictionKeys({title:'',artist:'',chords:'C G F Am'})).toEqual([]);
  expect(rightsRestrictionKeys({title:'Canção',artist:'Autor',lyrics:'short'}).length).toBe(1);
 });
 it('projects a public stub without musical content or arbitrary fields',()=>{
  const stub=restrictedCatalogRecord('g1',song,'case','stamp');
  expect(stub).toMatchObject({status:'archived',rightsStatus:'restricted',revision:3,rightsCaseId:'case',hasLyrics:false,hasChords:false});
  for(const field of ['lyrics','chords','videoUrl','metadata','searchContentTokens','contribution','scores'])expect(stub).not.toHaveProperty(field);
 });
 it('blocks reads of matching restriction keys before publishing',async()=>{
  const db={collection:()=>({doc:(id:string)=>({id})})};
  await expect(assertNoRightsRestriction(db,{get:async()=>({exists:true})},song)).rejects.toThrow('RIGHTS_RESTRICTION_REVIEW_REQUIRED');
  await expect(assertNoRightsRestriction(db,{get:async()=>({exists:false})},song)).resolves.toBeUndefined();
 });
 it('requires global administrator, current revision and case evidence; records history atomically and leaves local songs alone',async()=>{
  const docs=new Map<string,any>([['globalSongs/g1',song],['songs/local1',{lyrics,organizationId:'org1'}]]);
  let handler:any,counter=0;
  const ref=(path:string):any=>({path,id:path.split('/').pop(),collection:(name:string)=>({doc:(id:string)=>ref(path+'/'+name+'/'+id)})});
  const db={collection:(name:string)=>({doc:(id?:string)=>ref(name+'/'+(id||'audit'+ ++counter))}),runTransaction:async(fn:any)=>{
   let wrote=false;const writes:Array<()=>void>=[];
   const set=(r:any,d:any)=>{wrote=true;writes.push(()=>docs.set(r.path,d));};
   const result=await fn({get:async(r:any)=>{if(wrote)throw Error('READ_AFTER_WRITE');return {exists:docs.has(r.path),data:()=>docs.get(r.path)};},set,create:set});
   writes.forEach(write=>write());return result;
  }};
  registerLibraryRightsRestriction({post:(_p:any,_m:any,h:any)=>handler=h},db,{firestore:{FieldValue:{serverTimestamp:()=> 'stamp'}}},()=>{});
  async function call(role:string,body:any){
   const res:any={code:200,payload:null,setHeader:vi.fn(),status(n:number){this.code=n;return this;},json(v:any){this.payload=v;return this;}};
   await handler({params:{id:'g1'},body,ecosystemContext:{uid:'u1',systemRole:role}},res);return res;
  }
  const body={expectedRevision:2,reason:'rights_holder_request',evidenceRef:'ticket-123'};
  expect((await call('ecosystem_support',body)).code).toBe(403);
  expect((await call('ceo',{...body,expectedRevision:1})).code).toBe(409);
  expect((await call('ceo',{...body,evidenceRef:'a private message'})).code).toBe(400);
  const result=await call('ceo',body);
  expect(result.code).toBe(200);
  expect(docs.get('globalSongs/g1')).toMatchObject({status:'archived',rightsStatus:'restricted',revision:3});
  expect(docs.get('globalSongs/g1')).not.toHaveProperty('lyrics');
  expect(docs.get('globalSongs/g1/revisions/2')).toMatchObject({digest:sourceSnapshotDigest(song),snapshot:{lyrics}});
  expect(docs.get('songs/local1').lyrics).toBe(lyrics);
  expect(docs.get('globalLibraryRightsCases/'+result.payload.caseId).evidenceRef).toBe('ticket-123');
  for(const key of rightsRestrictionKeys(song))expect(docs.has('globalLibraryRightsBlocks/'+key)).toBe(true);
  const count=docs.size;
  expect((await call('ceo',body)).payload.alreadyRestricted).toBe(true);
  expect(docs.size).toBe(count);
 });
});
