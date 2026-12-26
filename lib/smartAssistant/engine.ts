import type { FixedBandScale, Instrument, UserProfile } from '../../types';
import { composeSpecialtyCatalog, specialtyKey } from '../../utils/specialtyCatalog';
import {
  maskSensitiveText,
  type AssistantProblemId,
  type PastedContentKind,
  type ScreenshotAttachmentMeta,
} from './easyInput';

/**
 * Motor determinístico do assistente inteligente (rascunho, custo zero).
 *
 * Princípios inegociáveis:
 * - nenhuma escrita sem confirmação explícita da pessoa;
 * - nenhuma ação fora da organização ativa;
 * - o assistente nunca é superusuário: ele só propõe o que as permissões
 *   existentes da pessoa já permitem, e os serviços reais revalidam;
 * - publicar escala, excluir, mudar cargo e cobrança nunca são executados aqui;
 * - sem IA paga e sem serviço novo; "falar com uma pessoa" só abre o
 *   WhatsApp da própria pessoa com mensagem pronta (humanHandoff.ts) —
 *   o aplicativo nunca envia mensagem por ela.
 */

export type AssistantScope =
  | 'specialty_and_fixed_formation'
  | 'fixed_formation_only'
  | 'specialty_only'
  | 'guide_only';

export type DiagnosisCode =
  | 'person_not_found_active_member'
  | 'missing_vocal_specialty'
  | 'already_ready'
  | 'already_in_formation'
  | 'no_vocal_specialty_catalog'
  | 'no_fixed_formation'
  | 'permission_missing';

export interface AssistantContext {
  organizationId: string;
  actorUid: string;
  route: string;
  canManageMembers: boolean;
  canManageScales: boolean;
  canManageSongs?: boolean;
  canManageChords?: boolean;
  canManageOrganization?: boolean;
}

export interface VocalRequest {
  /** Nome como a pessoa escreveu, ex.: "Maria" ou "Maria Silva". */
  personName: string;
  /** Texto livre original, guardado só para o pacote humano local. */
  rawText: string;
}

export interface PersonCandidate {
  uid: string;
  displayName: string;
  /** Diferenciador seguro para desambiguação, sem expor e-mail completo. */
  hint: string;
  hasVocalSpecialty: boolean;
}

export interface Diagnosis {
  code: DiagnosisCode;
  person?: UserProfile;
  vocalInstrument?: Instrument;
  formation?: FixedBandScale;
  alreadyInFormation: boolean;
  /** true quando a pessoa pode resolver com escrita confirmada. */
  canExecute: boolean;
  missingPermissions: Array<'members' | 'scales'>;
}

export interface ActionPlan {
  scope: AssistantScope;
  organizationId: string;
  personUid: string;
  personName: string;
  vocalInstrumentId: string;
  formationId?: string;
  formationName?: string;
  /** Mudanças legíveis para a prévia de impacto. */
  changes: Array<'mark_vocal_specialty' | 'add_to_fixed_formation'>;
  /** Token de confirmação: executar exige repetir exatamente este plano. */
  confirmationToken: string;
}

export interface AssistantActions {
  updateUserSpecialties: (uid: string, specialtyIds: string[]) => Promise<void>;
  updateFixedFormationAssignments: (
    formationId: string,
    assignments: FixedBandScale['assignments'],
  ) => Promise<void>;
  listUsers: () => Promise<UserProfile[]>;
  listFixedFormations: () => Promise<FixedBandScale[]>;
}

export interface ExecutionResult {
  ok: boolean;
  verified: boolean;
  applied: ActionPlan['changes'];
  errorCode?: string;
}

export interface HumanHandoffPacket {
  product: 'musicscale';
  channel: 'connect_inbox_pending_adapter';
  route: string;
  request: string;
  diagnosisCode: DiagnosisCode | string;
  attempted: string[];
  selectedProblem?: AssistantProblemId;
  inputSources?: Array<'problem_selector' | 'text' | 'voice' | 'paste' | 'screenshot'>;
  pastedKind?: PastedContentKind;
  /** Só metadados locais do print; a imagem em si não entra no pacote. */
  screenshot?: ScreenshotAttachmentMeta;
  createdAt: string;
  /** Adaptador desligado nesta fatia: nada é enviado e nada custa. */
  delivery: 'not_sent_adapter_disabled';
}

export interface LearningRecord {
  organizationId: string;
  diagnosisCode: DiagnosisCode | string;
  scope?: AssistantScope;
  outcome: 'resolved' | 'guided' | 'human_handoff' | 'failed' | 'cancelled';
  createdAt: string;
  /** Aprendizado só vira regra depois de aprovação humana. */
  status: 'pending_human_approval' | 'approved_local' | 'rejected_local';
}

