import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

for (const local of [false, true]) {
  test(`reload during ${local ? 'mixed' : 'global'} restore keeps confirmed writes and audit entries`, async ({ page }) => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
      throw new Error('Local demo Firestore required');
    }
    const { default: admin } = await import('firebase-admin');
    if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
    expect(admin.app().options.projectId).toBe('demo-musicscale');
    const db = admin.firestore();
    const profile = db.doc('users/user_leader_a');
    const previous = (await profile.get()).get('systemRole');
    const artist = db.collection('songs').doc().id;
    const songs = Array.from({ length: 101 }, (_, i) => ({ id: 's' + i, title: artist + ' ' + i, artist }));
    const read = async () => {
      const snapshot = await Promise.all(['songs', 'globalSongs'].map(c =>
        db.collection(c).where('artist', '==', artist).get()));
      const audit = await db.collection('audit_logs').where('songTitle', '>=', artist + ' ')
        .where('songTitle', '<', artist + '!').get();
      return [...snapshot, audit];
    };
    const restore = (pause: boolean) => page.evaluate(async ({ songs, local, pause, path }) => {
      const { restoreBackup, analyzeSongsForImport } = await import(path);
      const scope = { uid: 'user_leader_a', active: true, organizationId: 'org_a' };
      const backupData = {
        metadata: { version: '1.2', appVersion: '1.0', exportDate: '2026-12-14', totalCollections: 1, organizationId: 'org_a' },
        collections: { songs },
      };
      const songResolutions: Record<string, string> = {};
      if (local) {
        const analysis = await analyzeSongsForImport(backupData, ['songs'], scope);
        for (const item of analysis.unmatched) songResolutions[item.backupId] = 'CREATE_NEW';
        for (const item of analysis.exactMatches) songResolutions[item.backupId] = item.matchedDbId;
      }
      let applied = 0;
      try {
        await restoreBackup({
          scope, backupData, songResolutions,
          collectionsToRestore: ['songs'], bindToCurrentOrganization: true,
          importToLocalOrganization: local, saveToGlobalLibrary: true, globalSongStatus: 'draft',
          confirmPlan: (counts: { applied?: number }) => { applied = counts.applied ?? 0; return true; },
          onProgress: (_: string, percent: number) => {
            if (pause && percent > 90 && percent < 100) throw new Error('paused');
          },
        });
      } catch (error) {
        if (pause && (error as Error).message === 'paused') return 'paused';
        throw error;
      }
      return applied;
    }, { songs, local, pause, path: '/services/backupService.ts' });

    await profile.update({ systemRole: 'admin' });
    try {
      await loginAsLeaderA(page);
      expect(await restore(true)).toBe('paused');
      const before = await read();
      expect(before.map(s => s.size)).toEqual(local ? [101, 99, 99] : [0, 100, 100]);
      await page.evaluate(async path => (await import(path)).pauseEmulator(), '/tests/e2e/helpers/pauseEmulator.ts');
      await page.reload();
      await page.waitForURL('**/login', { timeout: 20_000 });
      await loginAsLeaderA(page);
      expect(await restore(false)).toBe(local ? 200 : 100);
      const after = await read();
      expect(after.map(s => s.size)).toEqual([local ? 101 : 0, 101, 101]);
      const times = new Map(after.flatMap(s => s.docs.map(d => [d.ref.path, d.updateTime] as const)));
      for (const d of before.flatMap(s => s.docs)) expect(times.get(d.ref.path)?.isEqual(d.updateTime)).toBe(true);
      expect(after[2].docs.map(d => d.get('globalSongId')).sort()).toEqual(after[1].docs.map(d => d.id).sort());
    } finally {
      await profile.update({ systemRole: previous ?? admin.firestore.FieldValue.delete() });
    }
  });
}
