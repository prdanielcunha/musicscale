import { describe, expect, it, vi } from 'vitest';
import type {
  BandScale, FixedBandScale, Instrument, Scale, Song, UserProfile,
} from '../../types';
import {
  buildCreateScalePlan,
  buildSongTips,
  detectPastedSongIntent,
  looksLikeChordSheet,
  executeCreateScalePlan,
  executePublishCreatedScale,
  findDuplicateSongs,
  findFixedFormationsForPersonRole,
  matchPersonByName,
  mostUsedSundayFormation,
  parseCreateScaleRequest,
  parseSongDraft,
  proposeFormationFromBase,
  roleOptionForKey,
  suggestFormationName,
  type CreateScaleActions,
} from '../../lib/smartAssistant/createStudio';
import { nestAiCreateGate, NESTAI_CREATE_ENABLED } from '../../lib/smartAssistant/adapters';
import { buildAssistantCaseEvent } from '../../lib/smartAssistant/caseLog';
import { canViewSmartAssistantMetrics } from '../../lib/smartAssistant/access';

const instruments: Instrument[] = [
  { id: 'org__voice.vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' },
  { id: 'legacy-vocal', name: 'Vocal', category: 'Voz' },
  { id: 'org__instrument.drums', key: 'instrument.drums', name: 'Bateria', category: 'Instrumento' },
  { id: 'org__instrument.keyboard', key: 'instrument.keyboard', name: 'Teclado', category: 'Instrumento' },
  { id: 'org__instrument.bass', key: 'instrument.bass', name: 'Baixo', category: 'Instrumento' },
];
const user = (uid: string, displayName: string, specialtyIds: string[] = []): UserProfile => ({
  uid, displayName, email: `${uid}@example.com`, photoURL: null,
  organizationId: 'org-1', roleId: 'musician', specialtyIds,
});
const maria = user('maria', 'Maria Silva', ['org__voice.vocal']);
const maria2 = user('maria-2', 'Maria Santos');
const joao = user('joao', 'João Pedro', ['org__instrument.drums']);
const pedro = user('pedro', 'Pedro Lima', ['org__instrument.keyboard']);
const users = [maria, maria2, joao, pedro];
const fixed = (id: string, name: string, assignments: FixedBandScale['assignments']): FixedBandScale => ({
  id, name, assignments,
  createdBy: { uid: 'leader', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00.000Z',
});
const song = (id: string, title: string, extra: Partial<Song> = {}): Song => ({
  id, organizationId: 'org-1', title, artist: '', key: 'G', status: 'active',
  tagIds: [], lyrics: '', chords: '', chordsUrl: '', videoUrl: '',
  createdAt: '2025-01-01T00:00:00.000Z', lastPlayed: null,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
  ...extra,
});
const scale = (id: string, date: string, songIds: string[], bandScaleId?: string): Scale => ({
  id, organizationId: 'org-1', date, status: 'published', observations: '',
  songIds, eventTypeId: 'culto', locationId: 'igreja', bandScaleId,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('parser pessoa + função', () => {
  it('entende escala de domingo com duas pessoas', () => {
    const parsed = parseCreateScaleRequest(
      'monta a escala de domingo com a Maria no vocal e o João na bateria',
      new Date('2026-12-26T12:00:00'),
    );
    expect(parsed.assignments).toEqual([
      { personName: 'Maria', roleKey: 'voice.vocal' },
      { personName: 'João', roleKey: 'instrument.drums' },
    ]);
    expect(parsed.date).toBe('2026-12-27');
  });
  it('entende aliases: backing, violão, ministro, baixo', () => {
    expect(parseCreateScaleRequest('coloca a Maria no backing').assignments[0].roleKey)
      .toBe('voice.backing');
    expect(parseCreateScaleRequest('escala com Pedro no violão').assignments[0].roleKey)
      .toBe('instrument.acoustic');
    expect(parseCreateScaleRequest('quero a Maria como ministra').assignments[0].roleKey)
      .toBe('role.minister');
    expect(parseCreateScaleRequest('João no baixo domingo 18h30').time).toBe('18:30');
  });
  it('desambigua pessoas com mesmo primeiro nome', () => {
    const match = matchPersonByName('Maria', users, 'org-1');
    expect(match.person).toBeUndefined();
    expect(match.candidates).toHaveLength(2);
    expect(matchPersonByName('Maria Silva', users, 'org-1').person?.uid).toBe('maria');
    expect(matchPersonByName('Desconhecido', users, 'org-1').candidates).toHaveLength(0);
  });
});

describe('regra central das fixas', () => {
  const vocal = roleOptionForKey(instruments, 'voice.vocal')!;
  const formacaoA = fixed('fix-a', 'Domingo A', [
    { userId: 'maria', instrumentId: 'legacy-vocal' },
    { userId: 'joao', instrumentId: 'org__instrument.drums' },
  ]);
  const formacaoB = fixed('fix-b', 'Domingo B', [
    { userId: 'maria', instrumentId: 'org__voice.vocal' },
    { userId: 'pedro', instrumentId: 'org__instrument.keyboard' },
  ]);
  const bands: BandScale[] = [{
    id: 'band-a', assignments: formacaoA.assignments,
    createdBy: formacaoA.createdBy, createdAt: formacaoA.createdAt,
  }, {
    id: 'band-b', assignments: formacaoB.assignments,
    createdBy: formacaoB.createdBy, createdAt: formacaoB.createdAt,
  }];
  const scales = [
    scale('s1', '2026-12-20', ['song-1'], 'band-b'),
    scale('s2', '2026-12-13', ['song-1'], 'band-a'),
    scale('s3', '2026-12-06', ['song-1'], 'band-a'),
  ];

  it('acha fixa existente com aliasIds e ordena por uso recente', () => {
    const matches = findFixedFormationsForPersonRole({
      personUid: 'maria', role: vocal,
      formations: [formacaoA, formacaoB], scales, bandScales: bands,
    });
    expect(matches.map((item) => item.formation.id)).toEqual(['fix-b', 'fix-a']);
    expect(matches[0].lastUsedDate).toBe('2026-12-20');
  });
  it('pessoa fora da fixa: nenhuma encontrada e base de domingo é a mais usada', () => {
    const matches = findFixedFormationsForPersonRole({
      personUid: 'pedro', role: vocal,
      formations: [formacaoA, formacaoB], scales, bandScales: bands,
    });
    expect(matches).toHaveLength(0);
    expect(mostUsedSundayFormation({
      formations: [formacaoA, formacaoB], scales, bandScales: bands,
    })?.formation.id).toBe('fix-a');
  });
  it('aproveitar base: trocar × adicionar junto quando função ocupada', () => {
    const add = proposeFormationFromBase({
      base: formacaoA, personUid: 'maria-2', role: vocal, mode: 'add',
    });
    expect(add.occupants).toHaveLength(1);
    expect(add.assignments.filter((a) => a.instrumentId.includes('vocal'))).toHaveLength(2);
    const swap = proposeFormationFromBase({
      base: formacaoA, personUid: 'maria-2', role: vocal, mode: 'swap',
    });
    expect(swap.assignments.some((a) => a.userId === 'maria')).toBe(false);
    expect(swap.assignments.some((a) => a.userId === 'maria-2')).toBe(true);
  });
  it('nome sugerido não duplica', () => {
    expect(suggestFormationName({
      personName: 'Maria Silva', roleName: 'Vocal',
      existingNames: ['Equipe Maria — Vocal'],
    })).toBe('Equipe Maria — Vocal 2');
  });
});

describe('dicas de músicas pelo histórico', () => {
  it('mais usadas, esquecidas, novas e repetição com troca no mesmo tom', () => {
    const songs = [
      song('a', 'Muito Usada'),
      song('b', 'Esquecida'),
      song('c', 'Nova', { createdAt: '2026-12-20T00:00:00.000Z' }),
      song('d', 'Troca Mesmo Tom'),
    ];
    const scales = [
      scale('s1', '2026-12-20', ['a']),
      scale('s2', '2026-12-13', ['a']),
      scale('s3', '2026-12-06', ['a']),
      scale('s4', '2026-11-29', ['a']),
      scale('s5', '2026-10-04', ['b']),
      scale('s6', '2026-09-27', ['b']),
    ];
    const tips = buildSongTips({ songs, scales, now: new Date('2026-12-26T12:00:00Z') });
    expect(tips.some((tip) => tip.kind === 'most_used' && tip.song.id === 'a')).toBe(true);
    expect(tips.some((tip) => tip.kind === 'forgotten' && tip.song.id === 'b'
      && (tip.weeksSinceUse || 0) >= 6)).toBe(true);
    expect(tips.some((tip) => tip.kind === 'fresh' && tip.song.id === 'c')).toBe(true);
    const overused = tips.find((tip) => tip.kind === 'overused_swap');
    expect(overused?.song.id).toBe('a');
    expect(overused?.swapSong?.key).toBe('G');
  });
});

describe('adicionar música/cifra', () => {
  it('organiza título, tom e cifra colados', () => {
    const draft = parseSongDraft('Título: Santo Santo\nTom: G\nG        D\nSanto, santo é o Senhor\nEm       C\nDeus poderoso');
    expect(draft.title).toBe('Santo Santo');
    expect(draft.key).toBe('G');
    expect(draft.chords).toContain('Santo, santo');
  });
  it('detecta duplicada sem sobrescrever', () => {
    const draft = parseSongDraft('Santo Santo\nG D Em C');
    expect(findDuplicateSongs(draft, [song('x', 'Santo Santo')])).toHaveLength(1);
    expect(findDuplicateSongs(draft, [song('y', 'Outra')])).toHaveLength(0);
  });
});

describe('execução segura do plano', () => {
  const makeActions = () => {
    const state = {
      formations: [] as FixedBandScale[],
      bands: new Map<string, BandScale>(),
      scales: new Map<string, Scale>(),
    };
    const actions: CreateScaleActions = {
      createFixedFormation: vi.fn(async (name, assignments) => {
        const id = `fix-${state.formations.length + 1}`;
        state.formations.push(fixed(id, name, assignments));
        return id;
      }),
      listFixedFormations: vi.fn(async () => state.formations),
      createBandSnapshot: vi.fn(async (input) => {
        const id = `band-${state.bands.size + 1}`;
        state.bands.set(id, {
          id, assignments: input.assignments, date: input.date,
          createdBy: { uid: 'leader', displayName: 'Líder' } as BandScale['createdBy'],
          createdAt: '2026-12-26T00:00:00.000Z',
        });
        return id;
      }),
      createScaleDraft: vi.fn(async (input) => {
        const id = `scale-${state.scales.size + 1}`;
        state.scales.set(id, {
          ...scale(id, input.date, input.songIds, input.bandScaleId),
          status: 'draft', time: input.time,
        });
        return id;
      }),
      linkScales: vi.fn(async () => undefined),
      getScale: vi.fn(async (id) => state.scales.get(id) || null),
      getBandScale: vi.fn(async (id) => state.bands.get(id) || null),
    };
    return { actions, state };
  };
  const basePlan = (overrides: Partial<Parameters<typeof buildCreateScalePlan>[0]> = {}) =>
    buildCreateScalePlan({
      organizationId: 'org-1',
      source: { kind: 'new_fixed', formationName: 'Equipe Maria — Vocal' },
      assignments: [{ userId: 'maria', instrumentId: 'org__voice.vocal' }],
      event: {
        date: '2026-12-27', time: '18:00', eventTypeId: 'culto',
        locationId: 'igreja', songIds: ['song-1'],
      },
      markSpecialtyFor: [],
      ...overrides,
    });

  it('prévia antes de gravar: token errado não grava nada', async () => {
    const { actions } = makeActions();
    const plan = basePlan();
    const result = await executeCreateScalePlan({
      plan, confirmationToken: 'errado', organizationId: 'org-1',
      canManageScales: true, canManageMembers: true, users, actions,
    });
    expect(result.ok).toBe(false);
    expect(actions.createFixedFormation).not.toHaveBeenCalled();
    expect(actions.createScaleDraft).not.toHaveBeenCalled();
  });

  it('cria fixa + rascunho verificado, sem publicar', async () => {
    const { actions, state } = makeActions();
    const plan = basePlan();
    const result = await executeCreateScalePlan({
      plan, confirmationToken: plan.confirmationToken, organizationId: 'org-1',
      canManageScales: true, canManageMembers: true, users, actions,
    });
    expect(result.ok).toBe(true);
    expect(result.verified).toBe(true);
    expect(state.scales.get(result.scaleId!)?.status).toBe('draft');
  });

  it('só este culto: não cria fixa', async () => {
    const { actions } = makeActions();
    const plan = basePlan({ source: { kind: 'event_only' } });
    const result = await executeCreateScalePlan({
      plan, confirmationToken: plan.confirmationToken, organizationId: 'org-1',
      canManageScales: true, canManageMembers: true, users, actions,
    });
    expect(result.ok).toBe(true);
    expect(actions.createFixedFormation).not.toHaveBeenCalled();
  });

  it('sem música: salva só a fixa; culto sem música é recusado', async () => {
    const { actions } = makeActions();
    const fixedOnly = basePlan({ event: null });
    const ok = await executeCreateScalePlan({
      plan: fixedOnly, confirmationToken: fixedOnly.confirmationToken,
      organizationId: 'org-1', canManageScales: true,
      canManageMembers: true, users, actions,
    });
    expect(ok.ok).toBe(true);
    expect(actions.createScaleDraft).not.toHaveBeenCalled();
    const noSong = basePlan({
      source: { kind: 'event_only' },
      event: {
        date: '2026-12-27', eventTypeId: 'culto', locationId: 'igreja', songIds: [],
      },
    });
    const refused = await executeCreateScalePlan({
      plan: noSong, confirmationToken: noSong.confirmationToken,
      organizationId: 'org-1', canManageScales: true,
      canManageMembers: true, users, actions,
    });
    expect(refused.errorCode).toBe('needs_song');
  });

  it('publicar exige confirmação separada explícita', async () => {
    const publish = vi.fn(async () => undefined);
    const refused = await executePublishCreatedScale({
      scaleId: 's', bandScaleId: 'b', explicitPublishConfirmation: false,
      publish, getScale: async () => null,
    });
    expect(refused.ok).toBe(false);
    expect(publish).not.toHaveBeenCalled();
  });

  it('sem permissão de escalas não grava', async () => {
    const { actions } = makeActions();
    const plan = basePlan();
    const result = await executeCreateScalePlan({
      plan, confirmationToken: plan.confirmationToken, organizationId: 'org-1',
      canManageScales: false, canManageMembers: false, users, actions,
    });
    expect(result.errorCode).toBe('permission_missing');
    expect(actions.createFixedFormation).not.toHaveBeenCalled();
  });
});

describe('casos, métricas e NestAI', () => {
  it('problemIds de criação cabem nas Rules e resumo é minimizado', () => {
    for (const problemId of [
      'create_scale_event', 'create_fixed_formation', 'create_song', 'suggest_songs',
    ] as const) {
      expect(problemId.length).toBeLessThanOrEqual(40);
      const event = buildAssistantCaseEvent({
        sessionId: 's', organizationId: 'org-1', userId: 'u',
        eventType: 'case_started', problemId, entryChannel: 'text',
        summary: problemId, route: '/',
      });
      expect(event.summary).toBe(problemId);
    }
  });
  it('métricas continuam só para administrador global', () => {
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: false })).toBe(false);
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: true })).toBe(true);
  });
  it('NestAI de criação desligado, gate Pro e sem teto aprovado', () => {
    expect(NESTAI_CREATE_ENABLED).toBe(false);
    expect(nestAiCreateGate('starter').reason).toBe('pro_plan_required');
    expect(nestAiCreateGate('pro').reason).toBe('nestai_quota_cap_not_approved');
  });
});

