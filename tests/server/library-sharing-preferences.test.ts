import {describe,it,expect,vi} from 'vitest';
import {organizationAllowsLibrarySharing,LIBRARY_SHARING_NOTICE_VERSION} from '../../utils/songDiscovery/librarySharingPolicy';
import {changeLibrarySharingPreference,registerLibrarySharingPreferences} from '../../services/server/librarySharingPreferences';
import {SongDiscoveryInboxService} from '../../services/server/songDiscoveryInboxService';
function setup(){
 const docs=new Map<string,any>();
 let n=0;
 const ref=(path:string):any=>({path,get:async()=>({exists:docs.has(path),data:()=>docs.get(path)}),collection:(name:string)=>coll(path+'/'+name)});
 const coll=(path:string):any=>({doc:(id?:string)=>ref(path+'/'+(id||'audit'+ ++n))});
 const tx={get:async(r:any)=>r.get(),set:(r:any,v:any)=>docs.set(r.path,v),update:(r:any,v:any)=>docs.set(r.path,{...docs.get(r.path),...v})};
 return {db:{collection:coll,runTransaction:async(fn:any)=>fn(tx)},docs,tx};
}
const grant={enabled:true,expectedRevision:0,noticeVersion:LIBRARY_SHARING_NOTICE_VERSION,acknowledged:true};
describe('Organization-controlled sharing preference',()=>{
 it('fails closed by default, rejects stale or unacknowledged changes, audits consent and revocation',async()=>{
  const {db,tx,docs}=setup();
  expect(await organizationAllowsLibrarySharing(db,'org1')).toBe(false);
  await expect(changeLibrarySharingPreference(db,tx,'org1','owner',{...grant,acknowledged:false},'stamp')).rejects.toThrow('INVALID_SHARING_PREFERENCE');
  expect(docs.size).toBe(0);
  await expect(changeLibrarySharingPreference(db,tx,'org1','owner',grant,'stamp')).resolves.toMatchObject({enabled:true,revision:1});
  expect(await organizationAllowsLibrarySharing(db,'org1')).toBe(true);
  expect(await organizationAllowsLibrarySharing(db,'org2')).toBe(false);
  await expect(changeLibrarySharingPreference(db,tx,'org1','owner',{enabled:false,expectedRevision:0},'stamp')).rejects.toThrow('SHARING_PREFERENCE_CHANGED');
  await expect(changeLibrarySharingPreference(db,tx,'org1','owner',{enabled:false,expectedRevision:1},'stamp')).resolves.toMatchObject({enabled:false,revision:2});
  expect(await organizationAllowsLibrarySharing(db,'org1')).toBe(false);
  expect([...docs].filter(([path])=>path.startsWith('globalLibrarySharingAudit/')).map(([,v])=>v.enabled)).toEqual([true,false]);
 });
 it('does not enqueue privately owned songs without an explicit current preference',async()=>{
  const {db,tx,docs}=setup();const inbox=new SongDiscoveryInboxService(db);
  const local={title:'Test song',artist:'Test writer',organizationId:'org1'};
  docs.set('songs/s1',local);docs.set('songs/s2',local);
  expect(await inbox.registerInboxRecord('s1','org1',local)).toMatchObject({outcome:'ignored',reason:'SHARING_NOT_AUTHORIZED'});
  expect(docs.has('songDiscoveryInbox/org1_s1')).toBe(false);
  await changeLibrarySharingPreference(db,tx,'org1','owner',grant,'stamp');
  expect(await inbox.registerInboxRecord('s1','org1',local)).toMatchObject({outcome:'queued'});
  await changeLibrarySharingPreference(db,tx,'org1','owner',{enabled:false,expectedRevision:1},'stamp');
  expect(await inbox.registerInboxRecord('s2','org1',local)).toMatchObject({outcome:'ignored'});
  expect(docs.has('songDiscoveryInbox/org1_s2')).toBe(false);
 });
 it('does not grant global admins without tenant roles, ordinary members or inactive admins access',async()=>{
  const {db,docs}=setup();let handler:any;
  const authorize=vi.fn();registerLibrarySharingPreferences({get:()=>{},post:(_p:any,fn:any)=>{handler=fn;}},db,{},authorize);
  const req={headers:{authorization:'Bearer test'},params:{organizationId:'org1'},body:grant};
  const res:any={code:200,setHeader:vi.fn(),status(n:number){this.code=n;return this;},json(v:any){this.payload=v;return this;}};
  for(const a of [{uid:'global',systemRole:'ceo',organizationRole:null,isOwner:false,isActive:true},
    {uid:'member',organizationRole:'member',isOwner:false,isActive:true},{uid:'admin',organizationRole:'admin',isOwner:false,isActive:false}]){
   authorize.mockResolvedValueOnce({context:a});await handler(req,res);expect(res.code).toBe(403);
  }
  expect(docs.size).toBe(0);
  res.code=200;authorize.mockResolvedValueOnce({context:{uid:'owner',isActive:true,isOwner:true,organizationRole:'owner'}});
  await handler(req,res);expect(res.payload).toMatchObject({enabled:true,revision:1});expect(res.code).toBe(200);
 });
});
