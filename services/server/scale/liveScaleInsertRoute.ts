import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { resolveOrganizationAuthorization } from '../organizationAuthorization.js';
import { canUseHubTrialMusicWorkspace } from '../hubTrialWorkspaceGuard.js';
import { resolvePaidMusicScaleContract } from '../musicScalePaidContract.js';
import { organizationHasEcosystemAccess } from '../ecosystemEntitlements.js';
import { insertLiveScaleSong } from './liveScaleInsertCommand.js';
import { parseLiveScaleInsertRequest } from './liveScaleInsertPlan.js';
import { logger } from '../../../lib/logger.js';
import { accessLiveInsertPolicy } from './liveScaleInsertPolicy.js';

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const active = (value: unknown) => ['active', 'trialing'].includes(String(value || '').trim().toLowerCase());
const errorStatus: Readonly<Record<string, number>> = {
  INVALID_REQUEST: 400, FORBIDDEN: 403, TENANT_MISMATCH: 403,
  NOT_FOUND: 404, IDEMPOTENCY_CONFLICT: 409, SCALE_NOT_PUBLISHED: 409,
  SONG_UNAVAILABLE: 409, ANCHOR_CHANGED: 409, INVALID_SETLIST: 409,
};

/** Reuse canonical tenant benefits and trial validation; no entitlement from actor role. */
export async function canUseLiveInsertion(db: any, organizationId: string): Promise<boolean> {
  const orgSnap = await db.collection('organizations').doc(organizationId).get();
  if (!orgSnap.exists) return false;
  const org = orgSnap.data() || {};
  if (org.disabled === true || org.archived === true ||
      ['inactive', 'disabled', 'suspended', 'archived'].includes(String(org.status || '').trim().toLowerCase())) return false;
  if (org.apps?.musicscale?.trialSource === 'hub_internal_trial') {
    return (await canUseHubTrialMusicWorkspace({ db, organizationId })).ok;
  }
  if (active(org.apps?.musicscale?.status)) return true;
  const subscription = await db.collection('subscriptions').doc(organizationId).get();
  if (resolvePaidMusicScaleContract(subscription.data()).valid) return true;
  // Retain the existing legacy MusicScale workspace contract only when no
  // explicitly different product is identified. Never use another app's grant.
  const legacy = subscription.data();
  if (legacy && !legacy.apps && (!legacy.app || legacy.app === 'musicscale') && active(legacy.status)) return true;
  return organizationHasEcosystemAccess(db, organizationId, org);
}

type Dependencies = {
  db: any; auth: any;
  authorize?: typeof resolveOrganizationAuthorization;
  entitled?: typeof canUseLiveInsertion;
  execute?: typeof insertLiveScaleSong;
};

export function createLiveScaleInsertHandler(deps: Dependencies) {
  return async (req: Request, res: Response) => {
    const correlationId = randomUUID();
    res.set('Cache-Control', 'private, no-store');
    const reject = (status: number, code: string) => res.status(status).json({ error: code, code, correlationId });
    try {
      const bearer = req.headers.authorization;
      if (typeof bearer !== 'string' || !/^Bearer\s+\S+$/.test(bearer)) return reject(401, 'UNAUTHORIZED');
      const orgId = req.headers['x-organization-id'];
      const idempotencyKey = req.headers['idempotency-key'];
      const musicScaleId = req.params.musicScaleId;
      if (!validId(orgId) || !validId(musicScaleId) || !validId(idempotencyKey)) return reject(400, 'INVALID_REQUEST');
      const payload = parseLiveScaleInsertRequest(req.body);
      const decision = await (deps.authorize || resolveOrganizationAuthorization)(bearer, orgId, deps.db, deps.auth);
      if (!decision.context || decision.error) return reject(decision.statusCode || 403, decision.error || 'FORBIDDEN');
      if (!decision.context.isActive) return reject(403, 'FORBIDDEN');
      if (!(await (deps.entitled || canUseLiveInsertion)(deps.db, orgId))) return reject(403, 'MUSICSCALE_INACTIVE');
      // The command re-reads actual local membership, role and assignment
      // inside the transaction. The HTTP actor cannot supply any of them.
      const result = await (deps.execute || insertLiveScaleSong)({
        authUid: decision.context.uid, orgId, musicScaleId, idempotencyKey, payload, correlationId,
      });
      return res.status(200).json(result);
    } catch (error) {
      const code = String((error as { code?: string })?.code || '');
      if (Object.prototype.hasOwnProperty.call(errorStatus, code)) return reject(errorStatus[code], code);
      logger.error('[LiveScaleInsert] command failed', { correlationId, error });
      return reject(503, 'LIVE_INSERT_UNAVAILABLE');
    }
  };
}

/** Read or set the tenant's dedicated opt-in; authorization is transactional. */
export function createLiveScaleInsertPolicyHandler(deps: Dependencies) {
  return async (req: Request, res: Response) => {
    const correlationId = randomUUID();
    res.set('Cache-Control', 'private, no-store');
    const reject = (status: number, code: string) => res.status(status).json({ error: code, code, correlationId });
    try {
      const bearer = req.headers.authorization;
      const orgId = req.headers['x-organization-id'];
      if (typeof bearer !== 'string' || !/^Bearer\s+\S+$/.test(bearer)) return reject(401, 'UNAUTHORIZED');
      if (!validId(orgId)) return reject(400, 'INVALID_REQUEST');
      let enabled: boolean | undefined;
      if (req.method === 'PUT') {
        if (!req.body || typeof req.body.allowAssignedMusicians !== 'boolean' ||
            Object.keys(req.body).length !== 1) return reject(400, 'INVALID_REQUEST');
        enabled = req.body.allowAssignedMusicians;
      } else if (req.method !== 'GET') return reject(405, 'METHOD_NOT_ALLOWED');
      const decision = await (deps.authorize || resolveOrganizationAuthorization)(bearer, orgId, deps.db, deps.auth);
      if (!decision.context || decision.error || !decision.context.isActive)
        return reject(decision.statusCode || 403, decision.error || 'FORBIDDEN');
      if (!(await (deps.entitled || canUseLiveInsertion)(deps.db, orgId))) return reject(403, 'MUSICSCALE_INACTIVE');
      const result = await accessLiveInsertPolicy(deps.db, {
        organizationId: orgId, uid: decision.context.uid, allowAssignedMusicians: enabled,
      });
      return res.status(200).json(result);
    } catch (error) {
      if ((error as { code?: string })?.code === 'FORBIDDEN') return reject(403, 'FORBIDDEN');
      logger.error('[LiveScaleInsert] policy request failed', { correlationId, error });
      return reject(503, 'LIVE_INSERT_UNAVAILABLE');
    }
  };
}
