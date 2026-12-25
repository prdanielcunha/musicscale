import { test as base } from '@playwright/test';

type TestFixtures = {
  ignoreErrorPattern: (pattern: RegExp) => void;
};

export const test = base.extend<TestFixtures>({
  ignoreErrorPattern: async ({ page }, use) => {
    let patterns: RegExp[] = [];
    await use((pattern: RegExp) => patterns.push(pattern));
    (page as any)._ignoredPatterns = patterns;
  },
  page: async ({ page, browserName }, use) => {
    const errors: string[] = [];
    // StartupInteractionBoundary deliberately wakes Cloud Run with an unsigned HEAD.
    // Only account for console messages backed by an actual rejected warmup.
    const warmupUrl = '/api/v1/ecosystem/access-context?organizationId=__startup_warmup__';
    const isWarmup = (url: string) => /^https?:/.test(page.url()) && url === new URL(warmupUrl, page.url()).href;
    let warmupMessages = 0;
    let warmupDenials = 0;
    (page as any)._ignoredPatterns = [];
    (page as any)._musicscaleClientNavigationReady = false;

    // Once loginAs() proves that the private workspace is fully hydrated, keep
    // feature-route navigation inside the already-running SPA. A hard page.goto
    // after login tears down the hydrated providers, restarts Firestore listeners,
    // and can cancel Vite lazy imports in WebKit, which the product ErrorBoundary
    // correctly interprets as a chunk-load failure. Authentication itself still
    // uses the native Playwright navigation because this flag stays false until
    // the login helper explicitly enables client-side navigation.
    const nativeGoto = page.goto.bind(page);
    const nativeWaitForURL = page.waitForURL.bind(page);

    const globToRegExp = (glob: string) => {
      let pattern = '^';
      for (let i = 0; i < glob.length; i += 1) {
        const char = glob[i];
        if (char === '*') {
          if (glob[i + 1] === '*') {
            pattern += '.*';
            i += 1;
          } else {
            pattern += '[^/]*';
          }
        } else if (char === '?') {
          pattern += '.';
        } else {
          pattern += char.replace(/[\\^$+?.()|{}[\]]/g, '\\$&');
        }
      }
      pattern += '$';
      return new RegExp(pattern);
    };

    const currentUrlMatches = (matcher: any) => {
      const href = page.url();
      if (!href) return false;

      if (typeof matcher === 'function') {
        try {
          return Boolean(matcher(new URL(href)));
        } catch {
          return false;
        }
      }

      if (matcher instanceof RegExp) {
        const lastIndex = matcher.lastIndex;
        const matched = matcher.test(href);
        matcher.lastIndex = lastIndex;
        return matched;
      }

      if (typeof matcher === 'string') {
        const matcherRegex = globToRegExp(matcher);
        if (matcherRegex.test(href)) return true;

        // Legacy feature specs use route-shaped globs (for example
        // `**/scales`) as a path assertion. React Router may normalize the
        // current location with search/hash state after pushState, even though
        // the canonical pathname is already correct. When the matcher itself
        // does not request query/hash matching, compare it against the URL with
        // those non-route components removed instead of waiting forever for a
        // second navigation that will never happen.
        if (!matcher.includes('?') && !matcher.includes('#')) {
          try {
            const current = new URL(href);
            const canonicalHref = `${current.origin}${current.pathname}`;
            return matcherRegex.test(canonicalHref);
          } catch {
            return false;
          }
        }
      }

      return false;
    };

    // Playwright waitForURL observes *future* navigations. Our SPA goto below has
    // already committed history.pushState before it returns, so a legacy pattern
    // like `await page.goto('/scales'); await page.waitForURL('**/scales')` must
    // be idempotent when the current URL already matches. Otherwise Playwright
    // waits 30 seconds for a second navigation that will never happen.
    (page as any).waitForURL = async (url: any, options?: any) => {
      if ((page as any)._musicscaleClientNavigationReady === true) {
        if (currentUrlMatches(url)) return;

        return nativeWaitForURL(url, {
          ...options,
          waitUntil: options?.waitUntil ?? 'commit',
        });
      }
      return nativeWaitForURL(url, options);
    };

    (page as any).goto = async (url: string, options?: any) => {
      if (
        (page as any)._musicscaleClientNavigationReady === true &&
        typeof url === 'string' &&
        url.startsWith('/')
      ) {
        const currentUrl = page.url();
        if (/^https?:\/\//i.test(currentUrl)) {
          const current = new URL(currentUrl);
          const target = new URL(url, current.origin);

          if (target.origin === current.origin && target.pathname !== '/login') {
            const nextHref = `${target.pathname}${target.search}${target.hash}`;

            await page.evaluate((href) => {
              const currentState = window.history.state || {};
              const currentIndex = typeof currentState.idx === 'number' ? currentState.idx : 0;

              window.history.pushState(
                {
                  ...currentState,
                  idx: currentIndex + 1,
                  key: `e2e-${Date.now()}`,
                },
                '',
                href,
              );
              window.dispatchEvent(
                new PopStateEvent('popstate', { state: window.history.state }),
              );
            }, nextHref);

            // pushState updates window.location synchronously. Waiting for a
            // future Playwright navigation here is incorrect and causes WebKit
            // and mobile timeouts because no second navigation is supposed to
            // happen. BrowserRouter commits on the following render turns.
            await page.evaluate(() => new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }));

            return null;
          }
        }
      }

      return nativeGoto(url, options);
    };
    
    page.on('pageerror', err => {
      errors.push(`PageError: ${err.message}`);
    });
    
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        const locationUrl = msg.location().url || '';
        if (isWarmup(locationUrl) && /401.*Unauthorized/i.test(text)) {
          warmupMessages++;
          return;
        }
        const isExpectedFinOpsPreflightDenial =
          locationUrl.includes('/api/admin/finops-diagnostics/preflight') &&
          /401|Unauthorized/i.test(text);
        const isExpectedFirestoreEmulatorTerminateResponse =
          /^http:\/\/127\.0\.0\.1:8080\/google\.firestore\.v1\.Firestore\/(?:Listen|Write)\/channel/i.test(locationUrl) &&
          /[?&]TYPE=terminate(?:&|$)/i.test(locationUrl) &&
          /400|Bad Request/i.test(text);
        const isExpectedGoogleClearDotBlock =
          /^https:\/\/www\.google\.com\/images\/cleardot\.gif(?:\?|$)/i.test(locationUrl) &&
          /Failed to load resource|ERR_BLOCKED_BY_CLIENT/i.test(text);
        const isExpectedFontPreconnectBlock =
          browserName === 'webkit' &&
          /^Failed to preconnect to https:\/\/fonts\.(?:googleapis|gstatic)\.com\//i.test(text);
        const ignoredPatterns = (page as any)._ignoredPatterns as RegExp[];
        const ignored =
          isExpectedFinOpsPreflightDenial ||
          isExpectedFirestoreEmulatorTerminateResponse ||
          isExpectedGoogleClearDotBlock ||
          isExpectedFontPreconnectBlock ||
          (ignoredPatterns && ignoredPatterns.some(p => p.test(text)));
        if (!ignored) {
          errors.push(`ConsoleError: ${text}`);
        }
      }
    });

    page.on('requestfailed', request => {
      const url = request.url();
      const failure = request.failure();
      if (!failure) return;

      const isExpectedFirestoreEmulatorTransportCancel =
        browserName === 'webkit' &&
        /^http:\/\/127\.0\.0\.1:8080\/google\.firestore\.v1\.Firestore\/(?:Listen|Write)\/channel/i.test(url) &&
        /Load request cancelled|cancelled|aborted/i.test(failure.errorText);
      const isExpectedGoogleClearDotBlock =
        /^https:\/\/www\.google\.com\/images\/cleardot\.gif(?:\?|$)/i.test(url) &&
        /^net::ERR_BLOCKED_BY_CLIENT(?:\.|$)/i.test(failure.errorText);

      // WebKit cancels Firestore emulator long-poll Listen/Write requests while
      // tearing down/recycling a hydrated page. That is transport cleanup, not a
      // product failure. Keep every other request failure strict.
      if (
        failure.errorText !== 'net::ERR_BLOCKED_BY_CLIENT' &&
        failure.errorText !== 'net::ERR_ABORTED' &&
        !isExpectedFirestoreEmulatorTransportCancel &&
        !isExpectedGoogleClearDotBlock
      ) {
        errors.push(`RequestFailed: ${url} - ${failure.errorText}`);
      }
    });

    page.on('response', response => {
      if (isWarmup(response.url())) {
        const request = response.request();
        if (request.method() === 'HEAD' && !request.headers().authorization && response.status() === 401) {
          warmupDenials++;
        } else {
          errors.push('Unexpected startup warmup request or response');
        }
      }
      if (response.status() >= 500) {
        errors.push(`HTTP ${response.status()}: ${response.url()}`);
      }
    });

    await use(page);

    const bodyText = await page.innerText('body').catch(() => '');
    if (bodyText.includes('undefined') || bodyText.includes('[object Object]')) {
      errors.push('Found "undefined" or "[object Object]" in page body.');
    }
    
    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    if (overflow) {
      errors.push('Horizontal overflow detected.');
    }

    if (warmupMessages > warmupDenials) errors.push('Unmatched startup warmup console error');
    if (errors.length > 0) {
      throw new Error(`Errors detected during test:\n${errors.join('\n')}`);
    }
  }
});
export { expect } from '@playwright/test';
