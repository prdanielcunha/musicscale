import { describe, expect, it, vi } from 'vitest';
import { diagnoseIdentity, registerLibraryIdentityMigrationDiagnostic } from '../../services/server/libraryIdentityMigrationDiagnostic';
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
    const app={get:(_path:any,_middleware:any,fn:any)=>handler=fn};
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
