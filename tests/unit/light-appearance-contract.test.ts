import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeAppearanceMode, getAmbientPalette, DEFAULT_THEME_TINT } from '../../utils/ambientTheme';

function luminance(hex: string) {
  const c = hex.slice(1).match(/../g)!.map(x => parseInt(x, 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
}
function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x,y) => y-x);
  return (hi + .05) / (lo + .05);
}
describe('light material system', () => {
  it('defaults safely to Black and validates persisted modes', () => {
    for (const value of [null, undefined, 'tinted', 'garbage', 'dark']) expect(normalizeAppearanceMode(value)).toBe('dark');
    expect(normalizeAppearanceMode('light')).toBe('light');
    expect(getAmbientPalette(DEFAULT_THEME_TINT, 'dark')).toEqual({ base:'#090a0d', top:'#12343e', mid:'#10232b' });
  });
  it('keeps primary and secondary text contrast above WCAG AA over saturated light tints', () => {
    for (const tint of ['#000000','#ffffff','#ff0000','#00ff00','#0000ff','#ff00ff',DEFAULT_THEME_TINT]) {
      const palette = getAmbientPalette(tint, 'light');
      for (const surface of Object.values(palette)) {
        for (const ink of ['#162237','#47566b','#455367']) expect(ratio(ink, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('scopes the light stylesheet and preserves the original reader material', () => {
    const css = fs.readFileSync('light-theme.css','utf8');
    expect(css).toContain(':root[data-ms-theme="light"]');
    expect(css).toContain('.ms-black-material');
    for (const path of ['components/songs/ChordsViewerModal.tsx','components/songs/LyricsViewerModal.tsx','components/layout/Sidebar.tsx','components/layout/BottomNav.tsx']) {
      expect(fs.readFileSync(path,'utf8')).toContain('dark ms-black-material');
    }
    for (const lang of ['pt','en','es']) {
      const copy = JSON.parse(fs.readFileSync(`locales/${lang}.json`,'utf8')).ambientAppearance;
      for (const key of ['mode','dark','light','description']) expect(copy[key].trim()).not.toBe('');
    }
  });
});
