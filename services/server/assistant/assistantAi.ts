/**
 * Beta.7 — endpoint NestAI do assistente (porta TS da referência testada em
 * nestai-connect-prep/entrega). Gate Pro no servidor (trial incluído),
 * balde próprio `assistant` de 100 chamadas/organização/mês, aviso aos 80%,
 * corte suave aos 100% e em qualquer erro → fallback determinístico.
 * A IA nunca executa nem grava: só propõe, sempre com confirmação humana.
 * Flag de servidor MUSICSCALE_ASSISTANT_NESTAI_ENABLED (default OFF).
 */
export const ASSISTANT_TASKS = {
  interpret: 'musicscale.assistant.interpret',
  create: 'musicscale.assistant.create',
} as const;
export type AssistantAiMode = keyof typeof ASSISTANT_TASKS;
export const ASSISTANT_MONTHLY_CAP = 100;
export const ASSISTANT_WARNING_PERCENT = 80;
export const ASSISTANT_BUCKET = 'assistant';

export const ALLOWED_INTENTS = [
  'team.vocal_not_appearing', 'presence.next_scale', 'songs.transpose_repertoire',
  'team.invite_guide', 'create.scale', 'create.fixed_formation', 'create.song',
  'suggest.songs', 'human_handoff', 'unknown',
] as const;

export function maskSensitiveText(text = ''): string {
  return String(text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/(\+?55[\s-]?)?(\(?\d{2}\)?[\s-]?)?9?\d{4}[\s-]?\d{4}\b/g, '[telefone]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[documento]')
    .slice(0, 2000);
}

export function quotaDocId(date = new Date()): string {
  const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  return `${ASSISTANT_BUCKET}:${month}`;
}

export interface QuotaDecision {
  allowed: boolean; reason: string; percent: number;
  warning: boolean; exhausted: boolean;
}
export function quotaDecision(used: number, cap = ASSISTANT_MONTHLY_CAP): QuotaDecision {
  const percent = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 100;
  if (used >= cap) {
    return { allowed: false, reason: 'quota_exhausted_soft_fallback', percent, warning: false, exhausted: true };
  }
  return {
    allowed: true, reason: 'ok', percent,
    warning: percent >= ASSISTANT_WARNING_PERCENT, exhausted: false,
  };
}

export function isProEntitlement(ent: { plan?: string; status?: string } = {}): boolean {
  const p = String(ent.plan || '').toLowerCase();
  const normalized = ['premium', 'pro_unlimited'].includes(p) ? 'pro' : p;
  // Trial Pro incluído com o mesmo teto mensal do balde assistant.
  return normalized === 'pro'
    && ['active', 'trialing'].includes(String(ent.status || '').toLowerCase());
}

function sanitizeSlots(slots: unknown): Record<string, string> {
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return {};
  const out: Record<string, string> = {};
  for (const key of ['personName', 'songName', 'formationName', 'dateHint']) {
    const value = (slots as Record<string, unknown>)[key];
    if (typeof value === 'string') out[key] = value.slice(0, 120);
  }
  return out;
}

export function validateAssistantResult(
  mode: AssistantAiMode, result: unknown,
): Record<string, unknown> | null {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  const raw = result as Record<string, unknown>;
  if (mode === 'interpret') {
    if (!(ALLOWED_INTENTS as readonly string[]).includes(String(raw.intent))) return null;
    const confidence = Number(raw.confidence);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
    return {
      intent: raw.intent, confidence, slots: sanitizeSlots(raw.slots),
      clarifyingQuestion: typeof raw.clarifyingQuestion === 'string'
        ? raw.clarifyingQuestion.slice(0, 300) : null,
      requiresConfirmation: true,
    };
  }
  if (!['use_existing_fixed', 'new_fixed_from_team', 'new_fixed_empty', 'single_event']
    .includes(String(raw.formationStrategy))) return null;
  return {
    formationStrategy: raw.formationStrategy,
    summary: String(raw.summary || '').slice(0, 600),
    missing: Array.isArray(raw.missing) ? raw.missing.slice(0, 8).map(String) : [],
    requiresConfirmation: true,
  };
}

