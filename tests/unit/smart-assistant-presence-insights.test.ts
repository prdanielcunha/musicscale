import { describe, expect, it } from 'vitest';
import type {
  EventAssignment,
  EventAssignmentResponse,
  Scale,
} from '../../types';
import {
  buildProactiveScaleAlerts,
  summarizeLocalLearning,
  summarizeScalePresence,
} from '../../lib/smartAssistant/presenceInsights';

const assignment = (
  overrides: Partial<EventAssignment> & Pick<EventAssignment, 'eventAssignmentId' | 'userId'>,
): EventAssignment => ({
  sourceBandScaleId: 'formation-1',
  sourceAssignmentId: null,
  functionId: 'voice.vocal',
  functionName: 'Vocal',
  functionCategory: 'vocal',
  active: true,
  assignmentRevision: 1,
  ...overrides,
});

const response = (
  overrides: Partial<EventAssignmentResponse> &
    Pick<EventAssignmentResponse, 'eventAssignmentId' | 'userId' | 'status'>,
): EventAssignmentResponse => ({
  organizationId: 'org-1',
  musicScaleId: 'scale-1',
  functionId: 'voice.vocal',
  reason: null,
  respondedAt: '2026-12-24T12:00:00.000Z',
  respondedBy: overrides.userId,
  active: true,
  assignmentRevision: 1,
  respondedAgainstRevision: 1,
  responseRevision: 1,
  createdAt: '2026-12-24T12:00:00.000Z',
  updatedAt: '2026-12-24T12:00:00.000Z',
  override: null,
  ...overrides,
});

