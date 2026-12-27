import { describe, expect, it, vi } from 'vitest';
import {
  handleAssistantAi, isProEntitlement, maskSensitiveText, quotaDecision,
  validateAssistantResult, type AssistantAiDeps,
} from '../../services/server/assistant/assistantAi';
import {
  buildConnectCasePayload, sendCaseToConnect, signConnectCase,
  verifyConnectCaseSignature,
} from '../../services/server/assistant/connectCase';
import {
  createAssistantAiRoute, createAssistantConnectCaseRoute,
} from '../../services/server/assistant/assistantRoutes';

const deps = (patch: Partial<AssistantAiDeps> = {}): AssistantAiDeps => ({
  enabled: true,
  verifyAuth: async () => ({ uid: 'leader' }),
  resolveEntitlement: async () => ({ member: true, plan: 'pro', status: 'active' }),
  reserveQuota: async () => ({ usedBefore: 0 }),
  runNestAi: async () => ({ intent: 'create.scale', confidence: 0.9, slots: {}, clarifyingQuestion: null }),
  ...patch,
});
const req = (patch: Record<string, unknown> = {}) => ({
  body: { mode: 'interpret', organizationId: 'org-1', text: 'monta a escala de domingo', ...patch },
});

describe('endpoint NestAI do assistente (beta.7)', () => {
  it('interpret ponta a ponta: propõe intent, nunca executa', async () => {
    const result = await handleAssistantAi(req(), deps());
    expect(result.status).toBe(200);
    expect(result.body.intent).toBe('create.scale');
    expect(result.body.requiresConfirmation).toBe(true);
    expect(result.body.source).toBe('nestai');
  });
  it('trial Pro incluído; starter não chama o modelo', async () => {
    expect(isProEntitlement({ plan: 'pro', status: 'trialing' })).toBe(true);
    expect(isProEntitlement({ plan: 'premium', status: 'active' })).toBe(true);
    expect(isProEntitlement({ plan: 'pro', status: 'expired' })).toBe(false);
    const runNestAi = vi.fn(async () => ({}));
    const result = await handleAssistantAi(req(), deps({
      runNestAi,
      resolveEntitlement: async () => ({ member: true, plan: 'starter', status: 'active' }),
    }));
    expect(runNestAi).not.toHaveBeenCalled();
    expect(result.body.reason).toBe('pro_plan_required');
    expect(result.body.source).toBe('deterministic');
  });
  it('aviso aos 80% e corte suave aos 100% do balde assistant', async () => {
    expect(quotaDecision(79).warning).toBe(false);
    expect(quotaDecision(80).warning).toBe(true);
    expect(quotaDecision(100).allowed).toBe(false);
    const runNestAi = vi.fn(async () => ({}));
    const result = await handleAssistantAi(req(), deps({
      runNestAi, reserveQuota: async () => ({ usedBefore: 100 }),
    }));
    expect(runNestAi).not.toHaveBeenCalled();
    expect(result.body.reason).toBe('quota_exhausted_soft_fallback');
  });
  it('flag off, não-membro, erro do provedor e saída inválida caem no determinístico', async () => {
    expect((await handleAssistantAi(req(), deps({ enabled: false }))).body.reason)
      .toBe('nestai_assistant_disabled');
    expect((await handleAssistantAi(req(), deps({
      resolveEntitlement: async () => ({ member: false }),
    }))).status).toBe(403);
    expect((await handleAssistantAi(req(), deps({
      runNestAi: async () => { throw new Error('FREE_ONLY_EXHAUSTED'); },
    }))).body.reason).toBe('nestai_unavailable_soft_fallback');
    expect((await handleAssistantAi(req(), deps({
      runNestAi: async () => ({ intent: 'delete.everything', confidence: 1 }),
    }))).body.reason).toBe('invalid_model_output');
    expect(validateAssistantResult('create', { formationStrategy: 'execute_now' })).toBeNull();
  });
  it('texto sai mascarado (e-mail, telefone, documento)', async () => {
    let sent = '';
    await handleAssistantAi(req({
      text: 'fala com ana@igreja.com ou (43) 99990-7071, doc 123.456.789-00',
    }), deps({
      runNestAi: async ({ input }) => {
        sent = String(input.maskedText);
        return { intent: 'unknown', confidence: 0.2, slots: {}, clarifyingQuestion: null };
      },
    }));
    expect(sent).not.toContain('ana@igreja.com');
    expect(sent).not.toContain('99990');
    expect(sent).not.toContain('123.456');
    expect(maskSensitiveText('oi')).toBe('oi');
  });
});

