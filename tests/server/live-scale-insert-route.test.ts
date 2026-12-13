import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { createLiveScaleInsertHandler } from '../../services/server/scale/liveScaleInsertRoute';

function fixture() {
  const authorize = vi.fn(async () => ({ context: {
    uid: 'member', isActive: true, isOwner: false, systemRole: null,
    organizationRole: 'member', capabilities: [],
  } }));
  const entitled = vi.fn(async () => true);
  const execute = vi.fn(async (input: any) => ({
    organizationId: input.orgId, musicScaleId: input.musicScaleId, songId: input.payload.songId,
    changed: true, fromCache: false, correlationId: input.correlationId,
  }));
  const handler = createLiveScaleInsertHandler({ db: {}, auth: {}, authorize, entitled, execute });
  const req = { params: { musicScaleId: 'scale-a' }, headers: {
    authorization: 'Bearer token', 'x-organization-id': 'org-a', 'idempotency-key': 'request-1',
  }, body: { songId: 'song-b', placement: 'end' } };
  const res = { set: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const run = () => handler(req as unknown as Request, res as unknown as Response);
  return { authorize, entitled, execute, req, res, run };
}
describe('live scale insertion HTTP boundary', () => {
  it('passes only verified identity and narrow payload to the command', async () => {
    const f = fixture(); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(200);
    expect(f.execute).toHaveBeenCalledWith(expect.objectContaining({
      authUid: 'member', orgId: 'org-a', musicScaleId: 'scale-a', idempotencyKey: 'request-1',
      payload: { songId: 'song-b', placement: 'end' },
    }));
    expect(f.res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  });
  it('does not invoke the command without authentication or with extra patch fields', async () => {
    const f = fixture(); f.req.headers.authorization = ''; await f.run();
    expect(f.res.status).toHaveBeenCalledWith(401);
    f.req.headers.authorization = 'Bearer token';
    Object.assign(f.req.body, { songIds: ['attack'] }); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(400);
    expect(f.execute).not.toHaveBeenCalled();
  });
  it('rejects inactive entitlement and preserves command conflicts', async () => {
    const f = fixture(); f.entitled.mockResolvedValueOnce(false); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(403); expect(f.execute).not.toHaveBeenCalled();
    f.execute.mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 'ANCHOR_CHANGED' }));
    await f.run(); expect(f.res.status).toHaveBeenCalledWith(409);
    expect(f.res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ANCHOR_CHANGED' }));
  });
});
