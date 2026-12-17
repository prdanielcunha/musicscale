import {describe,expect,it} from 'vitest';
import type {GlobalSong} from '../../types';
import {groupLibraryResults,selectRelatedVersions,verifiedWorkId,isLibrarySongAvailable} from '../../utils/libraryWorkGrouping';
const song=(id:string,workId:string,resolution:'verified'|'provisional'='verified',extra:Partial<GlobalSong>={}):GlobalSong=>({
  id,title:'Canto',artist:'Autor',status:'active',importCount:0,musicIdentity:{schemaVersion:1,workId,lyricsId:'lyrics_'+id,versionId:'v_'+id,arrangementId:'a_'+id,resolution},...extra
} as GlobalSong);
describe('Verified composition grouping',()=>{
 it('groups only verified relationships and preserves the independent ranked records',()=>{
  const a=song('a','work1'),b=song('b','work2'),c=song('c','work1'),d=song('d','work1','provisional');
  const output=groupLibraryResults([a,b,c,d].map((song,i)=>({song,score:100-i})));
  expect(output.map(r=>r.song.id)).toEqual(['a','c','b','d']);
  expect(output.map(r=>[r.groupStart,r.groupSize])).toEqual([[true,2],[false,2],[false,1],[false,1]]);
  expect(output.map(r=>r.score)).toEqual([100,98,99,97]);
 });
 it('never groups unrelated works based on identical title or language',()=>{
  const a=song('a','one'),b=song('b','two');
  expect(groupLibraryResults([{song:a},{song:b}]).every(r=>!r.groupStart)).toBe(true);
  expect(verifiedWorkId({...a,musicIdentity:undefined})).toBeNull();
 });
 it('excludes duplicates, self, restricted and expired records and unverified associations',()=>{
  const a=song('a','work'),b=song('b','work'),c=song('c','work','provisional');
  const restricted=song('d','work','verified',{rightsStatus:'restricted'});
  const expired=song('e','work','verified',{rightsValidUntil:100});
  expect(selectRelatedVersions([a,b,b,c,restricted,expired,song('f','other')],'work','a',100)).toEqual([b]);
  expect(isLibrarySongAvailable(expired,100)).toBe(false);
 });
});
