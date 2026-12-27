import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
describe('Library client integrity',()=>{
 it('uses audited archive instead of hard delete and sends only catalog IDs',()=>{
  const client=readFileSync('services/globalLibraryService.ts','utf8');
  expect(client).not.toContain('deleteDoc(');
  expect(client).toContain('/api/curation/global-songs/bulk-archive');
  expect(readFileSync('services/usageService.ts','utf8')).toContain('selectedSongs: selectedSongs.map(song => ({ id: song.id }))');
 });
});
