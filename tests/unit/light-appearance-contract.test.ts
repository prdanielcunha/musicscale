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
    expect(getAmbientPalette(DEFAULT_THEME_TINT, 'dark')).toEqual({ base:'#090a0d', top:'#0b262b', mid:'#0b1418' });
  });
  it('keeps primary and secondary text contrast above WCAG AA over saturated light tints', () => {
    for (const tint of ['#000000','#ffffff','#ff0000','#00ff00','#0000ff','#ff00ff',DEFAULT_THEME_TINT]) {
      const palette = getAmbientPalette(tint, 'light');
      for (const surface of Object.values(palette)) {
        for (const ink of ['#162237','#47566b','#455367']) expect(ratio(ink, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('restores all Black palette variables inside retained dark surfaces', () => {
    const css = fs.readFileSync('light-theme.css','utf8');
    const original = fs.readFileSync('index.css','utf8');
    const root = original.match(/:root\s*\{([^}]+)\}/)?.[1];
    const black = css.match(/:root\[data-ms-theme="light"\] \.ms-black-material\s*\{([^}]+)\}/)?.[1];
    expect(root).toBeTruthy();
    expect(black).toBeTruthy();
    for (const token of ['--ms-bg','--ms-bg-raised','--ms-surface-1','--ms-surface-2','--ms-surface-3','--ms-blue','--ms-action','--ms-focus','--ms-violet','--ms-cyan','--ms-positive','--ms-warning','--ms-danger']) {
      const value = (source: string) => source.match(new RegExp(token + ':\\s*([^;]+);'))?.[1];
      expect(value(black!)).toBe(value(root!));
    }
    expect(css).toContain('.ms-v3-header :is(.text-slate-400,.text-slate-500)');
    expect(css).toContain('.ms-v3-header :is(.text-indigo-200,[class~="text-indigo-200/70"])');
  });
  it('uses legible shared dialog and skeleton materials without changing Black styling', () => {
    const css = fs.readFileSync('light-theme.css','utf8');
    const modal = fs.readFileSync('components/common/Modal.tsx','utf8');
    for (const part of ['surface','header','footer','close','handle']) {
      expect(modal).toContain('data-ms-dialog-' + part);
      expect(css).toContain('[data-ms-dialog-' + part + ']');
    }
    expect(modal).toContain('text-slate-900 dark:text-white');
    expect(css).toContain('[data-ms-workspace-skeleton]');
    for (const file of ['RouteWorkspaceSkeleton','MusicWorkspaceSkeleton','OperationalWorkspaceSkeleton']) {
      expect(fs.readFileSync('components/common/' + file + '.tsx','utf8')).toContain('data-ms-workspace-skeleton="true"');
    }
    expect(ratio('#47566b','#edf2f8')).toBeGreaterThanOrEqual(4.5);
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
