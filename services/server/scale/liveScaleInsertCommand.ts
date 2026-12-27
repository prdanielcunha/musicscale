import { prepareScaleReaderRevisionPins } from './scaleReaderRevision.js';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import type { Scale, Song } from '../../../types.js';
import { IdempotencyService } from '../bandScale/idempotencyService.js';
import { parseLiveScaleInsertRequest, planLiveScaleInsert } from './liveScaleInsertPlan.js';
import { readLiveInsertActor, liveInsertPolicyRef, LIVE_INSERT_RECEIPTS, LIVE_INSERT_AUDIT } from './liveScaleInsertPolicy.js';

export const LIVE_INSERT_PERMISSION = 'musicscale.live.insertSong';

class LiveInsertCommandError extends Error {
  constructor(readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'IDEMPOTENCY_CONFLICT' | 'INVALID_REQUEST') {
    super(code);
    this.name = 'LiveInsertCommandError';
  }
}

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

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
  const policyRef = liveInsertPolicyRef(db, orgId);
  const receiptRef = db.collection(LIVE_INSERT_RECEIPTS).doc(receiptId);
  const scaleRef = db.collection('scales').doc(musicScaleId);
  const songRef = db.collection('songs').doc(request.songId);

  return db.runTransaction(async transaction => {
    const [actor, scaleSnap, policySnap] = await Promise.all([
      readLiveInsertActor(db, transaction, orgId, authUid),
      transaction.get(scaleRef), transaction.get(policyRef),
    ]);
    if (!actor) throw new LiveInsertCommandError('FORBIDDEN');
    if (!scaleSnap.exists) throw new LiveInsertCommandError('NOT_FOUND');
    const scale = scaleSnap.data() as Scale;
    if (scale.organizationId !== orgId) throw new LiveInsertCommandError('FORBIDDEN');
    const { user, member, role, manages } = actor;
    const allowAssigned = policySnap.data()?.organizationId === orgId &&
      policySnap.data()?.allowAssignedMusicians === true;
    const delegated = role === 'member' &&
      (member.permissions?.[LIVE_INSERT_PERMISSION] === true || allowAssigned) &&
      Array.isArray(scale.eventAssignments) && scale.eventAssignments.some(assignment =>
        assignment.active === true && assignment.userId === authUid &&
        ['musical_instrument', 'vocal', 'leadership'].includes(assignment.functionCategory));
    if (!manages && !delegated) throw new LiveInsertCommandError('FORBIDDEN');

    const receiptSnap = await transaction.get(receiptRef);
    const receipt = receiptSnap.data();
    if (receiptSnap.exists) {
      if (!receipt || receipt.commandType !== 'musicScale.liveInsert' || receipt.organizationId !== orgId ||
          receipt.authenticatedUserId !== authUid || receipt.entityId !== musicScaleId ||
          receipt.requestFingerprint !== fingerprint || !receipt.result) {
        throw new LiveInsertCommandError('IDEMPOTENCY_CONFLICT');
      }
      if (scale.status !== 'published' || !scale.songIds?.includes(request.songId)) throw new LiveInsertCommandError('IDEMPOTENCY_CONFLICT');
      return { ...receipt.result, correlationId, fromCache: true } as LiveInsertResult;
    }
    const songSnap = await transaction.get(songRef);
    if (!songSnap.exists) throw new LiveInsertCommandError('NOT_FOUND');
    const song = { ...songSnap.data(), id: songSnap.id } as Song;
    const planned = planLiveScaleInsert(orgId, scale, song, request);
    if (planned.changed) {
      const pinPlan=await prepareScaleReaderRevisionPins(db,transaction,orgId,scale,planned.songIds,FieldValue.serverTimestamp());
      pinPlan?.write();
      transaction.update(scaleRef, {
        songIds: planned.songIds,
        ...(pinPlan ? {readerRevisionIds:pinPlan.readerRevisionIds} : {}),
        updatedAt: FieldValue.serverTimestamp(),
        lastModifiedAt: FieldValue.serverTimestamp(),
        lastModifiedBy: { uid: authUid, displayName: user.displayName || user.name || null, photoURL: user.photoURL || null },
      });
      transaction.set(db.collection(LIVE_INSERT_AUDIT).doc(), {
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
    transaction.set(receiptRef, {
      commandType: 'musicScale.liveInsert', organizationId: orgId, authenticatedUserId: authUid,
      entityId: musicScaleId, requestFingerprint: fingerprint, correlationId, result,
      completedAt: FieldValue.serverTimestamp(),
    });
    return result;
  });
}
