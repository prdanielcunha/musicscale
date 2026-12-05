import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('Score reader layout contract', () => {
  for (const file of ['ScoreReader.tsx', 'StaticScoreReader.tsx']) {
    it(`keeps the controls outside the single scroll region in ${file}`, () => {
      const source = read('components/songs/' + file);
      expect(source).toContain('fullHeight noPadding');
      expect(source).toContain('flex h-full min-h-0 min-w-0 flex-col');
      expect(source).toContain('data-testid="score-reader-scroll"');
      expect(source).toContain('min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain');
      expect(source).toContain('min-h-11 min-w-0 max-w-full');
      expect(source).toContain('pb-[env(safe-area-inset-bottom)]');
      expect(source).toContain('role="status"');
      expect(source).toContain('role="alert"');
      expect(source).toContain('focus-visible:outline-violet-300');
    });
  }
  it('keeps PDF page bounds, resolution cap, cancelation and render evidence', () => {
    const source = read('components/songs/ScoreReader.tsx');
    expect(source).toContain('Math.max(1, p - 1)');
    expect(source).toContain('Math.min(pdf?.numPages ?? p, p + 1)');
    expect(source).toContain('Math.sqrt(8000000 / (viewport.width * viewport.height))');
    expect(source).toContain('rendering?.cancel()');
    expect(source).toContain('if (active) setRendered(true)');
  });
  it('lets a long modal title shrink without hiding the close action', () => {
    const source = read('components/common/Modal.tsx');
    expect(source).toContain('min-w-0 flex-1 break-words');
    expect(source).toContain('h-11 w-11 shrink-0');
  });
});
