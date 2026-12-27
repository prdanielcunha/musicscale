import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import admin from 'firebase-admin';
import type { Locator } from '@playwright/test';

test('repertoire key save survives next and previous; favorites are shared across workspaces', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      process.env.GCLOUD_PROJECT !== 'demo-musicscale') throw new Error('Local demo fixtures only.');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  const db = admin.firestore();
  const first = db.collection('songs').doc('reader_saved_key_' + testInfo.project.name);
  const second = db.collection('songs').doc('reader_saved_next_' + testInfo.project.name);
  const scale = db.collection('scales').doc('reader_saved_scale_' + testInfo.project.name);
  const fields = { organizationId:'org_a', artist:'Banda Sintética', key:'C', originalKey:'C', selectedKey:'C',
    bpm:120, status:'active', tagIds:[], chordsUrl:'', videoUrl:'', createdAt:new Date().toISOString(), lastPlayed:null,
    createdBy:{uid:'user_leader_a',displayName:'Líder A'}, metadata:{chordContentKey:'C'} };
  const date = new Date(); date.setUTCDate(date.getUTCDate()+7);
  try {
    const batch = db.batch();
    batch.set(first,{...fields,title:'Ensaio tom confirmado E2E',lyrics:'Linha sintética de confirmação',chords:'[Verso]\nC G Am F\nLinha sintética de confirmação'});
    batch.set(second,{...fields,title:'Ensaio próxima música E2E',lyrics:'Outra linha sintética',chords:'[Verso]\nC G Am F\nOutra linha sintética'});
    batch.set(scale,{organizationId:'org_a',title:'Escala tom salvo E2E',date:date.toISOString().split('T')[0],time:'19:00',startTime:'19:00',status:'published',
      songIds:[first.id,second.id],songSettings:{[first.id]:{key:'C',bpm:120}},eventTypeId:'type_a',locationId:'loc_a',eventNameId:'name_a',
      createdAt:admin.firestore.FieldValue.serverTimestamp(),createdBy:'user_leader_a'});
    await batch.commit();
    await loginAsLeaderA(page);
    await page.goto('/scales/'+scale.id);
    await page.getByTestId('performance-mode-button-'+first.id).click();
    const reader = page.locator('[data-performance-mode="true"]');
    const scroll = reader.getByTestId('chord-reader-scroll');
    const key = reader.getByTestId('chords-viewer-transposed-key').locator('[data-musical-note]');
    // Reader controls auto-hide after a short idle window and unmount. On
    // slower WebKit runners that can happen while Playwright is still waiting
    // for the button to become stable, after which a plain click retries a
    // detached element until the whole test times out. Reveal the controls
    // with the same tap a musician uses and retry a bounded number of times.
    const clickReaderControl = async (control: Locator, lyric: string) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!(await control.isVisible())) await scroll.getByText(lyric,{exact:true}).click();
        try { await control.click({timeout:2_500}); return; }
        catch (error) { if (attempt === 2) throw error; }
      }
    };
    await expect(key).toHaveAttribute('data-musical-note','C');
    await clickReaderControl(reader.getByRole('button',{name:'Subir 1 semitom',exact:true}),'Linha sintética de confirmação');
    await expect(key).toHaveAttribute('data-musical-note',/^(C#|Db)$/);
    await reader.getByTestId('performance-save-actions').getByRole('button',{name:/^Salvar tom /i}).click();
    await page.getByRole('dialog',{name:/Salvar/i}).getByRole('button',{name:/repertório/i}).click();
    await expect.poll(async()=> (await first.get()).data()?.selectedKey).toMatch(/^(C#|Db)$/);
    await expect(key).toHaveAttribute('data-musical-note',/^(C#|Db)$/);
    await clickReaderControl(reader.getByTestId('performance-next-song'),'Linha sintética de confirmação');
    await expect(scroll.getByText('Outra linha sintética',{exact:true})).toBeVisible();
    await expect(key).toHaveAttribute('data-musical-note','C');
    await clickReaderControl(reader.getByTestId('performance-previous-song'),'Outra linha sintética');
    await expect(scroll.getByText('Linha sintética de confirmação',{exact:true})).toBeVisible();
    await expect(key).toHaveAttribute('data-musical-note',/^(C#|Db)$/);
    // The repertoire-only command must not modify the explicit shared scale key.
    expect((await scale.get()).data()?.songSettings[first.id].key).toBe('C');
    page.once('dialog', dialog => dialog.accept());
    await clickReaderControl(reader.getByTestId('close-chords-viewer'),'Linha sintética de confirmação');
    await expect(reader).toBeHidden();
    // The full suite shares org_a and the repertoire is title-sorted/paginated;
    // search for the fixture instead of assuming it is on the first page.
    const searchFixture = async (route: '/songs' | '/chords' | '/lyrics') => {
      // A client-side transition can still render the departing workspace.
      // Wait for the destination-specific search instead of filling whichever
      // search input happens to exist first. Assert the default filter state,
      // so stale filters or a real favorites regression cannot be hidden.
      const search = page.getByTestId(route.slice(1) + '-catalog-search');
      await expect(search).toBeVisible({timeout:20_000});
      await expect(page.getByTestId('favorite-songs-filter')).toHaveAttribute('aria-pressed','false');
      await search.fill('Ensaio tom confirmado E2E');
      await expect(search).toHaveValue('Ensaio tom confirmado E2E');
    };
    await page.goto('/songs');
    await searchFixture('/songs');
    const favorite = page.getByTestId('favorite-song-'+first.id);
    await expect(favorite).toHaveAttribute('aria-pressed','false',{timeout:20_000});
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed','true');
    await page.getByTestId('favorite-songs-filter').click();
    await expect(page.getByTestId('song-card-'+first.id)).toBeVisible();
    await expect(page.getByTestId('song-card-'+second.id)).toHaveCount(0);
    for (const route of ['/chords','/lyrics'] as const) {
      await page.goto(route);
      await searchFixture(route);
      await expect(favorite).toHaveAttribute('aria-pressed','true');
      await page.getByTestId('favorite-songs-filter').click();
      await expect(favorite).toBeVisible();
      await expect(page.getByTestId('favorite-song-'+second.id)).toHaveCount(0);
    }
    await favorite.click();
    await expect(favorite).toHaveCount(0);
    await page.goto('/songs');
    await searchFixture('/songs');
    await expect(favorite).toHaveAttribute('aria-pressed','false',{timeout:20_000});
  } finally {
    const batch = db.batch(); batch.delete(scale); batch.delete(first); batch.delete(second); await batch.commit();
  }
});
