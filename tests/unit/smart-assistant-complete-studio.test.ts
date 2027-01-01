import { describe, expect, it } from 'vitest';
import type { Instrument, Scale, Song, UserProfile } from '../../types';
import {
  applyAssignmentCorrection, buildCompleteProactiveAlerts, buildLivePlan,
  buildMedleyPlan, buildRehearsalPlan, knowledgeFromLearning,
  matchApprovedKnowledge, parseConversationCorrection, parseInviteRequest,
  quotaState,
} from '../../lib/smartAssistant/completeStudio';
import {
  CONNECT_INBOX_ADAPTER_ENABLED, HUB_METRICS_EXPORT_READY,
  NESTAI_CREATE_ENABLED, nestAiAssistantQuotaGate,
} from '../../lib/smartAssistant/adapters';

const song = (id: string, title: string, key = 'G'): Song => ({
  id, organizationId: 'org-1', title, artist: '', key, selectedKey: key,
  bpm: 72, status: 'active', tagIds: [], lyrics: `${title}\nSanto é o Senhor`,
  chords: `[Verso]\n${key} D\nSanto é o Senhor\nEm C\nDeus todo-poderoso`,
  chordsUrl: '', videoUrl: '', createdAt: '2026-01-01T00:00:00Z',
  lastPlayed: null, createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
});
const songs = [song('s1', 'Santo Santo'), song('s2', 'Grandes Coisas', 'A'), song('s3', 'Teu Amor', 'G')];
const scale = (patch: Partial<Scale> = {}): Scale => ({
  id: 'scale-1', organizationId: 'org-1', date: '2026-12-27', time: '18:00',
  status: 'draft', observations: '', songIds: ['s1', 's2', 's3'],
  eventTypeId: 'culto', locationId: 'igreja',
  eventAssignments: [{
    eventAssignmentId: 'a1', sourceBandScaleId: null, sourceAssignmentId: null,
    userId: 'maria', functionId: 'vocal', functionName: 'Vocal',
    functionCategory: 'vocal', active: true, assignmentRevision: 1,
  }],
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z', ...patch,
});
const instruments: Instrument[] = [
  { id: 'org__voice.vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' },
  { id: 'org__instrument.drums', key: 'instrument.drums', name: 'Bateria', category: 'Instrumento' },
];
const users: UserProfile[] = [
  { uid: 'maria', displayName: 'Maria Silva', email: 'm@x.com', photoURL: null, organizationId: 'org-1', roleId: 'musician', specialtyIds: [] },
  { uid: 'ana', displayName: 'Ana Souza', email: 'a@x.com', photoURL: null, organizationId: 'org-1', roleId: 'musician', specialtyIds: [] },
];

describe('assistente completo beta.6', () => {
  it('alertas calmos: rascunho, função essencial e repetição', () => {
    const repeated = Array.from({ length: 4 }, (_, i) => scale({
      id: `old-${i}`, date: `2026-12-${20 + i}`, status: 'published',
    }));
    const alerts = buildCompleteProactiveAlerts({
      scales: [scale(), ...repeated], songs, organizationId: 'org-1',
      now: Date.parse('2026-12-26T12:00:00Z'),
    });
    expect(alerts.map((a) => a.kind)).toContain('draft_unpublished');
    expect(alerts.map((a) => a.kind)).toContain('missing_essential');
    expect(alerts.map((a) => a.kind)).toContain('repeated_song');
  });
  it('medley, direção ao vivo e ensaio nascem da escala real com prévia', () => {
    // Data futura relativa: fixture com data fixa vence e o plano some.
    const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const params = {
      scales: [scale({ status: 'published', date: future })],
      songs, organizationId: 'org-1',
    };
    expect(buildMedleyPlan(params)?.songs.length).toBeGreaterThanOrEqual(2);
    expect(buildMedleyPlan(params)?.medley.steps.length).toBeGreaterThanOrEqual(2);
    expect(buildLivePlan(params)?.cues[0]).toContain('Santo Santo');
    expect(buildRehearsalPlan(params)?.checklist.length).toBe(4);
  });
  it('convite inteligente extrai nome, e-mail e função sem enviar', () => {
    const plan = parseInviteRequest('convida a Ana Souza ana@email.com como vocal', instruments, []);
    expect(plan?.email).toBe('ana@email.com');
    expect(plan?.roleName).toBe('Vocal');
  });
  it('correção no meio da conversa troca pessoa sem recomeçar', () => {
    const correction = parseConversationCorrection('não, troca a Maria pela Ana');
    const result = applyAssignmentCorrection({
      assignments: [{ userId: 'maria', instrumentId: 'org__voice.vocal' }],
      correction, users, instruments, organizationId: 'org-1',
    });
    expect(result.applied).toBe(true);
    expect(result.assignments[0].userId).toBe('ana');
    expect(parseConversationCorrection('muda para 19h')).toEqual({ kind: 'change_time', time: '19:00' });
  });
  it('aprendizado só vira conhecimento com aprovação humana', () => {
    expect(knowledgeFromLearning({
      organizationId: 'org-1', diagnosisCode: 'x', trigger: 'como entro',
      answer: 'Use o botão Entrar.', approved: false,
    })).toBeNull();
    const item = knowledgeFromLearning({
      organizationId: 'org-1', diagnosisCode: 'x', trigger: 'como entro',
      answer: 'Use o botão Entrar.', approved: true,
    })!;
    expect(matchApprovedKnowledge('como entro no app?', [item], 'org-1')?.answer)
      .toContain('Entrar');
    expect(matchApprovedKnowledge('como entro?', [item], 'outra-org')).toBeUndefined();
  });
  it('integrações sem custo continuam desligadas e cota tem corte suave', () => {
    expect(CONNECT_INBOX_ADAPTER_ENABLED).toBe(false);
    expect(NESTAI_CREATE_ENABLED).toBe(false);
    expect(HUB_METRICS_EXPORT_READY).toBe(true);
    expect(quotaState(80, 100).warning).toBe(true);
    expect(quotaState(100, 100).exhausted).toBe(true);
    expect(nestAiAssistantQuotaGate({ plan: 'pro', usedThisMonth: 100, capApproved: 100 }).reason)
      .toBe('nestai_quota_exhausted_soft_fallback');
    expect(nestAiAssistantQuotaGate({ plan: 'starter', usedThisMonth: 0, capApproved: 100 }).reason)
      .toBe('pro_plan_required');
  });
});
