import { describe, it, expect } from 'vitest';
import { getAmbientPalette, normalizeAmbientTint, DEFAULT_THEME_TINT } from '../../utils/ambientTheme';
describe('continuous ambient theme', () => {
  it('preserves default petroleum identity and validates persisted input', () => {
    expect(getAmbientPalette(DEFAULT_THEME_TINT)).toEqual({base:'#090a0d',top:'#0b262b',mid:'#0b1418'});
    expect(normalizeAmbientTint('invalid')).toBe(DEFAULT_THEME_TINT);
    expect(normalizeAmbientTint('#FF0000')).toBe('#ff0000');
  });
  it('keeps saturated accents subdued and distinct without touching the base', () => {
    const green = getAmbientPalette('#00ff00');
    const pink = getAmbientPalette('#ff0099');
    expect(green.top).not.toBe(pink.top);
    expect(green.base).toBe(pink.base);
    for (const tint of ['#00ff00','#ff0000','#ffffff','#000000','#ffff00']) {
      const palette = getAmbientPalette(tint);
      const channels = palette.top.slice(1).match(/../g)!.map(c => parseInt(c,16));
      expect(Math.max(...channels)).toBeLessThan(55);
    }
  });
  it('defines a distinct pale canvas palette for a future light surface review', () => {
    const palette = getAmbientPalette('#00ff00','light');
    expect(palette.base).toBe('#f7f8fa');
    expect(palette.top).not.toBe(getAmbientPalette('#00ff00').top);
  });
});
