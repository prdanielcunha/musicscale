import type { HumanHandoffPacket } from './engine';

/**
 * Adaptadores futuros do assistente — DESLIGADOS nesta implantação.
 *
 * Connect: a conexão prática com a caixa humana já é o handoff pelo WhatsApp
 * oficial (humanHandoff.ts), que cai no número cadastrado no Connect. O
 * adaptador de escrita direta para a inbox do Connect fica nomeado e
 * desligado porque ainda não existe contrato/credencial de escrita de caso
 * de suporte no código/configuração (o que existe é o evento de escala
 * publicada, services/server/connect/). Ligar exige: contrato de escrita do
 * Connect + credencial própria + teste ponta a ponta. Nada do Connect é
 * alterado por este arquivo.
 *
 * NestAI: quando Daniel aprovar orçamento, entra SOMENTE para
 * (a) entender texto livre que as regras não entenderam,
 * (b) sugerir resposta a partir do conhecimento aprovado do Connect,
 *     para revisão humana antes de qualquer envio,
 * (c) classificar/resumir o caso para a caixa humana.
 * Nunca conversa livre com o usuário, nunca inventa preço/função e nunca
 * executa ação sem confirmação. O SDK @millionsnest/ai já existe no servidor
 * para importação de músicas, mas nenhuma chamada paga é feita pelo
 * assistente nesta implantação. Falta para ligar: aprovação de orçamento com
 * teto mensal de Daniel + tarefa NestAI de suporte configurada no servidor.
 */

export const CONNECT_INBOX_ADAPTER_ENABLED = false;
export const NESTAI_ASSISTANT_ENABLED = false;

export type AdapterDisabledReason =
  | 'connect_inbox_contract_missing'
  | 'nestai_budget_not_approved';

export interface ConnectInboxResult {
  delivered: false;
  reason: AdapterDisabledReason;
}

/** Ponto de integração nomeado; hoje sempre devolve "não entregue" sem rede. */
export async function sendCaseToConnectInbox(
  _packet: HumanHandoffPacket,
): Promise<ConnectInboxResult> {
  return { delivered: false, reason: 'connect_inbox_contract_missing' };
}

export interface NestAiSuggestionRequest {
  /** Texto livre que as regras não entenderam (já mascarado). */
  maskedText: string;
  /** Conhecimento aprovado do Connect, nunca texto livre do modelo. */
  approvedKnowledge: string[];
}

export interface NestAiSuggestionResult {
  suggestion: null;
  reason: AdapterDisabledReason;
}

/** Sugestão para revisão humana; desligado até orçamento aprovado. */
export async function requestNestAiSuggestion(
  _request: NestAiSuggestionRequest,
): Promise<NestAiSuggestionResult> {
  return { suggestion: null, reason: 'nestai_budget_not_approved' };
}

/**
 * NestAI de criação (beta.5) — adaptador nomeado e DESLIGADO.
 *
 * Hoje não existe tarefa NestAI de assistente/criação (as existentes são
 * importação/cifras/sugestões/setlist/changelog), não há chave no MusicScale
 * (token vem do Hub) e o modo é FREE_ONLY: custo monetário zero, mas cota
 * gratuita compartilhada — e o plano Pro ainda não tem teto mensal.
 * Criação manual/determinística (esta beta) é para todos; IA é Pro.
 *
 * Para ligar, falta (fora desta entrega, sem custo novo agora):
 * 1) tarefa nova `assistant.create` no repo NestAI + endpoint no servidor;
 * 2) gate Pro no servidor (entitlement), nunca só na tela;
 * 3) medidor de cota por organização/mês com teto aprovado por Daniel
 *    (constantes abaixo são o desenho; teto null = não ligar);
 * 4) teste ponta a ponta sem segredo no cliente.
 */
export const NESTAI_CREATE_TASK = 'assistant.create' as const;
export const NESTAI_CREATE_ENABLED = false;
export const NESTAI_CREATE_REQUIRES_PLAN = 'pro' as const;
/** Teto mensal de chamadas por organização; null = sem teto aprovado, não ligar. */
export const NESTAI_CREATE_MONTHLY_QUOTA_CAP: number | null = null;
export const NESTAI_CREATE_FREE_ONLY = true;

export function nestAiCreateGate(plan: string | undefined): {
  enabled: false;
  reason: 'nestai_create_task_missing' | 'nestai_quota_cap_not_approved' | 'pro_plan_required';
} {
  if ((plan || '').toLowerCase() !== NESTAI_CREATE_REQUIRES_PLAN) {
    return { enabled: false, reason: 'pro_plan_required' };
  }
  if (NESTAI_CREATE_MONTHLY_QUOTA_CAP === null) {
    return { enabled: false, reason: 'nestai_quota_cap_not_approved' };
  }
  return { enabled: false, reason: 'nestai_create_task_missing' };
}

/**
 * Beta.6 — integrações sem custo adicional, prontas mas sem forçar ligação.
 *
 * Connect: existe proxy autenticado de rascunho oficial
 * (`/api/v1/connect/support-draft`) e o WhatsApp com contexto já cai na caixa
 * humana. Não existe contrato de escrita de caso com contexto do assistente;
 * portanto a inbox direta continua desligada. Ligar exige contrato de escrita
 * + credencial própria + teste ponta a ponta, sem desligar nada do Connect.
 *
 * NestAI: FREE_ONLY tem custo monetário zero, mas consome cota gratuita
 * compartilhada. Sem tarefa `assistant.create`, gate Pro no servidor e teto
 * mensal aprovado, nenhuma chamada nova é feita. O medidor abaixo é o desenho
 * conservador pronto: reserva antes, aviso aos 80%, corte suave aos 100%.
 *
 * Hub MillionsNest: métricas/exportação já existem no assistente só para
 * administrador global/CEO. Ligar no hub exige leitura autenticada lá e
 * decisão de escopo; nenhum dado é exposto para usuário comum.
 */
