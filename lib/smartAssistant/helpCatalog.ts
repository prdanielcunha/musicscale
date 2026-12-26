import type { AssistantProblemId } from './easyInput';

/**
 * Catálogo de ajudas em frases de gente, agrupado por tema.
 * Cada guia nomeia telas e botões reais do MusicScale (mapa de telas
 * conferido em 24/12/2026) — nenhum menu inventado. Os textos vivem nos
 * locales (smartAssistant.help.<id>.*) para PT/EN/ES.
 */

export type HelpGroupId = 'scale_team' | 'songs_chords' | 'account_plan' | 'stage_tools';

export interface HelpTopic {
  id: AssistantProblemId;
  group: HelpGroupId;
  /** Rota real para onde o botão do guia leva. */
  route: string;
  /** Quantos passos o guia tem nos locales (step1..stepN). */
  steps: number;
}

export const HELP_GROUPS: HelpGroupId[] = [
  'scale_team',
  'songs_chords',
  'account_plan',
  'stage_tools',
];

export const HELP_TOPICS: HelpTopic[] = [
  { id: 'create_scale', group: 'scale_team', route: '/scales', steps: 4 },
  { id: 'permissions_roles', group: 'scale_team', route: '/roles', steps: 3 },
  { id: 'import_chart', group: 'songs_chords', route: '/chords', steps: 3 },
  { id: 'duplicate_song', group: 'songs_chords', route: '/songs', steps: 3 },
  { id: 'login_access', group: 'account_plan', route: '/profile', steps: 3 },
  { id: 'notifications', group: 'account_plan', route: '/notifications', steps: 3 },
  { id: 'offline', group: 'account_plan', route: '/stage-tools', steps: 3 },
  { id: 'stage_tools', group: 'stage_tools', route: '/stage-tools', steps: 3 },
  { id: 'live_direction', group: 'stage_tools', route: '/scales', steps: 3 },
];

export const helpTopicById = (id: AssistantProblemId): HelpTopic | undefined =>
  HELP_TOPICS.find((topic) => topic.id === id);
