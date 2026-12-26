import {afterEach,describe,expect,it,vi} from 'vitest';
import {compareLibraryRevisions} from '../../utils/songDiscovery/librarySyncComparison';
import {applyLibrarySync,readLibrarySyncPreview,registerLibrarySyncPreview} from '../../services/server/librarySyncPreview';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint';
import {globalRevisionSnapshot} from '../../services/server/libraryRevisionHistory';
const base={title:'Canto',artist:'Autor',lyrics:'Original',chords:'C G',key:'C',status:'active',revision:1};
const local={...base,organizationId:'org1',originGlobalSongId:'g1',originGlobalRevision:1,originGlobalSnapshotDigest:sourceSnapshotDigest(base),bandNotes:'private',lyrics:'Local'};
const current={...base,revision:2,lyrics:'Corrigida',chords:'C F'};
function setup(){
 const docs=new Map<string,any>([['songs/s1',local],['globalSongs/g1',current],['globalSongs/g1/revisions/1',{revision:1,digest:sourceSnapshotDigest(base),snapshot:globalRevisionSnapshot(base)}]]);
 const ref=(path:string):any=>({path,collection:(name:string)=>({doc:(id:string)=>ref(path+'/'+name+'/'+id)})});
 const tx={get:vi.fn(async(r:any)=>({exists:docs.has(r.path),data:()=>docs.get(r.path)}))};
 const db={collection:(name:string)=>({doc:(id:string)=>ref(name+'/'+id)}),runTransaction:async(fn:any)=>fn(tx)};
 return {db,tx,docs};
}
describe('Read-only three-way library sync preview',()=>{
 it('detects either catalog key change even when originalKey is populated',()=>{
  const prior={...base,originalKey:'C'};
  expect(compareLibraryRevisions(prior,prior,{...prior,key:'D'})).toContainEqual({field:'chords',state:'chart_review'});
  expect(compareLibraryRevisions(prior,prior,{...prior,originalKey:'D'})).toContainEqual({field:'chords',state:'chart_review'});
 });
 it('distinguishes local changes, catalog changes, agreement and conflicts, and flags chart changes',()=>{
  const states=Object.fromEntries(compareLibraryRevisions(base,{...local,artist:'Local artist',videoUrl:'https://example.com/new'}, {...current,title:'Novo',videoUrl:'https://example.com/new'}).map(f=>[f.field,f.state]));
  expect(states).toMatchObject({title:'catalog_only',artist:'local_only',lyrics:'conflict',chords:'chart_review',videoUrl:'converged'});
 });
 it('uses authenticated tenant and exact historical baseline without returning any historical content',async()=>{
  const {db,tx}=setup();
  const preview=await readLibrarySyncPreview(db,tx,'org1','s1');
  expect(preview).toMatchObject({status:'update_available',importedRevision:1,latestRevision:2});
  expect(preview.fields).toContainEqual({field:'lyrics',state:'conflict'});
  expect(JSON.stringify(preview)).not.toMatch(/Original|Corrigida|private|Local/);
  await expect(readLibrarySyncPreview(db,tx,'org2','s1')).rejects.toThrow('SONG_NOT_FOUND');
 });
 it('never reads history of a restricted record and refuses missing or tampered baselines',async()=>{
  const {db,tx,docs}=setup();
  docs.set('globalSongs/g1',{...current,rightsStatus:'restricted'});
  expect((await readLibrarySyncPreview(db,tx,'org1','s1')).status).toBe('catalog_unavailable');
  expect(tx.get).toHaveBeenCalledTimes(2);
  docs.set('globalSongs/g1',current);
  docs.delete('globalSongs/g1/revisions/1');
  expect((await readLibrarySyncPreview(db,tx,'org1','s1')).status).toBe('baseline_missing');
  docs.set('globalSongs/g1/revisions/1',{revision:1,digest:sourceSnapshotDigest(base),snapshot:{...globalRevisionSnapshot(base),lyrics:'tampered'}});
  expect((await readLibrarySyncPreview(db,tx,'org1','s1')).status).toBe('baseline_mismatch');
 });
 it('rejects active global support without tenant role, inactive membership and foreign songs',async()=>{
  const {db}=setup();
  let route:any;
  const app={get:(_p:any,fn:any)=>{route=fn;},post:()=>{}};
  const authorize=vi.fn(async()=>({context:{isActive:true,isOwner:false,organizationRole:null}} as any));
  registerLibrarySyncPreview(app,db,{},authorize);
  const res:any={code:200,setHeader:vi.fn(),status(n:number){this.code=n;return this;},json(v:any){this.payload=v;return this;}};
  const req={params:{organizationId:'org1',songId:'s1'},headers:{authorization:'Bearer test'}};
  await route(req,res);expect(res.code).toBe(403);
  authorize.mockResolvedValueOnce({context:{isActive:false,isOwner:false,organizationRole:'admin'}});
  await route(req,res);expect(res.code).toBe(403);
  authorize.mockResolvedValueOnce({context:{isActive:true,isOwner:true,organizationRole:'owner'}});
  res.code=200;await route(req,res);expect(res.payload.status).toBe('update_available');
 });
});