describe('cifra colada direto no assistente', () => {
  const chordSheet = [
    'Grandes Coisas',
    'G              D/F#',
    'Grandes coisas fez o Senhor por nós',
    'Em             C',
    'Por isso estamos alegres',
    'G              D',
    'Grandes coisas fez o Senhor',
  ].join('\n');

  it('reconhece cifra e oferece criar música', () => {
    const intent = detectPastedSongIntent(chordSheet, []);
    expect(intent?.draft.title).toBe('Grandes Coisas');
    expect(intent?.draft.chords).toContain('Grandes coisas fez o Senhor');
    expect(intent?.existing).toEqual([]);
  });

  it('cifra de música existente oferece atualizar sem sobrescrever', () => {
    const existing = song('song-gc', 'Grandes Coisas', { key: 'A' });
    const intent = detectPastedSongIntent(chordSheet, [existing]);
    expect(intent?.existing.map((item) => item.id)).toEqual(['song-gc']);
    expect(intent?.draft.key).toBe('A');
  });

  it('texto comum não vira música', () => {
    expect(detectPastedSongIntent('Oi, a Maria não aparece para escalar no vocal de domingo, pode me ajudar?', [])).toBeNull();
    expect(looksLikeChordSheet('G D Em C')).toBe(false);
  });
});
