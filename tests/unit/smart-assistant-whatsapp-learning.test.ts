import { describe, expect, it } from 'vitest';
import {
  MUSICSCALE_WHATSAPP_NUMBER,
  buildWhatsAppHandoffMessage,
  buildWhatsAppHandoffUrl,
} from '../../lib/smartAssistant/humanHandoff';
import {
  applyUsageSignal,
  emptyUsageSignals,
  rankProblemsByUsage,
} from '../../lib/smartAssistant/learningSignals';

describe('smart assistant WhatsApp handoff', () => {
  it('monta mensagem inteligente com igreja, nome, problema e tentativa', () => {
    const message = buildWhatsAppHandoffMessage({
      organizationName: 'Família OBPC',
      actorName: 'Daniel',
      actorRoleLabel: 'administrador',
      problemSummary: 'a Maria não aparece pra escalar no vocal',
      attemptedSummary: 'o assistente conferiu a especialidade dela e sugeriu adicionar como Vocal nas Escalas Fixas, mas preferi falar com uma pessoa',
    });
    expect(message).toBe([
      'Olá! Preciso de ajuda no MusicScale.',
      'Igreja: Família OBPC · Sou: Daniel (administrador)',
      'O que aconteceu: a Maria não aparece pra escalar no vocal',
      'Já tentei pelo assistente: o assistente conferiu a especialidade dela e sugeriu adicionar como Vocal nas Escalas Fixas, mas preferi falar com uma pessoa',
      'Pode me ajudar?',
    ].join('\n'));
  });

  it('sem contexto vai simples, só com igreja e nome se logada', () => {
    expect(buildWhatsAppHandoffMessage({})).toBe('Olá! Preciso de ajuda no MusicScale.');
    expect(buildWhatsAppHandoffMessage({ organizationName: 'Família OBPC', actorName: 'Daniel' })).toBe(
      'Olá! Preciso de ajuda no MusicScale.\nIgreja: Família OBPC · Sou: Daniel',
    );
  });

  it('mascara e-mail e telefone de terceiros no relato', () => {
    const message = buildWhatsAppHandoffMessage({
      problemSummary: 'fala com maria.silva@exemplo.com ou +55 43 98888-1234 que ela não aparece',
    });
    expect(message).not.toContain('maria.silva@exemplo.com');
    expect(message).not.toContain('98888-1234');
    expect(message).toContain('ma•••@exemplo.com');
    expect(message).toContain('•••1234');
  });

  it('url abre a conversa no número oficial com a mensagem pronta', () => {
    const url = buildWhatsAppHandoffUrl('Olá! Preciso de ajuda no MusicScale.');
    expect(MUSICSCALE_WHATSAPP_NUMBER).toBe('5543999907071');
    expect(url.startsWith('https://wa.me/5543999907071?text=')).toBe(true);
    expect(decodeURIComponent(url.split('?text=')[1])).toBe('Olá! Preciso de ajuda no MusicScale.');
  });
});

describe('smart assistant safe learning signals', () => {
  it('reordena opções pelo uso sem mudar conteúdo', () => {
    let signals = emptyUsageSignals();
    signals = applyUsageSignal(signals, { kind: 'tap', problem: 'presence' });
    signals = applyUsageSignal(signals, { kind: 'tap', problem: 'presence' });
    signals = applyUsageSignal(signals, { kind: 'feedback', problem: 'presence', resolved: true });
    expect(rankProblemsByUsage(['vocal_missing', 'songs', 'presence'], signals)[0]).toBe('presence');
  });

  it('feedback negativo e abandono derrubam a opção', () => {
    let signals = emptyUsageSignals();
    signals = applyUsageSignal(signals, { kind: 'feedback', problem: 'songs', resolved: false });
    signals = applyUsageSignal(signals, { kind: 'abandoned', problem: 'songs' });
    signals = applyUsageSignal(signals, { kind: 'tap', problem: 'invite' });
    expect(rankProblemsByUsage(['songs', 'invite'], signals)).toEqual(['invite', 'songs']);
  });

  it('texto não entendido entra mascarado e limitado', () => {
    let signals = emptyUsageSignals();
    signals = applyUsageSignal(signals, {
      kind: 'not_understood',
      text: 'meu e-mail é daniel@exemplo.com e não sei o que fazer',
    });
    expect(signals.notUnderstoodCount).toBe(1);
    expect(signals.notUnderstoodExamples[0]).not.toContain('daniel@exemplo.com');
    expect(signals.notUnderstoodExamples[0]).toContain('da•••@exemplo.com');
  });
});

