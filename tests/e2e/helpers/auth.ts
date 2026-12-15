import { Page, expect } from '@playwright/test';
import { setupNetworkMocks } from './network';

type LoginOptions = {
  preserveReleaseNews?: boolean;
};

export async function loginAs(
  page: Page,
  email: string,
  orgId: string,
  orgName: string,
  role: string,
  options: LoginOptions = {},
) {
  await setupNetworkMocks(page, orgId, role);

  // Keep UI assertions deterministic across Chromium/WebKit runners regardless
  // of the host locale. Product i18n remains untouched; this only selects the
  // Portuguese locale already supported by the app for this E2E suite.
  // Also mark the legacy first-use presentation as already seen before React mounts.
  await page.addInitScript(() => {
    window.localStorage.setItem('millionsnest_i18n_lng', 'pt');
    window.localStorage.setItem('i18nextLng', 'pt-BR');
    window.localStorage.setItem('musicscale_welcome_dismissed', 'true');
    window.localStorage.setItem('hasSeenOnboarding_v1', 'true');
  });

  // A reload with emulator-only memory persistence already redirects here.
  if (new URL(page.url()).pathname !== '/login') await page.goto('/login');
  await page.waitForURL('**/login');

  // /login is a public authentication surface and must mount independently of
  // tenant/ecosystem hydration. Prefer stable DOM ids once the email form opens.
  const emailButton = page.getByRole('button', { name: /Acessar com e-mail/i });
  const emailInput = page.locator('#login-email');

  await expect(emailButton.or(emailInput).first()).toBeVisible({ timeout: 10000 });
  if (await emailButton.isVisible().catch(() => false)) {
    await emailButton.click();
  }

  await expect(emailInput).toBeVisible({ timeout: 5000 });
  await emailInput.fill(email);

  const passwordInput = page.locator('#login-password');
  await expect(passwordInput).toBeVisible({ timeout: 5000 });
  await passwordInput.fill('password');

  const submit = page.locator('form button[type="submit"]').first();
  await expect(submit).toBeVisible({ timeout: 5000 });
  await submit.click();

  // Login intentionally transitions through /start while ecosystem context is
  // hydrated, and then reaches the canonical workspace at /.
  await page.waitForURL('**/', { timeout: 20000 });

  // Ensure no blocking screens are visible. Check for their real texts, not component names.
  const content = await page.innerHTML('body');
  if (
    content.includes('plano atual') ||
    content.includes('Assinatura') && content.includes('inativa') ||
    content.includes('timeout') ||
    content.includes('Erro de carregamento') ||
    content.includes('Acesso Negado')
  ) {
    throw new Error('Blocked by subscription, onboarding, timeout, or access denied screen.');
  }

  // The shell/header can show the organization before MusicData, suggestions and
  // the home experience finish hydrating. DashboardPage renders only skeletons
  // until those providers are all ready, and its real content always has a main
  // level-1 heading. Waiting for both prevents feature tests from racing the seed.
  await expect(page.getByText(orgName).first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('main').getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20000 });

  // Dismiss any legacy/dynamic onboarding announcement that may still appear.
  const onboardingDismiss = page.getByRole('button', { name: /Começar a usar/i });
  if (await onboardingDismiss.isVisible().catch(() => false)) {
    await onboardingDismiss.click();
    await expect(onboardingDismiss).toBeHidden({ timeout: 5000 });
  }

  // Release news is intentionally auto-presented for a real user. Most E2E specs
  // are testing unrelated flows, so acknowledge it here before returning control
  // to those tests. The dedicated release-news spec opts out and validates the
  // auto-open behavior itself.
  if (!options.preserveReleaseNews) {
    const releaseDialog = page.getByRole('dialog').filter({ has: page.locator('#release-title') });
    const appeared = await releaseDialog
      .waitFor({ state: 'visible', timeout: 2500 })
      .then(() => true)
      .catch(() => false);

    if (appeared) {
      const close = releaseDialog.getByRole('button', { name: 'Fechar', exact: true });
      await close.click();
      await expect(releaseDialog).toBeHidden({ timeout: 5000 });
    }
  }

  // From this point onward the E2E base fixture may route internally without a
  // full document reload. This preserves the proven hydrated providers and avoids
  // WebKit cancelling lazy module requests during hard page.goto transitions.
  (page as any)._musicscaleClientNavigationReady = true;
}

export async function loginAsLeaderA(page: Page, options: LoginOptions = {}) {
  await loginAs(page, 'leader@orga.test', 'org_a', 'Família Teste A', 'admin', options);
}

export async function loginAsLeaderB(page: Page, options: LoginOptions = {}) {
  await loginAs(page, 'leader@orgb.test', 'org_b', 'Família Teste B', 'admin', options);
}

export async function loginAsMusicianA(page: Page, options: LoginOptions = {}) {
  await loginAs(page, 'musician@orga.test', 'org_a', 'Família Teste A', 'member', options);
}

export async function loginAsObserverA(page: Page, options: LoginOptions = {}) {
  await loginAs(page, 'observer@orga.test', 'org_a', 'Família Teste A', 'visitor', options);
}