export function deterministicFallback(mode: AssistantAiMode): Record<string, unknown> {
  return mode === 'interpret'
    ? { intent: 'unknown', confidence: 0, slots: {}, clarifyingQuestion: null, requiresConfirmation: true, source: 'deterministic' }
    : { formationStrategy: 'single_event', summary: '', missing: [], requiresConfirmation: true, source: 'deterministic' };
}

export interface AssistantAiDeps {
  enabled: boolean;
  verifyAuth: (req: unknown) => Promise<{ uid: string }>;
  resolveEntitlement: (organizationId: string, uid: string) =>
    Promise<{ plan?: string; status?: string; member: boolean }>;
  /** Transação: incrementa só se abaixo do teto; devolve uso anterior. */
  reserveQuota: (organizationId: string) => Promise<{ usedBefore: number }>;
  runNestAi: (input: { task: string; input: Record<string, unknown> }) => Promise<unknown>;
}

export async function handleAssistantAi(
  req: { body?: Record<string, unknown> }, deps: AssistantAiDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { mode, organizationId, text, context } = (req.body || {}) as {
    mode?: string; organizationId?: string; text?: string;
    context?: { route?: unknown; formationSummary?: unknown };
  };
  if (!mode || !(mode in ASSISTANT_TASKS) || typeof organizationId !== 'string'
    || !organizationId || organizationId.includes('/')
    || typeof text !== 'string' || !text.trim()) {
    return { status: 400, body: { code: 'INVALID_ASSISTANT_REQUEST' } };
  }
  const aiMode = mode as AssistantAiMode;
  let auth: { uid: string };
  try { auth = await deps.verifyAuth(req); } catch {
    return { status: 401, body: { code: 'AUTH_REQUIRED' } };
  }
  const ent = await deps.resolveEntitlement(organizationId, auth.uid);
  if (!ent?.member) return { status: 403, body: { code: 'NOT_ORGANIZATION_MEMBER' } };
  if (!deps.enabled) {
    return { status: 200, body: { ...deterministicFallback(aiMode), reason: 'nestai_assistant_disabled' } };
  }
  if (!isProEntitlement(ent)) {
    return { status: 200, body: { ...deterministicFallback(aiMode), reason: 'pro_plan_required' } };
  }
  const reservation = await deps.reserveQuota(organizationId);
  const decision = quotaDecision(reservation.usedBefore);
  if (!decision.allowed) {
    return { status: 200, body: { ...deterministicFallback(aiMode), reason: decision.reason, quota: decision } };
  }
  try {
    const raw = await deps.runNestAi({
      task: ASSISTANT_TASKS[aiMode],
      input: {
        maskedText: maskSensitiveText(text),
        route: typeof context?.route === 'string' ? context.route.slice(0, 120) : '',
        // Só o que a pessoa já pode ver; resumo montado no cliente a partir
        // dos dados da própria igreja, limitado e sem PII livre.
        formationSummary: Array.isArray(context?.formationSummary)
          ? context.formationSummary.slice(0, 10).map((f) => String(
            (f as { name?: unknown })?.name ?? '',
          ).slice(0, 80)).filter(Boolean)
          : [],
        allowedIntents: ALLOWED_INTENTS,
      },
    });
    const result = validateAssistantResult(aiMode, raw);
    if (!result) {
      return { status: 200, body: { ...deterministicFallback(aiMode), reason: 'invalid_model_output', quota: decision } };
    }
    return { status: 200, body: { ...result, source: 'nestai', quota: decision } };
  } catch {
    // FREE_ONLY esgotado/erro de provedor: corte suave, sem custo.
    return { status: 200, body: { ...deterministicFallback(aiMode), reason: 'nestai_unavailable_soft_fallback', quota: decision } };
  }
}
