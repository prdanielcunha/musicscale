import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterAll, beforeAll, describe, it } from 'vitest';

const hasEmulatorHost = !!process.env.FIRESTORE_EMULATOR_HOST;
let env: RulesTestEnvironment;

describe.skipIf(!hasEmulatorHost)('Assistant cases Firestore Rules', () => {
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-musicscale-assistant-cases',
      firestore: {
        rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      },
    });
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/global-admin'), {
        systemRole: 'global_admin',
      });
      await setDoc(doc(context.firestore(), 'users/church-leader'), {
        systemRole: 'member',
      });
    });
  });

  afterAll(async () => {
    await env.cleanup();
  });

  const baseCase = {
    app: 'musicscale',
    sessionId: 'session-1',
    organizationId: 'org-1',
    organizationName: 'Família OBPC',
    userId: 'member-1',
    userRole: 'member',
    eventType: 'case_started',
    problemId: 'vocal_missing',
    entryChannel: 'text',
    summary: 'a Maria não aparece pra escalar no vocal',
    diagnosisCode: '',
    actionExecuted: '',
    route: '/',
    createdAt: Timestamp.now(),
    createdAtMs: Date.now(),
  };

  it('usuário autenticado cria o próprio evento, sem ler a coleção', async () => {
    const db = env.authenticatedContext('member-1').firestore();
    await assertSucceeds(setDoc(doc(db, 'assistant_cases/case-1'), baseCase));
    await assertFails(getDocs(collection(db, 'assistant_cases')));
  });

  it('não cria evento em nome de outra pessoa nem com campo extra', async () => {
    const db = env.authenticatedContext('member-1').firestore();
    await assertFails(setDoc(doc(db, 'assistant_cases/case-2'), {
      ...baseCase, userId: 'outra-pessoa',
    }));
    await assertFails(setDoc(doc(db, 'assistant_cases/case-3'), {
      ...baseCase, email: 'alguem@exemplo.com',
    }));
    await assertFails(setDoc(doc(db, 'assistant_cases/case-4'), {
      ...baseCase, summary: 'x'.repeat(301),
    }));
  });

  it('anônimo não cria; líder de igreja não lê; admin global lê', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(anon, 'assistant_cases/case-5'), baseCase));

    const leader = env.authenticatedContext('church-leader').firestore();
    await assertFails(getDocs(collection(leader, 'assistant_cases')));

    const admin = env.authenticatedContext('global-admin').firestore();
    await assertSucceeds(getDocs(collection(admin, 'assistant_cases')));
  });

  it('evento é imutável: nem o autor edita', async () => {
    const db = env.authenticatedContext('member-1').firestore();
    await assertFails(updateDoc(doc(db, 'assistant_cases/case-1'), {
      summary: 'alterado',
    }));
  });
});
