import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

for (const enabled of [true, false]) {
  test('catalog and team layout with medley studio ' + enabled, async ({ page }) => {
    test.setTimeout(120_000);
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== 'demo-musicscale') throw new Error('Local demo only');
    const { default: admin } = await import('firebase-admin');
    if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
    expect(admin.app().options.projectId).toBe('demo-musicscale');
    const org = admin.firestore().doc('organizations/org_a');
    const previous = (await org.get()).get('featureFlags');
    await org.update({ featureFlags: { ...previous, 'musicscale.medleyStudioV2': enabled } });
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await loginAsLeaderA(page);
      for (const route of ['/songs','/users','/band-scales']) {
        await page.goto(route);
        const main = page.locator('main');
        // Restores add songs before the seed record. Measure the first rendered result.
        const first = route === '/songs' ? page.locator('main .ms-songs-page').getByTestId(/^song-card-/).first()
          : route === '/users' ? main.getByRole('searchbox').first() : main.getByRole('heading', { level: 1 });
        await expect(first).toBeVisible();
        if (route === '/songs') {
          const toggle = main.locator('button[aria-controls="catalog-actions"]');
          const compact = await toggle.isVisible();
          if (compact) await toggle.click();
          await expect(main.locator('#catalog-actions')).toBeVisible();
          await expect(main.getByRole('button', { name: 'Criar medley', exact: true })).toHaveCount(enabled ? 1 : 0);
          if (compact) {
            await toggle.click();
            await expect(main.locator('#catalog-actions')).toBeHidden();
          }
        }
        for (const lang of ['pt','en','es']) {
          await page.evaluate(async ({lang, path}) => {
            const { default: i18n } = await import(path);
            await i18n.changeLanguage(lang);
          }, { lang, path: '/lib/i18n.ts' });
          for (const width of [320,390,768,1440]) {
            await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
            await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
            const label = [route,lang,width,enabled].join(' ');
            expect.soft(await main.evaluate(e => e.scrollWidth - e.clientWidth), label).toBeLessThanOrEqual(1);
            await expect.soft(first, label).toBeInViewport({timeout: 1500});
            if (route === '/users') {
              const summary = main.locator('.ms-users-page > details > summary');
              await expect(summary).toBeVisible();
              await expect(summary.locator('..')).toHaveJSProperty('open', width >= 768);
              if (width === 320) {
                await summary.focus();
                await page.keyboard.press('Enter');
                await expect(summary.locator('..')).toHaveJSProperty('open', true);
                await page.keyboard.press('Enter');
                await expect(summary.locator('..')).toHaveJSProperty('open', false);
              }
            }
            if (route === '/songs' && width === 320) {
              const search = main.getByRole('searchbox').first();
              await expect(search).toBeInViewport();
              expect.soft((await search.boundingBox())!.y + 44, label).toBeLessThan(560);
            }
            if (route === '/users' && width === 320) {
              const member = first.locator('..').getByRole('button').first();
              await expect(member).toBeVisible();
              expect.soft((await member.boundingBox())!.y + 44, label).toBeLessThan(560);
            }
            if (route !== '/band-scales' && width === 320) {
              const rect = await first.boundingBox();
              expect.soft(rect!.y + 44, label).toBeLessThan(560);
            }
          }
        }
      }
    } finally {
      await org.update({ featureFlags: previous === undefined ? admin.firestore.FieldValue.delete() : previous });
    }
  });
}
