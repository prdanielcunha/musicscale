import React, { useState, useEffect, useMemo, useRef } from "react";
import { Loader2, Trash2, X as XIcon } from "lucide-react";
import type {
  Scale,
  BandScale,
  Instrument,
  PopulatedSong,
  UserProfile,
  BandMember,
  InstrumentCategory,
  Tag,
  FixedBandScale,
  ScaleSongSettingsUpdateResult,
  ScaleSongSettings,
} from "../../types";
import PremiumSheetModal from "../common/PremiumSheetModal";
import Button from "../common/Button";
import Spinner from "../common/Spinner";
import { useMusic } from "../../contexts/MusicDataContext";
import { useAuth } from "../../contexts/AuthContext";
import { useSafeAction } from "../../hooks/useSafeAction";
import { useCapability } from "../../hooks/useCapability";
import { useApi } from "../../contexts/ApiContext";
import { useTranslation } from "react-i18next";
import { useToast } from "../../contexts/ToastContext";
import { UserIcon } from "../icons/UserIcon";
import { PlusCircleIcon } from "../icons/PlusCircleIcon";
import { XCircleIcon } from "../icons/XCircleIcon";
import { MusicNoteIcon } from "../icons/MusicNoteIcon";
import { UsersIcon } from "../icons/UsersIcon";
import BandBuilder, { BandBuilderHandle } from "./BandBuilder";
import FixedBandScaleManagerModal from "./FixedBandScaleManagerModal";
import MusicBuilder, { MusicBuilderHandle } from "./MusicBuilder";
import { ScaleSongCard } from "./ScaleSongCard";
import { ScaleReviewRepertoire } from "./ScaleReviewRepertoire";
import { orderMedleySongIds, medleySourceRevision } from '../../utils/medleyModel';
import { AiContextualSuggestions } from "./AiContextualSuggestions";
import { resolveScaleDurationMinutes } from "../../utils/calendar";
import { normalizeScaleSongSettings, moveSongId, moveSongBeforeTarget, applyLocalScaleSongSettingsUpdate } from "../../utils/scaleSongSettings";
import { executeGlobalSongUpdate } from "../../utils/globalSongUpdateController";

const GripVerticalIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <circle cx="9" cy="12" r="1"></circle>
    <circle cx="9" cy="5" r="1"></circle>
    <circle cx="9" cy="19" r="1"></circle>
    <circle cx="15" cy="12" r="1"></circle>
    <circle cx="15" cy="5" r="1"></circle>
    <circle cx="15" cy="19" r="1"></circle>
  </svg>
);

const ArrowUpIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={2}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4.5 15.75l7.5-7.5 7.5 7.5"
    />
  </svg>
);

const ArrowDownIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={2}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M19.5 8.25l-7.5 7.5-7.5-7.5"
    />
  </svg>
);

import { MusicScaleSaveRequest, MusicScaleSaveResult, BandScaleWritableData, MusicScaleWritableData, MusicScaleSaveIntent } from "../../contexts/ModalContext";
import { useFeatureFlag } from "../../hooks/useFeatureFlag";
import { useMedleyStudioV2Pilot } from "../../hooks/useMedleyStudioV2Pilot";
import type { HomeAttentionFocusTarget } from "../../utils/homeExperience";

interface ModernScaleFormProps {
  isOpen: boolean;
  scaleType: "music" | "band";
  scaleToEdit: Partial<Scale | BandScale> | null;
  preselectedSongIds: string[];
  onSave: (
    req: MusicScaleSaveRequest | { data: BandScaleWritableData; idempotencyKey?: string }
  ) => Promise<MusicScaleSaveResult | void>;
  onClose: () => void;
  isSubmitting: boolean;
  zIndexClass?: string;
  initialStep?: 'event' | 'link' | 'build' | 'review';
  focusTarget?: HomeAttentionFocusTarget;
  initialMedleyTemplateId?: string;
}

const formInputClass = "mt-1 input-base";
const formOptionClass = "bg-white dark:bg-[#151515] text-slate-900 dark:text-white";
const formLabelClass =
  "block text-[11px] font-black tracking-widest text-slate-400 uppercase dark:text-slate-500 mb-2 ml-1";

