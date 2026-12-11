import { FieldValue } from 'firebase-admin/firestore';
import { normalizeOrganizationRole } from '../../../utils/rbac.js';

// These top-level collections are server-only under the default-deny rules.
// Do not move them beneath the generic organizations/{orgId}/{app}/** wildcard.
export const LIVE_INSERT_POLICIES = 'musicscale_live_insert_policies';
export const LIVE_INSERT_RECEIPTS = 'musicscale_live_insert_receipts';
export const LIVE_INSERT_AUDIT = 'musicscale_live_insert_audit';

type Db = FirebaseFirestore.Firestore;
type Tx = FirebaseFirestore.Transaction;
const blocked = (record: FirebaseFirestore.DocumentData) =>
  record.disabled === true || record.removed === true || record.archived === true ||
  ['disabled', 'suspended', 'archived', 'removed', 'inactive', 'cancelled'].includes(String(record.status || '').trim().toLowerCase());

export function liveInsertPolicyRef(db: Db, organizationId: string) {
  return db.collection(LIVE_INSERT_POLICIES).doc(organizationId);
}

export async function readLiveInsertActor(db: Db, tx: Tx, organizationId: string, uid: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^[A-Za-z0-9_-]{1,128}$/.test(organizationId)) return null;
  const org = db.collection('organizations').doc(organizationId);
  const [orgSnap, userSnap, memberSnap] = await Promise.all([
    tx.get(org), tx.get(db.collection('users').doc(uid)), tx.get(org.collection('members').doc(uid)),
  ]);
  if (!orgSnap.exists || !userSnap.exists) return null;
  const organization = orgSnap.data() || {};
  const user = userSnap.data() || {};
  const member = memberSnap.data() || {};
  if (blocked(organization) || blocked(user) ||
      [user.systemRole, user.ecosystemRole, user.globalRole].some(role => String(role || '').trim().toLowerCase() === 'ecosystem_support')) return null;
  const owner = [organization.ownerUid, organization.ownerId, organization.ownerUserId, organization.owner_user_id].includes(uid);
  const activeMember = memberSnap.exists && !blocked(member) &&
    ['active', 'ativo'].includes(String(member.status || '').trim().toLowerCase()) &&
    (!member.organizationId || member.organizationId === organizationId) &&
    (!member.organization_id || member.organization_id === organizationId) &&
    (!member.uid || member.uid === uid) && (!member.userId || member.userId === uid) &&
    (!member.user_id || member.user_id === uid);
  if ((!owner && !activeMember) || (memberSnap.exists && !activeMember)) return null;
  const role = normalizeOrganizationRole(member.organizationRole || member.role);
  // Existing role catalog can be edited by support; it is not the authority
  // for this new sensitive delegation. Only canonical membership grants it.
  const manages = owner || ['owner', 'admin', 'leader'].includes(role);
  return { user, member, role, manages, canConfigure: manages };
}

export async function accessLiveInsertPolicy(db: Db, input: {
  organizationId: string; uid: string; allowAssignedMusicians?: boolean;
}) {
  const { organizationId, uid, allowAssignedMusicians } = input;
  return db.runTransaction(async tx => {
    const actor = await readLiveInsertActor(db, tx, organizationId, uid);
    if (!actor || !actor.canConfigure) throw Object.assign(new Error('FORBIDDEN'), { code: 'FORBIDDEN' });
    const ref = liveInsertPolicyRef(db, organizationId);
    const snapshot = await tx.get(ref);
    const current = snapshot.data();
    if (snapshot.exists && current?.organizationId !== organizationId) {
      throw Object.assign(new Error('FORBIDDEN'), { code: 'FORBIDDEN' });
    }
    const previous = current?.allowAssignedMusicians === true;
    const next = allowAssignedMusicians ?? previous;
    if (typeof allowAssignedMusicians === 'boolean' && previous !== next) {
      tx.set(ref, { organizationId, allowAssignedMusicians: next, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() });
      tx.set(db.collection(LIVE_INSERT_AUDIT).doc(), {
        organizationId, userId: uid, action: 'musicScale.liveInsertPolicy',
        previous, enabled: next, createdAt: FieldValue.serverTimestamp(),
      });
    }
    return { organizationId, allowAssignedMusicians: next };
  });
}
