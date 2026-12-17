import {describe,expect,it,vi} from 'vitest';
import {compareLibraryRevisions} from '../../utils/songDiscovery/librarySyncComparison';
import {readLibrarySyncPreview,registerLibrarySyncPreview} from '../../services/server/librarySyncPreview';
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
  const app={get:(_p:any,fn:any)=>{route=fn;}};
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