const ModernScaleForm: React.FC<ModernScaleFormProps> = ({
  isOpen,
  scaleType,
  scaleToEdit,
  preselectedSongIds,
  onSave,
  onClose,
  isSubmitting,
  zIndexClass,
  initialStep,
  focusTarget,
  initialMedleyTemplateId,
}) => {
  const { t, i18n } = useTranslation();
  const {
    songs,
    eventTypes,
    locations,
    eventNames,
    instruments,
    tags,
    fixedBandScales,
    allUsers,
    populatedBandScales,
    populatedScales,
    loading: musicDataLoading,
    error: musicDataError,
    refreshData,
  } = useMusic();

  const { userProfile, user, organization } = useAuth();
  const { executeSafeAction } = useSafeAction();
  const { hasCapability } = useCapability();
  const api = useApi();
  const {
    toast,
    success: showSuccessToast,
    error: showErrorToast,
  } = useToast();
  const isCommandApiV1Enabled = useFeatureFlag('musicscale.bandScaleCommandApiV1');
  const { enabled: studioV2Enabled } = useMedleyStudioV2Pilot();

  const [formData, setFormData] = useState<Partial<Scale & BandScale>>({});
  // The input mode is independent of the numeric duration: a custom value may
  // temporarily equal a preset while the musician is typing.
  const [customDurationSelected, setCustomDurationSelected] = useState(false);

  const initialFormDataRef = useRef<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showDeleteDraftConfirm, setShowDeleteDraftConfirm] = useState(false);
  const [isDeletingDraft, setIsDeletingDraft] = useState(false);

  const existingDraftScaleId =
    scaleType === "music" &&
    scaleToEdit &&
    "id" in scaleToEdit &&
    scaleToEdit.id &&
    scaleToEdit.id !== "CLONE" &&
    (scaleToEdit as Scale).status === "draft"
      ? String(scaleToEdit.id)
      : null;

  // Helper to normalize and get relevant data for dirty check
  const getComparableData = (data: any) => {
    let activeSongSettings = {};
    if (data.songIds) {
      activeSongSettings = normalizeScaleSongSettings(data.songIds, data.songSettings || {});
    }
    return {
      date: data.date || "",
      time: data.time || "",
      timeZone: data.timeZone || "",
      eventTypeId: data.eventTypeId || "",
      locationId: data.locationId || "",
      eventNameId: data.eventNameId || "",
      observations: data.observations || "",
      durationMinutes: data.durationMinutes ? String(data.durationMinutes) : "",
      songIds: data.songIds || [],
      songSettings: activeSongSettings,
      medleys: data.medleys || [],
      assignments: (data.assignments || []).map((a: any) => ({ userId: a.userId, instrumentId: a.instrumentId })),
      bandScaleId: data.bandScaleId || "",
      musicScaleId: data.musicScaleId || ""
    };
  };

  const handleRequestClose = () => {
    if (isSubmitting || isSubmittingNested) {
      toast({ type: 'warning', message: t('scaleModal.submittingCannotClose', 'Aguarde o envio concluir.') });
      return;
    }
    
    if (initialFormDataRef.current) {
      const currentDataStr = JSON.stringify(getComparableData(formData));
      if (currentDataStr !== initialFormDataRef.current) {
        setShowCancelConfirm(true);
        return;
      }
    }
    onClose();
  };

  const handleDiscardChanges = () => {
    setShowCancelConfirm(false);
    onClose();
  };

  const handleDeleteDraft = async () => {
    if (!existingDraftScaleId || !api || isDeletingDraft) return;

    setIsDeletingDraft(true);
    try {
      const editedScale = scaleToEdit as Scale;
      const linkedBandScaleId = editedScale.bandScaleId || formData.bandScaleId || null;

      // Keep the logical event consistent: linked BandScale must not be orphaned.
      if (linkedBandScaleId) {
        await api.bandScales.deleteMany([linkedBandScaleId]);
      }
      await api.scales.deleteMany([existingDraftScaleId]);
      await refreshData();

      setShowDeleteDraftConfirm(false);
      toast({
        type: 'success',
        message: t('scaleModal.draftDeleted', 'Rascunho excluído com sucesso.'),
      });
      onClose();
    } catch (error) {
      console.error('[ModernScaleForm] Failed to delete draft:', error);
      await refreshData().catch(() => undefined);
      toast({
        type: 'error',
        message: t('scaleModal.draftDeleteError', 'Não foi possível excluir o rascunho agora.'),
        description: t('scaleModal.draftDeleteErrorDescription', 'Atualizamos os dados para evitar inconsistências. Tente novamente.'),
      });
    } finally {
      setIsDeletingDraft(false);
    }
  };

  const handleUpdateSongSettings = async (
    songId: string,
    key: string | null,
    bpm: number | null,
    isGlobal: boolean
  ): Promise<ScaleSongSettingsUpdateResult> => {
    if (!isGlobal) {
      setFormData((prev: any) => {
        const nextSettings = applyLocalScaleSongSettingsUpdate(prev.songSettings, songId, key, bpm);
        return { ...prev, songSettings: nextSettings };
      });
      return { status: "success" as const };
    }

    if (!api) {
      showErrorToast(t('scaleModal.confirmationError', 'Erro ao atualizar música.'));
      throw new Error("API unavailable");
    }

    try {
      const result = await executeGlobalSongUpdate({
        songId,
        key: key || null,
        bpm: bpm || null,
        updateSong: async (id, data) => {
          await api.songs.update(id, data);
        },
        refreshData,
        executeSafeAction,
        setFormData,
        showSuccessToast,
        successMessage: t('scaleModal.confirmationSuccess', 'Ajuste global salvo com sucesso.')
      });
      return result;
    } catch (e) {
      console.error("Failed to update globally", e);
      showErrorToast(t('scaleModal.confirmationError', 'Erro ao atualizar música.'));
      throw e;
    }
  };

  // Reset state on open
  useEffect(() => {
    if (isOpen) {
      setShowCancelConfirm(false);
    } else {
      setCurrentStep(0);
      initialFormDataRef.current = null;
      document.body.style.overflow = "auto";
    }
    return () => {
      document.body.style.overflow = "auto";
    };
  }, [isOpen]);

  
  // Nested Band Scale Creation State
  const [isCreatingNestedBandScale, setIsCreatingNestedBandScale] = useState(false);
  const [isCreatingNestedMusicScale, setIsCreatingNestedMusicScale] = useState(false);

  const [isBootstrapping, setIsBootstrapping] = useState(false);
  const isReferenceDataMissing = eventTypes.length === 0 || locations.length === 0;
  const hasReferenceDataLoadFailure =
    isReferenceDataMissing && !musicDataLoading && Boolean(musicDataError);
  const canOfferReferenceBootstrap =
    isReferenceDataMissing && !musicDataLoading && !musicDataError;

  const handleRetryReferenceData = async () => {
    if (isBootstrapping) return;
    setIsBootstrapping(true);
    try {
      await refreshData();
    } finally {
      setIsBootstrapping(false);
    }
  };

  const handleExplicitBootstrap = async () => {
    if (!organization?.id) return;
    setIsBootstrapping(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/v1/onboarding/bootstrap', {
         method: 'POST',
         headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'x-organization-id': organization.id
         }
      });
      if (!res.ok) {
        throw new Error(`Bootstrap failed with status ${res.status}`);
      }
      await refreshData(); // reload eventTypes and locations
    } catch (e) {
      console.error("Failed to explicitly bootstrap taxonomy", e);
      toast({
        type: 'error',
        message: t('scaleModal.referenceDataBootstrapFailed', 'Não foi possível preparar os dados agora. Tente novamente.'),
      });
    } finally {
      setIsBootstrapping(false);
    }
  };

  const [isSubmittingNested, setIsSubmittingNested] = useState(false);
  
  const [selectedFixedBandScaleId, setSelectedFixedBandScaleId] = useState<string>("");
  const [showSaveFixedFormation, setShowSaveFixedFormation] = useState(false);
  const [fixedFormationName, setFixedFormationName] = useState("");
  const [isSavingFixedFormation, setIsSavingFixedFormation] = useState(false);

  const [isFormInitialized, setIsFormInitialized] = useState<boolean>(false);
  const hasAppliedTemplateRef = useRef(false);
  const idempotencyKeyRef = useRef<string>("");
  const lastPayloadFingerprintRef = useRef<string>("");
  const fixedBandSnapshotRef = useRef<{
    fixedScaleId: string;
    assignmentSignature: string;
    bandScaleId: string;
  } | null>(null);
  const hasAppliedInitialStepRef = useRef<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      idempotencyKeyRef.current = crypto.randomUUID();
      lastPayloadFingerprintRef.current = "";
      fixedBandSnapshotRef.current = null;
      setSelectedFixedBandScaleId("");
      setShowSaveFixedFormation(false);
      setFixedFormationName("");
      setIsSavingFixedFormation(false);
    } else {
      setIsFormInitialized(false);
      hasAppliedInitialStepRef.current = false;
    }
  }, [isOpen]);

  const instrumentsByCat = useMemo(() => {
    const categoryOrder: InstrumentCategory[] = [
      "Ministro",
      "Voz",
      "Instrumento",
    ];
    const grouped: Record<InstrumentCategory, Instrument[]> = {
      Ministro: [],
      Voz: [],
      Instrumento: [],
    };
    const seenNames = new Set<string>();
    instruments.forEach((inst) => {
      const key = `${inst.category}-${inst.name.trim().toLowerCase()}`;
      if (!seenNames.has(key)) {
        seenNames.add(key);
        grouped[inst.category]?.push(inst);
      }
    });
    return categoryOrder.map((cat) => ({
      name: cat === "Voz" ? "Vozes" : cat,
      instruments: grouped[cat].sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [instruments]);

  useEffect(() => {
    if (!isOpen || isFormInitialized) {
      return;
    }

    const cultoType = eventTypes.find(e => e.name.toLowerCase() === 'culto');
    const mainLocation = locations.find(l => 
      l.name.toLowerCase() === 'local principal' || 
      l.name.toLowerCase() === 'templo principal' || 
      l.name.toLowerCase() === 'main sanctuary'
    );
    
    const baseData = {
      date: scaleToEdit?.date || new Date().toISOString().split("T")[0],
      time: scaleToEdit?.time || "",
      timeZone: scaleToEdit?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
      eventTypeId: scaleToEdit?.eventTypeId || (scaleToEdit && "id" in scaleToEdit && scaleToEdit.id !== "CLONE" ? "" : (cultoType?.id || "")),
      locationId: scaleToEdit?.locationId || (scaleToEdit && "id" in scaleToEdit && scaleToEdit.id !== "CLONE" ? "" : (mainLocation?.id || "")),
      eventNameId: scaleToEdit?.eventNameId || "",
      observations: scaleToEdit?.observations || "",
    };

    let initialData;
    if (scaleType === "music") {
      const musicScale = scaleToEdit as Scale;
      const activeSongIds = musicScale?.songIds || preselectedSongIds || [];
      initialData = {
        ...baseData,
        songIds: activeSongIds,
        bandScaleId: musicScale?.bandScaleId || null,
        durationMinutes: resolveScaleDurationMinutes(musicScale?.durationMinutes),
        songSettings: normalizeScaleSongSettings(activeSongIds, musicScale?.songSettings || {}),
        medleys: musicScale?.medleys || [],
      };
      setCustomDurationSelected(![30, 60, 90, 120, 150, 180, 240].includes(Number(initialData.durationMinutes)));
      setFormData(initialData);
    } else {
      setCustomDurationSelected(false);
      const bandScale = scaleToEdit as BandScale;
      initialData = {
        ...baseData,
        assignments: bandScale?.assignments || [],
        musicScaleId: bandScale?.musicScaleId || null,
      };
      setFormData(initialData);
    }

    // Capture first snapshot
    initialFormDataRef.current = JSON.stringify(getComparableData(initialData));
    setIsFormInitialized(true);
  }, [isOpen, scaleToEdit, preselectedSongIds, scaleType, eventTypes, locations]);

  // Only explicit handoffs from the organization medley library. Never touch
  // published scales, source charts, memberships or stored templates.
  useEffect(() => {
    if (!isOpen) { hasAppliedTemplateRef.current = false; return; }
    if (hasAppliedTemplateRef.current || !isFormInitialized || musicDataLoading ||
        !initialMedleyTemplateId || !studioV2Enabled || !api || scaleType !== 'music' || scaleToEdit) return;
    hasAppliedTemplateRef.current = true;
    let disposed = false;
    (async () => {
      try {
        const saved = await api.medleyTemplates.getById(initialMedleyTemplateId);
        if (disposed) return;
        if (!saved?.arrangement?.steps?.length || saved.arrangement.steps.length < 2) throw new Error('medley.templateMissingSong');
        const unavailable = saved.arrangement.steps.some(step => {
          const song = songs.find(item => item.id === step.songId);
          return !song || medleySourceRevision(song) !== step.sourceRevision;
        });
        if (unavailable) throw new Error('medley.templateReviewHint');
        const medley = {
          ...saved.arrangement, id: crypto.randomUUID(), revision: 1,
          steps: saved.arrangement.steps.map(step => ({ ...step, id: crypto.randomUUID() })),
        };
        setFormData(previous => {
          if ((previous.medleys || []).some(item => item.steps.some(step => medley.steps.some(s => s.songId === step.songId)))) return previous;
          const medleys = [...(previous.medleys || []), medley];
          const ids = [...(previous.songIds || [])];
          for (const step of medley.steps) if (!ids.includes(step.songId)) ids.push(step.songId);
          return { ...previous, medleys, songIds: orderMedleySongIds(ids, medleys) };
        });
      } catch (cause) {
        if (!disposed) toast({ type: 'warning', message: t(cause instanceof Error && cause.message.startsWith('medley.') ? cause.message : 'medley.templateLoadFailed') });
      }
    })();
    return () => { disposed = true; };
  }, [isOpen, isFormInitialized, musicDataLoading, initialMedleyTemplateId, studioV2Enabled, api, scaleType, scaleToEdit, songs]);

  useEffect(() => {
    if (!isOpen) return;

    // Do not pre-fill for existing scales that may intentionally have optional empty fields
    const isExistingScale = scaleToEdit && "id" in scaleToEdit && scaleToEdit.id !== "CLONE";
    if (isExistingScale) return;

    setFormData(prev => {
      const next = { ...prev };
      let changed = false;

      if (!next.eventTypeId && eventTypes.length > 0) {
        next.eventTypeId =
          eventTypes.find(t => t.name.toLowerCase().includes('culto'))?.id ||
          eventTypes[0].id;
        changed = true;
      }

      if (!next.locationId && locations.length > 0) {
        next.locationId =
          locations.find(l => 
            l.name.toLowerCase().includes('local principal') || 
            l.name.toLowerCase().includes('templo principal') || 
            l.name.toLowerCase().includes('main sanctuary')
          )?.id ||
          locations[0].id;
        changed = true;
      }

      if (changed) {
        const prevComparable = JSON.stringify(getComparableData(prev));
        if (!initialFormDataRef.current || initialFormDataRef.current === prevComparable) {
          initialFormDataRef.current = JSON.stringify(getComparableData(next));
        }
        return next;
      }
      return prev;
    });

  }, [isOpen, eventTypes, locations, scaleToEdit]);

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSongToggle = (songId: string) => {
    setFormData((prev) => {
      const currentSongIds = prev.songIds || [];
      const newSongIds = currentSongIds.includes(songId)
        ? currentSongIds.filter((id: string) => id !== songId)
        : [...currentSongIds, songId];
      return { ...prev, songIds: newSongIds };
    });
  };

  const getFixedBandAssignmentSignature = (assignments: BandMember[] = []) =>
    assignments
      .filter((assignment) => assignment.userId && assignment.instrumentId)
      .map((assignment) => `${assignment.userId}:${assignment.instrumentId}`)
      .sort()
      .join("|");

  const getPopulatedBandAssignmentSignature = (bandScaleId?: string | null) => {
    if (!bandScaleId) return "";
    const linkedBand = populatedBandScales.find((scale) => scale.id === bandScaleId);
    if (!linkedBand) return "";

    return linkedBand.assignments
      .map((assignment) => {
        const userId = assignment.user?.uid || "";
        const instrumentId = assignment.instrument?.id || "";
        return userId && instrumentId ? `${userId}:${instrumentId}` : "";
      })
      .filter(Boolean)
      .sort()
      .join("|");
  };

  const ensureBandSnapshotFromFixedScale = async (): Promise<string | null> => {
    if (scaleType !== "music" || !selectedFixedBandScaleId) {
      return formData.bandScaleId || null;
    }

    const fixedScale = fixedBandScales.find((scale) => scale.id === selectedFixedBandScaleId);
    if (!fixedScale) {
      throw new Error(t("scaleModal.fixedBandScaleNotFound", "A escala fixa selecionada não foi encontrada."));
    }

    const assignments = (fixedScale.assignments || []).filter(
      (assignment) => assignment.userId && assignment.instrumentId,
    );
    if (assignments.length === 0) {
      throw new Error(t("scaleModal.fixedBandScaleEmpty", "A escala fixa selecionada não possui integrantes válidos."));
    }

    const selectedSignature = getFixedBandAssignmentSignature(assignments);
    const cachedSnapshot = fixedBandSnapshotRef.current;
    if (
      cachedSnapshot &&
      cachedSnapshot.fixedScaleId === selectedFixedBandScaleId &&
      cachedSnapshot.assignmentSignature === selectedSignature
    ) {
      return cachedSnapshot.bandScaleId;
    }

    const linkedSignature = getPopulatedBandAssignmentSignature(formData.bandScaleId);
    if (formData.bandScaleId && linkedSignature && linkedSignature === selectedSignature) {
      fixedBandSnapshotRef.current = {
        fixedScaleId: selectedFixedBandScaleId,
        assignmentSignature: selectedSignature,
        bandScaleId: formData.bandScaleId,
      };
      return formData.bandScaleId;
    }

    if (!api) {
      throw new Error(t("scaleModal.saveContextUnavailable", "Sua sessão ou organização ainda não terminou de carregar."));
    }

    // BandScale remains an internal event snapshot because the publish command
    // already uses it as the canonical source for assignments, notifications
    // and presence responses. The user-facing source is the fixed formation.
    const snapshotData: BandScaleWritableData = {
      date: formData.date || undefined,
      time: formData.time || undefined,
      timeZone: formData.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
      observations: "",
      eventTypeId: formData.eventTypeId || undefined,
      locationId: formData.locationId || undefined,
      eventNameId: formData.eventNameId || null,
      musicScaleId: null,
      assignments: assignments.map((assignment) => ({
        userId: assignment.userId,
        instrumentId: assignment.instrumentId,
      })),
    };

    let bandScaleId: string;
    if (isCommandApiV1Enabled) {
      const result = await api.bandScaleCommands.create(snapshotData, crypto.randomUUID());
      bandScaleId = result.scaleId;
    } else {
      // Legacy client writes use the Firebase Auth credential attached to
      // Firestore, not the Hub/BFF bearer token. In particular, a restored UI
      // profile is not proof that the Firestore Auth session has hydrated.
      // Fail before creating an orphaned event snapshot if the actor switched
      // or signed out while editing the scale. Refresh the token only for this
      // critical write; never retry an actual permission-denied response.
      const { auth } = await import("../../services/firebase");
      await auth.authStateReady();
      const firebaseActor = auth.currentUser;
      if (!firebaseActor || !user || firebaseActor.uid !== user.uid) {
        throw new Error(t("scaleModal.saveContextUnavailable", "Sua sessão ou organização ainda não terminou de carregar."));
      }
      await firebaseActor.getIdToken(true);
      bandScaleId = await api.bandScales.create(
        snapshotData as Omit<BandScale, "id" | "createdBy" | "createdAt">,
      );
    }

    fixedBandSnapshotRef.current = {
      fixedScaleId: selectedFixedBandScaleId,
      assignmentSignature: selectedSignature,
      bandScaleId,
    };
    setFormData((prev) => ({ ...prev, bandScaleId }));
    return bandScaleId;
  };

  const handleSubmit = async (e: React.FormEvent, forcedStatus?: 'draft' | 'published') => {
    e.preventDefault();
    const commonData = {
      date: formData.date,
      time: formData.time || null,
      timeZone: formData.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
      eventTypeId: formData.eventTypeId,
      locationId: formData.locationId,
      eventNameId: formData.eventNameId || null,
      observations: formData.observations,
    };

    let finalData;
    if (scaleType === "music") {
      const selectedSongs = orderMedleySongIds(formData.songIds || [], formData.medleys || []);
      if (selectedSongs.length === 0) {
        toast({ type: 'error', message: t('scaleModal.minimumOneSong', 'Selecione pelo menos uma música para a escala de músicas.') });
        return;
      }
      const duration = Number(formData.durationMinutes);
      if (isNaN(duration) || duration < 1 || !Number.isInteger(duration)) {
        toast({ type: 'error', message: t('scaleModal.invalidDuration', 'Informe uma duração válida para o evento.') });
        return;
      }

      let resolvedBandScaleId = formData.bandScaleId || null;
      if (selectedFixedBandScaleId) {
        try {
          resolvedBandScaleId = await ensureBandSnapshotFromFixedScale();
        } catch (error) {
          console.error("[ModernScaleForm] Failed to materialize fixed band formation:", error);
          toast({
            type: "error",
            message: t("scaleModal.fixedBandScaleApplyError", "Não foi possível preparar a escala fixa para este evento."),
            description: error instanceof Error ? error.message : undefined,
          });
          return;
        }
      }

      finalData = { 
        ...commonData, 
        songIds: selectedSongs,
        songSettings: normalizeScaleSongSettings(selectedSongs, formData.songSettings || {}),
        medleys: formData.medleys || [],
        bandScaleId: resolvedBandScaleId,
        durationMinutes: duration,
        status: (scaleToEdit as any)?.status || "draft",
      };
    } else {
      const validAssignments = formData.assignments ? formData.assignments.filter(
        (a: BandMember) => a.userId && a.instrumentId,
      ) : [];
      if (validAssignments.length === 0) {
        toast({ type: 'error', message: t('scaleModal.minimumOneMember', 'Adicione pelo menos um integrante à escala da banda.') });
        return;
      }
      finalData = {
        ...commonData,
        assignments: validAssignments,
        musicScaleId: formData.musicScaleId || null,
      };
    }

    const payloadFingerprint = JSON.stringify(finalData);
    if (payloadFingerprint !== lastPayloadFingerprintRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
      lastPayloadFingerprintRef.current = payloadFingerprint;
    }

    if (scaleType === "music") {
      const scaleData = { ...(scaleToEdit && "id" in scaleToEdit && scaleToEdit.id !== "CLONE" ? scaleToEdit : {}), ...finalData } as MusicScaleWritableData;
      const intent: MusicScaleSaveIntent = forcedStatus === 'published' ? 'publish' : 'save-draft';
      
      await onSave({ data: scaleData, intent, idempotencyKey: idempotencyKeyRef.current });
    } else {
      const scaleData = { ...(scaleToEdit && "id" in scaleToEdit && scaleToEdit.id !== "CLONE" ? scaleToEdit : {}), ...finalData } as BandScaleWritableData;
      await onSave({ data: scaleData, idempotencyKey: idempotencyKeyRef.current });
    }
  };

  const stepsMusic = [
    { id: 'event', label: t('scaleModal.stepEvent', 'Evento') },
    { id: 'link', label: t('scaleModal.stepLinkBand', 'Banda') },
    { id: 'build', label: t('scaleModal.stepSetlist', 'Repertório') },
    { id: 'review', label: t('scaleModal.stepReview', 'Revisão') }
  ];
  
  const stepsBand = [
    { id: 'event', label: t('scaleModal.stepEvent', 'Evento') },
    { id: 'link', label: t('scaleModal.stepLinkMusic', 'Músicas') },
    { id: 'build', label: t('scaleModal.stepFormation', 'Formação') },
    { id: 'review', label: t('scaleModal.stepReview', 'Revisão') }
  ];

  const steps = scaleType === "music" ? stepsMusic : stepsBand;
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (isOpen && isFormInitialized && initialStep && !hasAppliedInitialStepRef.current) {
      const activeSteps = scaleType === "music" ? stepsMusic : stepsBand;
      const index = activeSteps.findIndex(step => step.id === initialStep);
      if (index >= 0) {
        setCurrentStep(index);
      }
      hasAppliedInitialStepRef.current = true;
    }
  }, [isOpen, isFormInitialized, initialStep, scaleType]);

  const [hasAppliedFocusRef, setHasAppliedFocusRef] = useState<boolean>(false);
  useEffect(() => {
    if (!isOpen) {
      setHasAppliedFocusRef(false);
    }
  }, [isOpen]);

  const timeInputRef = useRef<HTMLInputElement>(null);
  const locationInputRef = useRef<HTMLSelectElement>(null);
  const fixedBandCardRef = useRef<HTMLButtonElement>(null);
  const createBandBtnRef = useRef<HTMLButtonElement>(null);
  const bandBuilderRef = useRef<BandBuilderHandle>(null);
  const musicBuilderRef = useRef<MusicBuilderHandle>(null);

  useEffect(() => {
    if (!isOpen || !isFormInitialized || !focusTarget || hasAppliedFocusRef) return;

    const activeSteps = scaleType === "music" ? stepsMusic : stepsBand;
    const currentStepId = activeSteps[currentStep]?.id;

    let expectedStepId: string | null = null;
    if (focusTarget === 'event-time' || focusTarget === 'event-location') {
      expectedStepId = 'event';
    } else if (focusTarget === 'band-selector') {
      expectedStepId = 'link';
    } else if (focusTarget === 'band-formation' || focusTarget === 'repertoire-selector') {
      expectedStepId = 'build';
    }

    if (expectedStepId && currentStepId !== expectedStepId) {
      return;
    }

    const abortController = new AbortController();
    const signal = abortController.signal;

    const performFocus = async () => {
      if (signal.aborted) return;

      if (focusTarget === 'event-time') {
        const element = timeInputRef.current;
        if (element) {
          element.focus();
          setHasAppliedFocusRef(true);
        }
      } else if (focusTarget === 'event-location') {
        const element = locationInputRef.current;
        if (element) {
          element.focus();
          setHasAppliedFocusRef(true);
        }
      } else if (focusTarget === 'band-selector') {
        const element = fixedBandCardRef.current || createBandBtnRef.current;
        if (element) {
          element.focus();
          setHasAppliedFocusRef(true);
        }
      } else if (focusTarget === 'band-formation') {
        const success = await bandBuilderRef.current?.focusFirstInstrument(signal);
        if (success && !signal.aborted) {
          setHasAppliedFocusRef(true);
        }
      } else if (focusTarget === 'repertoire-selector') {
        const success = await musicBuilderRef.current?.focusSearchInput(signal);
        if (success && !signal.aborted) {
          setHasAppliedFocusRef(true);
        }
      }
    };

    performFocus();

    return () => {
      abortController.abort();
    };
  }, [isOpen, isFormInitialized, currentStep, focusTarget, scaleType, hasAppliedFocusRef]);

  const availableMusicScales = useMemo(() => {
    if (!populatedScales) return [];
    const today = new Date();
    today.setHours(0,0,0,0);
    return [...populatedScales]
      .filter(ms => {
          const dateObj = new Date(ms.date + "T00:00:00");
          return dateObj >= today || ms.id === formData.musicScaleId;
      })
      .sort((a,b) => a.date.localeCompare(b.date));
  }, [populatedScales, formData.musicScaleId]);

  useEffect(() => {
    if (
      !isOpen ||
      scaleType !== "music" ||
      selectedFixedBandScaleId ||
      !formData.bandScaleId ||
      fixedBandScales.length === 0
    ) {
      return;
    }

    const linkedSignature = getPopulatedBandAssignmentSignature(formData.bandScaleId);
    if (!linkedSignature) return;

    const matchingFixedScale = fixedBandScales.find(
      (scale) => getFixedBandAssignmentSignature(scale.assignments || []) === linkedSignature,
    );
    if (matchingFixedScale && formData.bandScaleId) {
      fixedBandSnapshotRef.current = {
        fixedScaleId: matchingFixedScale.id,
        assignmentSignature: linkedSignature,
        bandScaleId: formData.bandScaleId,
      };
      setSelectedFixedBandScaleId(matchingFixedScale.id);
    }
  }, [
    isOpen,
    scaleType,
    selectedFixedBandScaleId,
    formData.bandScaleId,
    fixedBandScales,
    populatedBandScales,
  ]);

  const handleApplyFixedScale = (scaleId: string) => {
    const selectedScale = fixedBandScales.find((s) => s.id === scaleId);
    if (!selectedScale) return;

    setSelectedFixedBandScaleId(scaleId);
    setFormData((prev) => ({
      ...prev,
      // Deep copy to prevent mutating the original fixed scale's assignments
      assignments: JSON.parse(JSON.stringify(selectedScale.assignments || [])),
    }));
  };

  const handleSaveFixedFormation = async () => {
    if (!api || isSavingFixedFormation) return;

    const validAssignments = (formData.assignments || []).filter(
      (assignment: BandMember) => assignment.userId && assignment.instrumentId,
    );
    if (validAssignments.length === 0) {
      toast({ type: 'error', message: t('bandScaleModal.fixedFormationMembersRequired', 'Adicione pelo menos um integrante antes de salvar a banda fixa.') });
      return;
    }

    const name = fixedFormationName.trim();
    if (!name) {
      toast({ type: 'error', message: t('bandScaleModal.fixedFormationNameRequired', 'Dê um nome para a banda fixa.') });
      return;
    }

    setIsSavingFixedFormation(true);
    try {
      await api.fixedBandScales.create({
        name,
        assignments: validAssignments.map((assignment: BandMember) => ({ ...assignment })),
      });
      await refreshData();
      setShowSaveFixedFormation(false);
      setFixedFormationName("");
      toast({ type: 'success', message: t('bandScaleModal.fixedFormationSaved', 'Banda fixa salva. Você pode reutilizá-la em quantas escalas quiser.') });
    } catch (error) {
      console.error('[ModernScaleForm] Failed to save fixed band formation:', error);
      toast({
        type: 'error',
        message: t('bandScaleModal.fixedFormationSaveError', 'Não foi possível salvar a banda fixa agora.'),
      });
    } finally {
      setIsSavingFixedFormation(false);
    }
  };

  const goToStep = (stepId: string) => {
    const index = steps.findIndex(step => step.id === stepId);
    if (index >= 0) {
      setCurrentStep(index);
    }
  };

  const handleNext = () => {
     if (steps[currentStep]?.id === 'event') {
       if (scaleType === "music") {
         if (!formData.date || !formData.time || !formData.eventTypeId || !formData.locationId) {
           toast({ type: 'error', message: t('scaleModal.requiredFields', 'Preencha Data, Horário, Culto e Local antes de avançar.') });
           return;
         }
       }
     }
     if (currentStep < steps.length - 1) setCurrentStep(s => s + 1);
  };
  const handleBack = () => {
     if (currentStep > 0) setCurrentStep(s => s - 1);
  };

  const footer = (
    <div className="flex flex-col lg:flex-row items-center justify-between w-full gap-4 pb-2">
      <div className="flex flex-col sm:flex-row gap-1.5 sm:gap-4 w-full sm:w-auto items-center">
        <div className="text-[12px] font-medium text-slate-500 w-full text-center sm:text-left mt-2 sm:mt-0">
          {scaleType === "music" ? (
             `${t('scaleModal.musicCount', { count: formData.songIds?.length || 0 })} · ${(selectedFixedBandScaleId || formData.bandScaleId) ? t('scaleModal.bandLinked') : t('scaleModal.bandNotLinked')}`
          ) : (
             `${t('scaleModal.memberCount', { count: formData.assignments?.length || 0 })} · ${formData.musicScaleId ? t('scaleModal.musicLinked') : t('scaleModal.musicNotLinked')}`
          )}
        </div>
      </div>
      
      <div className="flex flex-col sm:flex-row lg:flex-row gap-3 w-full lg:w-auto min-w-0">
        <div className="flex flex-col lg:flex-row gap-3 w-full min-w-0">
          <div className="grid grid-cols-2 lg:flex lg:flex-row gap-3 w-full">
            <Button 
              type="button" 
              variant="secondary" 
              onClick={handleRequestClose} 
              className="w-full lg:w-auto h-12 rounded-xl text-[14px] min-w-0"
            >
              {t('scaleModal.cancel', 'Cancelar')}
            </Button>
            {existingDraftScaleId && (
              <Button
                type="button"
                variant="danger"
                onClick={() => setShowDeleteDraftConfirm(true)}
                disabled={isSubmitting || isDeletingDraft}
                className="w-full lg:w-auto h-12 rounded-xl text-[13px] min-w-0 bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-300 border-red-500/15 hover:bg-red-500/15 dark:hover:bg-red-500/20"
                data-testid="delete-scale-draft"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                {t('scaleModal.deleteDraft', 'Excluir rascunho')}
              </Button>
            )}
            {currentStep > 0 && (
              <Button 
                type="button" 
                variant="secondary" 
                onClick={handleBack} 
                className="w-full lg:w-auto h-12 rounded-xl text-[14px] min-w-0"
              >
                {t('scaleModal.back', 'Voltar')}
              </Button>
            )}
            
            {currentStep < steps.length - 1 ? (
              <Button 
                key="btn-next"
                type="button" 
                onClick={(e) => {
                  e.preventDefault();
                  handleNext();
                }} 
                className="w-full lg:w-auto h-12 rounded-xl text-[14px] min-w-0 col-span-2 lg:col-span-1"
              >
                {t('scaleModal.next', 'Avançar')}
              </Button>
            ) : null}
          </div>

          {currentStep === steps.length - 1 && (
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:flex lg:flex-row gap-3 w-full">
              {scaleType === "music" ? (
                <>
                  <Button 
                    key="btn-draft"
                    type="button" 
                    variant="secondary"
                    data-testid="save-scale-draft"
                    onClick={(e) => {
                      e.preventDefault();
                      handleSubmit(e as any, 'draft');
                    }}
                    disabled={isSubmitting} 
                    className="w-full lg:w-auto h-12 rounded-xl text-[12px] sm:text-[14px] border-zinc-700/80 hover:border-zinc-500 hover:bg-zinc-800/40 text-zinc-300 font-medium min-w-0"
                  >
                    {isSubmitting ? <Spinner size="sm" /> : t('scaleModal.saveDraft', 'Salvar Rascunho')}
                  </Button>
                  <div className="w-full lg:w-auto flex flex-col items-center">
                    <Button 
                      key="btn-publish"
                      type="button" 
                      data-testid="publish-scale"
                      onClick={(e) => {
                        e.preventDefault();
                        handleSubmit(e as any, 'published');
                      }}
                      disabled={isSubmitting} 
                      className="w-full lg:w-auto h-12 rounded-xl text-[12px] sm:text-[14px] bg-indigo-600 text-white hover:bg-indigo-500 shadow-[0_0_25px_rgba(99,102,241,0.45)] border-none font-bold min-w-0"
                    >
                      {isSubmitting ? <Spinner size="sm" /> : t('scaleModal.publishScale', 'Publicar Escala')}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="col-span-2 sm:col-span-1 lg:w-auto flex">
                    <Button 
                      key="btn-submit"
                      type="button" 
                      onClick={(e) => handleSubmit(e as any)}
                      disabled={isSubmitting} 
                      className="w-full lg:w-auto h-12 rounded-xl text-[14px] bg-primary text-white hover:bg-primary-dark shadow-[0_0_20px_rgba(59,130,246,0.3)] border-none"
                    >
                      {isSubmitting ? <Spinner size="sm" /> : t('scaleModal.saveScale', 'Salvar Escala')}
                    </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
  const getSubtitle = () => {
    const parts = [];
    if (formData.date) {
      const d = new Date(formData.date + "T12:00:00");
      parts.push(d.toLocaleDateString(i18n.resolvedLanguage || i18n.language || "pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }));
    }
    
    if (formData.eventTypeId) {
      const et = eventTypes.find(e => e.id === formData.eventTypeId);
      if (et) parts.push(et.name);
    }
    
    if (formData.locationId) {
      const loc = locations.find(l => l.id === formData.locationId);
      if (loc) parts.push(loc.name);
    }
    
    if (scaleType === "music") {
      parts.push(t('scaleModal.musicCount', { count: formData.songIds?.length || 0 }));
      parts.push((selectedFixedBandScaleId || formData.bandScaleId) ? t('scaleModal.bandLinked') : t('scaleModal.bandNotLinked'));
    } else {
      parts.push(t('scaleModal.memberCount', { count: formData.assignments?.length || 0 }));
      parts.push(formData.musicScaleId ? t('scaleModal.musicLinked') : t('scaleModal.musicNotLinked'));
    }
    
    return parts.join(" · ");
  };

  const titleText = scaleToEdit?.id && scaleToEdit.id !== "CLONE"
    ? (scaleType === "music" ? t('scaleModal.musicScaleTitleEdit') : t('scaleModal.bandScaleTitleEdit'))
    : (scaleType === "music" ? t('scaleModal.musicScaleTitleNew') : t('scaleModal.bandScaleTitleNew'));

  const subtitleText = scaleType === "music" ? t('scaleModal.scaleModalSubtitleMusic') : t('scaleModal.scaleModalSubtitleBand');

  const modalTitle = (
    <div className="flex justify-between items-start gap-4 mb-2">
      <div className="flex flex-col gap-1.5">
      <span className="text-[22px] font-black tracking-tight text-slate-900 dark:text-white leading-tight">{titleText}</span>
      <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400 max-w-lg">{subtitleText}</span>
      <div className="flex items-center mt-2.5">
          <span className="text-[11px] font-bold uppercase tracking-widest text-primary-dark/70 dark:text-primary-light/70 bg-primary/10 px-2 py-1 rounded-md">{getSubtitle()}</span>
      </div>
    </div>
    <button
      type="button"
      onClick={handleRequestClose}
      className="md:hidden flex items-center justify-center p-2 -mr-2 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 rounded-full hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
      aria-label={t('scaleModal.cancel', 'Cancelar')}
    >
      <XIcon className="w-5 h-5" />
    </button>
  </div>
  );

  return (
    <>
      <PremiumSheetModal
        isOpen={isOpen}
        onClose={handleRequestClose}
        title={modalTitle}
        maxWidth="max-w-5xl"
        footer={footer}
        zIndexClass={zIndexClass}
        dataTestId={`${scaleType}-scale-modal`}
      >
        <form id="scale-form" onSubmit={handleSubmit} className="flex flex-col flex-1">
          <div className="flex w-full mb-6 border-b border-slate-200 dark:border-white/10 overflow-x-auto custom-scrollbar -mx-2 px-2 sm:mx-0 sm:px-0 shrink-0 sticky -top-4 sm:-top-5 md:-top-6 bg-white/95 dark:bg-[#05070D]/90 backdrop-blur-md z-20 pb-1 pt-4 sm:pt-5 md:pt-6 -mt-4 sm:-mt-5 md:-mt-6">
              {steps.map((step, idx) => (
                  <button
                      key={step.id}
                      type="button"
                      onClick={() => setCurrentStep(idx)}
                      className={`px-4 py-3 text-[13px] font-bold tracking-wide whitespace-nowrap border-b-2 transition-colors ${currentStep === idx ? 'text-primary border-primary' : 'text-slate-500 border-transparent hover:text-slate-800 dark:hover:text-slate-300'}`}
                  >
                      {step.label}
                  </button>
              ))}
          </div>

        {/* Step 0: Evento */}
        <div className={steps[currentStep]?.id === 'event' ? "flex flex-col space-y-6 animate-fade-in p-1" : "hidden"}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div>
              <label htmlFor="date" className={formLabelClass}>
                {t('scaleModal.date')} {scaleType === "band" && <span className="text-white/40 text-[11px] font-normal tracking-normal ml-1">({t('scaleModal.optional')})</span>}
              </label>
              <div className="flex gap-3">
                <input
                  type="date"
                  name="date"
                  id="date"
                  value={formData.date || ""}
                  onChange={handleChange}
                  className={formInputClass}
                />
                <input
                  ref={timeInputRef}
                  type="time"
                  name="time"
                  id="time"
                  aria-label={t('scaleModal.time', 'Horário')}
                  value={formData.time || ""}
                  onChange={handleChange}
                  className={`${formInputClass} w-32`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="eventTypeId" className={formLabelClass}>
                {t('scaleModal.eventType')} {scaleType === "band" && <span className="text-white/40 text-[11px] font-normal tracking-normal ml-1">({t('scaleModal.optional')})</span>}
              </label>
              <select
                name="eventTypeId"
                id="eventTypeId"
                value={formData.eventTypeId || ""}
                onChange={handleChange}
                disabled={musicDataLoading || hasReferenceDataLoadFailure}
                aria-describedby={hasReferenceDataLoadFailure ? "scale-reference-data-alert" : undefined}
                className={formInputClass}
              >
                <option value="" disabled={scaleType === "music"} className={formOptionClass}>
                  {t('scaleModal.selectPlaceholder')}
                </option>
                {eventTypes.map((et) => (
                  <option key={et.id} value={et.id} className={formOptionClass}>
                    {et.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="locationId" className={formLabelClass}>
                {t('scaleModal.location')} {scaleType === "band" && <span className="text-white/40 text-[11px] font-normal tracking-normal ml-1">({t('scaleModal.optional')})</span>}
              </label>
              <select
                ref={locationInputRef}
                name="locationId"
                id="locationId"
                value={formData.locationId || ""}
                onChange={handleChange}
                disabled={musicDataLoading || hasReferenceDataLoadFailure}
                aria-describedby={hasReferenceDataLoadFailure ? "scale-reference-data-alert" : undefined}
                className={formInputClass}
              >
                <option value="" disabled={scaleType === "music"} className={formOptionClass}>
                  {t('scaleModal.selectPlaceholder')}
                </option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id} className={formOptionClass}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasReferenceDataLoadFailure && userProfile?.organizationId && (
            <div
              id="scale-reference-data-alert"
              role="alert"
              className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] flex flex-col sm:flex-row items-center justify-between gap-4"
            >
              <div className="space-y-1 text-center sm:text-left">
                <h4 className="text-sm font-semibold text-amber-100">
                  {t('scaleModal.referenceDataLoadFailedTitle', 'Não foi possível carregar os dados da escala')}
                </h4>
                <p className="text-xs leading-relaxed text-amber-100/70">
                  {t('scaleModal.referenceDataLoadFailedDescription', 'Tipos de evento ou locais não ficaram disponíveis. Para evitar salvar uma escala incompleta, esses campos foram bloqueados até a recuperação dos dados.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRetryReferenceData()}
                disabled={isBootstrapping}
                className="px-4 py-2 text-xs font-bold bg-amber-100 text-amber-950 rounded-lg hover:bg-white transition-colors disabled:opacity-50 shrink-0 flex items-center gap-2 cursor-pointer"
              >
                {isBootstrapping && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isBootstrapping
                  ? t('scaleModal.referenceDataRetrying', 'Tentando novamente...')
                  : t('scaleModal.referenceDataRetry', 'Tentar novamente')}
              </button>
            </div>
          )}

          {canOfferReferenceBootstrap && userProfile?.organizationId && (
            <div className="p-4 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1 text-center sm:text-left">
                <h4 className="text-sm font-semibold text-zinc-200">
                  {t('scaleModal.referenceDataSetupTitle', 'Configuração inicial recomendada')}
                </h4>
                <p className="text-xs text-zinc-400">
                  {t('scaleModal.referenceDataSetupDescription', 'Seu ministério ainda não possui tipos de evento ou locais cadastrados. Podemos criar o padrão para você de forma instantânea.')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExplicitBootstrap}
                disabled={isBootstrapping}
                className="px-4 py-2 text-xs font-bold bg-white text-zinc-900 rounded-lg hover:bg-zinc-100 transition-colors disabled:opacity-50 shrink-0 flex items-center gap-2 cursor-pointer"
              >
                {isBootstrapping && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isBootstrapping
                  ? t('scaleModal.referenceDataPreparing', 'Configurando...')
                  : t('scaleModal.referenceDataPrepare', 'Preparar automaticamente')}
              </button>
            </div>
          )}

          <div className={scaleType === "music" ? "grid grid-cols-1 md:grid-cols-2 gap-6" : "block"}>
            <div>
              <label htmlFor="eventNameId" className={formLabelClass}>
                {t('scaleModal.eventName')}
              </label>
              <select
                name="eventNameId"
                id="eventNameId"
                value={formData.eventNameId || ""}
                onChange={handleChange}
                className={formInputClass}
              >
                <option value="" className={formOptionClass}>{t('scaleModal.none')}</option>
                {eventNames.map((en) => (
                  <option key={en.id} value={en.id} className={formOptionClass}>
                    {en.name}
                  </option>
                ))}
              </select>
            </div>

            {scaleType === "music" && (
              <div>
                <label htmlFor="durationSelect" className={formLabelClass}>
                  {t('scaleModal.eventDuration', 'Tempo do evento')}
                </label>
                <div className="flex gap-3">
                  <select
                    name="durationSelect"
                    id="durationSelect"
                    value={customDurationSelected ? "custom" : String(formData.durationMinutes ?? 120)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDurationSelected(val === "custom");
                      if (val !== "custom") {
                        setFormData((prev) => ({ ...prev, durationMinutes: Number(val) }));
                      }
                    }}
                    className={formInputClass}
                  >
                    {[30, 60, 90, 120, 150, 180, 240].map(minutes => (
                      <option key={minutes} value={minutes} className={formOptionClass}>
                        {t(`scaleModal.durationPreset${minutes}`)}
                      </option>
                    ))}
                    <option value="custom" className={formOptionClass}>{t('scaleModal.durationCustom', 'Outra duração...')}</option>
                  </select>
                  
                  {customDurationSelected && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        name="durationMinutes"
                        id="durationMinutes"
                        value={formData.durationMinutes || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormData((prev) => ({ ...prev, durationMinutes: val === "" ? "" as any : Number(val) }));
                        }}
                        aria-label={t('scaleModal.durationMinutes', 'Duração em minutos')}
                        placeholder={t('scaleModal.durationMinutesUnit', 'Minutos')}
                        min="1"
                        className={`${formInputClass} w-32`}
                      />
                      <span className="text-xs text-slate-400 mt-1 whitespace-nowrap">{t('scaleModal.durationMinutesUnit', 'Minutos')}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Step 1: Vínculo */}
        <div className={steps[currentStep]?.id === 'link' ? "flex flex-col animate-fade-in p-1" : "hidden"}>
          {scaleType === "music" && (
          <div className="bg-slate-50 dark:bg-[#1C1C1E]/50 border border-slate-200 dark:border-white/5 rounded-2xl p-5 sm:p-6 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {t('scaleModal.linkBandScale')}
                  <span className="bg-primary/10 text-primary text-[10px] uppercase tracking-widest font-black px-2 py-0.5 rounded-full">
                    {t('scaleModal.optional')}
                  </span>
                </h3>
                <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
                  {t('scaleModal.linkBandDesc')}
                </p>
              </div>
              {hasCapability('musicscale.scales.manage') && (
                <Button
                  ref={createBandBtnRef}
                  type="button"
                  variant="secondary"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsCreatingNestedBandScale(true);
                  }}
                  className="!w-auto self-start sm:self-auto px-3.5 py-2 text-[12px] whitespace-nowrap"
                >
                  {t('scaleModal.manageFixedBandScales', 'Gerenciar escalas fixas')}
                </Button>
              )}
            </div>

            {fixedBandScales.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-6 border border-dashed border-slate-200 dark:border-white/10 rounded-xl bg-white/50 dark:bg-black/20">
                <span className="text-[14px] font-medium text-slate-600 dark:text-slate-300">
                  {t('scaleModal.noBandScales')}
                </span>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 text-center max-w-lg">
                  {hasCapability('musicscale.scales.manage')
                    ? t('scaleModal.noBandScalesDesc')
                    : t('scaleModal.noBandScalesNoPerm')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className={formLabelClass}>
                  {t('scaleModal.fixedBandScaleSelectorLabel', 'Escala fixa da banda')}
                </p>

                <div
                  role="radiogroup"
                  aria-label={t('scaleModal.fixedBandScaleSelectorLabel', 'Escala fixa da banda')}
                  className="grid grid-cols-1 gap-3"
                >
                  <button
                    ref={!selectedFixedBandScaleId ? fixedBandCardRef : undefined}
                    type="button"
                    role="radio"
                    aria-checked={!selectedFixedBandScaleId && !formData.bandScaleId}
                    onClick={() => {
                      setSelectedFixedBandScaleId("");
                      fixedBandSnapshotRef.current = null;
                      setFormData((prev) => ({ ...prev, bandScaleId: null }));
                    }}
                    className={`group w-full rounded-2xl border p-4 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                      !selectedFixedBandScaleId && !formData.bandScaleId
                        ? 'border-primary/55 bg-primary/[0.08] shadow-[0_10px_30px_rgba(59,130,246,0.10)]'
                        : 'border-slate-200/90 bg-white/70 hover:border-primary/25 hover:bg-white dark:border-white/10 dark:bg-white/[0.025] dark:hover:border-primary/25 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          !selectedFixedBandScaleId && !formData.bandScaleId
                            ? 'border-primary bg-primary'
                            : 'border-slate-300 bg-transparent dark:border-white/25'
                        }`}
                      >
                        {!selectedFixedBandScaleId && !formData.bandScaleId && <span className="h-2 w-2 rounded-full bg-white" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-[14px] font-bold text-slate-900 dark:text-white">
                            {t('scaleModal.noFixedBandScale', 'Sem escala fixa')}
                          </p>
                          {!selectedFixedBandScaleId && !formData.bandScaleId && (
                            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[9px] font-black uppercase tracking-[0.14em] text-primary">
                              {t('scaleModal.selected')}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
                          {t('scaleModal.noFixedBandScaleCardHint', 'Continue sem uma formação fixa e monte a equipe especificamente para este evento.')}
                        </p>
                      </div>
                    </div>
                  </button>

                  {fixedBandScales.map((fixedScale) => {
                    const isSelected = selectedFixedBandScaleId === fixedScale.id;
                    const previewAssignments = (fixedScale.assignments || []).slice(0, 4);
                    const remainingAssignments = Math.max((fixedScale.assignments?.length || 0) - previewAssignments.length, 0);

                    return (
                      <button
                        key={fixedScale.id}
                        ref={isSelected ? fixedBandCardRef : undefined}
                        type="button"
                        role="radio"
                        data-testid={`fixed-band-card-${fixedScale.id}`}
                        aria-checked={isSelected}
                        onClick={() => setSelectedFixedBandScaleId(fixedScale.id)}
                        className={`group w-full rounded-2xl border p-4 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                          isSelected
                            ? 'border-primary/55 bg-primary/[0.08] shadow-[0_10px_30px_rgba(59,130,246,0.10)]'
                            : 'border-slate-200/90 bg-white/70 hover:border-primary/25 hover:bg-white dark:border-white/10 dark:bg-white/[0.025] dark:hover:border-primary/25 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              isSelected
                                ? 'border-primary bg-primary'
                                : 'border-slate-300 bg-transparent dark:border-white/25'
                            }`}
                          >
                            {isSelected && <span className="h-2 w-2 rounded-full bg-white" />}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-[14px] font-bold text-slate-900 dark:text-white">
                                  {fixedScale.name}
                                </p>
                                <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  {t('scaleModal.memberCount', { count: fixedScale.assignments?.length || 0 })}
                                </p>
                              </div>
                              {isSelected && (
                                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[9px] font-black uppercase tracking-[0.14em] text-primary">
                                  {t('scaleModal.selected')}
                                </span>
                              )}
                            </div>

                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {previewAssignments.map((assignment, index) => {
                                const member = allUsers.find((candidate) => candidate.uid === assignment.userId);
                                const instrument = instruments.find((candidate) => candidate.id === assignment.instrumentId);
                                return (
                                  <span
                                    key={`${assignment.userId}-${assignment.instrumentId}-${index}`}
                                    className="inline-flex max-w-full items-center truncate rounded-full border border-slate-200/80 bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300"
                                  >
                                    {member?.displayName || member?.email || t('common.member', 'Integrante')}
                                    {instrument?.name ? ` · ${instrument.name}` : ''}
                                  </span>
                                );
                              })}
                              {remainingAssignments > 0 && (
                                <span className="inline-flex items-center rounded-full border border-slate-200/80 bg-white/80 px-2.5 py-1 text-[10px] font-bold text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400">
                                  +{remainingAssignments}
                                </span>
                              )}
                            </div>

                            {isSelected && (
                              <p className="mt-3 text-[11px] leading-relaxed text-primary/90 dark:text-primary">
                                {t('scaleModal.fixedBandScaleEventCopyHint', 'A formação será copiada para este evento. Presença e notificações continuam na Escala de Músicas.')}
                              </p>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {formData.bandScaleId && !selectedFixedBandScaleId && (
                  <p className="text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                    {t('scaleModal.legacyBandLinked', 'Esta escala possui uma formação antiga vinculada. Selecione uma escala fixa para substituí-la, ou mantenha como está.')}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {scaleType === "band" && (
          <div className="bg-slate-50 dark:bg-[#1C1C1E]/50 border border-slate-200 dark:border-white/5 rounded-2xl p-5 sm:p-6 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
               <div>
                  <h3 className="text-[15px] font-bold text-slate-900 dark:text-white flex items-center gap-2">
                     {t('scaleModal.linkMusicScale')}
                     <span className="bg-primary/10 text-primary text-[10px] uppercase tracking-widest font-black px-2 py-0.5 rounded-full">{t('scaleModal.optional')}</span>
                  </h3>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">{t('scaleModal.linkMusicDesc')}</p>
               </div>
               {hasCapability('musicscale.scales.manage') && (
                 <Button type="button" variant="secondary" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsCreatingNestedMusicScale(true); }} className="sm:w-auto w-full text-[13px] whitespace-nowrap">
                    {t('scaleModal.createNew')}
                 </Button>
               )}
            </div>
            
            {availableMusicScales.length === 0 ? (
               <div className="flex flex-col items-center justify-center p-6 border border-dashed border-slate-200 dark:border-white/10 rounded-xl bg-white/50 dark:bg-black/20">
                  <span className="text-[14px] font-medium text-slate-600 dark:text-slate-300">{t('bandScaleModal.noMusicScaleLinked')}</span>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 text-center">
                    {hasCapability('musicscale.scales.manage') 
                        ? t('scaleModal.noMusicScalesDesc')
                        : t('scaleModal.noMusicScalesNoPerm')}
                  </p>
                  {hasCapability('musicscale.scales.manage') && (
                      <Button type="button" variant="secondary" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsCreatingNestedMusicScale(true); }} className="mt-4 text-[13px]">
                        {t('bandScaleModal.createMusicScale')}
                      </Button>
                  )}
               </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[220px] overflow-y-auto pr-2 custom-scrollbar">
                {availableMusicScales.map(ms => {
                   const isSelected = formData.musicScaleId === ms.id;
                   const dateObj = new Date(ms.date + "T00:00:00");
                   const day = dateObj.getDate().toString().padStart(2, "0");
                   const month = dateObj.toLocaleDateString(i18n.resolvedLanguage || i18n.language || "pt-BR", { month: "short" }).replace(".", "").toUpperCase();
                   
                   return (
                      <div 
                         key={ms.id} 
                         onClick={() => setFormData(prev => ({...prev, musicScaleId: isSelected ? null : ms.id}))}
                         className={`flex cursor-pointer border rounded-xl overflow-hidden transition-all duration-300 ${isSelected ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-slate-200 dark:border-white/5 bg-white dark:bg-[#252528] hover:border-primary/50 hover:shadow-md"}`}
                      >
                         <div className={`w-12 flex-shrink-0 flex flex-col items-center justify-center p-2 border-r ${isSelected ? "border-primary/20 bg-primary/10" : "border-slate-200 dark:border-white/5 dark:bg-black/20"}`}>
                            <span className={`text-[9px] font-black uppercase tracking-widest ${isSelected ? "text-primary": "text-slate-400"}`}>{month}</span>
                            <span className={`text-lg font-black leading-none mt-1 ${isSelected ? "text-primary": "text-slate-700 dark:text-slate-300"}`}>{day}</span>
                         </div>
                         <div className="p-3 flex-1 min-w-0 flex flex-col justify-center">
                             <div className="flex items-center gap-2 mb-1">
                                <span className={`text-[13px] font-bold truncate ${isSelected ? "text-primary" : "text-slate-800 dark:text-gray-100"}`}>{ms.eventType.name}</span>
                                {isSelected && <span className="text-[9px] uppercase tracking-widest font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded ml-auto">{t('scaleModal.selected')}</span>}
                             </div>
                             {ms.eventName && <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate mb-1">{ms.eventName.name}</span>}
                             <div className="flex items-center gap-3 text-[10px] text-slate-500 font-medium">
                                 <span className="flex items-center gap-1"><MusicNoteIcon className="w-3 h-3" /> {t('scaleModal.musicCount', { count: ms.songs.length })}</span>
                                 {ms.bandScaleId && !isSelected && <span className="text-amber-500 opacity-80 truncate">{t('scaleModal.alreadyLinked')}</span>}
                             </div>
                         </div>
                      </div>
                   )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Montagem */}
        <div className={steps[currentStep]?.id === 'build' ? "flex flex-col animate-fade-in gap-4" : "hidden"}>
          {scaleType === "music" && (
            <MusicBuilder
              ref={musicBuilderRef}
              formData={formData}
              setFormData={setFormData}
              songs={songs}
              tags={tags}
              onUpdateSongSettings={handleUpdateSongSettings}
            />
          )}

          {scaleType === "band" && (
            <div className="flex flex-col space-y-6 pt-1">
              <div className="shrink-0 bg-slate-50 dark:bg-[#1C1C1E]/50 border border-slate-200 dark:border-white/5 rounded-2xl p-5 sm:p-6 mb-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                   <div className="max-w-xl">
                      <h3 className="text-[15px] font-bold text-slate-900 dark:text-white flex items-center gap-2">
                         {t('bandScaleModal.reusableFormationTitle', 'Banda fixa e reutilizável')}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {t('bandScaleModal.reusableFormationDescription', 'Use uma formação já salva ou salve a formação atual para reutilizar sem limite. Cada evento recebe sua própria cópia, preservando o histórico.')}
                      </p>
                   </div>
                   <div className="w-full sm:w-auto">
                      <label htmlFor="fixed-scale-select" className="sr-only">
                        {t('bandScaleModal.useSavedFormation')}
                      </label>
                      <select
                        id="fixed-scale-select"
                        value={selectedFixedBandScaleId}
                        onChange={(e) => handleApplyFixedScale(e.target.value)}
                        className="block w-full sm:w-64 rounded-xl bg-white dark:bg-[#252528] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white px-4 py-2.5 shadow-sm outline-none hover:border-primary/40 focus:ring-[3px] focus:ring-primary/10 transition-all font-medium text-xs"
                      >
                        <option value="" disabled className={formOptionClass}>
                          {t('scaleModal.fixedScalePlaceholder')}
                        </option>
                        {fixedBandScales.map((fs) => (
                          <option key={fs.id} value={fs.id} className={formOptionClass}>
                            {fs.name}
                          </option>
                        ))}
                      </select>
                   </div>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-white/5">
                  {!showSaveFixedFormation ? (
                    <button
                      type="button"
                      data-testid="open-save-fixed-band-formation"
                      onClick={() => setShowSaveFixedFormation(true)}
                      disabled={!formData.assignments?.length || isSubmitting || isSubmittingNested}
                      className="inline-flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:border-primary/30 hover:text-primary-dark disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:text-primary-light"
                    >
                      {t('bandScaleModal.saveAsFixedFormation', 'Salvar como banda fixa')}
                    </button>
                  ) : (
                    <div className="rounded-xl border border-primary/20 bg-white/80 p-3.5 dark:bg-black/20">
                      <label htmlFor="fixed-formation-name" className={formLabelClass}>
                        {t('bandScaleModal.fixedFormationName', 'Nome da banda fixa')}
                      </label>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <input
                          id="fixed-formation-name"
                          type="text"
                          value={fixedFormationName}
                          onChange={(e) => setFixedFormationName(e.target.value)}
                          maxLength={80}
                          autoFocus
                          placeholder={t('bandScaleModal.fixedFormationNamePlaceholder', 'Ex.: Banda Principal, Equipe A...')}
                          className="input-base w-full flex-1"
                        />
                        <div className="flex gap-2 sm:shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setShowSaveFixedFormation(false);
                              setFixedFormationName("");
                            }}
                            disabled={isSavingFixedFormation}
                          >
                            {t('common.cancel', 'Cancelar')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            data-testid="save-fixed-band-formation"
                            onClick={handleSaveFixedFormation}
                            disabled={isSavingFixedFormation || !fixedFormationName.trim()}
                          >
                            {isSavingFixedFormation ? <Spinner size="sm" /> : t('bandScaleModal.fixedFormationSave', 'Salvar banda fixa')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              
              <div className="flex flex-col">
                <BandBuilder
                  ref={bandBuilderRef}
                  formData={formData}
                  setFormData={setFormData}
                  instrumentsByCat={instrumentsByCat}
                  allUsers={allUsers}
                  populatedBandScales={populatedBandScales}
                  musicScales={populatedScales}
                />
              </div>
            </div>
          )}
        </div>

        {/* Step 3: Revisão e Observações */}
        <div className={steps[currentStep]?.id === 'review' ? "flex flex-col animate-fade-in space-y-6 p-1" : "hidden"}>
          {steps[currentStep]?.id === 'review' && (
            <>
            <div className="bg-gradient-to-br from-[#121214] to-black border border-white/10 shadow-xl rounded-2xl p-5 sm:p-6 mb-2 text-white">
              <h4 className="text-[11px] font-black text-slate-400 mb-4 tracking-widest uppercase">
                {t('scaleModal.reviewSummary', 'Resumo da Escala')}
              </h4>
              <div className="flex flex-wrap gap-3">
                <div className="bg-white/5 border border-white/10 px-3 py-1.5 rounded-lg flex items-center gap-2">
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-widest">{t('scaleModal.date')}</span>
                  <span className="text-[13px] font-bold text-white">
                    {formData.date ? new Date(formData.date + "T12:00:00").toLocaleDateString(
                      i18n.resolvedLanguage || i18n.language || "pt-BR", 
                      { day: "2-digit", month: "2-digit", year: "numeric" }
                    ) : "-"}
                    {formData.time ? ` ${t('notifications.atTime', 'às')} ${formData.time}` : ""}
                  </span>
                </div>
                
                <div className="bg-white/5 border border-white/10 px-3 py-1.5 rounded-lg flex items-center gap-2">
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-widest">{t('scaleModal.eventType')} / {t('scaleModal.location')}</span>
                  <span className="text-[13px] font-bold text-white">
                    {eventTypes.find((e) => e.id === formData.eventTypeId)?.name || "-"}
                    {' • '}
                    {locations.find((l) => l.id === formData.locationId)?.name || "-"}
                  </span>
                </div>
                
                {formData.eventNameId && (
                  <div className="bg-white/5 border border-white/10 px-3 py-1.5 rounded-lg flex items-center gap-2">
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-widest">{t('scaleModal.eventName')}</span>
                    <span className="text-[13px] font-bold text-white">
                      {eventNames.find((e) => e.id === formData.eventNameId)?.name || "-"}
                    </span>
                  </div>
                )}
              </div>
            </div>

              <div className="mt-5 pt-5 border-t border-slate-200 dark:border-white/10">
                {scaleType === "music" ? (
                  <ScaleReviewRepertoire
                    songIds={formData.songIds || []}
                    songs={songs}
                    tags={tags}
                    songSettings={formData.songSettings}
                    medleys={formData.medleys || []}
                    onUpdateSongSettings={handleUpdateSongSettings}
                    onSongIdsChange={(newSongIds) => setFormData((prev: any) => ({ ...prev, songIds: newSongIds }))}
                    goToStep={goToStep}
                  />
                ) : (
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[10px] sm:text-xs uppercase font-bold tracking-widest mb-3">{t('scaleModal.team', 'Formação da Equipe')}</span>
                    {formData.assignments && formData.assignments.length > 0 ? (
                      <ul className="space-y-2 text-slate-900 dark:text-white">
                        {formData.assignments.filter(a => a.userId && a.instrumentId).map((a, i) => {
                          const user = allUsers.find(u => u.uid === a.userId);
                          const inst = instruments.find(ins => ins.id === a.instrumentId);
                          return (
                            <li key={i} className="text-sm flex items-center gap-2.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-primary/60"></span>
                              <span className="font-bold truncate">{user ? user.displayName : "..."}</span>
                              <span className="text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider font-semibold">({inst ? inst.name : "..."})</span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <span className="text-sm text-slate-400 italic">{t("scaleModal.noMembersSelected")}</span>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
          
          <div>
            <label htmlFor="observations" className={formLabelClass}>
              {t('scaleModal.observations')}
            </label>
            <textarea
              name="observations"
            id="observations"
            rows={3}
            value={formData.observations || ""}
            placeholder={t('scaleModal.observationsPlaceholder')}
            onChange={handleChange}
            className={`${formInputClass} min-h-[60px]`}
          ></textarea>
        </div>
      </div>
      </form>
      </PremiumSheetModal>
      {showDeleteDraftConfirm && existingDraftScaleId && (
        <div className="fixed inset-0 z-[10020] flex items-end sm:items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => !isDeletingDraft && setShowDeleteDraftConfirm(false)}
          ></div>
          <div className="relative z-10 w-full max-w-md rounded-[24px] border border-red-500/15 bg-white p-6 shadow-2xl dark:bg-[#101116] sm:p-7 animate-scale-in">
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 dark:text-red-300">
              <Trash2 className="h-5 w-5" />
            </div>
            <h3 className="text-xl font-black tracking-tight text-slate-950 dark:text-white">
              {t('scaleModal.deleteDraftTitle', 'Excluir este rascunho?')}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {t('scaleModal.deleteDraftDescription', 'O rascunho será excluído permanentemente. Se houver uma escala de banda vinculada, ela também será removida para não deixar dados órfãos.')}
            </p>
            <p className="mt-3 text-xs font-semibold text-red-600/90 dark:text-red-300/90">
              {t('scaleModal.deleteDraftPermanent', 'Esta ação não pode ser desfeita.')}
            </p>
            <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowDeleteDraftConfirm(false)}
                disabled={isDeletingDraft}
                className="h-12 rounded-xl"
              >
                {t('common.cancel', 'Cancelar')}
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void handleDeleteDraft()}
                disabled={isDeletingDraft}
                className="h-12 rounded-xl bg-red-600 text-white hover:bg-red-500 border-none"
                data-testid="confirm-delete-scale-draft"
              >
                {isDeletingDraft ? <Spinner size="sm" /> : <Trash2 className="h-4 w-4 mr-2" />}
                {isDeletingDraft
                  ? t('scaleModal.deletingDraft', 'Excluindo...')
                  : t('scaleModal.confirmDeleteDraft', 'Excluir rascunho')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showCancelConfirm && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm transition-opacity" onClick={() => setShowCancelConfirm(false)}></div>
          <div className="relative z-10 w-full max-w-sm bg-white dark:bg-[#111318] rounded-2xl p-6 shadow-2xl border border-slate-200 dark:border-white/10 animate-scale-in">
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">{t('scaleModal.discardChangesTitle', 'Descartar alterações?')}</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">{t('scaleModal.discardChangesDescription', 'Você fez alterações nesta escala que ainda não foram salvas.')}</p>
            <div className="flex flex-col gap-2.5">
              <Button type="button" variant="primary" onClick={() => setShowCancelConfirm(false)} className="w-full h-12 rounded-xl">
                {t('scaleModal.keepEditing', 'Continuar editando')}
              </Button>
              <Button type="button" variant="danger" onClick={handleDiscardChanges} className="w-full h-12 rounded-xl bg-red-500/10 text-red-600 dark:bg-red-500/20 dark:text-red-400 border-none hover:bg-red-500/20 dark:hover:bg-red-500/30">
                {t('scaleModal.discardAndExit', 'Descartar e sair')}
              </Button>
            </div>
          </div>
        </div>
      )}


      <FixedBandScaleManagerModal
        isOpen={isCreatingNestedBandScale}
        onClose={() => setIsCreatingNestedBandScale(false)}
      />

      {isCreatingNestedMusicScale && (
        <ModernScaleForm
          isOpen={true}
          scaleType="music"
          preselectedSongIds={[]}
          scaleToEdit={{
            date: formData.date || new Date().toISOString().split("T")[0],
            time: formData.time || "",
            eventTypeId: formData.eventTypeId || "",
            locationId: formData.locationId || "",
            eventNameId: formData.eventNameId || "",
            observations: "",
            songIds: []
          }}
          onSave={async (nestedData) => {
            if (!api) return;
            setIsSubmittingNested(true);
            try {
              const musicScaleId = await api.scales.create(nestedData as any);
              setFormData(prev => ({...prev, musicScaleId}));
              setIsCreatingNestedMusicScale(false);
              await refreshData();
              toast({ type: 'success', message: t('scaleModal.musicScaleCreated', 'Escala de músicas criada e vinculada com sucesso.') });
            } catch (e: any) {
              console.error(e);
              toast({ type: 'error', message: t('common.error', 'Erro'), description: `${e?.message || t('common.errorCreatingScale', 'Erro ao criar escala')} (${e?.code || ''})` });
            } finally {
              setIsSubmittingNested(false);
            }
          }}
          onClose={() => setIsCreatingNestedMusicScale(false)}
          isSubmitting={isSubmittingNested}
          zIndexClass="z-[9999]"
        />
      )}
    </>
  );
};

export default ModernScaleForm;