export const CONNECT_SUPPORT_DRAFT_PROXY_READY = true;
export const CONNECT_INBOX_CONTEXT_WRITE_READY = false;
export const HUB_METRICS_EXPORT_READY = true;
export const HUB_METRICS_LIVE_READ_ENABLED = false;
export const NESTAI_ASSISTANT_MONTHLY_QUOTA_CAP_PROPOSAL = 100;
export const NESTAI_ASSISTANT_QUOTA_WARNING_PERCENT = 80;

export function nestAiAssistantQuotaGate(params: {
  plan?: string; usedThisMonth: number; capApproved?: number | null;
}): { enabled: false; reason: string; percent: number; warning: boolean; exhausted: boolean } {
  const cap = params.capApproved ?? null;
  const percent = cap && cap > 0
    ? Math.min(100, Math.round((Math.max(0, params.usedThisMonth) / cap) * 100)) : 100;
  if ((params.plan || '').toLowerCase() !== 'pro') {
    return { enabled: false, reason: 'pro_plan_required', percent, warning: false, exhausted: false };
  }
  if (!cap || cap <= 0) {
    return { enabled: false, reason: 'nestai_quota_cap_not_approved', percent, warning: false, exhausted: true };
  }
  if (params.usedThisMonth >= cap) {
    return { enabled: false, reason: 'nestai_quota_exhausted_soft_fallback', percent, warning: false, exhausted: true };
  }
  return {
    enabled: false,
    reason: 'nestai_create_task_missing',
    percent,
    warning: percent >= NESTAI_ASSISTANT_QUOTA_WARNING_PERCENT,
    exhausted: false,
  };
}

/**
 * Beta.7 — cliente do endpoint NestAI do assistente.
 * A ligação real é no servidor (flag MUSICSCALE_ASSISTANT_NESTAI_ENABLED,
 * gate Pro trial incluído, balde assistant 100/org/mês, aviso 80%, corte
 * suave). Aqui só chamamos /api/v1/assistant/ai com os headers protegidos
 * já existentes; em qualquer falha, o determinístico continua mandando.
 * A IA nunca executa: a resposta só propõe intent/estratégia e a tela
 * confirma com a pessoa antes de qualquer gravação.
 */
export interface AssistantAiClientResult {
  intent?: string;
  formationStrategy?: string;
  confidence?: number;
  clarifyingQuestion?: string | null;
  summary?: string;
  missing?: string[];
  requiresConfirmation: true;
  source: 'nestai' | 'deterministic';
  reason?: string;
  quota?: { percent: number; warning: boolean; exhausted: boolean };
}

export async function requestAssistantAi(params: {
  mode: 'interpret' | 'create';
  organizationId: string;
  text: string;
  route?: string;
  formationNames?: string[];
  fetchImpl?: typeof fetch;
  headersImpl?: () => Promise<Record<string, string>>;
}): Promise<AssistantAiClientResult> {
  const fallback: AssistantAiClientResult = {
    intent: 'unknown', confidence: 0, requiresConfirmation: true,
    source: 'deterministic', reason: 'assistant_ai_unavailable',
  };
  try {
    const headers = params.headersImpl
      ? await params.headersImpl()
      : await (await import('../../services/nestAiBrowser')).nestAiProtectedHeaders();
    const fetchImpl = params.fetchImpl ?? fetch;
    const response = await fetchImpl('/api/v1/assistant/ai', {
      method: 'POST', headers,
      body: JSON.stringify({
        mode: params.mode, organizationId: params.organizationId,
        text: params.text.slice(0, 2000),
        context: {
          route: params.route || '',
          formationSummary: (params.formationNames || []).slice(0, 10)
            .map((name) => ({ name: name.slice(0, 80) })),
        },
      }),
    });
    if (!response.ok) return fallback;
    const data = await response.json().catch(() => null);
    if (!data || data.requiresConfirmation !== true) return fallback;
    return data as AssistantAiClientResult;
  } catch {
    return fallback;
  }
}

/**
 * Beta.7 — caso direto no Connect via servidor, atrás de
 * MUSICSCALE_ASSISTANT_CONNECT_CASE_ENABLED (OFF até o segredo próprio ser
 * cadastrado nos dois servidores). Falha aqui nunca bloqueia o WhatsApp.
 */
export async function requestAssistantConnectCase(params: {
  organizationId: string; assistantCaseRef: string; summary: string;
  selectedProblem?: string; route?: string;
  fetchImpl?: typeof fetch;
  headersImpl?: () => Promise<Record<string, string>>;
}): Promise<{ delivered: boolean; reason?: string }> {
  try {
    const headers = params.headersImpl
      ? await params.headersImpl()
      : await (await import('../../services/nestAiBrowser')).nestAiProtectedHeaders();
    const fetchImpl = params.fetchImpl ?? fetch;
    const response = await fetchImpl('/api/v1/assistant/connect-case', {
      method: 'POST', headers,
      body: JSON.stringify({
        organizationId: params.organizationId,
        assistantCaseRef: params.assistantCaseRef,
        summary: params.summary.slice(0, 2000),
        selectedProblem: params.selectedProblem || 'other',
        route: params.route || '',
      }),
    });
    if (!response.ok) return { delivered: false, reason: 'connect_case_unavailable' };
    const data = await response.json().catch(() => null);
    return data && typeof data.delivered === 'boolean'
      ? data : { delivered: false, reason: 'connect_case_unavailable' };
  } catch {
    return { delivered: false, reason: 'connect_case_unavailable' };
  }
}
