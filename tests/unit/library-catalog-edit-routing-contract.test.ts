import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('Catalog edit routing',()=>{
 it('routes both editors and metadata changes through server history',()=>{
  const client=readFileSync('services/globalLibraryService.ts','utf8');
  const catalog=readFileSync('services/server/globalCurationCatalog.ts','utf8');
  expect(client).toContain("const body: Record<string, unknown> = { expectedRevision }");
  expect(client).toContain("catalogWrite('/api/curation/global-songs/bulk-metadata'");
  expect(catalog).toContain('assertCatalogEditable(prior, expectedRevision)');
  expect(catalog).toContain('await prepareGlobalRevisionHistory');
  expect(readFileSync('pages/LibraryPage.tsx','utf8')).toContain('songToEdit.revision ?? 1');
  expect(readFileSync('components/curation/GlobalSongCatalog.tsx','utf8')).toContain('expectedRevision: editing.revision');
 });
});
