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
