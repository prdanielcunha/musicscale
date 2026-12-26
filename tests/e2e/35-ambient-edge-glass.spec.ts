import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import { captureFullPage } from './helpers/visualHelper';
import { getAmbientPalette, getAmbientChrome, DEFAULT_THEME_TINT } from '../../utils/ambientTheme';

const rgb = (hex: string) => 'rgb(' + [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)).join(', ') + ')';

test('Black canvas reaches the document edge, darkens early and retains sidebar glass', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await loginAsLeaderA(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  const tint = page.locator('#ambient-theme-tint');
  const reset = page.getByRole('button', { name: 'Restaurar padrão MusicScale', exact: true });
  await reset.click();
  const palette = getAmbientPalette(DEFAULT_THEME_TINT);
  const chrome = getAmbientChrome(DEFAULT_THEME_TINT);
  const canvas = page.getByTestId('app-ambient-canvas');
  const html = page.locator('html');
  await expect(html).toHaveCSS('background-color', rgb(palette.base));
  await expect(page.locator('body')).toHaveCSS('background-color', rgb(palette.base));
  await expect(page.locator('body')).toHaveCSS('background-image', 'none');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', palette.base);
  await expect(canvas).toHaveCSS('background-color', rgb(palette.base));
  await expect(canvas).toHaveCSS('background-image', /radial-gradient\((?:ellipse\s+)?105%\s+44%\s+at\s+0%\s+0%/);
  await expect(page.locator('.ms-ambient-preview')).toHaveCSS('background-image', /radial-gradient\((?:ellipse\s+)?105%\s+44%\s+at\s+0%\s+0%/);
  // CSSOM omits the implicit ellipse keyword when two radii are supplied.
  // Keep the geometry, fade stops and exact shared preview material checked.
  const gradient = await canvas.evaluate(el => getComputedStyle(el).backgroundImage);
  expect(gradient).toContain(rgb(palette.top) + ' 0%');
  expect(gradient).toContain(rgb(palette.mid) + ' 35%');
  expect(gradient).toMatch(/(?:rgba\(0, 0, 0, 0\)|transparent) 88%\)/);
  await expect(page.locator('.ms-ambient-preview')).toHaveCSS('background-image', gradient);
  expect(gradient).toContain(rgb(chrome.top));
  // Verify pixels of the actual shared canvas material instead of merely
  // asserting the CSS declaration. Native iOS chrome is not in Playwright.
  const probe = await page.evaluateHandle(() => {
    const el = document.createElement('div');
    el.className = 'ms-ambient-preview';
    Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '2147483647', pointerEvents: 'none' });
    document.body.append(el);
    return el;
  });
  try {
    const png = await page.screenshot({ animations: 'disabled' });
    const pixels = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const sample = (x: number, y: number) => [...ctx.getImageData(x,y,1,1).data].slice(0,3);
      return { top: [.1,.5,.9].map(x => sample(Math.floor(img.width*x), 2)),
        bottom: [.1,.5,.9].map(x => sample(Math.floor(img.width*x), img.height-3)),
        middle: sample(Math.floor(img.width/2), Math.floor(img.height/2)) };
    }, png.toString('base64'));
    const channels = (hex: string) => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
    const near = (actual: number[], expected: number[]) => actual.forEach((v,i) => expect(Math.abs(v-expected[i])).toBeLessThanOrEqual(2));
    pixels.top.forEach(p => near(p, channels(chrome.top)));
    pixels.bottom.forEach(p => near(p, channels(palette.base)));
    near(pixels.middle, channels(palette.base));
  } finally { await probe.evaluate(el => el.remove()); await probe.dispose(); }
  await tint.fill('#ff0099');
  const custom = getAmbientPalette('#ff0099');
  const customChrome = getAmbientChrome('#ff0099');
  await expect(html).toHaveCSS('background-color', rgb(custom.base));
  await expect(page.locator('body')).toHaveCSS('background-color', rgb(custom.base));
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', custom.base);
  await expect(html).toHaveCSS('--ms-ambient-edge', customChrome.top);
  await reset.click();
  await expect(html).toHaveCSS('--ms-ambient-edge', chrome.top);
  await page.goto('/scales?tab=past');
  await expect(page.getByRole('heading', { name: 'Escalas Musicais' })).toBeVisible();
  await captureFullPage(page, testInfo, 'black-compact-ambient-scales');
  const mobile = page.viewportSize()!.width < 768;
  if (mobile) {
    await page.getByRole('button', { name: 'Menu Principal', exact: true }).click();
  }
  const sidebar = page.getByTestId('sidebar-glass');
  await expect(sidebar).toBeVisible();
  const material = await sidebar.evaluate(el => ({
    filter: getComputedStyle(el).backdropFilter || getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter'),
    background: getComputedStyle(el).backgroundImage
  }));
  expect(material.filter).toContain('blur(24px)');
  expect(material.background).toContain('rgba(');
  await captureFullPage(page, testInfo, 'black-sidebar-dense-glass');
  await page.emulateMedia({ contrast: 'more' });
  await expect(sidebar).toHaveCSS('backdrop-filter', 'none');
  await page.emulateMedia({ contrast: 'no-preference' });
  if (mobile) {
    const close = page.locator('.ms-sidebar-close');
    await expect(close).toBeVisible();
    const original = page.viewportSize()!;
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: original.height });
      const box = await close.boundingBox();
      expect(box).toBeTruthy();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
    await page.setViewportSize(original);
    await close.click();
  }
});

