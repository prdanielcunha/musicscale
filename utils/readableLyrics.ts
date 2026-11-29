import { generateLyricsFromChords } from './generateLyricsFromChords';

interface SongText {
  lyrics?: string;
  cleanLyrics?: string;
  chords?: string;
  structuredChords?: string;
}

export function getReadableLyrics(song?: SongText | null): string {
  const saved = song?.lyrics?.trim() || song?.cleanLyrics?.trim();
  if (saved) return saved;
  const chart = song?.chords?.trim() || song?.structuredChords?.trim();
  if (!chart) return '';
  const result = generateLyricsFromChords(chart);
  return result.hasSungContent ? result.lyrics : '';
}
