import { logger } from "../../lib/logger";
import React, { useEffect, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMusic } from "../../contexts/MusicDataContext";
import { useAuth } from "../../contexts/AuthContext";
import { useApi } from "../../contexts/ApiContext";
import type { FixedBandScale, UserProfile, Instrument } from "../../types";
import Card from "../common/Card";
import Button from "../common/Button";
import ConfirmationModal from "../common/ConfirmationModal";
import FixedBandScaleFormModal from "./FixedBandScaleFormModal";
import { UsersIcon } from "../icons/UsersIcon";

const PlusIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5"
    viewBox="0 0 20 20"
    fill="currentColor"
    {...props}
  >
    <path
      fillRule="evenodd"
      d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z"
      clipRule="evenodd"
    />
  </svg>
);
const TrashIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-4 w-4"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
    />
  </svg>
);
const EditIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-4 w-4"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L14.732 3.732z"
    />
  </svg>
);

interface FixedBandScaleManagerProps {
  initialCreateOpen?: boolean;
  onInitialCreateHandled?: () => void;
}

const FixedBandScaleManager: React.FC<FixedBandScaleManagerProps> = ({
  initialCreateOpen = false,
  onInitialCreateHandled,
}) => {
  const { t } = useTranslation();
  const { user, userProfile } = useAuth();
  const { fixedBandScales, allUsers, instruments, refreshData } = useMusic();
  const api = useApi();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [scaleToEdit, setScaleToEdit] = useState<FixedBandScale | null>(null);
  const [scaleToDelete, setScaleToDelete] = useState<FixedBandScale | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (initialCreateOpen) {
      setScaleToEdit(null);
      setSaveError(null);
      setIsFormOpen(true);
      onInitialCreateHandled?.();
    }
  }, [initialCreateOpen, onInitialCreateHandled]);

  const userMap = useMemo(
    () => new Map(allUsers.map((u) => [u.uid, u])),
    [allUsers],
  );
  const instrumentMap = useMemo(
    () => new Map(instruments.map((instrument) => [instrument.id, instrument.name])),
    [instruments],
  );

  const handleOpenForm = (scale?: FixedBandScale) => {
    setSaveError(null);
    setScaleToEdit(scale || null);
    setIsFormOpen(true);
  };

  const handleSave = async (
    data:
      | Omit<FixedBandScale, "id" | "createdBy" | "createdAt">
      | FixedBandScale,
  ) => {
    if (!user || !userProfile || !api) {
      setSaveError(t('bandScalesPage.sessionUnavailable', 'Não foi possível confirmar sua sessão. Atualize e tente novamente.'));
      return;
    }
    setSaveError(null);
    setIsSubmitting(true);
    try {
      if ("id" in data) {
        await api.fixedBandScales.update(data.id, data);
      } else {
        await api.fixedBandScales.create(data);
      }
      await refreshData();
      setIsFormOpen(false);
    } catch (e) {
      logger.error("Failed to save fixed band scale", e);
      setSaveError(e instanceof Error && e.message
        ? e.message
        : t('bandScalesPage.saveFailed', 'Não foi possível salvar a escala fixa. Tente novamente.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!scaleToDelete || !api || isSubmitting) return;
    setDeleteError(null);
    setIsSubmitting(true);
    try {
      await api.fixedBandScales.delete(scaleToDelete.id);
      await refreshData();
      setScaleToDelete(null);
    } catch (e) {
      logger.error("Failed to delete fixed band scale", e);
      setDeleteError(t("premiumV2.confirmation.fixedScaleDeleteError", "Não foi possível excluir a escala fixa. Verifique sua conexão e tente novamente."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center mb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-white">
            {t("bandScalesPage.savedFixedScales", "Escalas Fixas")}
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t("bandScalesPage.savedFixedScalesDescription", "Formações que você reutiliza em qualquer evento.")}
          </p>
        </div>
        <Button
          onClick={() => handleOpenForm()}
          size="sm"
          leftIcon={<PlusIcon />}
        >
          {t("bandScalesPage.newFixedScale", "Nova Escala Fixa")}
        </Button>
      </div>
      {fixedBandScales.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-5 py-8 text-center dark:border-white/10 dark:bg-white/[0.02]">
          <UsersIcon className="mx-auto h-8 w-8 text-slate-300 dark:text-white/20" />
          <h4 className="mt-3 text-sm font-bold text-slate-800 dark:text-white">
            {t("bandScalesPage.emptyTitle", "Nenhuma escala fixa cadastrada")}
          </h4>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {t("bandScalesPage.emptyDescription", "Crie sua primeira formação com músicos, vocais e funções. Depois ela ficará disponível ao montar cada Escala de Músicas.")}
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[32rem] overflow-y-auto pr-2">
          {fixedBandScales.map((scale) => (
            <div
              key={scale.id}
              data-testid={`fixed-band-formation-${scale.id}`}
              className="p-4 bg-slate-100/80 dark:bg-white/[0.04] border border-transparent dark:border-white/[0.05] rounded-xl"
            >
              <div className="flex justify-between items-start gap-2 mb-2">
                <h4 className="min-w-0 break-words font-bold text-slate-800 dark:text-white">
                  {scale.name}
                </h4>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleOpenForm(scale)}
                    className="!p-2 min-h-11 min-w-11"
                    aria-label={t("bandScalesPage.editFixedScale", "Editar escala fixa")}
                  >
                    <EditIcon />
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => { setDeleteError(null); setScaleToDelete(scale); }}
                    className="!p-2 min-h-11 min-w-11"
                    aria-label={t("bandScalesPage.deleteFixedScale", "Excluir escala fixa")}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              </div>
              <div className="text-sm text-slate-600 dark:text-gray-300 flex items-center gap-1">
                <UsersIcon className="w-4 h-4" />
                <span>{t("scaleModal.memberCount", { count: new Set(scale.assignments.map((a) => a.userId)).size })}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-gray-400 pl-5 truncate">
                {[...new Set(scale.assignments.map((a) => a.userId))]
                  .map((userId) => {
                    const name = userMap.get(userId)?.displayName;
                    if (!name) return null;
                    const roles = scale.assignments
                      .filter((a) => a.userId === userId)
                      .map((a) => instrumentMap.get(a.instrumentId))
                      .filter(Boolean)
                      .join(" · ");
                    return roles ? `${name} (${roles})` : name;
                  })
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
          ))}
        </div>
      )}

      <FixedBandScaleFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        onSave={handleSave}
        scaleToEdit={scaleToEdit}
        isSubmitting={isSubmitting}
        saveError={saveError}
      />

      <ConfirmationModal
        isOpen={!!scaleToDelete}
        onClose={() => { setDeleteError(null); setScaleToDelete(null); }}
        onConfirm={handleDelete}
        title={t("bandScalesPage.deleteTitle", { name: scaleToDelete?.name || "" })}
        message={t("bandScalesPage.deleteDescription", "Tem certeza que deseja excluir esta escala fixa? Esta ação não pode ser desfeita.")}
        isLoading={isSubmitting}
        errorMessage={deleteError}
        zIndexClass="z-[10040]"
      />
    </div>
  );
};

export default FixedBandScaleManager;
