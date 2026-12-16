import { resolveMemberMusicRoleId } from '../utils/memberMusicRole';
import { composeSpecialtyCatalog, toggleSpecialtySelection } from '../utils/specialtyCatalog';
import { logger } from "../lib/logger";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { getPrimaryDisplayRole, getRoleBadgeStyles } from '../utils/roleResolver';
import { useNavigate, useLocation } from "react-router-dom";
import { doc, updateDoc, collection, setDoc, serverTimestamp, query, where, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { sendResetEmail } from "../services/authService";
import type { UserProfile, Role, Instrument } from "../types";
import { useAuth, useLimits } from "../contexts/AuthContext";
import { useApi } from "../contexts/ApiContext";
import { useMusic } from "../contexts/MusicDataContext";
import { useCapability } from "../hooks/useCapability";
import { evaluateTeamSetup } from "../utils/teamSetup";

import { TeamMemberAccessPolicy, TeamMemberSetupDraft, normalizeSpecialtyIds, TeamMemberSetupPayload } from '../utils/teamMemberSetup';
import { ExistingMemberSetupGuide } from '../components/team/ExistingMemberSetupGuide';
import CanonicalHubInviteModal from '../components/team/CanonicalHubInviteModal';

import { TeamSetupProgressCard } from "../components/team/TeamSetupProgressCard";
import Spinner from "../components/common/Spinner";
import OperationalWorkspaceSkeleton from "../components/common/OperationalWorkspaceSkeleton";
import Card from "../components/common/Card";
import Button from "../components/common/Button";
import ConfirmationModal from "../components/common/ConfirmationModal";
import Modal from "../components/common/Modal";
import Tag from "../components/common/Tag";
import { UserIcon } from "../components/icons/UserIcon";
import { ShieldIcon } from "../components/icons/ShieldIcon";
import { BookOpenIcon } from "../components/icons/BookOpenIcon";
import { MusicNoteIcon } from "../components/icons/MusicNoteIcon";
import { ArrowLeftIcon } from "../components/icons/ArrowLeftIcon";
import { TrashIcon } from "../components/icons/TrashIcon";
import { UserPlusIcon } from "../components/icons/UserPlusIcon";
import { ClipboardListIcon } from "../components/icons/ClipboardListIcon";
import { KeyIcon } from "../components/icons/KeyIcon";
import { CheckIcon } from "../components/icons/CheckIcon";
import { HistoryIcon } from "../components/icons/HistoryIcon";
import { UserUsageBanner } from "../components/billing/UserUsageBanner";
import { useMusicScaleUsage } from "../hooks/useMusicScaleEntitlements";
import { UpgradePlanModal } from "../components/premium/EntitlementGates";
import { Lock } from "lucide-react";
import { canAssignOrganizationRole, canChangeOrganizationRole } from "../utils/roleHierarchy";
import { useToast } from "../contexts/ToastContext";
import { isGlobalPrivilegedUser } from "../hooks/useEcosystemAdmin";

interface TeamSetupNavigationState {
  teamSetupIntent: "add-members" | "configure-existing";
  origin: "first-value-journey";
  returnTo: "/";
}

type TeamSetupIntentDecision =
  | {
      status: "absent";
    }
  | {
      status: "invalid";
    }
  | {
      status: "valid";
      value: TeamSetupNavigationState;
    };

function parseTeamSetupNavigationState(state: unknown): TeamSetupIntentDecision {
  if (state === null || state === undefined) {
    return { status: "absent" };
  }
  if (typeof state !== 'object') {
    return { status: "invalid" };
  }

  const intent = Reflect.get(state, "teamSetupIntent");
  const origin = Reflect.get(state, "origin");
  const returnTo = Reflect.get(state, "returnTo");

  if (intent !== 'add-members' && intent !== 'configure-existing') {
    return { status: "invalid" };
  }
  if (origin !== 'first-value-journey') {
    return { status: "invalid" };
  }
  if (returnTo !== '/') {
    return { status: "invalid" };
  }
  
  return {
    status: "valid",
    value: {
      teamSetupIntent: intent,
      origin,
      returnTo
    }
  };
}


const MailIconComp: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
    />
  </svg>
);

const getRoleStyle = (roleName: string) => {
  const norm = (roleName || '').toLowerCase();
  
  if (norm.includes('ceo')) {
    return {
      icon: UserIcon,
      color: "text-[#FFD700] bg-[#FFD700]/10 border border-[#FFD700]/30 shadow-[0_0_10px_rgba(255,215,0,0.1)]",
      badgeItem: "bg-[#FFD700]/10 text-[#FFD700] border border-[#FFD700]/30 shadow-[0_0_10px_rgba(255,215,0,0.1)]"
    }
  }

  if (norm.includes('dono')) {
    return {
      icon: ShieldIcon,
      color: "text-[#A855F7] bg-[#A855F7]/10 border border-[#A855F7]/30 shadow-[0_0_10px_rgba(168,85,247,0.1)]",
      badgeItem: "bg-[#A855F7]/10 text-[#A855F7] border border-[#A855F7]/30 shadow-[0_0_10px_rgba(168,85,247,0.1)]"
    }
  }

  switch (roleName) {
    case "Administrador":
      return {
        icon: ShieldIcon,
        color: "text-red-500 bg-red-50 dark:bg-red-500/10",
        badgeItem: "bg-red-500/10 text-red-500"
      };
    case "Líder":
      return {
        icon: BookOpenIcon,
        color: "text-amber-500 bg-amber-50 dark:bg-amber-500/10",
        badgeItem: "bg-amber-500/10 text-amber-500"
      };
    case "Ministro":
      return {
        icon: ClipboardListIcon,
        color: "text-purple-500 bg-purple-50 dark:bg-purple-500/10",
        badgeItem: "bg-purple-500/10 text-purple-500"
      };
    case "Músico":
      return {
        icon: MusicNoteIcon,
        color: "text-blue-500 bg-blue-50 dark:bg-blue-500/10",
        badgeItem: "bg-blue-500/10 text-blue-500"
      };
    default:
      return {
        icon: UserIcon,
        color: "text-slate-500 bg-slate-50 dark:bg-white/5",
        badgeItem: "bg-slate-500/10 text-slate-500"
      };
  }
};

const HIERARCHY = [
  "CEO",
  "Dono",
  "Administrador",
  "Líder",
  "Ministro",
  "Músico",
  "Vocal",
  "Visitante",
];

const sortRolesByHierarchy = (roles: Role[]) => {
  return [...roles].sort((a, b) => {
    const indexA = HIERARCHY.indexOf(a.name);
    const indexB = HIERARCHY.indexOf(b.name);
    if (indexA === -1) return 1;
    if (indexB === -1) return -1;
    return indexA - indexB;
  });
};

const getRoleKeyFromName = (roleName: string): string => {
  const name = (roleName || "").toLowerCase();
  if (name.includes("dono") || name === "owner" || name === "ceo" || name.includes("founder")) return "owner";
  if (name.includes("administrador") || name === "admin") return "admin";
  if (name.includes("líder") || name.includes("lider") || name.includes("ministro") || name === "leader") return "leader";
  if (name.includes("músico") || name.includes("musico") || name.includes("vocal") || name === "musician") return "musician";
  return "viewer"; // Default mapping for 'member' or 'viewer'
};

const getRoleKeyFromId = (roleId: string, availableRoles: Role[]): string => {
  const roleName = availableRoles.find(r => r.id === roleId)?.name || "";
  return getRoleKeyFromName(roleName);
};

const getActorOrganizationRoleKey = (
  profile: UserProfile | null | undefined,
  isGlobal: boolean,
  isCurrentOrganizationOwner: boolean,
  isCurrentOrganizationAdmin: boolean,
): string => {
  // AuthContext derives these flags from the canonical MillionsNest access
  // context for the active organization. Prefer them over the legacy global
  // user profile, which can legitimately have no organizationRole at all.
  if (isGlobal || isCurrentOrganizationOwner) return "owner";
  if (isCurrentOrganizationAdmin) return "admin";

  const organizationRole = String(profile?.organizationRole || "").trim().toLowerCase();
  if (organizationRole === "owner") return "owner";
  if (organizationRole === "admin") return "admin";
  // Managers can organize/invite, but role hierarchy changes remain restricted
  // to owner/admin. Keep them below admin instead of accidentally promoting
  // them because of a MusicScale ministry role.
  if (organizationRole === "manager") return "leader";
  return getRoleKeyFromName(profile?.role || "");
};

interface UserDetailsModalProps {
  isOpen: boolean;
  user: UserProfile | null;
  roles: Role[];
  instruments: Instrument[];
  onClose: () => void;
  onSave: (uid: string, data: Partial<UserProfile>) => Promise<void>;
  onDelete: (uid: string) => Promise<void>;
  isSubmitting: boolean;
  allUsers: UserProfile[];
}

