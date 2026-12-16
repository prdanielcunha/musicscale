import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import { captureFullPage } from './helpers/visualHelper';
import { getAmbientPalette, DEFAULT_THEME_TINT } from '../../utils/ambientTheme';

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
  const canvas = page.getByTestId('app-ambient-canvas');
  const html = page.locator('html');
  await expect(html).toHaveCSS('background-color', rgb(palette.top));
  await expect(page.locator('body')).toHaveCSS('background-color', rgb(palette.top));
  await expect(page.locator('body')).toHaveCSS('background-image', 'none');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', palette.top);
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
  await tint.fill('#ff0099');
  const custom = getAmbientPalette('#ff0099');
  await expect(html).toHaveCSS('background-color', rgb(custom.top));
  await expect(page.locator('body')).toHaveCSS('background-color', rgb(custom.top));
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', custom.top);
  await reset.click();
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
