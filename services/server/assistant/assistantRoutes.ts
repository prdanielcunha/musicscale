/**
 * Beta.7 — rotas HTTP do assistente: NestAI (Pro) + caso Connect direto.
 * Flags default OFF; ligar é passo de ambiente (Cloud Run), sem segredo novo
 * para o NestAI (token curto do Hub, FREE_ONLY) e com segredo próprio só
 * para o Connect. Fallback determinístico/WhatsApp sempre preservado.
 */
import {
  ASSISTANT_BUCKET, ASSISTANT_MONTHLY_CAP, handleAssistantAi, quotaDocId,
} from './assistantAi.js';
import { sendCaseToConnect } from './connectCase.js';

type Req = {
  body?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
};
type Res = { status: (code: number) => Res; json: (body: unknown) => void };

export interface AssistantRouteDeps {
  db: any;
  auth: any;
  resolveOrganizationAuthorization: (
    authHeader: string | undefined, organizationId: string, db: any, auth: any,
  ) => Promise<{ statusCode?: number; context?: { uid: string; isActive: boolean; systemRole: string | null } }>;
  createNestAiClient: (input: {
    req: Req; organizationId: string; locale?: unknown;
    reserveTrialAi?: (organizationId: string) => Promise<void>;
  }) => { run: (request: { task: string; input: Record<string, unknown> }) =>
    Promise<{ result: unknown }> };
  resolveHubTrial: (input: { db: any; organizationId: string; enabled: boolean }) =>
    Promise<{ active: boolean }>;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

async function resolveEntitlement(deps: AssistantRouteDeps, req: Req, organizationId: string) {
  const authorization = req.headers?.authorization;
  const authResult = await deps.resolveOrganizationAuthorization(
    typeof authorization === 'string' ? authorization : undefined,
    organizationId, deps.db, deps.auth,
  );
  if (!authResult.context?.isActive) {
    return { member: false, uid: authResult.context?.uid || '' };
  }
  const uid = authResult.context.uid;
  if (authResult.context.systemRole) {
    return { member: true, uid, plan: 'pro', status: 'active' };
  }
  const orgSnap = await deps.db.collection('organizations').doc(organizationId).get();
  const orgData = orgSnap.exists ? orgSnap.data() : {};
  let plan = String(orgData?.apps?.musicscale?.plan || orgData?.plan || 'starter')
    .toLowerCase().trim();
  let status = String(orgData?.apps?.musicscale?.status || '').toLowerCase().trim();
  if (status !== 'active' && status !== 'trialing') {
    const subSnap = await deps.db.collection('subscriptions').doc(organizationId).get();
    if (subSnap.exists) {
      const sub = subSnap.data() || {};
      const subStatus = String(sub.status || '').toLowerCase().trim();
      if (subStatus === 'active' || subStatus === 'trialing') {
        status = subStatus;
        if (sub.plan) plan = String(sub.plan).toLowerCase().trim();
      }
    }
  }
  // Trial interno do Hub: Pro trial com o mesmo teto do balde assistant.
  if (orgData?.apps?.musicscale?.trialSource === 'hub_internal_trial'
    && status !== 'active') {
    const trial = await deps.resolveHubTrial({
      db: deps.db, organizationId, enabled: true,
    }).catch(() => ({ active: false }));
    if (trial.active) { plan = 'pro'; status = 'trialing'; }
    else if (status === 'trialing') { status = 'expired'; }
  }
  return { member: true, uid, plan, status };
}

async function reserveAssistantQuota(deps: AssistantRouteDeps, organizationId: string) {
  const ref = deps.db.collection('organizations').doc(organizationId)
    .collection('assistantAiUsage').doc(quotaDocId());
  return deps.db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    const usedBefore = snap.exists ? Number(snap.data()?.used || 0) : 0;
    if (usedBefore < ASSISTANT_MONTHLY_CAP) {
      tx.set(ref, {
        bucket: ASSISTANT_BUCKET, used: usedBefore + 1,
        cap: ASSISTANT_MONTHLY_CAP, updatedAt: new Date().toISOString(),
      }, { merge: true });
    }
    return { usedBefore };
  });
}

export function createAssistantAiRoute(deps: AssistantRouteDeps) {
  const env = deps.env ?? process.env;
  return async (req: Req, res: Res) => {
    let entitlement: Awaited<ReturnType<typeof resolveEntitlement>> | null = null;
    const result = await handleAssistantAi(req, {
      enabled: env.MUSICSCALE_ASSISTANT_NESTAI_ENABLED === 'true',
      verifyAuth: async () => {
        const organizationId = String(req.body?.organizationId || '');
        entitlement = await resolveEntitlement(deps, req, organizationId);
        if (!entitlement.uid) throw new Error('AUTH_REQUIRED');
        return { uid: entitlement.uid };
      },
      resolveEntitlement: async () => entitlement || { member: false },
      reserveQuota: (organizationId) => reserveAssistantQuota(deps, organizationId),
      runNestAi: async ({ task, input }) => {
        const organizationId = String(req.body?.organizationId || '');
        // Balde assistant (100/mês) é o limite do trial nesta rota: não
        // consome o teto vitalício compartilhado de 10 (risco R2 resolvido).
        const client = deps.createNestAiClient({
          req, organizationId, locale: req.body?.locale,
          reserveTrialAi: async () => undefined,
        });
        const response = await client.run({ task, input });
        return response.result;
      },
    }).catch(() => ({
      status: 200,
      body: { intent: 'unknown', confidence: 0, slots: {}, clarifyingQuestion: null,
        requiresConfirmation: true, source: 'deterministic',
        reason: 'nestai_unavailable_soft_fallback' },
    }));
    return res.status(result.status).json(result.body);
  };
}

export function createAssistantConnectCaseRoute(deps: AssistantRouteDeps) {
  const env = deps.env ?? process.env;
  return async (req: Req, res: Res) => {
    const body = req.body || {};
    const organizationId = String(body.organizationId || '');
    if (!organizationId || organizationId.includes('/')) {
      return res.status(400).json({ code: 'INVALID_ASSISTANT_REQUEST' });
    }
    const entitlement = await resolveEntitlement(deps, req, organizationId)
      .catch(() => ({ member: false, uid: '' }));
    if (!entitlement.uid) return res.status(401).json({ code: 'AUTH_REQUIRED' });
    if (!entitlement.member) return res.status(403).json({ code: 'NOT_ORGANIZATION_MEMBER' });
    if (env.MUSICSCALE_ASSISTANT_CONNECT_CASE_ENABLED !== 'true') {
      return res.status(200).json({ delivered: false, reason: 'connect_case_disabled' });
    }
    try {
      const result = await sendCaseToConnect({
        organizationId,
        assistantCaseRef: String(body.assistantCaseRef || ''),
        actorUid: entitlement.uid,
        locale: typeof body.locale === 'string' ? body.locale : undefined,
        route: typeof body.route === 'string' ? body.route : undefined,
        selectedProblem: typeof body.selectedProblem === 'string' ? body.selectedProblem : undefined,
        diagnosisCode: typeof body.diagnosisCode === 'string' ? body.diagnosisCode : undefined,
        attempted: Array.isArray(body.attempted) ? body.attempted.map(String) : undefined,
        summary: typeof body.summary === 'string' ? body.summary : undefined,
      }, {
        secret: env.MUSICSCALE_CONNECT_SUPPORT_CASE_SECRET,
        fetchImpl: deps.fetchImpl,
      });
      return res.status(200).json(result);
    } catch {
      return res.status(200).json({ delivered: false, reason: 'connect_case_invalid' });
    }
  };
}
