import { test, expect } from './helpers/base';
import { captureFullPage } from './helpers/visualHelper';
import { loginAsLeaderA } from './helpers/auth';

test.describe('Songs Management', () => {
  test('Should list, view and interact with songs', async ({ page }, testInfo) => {
    await loginAsLeaderA(page);

    // Navigation has dedicated coverage; enter the canonical feature route directly.
    await page.goto('/songs');
    await page.waitForURL('**/songs');

    const songCard = page.getByTestId('song-card-song_a_1');
    await expect(songCard).toBeVisible();
    await expect(songCard.getByText('Música Sintética', { exact: true })).toBeVisible();
    await captureFullPage(page, testInfo, 'songs-list');

    await songCard.click();
    await expect(page.getByRole('heading', { name: 'Música Sintética', level: 2 })).toBeVisible({ timeout: 30_000 });
    await captureFullPage(page, testInfo, 'song-detail');
  });
});

test('opens a two-page score in the song and restores its materials list', async ({page}, testInfo) => {
  await loginAsLeaderA(page);
  await page.goto('/songs');
  await page.getByTestId('song-card-song_a_1').click();
  await page.getByRole('button', {name:'Materiais da música'}).click();
  const pdfPath = 'tests/e2e/fixtures/material-score.pdf';
  await page.route('**/api/song-materials/*/scores?*', route =>
    route.fulfill({json:{id:'sample-score'}}));
  await page.route('**/api/song-materials/*/scores/sample-score', route =>
    route.fulfill({path:pdfPath, contentType:'application/pdf'}));
  await page.getByLabel('Enviar partitura ou imagem').setInputFiles(pdfPath);
  await page.getByRole('button',{name:'material-score.pdf'}).click();
  const reader = page.getByRole('dialog',{name:'material-score.pdf'});
  await expect(reader.getByText('1 / 2')).toBeVisible();
  await expect(reader.locator('canvas')).toBeVisible();
  await captureFullPage(page, testInfo, 'score-pdf-reader');
  await reader.getByRole('button',{name:'Próxima página'}).click();
  await expect(reader.getByText('2 / 2')).toBeVisible();
  await reader.getByRole('combobox').selectOption('2');
  await reader.getByRole('button',{name:'Fechar'}).click();
  await expect(page.getByRole('button',{name:'material-score.pdf'})).toBeVisible();
});

test('pastes and reads a text score and opens an editable copy', async ({page}, testInfo)=>{
  await loginAsLeaderA(page);
  await page.goto('/songs');
  await page.getByTestId('song-card-song_a_1').click();
  await page.getByRole('button',{name:'Materiais da música'}).click();
  await page.route('**/api/song-materials/*/scores?*',route=>route.fulfill({json:{id:'text-score'}}));
  await page.route('**/api/song-materials/*/scores/text-score',route=>route.fulfill({body:'Intro\nA   B',contentType:'text/plain'}));
  await page.getByRole('button',{name:'Colar partitura em texto'}).click();
  await page.getByLabel('Nome do material').fill('Teclado');
  await page.getByLabel('Texto musical').fill('Intro\nA   B');
  await page.getByRole('button',{name:'Salvar material'}).click();
  await page.getByRole('button',{name:'Teclado.txt'}).click();
  const reader=page.getByRole('dialog',{name:'Teclado.txt'});
  await expect(reader.locator('pre')).toHaveText('Intro\nA   B');
  await captureFullPage(page, testInfo, 'score-text-reader');
  await reader.getByRole('button',{name:'Editar uma cópia'}).click();
  await expect(page.getByLabel('Texto musical')).toHaveValue('Intro\nA   B');
});