test('phone header overlays scrolled content with neutral translucent material and unchanged ambient canvas', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  const main = page.locator('main.ms-route-scroll');
  const header = page.locator('.ms-v3-header');
  const canvas = page.getByTestId('app-ambient-canvas');
  // Clicking the theme button can scroll it into view; start from rest.
  await main.evaluate(el => {
    el.style.scrollBehavior = 'auto';
    el.scrollTop = 0;
  });
  await expect(header).not.toHaveClass(/is-scrolled/);
  const ambient = await canvas.evaluate(el => getComputedStyle(el).backgroundImage);
  // A synthetic spacer guarantees a real scroll range on every viewport.
  await main.evaluate(el => {
    const spacer = document.createElement('div');
    spacer.style.height = '2000px';
    spacer.setAttribute('data-testid', 'header-scroll-fixture');
    el.append(spacer);
    el.scrollTop = 240;
  });
  try {
    await expect(header).toHaveClass(/is-scrolled/);
    await expect(header).toHaveCSS('background-color', /^rgba\(5, 6, 9, 0\.(?:66|76)\)$/);
    await expect(canvas).toHaveCSS('background-image', ambient);
    if (page.viewportSize()!.width < 768) {
      const geometry = await main.evaluate(el => {
        const header = document.querySelector('.ms-v3-header')!;
        const a = el.getBoundingClientRect(), b = header.getBoundingClientRect();
        return { scrollTop: el.scrollTop, overlap: Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top),
          headerHeight: b.height, scrollPadding: parseFloat(getComputedStyle(el).scrollPaddingTop) };
      });
      expect(geometry.scrollTop).toBeGreaterThan(10);
      expect(geometry.overlap).toBeGreaterThanOrEqual(geometry.headerHeight - 1);
      expect(geometry.scrollPadding).toBeGreaterThanOrEqual(geometry.headerHeight - 1);
    }
    await page.emulateMedia({ contrast: 'more' });
    await expect(header).toHaveCSS('background-color', 'rgb(16, 19, 24)');
    await page.emulateMedia({ contrast: 'no-preference' });
    await main.evaluate(el => { el.scrollTop = 0; });
    await expect(header).not.toHaveClass(/is-scrolled/);
    await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  } finally {
    await page.emulateMedia({ contrast: 'no-preference' });
    await page.getByTestId('header-scroll-fixture').evaluate(el => el.remove());
  }
});
