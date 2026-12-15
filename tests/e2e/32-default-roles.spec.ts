import { test, expect } from './helpers/base';
import { loginAsLeaderA, loginAsLeaderB } from './helpers/auth';

test('two managers converge on one default per organization and retain renames', async ({ page, browser }) => {
  test.setTimeout(120000);
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Local demo Firestore required');
  }
  const { default: admin } = await import('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-musicscale' });
  expect(admin.app().options.projectId).toBe('demo-musicscale');
  const db = admin.firestore();
  const second = await browser.newPage({ baseURL: 'http://localhost:3000' });
  try {
    await loginAsLeaderA(page);
    await loginAsLeaderB(second);
    // A competing create must return ALREADY_EXISTS. Check the exact cause
    // and endpoint of each expected conflict, including after the rename.
    const conflicts: Promise<{ url: string; status: string }>[] = [];
    (page as typeof page & { _ignoredPatterns: RegExp[] })._ignoredPatterns.push(/^Failed to load resource: the server responded with a status of 409 \(Conflict\)$/);
    for (const client of [page, second]) client.on('response', response => {
      if (response.status() === 409) conflicts.push(response.json().then(body => ({
        url: response.url(), status: body.error.status,
      })));
    });
    for (const org of ['demoRolesOne', 'demoRolesTwo']) {
      await db.doc('organizations/' + org).set({ status: 'active' });
      for (const uid of ['user_leader_a', 'user_leader_b']) {
        const membership = { uid, userId: uid, organizationId: org, role: 'admin', organizationRole: 'admin', status: 'active' };
        await db.doc('organizations/' + org + '/members/' + uid).set(membership);
        await db.doc('organization_members/' + uid + '_' + org).set(membership);
      }
      const provision = () => page.evaluate(async ({ path, org }) => {
        const { MusicRepository } = await import(path);
        const api = new MusicRepository(org, { uid: 'user_leader_a' });
        return api.provisionDefaultRole({ name: 'Visitante', description: 'Teste', permissions: {
          canManageUsers: false, canManageRoles: false, canManageRepertoire: false,
          canManageScales: false, canViewContent: true, canManageChords: false,
        } }, 'visitor');
      }, { path: '/services/MusicRepository.ts', org });
      const seed = () => second.evaluate(async ({ path, org }) => {
        const { seedDefaultRolesForOrg } = await import(path);
        return seedDefaultRolesForOrg({ uid: 'user_leader_b' }, org);
      }, { path: '/services/firestoreService.ts', org });
      const [visitor, adminId] = await Promise.all([provision(), seed()]);
      expect(adminId).toBe('musicscale-admin-' + org);
      expect(visitor.id).toBe('musicscale-visitor-' + org);
      await db.doc('roles/' + visitor.id).update({ name: 'Convidado' });
      expect((await provision()).name).toBe('Convidado');
      expect(await seed()).toBe(adminId);
      const roles = await db.collection('roles').where('organizationId', '==', org).get();
      expect(roles.size).toBe(6);
      expect(roles.docs.filter(d => d.get('name') === 'Convidado')).toHaveLength(1);
      const audit = await db.collection('audits').where('organizationId', '==', org).get();
      expect(audit.docs.map(d => d.get('targetId')).sort()).toEqual(roles.docs.map(d => d.id).sort());
    }
    expect(conflicts.length).toBeGreaterThanOrEqual(2);
    for (const response of await Promise.all(conflicts)) expect(response).toEqual({
      url: 'http://127.0.0.1:8080/v1/projects/demo-musicscale/databases/(default)/documents:commit',
      status: 'ALREADY_EXISTS',
    });
  } finally {
    await second.close();
  }
});
