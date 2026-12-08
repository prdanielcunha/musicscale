import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import type { Scale, Song } from '../../../types.js';
import { normalizeOrganizationRole } from '../../../utils/rbac.js';
import { IdempotencyService } from '../bandScale/idempotencyService.js';
import { parseLiveScaleInsertRequest, planLiveScaleInsert } from './liveScaleInsertPlan.js';

export const LIVE_INSERT_PERMISSION = 'musicscale.live.insertSong';

class LiveInsertCommandError extends Error {
  constructor(readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'IDEMPOTENCY_CONFLICT' | 'INVALID_REQUEST') {
    super(code);
    this.name = 'LiveInsertCommandError';
  }
}

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const blocked = (record: Record<string, unknown>) =>
  record.disabled === true || record.removed === true || record.archived === true ||
  ['disabled', 'suspended', 'archived', 'removed', 'inactive', 'cancelled'].includes(String(record.status || '').trim().toLowerCase());

export interface LiveInsertResult {
  organizationId: string;
  musicScaleId: string;
  songId: string;
  changed: boolean;
  fromCache: boolean;
  correlationId: string;
}

/**
 * Internal command only. The caller must authenticate the actor, verify product
 * entitlement and reject support/impersonation sessions before invoking this.
 * Canonical local authority is checked again in the same transaction as the write.
 * No generic update permission, legacy user-role fallback or global bypass.
 */
export async function insertLiveScaleSong(params: {
  authUid: string; orgId: string; musicScaleId: string;
  idempotencyKey: string; payload: unknown; correlationId: string;
}): Promise<LiveInsertResult> {
  const { authUid, orgId, musicScaleId, idempotencyKey, correlationId } = params;
  if (!validId(authUid) || !validId(orgId) || !validId(musicScaleId) ||
      typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 128) {
    throw new LiveInsertCommandError('INVALID_REQUEST');
  }
  const request = parseLiveScaleInsertRequest(params.payload);
  const db = getFirestore();
  const fingerprint = IdempotencyService.getRequestFingerprint(request);
  const receiptId = IdempotencyService.getReceiptId(orgId, 'musicScale.liveInsert:' + idempotencyKey);
  const orgRef = db.collection('organizations').doc(orgId);
  const userRef = db.collection('users').doc(authUid);
  const memberRef = orgRef.collection('members').doc(authUid);
  const scaleRef = db.collection('scales').doc(musicScaleId);
  const songRef = db.collection('songs').doc(request.songId);

  return db.runTransaction(async transaction => {
    const [orgSnap, userSnap, memberSnap, scaleSnap] = await Promise.all([
      transaction.get(orgRef), transaction.get(userRef), transaction.get(memberRef), transaction.get(scaleRef),
    ]);
    if (!orgSnap.exists || !userSnap.exists) throw new LiveInsertCommandError('FORBIDDEN');
    const org = orgSnap.data() || {};
    const user = userSnap.data() || {};
    const member = memberSnap.data() || {};
    if (blocked(org) || blocked(user) ||
        [user.systemRole, user.ecosystemRole, user.globalRole].some(role => String(role || '').trim().toLowerCase() === 'ecosystem_support')) {
      throw new LiveInsertCommandError('FORBIDDEN');
    }
    const owner = [org.ownerUid, org.ownerUserId, org.ownerId].includes(authUid);
    const activeMember = memberSnap.exists && !blocked(member) &&
      ['active', 'ativo'].includes(String(member.status || '').trim().toLowerCase()) &&
      (!member.organizationId || member.organizationId === orgId) &&
      (!member.uid || member.uid === authUid) && (!member.userId || member.userId === authUid);
    if (!owner && !activeMember) throw new LiveInsertCommandError('FORBIDDEN');
    if (memberSnap.exists && !activeMember) throw new LiveInsertCommandError('FORBIDDEN');
    if (!scaleSnap.exists) throw new LiveInsertCommandError('NOT_FOUND');
    const scale = scaleSnap.data() as Scale;
    if (scale.organizationId !== orgId) throw new LiveInsertCommandError('FORBIDDEN');
    const role = normalizeOrganizationRole(member.organizationRole || member.role);
    let manages = owner || ['owner', 'admin', 'leader'].includes(role);
    // Preserve canonical MusicScale leadership when the Hub role is member.
    if (!manages && activeMember && role === 'member') {
      const projection = await transaction.get(orgRef.collection('musicscale_members').doc(authUid));
      const profile = projection.data() || {};
      const roleId = profile.roleId || profile.internalRoleId || member.roleId || member.internalRoleId;
      if (validId(roleId)) {
        const roleSnap = await transaction.get(db.collection('roles').doc(roleId));
        const roleData = roleSnap.data() || {};
        manages = roleSnap.exists && roleData.organizationId === orgId &&
          normalizeOrganizationRole(roleData.name) === 'leader' && roleData.permissions?.canManageScales === true;
      }
    }
    // Explicit, tenant-scoped opt-in is read from the server-owned Hub
    // membership; an active musical assignment is required as well.
    const delegated = activeMember && role === 'member' &&
      member.permissions?.[LIVE_INSERT_PERMISSION] === true &&
      Array.isArray(scale.eventAssignments) && scale.eventAssignments.some(assignment =>
        assignment.active === true && assignment.userId === authUid &&
        ['musical_instrument', 'vocal', 'leadership'].includes(assignment.functionCategory));
    if (!manages && !delegated) throw new LiveInsertCommandError('FORBIDDEN');

    const receipt = await IdempotencyService.getReceiptInTransaction<LiveInsertResult>(transaction, orgId, receiptId);
    if (receipt) {
      if (receipt.commandType !== 'musicScale.liveInsert' || receipt.authenticatedUserId !== authUid ||
          receipt.entityId !== musicScaleId || receipt.requestFingerprint !== fingerprint) {
        throw new LiveInsertCommandError('IDEMPOTENCY_CONFLICT');
      }
      return { ...receipt.result, correlationId, fromCache: true };
    }
    const songSnap = await transaction.get(songRef);
    if (!songSnap.exists) throw new LiveInsertCommandError('NOT_FOUND');
    const song = { ...songSnap.data(), id: songSnap.id } as Song;
    const planned = planLiveScaleInsert(orgId, scale, song, request);
    if (planned.changed) {
      transaction.update(scaleRef, {
        songIds: planned.songIds,
        updatedAt: FieldValue.serverTimestamp(),
        lastModifiedAt: FieldValue.serverTimestamp(),
        lastModifiedBy: { uid: authUid, displayName: user.displayName || user.name || null, photoURL: user.photoURL || null },
      });
      transaction.set(orgRef.collection('audit_logs').doc(), {
        action: 'musicScale.liveInsert', entityType: 'scale', entityId: musicScaleId,
        organizationId: orgId, userId: authUid, songId: request.songId,
        placement: request.placement, correlationId, createdAt: FieldValue.serverTimestamp(),
      });
      if (typeof scale.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(scale.date) &&
          (!song.lastScheduledAt || scale.date > song.lastScheduledAt)) {
        transaction.update(songRef, { lastScheduledAt: scale.date });
      }
    }
    const result: LiveInsertResult = { organizationId: orgId, musicScaleId, songId: request.songId,
      changed: planned.changed, fromCache: false, correlationId };
    IdempotencyService.writeReceiptInTransaction(transaction, orgId, receiptId, {
      commandType: 'musicScale.liveInsert', organizationId: orgId, authenticatedUserId: authUid,
      entityId: musicScaleId, requestFingerprint: fingerprint, correlationId, result,
    });
    return result;
  });
}
