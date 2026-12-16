// Ambient color is derived independently from the card and action palette.
export const DEFAULT_THEME_TINT = '#4f8cff';
export const AMBIENT_TINT_STORAGE = 'musicscale:ambient-tint:v1';

export function normalizeAmbientTint(value: unknown): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase() : DEFAULT_THEME_TINT;
}

function mix(from: string, to: string, amount: number): string {
  const channel = (value: string, i: number) => parseInt(value.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map(i => Math.round(channel(from, i) * (1 - amount) + channel(to, i) * amount).toString(16).padStart(2, '0')).join('');
}

// Dark mode is always restrained, even with a fully saturated custom color.
// Light mode has its own palette contract, ready for the light-surface audit.
export function getAmbientPalette(value: unknown, mode: 'dark' | 'light' = 'dark') {
  const tint = normalizeAmbientTint(value);
  if (mode === 'light') {
    return { base: '#f7f8fa', top: mix('#e5e9ee', tint, .13), mid: mix('#f7f8fa', tint, .06) };
  }
  return {
    base: '#090a0d',
    top: tint === DEFAULT_THEME_TINT ? '#12343e' : mix('#10151c', tint, .24),
    mid: tint === DEFAULT_THEME_TINT ? '#10232b' : mix('#090a0d', tint, .10),
  };
}

export const THEME_MODE_STORAGE = 'musicscale:theme-mode:v1';
export type AppearanceMode = 'dark' | 'light';
export function normalizeAppearanceMode(value: unknown): AppearanceMode {
  return value === 'light' ? 'light' : 'dark';
}
