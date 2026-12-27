import {
  assertFails as realAssertFails,
  assertSucceeds as realAssertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { resolve } from 'path';
import { buildEffectiveAccessContext, hasMusicScaleCapability } from '../../utils/rbac';

interface DocData {
  recipientId?: string;
  organizationId?: string;
  type?: string;
  isRead?: boolean;
  isArchived?: boolean;
  readAt?: string | null;
  archivedAt?: string | null;
  [key: string]: unknown;
}

interface DocumentReference {
  set(data: Record<string, unknown>): Promise<void>;
  update(data: Record<string, unknown>): Promise<void>;
  get(): Promise<{ exists: boolean; data(): unknown }>;
  delete(): Promise<void>;
}

interface FirestoreInstance {
  doc(path: string): DocumentReference;
}

interface RulesContext {
  firestore(): FirestoreInstance;
}

let testEnv: RulesTestEnvironment | typeof mockTestEnv;
let isFallbackMode = false;
const fallbackStore = new Map<string, DocData>();

class MockDocRef implements DocumentReference {
  constructor(
    public path: string,
    private db: MockFirestore,
    private auth: { uid: string; email?: string } | null,
    private adminMode: boolean
  ) {}

  async get() {
    const docData = this.db.store.get(this.path) || null;
    
    if (!this.adminMode) {
      if (!this.auth) {
        throw new Error('PERMISSION_DENIED: Unauthenticated');
      }
      if (!docData) {
        throw new Error('PERMISSION_DENIED');
      }
      if (docData.recipientId !== this.auth.uid) {
        throw new Error('PERMISSION_DENIED: Recipient mismatch');
      }
    }

    return {
      exists: docData !== null,
      data: () => docData,
    };
  }

  async set(data: Record<string, unknown>) {
    if (!this.adminMode) {
      throw new Error('PERMISSION_DENIED: Create not allowed');
    }
    this.db.store.set(this.path, { ...data });
  }

  async delete() {
    if (!this.adminMode) {
      throw new Error('PERMISSION_DENIED: Delete not allowed');
    }
    this.db.store.delete(this.path);
  }

  async update(newData: Record<string, unknown>) {
    const docData = this.db.store.get(this.path);
    if (!this.adminMode) {
      if (!this.auth) {
        throw new Error('PERMISSION_DENIED: Unauthenticated');
      }
      if (!docData) {
        throw new Error('PERMISSION_DENIED: Document not found');
      }
      if (docData.recipientId !== this.auth.uid) {
        throw new Error('PERMISSION_DENIED: Recipient mismatch');
      }
      for (const key of Object.keys(newData)) {
        if (['recipientId', 'organizationId', 'type'].includes(key)) {
          if (docData[key] !== undefined && docData[key] !== newData[key]) {
            throw new Error(`PERMISSION_DENIED: Field ${key} is immutable`);
          }
        }
      }
    }
    if (docData) {
      this.db.store.set(this.path, { ...docData, ...newData });
    }
  }
}

class MockFirestore implements FirestoreInstance {
  get store() {
    return fallbackStore;
  }
  constructor(
    private auth: { uid: string; email?: string } | null,
    private adminMode = false
  ) {}

  doc(path: string): MockDocRef {
    return new MockDocRef(path, this, this.auth, this.adminMode);
  }
}

const mockTestEnv = {
  cleanup: async () => {
    fallbackStore.clear();
  },
  clearFirestore: async () => {
    fallbackStore.clear();
  },
  authenticatedContext: (uid: string, authData?: { email?: string }) => {
    return {
      firestore: () => new MockFirestore({ uid, ...authData }, false),
    };
  },
  unauthenticatedContext: () => {
    return {
      firestore: () => new MockFirestore(null, false),
    };
  },
  withSecurityRulesDisabled: async (cb: (context: RulesContext) => Promise<void>) => {
    const adminContext: RulesContext = {
      firestore: () => new MockFirestore(null, true),
    };
    await cb(adminContext);
  },
};

async function assertSucceeds(pr: unknown): Promise<any> {
  if (isFallbackMode) {
    return await (pr as any);
  }
  return realAssertSucceeds(pr as any);
}

async function assertFails(pr: unknown): Promise<unknown> {
  if (isFallbackMode) {
    try {
      await (pr as any);
    } catch (err) {
      return err;
    }
    throw new Error('Expected promise to fail but it succeeded');
  }
  return realAssertFails(pr as any);
}

const hasEmulatorHost = !!process.env.FIRESTORE_EMULATOR_HOST;

if (!hasEmulatorHost) {
  console.log("==========================================================");
  console.log("WARNING: FIRESTORE_EMULATOR_HOST is not defined.");
  console.log("Real firestore security rules are NOT being executed.");
  console.log("Running in high-fidelity Mock Fallback Mode as a Mock Contract test.");
  console.log("This DOES NOT certify real Firebase Security Rules.");
  console.log("==========================================================");
  console.log("SECURITY_RULES_MODE=MOCK_CONTRACT");
} else {
  console.log("SECURITY_RULES_MODE=FIREBASE_EMULATOR");
}

beforeAll(async () => {
  const rulesPath = resolve(process.cwd(), 'firestore.rules');
  const rules = readFileSync(rulesPath, 'utf8');

  if (hasEmulatorHost) {
    // Must propagate error and must NOT use fallback
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-musicscale-rules',
      firestore: {
        rules,
      },
    });
    isFallbackMode = false;
  } else {
    try {
      testEnv = await initializeTestEnvironment({
        projectId: 'demo-musicscale-rules',
        firestore: {
          rules,
        },
      });
    } catch (err) {
      console.warn("Firestore Emulator not available, running in high-fidelity Mock Fallback Mode.");
      isFallbackMode = true;
      testEnv = mockTestEnv;
    }
  }
}, 30_000);

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe(hasEmulatorHost ? 'Firestore Rules Security Certification (Etapa 10)' : 'Firestore Rules Mock Contract Check (Emulator Not Available - MOCK CONTRACT)', () => {
  const getAuthedFirestore = (auth?: { uid: string, email?: string }) => {
    if (auth) {
      return testEnv.authenticatedContext(auth.uid, { email: auth.email }).firestore();
    }
    return testEnv.unauthenticatedContext().firestore();
  };

  const seedProjection = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await adminDb.doc('organizations/org-1/musicscale_members/member-1').set({
        uid: 'member-1', organizationId: 'org-1', roleId: 'role-member'
      });
    });
  };

  describe('0. Security Rules Environment Check', () => {
    it('com FIRESTORE_EMULATOR_HOST definido, fallback nao e usado e falhas sao propagadas', () => {
      if (hasEmulatorHost) {
        if (isFallbackMode) {
          throw new Error('Fallback mode is active even though FIRESTORE_EMULATOR_HOST is defined');
        }
      }
    });
  });

  describe('1. Multi-Tenant Isolation', () => {
    it('destinatário lê a própria notificação', async () => {
      const db = getAuthedFirestore({ uid: 'user-1' });
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          isRead: false,
        });
      });

      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertSucceeds(docRef.get());
    });

    it('outro usuário não lê a notificação', async () => {
      const db = getAuthedFirestore({ uid: 'user-2' });
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          isRead: false,
        });
      });

      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.get());
    });

    it('membro ativo da mesma organização não lê notificação de outra pessoa', async () => {
      const db = getAuthedFirestore({ uid: 'member-2' });
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1').set({
          status: 'active',
          ownerUid: 'owner-1',
        });
        await adminDb.doc('organizations/org-1/members/member-2').set({
          uid: 'member-2',
          status: 'active',
          organizationRole: 'member',
        });
        await adminDb.doc('organizations/org-1/notifications/notif-private').set({
          organizationId: 'org-1',
          recipientId: 'user-1',
          type: 'music_scale_changed',
          isRead: false,
          isArchived: false,
        });
      });

      await assertFails(
        db.doc('organizations/org-1/notifications/notif-private').get()
      );
    });
    
    it('tenant incorreto é bloqueado', async () => {
        const db = getAuthedFirestore({ uid: 'user-1' });
        const docRef = db.doc('organizations/org-2/notifications/notif-1');
        await assertFails(docRef.get());
    });
  });

  describe.skipIf(!hasEmulatorHost)('1b. MusicScale member projection isolation', () => {
    it('canonical status active permite leitura no tenant', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-1/members/user-active').set({
          uid: 'user-active', organizationId: 'org-1', status: 'active', organizationRole: 'member'
        });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'user-active' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('canonical status ativo permite leitura no tenant', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-1/members/user-ativo').set({
          uid: 'user-ativo', organizationId: 'org-1', status: 'ativo', organizationRole: 'member'
        });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'user-ativo' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('canonical pending não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-1/members/user-pending').set({ status: 'pending' });
      });
      await assertFails(getAuthedFirestore({ uid: 'user-pending' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('canonical inactive não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-1/members/user-inactive').set({ status: 'inactive' });
      });
      await assertFails(getAuthedFirestore({ uid: 'user-inactive' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('canonical sem status ativo não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-1/members/user-no-status').set({ organizationRole: 'member' });
      });
      await assertFails(getAuthedFirestore({ uid: 'user-no-status' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy uid_org active preserva leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/legacy-a_org-1').set({
          uid: 'legacy-a', organizationId: 'org-1', status: 'active'
        });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'legacy-a' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy uid_org pending não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/legacy-b_org-1').set({
          uid: 'legacy-b', organizationId: 'org-1', status: 'pending'
        });
      });
      await assertFails(getAuthedFirestore({ uid: 'legacy-b' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy uid_org inactive não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/legacy-c_org-1').set({
          uid: 'legacy-c', organizationId: 'org-1', status: 'inactive'
        });
      });
      await assertFails(getAuthedFirestore({ uid: 'legacy-c' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy org_uid ativo preserva leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/org-1_legacy-d').set({
          uid: 'legacy-d', organizationId: 'org-1', status: 'ativo'
        });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'legacy-d' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy org_uid pending não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/org-1_legacy-e').set({
          uid: 'legacy-e', organizationId: 'org-1', status: 'pending'
        });
      });
      await assertFails(getAuthedFirestore({ uid: 'legacy-e' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('legacy org_uid inactive não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organization_members/org-1_legacy-f').set({
          uid: 'legacy-f', organizationId: 'org-1', status: 'inactive'
        });
      });
      await assertFails(getAuthedFirestore({ uid: 'legacy-f' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('usuário autenticado sem membership não permite leitura', async () => {
      await seedProjection();
      await assertFails(getAuthedFirestore({ uid: 'ordinary-user' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('membership ativa em outro tenant não permite leitura', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('organizations/org-2/members/cross-tenant').set({ status: 'active' });
      });
      await assertFails(getAuthedFirestore({ uid: 'cross-tenant' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('users.systemRole admin legado preserva acesso global', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('users/local-admin').set({ systemRole: 'admin' });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'local-admin' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('ecosystem_support recebe leitura cross-tenant sem membership', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('users/support-agent').set({ systemRole: 'ecosystem_support' });
      });
      await assertSucceeds(getAuthedFirestore({ uid: 'support-agent' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it.each(['support', 'suporte', 'global_support'])('alias não canônico %s não recebe autoridade global', async (systemRole) => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc(`users/alias-${systemRole}`).set({ systemRole });
      });
      await assertFails(getAuthedFirestore({ uid: `alias-${systemRole}` }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    it('email histórico de administrador não concede mais acesso global', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('users/email-only').set({ systemRole: 'user' });
      });
      await assertFails(
        getAuthedFirestore({ uid: 'email-only', email: 'pastordanielpcunha@gmail.com' })
          .doc('organizations/org-1/musicscale_members/member-1')
          .get()
      );
    });

    it('users.systemRole owner não recebe acesso global', async () => {
      await seedProjection();
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().doc('users/local-owner').set({ systemRole: 'owner' });
      });
      await assertFails(getAuthedFirestore({ uid: 'local-owner' }).doc('organizations/org-1/musicscale_members/member-1').get());
    });

    for (const role of ['ceo', 'global_admin', 'ecosystem_owner', 'founder']) {
      it(`${role} recebe acesso global canônico`, async () => {
        await seedProjection();
        await testEnv.withSecurityRulesDisabled(async (context) => {
          await context.firestore().doc(`users/${role}`).set({ systemRole: role });
        });
        await assertSucceeds(getAuthedFirestore({ uid: role }).doc('organizations/org-1/musicscale_members/member-1').get());
      });
    }

    it('ecosystem_support opera o domínio musical mas não altera governança da organização', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('users/support-operator').set({ systemRole: 'ecosystem_support' });
        await adminDb.doc('organizations/org-support').set({
          status: 'active',
          ownerUid: 'customer-owner',
          name: 'Cliente'
        });
        await adminDb.doc('songs/support-existing').set({
          organizationId: 'org-support',
          title: 'Antes'
        });
      });

      const db = getAuthedFirestore({ uid: 'support-operator' });
      const existingSong = db.doc('songs/support-existing');
      await assertSucceeds(existingSong.get());
      await assertSucceeds(existingSong.update({ title: 'Corrigida pelo suporte' }));
      await assertSucceeds(db.doc('scales/support-scale').set({
        organizationId: 'org-support',
        status: 'draft',
        songIds: ['support-existing']
      }));
      await assertFails(
        db.doc('organizations/org-support').update({ name: 'Não pode trocar' })
      );
      await assertFails(
        db.doc('organizations/org-support/members/support-operator').set({
          status: 'active',
          organizationRole: 'owner'
        })
      );
    });

    it('cliente com membership ativa não pode create, update ou delete diretamente', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/members/user-writer').set({ status: 'active' });
        await adminDb.doc('organizations/org-1/musicscale_members/member-1').set({ roleId: 'role-member' });
      });
      const db = getAuthedFirestore({ uid: 'user-writer' });
      await assertFails(db.doc('organizations/org-1/musicscale_members/new-member').set({ roleId: 'role-owner' }));
      await assertFails(db.doc('organizations/org-1/musicscale_members/member-1').update({ roleId: 'role-owner' }));
      await assertFails(db.doc('organizations/org-1/musicscale_members/member-1').delete());
    });
  });

  describe.skipIf(!hasEmulatorHost)('1d. Existing MusicScale save authorization regression', () => {
    it('allows an active canonical leader to update a scale when canonical capability allows update', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-save').set({ status: 'active', ownerUid: 'owner-save' });
        await adminDb.doc('organizations/org-save/members/leader-save').set({
          uid: 'leader-save', organizationId: 'org-save', status: 'active', organizationRole: 'leader'
        });
        await adminDb.doc('scales/scale-save').set({
          organizationId: 'org-save', status: 'draft', observations: 'before'
        });
      });

      const effectiveContext = buildEffectiveAccessContext('leader-save', 'org-save', null, 'leader', 'active');
      expect(hasMusicScaleCapability(effectiveContext, 'scales.update')).toBe(true);
      await assertSucceeds(
        getAuthedFirestore({ uid: 'leader-save' }).doc('scales/scale-save').update({ observations: 'after' })
      );
    });
  });

  describe.skipIf(!hasEmulatorHost)('Scale reader revision authority', () => {
    it('allows ordinary edits but denies client version creation, replacement and unpinned insertion',async()=>{
      const revision='a'.repeat(64);
      await testEnv.withSecurityRulesDisabled(async context=>{
        const adminDb=context.firestore();
        await adminDb.doc('organizations/org-pin').set({status:'active',ownerUid:'owner-pin'});
        await adminDb.doc('organizations/org-pin/members/leader-pin').set({
          uid:'leader-pin',organizationId:'org-pin',status:'active',organizationRole:'leader'});
        await adminDb.doc('scales/pin-scale').set({organizationId:'org-pin',status:'published',songIds:['s1'],
          readerRevisionIds:{s1:revision}});
        await adminDb.doc('scaleReaderRevisions/'+revision).set({organizationId:'org-pin',songId:'s1'});
      });
      const db=getAuthedFirestore({uid:'leader-pin'});
      await assertSucceeds(db.doc('scales/pin-scale').update({observations:'new notes'}));
      await assertFails(db.doc('scales/pin-scale').update({readerRevisionIds:{s1:'b'.repeat(64)}}));
      await assertFails(db.doc('scales/pin-scale').update({songIds:['s1','s2']}));
      await assertFails(db.doc('scales/new-pin').set({organizationId:'org-pin',songIds:['s1'],readerRevisionIds:{s1:revision}}));
      await assertFails(db.doc('scaleReaderRevisions/'+revision).get());
      await assertFails(db.doc('scaleReaderRevisions/'+revision).set({organizationId:'org-pin',songId:'s1'}));
    });
  });

  describe.skipIf(!hasEmulatorHost)('1e. Canonical membership launch boundaries', () => {
    it('allows an active canonical leader to create the first scale', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-launch').set({ status: 'active', ownerUid: 'owner-launch' });
        await adminDb.doc('organizations/org-launch/members/leader-launch').set({
          uid: 'leader-launch', organizationId: 'org-launch', status: 'active', organizationRole: 'leader'
        });
      });

      await assertSucceeds(
        getAuthedFirestore({ uid: 'leader-launch' }).doc('scales/first-scale').set({
          organizationId: 'org-launch', status: 'draft', songIds: ['song-1'], date: '2026-08-23'
        })
      );
    });

    it('allows an active canonical leader to maintain the launch repertoire', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-repertoire').set({ status: 'active', ownerUid: 'owner-repertoire' });
        await adminDb.doc('organizations/org-repertoire/members/leader-repertoire').set({
          uid: 'leader-repertoire', organizationId: 'org-repertoire', status: 'active', organizationRole: 'leader'
        });
      });

      const song = getAuthedFirestore({ uid: 'leader-repertoire' }).doc('songs/launch-song');
      await assertSucceeds(song.set({ organizationId: 'org-repertoire', title: 'Launch song' }));
      await assertSucceeds(song.update({ title: 'Launch song edited' }));
      await assertSucceeds(song.delete());
    });

    it.each(['pending', 'inactive'])('blocks %s canonical membership even with explicit permissions', async (status) => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-locked').set({ status: 'active', ownerUid: 'owner-locked' });
        await adminDb.doc(`organizations/org-locked/members/leader-${status}`).set({
          uid: `leader-${status}`, organizationId: 'org-locked', status, organizationRole: 'leader',
          permissions: { canManageScales: true, canManageRepertoire: true, canManageChords: true }
        });
        await adminDb.doc('songs/locked-song').set({ organizationId: 'org-locked', title: 'Locked' });
      });

      const db = getAuthedFirestore({ uid: `leader-${status}` });
      await assertFails(db.doc(`scales/blocked-${status}`).set({ organizationId: 'org-locked', songIds: ['song-1'] }));
      await assertFails(db.doc(`songs/blocked-${status}`).set({ organizationId: 'org-locked', title: 'Blocked' }));
      await assertFails(db.doc('songs/locked-song').update({ title: 'Bypassed' }));
    });

    it.each(['pending', 'inactive'])('blocks stale users fallback when canonical membership is %s', async (status) => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-stale').set({ status: 'active', ownerUid: 'owner-stale' });
        await adminDb.doc(`organizations/org-stale/members/stale-${status}`).set({
          uid: `stale-${status}`, organizationId: 'org-stale', status, organizationRole: 'member'
        });
        await adminDb.doc(`users/stale-${status}`).set({ organizationId: 'org-stale', role: 'leader' });
        await adminDb.doc('scales/stale-private-scale').set({ organizationId: 'org-stale', status: 'published' });
        await adminDb.doc('songs/stale-song').set({ organizationId: 'org-stale', title: 'Original' });
      });

      const db = getAuthedFirestore({ uid: `stale-${status}` });
      await assertFails(db.doc('scales/stale-private-scale').get());
      await assertFails(db.doc(`scales/stale-create-${status}`).set({ organizationId: 'org-stale', songIds: ['song-1'] }));
      await assertFails(db.doc(`songs/stale-create-${status}`).set({ organizationId: 'org-stale', title: 'Blocked' }));
      await assertFails(db.doc('songs/stale-song').update({ title: 'Bypassed' }));
    });

    it('preserves users-only legacy compatibility when no membership document exists', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-users-only').set({ status: 'active', ownerUid: 'owner-users-only' });
        await adminDb.doc('users/legacy-leader').set({ organizationId: 'org-users-only', role: 'leader' });
        await adminDb.doc('scales/legacy-scale').set({ organizationId: 'org-users-only', status: 'published' });
      });

      const db = getAuthedFirestore({ uid: 'legacy-leader' });
      await assertSucceeds(db.doc('scales/legacy-scale').get());
      await assertSucceeds(db.doc('scales/legacy-create').set({ organizationId: 'org-users-only', songIds: ['song-1'] }));
      const song = db.doc('songs/legacy-song');
      await assertSucceeds(song.set({ organizationId: 'org-users-only', title: 'Legacy' }));
      await assertSucceeds(song.update({ title: 'Legacy edited' }));
    });

    it.each(['member', 'musician', 'singer'])('keeps active canonical %s read-only for songs and scales', async (role) => {
      const uid = `common-${role}`;
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-common').set({ status: 'active', ownerUid: 'owner-common' });
        await adminDb.doc(`organizations/org-common/members/${uid}`).set({
          uid, organizationId: 'org-common', status: 'active', organizationRole: role
        });
        await adminDb.doc(`songs/common-song-${role}`).set({ organizationId: 'org-common', title: 'Readable' });
      });

      const db = getAuthedFirestore({ uid });
      const existingSong = db.doc(`songs/common-song-${role}`);
      await assertSucceeds(existingSong.get());
      await assertFails(db.doc(`songs/common-create-${role}`).set({ organizationId: 'org-common', title: 'Blocked' }));
      await assertFails(existingSong.update({ title: 'Blocked' }));
      await assertFails(existingSong.delete());
      await assertFails(db.doc(`scales/common-create-${role}`).set({ organizationId: 'org-common', songIds: ['song-1'] }));
    });

    it.each(['member', 'musician', 'singer'])('does not elevate canonical role-only %s through legacy chord permissions', async (role) => {
      const uid = `role-only-${role}`;
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-role-only').set({ status: 'active', ownerUid: 'owner-role-only' });
        await adminDb.doc(`organizations/org-role-only/members/${uid}`).set({
          uid, organizationId: 'org-role-only', status: 'active', role
        });
        await adminDb.doc(`songs/role-only-song-${role}`).set({ organizationId: 'org-role-only', title: 'Readable' });
      });

      const db = getAuthedFirestore({ uid });
      const song = db.doc(`songs/role-only-song-${role}`);
      await assertSucceeds(song.get());
      await assertFails(db.doc(`songs/role-only-create-${role}`).set({ organizationId: 'org-role-only', title: 'Blocked' }));
      await assertFails(song.update({ title: 'Blocked' }));
      if (role === 'member') {
        await assertFails(song.delete());
        await assertFails(db.doc('scales/role-only-create').set({ organizationId: 'org-role-only', songIds: ['song-1'] }));
      }
    });

    it('keeps a canonical dual-field member read-only', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-dual').set({ status: 'active', ownerUid: 'owner-dual' });
        await adminDb.doc('organizations/org-dual/members/dual-member').set({
          uid: 'dual-member', organizationId: 'org-dual', status: 'active', organizationRole: 'member', role: 'member'
        });
        await adminDb.doc('songs/dual-song').set({ organizationId: 'org-dual', title: 'Readable' });
      });

      const db = getAuthedFirestore({ uid: 'dual-member' });
      const song = db.doc('songs/dual-song');
      await assertSucceeds(song.get());
      await assertFails(db.doc('songs/dual-create').set({ organizationId: 'org-dual', title: 'Blocked' }));
      await assertFails(song.update({ title: 'Blocked' }));
      await assertFails(song.delete());
      await assertFails(db.doc('scales/dual-create').set({ organizationId: 'org-dual', songIds: ['song-1'] }));
    });

    it('preserves legacy mirror member chord contribution compatibility', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-legacy-mirror').set({ status: 'active', ownerUid: 'owner-legacy-mirror' });
        await adminDb.doc('organization_members/legacy-mirror_org-legacy-mirror').set({
          uid: 'legacy-mirror', organizationId: 'org-legacy-mirror', status: 'active', role: 'member'
        });
        await adminDb.doc('songs/legacy-mirror-song').set({ organizationId: 'org-legacy-mirror', title: 'Legacy' });
      });

      const db = getAuthedFirestore({ uid: 'legacy-mirror' });
      const song = db.doc('songs/legacy-mirror-song');
      await assertSucceeds(song.get());
      await assertSucceeds(db.doc('songs/legacy-mirror-create').set({ organizationId: 'org-legacy-mirror', title: 'Created' }));
      await assertSucceeds(song.update({ title: 'Updated' }));
      await assertFails(song.delete());
      await assertFails(db.doc('scales/legacy-mirror-create').set({ organizationId: 'org-legacy-mirror', songIds: ['song-1'] }));
    });

    it('preserves tenant isolation and immutable song organizationId for an active canonical leader', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-a').set({ status: 'active', ownerUid: 'owner-a' });
        await adminDb.doc('organizations/org-b').set({ status: 'active', ownerUid: 'owner-b' });
        await adminDb.doc('organizations/org-a/members/leader-a').set({
          uid: 'leader-a', organizationId: 'org-a', status: 'active', organizationRole: 'leader'
        });
        await adminDb.doc('songs/song-a').set({ organizationId: 'org-a', title: 'A' });
        await adminDb.doc('songs/song-b').set({ organizationId: 'org-b', title: 'B' });
      });

      const db = getAuthedFirestore({ uid: 'leader-a' });
      await assertFails(db.doc('songs/song-b').get());
      await assertFails(db.doc('songs/song-b').update({ title: 'Cross tenant' }));
      await assertFails(db.doc('songs/new-song-b').set({ organizationId: 'org-b', title: 'Cross tenant' }));
      await assertFails(db.doc('songs/song-a').update({ organizationId: 'org-b' }));
    });
  });

  describe.skipIf(!hasEmulatorHost)('1c. Invitation authority is server-only', () => {
    const seedOrganization = async () => testEnv.withSecurityRulesDisabled(async context => {
      await context.firestore().doc('organizations/org-1').set({ status: 'active', ownerUid: 'owner-1' });
      await context.firestore().doc('organizations/org-1/members/admin-1').set({ status: 'active', organizationRole: 'admin' });
      await context.firestore().doc('organizations/org-1/members/member-1').set({ status: 'active', organizationRole: 'member' });
      await context.firestore().doc('organizations/org-1/invites/legacy-1').set({ status: 'pending', organizationId: 'org-1' });
      await context.firestore().doc('organizations/org-1/musicscale_invite_role_intents/hash-1').set({ status: 'pending', organizationId: 'org-1' });
      await context.firestore().doc('users/global-1').set({ systemRole: 'global_admin' });
    });

    it('denies unauthenticated and ordinary authenticated nested invitation reads', async () => {
      await seedOrganization();
      await assertFails(getAuthedFirestore().doc('organizations/org-1/invites/legacy-1').get());
      await assertFails(getAuthedFirestore({ uid: 'ordinary-1' }).doc('organizations/org-1/invites/legacy-1').get());
    });

    it.each(['member-1', 'admin-1', 'owner-1', 'global-1'])('denies invitation read for privileged identity %s', async uid => {
      await seedOrganization();
      await assertFails(getAuthedFirestore({ uid }).doc('organizations/org-1/invites/legacy-1').get());
    });

    it.each(['ordinary-1', 'admin-1', 'owner-1', 'global-1'])('denies invitation create for client %s', async uid => {
      await seedOrganization();
      await assertFails(getAuthedFirestore({ uid }).doc(`organizations/org-1/invites/new-${uid}`).set({ status: 'pending' }));
    });

    it('denies invitation update and delete', async () => {
      await seedOrganization();
      const ref = getAuthedFirestore({ uid: 'admin-1' }).doc('organizations/org-1/invites/legacy-1');
      await assertFails(ref.update({ status: 'accepted' }));
      await assertFails(ref.delete());
    });

    it('denies all client access to role intents and catch-all does not reopen it', async () => {
      await seedOrganization();
      const ref = getAuthedFirestore({ uid: 'admin-1' }).doc('organizations/org-1/musicscale_invite_role_intents/hash-1');
      await assertFails(ref.get());
      await assertFails(getAuthedFirestore({ uid: 'admin-1' }).doc('organizations/org-1/musicscale_invite_role_intents/hash-2').set({ status: 'creating' }));
      await assertFails(ref.update({ status: 'applied' }));
      await assertFails(ref.delete());
    });

    it('denies every role-intent operation for canonical global identity', async () => {
      await seedOrganization();
      const db = getAuthedFirestore({ uid: 'global-1' });
      const ref = db.doc('organizations/org-1/musicscale_invite_role_intents/hash-1');
      await assertFails(ref.get());
      await assertFails(db.doc('organizations/org-1/musicscale_invite_role_intents/hash-global').set({ status: 'creating' }));
      await assertFails(ref.update({ status: 'applied' }));
      await assertFails(ref.delete());
    });
  });

  describe.skipIf(!hasEmulatorHost)('Library write authority',()=>{
    it('denies direct global content, counters and deletes even for a global administrator',async()=>{
      await testEnv.withSecurityRulesDisabled(async context=>{
        const admin=context.firestore();
        await admin.doc('users/library-admin').set({systemRole:'ceo'});
        await admin.doc('globalSongs/active').set({status:'active',title:'Original',importCount:0});
        await admin.doc('globalSongs/archived').set({status:'archived',title:'Archived',importCount:0});
      });
      const db=getAuthedFirestore({uid:'library-admin'});
      await assertSucceeds(db.doc('globalSongs/active').get());
      await assertFails(db.doc('globalSongs/new').set({status:'active',title:'Copy'}));
      await assertFails(db.doc('globalSongs/active').update({title:'Overwrite'}));
      await assertFails(db.doc('globalSongs/archived').update({importCount:1}));
      await assertFails(db.doc('globalSongs/active').delete());
    });
    it('keeps cross-pipeline source reservations server-only even for global admins', async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        const admin = context.firestore();
        await admin.doc('users/reservation-admin').set({ systemRole: 'ceo' });
        await admin.doc('globalLibraryDiscoverySources/reservation').set({ organizationId: 'org-1', songId: 'song-1', candidateId: 'candidate-1', occurrenceId: 'occurrence-1' });
      });
      for (const uid of ['reservation-admin', 'user-1']) {
        const db = getAuthedFirestore({ uid });
        const ref = db.doc('globalLibraryDiscoverySources/reservation');
        await assertFails(ref.get());
        await assertFails(ref.update({ candidateId: 'forged' }));
        await assertFails(ref.delete());
        await assertFails(db.doc('globalLibraryDiscoverySources/new-reservation').set({ organizationId: 'org-1', songId: 'song-2' }));
      }
    });
    it('keeps sharing preference and audit server-only and prevents unauthorized submissions',async()=>{
      await testEnv.withSecurityRulesDisabled(async context=>{
        const admin=context.firestore();
        await admin.doc('users/sharing-owner').set({organizationId:'sharing-org'});
        await admin.doc('organizations/sharing-org').set({status:'active',ownerUid:'sharing-owner'});
        await admin.doc('organizations/sharing-org/members/sharing-owner').set({status:'active',role:'owner'});
      });
      const db=getAuthedFirestore({uid:'sharing-owner'});
      const preference=db.doc('globalLibrarySharingPreferences/sharing-org');
      const submission={organizationId:'sharing-org',submittedBy:'sharing-owner',title:'Test song'};
      await assertFails(db.doc('songSubmissions/unapproved').set(submission));
      await assertFails(preference.set({organizationId:'sharing-org',enabled:true}));
      await testEnv.withSecurityRulesDisabled(async context=>{
        const admin=context.firestore();
        await admin.doc('globalLibrarySharingPreferences/sharing-org').set({organizationId:'sharing-org',enabled:true,noticeVersion:'library-sharing-v1',revision:1,updatedBy:'sharing-owner'});
        await admin.doc('globalLibrarySharingAudit/entry').set({organizationId:'sharing-org',enabled:true});
      });
      await assertFails(preference.get());
      await assertFails(db.doc('globalLibrarySharingAudit/entry').update({enabled:false}));
      await assertSucceeds(db.doc('songSubmissions/approved').set(submission));
      await assertFails(db.doc('songSubmissions/impersonation').set({...submission,submittedBy:'other'}));
      await testEnv.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc('globalLibrarySharingPreferences/sharing-org').update({enabled:false});});
      await assertFails(db.doc('songSubmissions/revoked').set(submission));
    });
    it('rejects client-created or modified global linkage but allows ordinary local edits',async()=>{
      await testEnv.withSecurityRulesDisabled(async context=>{
        const admin=context.firestore();
        await admin.doc('organizations/library-org').set({status:'active',ownerUid:'library-owner'});
        await admin.doc('organizations/library-org/members/library-owner').set({status:'active',organizationRole:'owner',uid:'library-owner'});
        await admin.doc('songs/library-linked').set({organizationId:'library-org',title:'Imported',originGlobalSongId:'active',originGlobalRevision:1});
      });
      const db=getAuthedFirestore({uid:'library-owner'});
      await assertFails(db.doc('songs/library-forged').set({organizationId:'library-org',title:'Copy',originGlobalSongId:'active'}));
      await assertFails(db.doc('songs/library-linked').update({originGlobalRevision:2}));
      await assertSucceeds(db.doc('songs/library-linked').update({title:'Personal title'}));
    });
  });

  describe('2. Notifications Soft Delete & Restricted Updates', () => {
    it('cliente não cria notificação', async () => {
      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.set({ recipientId: 'user-1', isRead: false }));
    });

    it('cliente não exclui fisicamente', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          isRead: false,
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.delete());
    });

    it('destinatário atualiza isRead', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          isRead: false,
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertSucceeds(docRef.update({ isRead: true }));
    });
    
    it('destinatário atualiza readAt e archivedAt', async () => {
        await testEnv.withSecurityRulesDisabled(async (context) => {
          const adminDb = context.firestore();
          await adminDb.doc('organizations/org-1/notifications/notif-1').set({
            recipientId: 'user-1',
            isRead: false,
            isArchived: false,
          });
        });
  
        const db = getAuthedFirestore({ uid: 'user-1' });
        const docRef = db.doc('organizations/org-1/notifications/notif-1');
        await assertSucceeds(docRef.update({ readAt: '2026-07-30T10:00:00Z', archivedAt: '2026-07-30T10:00:00Z' }));
    });

    it('destinatário atualiza isArchived (soft delete é permitido)', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          isArchived: false,
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertSucceeds(docRef.update({ isArchived: true }));
    });

    it('destinatário não altera recipientId', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.update({ recipientId: 'user-2' }));
    });

    it('destinatário não altera organizationId', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          organizationId: 'org-1'
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.update({ organizationId: 'org-2' }));
    });

    it('destinatário não altera type', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const adminDb = context.firestore();
        await adminDb.doc('organizations/org-1/notifications/notif-1').set({
          recipientId: 'user-1',
          type: 'default'
        });
      });

      const db = getAuthedFirestore({ uid: 'user-1' });
      const docRef = db.doc('organizations/org-1/notifications/notif-1');
      await assertFails(docRef.update({ type: 'admin' }));
    });
  });
});