describe('cliente Connect direto (beta.7, flag OFF)', () => {
  const secret = 'x'.repeat(40);
  it('payload por allowlist, mascarado e idempotente', () => {
    const payload = buildConnectCasePayload({
      organizationId: 'org-1', assistantCaseRef: 'case-1', actorUid: 'leader',
      summary: 'meu e-mail é ana@igreja.com',
    });
    expect(payload.summaryMasked).not.toContain('ana@igreja.com');
    expect(payload.caseId).toBe(buildConnectCasePayload({
      organizationId: 'org-1', assistantCaseRef: 'case-1',
    }).caseId);
    expect(Object.keys(payload)).not.toContain('email');
  });
  it('assinatura HMAC valida e adulterada é barrada', () => {
    const raw = '{"ok":true}';
    const ts = Date.now();
    const signature = signConnectCase(raw, secret, ts);
    expect(verifyConnectCaseSignature(raw, String(ts), signature, secret)).toBe(true);
    expect(verifyConnectCaseSignature(raw, String(ts), 'a'.repeat(64), secret)).toBe(false);
    expect(verifyConnectCaseSignature(raw, String(ts - 10 * 60000), signature, secret)).toBe(false);
  });
  it('sem segredo não entrega; com segredo aceita e deduplica', async () => {
    expect((await sendCaseToConnect(
      { organizationId: 'org-1', assistantCaseRef: 'case-1' }, {},
    )).delivered).toBe(false);
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ accepted: true, duplicate: true }), { status: 202 },
    ));
    const result = await sendCaseToConnect(
      { organizationId: 'org-1', assistantCaseRef: 'case-1' },
      { secret, fetchImpl: fetchImpl as typeof fetch },
    );
    expect(result).toMatchObject({ delivered: true, duplicate: true });
  });
  it('rotas com flag OFF respondem fallback sem chamar NestAI/Connect', async () => {
    const run = vi.fn(async () => ({ result: {} }));
    const routeDeps = {
      db: {
        collection: () => ({
          doc: () => ({
            get: async () => ({
              exists: true,
              data: () => ({ apps: { musicscale: { plan: 'pro', status: 'active' } } }),
            }),
            collection: () => ({ doc: () => ({}) }),
          }),
        }),
        runTransaction: async () => ({ usedBefore: 0 }),
      },
      auth: {},
      resolveOrganizationAuthorization: async () => ({
        context: { uid: 'leader', isActive: true, systemRole: null },
      }),
      createNestAiClient: () => ({ run }),
      resolveHubTrial: async () => ({ active: false }),
      env: {},
    };
    const capture = () => {
      const out: { status?: number; body?: any } = {};
      const res = {
        status: (code: number) => { out.status = code; return res; },
        json: (body: unknown) => { out.body = body; },
      };
      return { out, res };
    };
    const ai = capture();
    await createAssistantAiRoute(routeDeps as never)(
      { body: { mode: 'interpret', organizationId: 'org-1', text: 'oi' },
        headers: { authorization: 'Bearer x' } } as never, ai.res as never);
    expect(ai.out.body.reason).toBe('nestai_assistant_disabled');
    expect(run).not.toHaveBeenCalled();
    const connect = capture();
    await createAssistantConnectCaseRoute(routeDeps as never)(
      { body: { organizationId: 'org-1', assistantCaseRef: 'case-1', summary: 'ajuda' },
        headers: { authorization: 'Bearer x' } } as never, connect.res as never);
    expect(connect.out.body).toEqual({ delivered: false, reason: 'connect_case_disabled' });
  });
});
