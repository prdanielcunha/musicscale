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
      await expect.poll(() => input.evaluate(el => parseFloat(getComputedStyle(el).paddingLeft)),
        { message: path + ' at ' + width }).toBeGreaterThanOrEqual(44);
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
  await expect(page).toHaveURL("/scales?tab=upcoming");
});

test('backup starts with no selected data and explains attendance exclusions', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.goto('/backup');
  await expect(page.getByText(/Respostas de presença e histórico ficam de fora/)).toBeVisible();
  await expect(page.locator('main input[type=checkbox]:checked')).toHaveCount(0);
  await expect(page.getByText('Formações por evento', { exact: true })).toBeVisible();
});

test('confirmed local restore leaves an ID collision untouched and binds the new song to its scale', async ({ page }, info) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Local demo Firestore required');
  }
  const { default: admin } = await import('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  expect(admin.app().options.projectId).toBe('demo-musicscale');
  const db = admin.firestore();
  await loginAsLeaderA(page);
  await page.goto('/backup');
  const scaleId = 'restore_' + info.project.name;
  const song = { id: 'song_a_1', title: 'Ensaio ' + scaleId, artist: 'Exemplo' };
  const fixture = {
    metadata: { version: '1.2', appVersion: '1.0', exportDate: '2026-12-13', totalCollections: 4, organizationId: 'org_a' },
    collections: {
      songs: [{ ...song, key: 'C' }], lyrics: [{ ...song, lyrics: 'Verso' }], chords: [{ ...song, chords: '[C]' }],
      scales: [{ id: scaleId, date: '2026-12-13', time: '19:00', eventTypeId: 'type_a', locationId: 'loc_a',
        status: 'draft', songIds: [song.id], songSettings: { [song.id]: { key: 'D' } } }],
    },
  };
  await page.locator('#backup-file').setInputFiles({
    name: 'sample.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByText(/Itens encontrados no backup/)).toBeVisible();
  await page.getByRole('button', { name: 'Todos', exact: true }).last().click();
  await page.getByRole('button', { name: 'Importar Dados Selecionados' }).click();
  await page.getByRole('button', { name: 'Sim, Importar Dados' }).click();
  await expect(page.getByLabel(song.title)).toHaveValue('CREATE_NEW');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Continuar e Importar' }).click();
  await expect(page.getByText('Importação concluída.')).toBeVisible();
  const scale = (await db.doc('scales/' + scaleId).get()).data()!;
  const destination = scale.songIds[0];
  expect(destination).not.toBe(song.id);
  expect(scale.songSettings[destination].key).toBe('D');
  expect((await db.doc('songs/' + destination).get()).data()).toMatchObject({ lyrics: 'Verso', chords: '[C]', organizationId: 'org_a' });
  expect((await db.doc('songs/' + song.id).get()).data()?.title).toBe('Música Sintética');
});
