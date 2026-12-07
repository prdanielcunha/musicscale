import { test, expect } from './helpers/base';
import { captureFullPage } from './helpers/visualHelper';
import { loginAsLeaderA } from './helpers/auth';
import { seedVisualLibrarySong } from './helpers/emulatorAssertions';

test.describe('Auxiliary Areas and Account', () => {
  test('Should open Notifications', async ({ page }, testInfo) => {
    await loginAsLeaderA(page);
    await page.goto('/notifications');
    await page.waitForURL('**/notifications');
    const notificationsMain = page.locator('main');
    await expect(notificationsMain.getByRole('heading', { name: 'Notificações', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(notificationsMain.getByText('Teste E2E', { exact: true })).toBeVisible({ timeout: 30_000 });
    await captureFullPage(page, testInfo, 'notifications');
  });

  test('Should open a populated Library and preview a real indexed fixture', async ({ page }, testInfo) => {
    const cleanup = await seedVisualLibrarySong(testInfo.project.name);
    try {
      await loginAsLeaderA(page);
      await page.goto('/library');
      await page.waitForURL('**/library');
      const main = page.locator('main');
      await expect(main.getByRole('heading', { name: 'Biblioteca Viva', level: 1 })).toBeVisible({ timeout: 30_000 });
      // Exercise the grid gesture surface regardless of a persisted list preference.
      await main.getByRole('button', { name: 'Visualização em Grade', exact: true }).click();
      const results = main.getByTestId('library-results');
      const title = 'Canção de Ensaio E2E';
      const song = results.getByRole('button', { name: title, exact: true });
      await expect(song).toBeVisible({ timeout: 30_000 });
      await expect(results.getByText('Banda Sintética E2E', { exact: true })).toBeVisible();
      await captureFullPage(page, testInfo, 'library');
      await song.scrollIntoViewIfNeeded();
      await captureFullPage(page, testInfo, 'library-card');

      await song.click();
      const preview = page.getByRole('dialog', { name: title });
      await expect(preview).toBeVisible();
      await expect(preview.getByText('Uma nova canção para o ensaio', { exact: true })).toBeVisible();
      await expect(preview.getByText('D  G  Bm  A')).toBeVisible();
      await captureFullPage(page, testInfo, 'library-preview');
      await preview.getByRole('button', { name: 'Fechar', exact: true }).click();
      await expect(preview).toBeHidden();

      // Playwright has no portable native multi-step touchscreen API on WebKit.
      // Dispatch PointerEvents in the actual browser, then exercise real keyboard
      // and mouse activation. This verifies the app's gesture state machine, not
      // the physical touch digitizer.
      if (testInfo.project.name !== 'desktop-chromium') {
        const card = song.locator('xpath=ancestor::article[1]');
        await expect(card).toBeVisible();
        const pointer = (type: string, x: number, y: number, id = 1, primary = true) =>
          card.dispatchEvent(type, {
            pointerType: 'touch', pointerId: id, isPrimary: primary,
            clientX: x, clientY: y, bubbles: true,
            buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
          });
        await pointer('pointerdown', 180, 100);
        await expect(preview).toBeVisible();
        await pointer('pointerup', 180, 100);
        await preview.getByRole('button', { name: 'Fechar', exact: true }).click();
        await expect(preview).toBeHidden();
        await song.focus();
        await song.press('Enter');
        await expect(preview).toBeVisible();
        await preview.getByRole('button', { name: 'Fechar', exact: true }).click();
        await expect(preview).toBeHidden();

        await pointer('pointerdown', 180, 100);
        await pointer('pointermove', 90, 100);
        await expect(card).toHaveAttribute('data-library-gesture', 'add');
        await captureFullPage(page, testInfo, 'library-swipe-ready');
        await pointer('pointercancel', 90, 100);
        await expect(card).toHaveAttribute('data-library-gesture', 'idle');
        await expect(card.getByRole('button', { name: 'Importar', exact: true })).toBeEnabled();

        await pointer('pointerdown', 180, 100);
        await pointer('pointerdown', 200, 100, 2, false);
        await pointer('pointermove', 90, 100);
        await expect(card).toHaveAttribute('data-library-gesture', 'idle');
        await pointer('pointerup', 90, 100);
        await expect(preview).toBeHidden();

        // Explicit fallback still works even if a cancelled touch emitted no click.
        await song.click();
        await expect(preview).toBeVisible();
        await preview.getByRole('button', { name: 'Fechar', exact: true }).click();
        await expect(preview).toBeHidden();
      }
    } finally {
      await cleanup();
    }
  });

  test('Should open Account Profile', async ({ page }, testInfo) => {
    await loginAsLeaderA(page);
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Líder Família A', level: 1 })).toBeVisible();
    await captureFullPage(page, testInfo, 'account-profile');
  });
});
