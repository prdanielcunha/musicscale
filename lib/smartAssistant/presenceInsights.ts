import type {
  EventAssignment,
  EventAssignmentResponse,
  EventAssignmentResponseStatus,
  Scale,
} from '../../types';
import {
  getMusicScaleResponseDeadline,
  isMusicScaleResponseDeadlinePassed,
} from '../../utils/responseDeadline';

/**
 * Insights locais e puros do assistente inteligente (rascunho, custo zero).
 *
 * Limites desta fatia:
 * - nenhuma leitura/escrita externa, nenhuma notificação, nenhum WhatsApp/IA;
 * - nenhuma gravação: estas funções só resumem dados já carregados pela UI,
 *   sempre dentro da organização informada (quando informada);
 * - não inventa estado de convite: "pending" é apenas a ausência de uma
 *   resposta ativa conhecida, exatamente como `AssignmentResponseActions`
 *   deriva o estado atual (resposta ativa de maior `responseRevision`);
 * - alertas são sugestões calmas para a tela, com id estável para a pessoa
 *   dispensar; nada é enviado para ninguém.
 */

export type PresenceStatus = EventAssignmentResponseStatus;

export interface PresenceRole {
  eventAssignmentId: string;
  functionId: string;
  functionName: string;
  functionCategory: EventAssignment['functionCategory'];
}

export interface PersonPresence {
  userId: string;
  status: PresenceStatus;
  /** Funções agrupadas da pessoa nesta escala (deduplicadas por função). */
  roles: PresenceRole[];
  assignmentIds: string[];
  /** Maior responseRevision ativa considerada, ou null se não há resposta. */
  responseRevision: number | null;
  respondedAt: string | null;
  reason: string | null;
}

export interface AffectedRole {
  userId: string;
  functionId: string;
  functionName: string;
  functionCategory: EventAssignment['functionCategory'];
  eventAssignmentIds: string[];
}

export interface ScalePresenceSummary {
  scaleId: string;
  organizationId: string | null;
  /** false quando a escala pertence a outra organização que a esperada. */
  organizationMatches: boolean;
  /**
   * false quando as respostas não foram fornecidas: nesse caso "pending"
   * significa apenas "sem resposta conhecida aqui", não um fato confirmado.
   */
  responsesProvided: boolean;
  totalAssignments: number;
  totalPeople: number;
  counts: Record<PresenceStatus, number>;
  people: PersonPresence[];
  /** Funções impactadas por status, para a liderança ver onde falta gente. */
  affectedRoles: Record<'declined' | 'maybe' | 'pending', AffectedRole[]>;
  actor: {
    userId: string | null;
    isAssigned: boolean;
    status: PresenceStatus | null;
    roles: PresenceRole[];
    /** Só a própria pessoa responde por si, e só até o corte T-5. */
    canRespondForSelf: boolean;
  };
  /** Corte T-5 (ISO) quando o início do evento é conhecido; senão null. */
  responseDeadline: string | null;
  responseDeadlinePassed: boolean;
}

const emptyCounts = (): Record<PresenceStatus, number> => ({
  accepted: 0,
  maybe: 0,
  pending: 0,
  declined: 0,
});

const activeAssignmentsOf = (
  scale: Pick<Scale, 'eventAssignments'>,
): EventAssignment[] =>
  (scale.eventAssignments ?? []).filter(
    (assignment) => assignment.active !== false && Boolean(assignment.userId),
  );

/**
 * Resposta vigente de uma pessoa: a ativa de maior `responseRevision`
 * (desempate determinístico por `updatedAt`/`respondedAt`). Respostas de
 * outra escala/organização, inativas, de assignments inativos ou cujo
 * `userId` não bate com o assignment são ignoradas — nunca atribuídas a
 * outra pessoa.
 */
