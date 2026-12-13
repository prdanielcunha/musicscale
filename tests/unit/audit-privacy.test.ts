import { expect, it, vi } from 'vitest';
import { emotionTracker } from '../../services/emotionTelemetry';
import { listOfflineResourcePacks, removeOfflineResourcePack } from '../../services/offline/resourcePackManager';

const { auth, db } = vi.hoisted(() => ({
  auth: { currentUser: { getIdToken: async () => 'synthetic' } },
  db: { transaction: (...args: any[]) => args.at(-1)(), cachedSongs: { bulkGet: vi.fn(), bulkDelete: vi.fn() },
    cachedScales: { toArray: vi.fn(), delete: vi.fn() },
    offlineResourcePacks: { get: vi.fn(), toArray: vi.fn(), delete: vi.fn() } },
}));
vi.mock('../../services/firebase', () => ({ auth }));
vi.mock('../../services/offline/database', () => ({ offlineDB: db }));

it('limits retention and coalesces bursts without transferring arbitrary strings', async () => {
  vi.useFakeTimers();
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  try {
    for (let i = 0; i < 80; i++) emotionTracker.track('toast_success');
    emotionTracker.track('arbitrary' as never);
    expect(emotionTracker.summary().toast_success).toBe(50);
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ event: { type: 'operation', context: 'toast_success' } });
    emotionTracker.track('empty_state_viewed');
    auth.currentUser = { getIdToken: async () => 'other' };
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(emotionTracker.summary().toast_success).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('removes exclusive rows and keeps shared songs, newer copies and other scopes', async () => {
  const scope = { userId: 'u', organizationId: 'o', updatedAt: 8 };
  const pack = { ...scope, id: 'u::o::scale::a', songIds: ['x', 'y', 'z'], scaleIds: ['a'] };
  db.offlineResourcePacks.get.mockResolvedValue(pack);
  db.offlineResourcePacks.toArray.mockResolvedValue([pack, { ...pack, id: 'b', songIds: ['y'], scaleIds: ['b'] }]);
  db.cachedScales.toArray.mockResolvedValue([{ ...scope, entityId: 'a', id: 'a' }, { ...scope, userId: 'other', entityId: 'a', id: 'other' }]);
  db.cachedSongs.bulkGet.mockResolvedValue([{ ...scope, id: 'x' }, { ...scope, id: 'z', updatedAt: 9 }]);
  await removeOfflineResourcePack('u', 'o', 'scale', 'a');
  expect(db.cachedSongs.bulkGet).toHaveBeenCalledWith(['u::o::x', 'u::o::z']);
  expect(db.cachedSongs.bulkDelete).toHaveBeenCalledWith(['x']);
  expect(db.cachedScales.delete.mock.calls).toEqual([['a']]);
  expect(db.offlineResourcePacks.delete).toHaveBeenCalledWith(pack.id);
});

it('expires only old packs in the current scope and keeps shared and refreshed rows', async () => {
  const now = Date.now();
  const day = 86400000;
  const scope = { userId: 'u', organizationId: 'o', updatedAt: now - 15 * day };
  const old = { ...scope, id: 'old', kind: 'scale', songIds: ['solo', 'shared', 'fresh', 'used'], scaleIds: ['a'] };
  const live = { ...old, id: 'live', kind: 'library', songIds: ['shared'], scaleIds: [], updatedAt: now };
  db.offlineResourcePacks.delete.mockClear();
  db.offlineResourcePacks.toArray.mockResolvedValue([old, live,
    { ...old, id: 'different', userId: 'other' }, { ...old, id: 'third', organizationId: 'other' }]);
  db.cachedScales.toArray.mockResolvedValue([
    { ...scope, id: 'a', entityId: 'a' },
    { ...scope, id: 'b', entityId: 'b', updatedAt: now, data: { songs: [{ id: 'used' }] } },
  ]);
  db.cachedSongs.bulkGet.mockResolvedValueOnce([{ ...scope, id: 'solo' }, { ...scope, id: 'fresh', updatedAt: now }])
    .mockResolvedValueOnce([]);
  await listOfflineResourcePacks('u', 'o');
  expect(db.cachedSongs.bulkGet).toHaveBeenCalledWith(['u::o::solo', 'u::o::fresh']);
  expect(db.cachedSongs.bulkDelete).toHaveBeenLastCalledWith(['solo']);
  expect(db.offlineResourcePacks.delete.mock.calls).toEqual([['old']]);
});
