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
