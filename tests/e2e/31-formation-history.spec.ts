import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

test('formation draft survives dismissed Escape and Back, then restores focus on discard', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.goto('/band-scales');
  const trigger = page.getByRole('button', { name: 'Nova Escala Fixa', exact: true });
  await trigger.click();
  const name = page.locator('#fixed-scale-form #name');
  await name.fill('Ensaio');
  await expect.poll(() => page.evaluate(() => !!history.state.usr?.formationParent)).toBe(true);
  const confirm = async (action: () => Promise<unknown>, discard: boolean) => {
    const answer = page.waitForEvent('dialog').then(async dialog => {
      if (discard) await dialog.accept();
      else await dialog.dismiss();
      return dialog.message();
    });
    await action();
    expect(await answer).toBe('Descartar alterações?');
  };
  await confirm(() => page.keyboard.press('Escape'), false);
  await expect(name).toHaveValue('Ensaio');
  await confirm(() => page.goBack(), false);
  await expect(name).toHaveValue('Ensaio');
  await expect.poll(() => page.evaluate(() => !!history.state.usr?.formationParent)).toBe(true);
  await confirm(() => page.goBack(), true);
  await expect(name).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/band-scales$/);
  await page.goForward();
  await expect(page.locator('#fixed-scale-form')).toHaveCount(0);
});
