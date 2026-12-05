import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Scale fine polish', () => {
  it('keeps native accessible schedule selection and opening', () => {
    const page = read('pages/ScalesPage.tsx');
    expect(page).toContain('aria-pressed={isSelected}');
    expect(page).toContain('title={getScaleTitle(scale)}>{getScaleTitle(scale)}</button>');
    expect(page).toContain('aria-label={t("scales.edit")}');
  });
  it('announces mobile builder filters and selection', () => {
    const builder = read('components/scales/MusicBuilder.tsx');
    expect(builder).toContain("aria-pressed={mobileTab === 'library'}");
    expect(builder).toContain('aria-pressed={songStatusFilter === status}');
  });
  it('keeps order controls and review actions accessible', () => {
    const card = read('components/scales/ScaleSongCard.tsx');
    expect(card).toContain("aria-label={t('scaleModal.moveSongUp', { song: song.title })}");
    expect(card).toContain('size-11 shrink-0 rounded-lg');
    expect(read('components/scales/ScaleReviewRepertoire.tsx')).toContain('aria-label={t("scaleModal.editRepertoire")}');
  });
  it('announces confirmation state without changing response handlers', () => {
    const source = read('components/scales/AssignmentResponseActions.tsx');
    expect(source).toContain("aria-pressed={currentStatus === 'accepted'}");
    expect(source).toContain("aria-busy={submittingStatus === 'maybe'}");
    expect(source).toContain("onClick={() => handleRespond('accepted')}");
  });
});