import { HELP_GROUPS, HELP_TOPICS } from '../../lib/smartAssistant/helpCatalog';
import {
  CONNECT_INBOX_ADAPTER_ENABLED,
  NESTAI_ASSISTANT_ENABLED,
  requestNestAiSuggestion,
  sendCaseToConnectInbox,
} from '../../lib/smartAssistant/adapters';
import { buildHumanHandoffPacket } from '../../lib/smartAssistant/engine';

describe('smart assistant help catalog and adapters', () => {
  it('cobre as dores pedidas, agrupadas, com rotas reais', () => {
    const ids = HELP_TOPICS.map((topic) => topic.id);
    for (const id of ['create_scale', 'permissions_roles', 'import_chart', 'duplicate_song',
      'login_access', 'notifications', 'offline', 'stage_tools', 'live_direction'] as const) {
      expect(ids).toContain(id);
    }
    for (const group of HELP_GROUPS) {
      expect(HELP_TOPICS.some((topic) => topic.group === group)).toBe(true);
    }
    for (const topic of HELP_TOPICS) {
      expect(topic.route.startsWith('/')).toBe(true);
      expect(topic.steps).toBeGreaterThanOrEqual(3);
    }
  });

  it('adaptadores Connect e NestAI estão desligados e não chamam rede', async () => {
    expect(CONNECT_INBOX_ADAPTER_ENABLED).toBe(false);
    expect(NESTAI_ASSISTANT_ENABLED).toBe(false);
    const packet = buildHumanHandoffPacket({
      context: {
        organizationId: 'org-1', actorUid: 'user-1', route: '/',
        canManageMembers: true, canManageScales: true,
      },
      request: 'ajuda',
      diagnosisCode: 'not_diagnosed',
      attempted: [],
    });
    await expect(sendCaseToConnectInbox(packet)).resolves.toEqual({
      delivered: false, reason: 'connect_inbox_contract_missing',
    });
    await expect(requestNestAiSuggestion({ maskedText: 'ajuda', approvedKnowledge: [] }))
      .resolves.toEqual({ suggestion: null, reason: 'nestai_budget_not_approved' });
  });
});

import {
  aggregateAssistantMetrics,
  assistantCasesToCsv,
  buildAssistantCaseEvent,
} from '../../lib/smartAssistant/caseLog';

describe('smart assistant case log and metrics', () => {
  const base = {
    sessionId: 's1', organizationId: 'org-1', organizationName: 'Família OBPC',
    userId: 'user-1', userRole: 'member', entryChannel: 'text' as const, route: '/',
  };

  it('mascara resumo e limita tamanho', () => {
    const event = buildAssistantCaseEvent({
      ...base, eventType: 'case_started', problemId: 'vocal_missing',
      summary: `fala com maria@exemplo.com ${'x'.repeat(400)}`,
    });
    expect(event.summary).not.toContain('maria@exemplo.com');
    expect(event.summary.length).toBeLessThanOrEqual(300);
  });

  it('agrega resolvidos, WhatsApp, ranking e período', () => {
    const now = Date.now();
    const events = [
      buildAssistantCaseEvent({ ...base, eventType: 'case_started', problemId: 'vocal_missing', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'case_started', problemId: 'vocal_missing', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'case_started', problemId: 'songs', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'resolved', problemId: 'vocal_missing', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'whatsapp_handoff', problemId: 'songs', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'feedback_positive', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'not_understood', summary: 'sei lá', nowMs: now }),
      buildAssistantCaseEvent({ ...base, eventType: 'case_started', problemId: 'plan', nowMs: now - 40 * 86400000 }),
    ];
    const metrics = aggregateAssistantMetrics(events, { sinceMs: now - 30 * 86400000 });
    expect(metrics.totalCases).toBe(3);
    expect(metrics.resolved).toBe(1);
    expect(metrics.whatsapp).toBe(1);
    expect(metrics.resolutionRate).toBeCloseTo(0.5);
    expect(metrics.topProblems[0]).toEqual({ problemId: 'vocal_missing', count: 2 });
    expect(metrics.topNotUnderstood[0].summary).toBe('sei lá');
    expect(metrics.byOrganization[0].cases).toBe(3);
  });

  it('exporta CSV com cabeçalho e aspas escapadas', () => {
    const csv = assistantCasesToCsv([
      buildAssistantCaseEvent({ ...base, eventType: 'case_started', summary: 'ele disse "oi"' }),
    ]);
    expect(csv.split('\n')[0]).toContain('createdAt,organizationId');
    expect(csv).toContain('""oi""');
  });
});
