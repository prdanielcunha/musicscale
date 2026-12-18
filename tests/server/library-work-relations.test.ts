import {describe,expect,it} from 'vitest';
import {planWorkRelation,relationReviewToken} from '../../services/server/libraryWorkRelations';
import {ensureMusicIdentity} from '../../utils/songDiscovery/musicIdentity';
const song=(id:string,language:string)=>({title:'Canto',artist:'Autor',lyrics:'Letra '+language,chords:'C G',language,status:'active',revision:1,musicIdentity:ensureMusicIdentity(id,{lyrics:'Letra',chords:'C G'})});
describe('Curated work relations',()=>{
 it('relates translations without merging distinct lyrics, versions, arrangements or record IDs',()=>{
  const a=song('a','pt'),b=song('b','es');
  const p=planWorkRelation('a',a,'b',b,'translation');
  expect(p.sourceIdentity).toEqual({...a.musicIdentity,workId:b.musicIdentity.workId,resolution:'verified'});
  expect(p.targetIdentity).toEqual({...b.musicIdentity,resolution:'verified'});
  expect(p.previousWorkId).toBe(a.musicIdentity.workId);
  expect(p.sourceIdentity.lyricsId).not.toBe(p.targetIdentity.lyricsId);
 });
 it('refuses verified merges and restricted records',()=>{
  const a=song('a','pt'),b=song('b','es');
  expect(()=>planWorkRelation('a',{...a,musicIdentity:{...a.musicIdentity,resolution:'verified'}},'b',b,'same_work')).toThrow('VERIFIED_WORK_MERGE_REQUIRED');
  expect(()=>planWorkRelation('a',{...a,rightsStatus:'restricted'},'b',b,'same_work')).toThrow('SONG_NOT_EDITABLE');
 });
 it('binds review token to content and identity',()=>{
  const a=song('a','pt');
  expect(relationReviewToken('a',a)).not.toBe(relationReviewToken('a',{...a,lyrics:'Outra letra'}));
  expect(relationReviewToken('a',a)).not.toBe(relationReviewToken('a',{...a,musicIdentity:{...a.musicIdentity,workId:'other'}}));
 });
});
