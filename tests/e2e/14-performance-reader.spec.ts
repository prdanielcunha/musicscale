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
    await expect(accompaniment).toBeVisible();
    await expect(tab.locator('pre')).not.toContainText('C G Am F');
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
    const pin = tools.getByRole('button', { name: 'Fixar controles de palco' });
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await captureFullPage(page, testInfo, 'performance-tools');
    await tools.getByText('Aparência', { exact: true }).click();
    const preview = tools.getByTestId('reader-appearance-preview');
    await expect(preview).toBeVisible();
    const musical = tools.getByRole('button', { name: 'Musical ♭ ♯', exact: true });
    const ascii = tools.getByRole('button', { name: 'Tradicional b #', exact: true });
    await ascii.click();
    await expect(preview).toContainText('Bb');
    await expect(preview).toContainText('F#m7');
    await tools.getByRole('button', { name: 'Signature', exact: true }).click();
    await expect(ascii).toHaveAttribute('aria-pressed', 'true');
    await musical.click();
    await expect(preview).toContainText('B♭');
    await expect(preview).toContainText('F♯m7');
    const chartPreview = preview.getByTestId('reader-preview-chart');
    const initialSize = await chartPreview.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    await tools.getByRole('button', { name: 'Aumentar o texto', exact: true }).click();
    await expect(chartPreview).toHaveCSS('font-size', `${initialSize + 1}px`);
    await tools.getByRole('button', { name: 'Diminuir o texto', exact: true }).click();
    const chord = preview.locator('[data-chord-token]').first();
    const initialColor = await chord.evaluate(el => getComputedStyle(el).color);
    await tools.getByRole('group', { name: /cor da cifra/i }).getByRole('button', { pressed: false }).first().click();
    await expect.poll(() => chord.evaluate(el => getComputedStyle(el).color)).not.toBe(initialColor);
    await captureFullPage(page, testInfo, 'performance-appearance-preview');
    await tools.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(tools).toBeHidden();

    // Pinning blocks both tap-to-hide and the 3.2-second idle timer.
    await scroll.getByText('Cantamos juntos no ensaio', { exact: true }).first().click();
    await expect(reader.getByRole('button', { name: 'Ferramentas', exact: true })).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(reader.getByRole('button', { name: 'Ferramentas', exact: true })).toBeVisible();
    await reader.getByRole('button', { name: 'Ferramentas', exact: true }).click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await tools.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(tools).toBeHidden();
    await scroll.getByText('Cantamos juntos no ensaio', { exact: true }).first().click();
    await expect(reader.getByRole('button', { name: 'Ferramentas', exact: true })).toBeHidden();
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
      lyrics: 'Letra espontânea de teste', chords: '[Verso]\nC G Am F\nLetra espontânea de teste\n' + Array.from({ length: 28 }, (_, i) => 'C G Am F\nEstrofe sintética ' + (i + 1)).join('\n') });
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
    const temporaryScroll = preview.getByTestId('live-preview-scroll');
    await expect(temporaryScroll).toBeVisible();
    // Presence in the DOM does not prove the sticky controls leave room to read.
    await expect(temporaryScroll.getByLabel(/^C\s+G\s+Am\s+F$/).first()).toBeInViewport({ ratio: 0.9 });
    await expect(temporaryScroll.getByText('Letra espontânea de teste', { exact: true })).toBeInViewport({ ratio: 0.9 });
    const key = preview.getByTestId('live-preview-key').locator('[data-musical-note]');
    await expect(key).toHaveAttribute('data-musical-note', 'C');
    await preview.getByRole('button', { name: 'Subir um semitom temporário' }).click();
    await expect(key).toHaveAttribute('data-musical-note', /^(C#|Db)$/);
    await expect(temporaryScroll.getByLabel(/^(C#|Db)\s+(G#|Ab)\s+(A#m|Bbm)\s+(F#|Gb)$/).first()).toBeVisible();
    await preview.getByRole('button', { name: 'Aumentar texto temporário' }).click();
    await expect(temporaryScroll.locator('[style*="font-size: 22px"]').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Iniciar rolagem temporária' }).click();
    await expect.poll(async () => temporaryScroll.evaluate(el => el.scrollTop), { timeout: 8000 }).toBeGreaterThan(8);
    await preview.getByRole('button', { name: 'Pausar rolagem temporária' }).click();
    await expect(preview.getByRole('button', { name: 'Salvar como próxima' })).toBeInViewport();
    await expect(preview.getByRole('button', { name: 'Voltar à música da escala' })).toBeInViewport();
    expect((await extra.get()).data()?.key).toBe('C');
    expect((await scale.get()).data()?.songIds).toEqual([first.id]);
    await temporaryScroll.evaluate(el => { el.scrollTop = 0; });
    await expect(temporaryScroll.getByLabel(/^(C#|Db)\s+(G#|Ab)\s+(A#m|Bbm)\s+(F#|Gb)$/).first()).toBeInViewport({ ratio: 0.9 });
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
    await expect(preview.getByTestId('live-preview-scroll').getByText('Letra espontânea de teste', { exact: true })).toBeInViewport({ ratio: 0.9 });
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

test('live insertion transactions preserve concurrent additions and reject revoked or foreign authority in Firestore emulator', async ({}, testInfo) => {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Live insertion transaction fixtures require the local demo Firestore emulator.');
  }
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  if (admin.app().options.projectId !== 'demo-musicscale') throw new Error('Unsafe emulator project');
  const db = admin.firestore();
  const { insertLiveScaleSong } = await import('../../services/server/scale/liveScaleInsertCommand');
  const { accessLiveInsertPolicy, LIVE_INSERT_POLICIES, LIVE_INSERT_RECEIPTS, LIVE_INSERT_AUDIT } =
    await import('../../services/server/scale/liveScaleInsertPolicy');
  const suffix = testInfo.project.name.replace(/[^A-Za-z0-9_-]/g, '_');
  const orgId = 'live_insert_tx_' + suffix;
  const owner = orgId + '_owner', musician = orgId + '_musician', vocalist = orgId + '_vocalist', observer = orgId + '_observer';
  const scaleId = orgId + '_scale';
  const [a, b, x, y, foreign] = ['a','b','x','y','foreign'].map(id => orgId + '_' + id);
  const org = db.collection('organizations').doc(orgId);
  const scale = db.collection('scales').doc(scaleId);
  const refs = [org, scale, ...[a,b,x,y,foreign].map(id => db.collection('songs').doc(id)),
    ...[owner,musician,vocalist,observer].flatMap(uid => [db.collection('users').doc(uid), org.collection('members').doc(uid)])];
  const execute = (uid: string, songId: string, placement: 'next' | 'end', key: string) =>
    insertLiveScaleSong({ authUid: uid, orgId, musicScaleId: scaleId, idempotencyKey: key,
      payload: placement === 'next' ? { songId, placement, anchorSongId: a } : { songId, placement },
      correlationId: key });
  const expectDenied = async (pending: Promise<unknown>, code = 'FORBIDDEN') => {
    let caught: unknown;
    try { await pending; } catch (error) { caught = error; }
    expect(caught).toMatchObject({ code });
  };
  try {
    const batch = db.batch();
    batch.set(org, { ownerUid: owner, status: 'active' });
    for (const uid of [owner,musician,vocalist,observer]) {
      batch.set(db.collection('users').doc(uid), { uid, displayName: uid });
      batch.set(org.collection('members').doc(uid), { uid, organizationId: orgId, status: 'active',
        organizationRole: uid === owner ? 'owner' : 'member' });
    }
    for (const id of [a,b,x,y,foreign]) {
      batch.set(db.collection('songs').doc(id), { organizationId: id === foreign ? 'different_tenant' : orgId,
        title: id, artist: 'Synthetic', key: 'C', status: 'active', lyrics: 'Synthetic lyrics', chords: 'C G' });
    }
    batch.set(scale, { organizationId: orgId, status: 'published', date: '2026-12-08',
      songIds: [a,b], publishRevision: 5, observations: 'preserve', songSettings: { [a]: { key: 'D' } },
      eventAssignments: [{ active: true, userId: musician, functionCategory: 'musical_instrument' },
        { active: true, userId: vocalist, functionCategory: 'vocal' }] });
    await batch.commit();
    await expectDenied(execute(musician, x, 'next', 'not-enabled'));
    await expectDenied(accessLiveInsertPolicy(db, { organizationId: orgId, uid: musician, allowAssignedMusicians: true }));
    expect(await accessLiveInsertPolicy(db, { organizationId: orgId, uid: owner })).toMatchObject({ allowAssignedMusicians: false });
    await accessLiveInsertPolicy(db, { organizationId: orgId, uid: owner, allowAssignedMusicians: true });
    await expectDenied(execute(observer, x, 'next', 'unassigned'));
    await expectDenied(execute(owner, foreign, 'end', 'foreign'), 'TENANT_MISMATCH');
    const [first, second] = await Promise.all([
      execute(musician, x, 'next', 'next-1'), execute(vocalist, y, 'end', 'end-1'),
    ]);
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(true);
    expect((await scale.get()).data()).toMatchObject({ songIds: [a,x,b,y], publishRevision: 5,
      observations: 'preserve', songSettings: { [a]: { key: 'D' } } });
    expect(await execute(musician, x, 'next', 'next-1')).toMatchObject({ fromCache: true, changed: true });
    const inserts = await db.collection(LIVE_INSERT_AUDIT).where('entityId', '==', scaleId).get();
    expect(inserts.size).toBe(2);
    await accessLiveInsertPolicy(db, { organizationId: orgId, uid: owner, allowAssignedMusicians: false });
    await expectDenied(execute(musician, x, 'next', 'next-1'));
    await expectDenied(execute(vocalist, y, 'end', 'end-1'));
    expect((await scale.get()).data()?.songIds).toEqual([a,x,b,y]);
  } finally {
    const cleanup = db.batch();
    for (const ref of refs) cleanup.delete(ref);
    cleanup.delete(db.collection(LIVE_INSERT_POLICIES).doc(orgId));
    for (const name of [LIVE_INSERT_RECEIPTS, LIVE_INSERT_AUDIT]) {
      const docs = await db.collection(name).where('organizationId', '==', orgId).get();
      docs.docs.forEach(doc => cleanup.delete(doc.ref));
    }
    await cleanup.commit();
  }
});
