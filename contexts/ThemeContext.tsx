import React, { createContext, useContext, useEffect, ReactNode, useMemo, useState, useCallback } from 'react';

import { AMBIENT_TINT_STORAGE, DEFAULT_THEME_TINT, normalizeAmbientTint, getAmbientPalette } from '../utils/ambientTheme';

export type ThemeMode = 'light' | 'dark' | 'tinted';

interface ThemeContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  tintColor: string;
  setTintColor: (color: string) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const DARK_THEME = {
  background: '#050507',
  surface: '#0D0D11',
  primary: '#4F8CFF',
  primaryDark: '#376FD6',
  primaryLight: '#7AA8FF',
  accent: '#7868FF',
};

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const theme: ThemeMode = 'dark';
  const [tintColor, updateTintColor] = useState(() => {
    try { return normalizeAmbientTint(localStorage.getItem(AMBIENT_TINT_STORAGE)); }
    catch { return DEFAULT_THEME_TINT; }
  });
  const setTintColor = useCallback((value: string) => {
    const next = normalizeAmbientTint(value);
    updateTintColor(next);
    try { localStorage.setItem(AMBIENT_TINT_STORAGE, next); } catch { /* session fallback */ }
  }, []);
  useEffect(() => {
    const palette = getAmbientPalette(tintColor, 'dark');
    const root = document.documentElement;
    root.style.setProperty('--ms-ambient-top', palette.top);
    root.style.setProperty('--ms-ambient-mid', palette.mid);
    root.style.setProperty('--ms-ambient-base', palette.base);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.top);
  }, [tintColor]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('dark');

    const colors = DARK_THEME;

    root.style.setProperty('--color-background', colors.background);
    root.style.setProperty('--color-surface', colors.surface);
    root.style.setProperty('--color-primary', colors.primary);
    root.style.setProperty('--color-primary-dark', colors.primaryDark);
    root.style.setProperty('--color-primary-light', colors.primaryLight);
    root.style.setProperty('--color-accent', colors.accent);

    root.style.setProperty('--app-bg', colors.background);
    root.style.setProperty('--app-surface', colors.surface);
    root.style.setProperty('--app-primary', colors.primary);
    root.style.setProperty('--app-primary-dark', colors.primaryDark);
    root.style.setProperty('--app-primary-light', colors.primaryLight);
    root.style.setProperty('--app-accent', colors.accent);
  }, []);

  const setTheme = () => {};

  const value = useMemo(() => ({ theme, setTheme, tintColor, setTintColor }), [theme, tintColor, setTintColor]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};