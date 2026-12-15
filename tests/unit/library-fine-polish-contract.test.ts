import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
describe('Library fine polish', () => {
  for (const file of ['LibrarySongCard.tsx', 'LibrarySongListRow.tsx']) {
    it(`keeps keyboard-accessible preview, selection and explicit import in ${file}`, () => {
      const source = read('components/library/' + file);
      expect(source).toContain('title={song.title}>{song.title}</button>');
      expect(source).toContain('aria-pressed={selected}');
      expect(source).toContain('e.stopPropagation(); onImport(song, e);');
      expect(source).toContain('aria-busy={isImporting}');
      expect(source).toContain('size-11');
    });
  }
  it('provides a labeled preview dialog with keyboard close and focus restoration', () => {
    const source = read('components/library/LibraryPreviewDrawer.tsx');
    expect(source).toContain('role="dialog" aria-modal="true" aria-labelledby={titleId}');
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain('previous?.isConnected');
    expect(source).toContain('min-h-0 flex-1 overflow-y-auto');
  });
  it('hands off from preview to duplicate decisions without keeping import busy', () => {
    const page = read('pages/LibraryPage.tsx');
    expect(page).toContain('setPreviewSong(null);\n            setImportingId(null);\n            setDuplicateSingleInfo');
    expect(page).toContain('if (candidate) { setImportingId(candidate.id); void executeImport(candidate); }');
    const card = read('components/library/LibrarySongCard.tsx');
    expect(card).toContain('data-library-preview-trigger');
    expect(card).toContain('!suppressClickRef.current &&');
  });
  it('exposes active filters and view modes', () => {
    const source = read('pages/LibraryPage.tsx');
    expect(source).toContain('aria-pressed={activeFilter === filter.id}');
    expect(source).toContain('aria-pressed={viewMode === "grid"}');
    expect(source).toContain('aria-pressed={viewMode === "list"}');
  });
});

describe('Library preview reading surface', () => {
  it('keeps short and long previews legible and keyboard scrollable', () => {
    const drawer = read('components/library/LibraryPreviewDrawer.tsx');
    expect(drawer).toContain('role="region" aria-label={t(\'library.lyrics_preview_header\'');
    expect(drawer).toContain('role="region" aria-label={t(\'library.chords_preview_header\'');
    expect(drawer.match(/max-h-52 overflow-auto/g)).toHaveLength(2);
    expect(drawer).not.toContain('h-20 bg-gradient-to-t from-[#0f1117]');
    expect(drawer).toContain('className="whitespace-pre">{song.chords}');
    expect(read('pages/LibraryPage.tsx')).toContain('repeat(auto-fill,minmax(min(100%,280px),1fr))');
  });
});
