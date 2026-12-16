import { version } from '../package.json';

export const APP_VERSION = version;

export type ReleaseKind = 'feature' | 'hotfix' | 'visual';

export type ReleaseAction =
  | { kind: 'internal'; to: string }
  | { kind: 'external'; href: string };

// Keep this ID stable across hotfixes and visual revisions. Only a meaningful
// feature release receives a new announcement ID and may auto-present.
export const FEATURE_RELEASE = {
  id: 'stage-navigation-beta-0.13',
  version: '0.13.0-beta.0',
  publishedAt: '2026-12-16T00:00:00Z',
  translationKey: 'releaseNews.stageNavigationBeta013',
  kind: 'feature' as ReleaseKind,
  actions: {
    appearance: { kind: 'internal', to: '/songs' },
  } satisfies Record<'appearance', ReleaseAction>,
} as const;