const scale = (overrides: Partial<Scale> = {}): Scale => ({
  id: 'scale-1',
  organizationId: 'org-1',
  date: '2026-12-27',
  time: '18:00',
  status: 'published',
  observations: '',
  songIds: ['song-1'],
  eventTypeId: 'culto',
  locationId: 'igreja',
  bandScaleId: 'formation-1',
  eventAssignments: [],
  createdBy: { uid: 'leader-1', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-12-24T00:00:00.000Z',
  ...overrides,
});

describe('summarizeScalePresence', () => {
  it('deduplicates people, groups roles and counts by current status', () => {
    const summary = summarizeScalePresence({
      scale: scale({
        eventAssignments: [
          assignment({ eventAssignmentId: 'a1', userId: 'maria' }),
          assignment({
            eventAssignmentId: 'a2',
            userId: 'maria',
            functionId: 'instrument.keyboard',
            functionName: 'Teclado',
            functionCategory: 'musical_instrument',
          }),
          // mesma função repetida: agrupada uma vez só
          assignment({ eventAssignmentId: 'a3', userId: 'maria' }),
          assignment({
            eventAssignmentId: 'a4',
            userId: 'joao',
            functionId: 'instrument.drums',
            functionName: 'Bateria',
            functionCategory: 'musical_instrument',
          }),
          assignment({ eventAssignmentId: 'a5', userId: 'ana' }),
          assignment({ eventAssignmentId: 'a6', userId: 'pedro' }),
          // inativo não entra
          assignment({ eventAssignmentId: 'a7', userId: 'lucas', active: false }),
        ],
      }),
      responses: [
        response({ eventAssignmentId: 'a1', userId: 'maria', status: 'accepted' }),
        response({
          eventAssignmentId: 'a4',
          userId: 'joao',
          status: 'declined',
          reason: 'Viagem',
        }),
        response({ eventAssignmentId: 'a5', userId: 'ana', status: 'maybe' }),
        // pedro: sem resposta ativa conhecida => pending
      ],
      actorUid: 'maria',
      organizationId: 'org-1',
    });

    expect(summary.totalAssignments).toBe(6);
    expect(summary.totalPeople).toBe(4);
    expect(summary.counts).toEqual({
      accepted: 1,
      maybe: 1,
      pending: 1,
      declined: 1,
    });
    const maria = summary.people.find((person) => person.userId === 'maria');
    expect(maria?.roles.map((role) => role.functionName)).toEqual([
      'Teclado',
      'Vocal',
    ]);
    expect(summary.affectedRoles.declined).toEqual([
      expect.objectContaining({ userId: 'joao', functionName: 'Bateria' }),
    ]);
    expect(summary.affectedRoles.maybe[0]).toMatchObject({ userId: 'ana' });
    expect(summary.affectedRoles.pending[0]).toMatchObject({ userId: 'pedro' });
    expect(summary.actor).toMatchObject({
      isAssigned: true,
      status: 'accepted',
      canRespondForSelf: true,
    });
  });

  it('uses the highest active responseRevision and ignores foreign/inactive records', () => {
    const summary = summarizeScalePresence({
      scale: scale({
        eventAssignments: [assignment({ eventAssignmentId: 'a1', userId: 'maria' })],
      }),
      responses: [
        response({
          eventAssignmentId: 'a1',
          userId: 'maria',
          status: 'declined',
          responseRevision: 1,
        }),
        response({
          eventAssignmentId: 'a1',
          userId: 'maria',
          status: 'accepted',
          responseRevision: 3,
        }),
        // revisão maior, mas inativa: não vale
        response({
          eventAssignmentId: 'a1',
          userId: 'maria',
          status: 'declined',
          responseRevision: 9,
          active: false,
        }),
        // outra organização / outra escala / outro dono do assignment
        response({
          eventAssignmentId: 'a1',
          userId: 'maria',
          status: 'declined',
          responseRevision: 10,
          organizationId: 'org-2',
        }),
        response({
          eventAssignmentId: 'a1',
          userId: 'maria',
          status: 'declined',
          responseRevision: 11,
          musicScaleId: 'scale-2',
        }),
        response({
          eventAssignmentId: 'a1',
          userId: 'outra-pessoa',
          status: 'declined',
          responseRevision: 12,
        }),
      ],
      organizationId: 'org-1',
    });

    expect(summary.people[0]).toMatchObject({
      status: 'accepted',
      responseRevision: 3,
    });
    expect(summary.counts.accepted).toBe(1);
  });

  it('flags unknown responses, foreign organization and the T-5 deadline', () => {
    const eventStart = new Date('2026-12-27T21:00:00.000Z');
    const base = scale({
      eventAssignments: [assignment({ eventAssignmentId: 'a1', userId: 'maria' })],
    });

    const unknown = summarizeScalePresence({ scale: base, actorUid: 'maria' });
    expect(unknown.responsesProvided).toBe(false);
    expect(unknown.counts.pending).toBe(1);
    expect(unknown.responseDeadline).toBeNull();

    const beforeCutoff = summarizeScalePresence({
      scale: base,
      responses: [],
      actorUid: 'maria',
      eventStart,
      now: new Date('2026-12-27T20:54:00.000Z'),
    });
    expect(beforeCutoff.responseDeadline).toBe('2026-12-27T20:55:00.000Z');
    expect(beforeCutoff.responseDeadlinePassed).toBe(false);
    expect(beforeCutoff.actor.canRespondForSelf).toBe(true);

    const afterCutoff = summarizeScalePresence({
      scale: base,
      responses: [],
      actorUid: 'maria',
      eventStart,
      now: new Date('2026-12-27T20:56:00.000Z'),
    });
    expect(afterCutoff.responseDeadlinePassed).toBe(true);
    expect(afterCutoff.actor.canRespondForSelf).toBe(false);

    const foreign = summarizeScalePresence({
      scale: base,
      responses: [],
      actorUid: 'maria',
      organizationId: 'org-2',
    });
    expect(foreign.organizationMatches).toBe(false);
    expect(foreign.totalPeople).toBe(0);
    expect(foreign.actor.canRespondForSelf).toBe(false);

    const notAssigned = summarizeScalePresence({
      scale: base,
      responses: [],
      actorUid: 'visitante',
    });
    expect(notAssigned.actor).toMatchObject({
      isAssigned: false,
      status: null,
      canRespondForSelf: false,
    });
  });
});

describe('buildProactiveScaleAlerts', () => {
  const now = new Date('2026-12-24T12:00:00.000Z');

  it('alerts calmly about songs, formation and missing vocal within the window', () => {
    const alerts = buildProactiveScaleAlerts({
      now,
      windowDays: 7,
      organizationId: 'org-1',
      scales: [
        scale({ id: 'empty', date: '2026-12-25', songIds: [], bandScaleId: null }),
        scale({
          id: 'no-vocal',
          date: '2026-12-30',
          eventAssignments: [
            assignment({
              eventAssignmentId: 'a1',
              userId: 'joao',
              functionId: 'instrument.drums',
              functionName: 'Bateria',
              functionCategory: 'musical_instrument',
            }),
          ],
        }),
        // fora da janela, cancelada e de outra organização: sem alerta
        scale({ id: 'far', date: '2027-01-20', songIds: [], bandScaleId: null }),
        scale({
          id: 'cancelled',
          date: '2026-12-25',
          status: 'cancelled',
          songIds: [],
          bandScaleId: null,
        }),
        scale({
          id: 'other-org',
          date: '2026-12-25',
          organizationId: 'org-2',
          songIds: [],
          bandScaleId: null,
        }),
        // equipe direta sem bandScaleId já é formação: sem alerta de formação
        scale({
          id: 'direct-team',
          date: '2026-12-26',
          bandScaleId: null,
          eventAssignments: [assignment({ eventAssignmentId: 'a2', userId: 'maria' })],
        }),
      ],
    });

    expect(alerts.map((alert) => alert.id)).toEqual([
      'smart-assistant:scale_without_formation:empty',
      'smart-assistant:scale_without_songs:empty',
      'smart-assistant:scale_without_vocal:no-vocal',
    ]);
    // amanhã => medium; daqui a 6 dias => low
    expect(alerts[0].severity).toBe('medium');
    expect(alerts[2].severity).toBe('low');
  });

  it('only evaluates presence when responses are provided for that scale', () => {
    const withTeam = scale({
      eventAssignments: [
        assignment({ eventAssignmentId: 'a1', userId: 'maria' }),
        assignment({ eventAssignmentId: 'a2', userId: 'joao' }),
        assignment({ eventAssignmentId: 'a3', userId: 'ana' }),
      ],
    });

    const withoutResponses = buildProactiveScaleAlerts({
      now,
      scales: [withTeam],
    });
    expect(
      withoutResponses.filter((alert) => alert.kind.startsWith('presence_')),
    ).toEqual([]);

    const withResponses = buildProactiveScaleAlerts({
      now,
      scales: [withTeam],
      responsesByScaleId: {
        'scale-1': [
          response({ eventAssignmentId: 'a1', userId: 'maria', status: 'declined' }),
          response({ eventAssignmentId: 'a2', userId: 'joao', status: 'maybe' }),
          // ana pendente
        ],
      },
    });
    const byKind = Object.fromEntries(
      withResponses.map((alert) => [alert.kind, alert]),
    );
    expect(byKind.presence_declined).toMatchObject({
      severity: 'medium',
      details: { count: 1, totalPeople: 3, affectedRoleCount: 1 },
    });
    expect(byKind.presence_maybe.details.count).toBe(1);
    expect(byKind.presence_pending.details.count).toBe(1);
  });

  it('detects the same person in overlapping scales and respects dismissal', () => {
    const morning = scale({
      id: 'scale-a',
      date: '2026-12-27',
      time: '09:00',
      durationMinutes: 120,
      eventAssignments: [assignment({ eventAssignmentId: 'a1', userId: 'maria' })],
    });
    const overlapping = scale({
      id: 'scale-b',
      date: '2026-12-27',
      time: '10:30',
      eventAssignments: [assignment({ eventAssignmentId: 'b1', userId: 'maria' })],
    });
    const later = scale({
      id: 'scale-c',
      date: '2026-12-27',
      time: '18:00',
      eventAssignments: [assignment({ eventAssignmentId: 'c1', userId: 'maria' })],
    });

    const alerts = buildProactiveScaleAlerts({
      now,
      scales: [overlapping, later, morning],
    });
    const conflicts = alerts.filter(
      (alert) => alert.kind === 'person_schedule_conflict',
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      id: 'smart-assistant:person_schedule_conflict:maria:scale-a:scale-b',
      severity: 'medium',
      userId: 'maria',
      relatedScaleId: 'scale-b',
    });

    const dismissed = buildProactiveScaleAlerts({
      now,
      scales: [morning, overlapping],
      dismissedIds: [conflicts[0].id],
    });
    expect(
      dismissed.some((alert) => alert.kind === 'person_schedule_conflict'),
    ).toBe(false);
  });
});

