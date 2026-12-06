import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { premiumV2Translations } from '../../locales/premiumV2';

const detail = fs.readFileSync(
  path.join(process.cwd(), 'components/songs/SongDetailModal.tsx'),
  'utf8',
);
const technical = fs.readFileSync(
  path.join(process.cwd(), 'components/songs/TechnicalPartsModal.tsx'),
  'utf8',
);

describe('Technical parts UI contract', () => {
  it('adds technical parts without replacing chord, lyric, or performance actions', () => {
    expect(detail).toContain("t('premiumV2.performance.openReader')");
    expect(detail).toContain("t('rehearsalClip.chords')");
    expect(detail).toContain("t('rehearsalClip.lyrics')");
    expect(premiumV2Translations.pt.performance.openReader).toBe('Abrir Performance');
    expect(premiumV2Translations.en.performance.openReader).toBe('Open Performance');
    expect(premiumV2Translations.es.performance.openReader).toBe('Abrir Performance');
    for (const [lang, chords, lyrics] of [
      ['pt', 'Cifra', 'Letra'], ['en', 'Chords', 'Lyrics'], ['es', 'Acordes', 'Letra'],
    ]) {
      const locale = JSON.parse(fs.readFileSync(path.join(process.cwd(), `locales/${lang}.json`), 'utf8'));
      expect(locale.rehearsalClip.chords).toBe(chords);
      expect(locale.rehearsalClip.lyrics).toBe(lyrics);
    }
    expect(detail).toContain('TechnicalPartsModal');
    expect(detail).toContain('buildSongParts');
    expect(detail).toContain('songParts.length > 0');
  });

  it('renders imported technical content in a dedicated premium viewer', () => {
    expect(technical).toContain('buildSongParts(song)');
    expect(technical).toContain('transposeChordDocument');
    expect(technical).toContain('preservesFingering');
    expect(technical).toContain('open_full_performance');
    expect(technical).toContain('<pre');
  });
});