const currentResponseByUser = (params: {
  scaleId: string;
  organizationId: string | null;
  assignments: EventAssignment[];
  responses: readonly EventAssignmentResponse[];
}): Map<string, EventAssignmentResponse> => {
  const ownerByAssignmentId = new Map(
    params.assignments.map((assignment) => [
      assignment.eventAssignmentId,
      assignment.userId,
    ]),
  );
  const byUser = new Map<string, EventAssignmentResponse>();

  for (const response of params.responses) {
    if (response.active === false) continue;
    if (response.musicScaleId !== params.scaleId) continue;
    if (
      params.organizationId &&
      response.organizationId !== params.organizationId
    ) {
      continue;
    }
    if (ownerByAssignmentId.get(response.eventAssignmentId) !== response.userId) {
      continue;
    }
    const current = byUser.get(response.userId);
    if (!current || isNewerResponse(response, current)) {
      byUser.set(response.userId, response);
    }
  }
  return byUser;
};

const isNewerResponse = (
  candidate: EventAssignmentResponse,
  current: EventAssignmentResponse,
): boolean => {
  const candidateRevision = candidate.responseRevision || 0;
  const currentRevision = current.responseRevision || 0;
  if (candidateRevision !== currentRevision) {
    return candidateRevision > currentRevision;
  }
  const candidateAt = candidate.updatedAt || candidate.respondedAt || '';
  const currentAt = current.updatedAt || current.respondedAt || '';
  return candidateAt > currentAt;
};

const groupRoles = (assignments: EventAssignment[]): PresenceRole[] => {
  const byFunction = new Map<string, PresenceRole>();
  for (const assignment of assignments) {
    const key = `${assignment.functionId}\u0000${assignment.functionName}`;
    if (!byFunction.has(key)) {
      byFunction.set(key, {
        eventAssignmentId: assignment.eventAssignmentId,
        functionId: assignment.functionId,
        functionName: assignment.functionName,
        functionCategory: assignment.functionCategory,
      });
    }
  }
  return [...byFunction.values()].sort((a, b) =>
    a.functionName.localeCompare(b.functionName),
  );
};

export function summarizeScalePresence(params: {
  scale: Pick<
    Scale,
    'id' | 'organizationId' | 'date' | 'time' | 'status' | 'eventAssignments'
  >;
  responses?: readonly EventAssignmentResponse[] | null;
  actorUid?: string | null;
  /** Organização ativa esperada; escala de outra organização não é resumida. */
  organizationId?: string | null;
  /** Início real do evento (com fuso resolvido pela UI) para o corte T-5. */
  eventStart?: Date | null;
  now?: Date | number;
}): ScalePresenceSummary {
  const { scale } = params;
  const expectedOrganizationId = params.organizationId ?? null;
  const scaleOrganizationId = scale.organizationId ?? null;
  const organizationMatches =
    !expectedOrganizationId ||
    !scaleOrganizationId ||
    scaleOrganizationId === expectedOrganizationId;
  const organizationId = expectedOrganizationId ?? scaleOrganizationId;

  const deadline = getMusicScaleResponseDeadline(params.eventStart);
  const nowMillis =
    params.now instanceof Date
      ? params.now.getTime()
      : typeof params.now === 'number'
        ? params.now
        : Date.now();
  const responseDeadlinePassed = isMusicScaleResponseDeadlinePassed(
    params.eventStart,
    nowMillis,
  );

  const assignments = organizationMatches ? activeAssignmentsOf(scale) : [];
  const responsesProvided = params.responses != null;
  const responseByUser = currentResponseByUser({
    scaleId: scale.id,
    organizationId,
    assignments,
    responses: params.responses ?? [],
  });

  const assignmentsByUser = new Map<string, EventAssignment[]>();
  for (const assignment of assignments) {
    const list = assignmentsByUser.get(assignment.userId) ?? [];
    list.push(assignment);
    assignmentsByUser.set(assignment.userId, list);
  }

  const counts = emptyCounts();
  const people: PersonPresence[] = [...assignmentsByUser.entries()]
    .map(([userId, userAssignments]) => {
      const response = responseByUser.get(userId);
      const status: PresenceStatus = response?.status ?? 'pending';
      counts[status] += 1;
      return {
        userId,
        status,
        roles: groupRoles(userAssignments),
        assignmentIds: userAssignments.map(
          (assignment) => assignment.eventAssignmentId,
        ),
        responseRevision: response ? response.responseRevision || 0 : null,
        respondedAt: response?.respondedAt ?? null,
        reason: response?.reason ?? null,
      };
    })
    .sort((a, b) => a.userId.localeCompare(b.userId));

  const affectedRoles: ScalePresenceSummary['affectedRoles'] = {
    declined: [],
    maybe: [],
    pending: [],
  };
  for (const person of people) {
    if (person.status === 'accepted') continue;
    for (const role of person.roles) {
      affectedRoles[person.status].push({
        userId: person.userId,
        functionId: role.functionId,
        functionName: role.functionName,
        functionCategory: role.functionCategory,
        eventAssignmentIds: (assignmentsByUser.get(person.userId) ?? [])
          .filter(
            (assignment) =>
              assignment.functionId === role.functionId &&
              assignment.functionName === role.functionName,
          )
          .map((assignment) => assignment.eventAssignmentId),
      });
    }
  }

  const actorUid = params.actorUid ?? null;
  const actorPerson = actorUid
    ? people.find((person) => person.userId === actorUid)
    : undefined;

  return {
    scaleId: scale.id,
    organizationId,
    organizationMatches,
    responsesProvided,
    totalAssignments: assignments.length,
    totalPeople: people.length,
    counts,
    people,
    affectedRoles,
    actor: {
      userId: actorUid,
      isAssigned: Boolean(actorPerson),
      status: actorPerson?.status ?? null,
      roles: actorPerson?.roles ?? [],
      canRespondForSelf: Boolean(
        organizationMatches && actorPerson && !responseDeadlinePassed,
      ),
    },
    responseDeadline: deadline ? deadline.toISOString() : null,
    responseDeadlinePassed,
  };
}

