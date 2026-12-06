import { test, expect } from './helpers/base';
import { captureFullPage } from './helpers/visualHelper';
import { loginAsLeaderA } from './helpers/auth';
import admin from 'firebase-admin';

test('keeps long chords aligned and opens save on the first tap after idle', async ({ page }, testInfo) => {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Reader fixtures require the local demo Firestore emulator.');
  }
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  const ref = admin.firestore().collection('songs').doc(`reader_wrap_save_${testInfo.project.name}`);
  const longLyric = 'We sing together in a synthetic rehearsal';
  await ref.set({
    organizationId: 'org_a', title: 'Ensaio de alinhamento E2E', artist: 'Banda Sintética',
    key: 'C', originalKey: 'C', selectedKey: 'C', bpm: 120, status: 'active',
    tagIds: [], lyrics: longLyric, chords: '[Verso]\nC               G7(13)              Am11\n' + longLyric + '\n[Refrão]\nC G Am F\nCantamos juntos',
    chordsUrl: '', videoUrl: '', createdAt: new Date().toISOString(), lastPlayed: null,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A' },
  });
  try {
    await loginAsLeaderA(page);
    await page.goto('/songs');
    await page.getByTestId(`song-card-${ref.id}`).click();
    await page.getByRole('button', { name: 'Abrir Performance', exact: true }).click();
    const reader = page.locator('[data-performance-mode="true"]');
    const row = reader.locator('[data-aligned-chart-row]').filter({ hasText: longLyric });
    await expect(row).toHaveCount(1);
    await expect(row).toBeVisible();
    const tokens = row.locator('[data-chord-token]');
    await expect(tokens).toHaveCount(3);
    await expect(tokens.last()).toHaveAttribute('data-chord-token', 'Am11');
    const layout = await row.evaluate(el => {
      const items = [...el.querySelectorAll<HTMLElement>('[data-chord-token]')];
      const inner = el.firstElementChild as HTMLElement;
      const tops = items.map(item => item.getBoundingClientRect().top);
      return { oneRow: Math.max(...tops) - Math.min(...tops) < 1,
        whiteSpace: getComputedStyle(inner).whiteSpace,
        atomic: items.every(item => getComputedStyle(item).whiteSpace === 'nowrap') };
    });
    expect(layout).toEqual({ oneRow: true, whiteSpace: 'pre', atomic: true });
    const topControls = reader.getByTestId('chord-reader-top-controls');
    if (!(await topControls.isVisible())) await row.getByText(longLyric, { exact: true }).click();
    await reader.getByRole('button', { name: 'Subir 1 semitom', exact: true }).click();
    await expect(reader.getByTestId('chords-viewer-transposed-key').locator('[data-musical-note]')).toHaveAttribute('data-musical-note', /^(C#|Db)$/);
    await expect(topControls).toBeHidden({ timeout: 10_000 });
    const save = reader.getByTestId('performance-save-actions').getByRole('button', { name: /^Salvar tom /i });
    await expect(save).toBeVisible();
    const bounds = await save.boundingBox();
    if (!bounds) throw new Error('Pending save has no visible bounds');
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); }
    const dialog = page.getByRole('dialog', { name: /Salvar/i });
    await expect(dialog).toBeVisible();
    await captureFullPage(page, testInfo, 'reader-save-after-idle');
    await dialog.getByRole('button', { name: /repertório/i }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await ref.get()).data()?.selectedKey).toMatch(/^(C#|Db)$/);
  } finally { await ref.delete(); }
});
