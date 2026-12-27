import { describe, expect, it, vi, afterEach } from 'vitest';
import { registerLibraryRevisionRestore } from '../../services/server/libraryRevisionRestore';
import { globalRevisionSnapshot, globalRevisionIntegrityDigest } from '../../services/server/libraryRevisionHistory';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint';
import { rightsRestrictionKeys } from '../../services/server/libraryRightsGuard';

const current={title:'Test work',artist:'Test author',lyrics:'New text',chords:'C G',key:'C',originalKey:'C',
  chordContentKey:'C',status:'active',revision:3,rightsStatus:'authorized',rightsValidUntil:null,
  importCount:17,musicIdentity:{schemaVersion:1,workId:'work_stable',versionId:'version_stable',lyricsId:'lyrics_stable',arrangementId:'arrangement_stable',resolution:'verified'}};
const previous={...current,lyrics:'Earlier text',chords:'C F',revision:2};
const input={expectedRevision:3,restoreRevision:2,basis:'license',evidenceRef:'internal-license-17',confirmedRights:true};
function history(data:any,version=2){
  const snapshot=globalRevisionSnapshot(data);
  if(version===1)delete (snapshot as any).chordContentKey;
  return {revision:2,snapshot,digest:sourceSnapshotDigest(snapshot),
    ...(version===2?{schemaVersion:2,integrityDigest:globalRevisionIntegrityDigest(snapshot)}:{})};
}
function setup(){
  vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED','true');
  const docs=new Map<string,any>([['globalSongs/g1',current],['globalSongs/g1/revisions/2',history(previous)],
    ['songs/local',{organizationId:'orgA',originGlobalSongId:'g1',lyrics:'Local text'}]]);
  const handlers=new Map<string,any>();
  let audit=0;
  const ref=(path:string):any=>({path,id:path.split('/').pop(),collection:(name:string)=>({doc:(id?:string)=>ref(path+'/'+name+'/'+(id||'auto'+(++audit)))})});
  const db={collection:(name:string)=>({doc:(id?:string)=>ref(name+'/'+(id||'auto'+(++audit))),
    where:()=>({query:true})}),runTransaction:async(fn:any)=>{
      const writes:Array<()=>void>=[];let writing=false;
      const get=async(r:any)=>{
        if(writing)throw Error('read after write');
        if(r.query)return {docs:[]};
        return {exists:docs.has(r.path),data:()=>docs.get(r.path)};
      };
      const queue=(action:()=>void)=>{writing=true;writes.push(action);};
      const result=await fn({get,update:(r:any,data:any)=>queue(()=>docs.set(r.path,{...docs.get(r.path),...data})),
        set:(r:any,data:any)=>queue(()=>docs.set(r.path,data)),create:(r:any,data:any)=>queue(()=>{
          if(docs.has(r.path))throw Error('exists');docs.set(r.path,data);
        }),delete:(r:any)=>queue(()=>docs.delete(r.path))});
      writes.forEach(write=>write());return result;
    }};
  const app={get:(p:string,_m:any,h:any)=>handlers.set('GET '+p,h),post:(p:string,_m:any,h:any)=>handlers.set('POST '+p,h)};
  registerLibraryRevisionRestore(app,db,{firestore:{FieldValue:{serverTimestamp:()=> 'stamp'}}},()=>{});
  const call=async(action:string,body:any=input,role='ceo',method='POST',query:any={})=>{
    const res:any={statusCode:200,payload:null,setHeader:vi.fn(),status(code:number){this.statusCode=code;return this;},json(payload:any){this.payload=payload;return this;}};
    await handlers.get(method+' /api/curation/global-songs/:id/'+action)({params:{id:'g1'},body,query,
      ecosystemContext:{uid:'curator',systemRole:role,hasCurationAccess:true}},res);
    return res;
  };
  return {docs,call};
}
afterEach(()=>vi.unstubAllEnvs());
describe('global revision restoration',()=>{
  it('lists revision numbers without content or rights evidence',async()=>{
    const {call}=setup();
    const res=await call('revisions',{},'ceo','GET',{expectedRevision:3});
    expect(res.payload).toEqual({revisions:[2],nextBefore:null,publicationEnabled:true});
    expect((await call('revisions',{},'local_admin','GET',{expectedRevision:3})).statusCode).toBe(403);
  });
  it('requires fresh evidence and an exact preview, publishes new revision and preserves original content/history and local songs',async()=>{
    const {call,docs}=setup();
    expect((await call('restore-preview',{...input,confirmedRights:false})).statusCode).toBe(400);
    expect((await call('restore-preview',input,'ecosystem_support')).statusCode).toBe(403);
    const preview=await call('restore-preview');
    expect(preview.statusCode).toBe(200);
    expect(preview.payload.after).toMatchObject({lyrics:'Earlier text',chordContentKey:'C'});
    expect((await call('restore',{...input,token:preview.payload.token,evidenceRef:'changed-license'})).statusCode).toBe(409);
    const restored=await call('restore',{...input,token:preview.payload.token});
    expect(restored.payload).toEqual({success:true,revision:4});
    expect(docs.get('globalSongs/g1')).toMatchObject({lyrics:'Earlier text',revision:4,importCount:17,musicIdentity:current.musicIdentity});
    expect(docs.get('globalSongs/g1/revisions/3').snapshot.lyrics).toBe('New text');
    expect(docs.get('globalSongs/g1/revisions/2')).toEqual(history(previous));
    expect(docs.get('songs/local').lyrics).toBe('Local text');
    expect(docs.get('globalLibraryRightsGrants/g1/revisions/4')).toMatchObject({evidenceRef:input.evidenceRef,restoredFromRevision:2});
    expect(docs.get('globalSongs/g1')).not.toHaveProperty('evidenceRef');
    expect((await call('restore',{...input,token:preview.payload.token})).statusCode).toBe(409);
  });
  it('blocks stale/tampered/restricted snapshots and unverified legacy chart changes',async()=>{
    const {call,docs}=setup();
    const preview=await call('restore-preview');
    docs.set('globalSongs/g1',{...current,lyrics:'Concurrent change'});
    expect((await call('restore',{...input,token:preview.payload.token})).statusCode).toBe(409);
    docs.set('globalSongs/g1',current);
    const h=history(previous);
    docs.set('globalSongs/g1/revisions/2',{...h,snapshot:{...h.snapshot,chordContentKey:'D'}});
    expect((await call('restore-preview')).payload.error).toBe('HISTORY_CONFLICT');
    docs.set('globalSongs/g1/revisions/2',history(previous,1));
    expect((await call('restore-preview')).payload.error).toBe('CHART_KEY_UNVERIFIED');
    docs.set('globalSongs/g1/revisions/2',history({...current,lyrics:'Earlier text'},1));
    expect((await call('restore-preview')).statusCode).toBe(200);
    docs.set('globalLibraryRightsBlocks/'+rightsRestrictionKeys(current)[0],{reason:'restriction'});
    expect((await call('restore-preview')).payload.error).toBe('RIGHTS_RESTRICTION_REVIEW_REQUIRED');
    expect(docs.get('globalSongs/g1').revision).toBe(3);
  });
  it('does not restore a restricted current song or activate publication automatically',async()=>{
    const {call,docs}=setup();
    docs.set('globalSongs/g1',{...current,rightsStatus:'restricted'});
    expect((await call('restore-preview')).payload.error).toBe('SONG_NOT_EDITABLE');
    vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED','false');
    expect((await call('restore-preview')).statusCode).toBe(503);
  });
});
