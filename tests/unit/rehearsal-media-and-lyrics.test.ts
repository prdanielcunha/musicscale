import { describe, expect, it } from 'vitest';
import { getReadableLyrics } from '../../utils/readableLyrics';
import { getRehearsalVideo } from '../../utils/rehearsalVideo';

describe('rehearsal material', () => {
  it('reads saved, legacy and extracted lyrics in order', () => {
    expect(getReadableLyrics({ lyrics: 'Texto revisado', cleanLyrics: 'Anterior' })).toBe('Texto revisado');
    expect(getReadableLyrics({ lyrics: ' ', cleanLyrics: 'Anterior' })).toBe('Anterior');
    expect(getReadableLyrics({ chords: '[Refrão]\nAm D/F#\nCanto aqui\nCanto aqui' })).toMatch(/Canto aqui\nCanto aqui/);
    expect(getReadableLyrics({ chords: '[Intro]\nAm D/F#' })).toBe('');
  });
  it('keeps the song timestamp and embeds only a recognized YouTube host', () => {
    expect(getRehearsalVideo('https://youtu.be/abcdef12345?t=1m12s')?.embed).toContain('start=72');
    expect(getRehearsalVideo('https://example.com/watch?v=abcdef12345')?.embed).toBeUndefined();
    expect(getRehearsalVideo('javascript:void(0)')).toBeNull();
    expect(getRehearsalVideo('https://example.com/clip.mp4?download=1')?.nativeVideo).toBe(true);
  });
});
