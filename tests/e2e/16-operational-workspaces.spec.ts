import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';
import { captureFullPage } from './helpers/visualHelper';
import { seedVisualFixedFormation } from './helpers/emulatorAssertions';

test('renders populated and empty member search with accessible controls', async ({ page }, testInfo) => {
  await loginAsLeaderA(page);
  await page.goto('/users');
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Integrantes', exact: true })).toBeVisible();
  const search = main.getByRole('searchbox', { name: 'Buscar integrante por nome ou e-mail...' });
  await expect(search).toBeVisible();
  await expect(main.getByText('leader@orga.test', { exact: true }).first()).toBeVisible();
  await captureFullPage(page, testInfo, 'users-directory');
  await search.fill('zz-e2e-nonexistent-member-zz');
  await expect(main.getByText('Nenhum integrante encontrado para esta busca.', { exact: true })).toBeVisible();
  await captureFullPage(page, testInfo, 'users-empty-search');
  await search.clear();
  await expect(main.getByText('leader@orga.test', { exact: true }).first()).toBeVisible();
});

test('renders a fixed formation and allows non-destructive edit and delete cancellation', async ({ page }, testInfo) => {
  const fixture = await seedVisualFixedFormation(testInfo.project.name);
  try {
    await loginAsLeaderA(page);
    await page.goto('/band-scales');
    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: 'Escalas Fixas da Banda', exact: true })).toBeVisible();
    const card = main.getByTestId(`fixed-band-formation-${fixture.id}`);
    await expect(card.getByRole('heading', { name: 'Formação de Ensaio E2E' })).toBeVisible();
    await captureFullPage(page, testInfo, 'fixed-band-formation');
    await card.getByRole('button', { name: 'Editar escala fixa', exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Editar Escala Fixa', exact: true });
    await expect(edit.getByLabel('Nome da Escala Fixa')).toHaveValue('Formação de Ensaio E2E');
    await captureFullPage(page, testInfo, 'fixed-band-edit');
    await edit.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(edit).toBeHidden();
    await card.getByRole('button', { name: 'Excluir escala fixa', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: /Excluir Escala Fixa.*Formação de Ensaio E2E/ });
    await expect(confirmation).toBeVisible();
    await captureFullPage(page, testInfo, 'fixed-band-delete-confirmation');
    await confirmation.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(confirmation).toBeHidden();
    await expect(card).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});


test('keeps a single viewport-wide ambient canvas across workspace routes', async ({ page }, testInfo) => {
  await loginAsLeaderA(page);
  const canvas = page.getByTestId('app-ambient-canvas');
  const measure = () => canvas.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight,
      image: style.backgroundImage, size: style.backgroundSize,
      workspace: getComputedStyle(el.querySelector('.ms-route-workspace')!).backgroundColor,
      scroll: getComputedStyle(el.querySelector('.ms-route-scroll')!).backgroundColor };
  });
  await expect(canvas).toBeVisible();
  const initial = await measure();
  expect(initial.x).toBeCloseTo(0, 0);
  expect(initial.y).toBeCloseTo(0, 0);
  expect(initial.width).toBeCloseTo(initial.viewportWidth, 0);
  expect(initial.height).toBeCloseTo(initial.viewportHeight, 0);
  expect(initial.image).toContain('radial-gradient');
  expect(initial.size).toContain('100% 100%');
  expect(initial.workspace).toBe('rgba(0, 0, 0, 0)');
  expect(initial.scroll).toBe('rgba(0, 0, 0, 0)');
  await captureFullPage(page, testInfo, 'ambient-dashboard');
  await page.goto('/library');
  await expect(page.getByTestId('library-ambient-workspace')).toBeVisible();
  await expect(page.getByTestId('library-ambient-workspace')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const library = await measure();
  expect(library.image).toBe(initial.image);
  expect(library.width).toBeCloseTo(library.viewportWidth, 0);
  expect(library.height).toBeCloseTo(library.viewportHeight, 0);
  await page.locator('main').evaluate(el => { el.scrollTop = 200; });
  expect((await measure()).image).toBe(initial.image);
  await captureFullPage(page, testInfo, 'ambient-library');
});