// ---------------------------------------------------------------------------
// Alertas proativos calmos (só na tela; id estável para dispensar)
// ---------------------------------------------------------------------------

export type ProactiveAlertKind =
  | 'scale_without_songs'
  | 'scale_without_formation'
  | 'scale_without_vocal'
  | 'presence_declined'
  | 'presence_maybe'
  | 'presence_pending'
  | 'person_schedule_conflict';

export interface ProactiveScaleAlert {
  /** Estável entre recálculos (não inclui contadores) para poder dispensar. */
  id: string;
  kind: ProactiveAlertKind;
  severity: 'low' | 'medium';
  scaleId: string;
  scaleDate: string;
  scaleTime: string | null;
  daysUntil: number;
  userId?: string;
  relatedScaleId?: string;
  /** Números estruturados para a UI montar o texto via i18n. */
  details: Record<string, number>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias (só pela data YYYY-MM-DD, em UTC) de `now` até a data da escala. */
const daysUntilDate = (date: string, nowMillis: number): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!match) return null;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = new Date(nowMillis);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - today) / DAY_MS);
};

const minutesOfDay = (time?: string | null): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes < 24 * 60 ? minutes : null;
};

const DEFAULT_EVENT_MINUTES = 120;

const scalesOverlapApproximately = (a: Scale, b: Scale): boolean => {
  if (a.date !== b.date) return false;
  const startA = minutesOfDay(a.time);
  const startB = minutesOfDay(b.time);
  // Sem horário conhecido dos dois lados, mesmo dia já é conflito potencial.
  if (startA == null || startB == null) return true;
  const endA = startA + (a.durationMinutes || DEFAULT_EVENT_MINUTES);
  const endB = startB + (b.durationMinutes || DEFAULT_EVENT_MINUTES);
  return startA < endB && startB < endA;
};

