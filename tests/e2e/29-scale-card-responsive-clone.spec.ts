import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import { seedPastScaleForResponsiveClone } from './helpers/emulatorAssertions';

test('past scale clone action fits the card and opens its own dialog', async ({ page }, testInfo) => {
  const { id, cleanup } = await seedPastScaleForResponsiveClone(testInfo.project.name);
  try {
    await loginAsLeaderA(page);
    await page.goto('/scales?tab=past');
    const card = page.getByTestId(`scale-card-${id}`);
    const clone = card.getByTestId(`clone-music-scale-${id}`);
    await expect(card).toBeVisible();
    await expect(clone).toHaveAccessibleName('Clonar escala');

    const sizes = testInfo.project.name.startsWith('mobile') ? [320, 375, 390, 430] : [page.viewportSize()!.width];
    for (const width of sizes) {
      await page.setViewportSize({ width, height: page.viewportSize()!.height });
      await clone.scrollIntoViewIfNeeded();
      await expect(clone).toBeVisible();
      const cardBox = (await card.boundingBox())!;
      const buttonBox = (await clone.boundingBox())!;
      expect(buttonBox.width).toBeGreaterThanOrEqual(44);
      expect(buttonBox.height).toBeGreaterThanOrEqual(44);
      expect(buttonBox.x).toBeGreaterThanOrEqual(cardBox.x - 1);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
      expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(width + 1);
      if (width < 1280) await expect(clone.getByText('Clonar', { exact: true })).toBeHidden();
    }
    await clone.click();
    await expect(page.getByRole('dialog').getByText('Clonar escala', { exact: true })).toBeVisible();
    await expect(page.getByTestId('edit-scale-detail-button')).toHaveCount(0);
  } finally {
    await cleanup();
  }
});
