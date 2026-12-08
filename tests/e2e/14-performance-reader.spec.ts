import { test, expect } from './helpers/base';
import { captureFullPage } from './helpers/visualHelper';
import { loginAsLeaderA } from './helpers/auth';
import admin from 'firebase-admin';
import type { Locator } from '@playwright/test';


// Screenshots on slower WebKit runners may outlast the reader's intentional
// idle timeout. Restore the real controls using the same tap as a musician.
async function revealControls(reader: Locator, scroll: Locator) {
  const tools = reader.getByRole('button', { name: 'Ferramentas', exact: true });
  if (!(await tools.isVisible())) {
    await scroll.getByText('Cantamos juntos no ensaio', { exact: true }).first().click();
  }
  await expect(tools).toBeVisible();
}

async function seedPerformanceSong(projectName: string) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Performance fixtures require the local demo Firestore emulator.');
  }
  if (admin.apps.length === 0) admin.initializeApp({ projectId: 'demo-musicscale' });
  const ref = admin.firestore().collection('songs').doc(`visual_performance_${projectName}`);
  await ref.set({
    organizationId: 'org_a',
    title: 'Ensaio Performance E2E',
    artist: 'Banda Sintética',
    key: 'C',
    originalKey: 'C',
    selectedKey: 'C',
    bpm: 120,
    status: 'active',
    tagIds: [],
    lyrics: 'Cantamos juntos no ensaio',
    chords: '[Intro] C G Am F\n[Verso]\nC        G\nCantamos juntos no ensaio\n[Solo]\nC G Am F\ne|--3--5--|\nB|--------|\n[Refrão]\nC G Am F\nCantamos juntos no ensaio',
    chordsUrl: '',
    videoUrl: '',
    createdAt: new Date().toISOString(),
    lastPlayed: null,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A' },
  });
  return { id: ref.id, cleanup: async () => { await ref.delete(); } };
}

