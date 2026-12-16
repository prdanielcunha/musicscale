import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import { captureFullPage } from './helpers/visualHelper';

test('switches appearance independently of tint and restores the original Black scale material', async ({ page }, testInfo) => {
  await loginAsLeaderA(page);
  await page.goto('/profile');
  const dark = page.getByRole('button', { name: 'Escuro', exact: true });
  const light = page.getByRole('button', { name: 'Claro', exact: true });
  const tint = page.locator('#ambient-theme-tint');
  await expect(dark).toBeVisible();
  await dark.click();
  await tint.fill('#4f8cff');
  await page.goto('/scales');
  const card = page.locator('[data-testid^="scale-card-"]').first();
  await expect(card).toBeVisible();
  const cardId = await card.getAttribute('data-testid');
  expect(cardId).toBeTruthy();
  const material = () => page.getByTestId(cardId!).evaluate(el => {
    const s = getComputedStyle(el);
    return { image: s.backgroundImage, color: s.backgroundColor, border: s.borderTopColor, shadow: s.boxShadow };
  });
  const black = await material();
  try {
    await page.goto('/profile');
    await light.click();
    await expect(page.locator('html')).toHaveAttribute('data-ms-theme','light');
    await expect(light).toHaveAttribute('aria-pressed','true');
    await tint.fill('#00ff00');
    await expect(tint).toHaveValue('#00ff00');
    await page.reload();
    await expect(light).toHaveAttribute('aria-pressed','true');
    await expect(tint).toHaveValue('#00ff00');
    await expect(page.getByTestId('app-ambient-canvas')).toHaveCSS('background-color','rgb(247, 248, 250)');
    for (const route of ['/','/library','/scales','/users','/notifications','/profile']) {
      await page.goto(route);
      await expect(page.getByTestId('app-ambient-canvas')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-ms-theme','light');
      await expect(page.locator('.ms-v3-header h2')).toHaveCSS('color','rgb(22, 34, 55)');
      await captureFullPage(page, testInfo, 'light-' + (route.slice(1) || 'dashboard'));
    }
    await page.goto('/scales');
    await expect(page.getByTestId(cardId!)).toBeVisible();
    expect((await material()).image).not.toBe(black.image);
  } finally {
    await page.goto('/profile');
    await dark.click();
    await expect(tint).toHaveValue('#00ff00');
    await page.getByRole('button', { name: 'Restaurar padrão MusicScale', exact: true }).click();
    await expect(tint).toHaveValue('#4f8cff');
  }
  await page.goto('/scales');
  await expect(page.getByTestId(cardId!)).toBeVisible();
  expect(await material()).toEqual(black);
});
