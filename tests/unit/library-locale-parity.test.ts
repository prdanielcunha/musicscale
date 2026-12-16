import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { premiumV2Translations } from '../../locales/premiumV2';

describe('Library bulk actions and status copy', () => {
  const keys = ['noPermission', 'bulkStatusSuccess', 'bulkLanguageSuccess', 'noStatus', 'newBadge', 'oldBadge'] as const;
  const page = fs.readFileSync('pages/LibraryPage.tsx', 'utf8');
  it('uses translated keys rather than Portuguese fallback strings', () => {
    for (const key of keys) {
      expect(page).toContain(`t("premiumV2.library.${key}")`);
    }
    expect(page).not.toContain('t("user", "Usuário")');
    expect(page).toContain('t("library.user")');
  });
  it.each(['pt', 'en', 'es'] as const)('provides every label in %s', language => {
    const translations = premiumV2Translations[language].library;
    const base = JSON.parse(fs.readFileSync(`locales/${language}.json`, 'utf8'));
    for (const key of keys) expect(translations[key].trim()).not.toBe('');
    expect(base.library.user.trim()).not.toBe('');
  });
  it('does not silently fall back to Portuguese for English or Spanish', () => {
    for (const language of ['en', 'es'] as const) {
      for (const key of keys) expect(premiumV2Translations[language].library[key]).not.toBe(premiumV2Translations.pt.library[key]);
    }
  });
});
