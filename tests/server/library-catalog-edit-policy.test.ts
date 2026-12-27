import {describe,expect,it} from 'vitest';
import {parseCatalogEdit,parseCatalogMetadata,assertCatalogEditable} from '../../services/server/libraryCatalogEditPolicy';
import {changedPublishedFields} from '../../utils/songDiscovery/revisionComparison';
describe('Catalog edit policy',()=>{
 it('rejects stale and restricted records',()=>{
  expect(()=>assertCatalogEditable({status:'active',revision:2},1)).toThrow('GLOBAL_REVISION_CHANGED');
  expect(()=>assertCatalogEditable({status:'active',rightsStatus:'restricted'},1)).toThrow('SONG_NOT_EDITABLE');
  expect(()=>assertCatalogEditable({status:'active',rightsValidUntil:1},1)).toThrow('SONG_NOT_EDITABLE');
  expect(()=>assertCatalogEditable({status:'active'},1)).not.toThrow();
 });
 it('allows only explicitly editable fields with expected revision',()=>{
  expect(parseCatalogEdit({expectedRevision:1,language:'es',lyrics:'Letra'})).toEqual({expectedRevision:1,body:{language:'es',lyrics:'Letra'}});
  for(const invalid of [{lyrics:'a'},{expectedRevision:1,organizationId:'private'},{expectedRevision:1,musicIdentity:{}},{expectedRevision:1,videoUrl:'javascript:alert(1)'},{expectedRevision:1,bpm:0}])expect(()=>parseCatalogEdit(invalid)).toThrow();
 });
 it('tracks changes to published language and URLs',()=>{
  expect(changedPublishedFields({language:'pt',videoUrl:'https://a.example'},{language:'en',videoUrl:'https://b.example'})).toEqual(['language','videoUrl']);
 });
 it('validates metadata batches',()=>{
  expect(parseCatalogMetadata({ids:['a'],language:'pt'}).ids).toEqual(['a']);
  for(const input of [{ids:['a','a'],language:'pt'},{ids:['a/b'],language:'pt'},{ids:['a'],language:'xx'},{ids:['a'],language:'pt',freshnessStatus:'new'}])expect(()=>parseCatalogMetadata(input)).toThrow();
 });
});
