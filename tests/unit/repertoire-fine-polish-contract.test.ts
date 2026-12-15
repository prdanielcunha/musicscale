import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
describe('Repertoire fine polish', () => {
  it('prevents checkbox clicks from also toggling their table row', () => {
    const source = read('pages/SongsPage.tsx');
    expect(source).toContain('onClick={(event) => event.stopPropagation()}\n                          onChange={() => handleSongSelect(song.id)}');
    expect(source).toContain('aria-label={t("library.select_all")}');
    expect(source).toContain('song.selectedKey || song.key || song.originalKey || "-"');
  });
  it('exposes selection, filter state and card actions', () => {
    expect(read('pages/SongsPage.tsx')).toContain('aria-pressed={contentFilters.chords === f}');
    const card = read('components/songs/SongCard.tsx');
    expect(card).toContain('aria-pressed={isSelected}');
    expect(card).toContain('aria-expanded={isMenuOpen}');
    expect(card).toContain('type="button" className="min-h-11 max-w-full truncate');
  });
  it('keeps filter removal at 44px in both music workspaces', () => {
    for (const name of ['ChordsPage', 'LyricsPage']) expect(read('pages/' + name + '.tsx')).toContain('premium-interactive flex size-11');
  });
});