export const SMART_ASSISTANT_CATALOG = [
  {
    id: 'team.vocal_not_appearing',
    sector: 'team_and_scales',
    guidePath: [
      'Configurações → Usuários → pessoa → Especialidades / Instrumentos → Vocal → Salvar Alterações',
      'Escalas → Escalas Fixas → formação → Vozes → Vocal → Adicionar como Vocal → Salvar',
      'Escalas de Músicas → etapa Banda → selecionar a formação → Revisão',
    ],
    writesRequireConfirmation: true,
    forbiddenActions: ['publish_scale', 'delete', 'change_role', 'billing'],
  },
  {
    id: 'presence.next_scale', sector: 'presence',
    guidePath: ['Escalas → escala publicada → Situação da Equipe'],
    writesRequireConfirmation: true,
    forbiddenActions: ['respond_for_other_person', 'send_external_message'],
  },
  {
    id: 'songs.transpose_repertoire', sector: 'repertoire',
    guidePath: ['Músicas → música → Cifra → Tom'],
    writesRequireConfirmation: true,
    forbiddenActions: ['delete_song', 'overwrite_chart_without_preview'],
  },
  {
    id: 'team.invite_guide', sector: 'team',
    guidePath: ['Configurações → Usuários → Convidar integrante'],
    writesRequireConfirmation: true,
    forbiddenActions: ['send_email', 'send_whatsapp', 'change_role'],
  },
] as const;

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Extrai o pedido de vocal de frases simples, sem IA paga. */
export function parseVocalRequest(rawText: string): VocalRequest | null {
  const text = rawText.trim();
  if (!text) return null;
  const normalized = normalize(text);
  if (!/(vocal|cantar|cantora|cantor|backing)/.test(normalized)) return null;

  // "coloca a Maria Silva como vocal", "Maria não aparece como vocal",
  // "quero a Maria no vocal".
  const patterns = [
    /(?:coloca|coloque|adiciona|adicione|quero|por|pôr)\s+(?:a\s+|o\s+)?([A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ]+)?)\s+(?:como\s+)?(?:no\s+)?vocal/i,
    /^([A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ]+)?)\s+n[aã]o\s+aparece/i,
    /(?:a|o)\s+([A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ]+)?)\s+n[aã]o\s+aparece/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const personName = match[1]
        .replace(/^(a|o)\s+/i, '')
        .replace(/\s+(como|no|na)$/i, '')
        .trim();
      if (personName) return { personName, rawText: text };
    }
  }
  return null;
}

export function findVocalInstrument(instruments: Instrument[]): Instrument | undefined {
  const catalog = composeSpecialtyCatalog(instruments);
  return catalog.find((option) => option.key === 'voice.vocal')
    || instruments.find((instrument) => specialtyKey(instrument) === 'voice.vocal');
}

export function hasVocalSpecialty(
  person: UserProfile,
  instruments: Instrument[],
): boolean {
  const vocal = findVocalInstrument(instruments);
  if (!vocal) return false;
  const catalog = composeSpecialtyCatalog(instruments);
  const option = catalog.find((item) => item.key === 'voice.vocal');
  const aliasIds = option?.aliasIds?.length ? option.aliasIds : [vocal.id];
  return (person.specialtyIds || []).some((id) => aliasIds.includes(id));
}

