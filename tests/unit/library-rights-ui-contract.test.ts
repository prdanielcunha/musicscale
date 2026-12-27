import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {curationTranslations} from '../../locales/curation';
describe('Rights restriction administration',()=>{
 it('exposes a distinct restricted-content action with evidence and exact revision',()=>{
  const ui=readFileSync('components/curation/GlobalSongCatalog.tsx','utf8');
  expect(ui).toContain('isGlobalAdmin&&');
  expect(ui).toContain('/restrict-rights');
  expect(ui).toContain('expectedRevision:restricting.revision');
  expect(ui).toContain('restrictionConfirmed');
  expect(ui).toContain('evidenceRef:evidenceRef.trim()');
  for(const locale of Object.values(curationTranslations))expect(locale.rights.verify).toBeTruthy();
 });
 it('keeps restriction cases and blocks private and prevents client overwrite of a restricted record',()=>{
  const rules=readFileSync('firestore.rules','utf8');
  const catalog=rules.slice(rules.indexOf('match /globalSongs/{id}'),rules.indexOf('match /globalLibraryCandidates/{candidateId}'));
  expect(catalog).toContain('allow create, update, delete: if false;');
  expect(rules).toContain('noClientLibraryLink()');
  expect(rules).toContain('unchangedLibraryLink()');
  for(const path of ['globalLibraryRightsCases/{caseId}','globalLibraryRightsBlocks/{fingerprint}'])
   expect(rules).toContain('match /'+path+' {\n      allow read, write: if false;');
 });
});
