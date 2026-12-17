import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('Independent review regression contracts',()=>{
 it('does not fall back to client writes after authoritative cross-org import failure',()=>{
  const ui=readFileSync('components/admin/AdminCrossOrgImportModal.tsx','utf8');
  expect(ui).toContain('await performServerImport()');
  expect(ui).toContain('if (!response.ok || !data.success)');
  expect(ui).not.toMatch(/writeBatch|batch\.set|batch\.update|performClientSideImport/);
 });
 it('persists the complete prior global revision before legacy merge updates',()=>{
  const server=readFileSync('server.ts','utf8');
  const merge=server.slice(server.indexOf('app.post("/api/curation/merge"'),server.indexOf('app.post("/api/admin/organization-songs-count"'));
  expect(merge).toContain('await prepareGlobalRevisionHistory(t,globalSongRef,globalSongData');
  expect(merge.indexOf('writeHistory();')).toBeLessThan(merge.indexOf('t.update(globalSongRef, updatesOfGlobalSong)'));
 });
});