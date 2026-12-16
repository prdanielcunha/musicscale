import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('mobile interaction P2 contract', () => {
  it('keeps release presentation off the public bootstrap and removes first-access welcome state', () => {
    const news = read('hooks/useNews.ts');
    const app = read('App.tsx');

    expect(news).toContain('useState<string[]>(readStoredSeenNewsIds)');
    expect(news).not.toContain('readStoredWelcomeDismissed');
    expect(news).not.toContain('musicscale_welcome_dismissed');
    expect(news).not.toContain('setIsLoaded');

    expect(app).not.toContain('preloadFirstAccessWelcome');
    expect(app).not.toContain("void import('./components/WhatsNewModal')");
  });

  it('keeps automatic feature-release state isolated from the global modal context', () => {
    const privateApp = read('PrivateApp.tsx');
    const presenter = read('components/bootstrap/WelcomeAutoPresenter.tsx');

    expect(privateApp).toContain('<WelcomeAutoPresenter />');
    expect(privateApp).not.toContain('setTimeout(() => {\n                openWhatsNew();');
    expect(privateApp).not.toContain("import { useNews } from './hooks/useNews'");
    expect(privateApp).not.toContain("import { useModals } from './contexts/ModalContext'");

    expect(presenter).toContain('useReleaseNews');
    expect(presenter).toContain('hasUnseenRelease');
    expect(presenter).toContain('const [isOpen, setIsOpen] = useState(false)');
    expect(presenter).toContain('setIsOpen(true)');
    expect(presenter).toContain('onClose={() => setIsOpen(false)}');
    expect(presenter).toContain("pathname.startsWith('/stage-tools')");
  });

  it('limits mobile blur to bounded header, drawer and adaptive dock with opaque fallback', () => {
    const privateApp = read('PrivateApp.tsx');
    const header = read('components/layout/Header.tsx');
    const bottomNav = read('components/layout/BottomNav.tsx');

    const canvasCss = read('index.css');
    expect(privateApp).toContain('data-testid="app-ambient-canvas"');
    expect(privateApp).not.toContain('md:hidden bg-[radial-gradient');
    expect(privateApp).not.toContain('blur-[140px]');
    expect(privateApp).not.toContain('blur-[160px]');
    expect(canvasCss).toMatch(/\.ms-app-shell\s*\{[^}]*background-image:\s*linear-gradient/s);
    expect(canvasCss).toContain('background-size: 100% 100%');
    expect(canvasCss).toContain('prefers-contrast: more');
    expect(read('pages/LibraryPage.tsx')).toContain('overflow-x-hidden bg-slate-50 dark:bg-transparent pb-24');
    expect(privateApp).not.toContain('bg-blue-500/5 blur-[120px]');
    expect(privateApp).not.toContain('bg-violet-500/5 blur-[140px]');
    expect(privateApp).toContain('md:backdrop-blur-md');

    const headerCss = read('premium-v2-completion.css');
    expect(header).toContain('ms-v3-header sticky top-0');
    expect(header).not.toContain('bg-[#0a0a0c]/96');
    expect(header).not.toContain('md:backdrop-blur-[32px]');
    expect(headerCss).toMatch(/\.ms-v3-header\s*\{[^}]*backdrop-filter:\s*blur\(14px\)/s);
    expect(headerCss).toContain('background: rgba(6, 7, 10, 0.58)');

    expect(bottomNav).not.toContain('backdrop-blur-[24px]');
    expect(bottomNav).not.toContain('backdrop-blur-[16px]');
    const dockCss = read('components/layout/adaptive-dock.css');
    expect(bottomNav).toContain('ms-adaptive-dock pointer-events-auto');
    expect(dockCss).toMatch(/\.ms-adaptive-dock\s*\{[^}]*background: linear-gradient\(160deg, #151619, #101114 56%, #08090b\)/s);
    expect(dockCss).toContain('@supports');
    expect(dockCss).toContain('backdrop-filter: blur(14px) saturate(125%)');
    expect(dockCss).toContain('prefers-reduced-transparency: reduce');
    expect(dockCss).toContain('prefers-contrast: more');
    expect(dockCss).toContain('forced-colors: active');
    expect(dockCss).toContain('backdrop-filter: none');
    const blurSizes = [...dockCss.matchAll(/backdrop-filter:\s*blur\((\d+)px\)/g)].map(match => Number(match[1]));
    expect(blurSizes.length).toBeGreaterThan(0);
    expect(blurSizes.every(size => size <= 14)).toBe(true);
  });

  it('keeps the release modal mobile surface opaque and its close transition short', () => {
    const modal = read('components/WhatsNewModal.tsx');

    expect(modal).toContain('bg-black/78');
    expect(modal).toContain('sm:bg-black/55');
    expect(modal).toContain('sm:backdrop-blur-md');
    expect(modal).toContain('transition={{ duration: 0.16');
    expect(modal).toContain("beginInteractionPaintMeasurement('release_news_close_to_paint_ms')");
    expect(modal).toContain('restoreFocus.focus({ preventScroll: true })');
  });

  it('paints the drawer closed before applying inert to its large subtree', () => {
    const drawer = read('components/layout/MobileSidebarDrawer.tsx');

    expect(drawer).toContain('const [isInteractive, setIsInteractive] = useState(false)');
    expect(drawer).toContain('setIsOpen(false)');
    expect(drawer).toContain('setIsInteractive(false)');
    expect(drawer).toContain('DRAWER_TRANSITION_MS + 20');
    expect(drawer).toContain('inert={!isInteractive}');
    expect(drawer).toContain("beginInteractionPaintMeasurement('mobile_drawer_close_to_paint_ms')");
  });

  it('keeps real-device interaction telemetry bounded and content-free', () => {
    const telemetry = read('lib/interactionTelemetry.ts');
    const publisher = read('hooks/useEcosystemTelemetry.ts');

    expect(telemetry).toContain('MAX_SNAPSHOT_EVENTS = 20');
    expect(telemetry).toContain('requestAnimationFrame');
    expect(telemetry).toContain("storageKey = 'musicscale:interaction-snapshot'");
    expect(publisher).toContain("category: 'interaction_performance'");
    expect(publisher).toContain('metric: e.detail.metric');
    expect(publisher).toContain('value: e.detail.value');
  });
});