const UserDetailsModal: React.FC<UserDetailsModalProps> = ({
  isOpen,
  user,
  roles,
  instruments,
  onClose,
  onSave,
  onDelete,
  isSubmitting,
  allUsers,
}) => {
  const { t, i18n } = useTranslation();
  const {
    user: currentUser,
    userProfile,
    organization,
    isOwner: isCurrentOrganizationOwner,
    isAdmin: isCurrentOrganizationAdmin,
  } = useAuth();
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRoleId, setEditRoleId] = useState("");
  const [editSpecialtyIds, setEditSpecialtyIds] = useState<string[]>([]);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const isGlobal = isGlobalPrivilegedUser(currentUser, userProfile);

  useEffect(() => {
    if (user) {
      setEditName(user.displayName || "");
      setEditEmail(user.email || "");
      setEditRoleId(user.roleId || "");
      setEditSpecialtyIds(user.specialtyIds || []);
      setResetSent(false);
    }
  }, [user, isOpen]);

  if (!user) return null;

  const handleSave = async () => {
    try {
      await onSave(user.uid, {
        displayName: editName.trim(),
        specialtyIds: editSpecialtyIds,
        ...(editRoleId && editRoleId !== (user.roleId || '') ? { roleId: editRoleId } : {}),
      });
      onClose();
    } catch {
      // The save handler reports the failure. Keep the edits available for retry.
    }
  };

  const handleToggleSpecialty = (id: string) => {
    setEditSpecialtyIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );
  };

  const handleSendReset = async () => {
    if (!editEmail) return;
    setIsSendingReset(true);
    try {
      await sendResetEmail(editEmail);
      setResetSent(true);
      setTimeout(() => setResetSent(false), 5000);
    } catch (e) {
      logger.error(e);
      alert(
        "Erro ao enviar e-mail de recuperação. Verifique se o e-mail é válido.",
      );
    } finally {
      setIsSendingReset(false);
    }
  };

  const sortedRoles = sortRolesByHierarchy(roles);
  const currentRole = roles.find((r) => r.id === user.roleId);
  const selectedEditRole = roles.find((r) => r.id === editRoleId);
  const rolePermissionKeys = [
    "canManageUsers",
    "canManageRoles",
    "canManageRepertoire",
    "canManageScales",
    "canManageChords",
    "canViewContent",
  ] as const;

  // Compute hierarchy checks
  const targetRoleKey = getRoleKeyFromId(user.roleId, roles);
  const actorRoleKey = getActorOrganizationRoleKey(userProfile, isGlobal, isCurrentOrganizationOwner, isCurrentOrganizationAdmin);
  const otherOwnersActiveCount = allUsers.filter(u => u.organizationId === userProfile?.organizationId && u.uid !== user.uid && (u.role === 'owner' || u.role === 'Dono' || u.uid === organization?.ownerUserId)).length;

  const roleCtx = {
    isGlobalPrivilegedUser: isGlobal,
    actorSystemRole: userProfile?.systemRole,
    actorOrganizationRole: actorRoleKey,
    targetOrganizationRole: targetRoleKey,
    isSelfChange: user.uid === currentUser?.uid,
    otherOwnersActiveCount
  };

  const checkChange = canChangeOrganizationRole(actorRoleKey, targetRoleKey, targetRoleKey, roleCtx);
  const isRoleEditable = checkChange.canChange;

  const allowedSortedRoles = sortedRoles.filter((r) => {
    const specRoleKey = getRoleKeyFromName(r.name);
    const checkAssign = canAssignOrganizationRole(actorRoleKey, specRoleKey, {
      ...roleCtx,
      newOrganizationRole: specRoleKey
    });
    return checkAssign.canAssign;
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t("users.user_mgmt", "Gestão de Usuário")}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-8 pb-4">
        {/* Header com Avatar */}
        <div className="flex items-center gap-6 p-5 bg-white dark:bg-gray-800/40 rounded-3xl border border-slate-200 dark:border-gray-700 shadow-sm">
          <div className="w-20 h-20 rounded-2xl bg-slate-200 dark:bg-gray-700 flex items-center justify-center overflow-hidden border-2 border-primary/10">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-10 h-10 text-slate-400" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white truncate">
                {user.displayName || t("profile.no_name", "Sem nome")}
              </h3>
              {isGlobal && user.uid === currentUser?.uid && (
                <Tag className="!bg-[#3B82F6]/10 !text-[#3B82F6] font-bold text-[9px] uppercase tracking-wider">
                  {t("users.global_access", "Acesso Global (CEO)")}
                </Tag>
              )}
            </div>
            <p className="text-slate-500 dark:text-gray-400 flex items-center gap-1.5 text-sm">
              <MailIconComp className="w-4 h-4 ml-0.5" />
              {user.email}
            </p>
            <div className="mt-2 flex gap-2">
              <Tag className="!bg-primary/10 !text-primary !font-bold uppercase !text-[10px] tracking-widest">
                {currentRole?.name}
              </Tag>
              {user.specialtyIds && user.specialtyIds.length > 0 && (
                <Tag className="!bg-slate-100 dark:!bg-gray-700 !text-slate-500 dark:!text-gray-400 !text-[10px] font-bold uppercase">
                  {t("users.specialties_count", "{{count}} Especialidades", { count: composeSpecialtyCatalog(instruments).filter(option => option.aliasIds.some(id => user.specialtyIds?.includes(id))).length })}
                </Tag>
              )}
            </div>
          </div>
        </div>

        {/* Formulário Principal */}
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-2 ml-1">
                {t("users.disp_name", "Nome de Exibição")}
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={!isRoleEditable && user.uid !== currentUser?.uid}
                className="input-base disabled:opacity-60 disabled:cursor-not-allowed"
                placeholder={t("profile.full_name", "Seu nome completo")}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-2 ml-1">
                {t("users.profile_email", "E-mail do Perfil")}
              </label>
              <input
                type="email"
                value={editEmail}
                readOnly
                aria-describedby="member-email-hub-hint"
                className="input-base cursor-not-allowed opacity-70"
              />
              <p id="member-email-hub-hint" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t("users.email_managed_by_hub", "E-mail de acesso gerenciado pela conta MillionsNest. Não é alterado aqui.")}
              </p>
            </div>
          </div>
          <div>
              <label className="block text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-2 ml-1">
                {t("users.system_role", "Função no Sistema")}
              </label>
            <select
              value={allowedSortedRoles.some(role => role.id === editRoleId) ? editRoleId : ""}
              onChange={(e) => setEditRoleId(e.target.value)}
              disabled={!isRoleEditable}
              className="input-base px-3 py-2 text-[14px] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              <option value="" disabled>{currentRole?.name || t("roles.no_role", "Sem função")}</option>
              {allowedSortedRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {!isRoleEditable && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1.5 font-semibold flex items-center gap-1 leading-normal bg-amber-500/5 p-2 rounded-lg border border-amber-500/10">
                ⚠️ {checkChange.error || t("users.role_change_error", "Você não pode alterar o cargo de alguém com nível hierárquico igual ou superior ao seu.")}
              </p>
            )}

            {selectedEditRole && (
              <div className="mt-3 rounded-2xl border border-slate-200/70 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("users.role_permissions", "Permissões deste cargo")}
                </p>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {rolePermissionKeys.map((permissionKey) => {
                    const enabled = !!selectedEditRole.permissions?.[permissionKey];
                    return (
                      <div
                        key={permissionKey}
                        className={`flex items-center gap-2 text-xs ${enabled ? "text-slate-700 dark:text-slate-200" : "text-slate-400 dark:text-slate-600"}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${enabled ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"}`}
                        />
                        <span>{t(`teamSetup.existingMember.access.permissionsMap.${permissionKey}`)}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-5 text-slate-400">
                  {t("users.role_permissions_hint", "As permissões são definidas pelo cargo para manter a segurança e o padrão da equipe.")}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Edição de Especialidades */}
        <div>
          <label className="block text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-3 ml-1">
            {t("users.specialties_inst", "Especialidades / Instrumentos")}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {composeSpecialtyCatalog(instruments).map((inst) => {
              const isSelected = inst.aliasIds.some(id => editSpecialtyIds.includes(id));
              const isCellDisabled = !isRoleEditable && user.uid !== currentUser?.uid;
              return (
                <button
                  key={inst.id}
                  onClick={() => setEditSpecialtyIds(ids => toggleSpecialtySelection(ids, inst))}
                  disabled={isCellDisabled}
                  className={`flex items-center justify-between p-3 rounded-xl border text-xs font-bold transition-all duration-200 ${
                    isSelected
                      ? "bg-primary/10 border-primary text-primary shadow-sm"
                      : "bg-white dark:bg-gray-800/40 border-slate-200 dark:border-gray-700 text-slate-500 dark:text-gray-400 hover:border-slate-300"
                  } disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <span className="truncate mr-2">{inst.key.startsWith("custom.") ? inst.name : t(`refinement.specialties.${inst.key}`)}</span>
                  {isSelected && (
                    <CheckIcon className="w-3.5 h-3.5 flex-shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Seção de Senha e Segurança */}
        <div className="p-5 bg-blue-50 dark:bg-blue-900/10 rounded-3xl border border-blue-100 dark:border-blue-900/30">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-center sm:text-left flex-1">
              <h4 className="font-bold text-blue-900 dark:text-blue-300 flex items-center gap-2 justify-center sm:justify-start text-sm">
                <KeyIcon className="w-4 h-4" />
                {t("users.password_reset", "Redefinição de Senha")}
              </h4>
              <p className="text-xs text-blue-700/70 dark:text-blue-400/70 mt-1 leading-relaxed">
                {t("users.password_reset_desc", 'Alterar o e-mail aqui corrige apenas o registro. Se o login original estiver errado, o ideal é Excluir o cadastro e criá-lo novamente com os dados corretos.')}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSendReset}
              disabled={isSendingReset || resetSent}
              className={`whitespace-nowrap transition-all ${resetSent ? "!bg-green-500 !text-white !border-transparent" : ""}`}
            >
              {isSendingReset ? (
                <Spinner size="sm" />
              ) : resetSent ? (
                t("users.email_sent", "E-mail Enviado!")
              ) : (
                t("users.send_pwd_link", "Enviar Link de Senha")
              )}
            </Button>
          </div>
        </div>

        {/* Histórico do Registro */}
        <div className="p-4 bg-slate-50 dark:bg-gray-800/30 rounded-2xl border border-slate-200 dark:border-gray-700/50">
          <h4 className="text-xs font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-2">
            <HistoryIcon className="w-3.5 h-3.5" />
            {t("users.history_title", "Histórico do Registro")}
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] font-bold text-slate-400 dark:text-gray-500 uppercase">
                {t("users.created_at", "Data de Criação")}
              </p>
              <p className="text-sm font-semibold text-slate-700 dark:text-gray-300">
                {user.createdAt
                  ? new Date(user.createdAt).toLocaleString(i18n.language === 'en' ? 'en-US' : i18n.language === 'es' ? 'es-ES' : 'pt-BR', {
                      dateStyle: "long",
                      timeStyle: "short",
                    })
                  : t("users.not_available", "Indisponível")}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-400 dark:text-gray-500 uppercase">
                {t("users.last_modified", "Última Edição")}
              </p>
              <p className="text-sm font-semibold text-slate-700 dark:text-gray-300">
                {user.lastModifiedAt
                  ? new Date(user.lastModifiedAt).toLocaleString(i18n.language === 'en' ? 'en-US' : i18n.language === 'es' ? 'es-ES' : 'pt-BR', {
                      dateStyle: "long",
                      timeStyle: "short",
                    })
                  : t("users.not_edited", "Ainda não editado")}
              </p>
            </div>
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-slate-200 dark:border-gray-700">
          <div>
            {isRoleEditable && user.uid !== currentUser?.uid ? (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="flex items-center gap-2 text-sm font-bold text-red-500 hover:text-red-600 transition-colors px-4 py-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/10"
              >
                <TrashIcon className="w-4 h-4" />
                {t("users.delete_signup", "Excluir Cadastro")}
              </button>
            ) : (
              <div className="text-xs text-slate-400 dark:text-slate-500 italic px-4 py-2">
                {t("users.delete_not_avail", "Exclusão não disponível para este cargo")}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Button
              variant="secondary"
              onClick={onClose}
              className="flex-1 sm:flex-none"
            >
              {t("common.cancel_btn", "Cancelar")}
            </Button>
            <Button
              onClick={handleSave}
              disabled={isSubmitting || !editName.trim() || editName.trim().length > 120 || (!isRoleEditable && user.uid !== currentUser?.uid)}
              className="flex-1 sm:flex-none"
            >
              {isSubmitting ? <Spinner size="sm" /> : t("common.save_changes", "Salvar Alterações")}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmationModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onDelete(user.uid);
          onClose();
        }}
        title={t("users.delete_user_title", "Excluir Usuário?")}
        message={t("users.delete_user_desc", "Tem certeza que deseja remover {{name}}? Se houver erro crítico no login, excluir e recriar é a opção mais segura.", { name: user.displayName || user.email })}
        confirmText={t("users.delete_user_confirm", "Sim, Excluir")}
      />
    </Modal>
  );
};

interface RoleCardProps {
  role: Role;
  count: number;
  onSelect: (role: Role) => void;
}

const RoleCard: React.FC<RoleCardProps> = ({ role, count, onSelect }) => {
  const { t } = useTranslation();
  const style = getRoleStyle(role.name);
  const Icon = style.icon;

  return (
    <Card
      onClick={() => onSelect(role)}
      className="p-6 cursor-pointer group transition-all duration-300 hover:border-slate-300 dark:hover:border-white/10 hover:shadow-sm active:scale-[0.99] flex flex-col justify-between min-h-[160px]"
    >
      <div className="flex items-start gap-4">
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 ${style.color}`}
        >
          <Icon className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-[18px] font-bold text-slate-900 dark:text-white tracking-tight">
            <button type="button" className="min-h-11 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400">{role.name}</button>
          </h3>
          <p className="text-[13px] text-slate-500 mt-1 leading-snug">
            {role.description}
          </p>
        </div>
      </div>
      <div className="flex justify-between items-center mt-6 pt-4 border-t border-slate-100 dark:border-white/5">
        <span className="text-[12px] font-bold uppercase tracking-wider text-slate-400">
          {t("users.total_users", "Total de Usuários")}
        </span>
        <span className="px-2.5 py-1 text-[12px] font-bold bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 rounded-md">
          {count}
        </span>
      </div>
    </Card>
  );
};

export const InviteMemberModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  role: Role;
}> = ({ isOpen, onClose, role }) => (
  <CanonicalHubInviteModal
    isOpen={isOpen}
    onClose={onClose}
    musicScaleRole={role}
  />
);

const AddUsersToRoleModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  role: Role;
  allUsers: UserProfile[];
  onAdd: (uids: string[]) => Promise<void>;
}> = ({ isOpen, onClose, role, allUsers, onAdd }) => {
  const { t } = useTranslation();
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showInvite, setShowInvite] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedUids([]);
      setSearch("");
      setShowInvite(false);
    }
  }, [isOpen]);

  const filteredUsers = allUsers.filter(u => 
    u.roleId !== role.id && 
    (u.displayName?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase()))
  );

  const toggleUser = (uid: string) => {
    setSelectedUids(prev => prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onAdd(selectedUids);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  if (showInvite) {
     return <InviteMemberModal isOpen={true} onClose={() => setShowInvite(false)} role={role} />;
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("users.role_picker.title", { role: role.name })}>
       <div className="space-y-4">
          <input
            type="text"
            aria-label={t("users.members_search")}
            placeholder={t("users.members_search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-base text-sm"
          />
          <div className="max-h-60 overflow-y-auto space-y-2 border border-slate-200 dark:border-white/10 rounded-xl p-2">
            {filteredUsers.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-4">{t("users.role_picker.empty")}</p>
            ) : (
              filteredUsers.map(u => (
                <label key={u.uid} className={`flex min-h-11 items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-primary ${selectedUids.includes(u.uid) ? 'bg-primary/10' : 'hover:bg-slate-100 dark:hover:bg-white/5'}`}>
                   <input type="checkbox" checked={selectedUids.includes(u.uid)} onChange={() => toggleUser(u.uid)} className="rounded border-slate-300 text-primary focus:ring-primary h-5 w-5 shrink-0" />
                   <div className="flex-1 min-w-0">
                     <p className="text-sm font-bold truncate text-slate-900 dark:text-white">{u.displayName}</p>
                     <p className="text-xs text-slate-500 truncate">{u.email}</p>
                   </div>
                   <div className="text-xs text-slate-500 dark:text-slate-300 capitalize">{u.role || t("users.role_picker.no_role")}</div>
                </label>
              ))
            )}
          </div>
          <div className="flex flex-wrap justify-between items-center gap-3 mt-4 border-t border-slate-200 dark:border-white/10 pt-4">
             <button type="button" onClick={() => setShowInvite(true)} className="min-h-11 rounded-lg px-2 text-sm font-semibold text-primary hover:text-primary-dark transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400">
                + {t("users.role_picker.invite")}
             </button>
             <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                <Button variant="secondary" onClick={onClose} size="sm" className="min-h-11">{t("common.cancel")}</Button>
                <Button onClick={handleSave} disabled={isSaving || selectedUids.length === 0} size="sm" className="min-h-11">
                   {isSaving ? <Spinner size="sm" /> : t("users.role_picker.add", { count: selectedUids.length })}
                </Button>
             </div>
          </div>
       </div>
    </Modal>
  );
};

interface UserManagementViewProps {
  role: Role;
  initialUsers: UserProfile[];
  allUsers: UserProfile[];
  allRoles: Role[];
  instruments: Instrument[];
  onBack: () => void;
  refreshUsers: () => void;
}

const UserManagementView: React.FC<UserManagementViewProps> = ({
  role,
  initialUsers,
  allUsers,
  allRoles,
  instruments,
  onBack,
  refreshUsers,
}) => {
  const { t } = useTranslation();
  const {
    user: currentUser,
    userProfile,
    permissions,
    organization,
    isOwner: isCurrentOrganizationOwner,
    isAdmin: isCurrentOrganizationAdmin,
  } = useAuth();
  const { error: toastError, success: toastSuccess } = useToast();
  const isGlobal = isGlobalPrivilegedUser(currentUser, userProfile);
  const { usage, limits: musicScaleLimits } = useMusicScaleUsage();
  
  // Use MusicScale entitlements limits override if available
  const currentMembersCount = usage?.users ?? allUsers.length;
  const maxMembers = musicScaleLimits?.users !== undefined ? musicScaleLimits.users : -1;
  const isOverLimit = maxMembers !== -1 && currentMembersCount >= maxMembers;
  
  const api = useApi();
  const navigate = useNavigate();
  const [users, setUsers] = useState(initialUsers);
  const [changedUsers, setChangedUsers] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Novo Estado para o Modal de Detalhes
  const [selectedUserForDetail, setSelectedUserForDetail] =
    useState<UserProfile | null>(null);

  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<"delete" | "changeRole" | null>(
    null,
  );
  const [newRoleId, setNewRoleId] = useState("");
  const [showLimitModal, setShowLimitModal] = useState(false);

  const canEditRoles =
    isGlobal ||
    isCurrentOrganizationOwner ||
    isCurrentOrganizationAdmin ||
    !!permissions?.manageMembers;

  const handleUpdateMemberRole = async (memberId: string, newRole: string) => {
    try {
      const targetUser = allUsers.find(u => u.uid === memberId);
      const targetRoleKey = getRoleKeyFromId(targetUser?.roleId || "", allRoles);
      const actorRoleKey = getActorOrganizationRoleKey(userProfile, isGlobal, isCurrentOrganizationOwner, isCurrentOrganizationAdmin);
      const otherOwnersActiveCount = allUsers.filter(u => u.organizationId === userProfile?.organizationId && u.uid !== memberId && (u.role === 'owner' || u.role === 'Dono' || u.uid === organization?.ownerUserId)).length;

      const roleCtx = {
        isGlobalPrivilegedUser: isGlobal,
        actorSystemRole: userProfile?.systemRole,
        actorOrganizationRole: actorRoleKey,
        targetOrganizationRole: targetRoleKey,
        isSelfChange: memberId === currentUser?.uid,
        otherOwnersActiveCount
      };

      const checkChange = canChangeOrganizationRole(actorRoleKey, targetRoleKey, newRole, roleCtx);
      if (!checkChange.canChange) {
        toastError(checkChange.error || "Operação não permitida.");
        return;
      }

      // 1. Atualizar banco de dados via repository customizado (que atualiza 'users' e 'organization_members' corretamente garantindo o Sync)
      try {
        let finalRoleName = newRole;
        if (newRole.startsWith("role_")) {
           const newTargetRoleKey = getRoleKeyFromId(newRole, allRoles);
           finalRoleName = {
              owner: "owner",
              admin: "admin",
              leader: "leader",
              musician: "musician",
              viewer: "viewer"
           }[newTargetRoleKey] || newTargetRoleKey;
        }

        // Identify the exact matching role ID if needed for roleId mapping
        const matchingRole = allRoles.find(r => r.id === newRole || getRoleKeyFromName(r.name) === finalRoleName);
        const roleIdToSave = matchingRole ? matchingRole.id : newRole;

        await api.users.update(memberId, { 
          roleId: roleIdToSave,
          musicscaleRole: finalRoleName
        });
      } catch (err: any) {
        toastError(err?.message || "Erro de permissão no Firebase ao atualizar o cargo.");
        return;
      }
      const orgId = userProfile?.organizationId || currentUser?.uid;
      
      // Write audit log
      try {
        const auditRef = doc(collection(db, "audits"));
        await setDoc(auditRef, {
          action: "ROLE_UPDATE",
          targetCollection: "users",
          targetId: memberId,
          details: {
            oldRole: targetUser?.role || "viewer",
            newRole: newRole,
            actorRole: userProfile?.role || "viewer",
            isGlobal: isGlobal
          },
          user: {
            uid: currentUser?.uid,
            displayName: userProfile?.displayName,
            photoURL: userProfile?.photoURL
          },
          organizationId: orgId,
          timestamp: serverTimestamp()
        });
      } catch (logErr) {
        logger.error("Erro ao registrar log de auditoria operacional", logErr);
      }

      // 3. Atualizar o estado local
      setUsers((prev) => prev.map((u) => (u.uid === memberId ? { ...u, role: newRole } : u)));
      
      // Also update allUsers if needed
      if (allUsers) {
        const uToUpdate = allUsers.find(u => u.uid === memberId);
        if (uToUpdate) uToUpdate.role = newRole;
      }

      toastSuccess("Cargo atualizado com sucesso!");
      refreshUsers();
    } catch (e) {
      console.error("Erro ao atualizar função", e);
      toastError("Erro ao atualizar a função do membro.");
    }
  };

  const sortedAllRoles = useMemo(
    () => sortRolesByHierarchy(allRoles),
    [allRoles],
  );

  useEffect(() => {
    setUsers(initialUsers);
  }, [initialUsers]);

  const handleRoleChange = (uid: string, newRoleId: string) => {
    setUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, roleId: newRoleId } : u)),
    );
    setChangedUsers((prev) => ({ ...prev, [uid]: newRoleId }));
  };

  const handleSaveChanges = async () => {
    if (!api) return;
    setIsSaving(true);
    try {
      const updates = Object.keys(changedUsers).map((uid) => {
        const newRoleId = changedUsers[uid];
        let finalRoleName = newRoleId;
        if (newRoleId.startsWith("role_")) {
          const newTargetRoleKey = getRoleKeyFromId(newRoleId, allRoles);
          finalRoleName = {
              owner: "owner",
              admin: "admin",
              leader: "leader",
              musician: "musician",
              viewer: "viewer"
          }[newTargetRoleKey] || newTargetRoleKey;
        }

        const matchingRole = allRoles.find(r => r.id === newRoleId || getRoleKeyFromName(r.name) === finalRoleName);
        const roleIdToSave = matchingRole ? matchingRole.id : newRoleId;
        
        return api.users.update(uid, { roleId: roleIdToSave, musicscaleRole: finalRoleName });
      });
      await Promise.all(updates);
      setChangedUsers({});
      refreshUsers();
    } catch (error) {
      logger.error("Failed to save user roles", error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateUserProfile = async (
    uid: string,
    data: Partial<UserProfile>,
  ) => {
    if (!api) return;
    setIsSaving(true);
    try {
      if (data.roleId) {
        const targetUser = allUsers.find(u => u.uid === uid);
        if (targetUser) {
          const currentTargetRoleKey = getRoleKeyFromId(targetUser.roleId || "", allRoles);
          const newTargetRoleKey = getRoleKeyFromId(data.roleId, allRoles);

          const actorRoleKey = getActorOrganizationRoleKey(userProfile, isGlobal, isCurrentOrganizationOwner, isCurrentOrganizationAdmin);
          const otherOwnersActiveCount = allUsers.filter(u => u.organizationId === userProfile?.organizationId && u.uid !== uid && (u.role === 'owner' || u.role === 'Dono' || u.uid === organization?.ownerUserId)).length;

          const roleCtx = {
            isGlobalPrivilegedUser: isGlobal,
            actorSystemRole: userProfile?.systemRole,
            actorOrganizationRole: actorRoleKey,
            targetOrganizationRole: currentTargetRoleKey,
            isSelfChange: uid === currentUser?.uid,
            otherOwnersActiveCount
          };

          const checkChange = canChangeOrganizationRole(actorRoleKey, currentTargetRoleKey, newTargetRoleKey, roleCtx);
          if (!checkChange.canChange) {
            toastError(checkChange.error || "Operação de alteração de cargo não autorizada.");
            return;
          }

          // Keep text-based role state updated
          const finalRoleName = {
            owner: "owner",
            admin: "admin",
            leader: "leader",
            musician: "musician",
            viewer: "viewer"
          }[newTargetRoleKey] || newTargetRoleKey;

          data.musicscaleRole = finalRoleName;
          // IMPORTANT: Do NOT touch organizationRole (managed strictly by MillionsNest)

          // We don't need manual org-member update here because api.users.update already handles it.
          // The repository will safely apply to the member doc without polluting organizationRole.

          // Log into audits
          try {
            const auditRef = doc(collection(db, "audits"));
            await setDoc(auditRef, {
              action: "PROFILE_UPDATE_ROLE",
              targetCollection: "users",
              targetId: uid,
              details: {
                oldRole: targetUser?.role || "viewer",
                newRole: finalRoleName,
                actorRole: userProfile?.role || "viewer",
                isGlobal: isGlobal
              },
              user: {
                uid: currentUser?.uid,
                displayName: userProfile?.displayName,
                photoURL: userProfile?.photoURL
              },
              organizationId: userProfile?.organizationId,
              timestamp: serverTimestamp()
            });
          } catch (logErr) {}
        }
      }

      await api.users.update(uid, data);
      refreshUsers();
      toastSuccess("Cadastro atualizado com sucesso!");
    } catch (error) {
      logger.error("Failed to update user", error);
      toastError("Erro ao atualizar o perfil do usuário.");
    } finally {
      setIsSaving(false);
    }
  };

  const removeMemberViaHub = async (memberId: string) => {
    if (!currentUser) throw new Error(t("users.auth_error", "Usuário não autenticado."));
    if (memberId === currentUser.uid) throw new Error("SELF_REMOVAL_REQUIRES_LEAVE_COMMAND");
    const organizationId = userProfile?.activeOrganizationId || userProfile?.primaryOrganizationId || userProfile?.organizationId;
    if (!organizationId) throw new Error("ORGANIZATION_CONTEXT_REQUIRED");

    const idToken = await currentUser.getIdToken();
    const response = await fetch(`/api/orgs/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(memberId)}`, {
      method: "DELETE",
      headers: { "Authorization": `Bearer ${idToken}` }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.success !== true || !["MEMBER_REMOVED", "ALREADY_REMOVED"].includes(data?.reasonCode)) {
      throw new Error(data?.reasonCode || data?.error || "MEMBER_REMOVAL_FAILED");
    }
    return data;
  };

  const handleRemoveMember = async (memberId: string) => {
    if (memberId === currentUser?.uid || !api) return;
    setIsSaving(true);
    try {
      await removeMemberViaHub(memberId);
      setUsers((prev) => prev.filter((u) => u.uid !== memberId));
      refreshUsers();
      toastSuccess("Membro removido da organização.");
    } catch (error: any) {
      logger.error("Failed to remove user", error);
      toastError(error?.message || "Erro ao remover o usuário.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteUser = async (uid: string) => {
    handleRemoveMember(uid);
  };

  const handleToggleSelectionMode = () => {
    setIsSelectionMode((prev) => !prev);
    setSelectedUserIds([]);
  };

  const handleUserSelect = (uid: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleAddUsers = async (uids: string[]) => {
    if (!api) return;
    setIsSaving(true);
    try {
      const newTargetRoleKey = getRoleKeyFromId(role.id, allRoles);
      const finalRoleName = {
            owner: "owner",
            admin: "admin",
            leader: "leader",
            musician: "musician",
            viewer: "viewer"
      }[newTargetRoleKey] || newTargetRoleKey;
      await api.users.updateMany(uids, { roleId: role.id, musicscaleRole: finalRoleName });
      refreshUsers();
      setIsAddModalOpen(false);
    } catch (error) {
      logger.error("Failed to add users", error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleBulkActionConfirm = async () => {
    if (!bulkAction || selectedUserIds.length === 0 || !api) return;
    setIsSaving(true);
    try {
      if (bulkAction === "delete") {
        await Promise.all(selectedUserIds.map((uid) => removeMemberViaHub(uid)));
      } else if (bulkAction === "changeRole" && newRoleId) {
        await Promise.all(selectedUserIds.map((uid) => handleUpdateMemberRole(uid, newRoleId)));
      }
      refreshUsers();
      setIsSelectionMode(false);
      setSelectedUserIds([]);
    } catch (error) {
      logger.error("Bulk action failed", error);
    } finally {
      setIsSaving(false);
      setBulkAction(null);
      setNewRoleId("");
    }
  };

  const hasChanges = Object.keys(changedUsers).length > 0;
  const roleStyle = getRoleStyle(role.name);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <Button
          onClick={onBack}
          variant="secondary"
          size="md"
          leftIcon={<ArrowLeftIcon className="w-5 h-5" />}
        >
          {t("users.back", "Voltar")}
        </Button>
        {isSelectionMode ? (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
            <Button variant="secondary" onClick={handleToggleSelectionMode}>
              {t("common.cancel_btn", "Cancelar")}
            </Button>
            <Button
              onClick={() => setBulkAction("changeRole")}
              disabled={selectedUserIds.length === 0}
            >
              {t("users.change_role", "Alterar Função")}
            </Button>
            <Button
              variant="danger"
              onClick={() => setBulkAction("delete")}
              disabled={selectedUserIds.length === 0}
            >
              {t("users.delete_bulk", "Excluir ({{count}})", { count: selectedUserIds.length })}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
            {hasChanges && (
              <Button onClick={handleSaveChanges} disabled={isSaving}>
                {isSaving ? <Spinner size="sm" /> : t("common.save_changes", "Salvar Alterações")}
              </Button>
            )}
            <Button onClick={handleToggleSelectionMode} variant="secondary">
              {t("users.select", "Selecionar")}
            </Button>
            <Button
              onClick={
                isOverLimit
                  ? () => setShowLimitModal(true)
                  : () => setIsAddModalOpen(true)
              }
              leftIcon={isOverLimit ? <Lock className="w-4 h-4 text-amber-500" /> : <UserPlusIcon className="w-4 h-4" />}
              variant="secondary"
            >
              {t("users.add_existing_user", "Adicionar existente")}
            </Button>
            <Button
              onClick={
                isOverLimit
                  ? () => setShowLimitModal(true)
                  : () => setIsInviteModalOpen(true)
              }
              leftIcon={isOverLimit ? <Lock className="w-4 h-4 text-amber-500" /> : <UserPlusIcon className="w-4 h-4" />}
              variant={isOverLimit ? "secondary" : "primary"}
            >
              {t("users.invite_user", "Convidar pessoa")}
            </Button>
          </div>
        )}
      </div>
      <Card className="p-6">
        <div className="flex items-center gap-4 mb-6">
          {React.createElement(roleStyle.icon, {
            className: "w-8 h-8 text-primary dark:text-primary-light",
          })}
          <div>
            <h2 className="text-2xl font-bold text-slate-800 dark:text-white">
              {t("users.managing_role", "Gerenciando: {{name}}", { name: role.name })}
            </h2>
            <p className="text-slate-500 dark:text-gray-400">
              {role.description}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {users.length > 0 ? (
            users.map((user) => (
              <div
                key={user.uid}
                onClick={() =>
                  isSelectionMode
                     ? handleUserSelect(user.uid)
                     : setSelectedUserForDetail(user)
                }
                className={`flex flex-col sm:flex-row items-center justify-between p-4 rounded-[1.5rem] transition-all duration-300 cursor-pointer group ${selectedUserIds.includes(user.uid) ? "bg-primary/20 ring-2 ring-primary border-transparent" : "bg-surface border border-slate-200/60 dark:border-white/5 hover:shadow-apple-hover"}`}
              >
                <div className="flex items-center gap-4 mb-4 sm:mb-0 w-full">
                  {isSelectionMode && (
                    <input
                      type="checkbox"
                      checked={selectedUserIds.includes(user.uid)}
                      aria-label={`${t("library.select", "Selecionar")}: ${user.displayName || user.email}`}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => handleUserSelect(user.uid)}
                      className="h-5 w-5 rounded bg-slate-200 dark:bg-gray-700 border-slate-300 dark:border-gray-600 text-primary focus:ring-primary-dark"
                    />
                  )}
                  <div className="flex-shrink-0 w-12 h-12 rounded-full bg-slate-200 dark:bg-gray-700 flex items-center justify-center border-2 border-transparent group-hover:border-primary/20 transition-all">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt="User"
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      <UserIcon className="w-6 h-6" />
                    )}
                  </div>
                  {/* Container de Infos do Membro */}
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-sm font-semibold text-slate-800 dark:text-white truncate flex items-center flex-wrap gap-1">
                      <button type="button" className="min-h-11 max-w-full truncate rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400">{user.displayName || t("profile.user", "Usuário")}</button> {user.uid === currentUser?.uid && <span className="text-slate-400 font-normal">{t("profile.you_label", "(Você)")}</span>}
                      
                      {/* Tag Visual do Cargo */}
                      {(() => {
                        const displayRole = getPrimaryDisplayRole(user, organization);
                        const tagStyleClass = getRoleBadgeStyles(displayRole.badgeVariant);

                        return (
                          <span className={`ml-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${tagStyleClass}`}>
                            {displayRole.label}
                          </span>
                        );
                      })()}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-gray-400 break-all mt-0.5">{user.email}</span>
                  </div>
                </div>
                {!isSelectionMode && (
                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <div className="hidden sm:block">
                      <Tag className="!bg-primary/10 !text-primary !text-[10px] font-bold uppercase">
                        {t("users.view_details", "Ver Detalhes")}
                      </Tag>
                    </div>

                    {/* Ações / Options */}
                    {user.uid !== currentUser?.uid && canEditRoles && (() => {
                      const targetRoleKey = getRoleKeyFromId(user.roleId || "", allRoles);
                      const actorRoleKey = getActorOrganizationRoleKey(userProfile, isGlobal, isCurrentOrganizationOwner, isCurrentOrganizationAdmin);
                      const otherOwnersActiveCount = (allUsers || users).filter(u => u.organizationId === userProfile?.organizationId && u.uid !== user.uid && (u.role === 'owner' || u.role === 'Dono' || u.uid === organization?.ownerUserId)).length;

                      const roleCtx = {
                        isGlobalPrivilegedUser: isGlobal,
                        actorSystemRole: userProfile?.systemRole,
                        actorOrganizationRole: actorRoleKey,
                        targetOrganizationRole: targetRoleKey,
                        isSelfChange: false,
                        otherOwnersActiveCount
                      };

                      const checkChange = canChangeOrganizationRole(actorRoleKey, targetRoleKey, targetRoleKey, roleCtx);
                      const isEditable = checkChange.canChange;

                      if (!isEditable) {
                        return (
                          <div className="text-xs text-slate-400 dark:text-slate-500 italic bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1">
                            {t("users.read_only", "Apenas Leitura")}
                          </div>
                        );
                      }

                      return (
                        <div className="flex items-center gap-3">
                          <select
                            aria-label={`${t("users.user_mgmt", "Gestão de Usuário")}: ${user.displayName || user.email}`}
                            value={getRoleKeyFromId(user.roleId || "", allRoles)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              handleUpdateMemberRole(user.uid, e.target.value)
                            }
                            className="min-h-11 min-w-0 max-w-full bg-slate-50 border border-slate-200 dark:bg-white/5 dark:border-white/10 text-slate-700 dark:text-[#F5F7FA] text-sm rounded-lg px-2 py-1.5 focus:border-blue-500 dark:focus:border-blue-500 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
                          >
                            <option value="owner">{t("roles.owner", "Dono")}</option>
                            <option value="admin">{t("roles.admin", "Administrador")}</option>
                            <option value="leader">{t("roles.leader", "Líder / Ministro")}</option>
                            <option value="musician">{t("roles.musician", "Músico / Vocal")}</option>
                            <option value="viewer">{t("roles.viewer", "Visitante")}</option>
                          </select>
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              if (window.confirm(t("users.remove_confirm", "Deseja realmente remover este usuário da equipe?"))) {
                                handleDeleteUser(user.uid);
                              }
                            }} 
                            type="button" className="min-h-11 rounded-lg px-2 text-xs text-red-600 dark:text-red-400 hover:text-red-500 font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
                          >
                            {t("users.delete", "Excluir")}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="text-center text-slate-500 dark:text-gray-400 py-8">
              {t("users.no_users_found", "Nenhum usuário encontrado nesta função.")}
            </p>
          )}
        </div>
      </Card>

      {/* Modal de Detalhes do Usuário */}
      <UserDetailsModal
        isOpen={!!selectedUserForDetail}
        user={selectedUserForDetail}
        roles={allRoles}
        instruments={instruments}
        onClose={() => setSelectedUserForDetail(null)}
        onSave={handleUpdateUserProfile}
        onDelete={handleDeleteUser}
        isSubmitting={isSaving}
        allUsers={allUsers || users}
      />

      <ConfirmationModal
        isOpen={bulkAction === "delete"}
        onClose={() => setBulkAction(null)}
        onConfirm={handleBulkActionConfirm}
        title={t("users.bulk_delete_title", "Excluir {{count}} Usuários", { count: selectedUserIds.length })}
        message={t("users.bulk_delete_desc", "Tem certeza que deseja excluir os {{count}} usuários selecionados? Esta ação removerá apenas o perfil do banco de dados.", { count: selectedUserIds.length })}
        isLoading={isSaving}
      />
      <Modal
        isOpen={bulkAction === "changeRole"}
        onClose={() => setBulkAction(null)}
        title={t("users.bulk_role_title", "Alterar Função de {{count}} Usuários", { count: selectedUserIds.length })}
      >
        <div className="space-y-4">
          <p>{t("users.bulk_role_desc", "Selecione a nova função para os usuários selecionados.")}</p>
          <select
            value={newRoleId}
            onChange={(e) => setNewRoleId(e.target.value)}
            className="input-base"
          >
            <option value="" disabled>
              {t("users.select_role_placeholder", "Selecione uma função...")}
            </option>
            {sortedAllRoles
              .filter((r) => r.id !== role.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </div>
        <div className="mt-5 sm:mt-4 sm:flex sm:flex-row-reverse">
          <Button
            onClick={handleBulkActionConfirm}
            disabled={isSaving || !newRoleId}
          >
            {isSaving ? <Spinner size="sm" /> : t("users.confirm_role_change", "Confirmar Alteração")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => setBulkAction(null)}
            className="mt-3 w-full sm:mt-0 sm:w-auto"
          >
            {t("common.cancel_btn", "Cancelar")}
          </Button>
        </div>
      </Modal>
      <AddUsersToRoleModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        role={role}
        allUsers={allUsers}
        onAdd={handleAddUsers}
      />
      <CanonicalHubInviteModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        musicScaleRole={role}
      />
      <UpgradePlanModal 
        isOpen={showLimitModal} 
        onClose={() => setShowLimitModal(false)}
        featureKey={"usersLimit" as any} 
      />
    </div>
  );
};

const UsersPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user: currentUser,
    userProfile,
    effectiveOrganizationId,
    organization,
    isOwner: isCurrentOrganizationOwner,
    isAdmin: isCurrentOrganizationAdmin,
  } = useAuth();
  const { roles, instruments, loading: musicDataLoading } = useMusic();
  const api = useApi();
  const { hasCapability } = useCapability();
  const { success: toastSuccess, error: toastError } = useToast();
  const managementSectionRef = useRef<HTMLDivElement>(null);
  const consumedIntentLocationKeyRef = useRef<string | null>(null);
  const activeScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const directoryScope = effectiveOrganizationId ? `${currentUser?.uid || ''}:${effectiveOrganizationId}` : null;
  const directoryScopeRef = useRef(directoryScope);
  directoryScopeRef.current = directoryScope;
  const directoryRequestRef = useRef(0);
  const [loadedDirectoryScope, setLoadedDirectoryScope] = useState<string | null>(null);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [joinRequests, setJoinRequests] = useState<any[]>([]);
  const isGlobal = isGlobalPrivilegedUser(currentUser, userProfile);

  const [isExistingMemberSetupOpen, setIsExistingMemberSetupOpen] = useState(false);
  const [isHubInviteOpen, setIsHubInviteOpen] = useState(false);
  const setupDetails = useCallback((node: HTMLDetailsElement | null) => {
    if (!node) return;
    if (!window.matchMedia) {
      node.open = true;
      return;
    }
    const desktop = window.matchMedia("(min-width: 768px)");
    const syncDetails = () => { node.open = desktop.matches; };
    syncDetails();
    desktop.addEventListener("change", syncDetails);
    return () => desktop.removeEventListener("change", syncDetails);
  }, []);
  const [membersSearch, setMembersSearch] = useState("");
  const [selectedMemberForDetail, setSelectedMemberForDetail] = useState<UserProfile | null>(null);
  const [isMemberSubmitting, setIsMemberSubmitting] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const [showContextualGuide, setShowContextualGuide] = useState(false);
  const [returnToPath, setReturnToPath] = useState<string | null>(null);

  const resolveAccessPolicy = (member: UserProfile): TeamMemberAccessPolicy => {
    const isCurrentUser = member.uid === currentUser?.uid;
    const isMemberOwner = member.uid === organization?.ownerUserId || getRoleKeyFromId(member.roleId || "", roles) === "owner" || member.role === "Dono";
    
    const actorRoleKey = getActorOrganizationRoleKey(userProfile, isGlobal, isCurrentOrganizationOwner, isCurrentOrganizationAdmin);
    const currentTargetRoleKey = getRoleKeyFromId(member.roleId || "", roles);
    
    const otherOwnersActiveCount = allUsers.filter(u => u.organizationId === userProfile?.organizationId && u.uid !== member.uid && (getRoleKeyFromId(u.roleId || "", roles) === 'owner' || u.role === 'Dono' || u.uid === organization?.ownerUserId)).length;

    const roleCtx = {
      isGlobalPrivilegedUser: isGlobal,
      actorSystemRole: userProfile?.systemRole,
      actorOrganizationRole: actorRoleKey,
      targetOrganizationRole: currentTargetRoleKey,
      isSelfChange: false,
      otherOwnersActiveCount
    };

    const changeDecision = canChangeOrganizationRole(actorRoleKey, currentTargetRoleKey, currentTargetRoleKey, roleCtx);
    const canEditByHierarchy = changeDecision.canChange;

    let canEditAccess = true;
    let lockReason: "owner" | "self" | "hierarchy" | null = null;
    let reason = '';

    if (isCurrentUser) {
      canEditAccess = false;
      lockReason = "self";
      reason = t('teamSetup.existingMember.access.currentUserExplanation');
    } else if (isMemberOwner) {
      canEditAccess = false;
      lockReason = "owner";
      reason = t('teamSetup.existingMember.access.ownerExplanation');
    } else if (!canEditByHierarchy) {
      canEditAccess = false;
      lockReason = "hierarchy";
      reason = changeDecision.error || t('roles.cannot_manage_role');
    } else {
      lockReason = null;
    }

    const allowedRoleIds = roles.filter(r => {
      const targetRoleKey = getRoleKeyFromId(r.id, roles);
      if (targetRoleKey === 'owner' || r.name === 'Dono' || r.name === 'Owner' || r.name === 'CEO') return false;
      
      const assignCtx = {
        ...roleCtx,
        newOrganizationRole: targetRoleKey
      };
      
      const assignDecision = canAssignOrganizationRole(actorRoleKey, targetRoleKey, assignCtx);
      return assignDecision.canAssign;
    }).map(r => r.id);

    return {
      canEditAccess,
      lockReason,
      reason,
      allowedRoleIds
    };
  };

  const handleSaveTeamSetup = async (draft: TeamMemberSetupDraft) => {
    const member = allUsers.find(u => u.uid === draft.userId);
    if (!member) throw new Error("Membro não encontrado");

    if (draft.roleId && draft.roleId !== member.roleId) {
      const policy = resolveAccessPolicy(member);
      const isRoleAllowed = policy.allowedRoleIds.includes(draft.roleId);
      const isTryingToAssignOwner = getRoleKeyFromId(draft.roleId, roles) === "owner";

      if (!policy.canEditAccess || policy.lockReason !== null || !isRoleAllowed || isTryingToAssignOwner) {
        throw new Error("TEAM_ACCESS_POLICY_CHANGED");
      }
    }

    const specialtyIds = normalizeSpecialtyIds(draft.specialtyIds || []);
    const payload: TeamMemberSetupPayload = { specialtyIds };

    if (draft.roleId && draft.roleId !== member.roleId) {
      payload.roleId = draft.roleId;
      payload.musicscaleRole = getRoleKeyFromId(draft.roleId, roles);
    }

    await api.users.update(draft.userId, payload);
    await fetchUsers();
    toastSuccess(t('teamSetup.existingMember.successToast'));
  };


  const fetchJoinRequests = async () => {
    const organizationId = effectiveOrganizationId;
    if (!organizationId || !directoryScope) return;
    const scope = directoryScope;
    try {
      const q = query(
        collection(db, 'organizations', organizationId, 'join_requests'),
        where('status', '==', 'pending')
      );
      const snap = await getDocs(q);
      if (directoryScopeRef.current === scope) setJoinRequests(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {
      logger.error("Failed to load canonical join requests", e);
      if (directoryScopeRef.current === scope) setJoinRequests([]);
    }
  };

  const handleProcessRequest = async (req: any, approve: boolean) => {
    try {
      if (!currentUser) throw new Error(t("users.auth_error", "Usuário não autenticado."));
      const organizationId = effectiveOrganizationId;
      const requestId = typeof req?.requestId === 'string' ? req.requestId : req?.id;
      if (!organizationId || typeof requestId !== 'string' || !requestId) {
        throw new Error(t("users.join_request_invalid", "Solicitação inválida."));
      }
      const idToken = await currentUser.getIdToken();
      const action = approve ? 'approve' : 'reject';
      const response = await fetch(`/api/orgs/${encodeURIComponent(organizationId)}/join-requests/${encodeURIComponent(requestId)}/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${idToken}`
        },
        body: JSON.stringify({})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success !== true) {
        throw new Error(data?.reasonCode || data?.error || t("users.join_request_error", "Erro ao processar solicitação."));
      }
      await fetchJoinRequests();
      await fetchUsers();
      toastSuccess(approve
        ? t("users.join_request_approved", "Solicitação aprovada com sucesso.")
        : t("users.join_request_rejected", "Solicitação rejeitada."));
    } catch (e: any) {
      logger.error("Failed to process canonical join request", e);
      toastError(e?.message || t("users.join_request_error", "Erro ao processar solicitação."));
    }
  };

  const fetchUsers = async () => {
    if (!api || !directoryScope || directoryScopeRef.current !== directoryScope) return;
    const scope = directoryScope;
    const request = ++directoryRequestRef.current;
    const isCurrent = () => directoryScopeRef.current === scope && directoryRequestRef.current === request;
    if (!selectedRole) setLoading(true);
    setError(null);
    try {
      const userProfiles = await api.users.list();
      if (!isCurrent()) return;
      const normalizedProfiles = userProfiles.map(u => ({
        ...u, roleId: resolveMemberMusicRoleId(u, roles)
      }));
      setAllUsers(normalizedProfiles);
    } catch (err) {
      if (!isCurrent()) return;
      setError(t("users.load_err", "Falha ao carregar os usuários."));
      logger.error(err);
    } finally {
      if (isCurrent()) {
        setLoadedDirectoryScope(scope);
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setAllUsers([]);
    setJoinRequests([]);
    setSelectedRole(null);
    setSelectedMemberForDetail(null);
    setIsExistingMemberSetupOpen(false);
    setIsHubInviteOpen(false);
    setError(null);
    setLoadedDirectoryScope(null);
    setLoading(true);
    return () => { directoryRequestRef.current++; };
  }, [directoryScope]);

  useEffect(() => {
    if (musicDataLoading) {
      setLoading(true);
      return;
    }
    if (directoryScope && api) {
      void fetchUsers();
      void fetchJoinRequests();
    } else {
      setLoading(false);
    }
  }, [musicDataLoading, roles, directoryScope, Boolean(api)]);

  const userCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    roles.forEach((role) => {
      counts[role.id] = 0;
    });
    allUsers.forEach((user) => {
      if (user.roleId && user.roleId in counts) {
        counts[user.roleId]++;
      }
    });
    return counts;
  }, [allUsers, roles]);

  const sortedRoles = useMemo(() => sortRolesByHierarchy(roles), [roles]);

  const filteredMembers = useMemo(() => {
    const needle = membersSearch.trim().toLocaleLowerCase();
    if (!needle) return allUsers;
    return allUsers.filter((member) => {
      const haystack = `${member.displayName || ""} ${member.email || ""}`.toLocaleLowerCase();
      return haystack.includes(needle);
    });
  }, [allUsers, membersSearch]);

  const teamSetupSummary = useMemo(
    () => evaluateTeamSetup(allUsers, currentUser?.uid),
    [allUsers, currentUser?.uid]
  );
  
  const canManageTeamSetup =
    isGlobal ||
    isCurrentOrganizationOwner ||
    isCurrentOrganizationAdmin ||
    hasCapability("musicscale.members.manage");

  const consumeTeamSetupIntent = useCallback(() => {
    consumedIntentLocationKeyRef.current = location.key || "default";
    navigate(location.pathname, { replace: true, state: null });
  }, [location.key, location.pathname, navigate]);

  useEffect(() => {
    const state = location.state as { memberUid?: unknown; origin?: unknown } | null;
    if (state?.origin !== "band-directory" || typeof state.memberUid !== "string") return;
    if (loading || musicDataLoading) return;
    const member = allUsers.find(candidate => candidate.uid === state.memberUid);
    if (member) {
      setSelectedMemberForDetail(member);
    } else {
      toastError(t("users.member_not_found", "Integrante não encontrado."));
    }
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, allUsers, loading, musicDataLoading, navigate, toastError, t]);

  useEffect(() => {
    return () => {
      if (activeScrollTimerRef.current !== null) {
        clearTimeout(activeScrollTimerRef.current);
        activeScrollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const parsedState = parseTeamSetupNavigationState(location.state);

    if (parsedState.status === "absent") {
      return;
    }

    const currentKey = location.key || "default";
    if (consumedIntentLocationKeyRef.current === currentKey) {
      return;
    }

    if (parsedState.status === "invalid") {
      consumeTeamSetupIntent();
      return;
    }

    if (!canManageTeamSetup) {
      toastError(t("users.unauthorizedIntent"));
      consumeTeamSetupIntent();
      return;
    }

    if (musicDataLoading) {
      return;
    }

    if (roles.length === 0) {
      toastError(t("users.rolesUnavailable"));
      consumeTeamSetupIntent();
      return;
    }

    if (loading) {
      return;
    }

    const intent = parsedState.value.teamSetupIntent;
    const returnTo = parsedState.value.returnTo;

    if (activeScrollTimerRef.current !== null) {
      clearTimeout(activeScrollTimerRef.current);
      activeScrollTimerRef.current = null;
    }

    if (intent === "add-members") {
      setShowContextualGuide(true);
      setReturnToPath(returnTo);

      activeScrollTimerRef.current = setTimeout(() => {
        const section = managementSectionRef.current;
        if (section) {
          section.scrollIntoView({ behavior: "smooth", block: "start" });
          section.focus({ preventScroll: true });
        }
        activeScrollTimerRef.current = null;
      }, 100);
    } else if (intent === "configure-existing") {
      setReturnToPath(returnTo);
      if (teamSetupSummary.additionalMembers > 0) {
        setIsExistingMemberSetupOpen(true);
        setShowContextualGuide(true);
      } else {
        setShowContextualGuide(true);
        toastError(t("teamSetup.existingMember.members.emptyDescription"));
      }
    }

    consumeTeamSetupIntent();
  }, [
    location.state,
    location.pathname,
    location.key,
    loading,
    musicDataLoading,
    canManageTeamSetup,
    roles.length,
    teamSetupSummary.additionalMembers,
    navigate,
    t,
    toastError,
    consumeTeamSetupIntent
  ]);

  const handleDirectoryMemberSave = async (uid: string, data: Partial<UserProfile>) => {
    if (!api) throw new Error("API_UNAVAILABLE");
    const member = allUsers.find((candidate) => candidate.uid === uid);
    if (!member) throw new Error("MEMBER_NOT_FOUND");

    setIsMemberSubmitting(true);
    try {
      const payload: Partial<UserProfile> = { ...data };
      if (data.roleId && data.roleId !== member.roleId) {
        const policy = resolveAccessPolicy(member);
        if (!policy.canEditAccess || !policy.allowedRoleIds.includes(data.roleId)) {
          throw new Error("TEAM_ACCESS_POLICY_CHANGED");
        }
        payload.musicscaleRole = getRoleKeyFromId(data.roleId, roles);
      }

      await api.users.update(uid, payload);
      await fetchUsers();
      toastSuccess(t("users.member_updated", "Integrante atualizado com sucesso."));
    } catch (error: any) {
      logger.error("Failed to update directory member", error);
      toastError(
        error?.message === "TEAM_ACCESS_POLICY_CHANGED"
          ? t("users.member_permission_changed", "Sua permissão para alterar este integrante mudou. Atualize a página e tente novamente.")
          : t("users.member_update_error", "Não foi possível atualizar este integrante.")
      );
      throw error;
    } finally {
      setIsMemberSubmitting(false);
    }
  };

  const handleDirectoryMemberDelete = async (uid: string) => {
    if (!currentUser) throw new Error("UNAUTHENTICATED");
    if (uid === currentUser.uid) throw new Error("SELF_REMOVAL_REQUIRES_LEAVE_COMMAND");

    const organizationId = effectiveOrganizationId;
    if (!organizationId) throw new Error("ORGANIZATION_CONTEXT_REQUIRED");

    setIsMemberSubmitting(true);
    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch(
        `/api/orgs/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(uid)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${idToken}` },
        },
      );
      const data = await response.json().catch(() => ({}));
      if (
        !response.ok ||
        data?.success !== true ||
        !["MEMBER_REMOVED", "ALREADY_REMOVED"].includes(data?.reasonCode)
      ) {
        throw new Error(data?.reasonCode || data?.error || "MEMBER_REMOVAL_FAILED");
      }
      setSelectedMemberForDetail(null);
      await fetchUsers();
      toastSuccess(t("users.member_removed", "Integrante removido da organização."));
    } catch (error: any) {
      logger.error("Failed to remove directory member", error);
      toastError(error?.message || t("users.member_remove_error", "Não foi possível remover este integrante."));
      throw error;
    } finally {
      setIsMemberSubmitting(false);
    }
  };

  const handleReviewTeamSetup = () => {
    const section = managementSectionRef.current;
    if (!section) return;
    section.scrollIntoView?.({
      behavior: "smooth",
      block: "start"
    });
    section.focus({
      preventScroll: true
    });
  };

  if (loading || (directoryScope && loadedDirectoryScope !== directoryScope)) {
    return <OperationalWorkspaceSkeleton variant="team" />;
  }

  if (error) {
    return <div className="text-red-500 text-center">{error}</div>;
  }

  if (selectedRole) {
    return (
      <UserManagementView
        role={selectedRole}
        initialUsers={allUsers.filter((u) => u.roleId === selectedRole.id)}
        allUsers={allUsers}
        allRoles={roles}
        instruments={instruments}
        onBack={() => setSelectedRole(null)}
        refreshUsers={fetchUsers}
      />
    );
  }

  return (
    <div className="ms-users-page space-y-3 md:space-y-8">

      <div>
        <div className="flex flex-wrap justify-between items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white">
            {t("users.management_title", "Equipe e Permissões")}
          </h1>
          {canManageTeamSetup && (
            <Button
              onClick={() => setIsHubInviteOpen(true)}
              leftIcon={<UserPlusIcon className="w-4 h-4" />}
            >
              {t("users.invite_user", "Convidar pessoa")}
            </Button>
          )}
        </div>
      </div>

      <details ref={setupDetails} className="space-y-3">
        <summary className="cursor-pointer py-3 text-sm font-semibold">
          {t("teamSetup.progress.planAndSetup")}
        </summary>
        <UserUsageBanner />
        {!loading && canManageTeamSetup && (
          <TeamSetupProgressCard
            summary={teamSetupSummary}
            onReview={handleReviewTeamSetup}
            onConfigure={() => setIsExistingMemberSetupOpen(true)}
          />
        )}
      </details>

      {joinRequests.length > 0 && (
        <Card padding="none" className="overflow-hidden mb-8 border-amber-200 dark:border-amber-900/50">
          <div className="px-6 py-4 bg-amber-50 dark:bg-amber-900/10 border-b border-amber-100 dark:border-amber-900/50">
             <h3 className="text-amber-800 dark:text-amber-500 font-bold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                Solicitações Pendentes
             </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-gray-800">
             {joinRequests.map(req => (
                <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                   <div className="flex items-center gap-3">
                      {req.photoURL ? (
                         <img src={req.photoURL} alt="Avatar" className="w-10 h-10 rounded-full" />
                      ) : (
                         <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-gray-800 flex items-center justify-center text-slate-500">
                            <UserIcon className="w-5 h-5" />
                         </div>
                      )}
                      <div>
                         <p className="font-semibold text-slate-800 dark:text-white">{req.displayName || "Usuário"}</p>
                         <p className="text-sm text-slate-500">{req.email}</p>
                      </div>
                   </div>
                   <div className="flex items-center gap-2">
                      <Button variant="secondary" onClick={() => handleProcessRequest(req, false)} size="sm">
                         Negar
                      </Button>
                      <Button onClick={() => handleProcessRequest(req, true)} size="sm">
                         Aprovar
                      </Button>
                   </div>
                </div>
             ))}
          </div>
        </Card>
      )}

      {canManageTeamSetup && !loading && isExistingMemberSetupOpen && (
        <ExistingMemberSetupGuide
          isOpen={isExistingMemberSetupOpen}
          resolveRoleKey={(roleId) => getRoleKeyFromId(roleId, roles)}
          members={allUsers}
          roles={roles}
          instruments={instruments}
          currentUserId={currentUser?.uid}
          resolveAccessPolicy={resolveAccessPolicy}
          onClose={() => setIsExistingMemberSetupOpen(false)}
          onSave={handleSaveTeamSetup}
        />
      )}

      <CanonicalHubInviteModal
        isOpen={isHubInviteOpen}
        onClose={() => setIsHubInviteOpen(false)}
        availableMusicScaleRoles={roles}
      />


      {!isExistingMemberSetupOpen && (
      <Card padding="none" className="overflow-hidden">
        <div className="flex flex-col gap-4 p-3 sm:p-6 border-b border-slate-200/70 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {t("users.members_title", "Integrantes")}
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 dark:bg-white/5 dark:text-slate-300">
                {allUsers.length}
              </span>
            </div>
            <p className="hidden sm:block mt-1 text-sm text-slate-500 dark:text-slate-400">
              {t("users.members_subtitle", "Abra um integrante para ver os dados, função, especialidades e ações permitidas pelo seu nível de acesso.")}
            </p>
          </div>
          {canManageTeamSetup && (
            <Button
              onClick={() => setIsHubInviteOpen(true)}
              leftIcon={<UserPlusIcon className="w-4 h-4" />}
              className="hidden sm:inline-flex"
            >
              {t("users.invite_user", "Convidar pessoa")}
            </Button>
          )}
        </div>

        <div className="p-4 sm:p-6">
          <input
            type="search"
            value={membersSearch}
            onChange={(event) => setMembersSearch(event.target.value)}
            aria-label={t("users.members_search", "Buscar integrante por nome ou e-mail...")}
            placeholder={t("users.members_search", "Buscar integrante por nome ou e-mail...")}
            className="input-base mb-4"
          />

          <div className="space-y-2">
            {filteredMembers.length > 0 ? (
              filteredMembers.map((member) => {
                const displayRole = getPrimaryDisplayRole(member, organization);
                const tagStyleClass = getRoleBadgeStyles(displayRole.badgeVariant);
                const musicRole = roles.find((candidate) => candidate.id === member.roleId)?.name;
                return (
                  <button
                    key={member.uid}
                    type="button"
                    onClick={() => setSelectedMemberForDetail(member)}
                    className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 text-left transition-all hover:border-primary/30 hover:shadow-sm dark:border-white/5 dark:bg-white/[0.02] sm:p-4"
                  >
                    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                      {member.photoURL ? (
                        <img src={member.photoURL} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <UserIcon className="h-5 w-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-slate-900 dark:text-white">
                          {member.displayName || member.email || t("profile.user", "Usuário")}
                        </span>
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${tagStyleClass}`}>
                          {displayRole.label}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">{member.email}</p>
                      {musicRole && (
                        <p className="mt-1 text-[11px] font-medium text-slate-400">
                          {t("users.music_role_short", "MusicScale: {{role}}", { role: musicRole })}
                        </p>
                      )}
                    </div>
                    <span className="hidden text-xs font-semibold text-primary sm:block">
                      {canManageTeamSetup
                        ? t("users.view_edit_member", "Ver e editar")
                        : t("users.view_member", "Ver detalhes")}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center dark:border-white/10">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {t("users.members_empty_search", "Nenhum integrante encontrado para esta busca.")}
                </p>
                {canManageTeamSetup && (
                  <Button onClick={() => setIsHubInviteOpen(true)} className="mt-4">
                    {t("users.invite_user", "Convidar pessoa")}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </Card>
      )}

      <UserDetailsModal
        isOpen={!!selectedMemberForDetail}
        user={selectedMemberForDetail}
        roles={roles}
        instruments={instruments}
        onClose={() => setSelectedMemberForDetail(null)}
        onSave={handleDirectoryMemberSave}
        onDelete={handleDirectoryMemberDelete}
        isSubmitting={isMemberSubmitting}
        allUsers={allUsers}
      />

      <div
        ref={managementSectionRef}
        tabIndex={-1}
        aria-label={t("teamSetup.progress.sectionLabel")}
        className="outline-none"
      >
        {showContextualGuide && (
          <div className="mb-6 p-4 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20">
            <h3 className="text-sm font-bold text-indigo-700 dark:text-indigo-400 mb-2">
              {t('firstValueJourney.guideTitle', 'Adicionar pessoas à equipe')}
            </h3>
            <p className="text-sm text-indigo-600 dark:text-indigo-300 mb-4 whitespace-pre-line">
              {t('firstValueJourney.guideDescription', 'Escolha uma função e use Adicionar Usuário para incluir ou convidar alguém.')}
            </p>
            {returnToPath && (
              <Button onClick={() => navigate(returnToPath)} variant="default">
                {t('firstValueJourney.returnToDashboard', 'Voltar para o painel')}
              </Button>
            )}
          </div>
        )}

        <p className="text-slate-500 dark:text-gray-400 mb-4">
          {t("users.management_subtitle", "Clique em uma função para gerenciar os usuários associados.")}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {sortedRoles.map((role) => (
          <RoleCard
            key={role.id}
            role={role}
            count={userCounts[role.id] || 0}
            onSelect={setSelectedRole}
          />
        ))}
        </div>
      </div>
    </div>
  );
};

export default UsersPage;
