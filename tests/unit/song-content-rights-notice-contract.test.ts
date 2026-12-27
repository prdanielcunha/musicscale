import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = (path: string) => readFileSync(path, 'utf8');
describe('Song content rights notice', () => {
  it('is shared across manual creation, AI import and content editing', () => {
    for (const path of ['SongForm', 'AiSongImportModal', 'ChordsEditModal', 'GenerateLyricsDialog']) {
      expect(source('components/songs/' + path + '.tsx')).toContain('<SongContentRightsNotice />');
    }
  });
  it('is informational, not an acceptance checkbox or saving gate', () => {
    const component = source('components/songs/SongContentRightsNotice.tsx');
    expect(component).toContain("t('songs.contentRightsNotice')");
    expect(component).not.toMatch(/<input|<button|onClick|onChange|role="dialog"/);
  });
  it('has localized notices covering AI and rights holder removal', () => {
    for (const [lang, ai, removal] of [['pt', 'inteligência artificial', 'removido'], ['en', 'artificial intelligence', 'removed'], ['es', 'inteligencia artificial', 'retirarse']]) {
      const notice = JSON.parse(source('locales/' + lang + '.json')).songs.contentRightsNotice;
      expect(notice).toContain(ai);
      expect(notice).toContain(removal);
    }
  });
});