describe('summarizeLocalLearning', () => {
  it('summarizes outcomes, repeated diagnostics, failures and pending approval', () => {
    const summary = summarizeLocalLearning(
      [
        {
          organizationId: 'org-1',
          diagnosisCode: 'missing_vocal_specialty',
          outcome: 'resolved',
          status: 'pending_human_approval',
          createdAt: '2026-12-24T10:00:00.000Z',
        },
        {
          organizationId: 'org-1',
          diagnosisCode: 'missing_vocal_specialty',
          outcome: 'failed',
          status: 'pending_human_approval',
          createdAt: '2026-12-24T11:00:00.000Z',
        },
        {
          organizationId: 'org-1',
          diagnosisCode: 'person_not_found_active_member',
          outcome: 'human_handoff',
          status: 'pending_human_approval',
          createdAt: '2026-12-24T09:00:00.000Z',
        },
        // outra organização não entra no resumo da org-1
        {
          organizationId: 'org-2',
          diagnosisCode: 'missing_vocal_specialty',
          outcome: 'failed',
          status: 'pending_human_approval',
          createdAt: '2026-12-24T12:00:00.000Z',
        },
      ],
      { organizationId: 'org-1' },
    );

    expect(summary.total).toBe(3);
    expect(summary.byOutcome).toEqual({
      resolved: 1,
      failed: 1,
      human_handoff: 1,
    });
    expect(summary.repeatedDiagnostics).toEqual([
      { diagnosisCode: 'missing_vocal_specialty', count: 2 },
    ]);
    expect(summary.failures).toBe(1);
    expect(summary.pendingApproval).toBe(3);
    expect(summary.latestCreatedAt).toBe('2026-12-24T11:00:00.000Z');
    expect(summary.learnsAutomatically).toBe(false);
    expect(summary.requiresHumanApproval).toBe(true);
  });

  it('handles an empty local history without inventing learning', () => {
    expect(summarizeLocalLearning([])).toMatchObject({
      total: 0,
      byOutcome: {},
      repeatedDiagnostics: [],
      failures: 0,
      pendingApproval: 0,
      latestCreatedAt: null,
    });
  });
});
