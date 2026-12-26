import { maskSensitiveText, type AssistantProblemId } from './easyInput';

/**
 * Banco de dúvidas e métricas do assistente (coleção Firestore
 * `assistant_cases`, somente eventos criados — nunca editados).
 *
 * Privacidade/LGPD:
 * - só o resumo mascarado entra (e-mail/telefone viram •••), nunca áudio
 *   bruto nem print (print continua local no aparelho);
 * - usuário é id + papel, sem e-mail completo;
 * - leitura só administrador global (firestore.rules), escrita só do
 *   próprio usuário autenticado no seu contexto;
 * - retenção sugerida: 180 dias, com exclusão pelo administrador global
 *   (update/delete negados ao cliente; limpeza é operação administrativa);
 * - minimização: um evento por marco do atendimento, sem texto livre longo.
 */

export type AssistantCaseEventType =
  | 'case_started'
  | 'resolved'
  | 'unresolved'
  | 'whatsapp_handoff'
  | 'feedback_positive'
  | 'feedback_negative'
  | 'not_understood'
  | 'error';

export type AssistantEntryChannel =
  | 'problem_phrase'
  | 'text'
  | 'voice'
  | 'screenshot'
  | 'paste'
  | 'discover';

export interface AssistantCaseEvent {
  app: 'musicscale';
  sessionId: string;
  organizationId: string;
  organizationName: string;
  userId: string;
  userRole: string;
  eventType: AssistantCaseEventType;
  problemId: AssistantProblemId | 'unknown';
  entryChannel: AssistantEntryChannel;
  /** Resumo mascarado da dúvida (máx. 300 caracteres). */
  summary: string;
  diagnosisCode: string;
  /** Ação executada com confirmação, quando houve. */
  actionExecuted: string;
  route: string;
  createdAtMs: number;
}

export function buildAssistantCaseEvent(params: {
  sessionId: string;
  organizationId: string;
  organizationName?: string;
  userId: string;
  userRole?: string;
  eventType: AssistantCaseEventType;
  problemId?: AssistantProblemId;
  entryChannel: AssistantEntryChannel;
  summary?: string;
  diagnosisCode?: string;
  actionExecuted?: string;
  route: string;
  nowMs?: number;
}): AssistantCaseEvent {
  return {
    app: 'musicscale',
    sessionId: params.sessionId.slice(0, 80),
    organizationId: params.organizationId.slice(0, 128),
    organizationName: maskSensitiveText(params.organizationName || '').slice(0, 120),
    userId: params.userId.slice(0, 128),
    userRole: (params.userRole || 'member').slice(0, 60),
    eventType: params.eventType,
    problemId: params.problemId || 'unknown',
    entryChannel: params.entryChannel,
    summary: maskSensitiveText((params.summary || '').replace(/\s+/g, ' ').trim()).slice(0, 300),
    diagnosisCode: (params.diagnosisCode || '').slice(0, 80),
    actionExecuted: (params.actionExecuted || '').slice(0, 80),
    route: params.route.slice(0, 120),
    createdAtMs: params.nowMs ?? Date.now(),
  };
}

export interface AssistantMetrics {
  totalCases: number;
  resolved: number;
  unresolved: number;
  whatsapp: number;
  feedbackPositive: number;
  feedbackNegative: number;
  notUnderstood: number;
  errors: number;
  resolutionRate: number;
  topProblems: Array<{ problemId: string; count: number }>;
  topNotUnderstood: Array<{ summary: string; count: number }>;
  byOrganization: Array<{ organizationName: string; cases: number; resolved: number; whatsapp: number }>;
}

export function aggregateAssistantMetrics(
  events: AssistantCaseEvent[],
  options: { sinceMs: number },
): AssistantMetrics {
  const scoped = events.filter((event) => event.createdAtMs >= options.sinceMs);
  const count = (type: AssistantCaseEventType) =>
    scoped.filter((event) => event.eventType === type).length;
  const resolved = count('resolved');
  const unresolved = count('unresolved');
  const whatsapp = count('whatsapp_handoff');
  const decided = resolved + unresolved + whatsapp;

  const problemCounts = new Map<string, number>();
  for (const event of scoped) {
    if (event.eventType !== 'case_started') continue;
    problemCounts.set(event.problemId, (problemCounts.get(event.problemId) || 0) + 1);
  }
  const notUnderstoodCounts = new Map<string, number>();
  for (const event of scoped) {
    if (event.eventType !== 'not_understood' || !event.summary) continue;
    notUnderstoodCounts.set(event.summary, (notUnderstoodCounts.get(event.summary) || 0) + 1);
  }
  const orgMap = new Map<string, { organizationName: string; cases: number; resolved: number; whatsapp: number }>();
  for (const event of scoped) {
    const key = event.organizationId;
    const current = orgMap.get(key) || {
      organizationName: event.organizationName || event.organizationId,
      cases: 0, resolved: 0, whatsapp: 0,
    };
    if (event.eventType === 'case_started') current.cases += 1;
    if (event.eventType === 'resolved') current.resolved += 1;
    if (event.eventType === 'whatsapp_handoff') current.whatsapp += 1;
    orgMap.set(key, current);
  }

  return {
    totalCases: count('case_started'),
    resolved,
    unresolved,
    whatsapp,
    feedbackPositive: count('feedback_positive'),
    feedbackNegative: count('feedback_negative'),
    notUnderstood: count('not_understood'),
    errors: count('error'),
    resolutionRate: decided ? resolved / decided : 0,
    topProblems: [...problemCounts.entries()]
      .map(([problemId, value]) => ({ problemId, count: value }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    topNotUnderstood: [...notUnderstoodCounts.entries()]
      .map(([summary, value]) => ({ summary, count: value }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    byOrganization: [...orgMap.values()].sort((a, b) => b.cases - a.cases).slice(0, 20),
  };
}

const csvCell = (value: string | number): string =>
  `"${String(value).replace(/"/g, '""')}"`;

export function assistantCasesToCsv(events: AssistantCaseEvent[]): string {
  const header = [
    'createdAt', 'organizationId', 'organizationName', 'userId', 'userRole',
    'eventType', 'problemId', 'entryChannel', 'summary', 'diagnosisCode',
    'actionExecuted', 'route', 'sessionId',
  ];
  const rows = events.map((event) => [
    new Date(event.createdAtMs).toISOString(),
    event.organizationId,
    event.organizationName,
    event.userId,
    event.userRole,
    event.eventType,
    event.problemId,
    event.entryChannel,
    event.summary,
    event.diagnosisCode,
    event.actionExecuted,
    event.route,
    event.sessionId,
  ].map(csvCell).join(','));
  return [header.join(','), ...rows].join('\n');
}