test('keeps solo accompaniment visible with tablature closed and exposes reader tools', async ({ page }, testInfo) => {
  const fixture = await seedPerformanceSong(testInfo.project.name);
  try {
    await loginAsLeaderA(page);
    await page.goto('/songs');
    await page.getByTestId(`song-card-${fixture.id}`).click();
    await expect(page.getByRole('heading', { name: 'Ensaio Performance E2E', level: 2 })).toBeVisible();
    await page.getByRole('button', { name: 'Abrir Performance', exact: true }).click();
    const reader = page.locator('[data-performance-mode="true"]');
    const scroll = reader.getByTestId('chord-reader-scroll');
    await expect(scroll).toBeVisible();
    const tab = scroll.locator('details').filter({ has: page.locator('pre').filter({ hasText: 'e|--3--5--|' }) });
    await expect(tab).toHaveCount(1);
    const summary = tab.locator('summary');
    await summary.scrollIntoViewIfNeeded();
    const accompaniment = tab.locator('..').locator(':scope > div').getByLabel(/^C\s+G\s+Am\s+F$/);
    await expect(accompaniment).toBeVisible();
    await expect(tab.locator('pre')).toBeHidden();
    await captureFullPage(page, testInfo, 'performance-solo-collapsed');

    await summary.click();
    await expect(tab.locator('pre')).toBeVisible();
    await captureFullPage(page, testInfo, 'performance-tablature-expanded');
    await summary.click();
    await expect(tab.locator('pre')).toBeHidden();
    await expect(accompaniment).toBeVisible();

    await revealControls(reader, scroll);
    const transpose = reader.getByRole('button', { name: 'Subir 1 semitom', exact: true });
    await transpose.click();
    await expect(reader.getByTestId('chords-viewer-transposed-key').locator('[data-musical-note]')).toHaveAttribute('data-musical-note', /^(C#|Db)$/);
    const shiftedBase = scroll.locator('details').filter({ has: page.locator('summary') }).first().locator('..').locator(':scope > div').getByLabel(/^(C#|Db)\s+(G#|Ab)\s+(A#m|Bbm)\s+(F#|Gb)$/);
    await expect(shiftedBase).toBeVisible();
    await expect(scroll.locator('details pre').first()).toBeHidden();
    await captureFullPage(page, testInfo, 'performance-transposed');

    await revealControls(reader, scroll);
    await reader.getByRole('button', { name: 'Ferramentas', exact: true }).click();
    const tools = page.getByRole('dialog', { name: 'Ferramentas' });
    await expect(tools).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Abrir Pad de palco' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Abrir metrônomo de palco' })).toBeVisible();
    await captureFullPage(page, testInfo, 'performance-tools');
    await tools.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(tools).toBeHidden();

    await revealControls(reader, scroll);
    await reader.getByTestId('chord-reader-top-controls').getByRole('button', { name: 'Letra', exact: true }).click();
    const lyrics = page.getByTestId('lyrics-reader-scroll');
    await expect(lyrics.getByText('Cantamos juntos no ensaio', { exact: true })).toBeVisible();
    await captureFullPage(page, testInfo, 'performance-lyrics');
    await page.getByRole('button', { name: 'Fechar leitor' }).click();
    await expect(lyrics).toBeHidden();
  } finally {
    await fixture.cleanup();
  }
});

test('searches from both scale readers, previews an unplanned song and preserves the stored setlist', async ({ page }, testInfo) => {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Live search fixtures require the local demo Firestore emulator.');
  }
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  const db = admin.firestore();
  const suffix = testInfo.project.name;
  const first = db.collection('songs').doc('live_search_first_' + suffix);
  const extra = db.collection('songs').doc('live_search_extra_' + suffix);
  const scale = db.collection('scales').doc('live_search_scale_' + suffix);
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 7);
  const songFields = { organizationId: 'org_a', artist: 'Banda Sintética', key: 'C',
    originalKey: 'C', selectedKey: 'C', bpm: 120, status: 'active', tagIds: [],
    chordsUrl: '', videoUrl: '', createdAt: new Date().toISOString(), lastPlayed: null,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null } };
  try {
    const batch = db.batch();
    batch.set(first, { ...songFields, title: 'Ensaio principal E2E ' + suffix,
      lyrics: 'Cantamos juntos no ensaio', chords: '[Verso]\nC G\nCantamos juntos no ensaio' });
    batch.set(extra, { ...songFields, title: 'Canção espontânea E2E ' + suffix,
      lyrics: 'Letra espontânea de teste', chords: '[Verso]\nC G\nLetra espontânea de teste' });
    batch.set(scale, { organizationId: 'org_a', title: 'Escala Live Search ' + suffix,
      date: date.toISOString().split('T')[0], time: '19:00', startTime: '19:00',
      status: 'published', songIds: [first.id], eventTypeId: 'type_a', locationId: 'loc_a',
      eventNameId: 'name_a', createdAt: admin.firestore.FieldValue.serverTimestamp(), createdBy: 'user_leader_a' });
    await batch.commit();
    await loginAsLeaderA(page);
    await page.goto('/scales/' + scale.id);
    await page.getByTestId('performance-mode-button-' + first.id).click();
    const reader = page.locator('[data-performance-mode="true"]');
    const scroll = reader.getByTestId('chord-reader-scroll');
    await expect(scroll).toBeVisible();
    await revealControls(reader, scroll);
    await reader.getByTestId('chords-live-search').click();
    const dialog = page.getByRole('dialog', { name: 'Buscar música' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('searchbox').fill('canção espontânea e2e ' + suffix);
    const open = dialog.getByRole('button', { name: 'Abrir Canção espontânea E2E ' + suffix + ' do repertório' });
    await expect(open).toBeEnabled();
    await captureFullPage(page, testInfo, 'live-search-chords');
    await open.click();
    const preview = page.getByTestId('live-repertoire-preview');
    await expect(preview).toBeVisible();
    await expect(preview.getByText('Letra espontânea de teste', { exact: true })).toBeVisible();
    await captureFullPage(page, testInfo, 'live-search-temporary-chart');
    await preview.getByRole('button', { name: 'Voltar à música da escala' }).click();
    await expect(preview).toBeHidden();
    await expect(scroll.getByText('Cantamos juntos no ensaio', { exact: true })).toBeVisible();
    await revealControls(reader, scroll);
    await reader.getByTestId('chord-reader-top-controls').getByRole('button', { name: 'Letra', exact: true }).click();
    const lyrics = page.getByTestId('lyrics-reader-scroll');
    await expect(lyrics.getByText('Cantamos juntos no ensaio', { exact: true })).toBeVisible();
    await page.getByTestId('lyrics-live-search').click();
    await dialog.getByRole('searchbox').fill('canção espontânea e2e ' + suffix);
    await open.click();
    await expect(preview.getByText('Letra espontânea de teste', { exact: true })).toBeVisible();
    await captureFullPage(page, testInfo, 'live-search-temporary-lyrics');
    await preview.getByRole('button', { name: 'Voltar à música da escala' }).click();
    await expect(lyrics.getByText('Cantamos juntos no ensaio', { exact: true })).toBeVisible();
    expect((await scale.get()).data()?.songIds).toEqual([first.id]);

    // Save through the real browser/API/emulator boundary, then confirm the
    // active reader sees the server's setlist, without leaving the song.
    await page.getByTestId('lyrics-live-search').click();
    await dialog.getByRole('searchbox').fill('canção espontânea e2e ' + suffix);
    await open.click();
    await expect(preview.getByRole('button', { name: 'Salvar como próxima' })).toBeEnabled();
    await preview.getByRole('button', { name: 'Salvar como próxima' }).click();
    await expect(preview.getByText('Música incluída na escala.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await scale.get()).data()?.songIds).toEqual([first.id, extra.id]);
    await captureFullPage(page, testInfo, 'live-search-saved');
    await preview.getByRole('button', { name: 'Voltar à música da escala' }).click();
    await expect(lyrics.getByText('Cantamos juntos no ensaio', { exact: true })).toBeVisible();
    await page.getByTestId('lyrics-live-search').click();
    const second = dialog.getByRole('button', { name: 'Abrir Canção espontânea E2E ' + suffix + ', posição 2' });
    await expect(second).toBeEnabled();
    await second.click();
    await expect(lyrics.getByText('Letra espontânea de teste', { exact: true })).toBeVisible();
    expect((await scale.get()).data()?.songIds).toEqual([first.id, extra.id]);
  } finally {
    // Clean up only records for this synthetic scale, never shared fixtures.
    for (const name of ['musicscale_live_insert_receipts', 'musicscale_live_insert_audit']) {
      const records = await db.collection(name).where('entityId', '==', scale.id).get();
      await Promise.all(records.docs.map(record => record.ref.delete()));
    }
    await Promise.all([scale.delete(), first.delete(), extra.delete()]);
  }
});