export function buildProactiveScaleAlerts(params: {
  scales: readonly Scale[];
  /** Presença só é avaliada nas escalas presentes neste mapa (mesmo vazias). */
  responsesByScaleId?:
    | Readonly<Record<string, readonly EventAssignmentResponse[]>>
    | ReadonlyMap<string, readonly EventAssignmentResponse[]>;
  organizationId?: string | null;
  now?: Date | number;
  /** Janela de olhar para frente, em dias (padrão 7, inclui hoje). */
  windowDays?: number;
  dismissedIds?: readonly string[] | ReadonlySet<string>;
}): ProactiveScaleAlert[] {
  const nowMillis =
    params.now instanceof Date
      ? params.now.getTime()
      : typeof params.now === 'number'
        ? params.now
        : Date.now();
  const windowDays = Math.max(0, params.windowDays ?? 7);
  const dismissed = new Set(params.dismissedIds ?? []);
  const responsesFor = (
    scaleId: string,
  ): readonly EventAssignmentResponse[] | undefined =>
    params.responsesByScaleId instanceof Map
      ? params.responsesByScaleId.get(scaleId)
      : params.responsesByScaleId?.[scaleId];

  const upcoming = params.scales
    .filter((scale) => {
      if (scale.status === 'cancelled' || scale.status === 'completed') {
        return false;
      }
      if (
        params.organizationId &&
        scale.organizationId &&
        scale.organizationId !== params.organizationId
      ) {
        return false;
      }
      const daysUntil = daysUntilDate(scale.date, nowMillis);
      return daysUntil != null && daysUntil >= 0 && daysUntil <= windowDays;
    })
    .map((scale) => ({
      scale,
      daysUntil: daysUntilDate(scale.date, nowMillis) as number,
      assignments: activeAssignmentsOf(scale),
    }))
    .sort(
      (a, b) =>
        a.daysUntil - b.daysUntil || a.scale.id.localeCompare(b.scale.id),
    );

  const alerts: ProactiveScaleAlert[] = [];
  const push = (alert: ProactiveScaleAlert) => {
    if (!dismissed.has(alert.id)) alerts.push(alert);
  };
  const nearSeverity = (daysUntil: number): 'low' | 'medium' =>
    daysUntil <= 2 ? 'medium' : 'low';

  for (const { scale, daysUntil, assignments } of upcoming) {
    const base = {
      scaleId: scale.id,
      scaleDate: scale.date,
      scaleTime: scale.time ?? null,
      daysUntil,
    };

    if ((scale.songIds ?? []).length === 0) {
      push({
        ...base,
        id: `smart-assistant:scale_without_songs:${scale.id}`,
        kind: 'scale_without_songs',
        severity: nearSeverity(daysUntil),
        details: { songCount: 0 },
      });
    }

    // Sem formação vinculada e sem ninguém escalado: equipe ainda não existe.
    // (Assignments diretos sem bandScaleId já são uma equipe formada.)
    if (!scale.bandScaleId && assignments.length === 0) {
      push({
        ...base,
        id: `smart-assistant:scale_without_formation:${scale.id}`,
        kind: 'scale_without_formation',
        severity: nearSeverity(daysUntil),
        details: { assignmentCount: 0 },
      });
    }

    if (
      assignments.length > 0 &&
      !assignments.some(
        (assignment) => assignment.functionCategory === 'vocal',
      )
    ) {
      push({
        ...base,
        id: `smart-assistant:scale_without_vocal:${scale.id}`,
        kind: 'scale_without_vocal',
        severity: nearSeverity(daysUntil),
        details: { assignmentCount: assignments.length, vocalCount: 0 },
      });
    }

    const responses = responsesFor(scale.id);
    if (responses !== undefined && assignments.length > 0) {
      const summary = summarizeScalePresence({
        scale,
        responses,
        organizationId: params.organizationId ?? scale.organizationId ?? null,
      });
      const presenceAlerts: Array<{
        kind: ProactiveAlertKind;
        count: number;
        severity: 'low' | 'medium';
      }> = [
        {
          kind: 'presence_declined',
          count: summary.counts.declined,
          severity: 'medium',
        },
        {
          kind: 'presence_maybe',
          count: summary.counts.maybe,
          severity: 'low',
        },
        {
          kind: 'presence_pending',
          count: summary.counts.pending,
          severity: nearSeverity(daysUntil),
        },
      ];
      for (const { kind, count, severity } of presenceAlerts) {
        if (count === 0) continue;
        push({
          ...base,
          id: `smart-assistant:${kind}:${scale.id}`,
          kind,
          severity,
          details: {
            count,
            totalPeople: summary.totalPeople,
            affectedRoleCount:
              kind === 'presence_declined'
                ? summary.affectedRoles.declined.length
                : kind === 'presence_maybe'
                  ? summary.affectedRoles.maybe.length
                  : summary.affectedRoles.pending.length,
          },
        });
      }
    }
  }

  // Mesma pessoa em escalas sobrepostas (mesmo dia/horário aproximado).
  for (let i = 0; i < upcoming.length; i += 1) {
    for (let j = i + 1; j < upcoming.length; j += 1) {
      const a = upcoming[i];
      const b = upcoming[j];
      if (!scalesOverlapApproximately(a.scale, b.scale)) continue;
      const usersInB = new Set(b.assignments.map((item) => item.userId));
      const sharedUsers = [
        ...new Set(
          a.assignments
            .map((item) => item.userId)
            .filter((userId) => usersInB.has(userId)),
        ),
      ].sort();
      for (const userId of sharedUsers) {
        const [first, second] =
          a.scale.id < b.scale.id ? [a, b] : [b, a];
        push({
          id: `smart-assistant:person_schedule_conflict:${userId}:${first.scale.id}:${second.scale.id}`,
          kind: 'person_schedule_conflict',
          severity: 'medium',
          scaleId: first.scale.id,
          relatedScaleId: second.scale.id,
          scaleDate: first.scale.date,
          scaleTime: first.scale.time ?? null,
          daysUntil: first.daysUntil,
          userId,
          details: { scaleCount: 2 },
        });
      }
    }
  }

  const severityRank = { medium: 0, low: 1 } as const;
  return alerts.sort(
    (a, b) =>
      a.daysUntil - b.daysUntil ||
      severityRank[a.severity] - severityRank[b.severity] ||
      a.kind.localeCompare(b.kind) ||
      a.id.localeCompare(b.id),
  );
}

