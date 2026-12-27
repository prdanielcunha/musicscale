import { expect, it, vi } from 'vitest';
import { applyRestore, createRestoreRun, planLocalRestore } from '../../utils/backupRestore';

const data = (count: number) => ({
  metadata: { version: '1.2', organizationId: 'org', appVersion: '1', totalCollections: 1, exportDate: '2026-12-13' },
  collections: { tags: Array.from({ length: count }, (_, i) => ({ id: String(i) })) },
});
it.each([0, 1, 99, 100, 101, 201])('commits %i rows once across retries', async count => {
  const writes = planLocalRestore(data(count), ['tags'], 'org', {}, new Set(), vi.fn());
  const run = createRestoreRun('org', writes);
  const saved: string[] = [];
  const commit = vi.fn(async (rows: typeof writes) => { saved.push(...rows.map(row => row.id)); });
  if (count > 100) {
    commit.mockImplementationOnce(async rows => { saved.push(...rows.map(row => row.id)); })
      .mockRejectedValueOnce(new Error('offline'));
    await expect(applyRestore(run, commit)).rejects.toThrow('offline');
    expect(run.applied).toBe(100);
    expect(run.failed).toBe(Math.min(100, count - 100));
  }
  await applyRestore(run, commit);
  await applyRestore(run, commit);
  expect(saved).toEqual(writes.map(w => w.id));
  expect(run.failed).toBe(0);
});
it('plans a fresh destination for every related record without changing the input', () => {
  const collections = {
    songs: [{ id: 's', title: 'Sample' }], lyrics: [{ id: 's', lyrics: 'L' }], chords: [{ id: 's', chords: 'C' }],
    scales: [{ id: 'a', songIds: ['s'], songSettings: { s: { key: 'D' } },
      medleys: [{ anchorSongId: 's', steps: [{ songId: 's' }] }] }],
  };
  const plan = (id: string) => planLocalRestore({ ...data(0), collections }, Object.keys(collections).reverse(),
    'org', { s: 'CREATE_NEW' }, new Set(['s']), () => id);
  expect(() => plan('s')).toThrow();
  const writes = plan('new');
  expect(writes.map(w => w.id)).toEqual(['new', 'new', 'new', 'a']);
  expect(writes[3].fields).toMatchObject({ songIds: ['new'], songSettings: { new: { key: 'D' } },
    medleys: [{ anchorSongId: 'new', steps: [{ songId: 'new' }] }] });
  expect(collections.scales[0].songIds).toEqual(['s']);
});
it.each(['', 'bad/id', '..', '0'])('rejects invalid or duplicate IDs before committing %s', id => {
  const backup = data(101);
  backup.collections.tags[100].id = id;
  expect(() => planLocalRestore(backup, ['tags'], 'org', {}, new Set(), vi.fn())).toThrow();
});

it('restores musical content without forging or overwriting the global baseline',()=>{
 const backup={...data(0),collections:{songs:[{id:'s',title:'Restored',originGlobalSongId:'g',originGlobalRevision:2,originGlobalSnapshotDigest:'x'}]}};
 const [write]=planLocalRestore(backup,['songs'],'org',{s:'CREATE_NEW'},new Set(),()=> 'new');
 expect(write.fields).toEqual({title:'Restored',organizationId:'org'});
 expect(backup.collections.songs[0].originGlobalSongId).toBe('g');
});
