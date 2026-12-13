import { webcrypto } from 'node:crypto';
import { expect, it, vi, beforeEach } from 'vitest';
import { restoreBackup, type RestoreOptions } from '../../services/backupService';

const state = vi.hoisted(() => ({
  commit: vi.fn(), set: vi.fn(), next: 0, uid: 'actor', global: vi.fn(), local: [] as { id: string }[],
}));
vi.mock('../../services/firebase', () => ({
  auth: { get currentUser() { return { uid: state.uid }; } }, db: {},
}));
vi.mock('../../services/firestoreService', () => ({
  getUserProfileData: async () => ({ organizationId: 'org', systemRole: 'admin' }),
}));
vi.mock('../../lib/firestore-utils', () => ({ createOrgQuery: () => 'local' }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => name,
  doc: (_db: unknown, name?: string, id?: string) => ({ name, id: id ?? 'new' + state.next++ }),
  writeBatch: () => state,
  getDocs: async (ref: string) => ref === 'local' ? { docs: state.local } : state.global(),
  serverTimestamp: () => 0,
}));

function options(count = 1): RestoreOptions {
  const songs = Array.from({ length: count }, (_, i) => ({ id: 's' + i, title: 'Song ' + i, artist: 'Artist' }));
  return {
    scope: { active: true, uid: "actor", organizationId: "org" },
    backupData: { metadata: { version: '1.2', exportDate: '2026-12-13', appVersion: '1', totalCollections: 1 }, collections: { songs } },
    collectionsToRestore: ['songs'], bindToCurrentOrganization: true, onProgress: vi.fn(),
    songResolutions: Object.fromEntries(songs.map(s => [s.id, 'CREATE_NEW'])),
    saveToGlobalLibrary: true, confirmPlan: vi.fn(() => true), runRef: { current: null },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('crypto', webcrypto);
  sessionStorage.clear();
  state.local = [];
  state.uid = 'actor';
  state.global.mockResolvedValue([]);
});

it('never commits a local prefix when global analysis fails or confirmation is denied', async () => {
  const input = options();
  state.global.mockRejectedValueOnce(new Error('offline'));
  await expect(restoreBackup(input)).rejects.toThrow('offline');
  input.confirmPlan = () => false;
  await expect(restoreBackup(input)).rejects.toThrow('RESTORE_CANCELLED');
  expect(state.commit).not.toHaveBeenCalled();
});

it('resumes a mixed run with stable creation and audit IDs, rejecting a changed account', async () => {
  const input = options(51);
  state.commit.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
  await expect(restoreBackup(input)).rejects.toThrow('offline');
  expect(input.confirmPlan).toHaveBeenCalledWith({ local: 51, global: 51, skipped: 0 });
  expect(input.runRef?.current).toMatchObject({ applied: 100, failed: 2 });
  const failed = state.set.mock.calls.slice(-4);
  state.uid = 'other';
  await expect(restoreBackup(input)).rejects.toThrow('INVALID_DESTINATION');
  state.uid = 'actor';
  await restoreBackup(input);
  expect(state.set.mock.calls.slice(-4)).toEqual(failed);
  expect(state.commit).toHaveBeenCalledTimes(3);
});

it('preserves unrelated global fields on a lyrics-only merge', async () => {
  const input = options();
  input.importToLocalOrganization = false;
  input.collectionsToRestore = ['lyrics'];
  input.backupData.collections.lyrics = [{ id: 's0', title: 'Song', artist: 'Artist', lyrics: 'Text' }];
  state.global.mockResolvedValue([{ id: 'old', data: () => ({
    title: 'Song', artist: 'Artist', normalizedTitle: 'song', normalizedArtist: 'artist', chords: 'C',
  }) }]);
  await restoreBackup(input);
  const [ref, patch] = state.set.mock.calls[0];
  expect(ref.id).toBe('old');
  expect(patch.lyrics).toBe('Text');
  for (const key of ['chords', 'key', 'status', 'createdBy', 'importCount']) expect(patch).not.toHaveProperty(key);
});

it('stops before a subsequent batch if the Hub scope changes', async () => {
  const input = options(101);
  input.saveToGlobalLibrary = false;
  state.commit.mockImplementationOnce(async () => { input.scope.active = false; });
  await expect(restoreBackup(input)).rejects.toThrow('INVALID_DESTINATION');
  expect(state.commit).toHaveBeenCalledTimes(1);
  expect(input.runRef?.current?.applied).toBe(100);
});

it.each(['local', 'global', 'mixed'])('rebuilds the %s plan after reload with stable IDs and new consent', async mode => {
  const input = options(mode === 'mixed' ? 51 : 201);
  input.importToLocalOrganization = mode !== 'global';
  input.saveToGlobalLibrary = mode !== 'local';
  state.commit.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
  await expect(restoreBackup(input)).rejects.toThrow('offline');
  const original = input.runRef!.current!;
  expect(original.applied).toBe(100);
  expect(sessionStorage.length).toBe(1);
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Song |Artist|actor|org|s0|2026-12-13/);
  const global: unknown[] = [];
  const after = { ...input, runRef: { current: null } };
  original.writes.slice(0, 100).forEach((w, i) => {
    if (w.collection === 'songs') {
      state.local.push({ id: w.id });
      after.songResolutions!['s' + i] = w.id;
    } else {
      global.push({ id: w.id, data: () => w.fields });
    }
  });
  state.global.mockResolvedValue(global);
  state.set.mockClear();
  await expect(restoreBackup({ ...after, confirmPlan: () => false })).rejects.toThrow('RESTORE_CANCELLED');
  expect(state.set).not.toHaveBeenCalled();
  await restoreBackup(after);
  expect(input.confirmPlan).toHaveBeenLastCalledWith(expect.objectContaining({ applied: 100 }));
  const refs = state.set.mock.calls.map(([ref]) => ref.id);
  expect(refs).toEqual(original.writes.slice(100).flatMap(w => w.audit ? [w.id, w.audit.id] : [w.id]));
  expect(sessionStorage.length).toBe(0);
});

it('rejects changed mappings and damaged counters without writing anything', async () => {
  const input = options(101);
  input.saveToGlobalLibrary = false;
  state.commit.mockRejectedValueOnce(new Error('offline'));
  await expect(restoreBackup(input)).rejects.toThrow('offline');
  input.runRef!.current = null;
  state.local.push({ id: 'manual' });
  input.songResolutions!.s0 = 'manual';
  await expect(restoreBackup(input)).rejects.toThrow('RESTORE_CONFLICT');
  const key = sessionStorage.key(0)!;
  sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key)!), applied: 100 }));
  await expect(restoreBackup(input)).rejects.toThrow('RESTORE_CONFLICT');
  expect(state.commit).toHaveBeenCalledTimes(1);
});

it('does not resume in memory with another file with the same export date', async () => {
  const input = options();
  state.commit.mockRejectedValueOnce(new Error('offline'));
  await expect(restoreBackup(input)).rejects.toThrow('offline');
  input.backupData.collections.songs[0].title = 'Different';
  await expect(restoreBackup(input)).rejects.toThrow('INVALID_DESTINATION');
  expect(state.commit).toHaveBeenCalledTimes(1);
});
