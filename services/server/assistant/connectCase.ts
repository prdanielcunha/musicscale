/**
 * Beta.7 — cliente Connect direto do assistente (porta TS da referência
 * testada). Atrás de MUSICSCALE_ASSISTANT_CONNECT_CASE_ENABLED (default OFF)
 * e de segredo próprio de escopo mínimo; sem segredo ou Connect fora,
 * delivered:false e o WhatsApp oficial continua. Sem retry automático.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { maskSensitiveText } from './assistantAi.js';

export const CONNECT_CASE_URL = 'https://connect.millionsnest.com/api/core/support/cases';
export const CONNECT_CASE_SOURCE = 'musicscale-assistant';

const safeId = (v: unknown): v is string => typeof v === 'string' && v.length > 0
  && v.length <= 180 && v.trim() === v && !/[\\/\n-\u001f]/.test(v);

export function assistantCaseId(organizationId: string, assistantCaseRef: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['musicscale-assistant-case', organizationId, assistantCaseRef]))
    .digest('hex');
}

export interface ConnectCaseInput {
  organizationId: string; assistantCaseRef: string; actorUid?: string;
  locale?: string; route?: string; selectedProblem?: string;
  diagnosisCode?: string; attempted?: string[]; summary?: string;
  occurredAt?: number;
}

export function buildConnectCasePayload(input: ConnectCaseInput) {
  if (!safeId(input.organizationId) || !safeId(input.assistantCaseRef)) {
    throw new Error('CONNECT_CASE_INVALID_ID');
  }
  return {
    schemaVersion: 1,
    sourceApp: 'musicscale',
    channel: 'musicscale_assistant',
    caseId: assistantCaseId(input.organizationId, input.assistantCaseRef),
    organizationId: input.organizationId,
    evidenceRef: `musicscale-assistant-case:${input.assistantCaseRef}`,
    actorUid: safeId(input.actorUid) ? input.actorUid : undefined,
    locale: ['pt-BR', 'en-US', 'es-ES'].includes(input.locale || '') ? input.locale : 'pt-BR',
    route: String(input.route || '').slice(0, 120),
    selectedProblem: String(input.selectedProblem || 'other').slice(0, 60),
    diagnosisCode: String(input.diagnosisCode || 'unknown').slice(0, 80),
    attempted: Array.isArray(input.attempted)
      ? input.attempted.slice(0, 10).map((a) => String(a).slice(0, 120)) : [],
    summaryMasked: maskSensitiveText(input.summary || ''),
    occurredAt: new Date(input.occurredAt || Date.now()).toISOString(),
  };
}

export function signConnectCase(rawBody: string, secret: string, timestampMs: number): string {
  return createHmac('sha256', secret)
    .update(`${CONNECT_CASE_SOURCE}\n${timestampMs}\n${rawBody}`).digest('hex');
}

export function verifyConnectCaseSignature(
  rawBody: string, timestamp: string, signature: string, secret: string,
  now = Date.now(),
): boolean {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs(now - ts) > 5 * 60000) return false;
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = signConnectCase(rawBody, secret, ts);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export async function sendCaseToConnect(
  input: ConnectCaseInput,
  options: { secret?: string; fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<{ delivered: boolean; reason?: string; duplicate?: boolean; caseId?: string }> {
  const { secret, fetchImpl = fetch, now = () => Date.now() } = options;
  if (typeof secret !== 'string' || secret.length < 32) {
    return { delivered: false, reason: 'connect_case_secret_not_configured' };
  }
  const payload = buildConnectCasePayload(input);
  const raw = JSON.stringify(payload);
  const timestamp = String(now());
  let response: Response;
  try {
    response = await fetchImpl(CONNECT_CASE_URL, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/json',
        'x-connect-timestamp': timestamp,
        'x-connect-signature': signConnectCase(raw, secret, Number(timestamp)),
      },
      body: raw,
    });
  } catch {
    return { delivered: false, reason: 'connect_case_transport_uncertain', caseId: payload.caseId };
  }
  if (response.status !== 202) {
    return { delivered: false, reason: 'connect_case_not_accepted', caseId: payload.caseId };
  }
  const reply = await response.json().catch(() => null) as
    { accepted?: unknown; duplicate?: unknown } | null;
  if (!reply || reply.accepted !== true || typeof reply.duplicate !== 'boolean') {
    return { delivered: false, reason: 'connect_case_response_invalid', caseId: payload.caseId };
  }
  return { delivered: true, duplicate: reply.duplicate, caseId: payload.caseId };
}
