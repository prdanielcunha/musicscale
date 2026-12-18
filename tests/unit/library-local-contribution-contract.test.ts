import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('Library contribution boundary',()=>{
 it('uses the tenant repertoire for manual and AI contributions instead of direct global publication',()=>{
  const source=readFileSync('pages/LibraryPage.tsx','utf8');
  const save=source.slice(source.indexOf('const handleSaveGlobalSong'),source.indexOf('const handleDeleteGlobalSong'));
  expect(save).toContain('await api.songs.create(songData as any)');
  expect(save).not.toContain('api.submitToGlobal');
  expect(save).toContain('!canContributeLocally');
  expect(source).toContain("onClick={() => navigate('/backup')}");
  expect(source).toContain("t('library.contribution_local_hint')");
  expect(source).toContain('saveToOrganization: true,\n            saveToGlobalLibrary: false,');
 });
});
