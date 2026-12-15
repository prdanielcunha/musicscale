import { doc, getDocFromServer } from 'firebase/firestore';
import type { Role } from '../types';
import { auth, db, roleCommitRoot } from './firebase';

import { standardRoleId, type StandardRole } from '../utils/standardRoleId';

// The browser SDK has no create-only batch operation. Use the same Firestore
// database, signed-in user and rules, with an existence precondition per write.
export async function provisionRole(org: string, uid: string, key: StandardRole,
  role: Pick<Role, 'name' | 'description' | 'permissions'>): Promise<Role> {
  const actor = auth.currentUser;
  if (!actor || actor.uid !== uid || !org || org.includes('/')) throw new Error('Invalid role context');
  const id = standardRoleId(org, key);
  const token = await actor.getIdToken();
  if (auth.currentUser !== actor) throw new Error('Role context changed');
  const { endpoint, root } = roleCommitRoot();
  const str = (stringValue: string) => ({ stringValue });
  const user = { mapValue: { fields: {
    uid: str(uid), displayName: str(actor.displayName ?? ''), photoURL: str(actor.photoURL ?? ''),
  } } };
  const permissions = Object.fromEntries(Object.entries(role.permissions)
    .map(([name, value]) => [name, { booleanValue: value }]));
  const create = (path: string, fields: Record<string, unknown>, fieldPath: string) => ({
    update: { name: root + '/' + path, fields: { ...fields, organizationId: str(org) } },
    currentDocument: { exists: false },
    updateTransforms: [{ fieldPath, setToServerValue: 'REQUEST_TIME' }],
  });
  const response = await fetch(endpoint + '/v1/' + root + ':commit', {
    method: 'POST', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [
      create('roles/' + id, {
        name: str(role.name), description: str(role.description), createdBy: user,
        permissions: { mapValue: { fields: permissions } },
      }, 'createdAt'),
      create('audits/' + crypto.randomUUID(), {
        action: str('CREATE'), targetCollection: str('roles'), targetId: str(id),
        details: { mapValue: { fields: {} } }, user,
      }, 'timestamp'),
    ] }),
  });
  if (!response.ok && (await response.json()).error?.status !== 'ALREADY_EXISTS') {
    throw new Error('Role provisioning failed');
  }
  if (auth.currentUser !== actor) throw new Error('Role context changed');
  const saved = await getDocFromServer(doc(db, 'roles', id));
  const data = saved.data();
  if (!data || data.organizationId !== org || auth.currentUser !== actor) throw new Error('Invalid role context');
  return { ...data, id } as Role;
}
