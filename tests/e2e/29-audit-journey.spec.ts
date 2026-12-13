import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

test('catalog and reader searches reserve space for icons at all target widths', async ({ page }) => {
  await loginAsLeaderA(page);
  await expect(page.locator('meta[name=viewport]')).not.toHaveAttribute('content', /maximum-scale|user-scalable/);
  for (const path of ['/songs', '/chords', '/lyrics']) {
    await page.goto(path);
    const input = page.locator('main input[type=search].pl-11').first();
    await expect(input).toBeVisible();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
      await expect(input).toHaveValue('');
      const padding = await input.evaluate(el => parseFloat(getComputedStyle(el).paddingLeft));
      expect(padding).toBeGreaterThanOrEqual(44);
      if (path === '/songs' && width === 320) {
        const card = page.getByTestId('song-card-song_a_1');
        await expect(card).toBeVisible();
        await expect(card).toBeInViewport();
        const rect = await card.boundingBox();
        expect(rect!.y + 44).toBeLessThan(560);
      }
      const term = 'Música de ensaio '.repeat(8);
      await input.fill(term);
      await expect(input).toHaveValue(term);
      await input.clear();
    }
  }
});

test('scale detail follows back, forward and Escape without duplicate sheets', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.goto('/scales/scale_a_published');
  const edit = page.getByTestId('edit-scale-detail-button');
  await expect(edit).toBeVisible();
  await page.goBack();
  await expect(edit).toHaveCount(0);
  await page.goForward();
  await expect(edit).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(edit).toHaveCount(0);
  await expect(page).toHaveURL(/\/scales$/);
});

test('backup starts with no selected data and explains attendance exclusions', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.goto('/backup');
  await expect(page.getByText(/Respostas de presença e histórico ficam de fora/)).toBeVisible();
  await expect(page.locator('main input[type=checkbox]:checked')).toHaveCount(0);
  await expect(page.getByText('Formações por evento', { exact: true })).toBeVisible();
});
