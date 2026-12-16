import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { premiumV2Translations } from '../../locales/premiumV2';

describe('Scale list locale parity', () => {
  const source = fs.readFileSync('pages/ScalesPage.tsx', 'utf8');
  it('uses the selected locale for dates and localized list and bulk actions', () => {
    expect(source).toContain('dateObj.toLocaleDateString(dateLocale, { month: "short" })');
    expect(source).toContain('dateObj.toLocaleDateString(dateLocale, { weekday: "long" })');
    expect(source).toContain('t("premiumV2.scaleList.assigned", { count: scale.bandScale.assignments.length })');
    expect(source).toContain("t('premiumV2.scaleList.moreSongs', { count: repertoireItems.length - 3 })");
    expect(source).toContain('t("premiumV2.scaleList.deleteMessage", { count: selectedScaleIds.length })');
  });
  it.each(['pt', 'en', 'es'] as const)('has complete singular and plural labels in %s', lang => {
    const list = premiumV2Translations[lang].scaleList;
    expect(Object.keys(list).sort()).toEqual(Object.keys(premiumV2Translations.pt.scaleList).sort());
    for (const value of Object.values(list)) expect(value.trim()).not.toBe('');
    for (const key of ['moreSongs', 'assigned', 'selected', 'deleteMessage'] as const) {
      expect(list[`${key}_one`]).toContain('{{count}}');
      expect(list[`${key}_other`]).toContain('{{count}}');
    }
  });
  it('retains the Portuguese list title and corrects singular song counts', () => {
    expect(premiumV2Translations.pt.scaleList.title).toBe('Escalas Musicais');
    expect(premiumV2Translations.pt.scaleList.moreSongs_one.replace('{{count}}', '1')).toBe('+1 música');
    expect(premiumV2Translations.pt.scaleList.moreSongs_other.replace('{{count}}', '2')).toBe('+2 músicas');
    expect(premiumV2Translations.pt.scaleList.assigned_other.replace('{{count}}', '2')).toBe('2 escalados');
  });
});
