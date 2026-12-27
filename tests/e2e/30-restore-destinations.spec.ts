import { test, expect } from './helpers/base';
import { loginAsLeaderA } from './helpers/auth';

for (const local of [false, true]) {
  for (const status of ['draft', 'active'] as const) {
    test(`rejects direct ${local ? 'mixed' : 'global'} ${status} restore without any writes`, async ({ page }) => {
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
      const assertNoWrites = async () => {
        const snapshots = await Promise.all([
          db.collection('songs').where('artist', '==', artist).get(),
          db.collection('globalSongs').where('artist', '==', artist).get(),
          db.collection('audit_logs').where('songTitle', '>=', artist + ' ').where('songTitle', '<', artist + '!').get(),
        ]);
        expect(snapshots.map(s => s.size)).toEqual([0, 0, 0]);
      };
      const attempt = () => page.evaluate(async ({ songs, local, status, path }) => {
        const { restoreBackup } = await import(path);
        const scope = { uid: 'user_leader_a', active: true, organizationId: 'org_a' };
        const backupData = {
          metadata: { version: '1.2', appVersion: '1.0', exportDate: '2026-12-14', totalCollections: 1, organizationId: 'org_a' },
          collections: { songs },
        };
        const before = JSON.stringify(sessionStorage);
        let confirmations = 0;
        let progress = 0;
        let errorMessage = '';
        const runRef = { current: null };
        try {
          await restoreBackup({
            scope, backupData, runRef,
            songResolutions: Object.fromEntries(songs.map(song => [song.id, 'CREATE_NEW'])),
            collectionsToRestore: ['songs'], bindToCurrentOrganization: true,
            importToLocalOrganization: local, saveToGlobalLibrary: true, globalSongStatus: status,
            confirmPlan: () => { confirmations++; return true; },
            onProgress: () => { progress++; },
          });
        } catch (error) {
          errorMessage = (error as Error).message;
        }
        return { errorMessage, confirmations, progress, checkpointUnchanged: before === JSON.stringify(sessionStorage), run: runRef.current };
      }, { songs, local, status, path: '/services/backupService.ts' });

      await profile.update({ systemRole: 'admin' });
      try {
        await loginAsLeaderA(page);
        // A retry or a global-admin role must not bypass the publication boundary.
        for (let i = 0; i < 2; i++) {
          expect(await attempt()).toEqual({
            errorMessage: 'GLOBAL_RESTORE_REQUIRES_CURATION', confirmations: 0,
            progress: 0, checkpointUnchanged: true, run: null,
          });
          await assertNoWrites();
        }
      } finally {
        await profile.update({ systemRole: previous ?? admin.firestore.FieldValue.delete() });
      }
    });
  }
}
