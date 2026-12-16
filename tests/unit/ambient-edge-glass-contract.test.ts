import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getAmbientPalette } from '../../utils/ambientTheme';

describe('Black ambient edge and dense glass contract', () => {
  it('keeps the color accent small and matches document chrome to the palette', () => {
    const css = fs.readFileSync('index.css', 'utf8');
    const html = fs.readFileSync('index.html', 'utf8');
    expect(css).toContain('radial-gradient(ellipse 105% 44% at 0% 0%');
    expect(css).toContain('html:has(.ms-app-shell) body');
    expect(css).toMatch(/html:has\(\.ms-app-shell\) body\s*\{[^}]*background-color: var\(--ms-ambient-base, #090a0d\);[^}]*background-image: none;/s);
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('content="black-translucent"');
    expect(html).toContain('name="theme-color" content="' + getAmbientPalette(undefined).base + '"');
  });
  it('uses bounded glass with an opaque reduced-transparency fallback', () => {
    const css = fs.readFileSync('premium-v2-completion.css', 'utf8');
    const sidebar = fs.readFileSync('components/layout/Sidebar.tsx', 'utf8');
    const drawer = fs.readFileSync('components/layout/MobileSidebarDrawer.tsx', 'utf8');
    expect(sidebar).toContain('ms-sidebar-glass');
    expect(sidebar).not.toContain('bg-[#0a0a0c]/[0.985]');
    expect(css).toContain('backdrop-filter: blur(24px) saturate(135%)');
    expect(css).toContain('prefers-reduced-transparency: reduce');
    expect(drawer).toContain('bg-black/[0.48]');
    expect(drawer).toContain('env(safe-area-inset-top)');
    expect(css).toContain('@supports (-webkit-touch-callout: none)');
  });
});