afterEach(()=>vi.unstubAllEnvs());
describe('Selective sync application',()=>{
 function writable(){
   const {db,tx,docs}=setup();
   docs.set('songs/s1',{...local,lyrics:base.lyrics,selectedKey:'F',bpm:90});
   docs.set('globalSongs/g1',{...current,chords:base.chords,rightsStatus:'authorized',rightsValidUntil:null});
   let used=false;
   const original=db.collection;
   (db as any).collection=(name:string)=>{
     if(name==='scales')return {where:()=>({limit:()=>({path:'scales-query'})})};
     if(name==='organizations')return {doc:()=>({collection:()=>({doc:()=>({path:'audit'})})})};
     return original(name);
   };
   const get=tx.get;
   tx.get=vi.fn(async(r:any)=>r.path==='scales-query'?{empty:!used}:get(r)) as any;
   const writes:Record<string,any>={};
   Object.assign(tx,{update:(r:any,data:any)=>{writes[r.path]=data;},set:(r:any,data:any)=>{writes[r.path]=data;}});
   return {db,tx,docs,writes,markUsed:()=>{used=true;}};
 }
 it('default rollout is disabled, then permits explicit text change without touching private fields or keys',async()=>{
  const {db,tx,writes}=writable();
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','false');
  await expect(applyLibrarySync(db,tx,'org1','s1','owner','x',['lyrics'],'stamp')).rejects.toThrow('SYNC_APPLY_DISABLED');
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','true');
  const preview:any=await readLibrarySyncPreview(db,tx,'org1','s1');
  expect(preview.applyPlan.changes).toEqual([{field:'lyrics',before:'Original',after:'Corrigida'}]);
  expect(await applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['lyrics'],'stamp')).toMatchObject({success:true,baselineAdvanced:true});
  expect(writes['songs/s1']).toMatchObject({lyrics:'Corrigida',originGlobalRevision:2,updatedAt:'stamp'});
  for(const key of ['key','selectedKey','bpm','bandNotes','chords','organizationId'])expect(writes['songs/s1']).not.toHaveProperty(key);
  expect(writes.audit).toMatchObject({actorUid:'owner',fields:['lyrics'],songId:'s1'});
 });
 it('refuses stale preview, chart changes, cross-tenant source and any scale reference',async()=>{
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','true');
  const {db,tx,docs,writes,markUsed}=writable();
  const preview:any=await readLibrarySyncPreview(db,tx,'org1','s1');
  await expect(applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['chords'],'stamp')).rejects.toThrow('INVALID_SYNC_SELECTION');
  await expect(applyLibrarySync(db,tx,'org2','s1','owner',preview.applyPlan.token,['lyrics'],'stamp')).rejects.toThrow('SONG_NOT_FOUND');
  docs.set('songs/s1',{...docs.get('songs/s1'),lyrics:'Local edit'});
  await expect(applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['lyrics'],'stamp')).rejects.toThrow('SYNC_PLAN_CHANGED');
  docs.set('songs/s1',{...local,lyrics:base.lyrics,selectedKey:'F',bpm:90});
  markUsed();
  expect((await readLibrarySyncPreview(db,tx,'org1','s1') as any).applyPlan).toBeUndefined();
  await expect(applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['lyrics'],'stamp')).rejects.toThrow('SYNC_PLAN_CHANGED');
  expect(writes).toEqual({});
 });
 it('requires an explicit choice before replacing a local text conflict',async()=>{
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','true');
  const {db,tx,docs,writes}=writable();
  docs.set('songs/s1',{...docs.get('songs/s1'),lyrics:'Local edit'});
  const preview:any=await readLibrarySyncPreview(db,tx,'org1','s1');
  expect(preview.applyPlan.changes).toEqual([{field:'lyrics',before:'Local edit',after:'Corrigida',conflict:true}]);
  await expect(applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,[],'stamp')).rejects.toThrow('INVALID_SYNC_SELECTION');
  expect(writes).toEqual({});
  await applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['lyrics'],'stamp');
  expect(writes['songs/s1'].lyrics).toBe('Corrigida');
 });
 it('applies only verified unedited same-content-key charts without changing performance settings',async()=>{
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','true');
  const {db,tx,docs,writes}=writable();
  const verified={chordContentKey:'C'};
  docs.set('songs/s1',{...docs.get('songs/s1'),metadata:verified});
  docs.set('globalSongs/g1',{...current,chordContentKey:verified.chordContentKey,rightsStatus:'authorized',rightsValidUntil:null});
  const preview:any=await readLibrarySyncPreview(db,tx,'org1','s1');
  expect(preview.applyPlan.changes).toContainEqual({field:'chords',before:'C G',after:'C F'});
  docs.set('songs/s1',{...docs.get('songs/s1'),metadata:{chordContentKey:'D'}});
  await expect(applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['chords'],'stamp')).rejects.toThrow('SYNC_PLAN_CHANGED');
  docs.set('songs/s1',{...docs.get('songs/s1'),metadata:verified,chords:'C D'});
  expect((await readLibrarySyncPreview(db,tx,'org1','s1') as any).applyPlan.changes.map((f:any)=>f.field)).not.toContain('chords');
  docs.set('songs/s1',{...docs.get('songs/s1'),chords:base.chords});
  expect((await applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['chords','lyrics'],'stamp')).baselineAdvanced).toBe(true);
  expect(writes['songs/s1']).toMatchObject({chords:'C F',originGlobalRevision:2});
  for(const key of ['key','originalKey','selectedKey','metadata','bpm','bandNotes'])expect(writes['songs/s1']).not.toHaveProperty(key);
 });
 it('keeps the old baseline when chart or other global changes remain unresolved',async()=>{
  vi.stubEnv('MUSICSCALE_LIBRARY_SYNC_APPLY_ENABLED','true');
  const {db,tx,docs,writes}=writable();
  docs.set('globalSongs/g1',{...current,rightsStatus:'authorized',rightsValidUntil:null});
  const preview:any=await readLibrarySyncPreview(db,tx,'org1','s1');
  expect((await applyLibrarySync(db,tx,'org1','s1','owner',preview.applyPlan.token,['lyrics'],'stamp')).baselineAdvanced).toBe(false);
  expect(writes['songs/s1']).not.toHaveProperty('originGlobalRevision');
 });
});
