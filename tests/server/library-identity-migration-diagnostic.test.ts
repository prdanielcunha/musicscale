import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnoseIdentity, planIdentityMigration, registerLibraryIdentityMigrationDiagnostic } from '../../services/server/libraryIdentityMigrationDiagnostic';
import { ensureMusicIdentity } from '../../utils/songDiscovery/musicIdentity';
const base = {title:'Canto', lyrics:'Letra', chords:'C G'};
describe('Read-only identity migration diagnostic', () => {
  it('distinguishes missing identities, invalid existing relationships and missing revisions', () => {
    const musicIdentity = ensureMusicIdentity('g1',base);
    expect(diagnoseIdentity(base)).toBe('missing_identity');
    expect(diagnoseIdentity({...base,musicIdentity})).toBe('missing_revision');
    expect(diagnoseIdentity({...base,musicIdentity,revision:1})).toBe('ready');
    expect(diagnoseIdentity({...base,musicIdentity:{...musicIdentity,workId:''},revision:1})).toBe('manual_review');
    expect(diagnoseIdentity({...base,musicIdentity:{...musicIdentity,lyricsId:null},revision:1})).toBe('manual_review');
  });
  it('returns a limited metadata-only page and rejects support',async()=>{
    let handler:any;
    const app={get:(_path:any,_middleware:any,fn:any)=>handler=fn,post:()=>{}};
    const query:any={orderBy:()=>query,limit:vi.fn(()=>query),startAfter:()=>query,get:async()=>({docs:[{id:'g1',data:()=>base},{id:'g2',data:()=>base}]})};
    const db={collection:()=>query};
    registerLibraryIdentityMigrationDiagnostic(app,db,{firestore:{FieldPath:{documentId:()=> '__name__'}}},()=>{});
    const response:any={setHeader:vi.fn(),statusCode:200,status(n:number){this.statusCode=n;return this;},json(data:any){this.payload=data;return this;}};
    await handler({query:{limit:1},ecosystemContext:{systemRole:'ceo'}},response);
    expect(query.limit).toHaveBeenCalledWith(2);
    expect(response.payload).toMatchObject({dryRun:true,processed:1,rows:[{id:'g1',classification:'missing_identity'}],hasMore:true,nextCursor:'g1'});
    expect(JSON.stringify(response.payload)).not.toContain('Letra');
    await handler({query:{},ecosystemContext:{systemRole:'ecosystem_support'}},response);
    expect(response.statusCode).toBe(403);
  });
});

afterEach(()=>vi.unstubAllEnvs());
describe('Controlled catalog metadata initialization',()=>{
 it('only plans missing fields, preserves verified relationships and rejects malformed revisions',()=>{
  const plan=planIdentityMigration('g1',base)!;
  expect(plan.patch).toEqual({musicIdentity:ensureMusicIdentity('g1',base),revision:1});
  expect(plan.planToken).toMatch(/^[a-f0-9]{64}$/);
  expect(planIdentityMigration('g1',{...base,lyrics:'changed'})?.planToken).not.toBe(plan.planToken);
  const musicIdentity={...ensureMusicIdentity('g1',base),workId:'known-work',resolution:'verified'};
  expect(planIdentityMigration('g1',{...base,musicIdentity})?.patch).toEqual({revision:1});
  expect(planIdentityMigration('g1',{...base,revision:0})).toBeNull();
  expect(planIdentityMigration('g1',{...base,musicIdentity:{...musicIdentity,workId:''}})).toBeNull();
 });
 it('is disabled by default; when enabled writes only planned fields and rejects stale plans',async()=>{
  let handler:any;
  const rows=new Map<string,any>([['g1',{...base,status:'active'}],['g2',{...base,status:'active'}]]);
  const audit=vi.fn();
  const app={get:()=>{},post:(_path:any,_middleware:any,fn:any)=>handler=fn};
  const db={collection:(name:string)=>({doc:(id?:string)=>({id:id||'audit',name})}),
    runTransaction:async(fn:any)=>fn({get:async(ref:any)=>({exists:rows.has(ref.id),data:()=>rows.get(ref.id)}),
      update:(ref:any,patch:any)=>rows.set(ref.id,{...rows.get(ref.id),...patch}),set:audit})};
  registerLibraryIdentityMigrationDiagnostic(app,db,{firestore:{FieldValue:{serverTimestamp:()=> 'stamp'}}},()=>{});
  const response:any={setHeader:vi.fn(),statusCode:200,status(n:number){this.statusCode=n;return this;},json(data:any){this.payload=data;return this;}};
  const actor={uid:'admin1',systemRole:'ceo'};
  const row={id:'g1',planToken:planIdentityMigration('g1',rows.get('g1'))!.planToken};
  const second={id:'g2',planToken:planIdentityMigration('g2',rows.get('g2'))!.planToken};
  vi.stubEnv('MUSICSCALE_LIBRARY_IDENTITY_MIGRATION_ENABLED','false');
  await handler({body:{rows:[row]},ecosystemContext:actor},response);
  expect(response.statusCode).toBe(503);
  expect(audit).not.toHaveBeenCalled();
  vi.stubEnv('MUSICSCALE_LIBRARY_IDENTITY_MIGRATION_ENABLED','true');
  await handler({body:{rows:[row]},ecosystemContext:actor},response);
  expect(response.payload.error).toBe('VERIFIED_BACKUP_REQUIRED');
  expect(audit).not.toHaveBeenCalled();
  vi.stubEnv('MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF','verified-test-backup');
  rows.set('g2',{...rows.get('g2'),lyrics:'edited'});
  await handler({body:{rows:[row,second],backupRef:'verified-test-backup'},ecosystemContext:actor},response);
  expect(response.statusCode).toBe(409);
  expect(rows.get('g1').musicIdentity).toBeUndefined();
  response.statusCode=200;
  await handler({body:{rows:[row],backupRef:'verified-test-backup'},ecosystemContext:actor},response);
  expect(response.statusCode).toBe(200);
  expect(rows.get('g1')).toMatchObject({...base,status:'active',revision:1,musicIdentity:ensureMusicIdentity('g1',base)});
  expect(audit).toHaveBeenCalledTimes(1);
  await handler({body:{rows:[row],backupRef:'verified-test-backup'},ecosystemContext:actor},response);
  expect(response.payload.results).toEqual([{id:'g1',status:'already_ready'}]);
  expect(audit).toHaveBeenCalledTimes(1);
 });
});