const maskEmailHint = (email?: string | null): string => {
  if (!email || !email.includes('@')) return '';
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}•••@${domain}`;
};

export function findPersonCandidates(
  request: VocalRequest,
  users: UserProfile[],
  instruments: Instrument[],
  organizationId: string,
): PersonCandidate[] {
  const wanted = normalize(request.personName);
  const wantedFirst = wanted.split(/\s+/)[0];
  return users
    .filter((user) => !user.organizationId || user.organizationId === organizationId)
    .filter((user) => {
      const name = normalize(user.displayName || '');
      return name === wanted || name.startsWith(`${wanted} `) || name.split(/\s+/)[0] === wantedFirst;
    })
    .map((user) => ({
      uid: user.uid,
      displayName: user.displayName || user.email || 'Integrante',
      hint: [
        hasVocalSpecialty(user, instruments) ? 'especialidade Vocal marcada' : 'sem especialidade Vocal',
        maskEmailHint(user.email),
      ].filter(Boolean).join(' · '),
      hasVocalSpecialty: hasVocalSpecialty(user, instruments),
    }));
}

export function diagnoseVocalProblem(params: {
  context: AssistantContext;
  person?: UserProfile;
  instruments: Instrument[];
  formations: FixedBandScale[];
  formationId?: string;
}): Diagnosis {
  const { context, person, instruments, formations } = params;
  const vocalInstrument = findVocalInstrument(instruments);
  const formation = params.formationId
    ? formations.find((item) => item.id === params.formationId)
    : formations[0];
  const missingPermissions: Diagnosis['missingPermissions'] = [];
  if (!context.canManageMembers) missingPermissions.push('members');
  if (!context.canManageScales) missingPermissions.push('scales');

  if (!person) {
    return {
      code: 'person_not_found_active_member',
      vocalInstrument,
      formation,
      alreadyInFormation: false,
      canExecute: false,
      missingPermissions,
    };
  }
  if (person.organizationId && person.organizationId !== context.organizationId) {
    return {
      code: 'permission_missing',
      vocalInstrument,
      formation,
      alreadyInFormation: false,
      canExecute: false,
      missingPermissions,
    };
  }
  if (!vocalInstrument) {
    return {
      code: 'no_vocal_specialty_catalog',
      person,
      formation,
      alreadyInFormation: false,
      canExecute: false,
      missingPermissions,
    };
  }

  const alreadyInFormation = !!formation?.assignments.some(
    (assignment) => assignment.userId === person.uid
      && assignment.instrumentId === vocalInstrument.id,
  );
  const specialtyReady = hasVocalSpecialty(person, instruments);

  if (alreadyInFormation && specialtyReady) {
    return {
      code: 'already_ready', person, vocalInstrument, formation,
      alreadyInFormation, canExecute: false, missingPermissions,
    };
  }
  if (!formation) {
    return {
      code: 'no_fixed_formation', person, vocalInstrument,
      alreadyInFormation, canExecute: false, missingPermissions,
    };
  }
  if (missingPermissions.length === 2) {
    return {
      code: 'permission_missing', person, vocalInstrument, formation,
      alreadyInFormation, canExecute: false, missingPermissions,
    };
  }
  return {
    code: alreadyInFormation ? 'already_in_formation' : 'missing_vocal_specialty',
    person,
    vocalInstrument,
    formation,
    alreadyInFormation,
    canExecute: true,
    missingPermissions,
  };
}

const planToken = (plan: Omit<ActionPlan, 'confirmationToken'>): string =>
  [
    plan.organizationId, plan.personUid, plan.vocalInstrumentId,
    plan.formationId || '-', plan.scope, plan.changes.join('+'),
  ].join(':');

export function buildActionPlan(params: {
  context: AssistantContext;
  diagnosis: Diagnosis;
  scope: AssistantScope;
}): ActionPlan | null {
  const { context, diagnosis, scope } = params;
  if (scope === 'guide_only') return null;
  if (!diagnosis.person || !diagnosis.vocalInstrument) return null;
  const needsMembers = scope === 'specialty_and_fixed_formation' || scope === 'specialty_only';
  const needsScales = scope === 'specialty_and_fixed_formation' || scope === 'fixed_formation_only';
  if (needsMembers && diagnosis.missingPermissions.includes('members')) return null;
  if (needsScales && diagnosis.missingPermissions.includes('scales')) return null;

  const changes: ActionPlan['changes'] = [];
  if (scope === 'specialty_and_fixed_formation' || scope === 'specialty_only') {
    changes.push('mark_vocal_specialty');
  }
  if (scope === 'specialty_and_fixed_formation' || scope === 'fixed_formation_only') {
    if (!diagnosis.formation) return null;
    if (!diagnosis.alreadyInFormation) changes.push('add_to_fixed_formation');
  }

  const base: Omit<ActionPlan, 'confirmationToken'> = {
    scope,
    organizationId: context.organizationId,
    personUid: diagnosis.person.uid,
    personName: diagnosis.person.displayName || diagnosis.person.email || 'Integrante',
    vocalInstrumentId: diagnosis.vocalInstrument.id,
    formationId: diagnosis.formation?.id,
    formationName: diagnosis.formation?.name,
    changes,
  };
  return { ...base, confirmationToken: planToken(base) };
}

/**
 * Executa somente com o token do plano que a pessoa viu na prévia.
 * Qualquer divergência de organização, permissão ou plano aborta sem gravar.
 */
export async function executeActionPlan(params: {
  context: AssistantContext;
  plan: ActionPlan;
  confirmationToken: string;
  person: UserProfile;
  formation?: FixedBandScale;
  actions: AssistantActions;
}): Promise<ExecutionResult> {
  const { context, plan, person, formation, actions } = params;
  if (params.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, applied: [], errorCode: 'confirmation_required' };
  }
  if (plan.organizationId !== context.organizationId) {
    return { ok: false, verified: false, applied: [], errorCode: 'organization_mismatch' };
  }
  if (person.uid !== plan.personUid) {
    return { ok: false, verified: false, applied: [], errorCode: 'person_mismatch' };
  }
  if (person.organizationId && person.organizationId !== context.organizationId) {
    return { ok: false, verified: false, applied: [], errorCode: 'organization_mismatch' };
  }
  const needsMembers = plan.changes.includes('mark_vocal_specialty');
  const needsScales = plan.changes.includes('add_to_fixed_formation');
  if ((needsMembers && !context.canManageMembers) || (needsScales && !context.canManageScales)) {
    return { ok: false, verified: false, applied: [], errorCode: 'permission_missing' };
  }
  if (needsScales && (!formation || formation.id !== plan.formationId)) {
    return { ok: false, verified: false, applied: [], errorCode: 'formation_mismatch' };
  }

  const applied: ActionPlan['changes'] = [];
  try {
    if (needsMembers) {
      const nextSpecialties = Array.from(new Set([
        ...(person.specialtyIds || []),
        plan.vocalInstrumentId,
      ]));
      await actions.updateUserSpecialties(person.uid, nextSpecialties);
      applied.push('mark_vocal_specialty');
    }
    if (needsScales && formation) {
      const already = formation.assignments.some(
        (assignment) => assignment.userId === person.uid
          && assignment.instrumentId === plan.vocalInstrumentId,
      );
      if (!already) {
        await actions.updateFixedFormationAssignments(formation.id, [
          ...formation.assignments,
          { userId: person.uid, instrumentId: plan.vocalInstrumentId },
        ]);
      }
      applied.push('add_to_fixed_formation');
    }

    const [users, formations] = await Promise.all([
      actions.listUsers(),
      actions.listFixedFormations(),
    ]);
    const updatedPerson = users.find((user) => user.uid === person.uid);
    const updatedFormation = formations.find((item) => item.id === plan.formationId);
    const specialtyVerified = !needsMembers
      || !!updatedPerson?.specialtyIds?.includes(plan.vocalInstrumentId);
    const formationVerified = !needsScales
      || !!updatedFormation?.assignments.some(
        (assignment) => assignment.userId === person.uid
          && assignment.instrumentId === plan.vocalInstrumentId,
      );
    return {
      ok: specialtyVerified && formationVerified,
      verified: specialtyVerified && formationVerified,
      applied,
      errorCode: specialtyVerified && formationVerified ? undefined : 'verification_failed',
    };
  } catch {
    return { ok: false, verified: false, applied, errorCode: 'action_failed' };
  }
}

export function buildHumanHandoffPacket(params: {
  context: AssistantContext;
  request: string;
  diagnosisCode: DiagnosisCode | string;
  attempted: string[];
  selectedProblem?: AssistantProblemId;
  inputSources?: HumanHandoffPacket['inputSources'];
  pastedKind?: PastedContentKind;
  screenshot?: ScreenshotAttachmentMeta;
}): HumanHandoffPacket {
  return {
    product: 'musicscale',
    channel: 'connect_inbox_pending_adapter',
    route: params.context.route,
    request: maskSensitiveText(params.request).slice(0, 500),
    diagnosisCode: params.diagnosisCode,
    attempted: params.attempted.slice(0, 10),
    selectedProblem: params.selectedProblem,
    inputSources: params.inputSources,
    pastedKind: params.pastedKind,
    screenshot: params.screenshot,
    createdAt: new Date().toISOString(),
    delivery: 'not_sent_adapter_disabled',
  };
}

export function buildLearningRecord(params: {
  organizationId: string;
  diagnosisCode: DiagnosisCode | string;
  scope?: AssistantScope;
  outcome: LearningRecord['outcome'];
}): LearningRecord {
  return {
    organizationId: params.organizationId,
    diagnosisCode: params.diagnosisCode,
    scope: params.scope,
    outcome: params.outcome,
    createdAt: new Date().toISOString(),
    status: 'pending_human_approval',
  };
}

/** Registro local e limitado; nenhum dado sai do aparelho nesta fatia. */
export function appendLearningRecordLocally(record: LearningRecord): void {
  try {
    const key = `smart-assistant-learning:${record.organizationId}`;
    const current = JSON.parse(window.localStorage.getItem(key) || '[]') as LearningRecord[];
    const next = [...current, record].slice(-50);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Aprendizado local é opcional e nunca pode quebrar o atendimento.
  }
}


export function readLearningRecordsLocally(organizationId: string): LearningRecord[] {
  try {
    const raw = window.localStorage.getItem(`smart-assistant-learning:${organizationId}`);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item?.organizationId === organizationId) : [];
  } catch { return []; }
}

export function updateLearningRecordLocally(
  organizationId: string,
  createdAt: string,
  status: LearningRecord['status'],
): LearningRecord[] {
  const next = readLearningRecordsLocally(organizationId).map((record) =>
    record.createdAt === createdAt ? { ...record, status } : record);
  try {
    window.localStorage.setItem(`smart-assistant-learning:${organizationId}`, JSON.stringify(next.slice(-50)));
  } catch { /* local only */ }
  return next;
}
