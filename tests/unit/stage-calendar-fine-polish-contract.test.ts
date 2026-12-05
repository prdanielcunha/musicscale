import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Stage and calendar fine polish', () => {
  it('exposes pad preset and playback state without changing the audio handlers', () => {
    const source = read('components/songs/StagePadPlayer.tsx');
    expect(source).toContain('aria-pressed={preset === item}');
    expect(source).toContain('aria-pressed={isPlaying}');
    expect(source).toContain('stagePadEngine.setVolume(next)');
  });
  it('exposes metronome controls and larger touch targets', () => {
    const source = read('components/common/Metronome.tsx');
    expect(source).toContain('aria-pressed={beatsPerBar === value}');
    expect(source).toContain('aria-pressed={subdivision === 2}');
    expect(source).toContain('min-h-11 min-w-11');
  });
  it('keeps calendar export actions and accessible expansion', () => {
    const source = read('components/common/AddToCalendarButton.tsx');
    expect(source).toContain('aria-expanded={isOpen}');
    expect(source).toContain('downloadCalendarICS(eventData)');
    expect(source).toContain('href={googleCalendarUrl}');
    expect(source).toContain('event.stopPropagation(); handleIcsDownload();');
  });
});
