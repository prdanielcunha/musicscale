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
