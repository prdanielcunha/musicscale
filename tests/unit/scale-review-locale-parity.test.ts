import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Progressive scale review locale parity', () => {
  const source = fs.readFileSync('components/scales/ModernScaleForm.tsx', 'utf8');
  it('uses the resolved language for linked scale month and review date', () => {
    expect(source).toContain('dateObj.toLocaleDateString(i18n.resolvedLanguage || i18n.language || "pt-BR", { month: "short" })');
    expect(source).toContain('i18n.resolvedLanguage || i18n.language || "pt-BR",');
    expect(source).not.toContain('dateObj.toLocaleDateString("pt-BR"');
    expect(source).not.toContain('i18n.language === "es" ? "es-ES"');
  });
  it.each([
    ['pt', 'Nenhum integrante selecionado'],
    ['en', 'No members selected'],
    ['es', 'Ningún integrante seleccionado'],
  ])('has the empty team label in %s', (lang, label) => {
    const translations = JSON.parse(fs.readFileSync('locales/' + lang + '.json', 'utf8'));
    expect(translations.scaleModal.noMembersSelected).toBe(label);
    expect(source).toContain('t("scaleModal.noMembersSelected")');
    expect(source).not.toContain('>Nenhum integrante selecionado</span>');
  });
});
