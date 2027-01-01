import { describe, expect, it } from 'vitest';
import type { BandScale, FixedBandScale, Scale, Song, UserProfile } from '../../types';
import {
  alternativeFormation, buildEditedSundayDraft, buildMinisterReport,
  buildSundayReadyPlan, buildTeamHealth, nextSundayDate, nextWeekdayDate,
  onboardingState, pickSundaySongs, presenceForAssignments, rehearsalForCult,
  rehearsalPattern, suggestCultSlots, suggestedRehearsal,
} from '../../lib/smartAssistant/beta7Studio';
import { canViewSmartAssistantMetrics } from '../../lib/smartAssistant/access';

const song = (id: string, title: string, key = 'G'): Song => ({
  id, organizationId: 'org-1', title, artist: '', key, selectedKey: key,
  bpm: 72, status: 'active', tagIds: [], lyrics: title, chords: `[${key}] ${title}`,
  chordsUrl: '', videoUrl: '', createdAt: '2026-01-01T00:00:00Z',
  lastPlayed: null, createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
});
const songs = [
  song('s1', 'Repetida', 'G'), song('s2', 'Descansada', 'A'),
  song('s3', 'Conhecida', 'D'), song('s4', 'Outra', 'E'), song('s5', 'Nova', 'C'),
];
const user = (uid: string, name: string, specialtyIds: string[] = []): UserProfile => ({
  uid, displayName: name, email: `${uid}@x.com`, photoURL: null,
  organizationId: 'org-1', roleId: 'musician', specialtyIds,
});
const users = [
  user('maria', 'Maria', ['vocal']), user('ana', 'Ana', ['vocal']),
  user('joao', 'João', ['bateria']), user('pedro', 'Pedro', ['bateria']),
  user('lucas', 'Lucas', ['vocal']),
];
const formation: FixedBandScale = {
  id: 'fixa-domingo', name: 'Equipe Domingo',
  assignments: [
    { userId: 'maria', instrumentId: 'vocal' },
    { userId: 'joao', instrumentId: 'bateria' },
  ],
  createdBy: { uid: 'leader', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
};
const band = (id: string, assignments = formation.assignments): BandScale => ({
  id, organizationId: 'org-1', assignments,
  createdBy: { uid: 'leader', displayName: 'Líder' } as BandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
});
const scale = (patch: Partial<Scale> = {}): Scale => ({
  id: 'scale-1', organizationId: 'org-1', date: '2026-12-20', time: '18:00',
  status: 'published', observations: '', songIds: ['s1', 's3'],
  eventTypeId: 'culto', locationId: 'igreja', bandScaleId: 'band-1',
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z', ...patch,
});
// Domingo 2026-12-27 é "hoje" nos testes; próximo domingo = 2027-01-03.
const now = new Date(2026, 11, 27, 10, 0, 0);
const history: Scale[] = [
  scale({ id: 'h1', date: '2026-12-20', songIds: ['s1', 's3'] }),
  scale({ id: 'h2', date: '2026-12-13', songIds: ['s1', 's2'] }),
  scale({ id: 'h3', date: '2026-11-29', songIds: ['s2', 's3'] }),
  scale({ id: 'h4', date: '2026-11-22', songIds: ['s4'] }),
  scale({ id: 'h5', date: '2026-11-15', songIds: ['s1'] }),
  scale({ id: 'h6', date: '2026-11-08', songIds: ['s3'] }),
  scale({ id: 'h7', date: '2026-10-04', songIds: ['s2'],
    bandScaleId: 'band-lucas' }),
];
const bandScales = [band('band-1'),
  band('band-lucas', [{ userId: 'lucas', instrumentId: 'vocal' }])];
const base = {
  organizationId: 'org-1', formations: [formation], scales: history,
  bandScales, songs, eventTypeId: 'culto', locationId: 'igreja',
};

describe('assistente beta.7', () => {
  it('domingo pronto: fixa do dia, presença, músicas sem repetir demais, ensaio e rascunho', () => {
    expect(nextSundayDate(now)).toBe('2027-01-03');
    const plan = buildSundayReadyPlan({
      ...base, now,
      responses: [
        { userId: 'maria', status: 'accepted' },
        { userId: 'joao', status: 'maybe' },
      ],
    });
    // Hoje é domingo 10h e o culto das 18:00 ainda não passou: é ele.
    expect(plan.date).toBe('2026-12-27');
    expect(plan.formation?.name).toBe('Equipe Domingo');
    expect(plan.assignments).toEqual(formation.assignments);
    expect(plan.presence).toEqual({ accepted: 1, maybe: 1, declined: 0, pending: 0 });
    expect(plan.songs.length).toBeGreaterThanOrEqual(4);
    expect(plan.songs[0].song.id).not.toBe('s1'); // repetida nas últimas semanas
    expect(plan.songs.every((p) => p.song.selectedKey)).toBe(true);
    expect(plan.rehearsal.date).toBe('2026-12-26');
    expect(plan.draftPlan?.event?.date).toBe('2026-12-27');
    expect(plan.draftPlan?.source.kind).toBe('existing_fixed');
    // Outra igreja não vaza para a prévia.
    const other = buildSundayReadyPlan({
      ...base, organizationId: 'org-2', now,
    });
    expect(other.songs).toHaveLength(0);
  });

  it('músicas descansadas vencem repetidas recentes', () => {
    const picks = pickSundaySongs({
      scales: history, songs, organizationId: 'org-1', date: '2027-01-03', count: 3,
    });
    expect(picks.map((p) => p.song.id)).not.toContain('s1');
    expect(picks[0].reason).toBe('known_rested');
  });

  it('saúde da equipe: sobrecarga, sumiu, nunca chamado e rodízio justo', () => {
    const health = buildTeamHealth({ ...base, users, now });
    expect(health.overloaded.map((p) => p.user.uid)).toContain('maria');
    expect(health.away.map((p) => p.user.uid)).toContain('lucas');
    expect(health.neverCalled.map((p) => p.user.uid)).toEqual(
      expect.arrayContaining(['ana', 'pedro']));
    // Rodízio troca quem serviu muito por quem foi menos chamado na função.
    expect(health.rotation).toEqual([
      { userId: 'ana', instrumentId: 'vocal' },
      { userId: 'pedro', instrumentId: 'bateria' },
    ]);
    expect(health.draftPlan?.assignments).toEqual(health.rotation);
  });

  it('relatório do ministro + memória da igreja compartilhável', () => {
    const report = buildMinisterReport({
      ...base, users, organizationName: 'Igreja Central', now,
      approvedCustoms: ['Ensaio no sábado às 17h'],
    });
    expect(report.celebrations).toBe(2);
    expect(report.topSongs[0].song.title).toBe('Repetida');
    expect(report.customs.join(' ')).toContain('Equipe Domingo');
    expect(report.customs.join(' ')).toContain('Aprovado pela equipe: Ensaio no sábado');
    expect(report.shareText).toContain('Igreja Central');
    expect(report.shareText).not.toContain('@x.com');
  });

  it('onboarding detecta igreja nova e sugere repertório inicial', () => {
    const state = onboardingState({
      organizationId: 'org-1', formations: [], scales: [], songs: [],
    });
    expect(state.needsFormation).toBe(true);
    expect(state.needsSongs).toBe(true);
    expect(state.needsFirstScale).toBe(true);
    expect(state.starterSongTitles.length).toBeGreaterThanOrEqual(4);
    const ready = onboardingState(base);
    expect(ready.needsFormation).toBe(false);
    expect(ready.needsFirstScale).toBe(false);
  });

  it('métricas continuam só para administrador global/CEO', () => {
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: true })).toBe(true);
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: false })).toBe(false);
    expect(canViewSmartAssistantMetrics({})).toBe(false);
  });
});
describe('domingo pronto editável (pedido de 01/01/2027)', () => {
  it('aceita qualquer dia/horário e ensaio acompanha a data escolhida', () => {
    // Quinta 2027-01-07 às 19:30; domingo de manhã 2027-01-03 às 09:00.
    const thursday = buildSundayReadyPlan({
      ...base, users, date: '2027-01-07', time: '19:30', now,
    });
    expect(thursday.date).toBe('2027-01-07');
    expect(thursday.time).toBe('19:30');
    expect(thursday.rehearsal).toMatchObject({ date: '2027-01-06', time: '18:30' });
    expect(thursday.draftPlan?.event).toMatchObject({ date: '2027-01-07', time: '19:30' });
    expect(rehearsalForCult('2027-01-03', '09:00'))
      .toEqual({ date: '2027-01-02', time: '17:00' });
    expect(rehearsalForCult('2027-01-03', '18:00'))
      .toEqual({ date: '2027-01-02', time: '17:00' });
    // Chips: próxima quarta/quinta a partir de domingo 2026-12-27.
    expect(nextWeekdayDate(3, '19:30', now)).toBe('2026-12-30');
    expect(nextWeekdayDate(4, '19:30', now)).toBe('2026-12-31');
    expect(nextWeekdayDate(0, '09:00', now)).toBe('2027-01-03');
  });

  it('escala no mesmo dia em outro horário não bloqueia; no mesmo horário bloqueia', () => {
    const morning = scale({ id: 'dom-manha', date: '2027-01-03', time: '09:00' });
    const night = buildSundayReadyPlan({
      ...base, users, scales: [...history, morning],
      date: '2027-01-03', time: '18:00', now,
    });
    expect(night.existingScale).toBeUndefined();
    expect(night.sameDayScales.map((s) => s.id)).toEqual(['dom-manha']);
    expect(night.draftPlan).not.toBeNull();
    const clash = buildSundayReadyPlan({
      ...base, users, scales: [...history, morning],
      date: '2027-01-03', time: '09:00', now,
    });
    expect(clash.existingScale?.id).toBe('dom-manha');
    expect(clash.draftPlan).toBeNull();
  });

  it('presença reflete a formação atual, sem contagem velha', () => {
    const responses = [
      { userId: 'maria', status: 'accepted' },
      { userId: 'joao', status: 'declined' },
      { userId: 'fantasma', status: 'accepted' },
    ];
    expect(presenceForAssignments(formation.assignments, responses))
      .toEqual({ accepted: 1, maybe: 0, declined: 1, pending: 0 });
    // Removeu quem não podia e adicionou outra vocal: aguardando recalcula.
    const edited = [
      { userId: 'maria', instrumentId: 'vocal' },
      { userId: 'ana', instrumentId: 'vocal' },
      { userId: 'pedro', instrumentId: 'bateria' },
    ];
    expect(presenceForAssignments(edited, responses))
      .toEqual({ accepted: 1, maybe: 0, declined: 0, pending: 2 });
    expect(presenceForAssignments(edited, []))
      .toEqual({ accepted: 0, maybe: 0, declined: 0, pending: 3 });
  });

  it('nova sugestão de formação usa gente real e preserva função repetida', () => {
    const current = [
      { userId: 'maria', instrumentId: 'vocal' },
      { userId: 'ana', instrumentId: 'vocal' },
      { userId: 'joao', instrumentId: 'bateria' },
    ];
    const next = alternativeFormation({
      organizationId: 'org-1', formations: [formation], scales: history,
      bandScales, users, current, variant: 1,
    });
    expect(next).toHaveLength(3);
    expect(next.filter((a) => a.instrumentId === 'vocal')).toHaveLength(2);
    expect(next.every((a) => users.some((u) => u.uid === a.userId))).toBe(true);
    expect(new Set(next.map((a) => a.userId)).size).toBe(3);
    // Outra formação fixa real tem prioridade sobre rodízio.
    const other: FixedBandScale = {
      ...formation, id: 'fixa-quinta', name: 'Equipe Quinta',
      assignments: [{ userId: 'lucas', instrumentId: 'vocal' }],
    };
    expect(alternativeFormation({
      organizationId: 'org-1', formations: [formation, other], scales: history,
      bandScales, users, current: formation.assignments, variant: 1,
    })).toEqual(other.assignments);
  });

  it('nova sugestão de músicas muda a seleção sem sair do repertório', () => {
    const many = [...songs,
      song('s6', 'Sexta', 'F'), song('s7', 'Sétima', 'Bb'), song('s8', 'Oitava', 'Eb')];
    const first = pickSundaySongs({
      scales: history, songs: many, organizationId: 'org-1', date: '2027-01-03',
    }).map((p) => p.song.id);
    const second = pickSundaySongs({
      scales: history, songs: many, organizationId: 'org-1', date: '2027-01-03', variant: 1,
    }).map((p) => p.song.id);
    expect(second).not.toEqual(first);
    expect(second.every((id) => many.some((s) => s.id === id))).toBe(true);
    // Determinístico: mesma variant, mesma seleção.
    expect(pickSundaySongs({
      scales: history, songs: many, organizationId: 'org-1', date: '2027-01-03', variant: 1,
    }).map((p) => p.song.id)).toEqual(second);
  });

  it('rascunho editado grava só a prévia aprovada e nunca duplica escala existente', () => {
    const edited = buildEditedSundayDraft({
      organizationId: 'org-1', date: '2027-01-07', time: '19:30',
      assignments: [
        { userId: 'maria', instrumentId: 'vocal' },
        { userId: 'ana', instrumentId: 'vocal' },
      ],
      songIds: ['s2', 's4'], eventTypeId: 'culto', locationId: 'igreja',
    });
    expect(edited.draftPlan?.source.kind).toBe('event_only');
    expect(edited.draftPlan?.assignments).toHaveLength(2);
    expect(edited.draftPlan?.event?.songIds).toEqual(['s2', 's4']);
    expect(edited.presence.pending).toBe(2);
    const blocked = buildEditedSundayDraft({
      organizationId: 'org-1', date: '2027-01-07', time: '19:30',
      assignments: edited.draftPlan?.assignments || [], songIds: ['s2'],
      eventTypeId: 'culto', locationId: 'igreja',
      existingScale: scale({ id: 'ja-existe', date: '2027-01-07', time: '19:30' }),
    });
    expect(blocked.draftPlan).toBeNull();
    const empty = buildEditedSundayDraft({
      organizationId: 'org-1', date: '2027-01-07', time: '19:30',
      assignments: [], songIds: [], eventTypeId: 'culto', locationId: 'igreja',
    });
    expect(empty.missing).toEqual(expect.arrayContaining(['formation', 'songs']));
    expect(empty.draftPlan).toBeNull();
  });
  it('atalhos nascem do histórico real, nunca de horário genérico', () => {
    const church = [
      scale({ id: 'd1', date: '2026-12-20', time: '18:30' }),
      scale({ id: 'd2', date: '2026-12-13', time: '18:30' }),
      scale({ id: 'd3', date: '2026-12-06', time: '18:30' }),
      scale({ id: 'q1', date: '2026-12-23', time: '20:00' }),
      scale({ id: 'q2', date: '2026-12-16', time: '20:00' }),
      scale({ id: 'outra', organizationId: 'org-2', date: '2026-12-20', time: '09:00' }),
    ];
    const slots = suggestCultSlots({ organizationId: 'org-1', scales: church, now });
    expect(slots.map((slot) => `${slot.weekday}|${slot.time}`))
      .toEqual(expect.arrayContaining(['0|18:30', '3|20:00']));
    expect(slots.map((slot) => slot.time)).not.toContain('09:00');
    expect(slots.map((slot) => slot.time)).not.toContain('18:00');
    expect(slots.map((slot) => slot.time)).not.toContain('19:30');
    expect(slots.find((slot) => slot.time === '18:30')?.date).toBe('2026-12-27');
    expect(slots.find((slot) => slot.time === '20:00')?.date).toBe('2026-12-30');
    // Plano padrão usa o padrão mais usado da igreja.
    const plan = buildSundayReadyPlan({ ...base, users, scales: church, now });
    expect(plan.date).toBe('2026-12-27');
    expect(plan.time).toBe('18:30');
  });

  it('sem histórico, plano não inventa data nem horário', () => {
    expect(suggestCultSlots({ organizationId: 'org-1', scales: [], now })).toEqual([]);
    const plan = buildSundayReadyPlan({ ...base, users, scales: [], now });
    expect(plan.date).toBe('');
    expect(plan.time).toBe('');
    expect(plan.draftPlan).toBeNull();
    expect(plan.rehearsal).toMatchObject({ date: '', time: '' });
  });

  it('ensaio nasce do padrão real quando a igreja já ensaia assim', () => {
    const church = [
      scale({ id: 'd1', date: '2026-12-20', time: '18:30',
        rehearsalDate: '2026-12-19', rehearsalTime: '16:00' }),
      scale({ id: 'd2', date: '2026-12-13', time: '18:30',
        rehearsalDate: '2026-12-12', rehearsalTime: '16:00' }),
    ];
    expect(rehearsalPattern({ organizationId: 'org-1', scales: church }))
      .toEqual({ daysBefore: 1, time: '16:00', count: 2 });
    expect(suggestedRehearsal({
      organizationId: 'org-1', scales: church, date: '2027-01-03', time: '18:30',
    })).toEqual({ date: '2027-01-02', time: '16:00' });
    // Sem ensaio no histórico: regra simples a partir da data escolhida.
    expect(suggestedRehearsal({
      organizationId: 'org-1', scales: [], date: '2027-01-03', time: '18:30',
    })).toEqual({ date: '2027-01-02', time: '17:30' });
  });
});
