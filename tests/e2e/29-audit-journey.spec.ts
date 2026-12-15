import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

test('catalog and reader searches reserve space for icons at all target widths', async ({ page, browserName }) => {
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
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
        const card = page.locator('main .ms-songs-page').getByTestId(/^song-card-/).first();
        await expect(card).toBeVisible();
        await expect(card).toBeInViewport();
        const rect = await card.boundingBox();
        expect(rect!.y + 44).toBeLessThan(560);
      }
      if (cdp) {
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
        await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBeCloseTo(2, 1);
      }
      await expect(input).toHaveAttribute('placeholder', /\S/);
      const term = 'Música de ensaio '.repeat(8);
      await input.fill(term);
      await expect(input).toHaveValue(term);
      const gap = await input.evaluate(field => {
        const icon = field.parentElement!.querySelector('svg')!;
        return field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft)
          - icon.getBoundingClientRect().right;
      });
      expect(gap).toBeGreaterThan(0);
      if (cdp) await input.press('Escape');
      else await input.clear();
      await expect(input).toHaveValue('');
      if (cdp) await cdp.send('Emulation.resetPageScaleFactor');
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
  const share = page.getByRole('button', { name: 'Compartilhar', exact: true });
  const whatsapp = page.getByRole('button', { name: 'Enviar no WhatsApp' });
  await expect(whatsapp).toHaveCount(0);
  await share.click();
  await expect(whatsapp).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Compartilhar imagem' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
  await expect(whatsapp).toHaveCount(0);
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

test('reload resumes only the final write of a 101-song import', async ({ page }, info) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Local demo Firestore required');
  }
  const { default: admin } = await import('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  expect(admin.app().options.projectId).toBe('demo-musicscale');
  const artist = 'Reload ' + info.project.name + '-' + admin.firestore().collection('songs').doc().id;
  const query = admin.firestore().collection('songs').where('artist', '==', artist);
  await loginAsLeaderA(page);
  await page.goto('/backup');
  await expect(page.locator('#backup-file')).toBeAttached();
  const songs = Array.from({ length: 101 }, (_, i) => ({ id: 'test' + i, title: 'Test ' + i, artist, key: 'C' }));
  const fixture = {
    metadata: { version: '1.2', appVersion: '1.0', exportDate: '2026-12-13', totalCollections: 1, organizationId: 'org_a' },
    collections: { songs },
  };
  // Interrupt at the batch boundary. The next invocation goes through the full UI.
  const result = await page.evaluate(async ({ fixture, path }) => {
    const { restoreBackup } = await import(path);
    try {
      await restoreBackup({
        backupData: fixture, scope: { uid: 'user_leader_a', active: true, organizationId: 'org_a' },
        bindToCurrentOrganization: true, collectionsToRestore: ['songs'],
        importToLocalOrganization: true, saveToGlobalLibrary: false, globalSongStatus: 'draft',
        songResolutions: Object.fromEntries(fixture.collections.songs.map(s => [s.id, 'CREATE_NEW'])),
        confirmPlan: () => true,
        onProgress: (_id: string, percentage: number) => { if (percentage > 0) throw new Error('paused'); },
      });
    } catch (e) { return (e as Error).message; }
  }, { fixture, path: '/services/backupService.ts' });
  expect(result).toBe('paused');
  const before = await query.get();
  expect(before.size).toBe(100);
  await page.evaluate(async path => (await import(path)).pauseEmulator(), '/tests/e2e/helpers/pauseEmulator.ts');
  await page.reload();
  await page.waitForURL('**/login', { timeout: 20_000 });
  // Emulator authentication is memory-only. Sign in again in the same tab.
  await loginAsLeaderA(page);
  await page.goto("/backup");
  await page.locator('#backup-file').setInputFiles({
    name: 'resume.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await page.getByRole('button', { name: 'Todos', exact: true }).last().click();
  await page.getByRole('button', { name: 'Importar Dados Selecionados' }).click();
  await page.getByRole('button', { name: 'Sim, Importar Dados' }).click();
  const confirmation = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await page.getByRole('button', { name: 'Continuar e Importar' }).click();
  expect(await confirmation).toContain('100 gravações já confirmadas');
  await expect(page.getByText('Importação concluída.')).toBeVisible();
  const after = await query.get();
  expect(after.size).toBe(101);
  const times = new Map(after.docs.map(d => [d.id, d.updateTime.toMillis()]));
  for (const d of before.docs) expect(times.get(d.id)).toBe(d.updateTime.toMillis());
});

test('backup controls and confirmation fit at 320px in each supported language', async ({ page }) => {
  await loginAsLeaderA(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/backup');
  await page.locator('#backup-file').setInputFiles({
    name: 'sample.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      metadata: { version: '1.2', appVersion: '1.0', exportDate: '2026-12-13', totalCollections: 1, organizationId: 'org_a' },
      collections: { songs: [{ id: 'sample', title: 'Example', artist: 'Demo' }] },
    })),
  });
  await page.getByRole('button', { name: 'Todos', exact: true }).last().click();
  const overflows: string[] = [];
  for (const lang of ['pt', 'en', 'es']) {
    const labels = await page.evaluate(async ({ lang, path }) => {
      const { default: instance } = await import(path);
      await instance.changeLanguage(lang);
      return ['start', 'confirmTitle', 'importYes', 'download'].map(key => instance.t('backupScope.' + key));
    }, { lang, path: '/lib/i18n.ts' });
    const start = page.getByRole('button', { name: labels[0], exact: true });
    await expect(start).toBeVisible();
    const clipped = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.left < -1 || box.right > innerWidth + 1 || element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1;
    };
    if (await start.evaluate(clipped) || await start.locator('span').last().evaluate(clipped)) overflows.push(lang + ' start');
    const download = page.getByRole('button', { name: labels[3], exact: true });
    if (await download.evaluate(clipped) || await download.locator('span').first().evaluate(clipped)) overflows.push(lang + ' download');
    await start.click();
    const dialog = page.getByRole('dialog', { name: labels[1] });
    const confirm = dialog.getByRole('button', { name: labels[2] });
    await expect(confirm).toBeVisible();
    if (await confirm.evaluate(clipped) || await dialog.locator('h3').evaluate(clipped)) overflows.push(lang + ' confirm');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  expect(overflows).toEqual([]);
});
