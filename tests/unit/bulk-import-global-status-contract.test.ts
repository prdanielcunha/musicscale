import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function readSource(relativePath: string) {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('P4 bulk import global status contract', () => {
  const bulkSource = readSource('services/server/bulkImportService.ts');
  const librarySource = readSource('services/globalLibraryService.ts');
  const typesSource = readSource('types.ts');

  it('uses the canonical active status when bulk import creates a global song', () => {
    expect(bulkSource).toContain("payload.status = 'active';");
    expect(bulkSource).not.toContain("payload.status = 'published';");
  });

  it('matches the GlobalSong status vocabulary', () => {
    expect(typesSource).toContain("status: 'active' | 'draft';");
    expect(librarySource).toContain("updateGlobalSongStatus = async (_songId: string, _status: 'active' | 'draft'");
    expect(librarySource).toContain("throw new Error('GLOBAL_PUBLICATION_REQUIRES_CURATION')");
  });

  it('keeps newly imported songs visible to the Living Library active-only read contract', () => {
    expect(librarySource).toContain("uniqueCandidates.filter(s => s.status === 'active')");
    expect(librarySource).toContain("snapshot.docs.filter(docSnap => (docSnap.data() as any).status === 'active')");
    expect(librarySource).toContain("activeDocs.slice(0, pageSize)");
    // Active publication is now owned by the guarded server rather than SDK.
    expect(bulkSource).toContain("payload.status = 'active';");
    expect(librarySource).not.toContain('setDoc(');
  });
});
