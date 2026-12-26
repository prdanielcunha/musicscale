import { describe, expect, it, vi } from 'vitest';
import type { FixedBandScale, Instrument, UserProfile } from '../../types';
import {
  buildActionPlan,
  buildHumanHandoffPacket,
  diagnoseVocalProblem,
  executeActionPlan,
  findPersonCandidates,
  parseVocalRequest,
  type AssistantActions,
  type AssistantContext,
} from '../../lib/smartAssistant/engine';

const context: AssistantContext = {
  organizationId: 'org-1',
  actorUid: 'leader-1',
  route: '/scales',
  canManageMembers: true,
  canManageScales: true,
};

const instruments: Instrument[] = [
  { id: 'org-1__voice.vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' },
  { id: 'org-1__instrument.keyboard', key: 'instrument.keyboard', name: 'Teclado', category: 'Instrumento' },
];

const mariaSilva: UserProfile = {
  uid: 'maria-silva',
  email: 'maria.silva@example.com',
  displayName: 'Maria Silva',
  photoURL: null,
  organizationId: 'org-1',
  roleId: 'musician',
  specialtyIds: [],
};

const mariaSantos: UserProfile = {
  uid: 'maria-santos',
  email: 'maria.santos@example.com',
  displayName: 'Maria Santos',
  photoURL: null,
  organizationId: 'org-1',
  roleId: 'musician',
  specialtyIds: ['org-1__instrument.keyboard'],
};

const formation: FixedBandScale = {
  id: 'formation-sunday',
  name: 'Formação de domingo',
  assignments: [],
  createdBy: { uid: 'leader-1', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-12-24T00:00:00.000Z',
};

describe('smart assistant engine', () => {
  it('understands a vocal request in plain language', () => {
    expect(parseVocalRequest('A Maria não aparece como vocal')?.personName).toBe('Maria');
    expect(parseVocalRequest('coloca a Maria Silva como vocal')?.personName).toBe('Maria Silva');
    expect(parseVocalRequest('qual é o tom da música?')).toBeNull();
  });

  it('disambiguates people with the same first name without exposing full email', () => {
    const candidates = findPersonCandidates(
      { personName: 'Maria', rawText: 'Maria como vocal' },
      [mariaSilva, mariaSantos],
      instruments,
      'org-1',
    );
    expect(candidates).toHaveLength(2);
    expect(candidates[0].hint).not.toContain('maria.silva@example.com');
  });

  it('diagnoses missing vocal specialty', () => {
    const diagnosis = diagnoseVocalProblem({
      context,
      person: mariaSilva,
      instruments,
      formations: [formation],
    });
    expect(diagnosis.code).toBe('missing_vocal_specialty');
    expect(diagnosis.canExecute).toBe(true);
  });

  it('does not execute without the exact confirmation token', async () => {
    const diagnosis = diagnoseVocalProblem({
      context, person: mariaSilva, instruments, formations: [formation],
    });
    const plan = buildActionPlan({
      context, diagnosis, scope: 'specialty_and_fixed_formation',
    })!;
    const actions: AssistantActions = {
      updateUserSpecialties: vi.fn(async () => undefined),
      updateFixedFormationAssignments: vi.fn(async () => undefined),
      listUsers: vi.fn(async () => [mariaSilva]),
      listFixedFormations: vi.fn(async () => [formation]),
    };
    const result = await executeActionPlan({
      context, plan, confirmationToken: 'wrong', person: mariaSilva, formation, actions,
    });
    expect(result.ok).toBe(false);
    expect(actions.updateUserSpecialties).not.toHaveBeenCalled();
    expect(actions.updateFixedFormationAssignments).not.toHaveBeenCalled();
  });

  it('blocks execution when permission is missing', async () => {
    const diagnosis = diagnoseVocalProblem({
      context: { ...context, canManageMembers: false },
      person: mariaSilva,
      instruments,
      formations: [formation],
    });
    expect(diagnosis.code).toBe('missing_vocal_specialty');
    expect(diagnosis.missingPermissions).toEqual(['members']);
    expect(buildActionPlan({
      context: { ...context, canManageMembers: false },
      diagnosis,
      scope: 'specialty_and_fixed_formation',
    })).toBeNull();
    expect(buildActionPlan({
      context: { ...context, canManageMembers: false },
      diagnosis,
      scope: 'fixed_formation_only',
    })).not.toBeNull();
  });

  it('executes only the confirmed scope and verifies the result', async () => {
    const diagnosis = diagnoseVocalProblem({
      context, person: mariaSilva, instruments, formations: [formation],
    });
    const plan = buildActionPlan({
      context, diagnosis, scope: 'specialty_and_fixed_formation',
    })!;
    let users = [mariaSilva];
    let formations = [formation];
    const actions: AssistantActions = {
      updateUserSpecialties: vi.fn(async (uid, specialtyIds) => {
        users = users.map((user) => user.uid === uid ? { ...user, specialtyIds } : user);
      }),
      updateFixedFormationAssignments: vi.fn(async (formationId, assignments) => {
        formations = formations.map((item) => item.id === formationId ? { ...item, assignments } : item);
      }),
      listUsers: vi.fn(async () => users),
      listFixedFormations: vi.fn(async () => formations),
    };
    const result = await executeActionPlan({
      context,
      plan,
      confirmationToken: plan.confirmationToken,
      person: mariaSilva,
      formation,
      actions,
    });
    expect(result).toMatchObject({ ok: true, verified: true });
    expect(users[0].specialtyIds).toContain('org-1__voice.vocal');
    expect(formations[0].assignments).toContainEqual({
      userId: 'maria-silva',
      instrumentId: 'org-1__voice.vocal',
    });
  });

  it('prepares a human handoff packet without sending anything', () => {
    const packet = buildHumanHandoffPacket({
      context,
      request: 'Maria não aparece como vocal',
      diagnosisCode: 'missing_vocal_specialty',
      attempted: ['diagnosis:missing_vocal_specialty'],
    });
    expect(packet.delivery).toBe('not_sent_adapter_disabled');
    expect(packet.channel).toBe('connect_inbox_pending_adapter');
  });
});
