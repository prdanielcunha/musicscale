import { describe, expect, it } from 'vitest';
import type { BandScale, FixedBandScale, Scale, Song, UserProfile } from '../../types';
import {
  buildMinisterReport, buildSundayReadyPlan, buildTeamHealth, nextSundayDate,
  onboardingState, pickSundaySongs,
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
    expect(plan.date).toBe('2027-01-03');
    expect(plan.formation?.name).toBe('Equipe Domingo');
    expect(plan.assignments).toEqual(formation.assignments);
    expect(plan.presence).toEqual({ accepted: 1, maybe: 1, declined: 0, pending: 0 });
    expect(plan.songs.length).toBeGreaterThanOrEqual(4);
    expect(plan.songs[0].song.id).not.toBe('s1'); // repetida nas últimas semanas
    expect(plan.songs.every((p) => p.song.selectedKey)).toBe(true);
    expect(plan.rehearsal.date).toBe('2027-01-02');
    expect(plan.draftPlan?.event?.date).toBe('2027-01-03');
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