// ---------------------------------------------------------------------------
// Resumo de aprendizado local (nunca aprende sozinho)
// ---------------------------------------------------------------------------

/** Forma estrutural compatível com o LearningRecord do engine. */
export interface LearningRecordLike {
  organizationId?: string;
  diagnosisCode?: string;
  scope?: string;
  outcome?: string;
  status?: string;
  createdAt?: string;
}

export interface LocalLearningSummary {
  total: number;
  byOutcome: Record<string, number>;
  /** Diagnósticos repetidos (>= limiar), do mais frequente para o menos. */
  repeatedDiagnostics: Array<{ diagnosisCode: string; count: number }>;
  failures: number;
  pendingApproval: number;
  latestCreatedAt: string | null;
  /** Explícito para a UI: nada aqui vira regra sem aprovação humana. */
  learnsAutomatically: false;
  requiresHumanApproval: true;
}

export function summarizeLocalLearning(
  records: readonly LearningRecordLike[],
  options?: {
    organizationId?: string | null;
    /** Mínimo de repetições para um diagnóstico ser "repetido" (padrão 2). */
    repeatedThreshold?: number;
  },
): LocalLearningSummary {
  const threshold = Math.max(2, options?.repeatedThreshold ?? 2);
  const scoped = options?.organizationId
    ? records.filter(
        (record) => record.organizationId === options.organizationId,
      )
    : records;

  const byOutcome: Record<string, number> = {};
  const byDiagnosis = new Map<string, number>();
  let failures = 0;
  let pendingApproval = 0;
  let latestCreatedAt: string | null = null;

  for (const record of scoped) {
    const outcome = record.outcome || 'unknown';
    byOutcome[outcome] = (byOutcome[outcome] ?? 0) + 1;
    if (outcome === 'failed') failures += 1;
    if (record.status === 'pending_human_approval') pendingApproval += 1;
    if (record.diagnosisCode) {
      byDiagnosis.set(
        record.diagnosisCode,
        (byDiagnosis.get(record.diagnosisCode) ?? 0) + 1,
      );
    }
    if (
      record.createdAt &&
      (!latestCreatedAt || record.createdAt > latestCreatedAt)
    ) {
      latestCreatedAt = record.createdAt;
    }
  }

  return {
    total: scoped.length,
    byOutcome,
    repeatedDiagnostics: [...byDiagnosis.entries()]
      .filter(([, count]) => count >= threshold)
      .map(([diagnosisCode, count]) => ({ diagnosisCode, count }))
      .sort(
        (a, b) =>
          b.count - a.count || a.diagnosisCode.localeCompare(b.diagnosisCode),
      ),
    failures,
    pendingApproval,
    latestCreatedAt,
    learnsAutomatically: false,
    requiresHumanApproval: true,
  };
}
