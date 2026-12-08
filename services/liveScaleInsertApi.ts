import { auth } from './firebase';
import type { LiveScaleInsertRequest } from './server/scale/liveScaleInsertPlan';
import type { LiveInsertResult } from './server/scale/liveScaleInsertCommand';

export class LiveScaleInsertApiError extends Error {
  constructor(readonly code: string, readonly status: number, readonly correlationId?: string) {
    super(code);
    this.name = 'LiveScaleInsertApiError';
  }
}

/** Reuse the caller's key for retries; no offline fallback or direct Firestore write. */
export async function saveLiveScaleInsertion(input: {
  organizationId: string; scaleId: string; actorUid: string;
  idempotencyKey: string; request: LiveScaleInsertRequest;
}): Promise<LiveInsertResult> {
  const actor = auth.currentUser;
  if (!actor || actor.uid !== input.actorUid) throw new LiveScaleInsertApiError('SESSION_CHANGED', 401);
  const token = await actor.getIdToken();
  if (auth.currentUser?.uid !== input.actorUid) throw new LiveScaleInsertApiError('SESSION_CHANGED', 401);
  const response = await fetch('/api/v1/music-scales/' + encodeURIComponent(input.scaleId) + '/live-insert', {
    method: 'POST', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'X-Organization-Id': input.organizationId,
      'Idempotency-Key': input.idempotencyKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(input.request),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new LiveScaleInsertApiError(body?.code || body?.error || 'LIVE_INSERT_UNAVAILABLE', response.status, body?.correlationId);
  if (auth.currentUser?.uid !== input.actorUid) throw new LiveScaleInsertApiError('SESSION_CHANGED', 401);
  if (!body || body.organizationId !== input.organizationId || body.musicScaleId !== input.scaleId ||
      body.songId !== input.request.songId || typeof body.changed !== 'boolean' ||
      typeof body.fromCache !== 'boolean' || typeof body.correlationId !== 'string') {
    throw new LiveScaleInsertApiError('INVALID_SERVER_RESPONSE', 502);
  }
  return body as LiveInsertResult;
}
