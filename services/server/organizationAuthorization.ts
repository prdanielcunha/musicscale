import { logger } from '../../lib/logger.js';
import { normalizeOrganizationRole } from '../../utils/rbac.js';
import { resolveMusicScaleMemberProfile } from './musicScaleMemberProjection.js';

export interface AuthenticatedOrganizationContext {
  uid: string;
  email?: string;
  systemRole: string | null;
  organizationRole?: string | null;
  isActive: boolean;
  isOwner: boolean;
  capabilities: string[];
  musicScaleLeadership?: boolean;
}

export interface OrganizationAuthorizationOptions {
  checkRevoked?: boolean;
}

function isRevocationLookupPermissionFailure(error: any): boolean {
  const code = typeof error?.code === 'string' ? error.code.trim().toLowerCase() : '';
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : '';

  return code === 'auth/insufficient-permission'
    || code === 'permission-denied'
    || code === 'permission_denied'
    || error?.code === 7
    || message.includes('insufficient permission')
    || message.includes('permission denied');
}

export async function resolveOrganizationAuthorization(
  authHeader: string | undefined,
  organizationId: string,
  dbInstance: any,
  authInstance: any,
  options: OrganizationAuthorizationOptions = {},
): Promise<{ statusCode?: number; error?: string; context?: AuthenticatedOrganizationContext }> {
  if (!dbInstance || !authInstance) {
    return { statusCode: 503, error: "SERVICE_UNAVAILABLE" };
  }

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { statusCode: 401, error: "UNAUTHORIZED" };
  }

  const token = authHeader.split("Bearer ")[1].trim();
  const checkRevoked = options.checkRevoked !== false;

  let decodedToken;
  try {
    decodedToken = await authInstance.verifyIdToken(token, checkRevoked);
  } catch (err: any) {
    // Cloud Run can validate a Firebase ID token without needing the extra
    // Firebase Auth viewer IAM permission required by the revoked-token lookup.
    // If (and only if) that optional lookup itself is blocked by IAM, retry the
    // canonical Firebase verification without revocation lookup. Signature,
    // issuer, audience and expiry are still validated by Firebase Admin.
    if (checkRevoked && isRevocationLookupPermissionFailure(err)) {
      try {
        decodedToken = await authInstance.verifyIdToken(token, false);
        logger.warn('[organizationAuthorization] Revocation lookup unavailable by IAM; token validated without revocation lookup.');
      } catch (fallbackErr: any) {
        const fallbackCode = typeof fallbackErr?.code === 'string' && fallbackErr.code.trim()
          ? fallbackErr.code.trim()
          : 'auth/unknown';
        logger.warn(`[organizationAuthorization] Firebase ID token verification failed after revocation-IAM fallback (${fallbackCode}).`);
        return { statusCode: 401, error: "INVALID_ID_TOKEN" };
      }
    } else {
      const firebaseAuthCode = typeof err?.code === 'string' && err.code.trim()
        ? err.code.trim()
        : 'auth/unknown';
      logger.warn(`[organizationAuthorization] Firebase ID token verification failed (${firebaseAuthCode}).`);
      return { statusCode: 401, error: "INVALID_ID_TOKEN" };
    }
  }

  const { uid, email } = decodedToken;

  try {
    const userDoc = await dbInstance.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return { statusCode: 404, error: "NOT_FOUND" };
    }
    const userData = userDoc.data();

    const canonicalGlobalRoles = ['ceo', 'global_admin', 'ecosystem_owner', 'founder'];
    let systemRole = null;
    for (const roleSource of [userData?.systemRole, userData?.ecosystemRole, userData?.globalRole]) {
      if (typeof roleSource !== 'string') continue;
      const normalized = roleSource.trim().toLowerCase();
      if (canonicalGlobalRoles.includes(normalized)) {
        systemRole = normalized;
        break;
      }
    }

    const orgDoc = await dbInstance.collection('organizations').doc(organizationId).get();
    if (!orgDoc.exists) {
      return { statusCode: 404, error: "NOT_FOUND" };
    }
    
    const orgData = orgDoc.data();
    const normalizedOrgStatus = String(orgData?.status || "").trim().toLowerCase();
    if (normalizedOrgStatus === 'archived' || orgData?.archived === true) {
      return { statusCode: 404, error: "NOT_FOUND" };
    }

    const isOwner = orgData?.ownerUid === uid || orgData?.ownerUserId === uid || orgData?.ownerId === uid;
    // A global ecosystem role authorizes access to the requested tenant's
    // product surface, but it never changes the tenant membership role.
    const isGlobal = !!systemRole;

    let isActive = false;
    let organizationRole = null;
    const capabilitiesSet = new Set<string>();

    const extractCapabilities = (data: any) => {
      const sources = ['capabilities', 'permissions', 'effectiveCapabilities'];
      const allowed = ['organization.settings.manage', 'organization.members.manage'];
      
      for (const src of sources) {
        if (data?.[src]) {
          if (Array.isArray(data[src])) {
            data[src].forEach((cap: any) => {
              const c = String(cap).trim();
              if (allowed.includes(c)) capabilitiesSet.add(c);
            });
          } else if (typeof data[src] === 'object') {
            Object.keys(data[src]).forEach(k => {
              if (data[src][k] === true && allowed.includes(k.trim())) {
                capabilitiesSet.add(k.trim());
              }
            });
          }
        }
      }
    };

    let canonicalMembershipData: any = null;

    // 1. Check canonical membership
    const canonicalMemberRef = dbInstance.collection('organizations').doc(organizationId).collection('members').doc(uid);
    const canonicalMemberDoc = await canonicalMemberRef.get();

    if (canonicalMemberDoc.exists) {
      const memberData = canonicalMemberDoc.data();
      const status = (memberData?.status || '').trim().toLowerCase();
      if (status === 'active' || status === 'ativo') {
        isActive = true;
        canonicalMembershipData = memberData;
        organizationRole = (memberData?.organizationRole || memberData?.role || '').trim().toLowerCase() || null;
        extractCapabilities(memberData);
      }
    } else {
      // 2. Fallback to legacy
      const legacyRef1 = dbInstance.collection('organization_members').doc(`${uid}_${organizationId}`);
      const legacyDoc1 = await legacyRef1.get();
      let legacyData = null;

      if (legacyDoc1.exists) {
        legacyData = legacyDoc1.data();
      } else {
        const legacyRef2 = dbInstance.collection('organization_members').doc(`${organizationId}_${uid}`);
        const legacyDoc2 = await legacyRef2.get();
        if (legacyDoc2.exists) {
          legacyData = legacyDoc2.data();
        }
      }

      if (legacyData) {
        const status = (legacyData.status || '').trim().toLowerCase();
        if (status === 'active' || status === 'ativo') {
          isActive = true;
          organizationRole = (legacyData.organizationRole || legacyData.role || '').trim().toLowerCase() || null;
          extractCapabilities(legacyData);
        }
      }
    }

    const musicScaleProfile = isActive
      ? await resolveMusicScaleMemberProfile(dbInstance, organizationId, uid, canonicalMembershipData)
      : { roleId: null, source: 'none' as const };

    let musicScaleLeadership = false;
    if (isActive && musicScaleProfile.roleId) {
      try {
        const roleDoc = await dbInstance.collection('roles').doc(musicScaleProfile.roleId).get();
        if (roleDoc.exists) {
          const roleData = roleDoc.data();
          if (roleData?.organizationId === organizationId) {
            musicScaleLeadership = normalizeOrganizationRole(roleData.name) === 'leader'
              && roleData.permissions?.canManageScales === true;
            if (roleData?.permissions?.canManageUsers === true) {
              capabilitiesSet.add('organization.members.manage');
            }
          }
        }
      } catch (e) {
        logger.error(`[organizationAuthorization] Error fetching MusicScale role:`, e);
      }
    }

    // Ownership is authoritative even when a legacy membership role is missing or stale.
    if (isOwner) {
       isActive = true;
       organizationRole = 'owner';
    }

    if (isGlobal) {
       isActive = true;
    }

    // Default owner/admin capabilities if active
    if (isActive && (isOwner || organizationRole === 'admin' || organizationRole === 'owner')) {
       capabilitiesSet.add('organization.settings.manage');
       capabilitiesSet.add('organization.members.manage');
    }

    return {
      context: {
        uid,
        email,
        systemRole,
        organizationRole,
        isActive,
        isOwner,
        capabilities: Array.from(capabilitiesSet),
        ...(musicScaleLeadership ? { musicScaleLeadership } : {})
      }
    };
  } catch (err: any) {
    logger.error("[organizationAuthorization] Error resolving org auth:", err);
    return { statusCode: 503, error: "SERVICE_UNAVAILABLE" };
  }
}
