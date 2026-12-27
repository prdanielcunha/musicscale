import { describe,expect,it,vi,afterEach } from 'vitest';
import { prepareScaleReaderRevisionPins,readScaleReaderRevision,SCALE_READER_REVISIONS } from '../../services/server/scale/scaleReaderRevision';
import { registerScaleReaderMigration } from '../../services/server/scale/scaleReaderMigration';
import { registerScaleReaderRevisionRoute } from '../../services/server/scale/scaleReaderRevisionRoute';
import { projectScaleReaderSong, sanitizeCachedReaderSong } from '../../utils/scaleReaderRevisionProjection';

const song={id:'s1',organizationId:'orgA',title:'Test work',artist:'Test author',lyrics:'Earlier text',chords:'C G',
  key:'C',selectedKey:'C',originalKey:'C',metadata:{chordContentKey:'C',private:'omit'},tagIds:[],tags:[],
  bandNotes:'private notes',status:'active',originGlobalSongId:'g1'};
const scale={id:'scale1',organizationId:'orgA',status:'published',songIds:['s1']};
function fixture(){
  const docs=new Map<string,any>([['songs/s1',song],['scales/scale1',scale],['globalSongs/g1',{status:'active',rightsStatus:'authorized',rightsValidUntil:null}]]);
  const ref=(path:string)=>({path,id:path.split('/').pop()});
  const db={collection:(name:string)=>({doc:(id:string)=>ref(name+'/'+id),orderBy:()=>({limit:()=>({get:async()=>({docs:[{id:'scale1'}]})})})}),
    runTransaction:async(fn:any)=>{
      let wrote=false;const writes:Array<()=>void>=[];
      const result=await fn({get:async(r:any)=>{
        if(wrote)throw Error('read after write');return {exists:docs.has(r.path),data:()=>docs.get(r.path)};
      },update:(r:any,v:any)=>{wrote=true;writes.push(()=>docs.set(r.path,{...docs.get(r.path),...v}));},create:(r:any,v:any)=>{wrote=true;writes.push(()=>{if(docs.has(r.path))throw Error('duplicate');docs.set(r.path,v);});}});
      writes.forEach(w=>w());return result;
    }};
  return {docs,db};
}
afterEach(()=>vi.unstubAllEnvs());
describe('persistent scale reader revisions',()=>{
  it('defaults off for legacy scales and creates immutable deduplicated versions when enabled',async()=>{
    const {docs,db}=fixture();
    vi.stubEnv('MUSICSCALE_SCALE_READER_PINNING_ENABLED','false');
    expect(await db.runTransaction(tx=>prepareScaleReaderRevisionPins(db,tx,'orgA',scale as any,['s1'],'stamp'))).toBeNull();
    vi.stubEnv('MUSICSCALE_SCALE_READER_PINNING_ENABLED','true');
    const first=await db.runTransaction(async tx=>{
      const p=await prepareScaleReaderRevisionPins(db,tx,'orgA',scale as any,['s1'],'stamp');
      p!.write();return p!;
    });
    const pinned={...scale,readerRevisionIds:first.readerRevisionIds};
    const id=first.readerRevisionIds.s1;
    expect(docs.get(SCALE_READER_REVISIONS+'/'+id).content).not.toHaveProperty('bandNotes');
    expect(docs.get(SCALE_READER_REVISIONS+'/'+id).content.metadata).toEqual({chordContentKey:'C'});
    docs.set('songs/s1',{...song,lyrics:'New text',chords:'C F'});
    const second=await db.runTransaction(async tx=>{
      const p=await prepareScaleReaderRevisionPins(db,tx,'orgA',pinned as any,['s1'],'stamp2');
      p!.write();return p!;
    });
    expect(second.readerRevisionIds.s1).toBe(id);
    const version=await db.runTransaction(tx=>readScaleReaderRevision(db,tx,'orgA',pinned as any,'s1',id));
    expect(version?.content.lyrics).toBe('Earlier text');
    const projected=projectScaleReaderSong(docs.get('songs/s1'),pinned as any,version);
    expect(projected.lyrics).toBe('Earlier text');
    expect(projected.readerRevisionId).toBe(id);
    expect(projected.bandNotes).toBe(song.bandNotes);
    expect(sanitizeCachedReaderSong(projected,Date.now())).toMatchObject({lyrics:'Earlier text'});
    expect(sanitizeCachedReaderSong(projected,Date.now()+25*60*60*1000)).toMatchObject({lyrics:'',readerRevisionUnavailable:true});
    expect(projectScaleReaderSong(docs.get('songs/s1'),pinned as any,null)).toMatchObject({lyrics:'',chords:'',readerRevisionUnavailable:true});
    expect(await db.runTransaction(tx=>readScaleReaderRevision(db,tx,'orgB',pinned as any,'s1',id))).toBeNull();
    docs.set('globalSongs/g1',{status:'active',rightsStatus:'restricted'});
    expect(await db.runTransaction(tx=>readScaleReaderRevision(db,tx,'orgA',pinned as any,'s1',id))).toBeNull();
  });
  it('rejects a forged or altered revision and does not expose another tenant',async()=>{
    const {db,docs}=fixture();
    const p=await db.runTransaction(async tx=>{
      const plan=await prepareScaleReaderRevisionPins(db,tx,'orgA',scale as any,['s1'],'stamp',true);plan!.write();return plan!;
    });
    const pinId=p.readerRevisionIds.s1,pinned={...scale,readerRevisionIds:p.readerRevisionIds};
    const path=SCALE_READER_REVISIONS+'/'+pinId;
    const rec=docs.get(path);
    docs.set(path,{...rec,content:Object.fromEntries(Object.entries(rec.content).reverse())});
    expect(await db.runTransaction(tx=>readScaleReaderRevision(db,tx,'orgA',pinned as any,'s1',pinId))).not.toBeNull();
    docs.set(path,{...rec,content:{...rec.content,lyrics:'tampered'}});
    expect(await db.runTransaction(tx=>readScaleReaderRevision(db,tx,'orgA',pinned as any,'s1',pinId))).toBeNull();
    await expect(db.runTransaction(tx=>prepareScaleReaderRevisionPins(db,tx,'orgA',pinned as any,['s1'],'stamp'))).rejects.toThrow('READER_PIN_INTEGRITY_FAILURE');
  });
  it('authenticates the batch and matches every pin to the owning scale',async()=>{
    const {db,docs}=fixture();const plan=await db.runTransaction(async tx=>{
      const p=await prepareScaleReaderRevisionPins(db,tx,'orgA',scale as any,['s1'],'stamp',true);p!.write();return p!;
    });
    docs.set('scales/scale1',{...scale,readerRevisionIds:plan.readerRevisionIds});
    let handler:any;
    registerScaleReaderRevisionRoute({post:(_p:any,h:any)=>handler=h},db,{},async()=>({context:{isActive:true,isOwner:true,uid:'u1'}} as any),async()=>true);
    const call=async(org:string,id:string)=>{
      const res:any={statusCode:200,payload:null,setHeader:vi.fn(),status(n:number){this.statusCode=n;return this;},json(v:any){this.payload=v;return this;}};
      await handler({params:{organizationId:org},headers:{authorization:'Bearer test'},body:{items:[{scaleId:'scale1',songId:'s1',revisionId:id}]}},res);
      return res;
    };
    expect((await call('orgA',plan.readerRevisionIds.s1)).payload.revisions[0].version.content.lyrics).toBe('Earlier text');
    expect((await call('orgB',plan.readerRevisionIds.s1)).payload.revisions[0].version).toBeNull();
    expect((await call('orgA','f'.repeat(64))).payload.revisions[0].version).toBeNull();
  });
  it('dry-runs with no writes and requires verified backup before idempotent pin migration',async()=>{
    const {db,docs}=fixture();
    const handlers=new Map<string,any>();
    registerScaleReaderMigration({get:(_p:any,_m:any,h:any)=>handlers.set('GET',h),post:(_p:any,_m:any,h:any)=>handlers.set('POST',h)},
      db,{firestore:{FieldPath:{documentId:()=> 'id'},FieldValue:{serverTimestamp:()=> 'stamp'}}},()=>{});
    const call=async(method:string,body:any={})=>{
      const res:any={statusCode:200,payload:null,setHeader:vi.fn(),status(n:number){this.statusCode=n;return this;},json(v:any){this.payload=v;return this;}};
      await handlers.get(method)({query:{},body,ecosystemContext:{uid:'owner',systemRole:'ceo',hasCurationAccess:true}},res);
      return res;
    };
    const dry=await call('GET');
    expect(dry.payload.rows[0]).toMatchObject({classification:'eligible',songCount:1});
    expect(docs.get('scales/scale1')).toEqual(scale);
    const body={scaleId:'scale1',planToken:dry.payload.rows[0].planToken,backupRef:'backup-verified'};
    expect((await call('POST',body)).statusCode).toBe(503);
    vi.stubEnv('MUSICSCALE_SCALE_READER_MIGRATION_ENABLED','true');
    vi.stubEnv('MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF','backup-verified');
    docs.set('songs/s1',{...song,lyrics:'Changed'});
    expect((await call('POST',body)).statusCode).toBe(409);
    docs.set('songs/s1',song);
    expect((await call('POST',body)).payload.status).toBe('initialized');
    expect((await call('POST',body)).payload.status).toBe('already_applied');
    expect(docs.get('scales/scale1').songIds).toEqual(['s1']);
    expect(docs.get('scales/scale1').readerRevisionIds.s1).toMatch(/^[a-f0-9]{64}$/);
  });

});
