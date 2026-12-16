import React, { createContext, useContext, useLayoutEffect, ReactNode, useMemo, useState, useCallback } from 'react';
import { AMBIENT_TINT_STORAGE, DEFAULT_THEME_TINT, THEME_MODE_STORAGE, normalizeAmbientTint, normalizeAppearanceMode, getAmbientPalette, getAmbientChrome } from '../utils/ambientTheme';

export type ThemeMode = 'light' | 'dark' | 'tinted';

interface ThemeContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  tintColor: string;
  setTintColor: (color: string) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
const DARK_THEME = {
  background: '#050507', surface: '#0D0D11', primary: '#4F8CFF',
  'primary-dark': '#376FD6', 'primary-light': '#7AA8FF', accent: '#7868FF',
};
const LIGHT_THEME = {
  background: '#f7f8fa', surface: '#ffffff', primary: '#2754b7',
  'primary-dark': '#20418b', 'primary-light': '#315fc5', accent: '#5644c4',
};

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [theme, updateTheme] = useState(() => {
    try { return normalizeAppearanceMode(localStorage.getItem(THEME_MODE_STORAGE)); }
    catch { return normalizeAppearanceMode(null); }
  });
  const [tintColor, updateTintColor] = useState(() => {
    try { return normalizeAmbientTint(localStorage.getItem(AMBIENT_TINT_STORAGE)); }
    catch { return DEFAULT_THEME_TINT; }
  });
  const setTheme = useCallback((mode: ThemeMode) => {
    const next = normalizeAppearanceMode(mode);
    updateTheme(next);
    try { localStorage.setItem(THEME_MODE_STORAGE, next); } catch { /* session fallback */ }
  }, []);
  const setTintColor = useCallback((value: string) => {
    const next = normalizeAmbientTint(value);
    updateTintColor(next);
    try { localStorage.setItem(AMBIENT_TINT_STORAGE, next); } catch { /* session fallback */ }
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const palette = getAmbientPalette(tintColor, theme);
    const chrome = getAmbientChrome(tintColor, theme);
    const colors = theme === 'light' ? LIGHT_THEME : DARK_THEME;
    const previousMode = root.getAttribute('data-ms-theme');
    const previousDark = root.classList.contains('dark');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const previousMeta = themeMeta?.getAttribute('content');
    const properties: Record<string, string> = {
      '--ms-ambient-top': palette.top,
      '--ms-ambient-mid': palette.mid,
      '--ms-ambient-base': palette.base,
      '--ms-ambient-edge': chrome.top,
    };
    for (const [name, value] of Object.entries(colors)) {
      properties['--color-' + name] = value;
      properties['--app-' + (name === 'background' ? 'bg' : name)] = value;
    }
    const previous = Object.entries(properties).map(([name]) => ({
      name, value: root.style.getPropertyValue(name), priority: root.style.getPropertyPriority(name),
    }));
    root.setAttribute('data-ms-theme', theme);
    root.classList.toggle('dark', theme === 'dark');
    for (const [name, value] of Object.entries(properties)) root.style.setProperty(name, value);
    // Legacy Safari/Android use a single tint for browser chrome. Keep the
    // Black fallback neutral; modern Safari samples the separate edge elements.
    themeMeta?.setAttribute('content', chrome.bottom);
    return () => {
      root.classList.toggle('dark', previousDark);
      if (previousMode === null) root.removeAttribute('data-ms-theme');
      else root.setAttribute('data-ms-theme', previousMode);
      for (const { name, value, priority } of previous) {
        if (value) root.style.setProperty(name, value, priority);
        else root.style.removeProperty(name);
      }
      if (previousMeta == null) themeMeta?.removeAttribute('content');
      else themeMeta?.setAttribute('content', previousMeta);
    };
  }, [theme, tintColor]);

  const value = useMemo(() => ({ theme, setTheme, tintColor, setTintColor }), [theme, setTheme, tintColor, setTintColor]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (context === undefined) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
};
