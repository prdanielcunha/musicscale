import { LibrarySyncPreview } from './LibrarySyncPreview';
import SongMaterials from './SongMaterials';
import { MusicalNote } from '../common/MusicalNote';
import { mergeTabDescriptors } from '../../utils/tablatureTranspose';
import { applyScaleSongSettings, getEffectiveKey } from "../../utils/scaleSongSettings";
import { logger } from "../../lib/logger";

import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { toEpochMillis } from "../../utils/chordEngine";
import { useNavigate } from "react-router-dom";
import { Layers3 } from "lucide-react";
import { useMedleyStudioV2Pilot } from "../../hooks/useMedleyStudioV2Pilot";
import type { PopulatedSong, PopulatedScale, Scale, ScaleSongNavigationContext } from "../../types";
import { useApi } from "../../contexts/ApiContext";
import { useMusic } from "../../contexts/MusicDataContext";
import { useModals } from "../../contexts/ModalContext";
import { getScaleTitle } from "../../utils/scaleHelper";
import { useCapability } from "../../hooks/useCapability";
import Modal from "../common/Modal";
import Button from "../common/Button";
import Tag from "../common/Tag";
import { CalendarIcon } from "../icons/CalendarIcon";
import { KeyIcon } from "../icons/KeyIcon";
import { BpmIcon } from "../icons/BpmIcon";
import { HashIcon } from "../icons/HashIcon";
import { HistoryIcon } from "../icons/HistoryIcon";
import { UserIcon } from "../icons/UserIcon";
import ChordsViewerModal from "./ChordsViewerModal";
import { ChordsIcon } from "../icons/ChordsIcon";
import { VideoIcon } from "../icons/VideoIcon";
import { LyricsIcon } from "../icons/LyricsIcon";
import WebViewerModal from "../common/WebViewerModal";
import LyricsViewerModal from "./LyricsViewerModal";
import GenerateLyricsDialog from "./GenerateLyricsDialog";
import TechnicalPartsModal from "./TechnicalPartsModal";
import { buildSongParts, getFocusedSongParts } from "./songParts";
import Metronome from "../common/Metronome";
import { useToast } from "../../contexts/ToastContext";
import { useAuth } from "../../contexts/AuthContext";
import { submitFeedback } from "../../services/feedback";
import { ShareIcon } from "../icons/ShareIcon";
import { LinkIcon } from "../icons/LinkIcon";
import { toPng, toBlob } from "html-to-image";
import SongShareImage from "./SongShareImage";
import { clearPerformanceState } from "../../services/offline/database";
import { getReadableLyrics } from "../../utils/readableLyrics";
import { RehearsalReferenceCard } from "./RehearsalReferenceCard";
import Spinner from "../common/Spinner";
import { LiveRepertoireSearchDialog } from "./LiveRepertoireSearchDialog";
import { saveLiveScaleInsertion, LiveScaleInsertApiError } from "../../services/liveScaleInsertApi";
import { doc, getDocFromServer } from "firebase/firestore";
import { db } from "../../services/firebase";
import { reconcileLiveSetlist } from "../../utils/reconcileLiveSetlist";
import { projectScaleReaderSong } from "../../utils/scaleReaderRevisionProjection";

// Icons
const EditIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-4 w-4"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002 2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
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
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
    />
  </svg>
);
const PlusIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-4 w-4"
    viewBox="0 0 20 20"
    fill="currentColor"
    {...props}
  >
    <path
      fillRule="evenodd"
      d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z"
      clipRule="evenodd"
    />
  </svg>
);
const ExternalLinkIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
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
      strokeWidth={2}
      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
    />
  </svg>
);
const ChevronRightIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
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
      d="M8.25 4.5l7.5 7.5-7.5 7.5"
    />
  </svg>
);
const ImageIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
    <circle cx="8.5" cy="8.5" r="1.5"></circle>
    <polyline points="21 15 16 10 5 21"></polyline>
  </svg>
);

const Popover: React.FC<{
  triggerRef: React.RefObject<HTMLElement>;
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  popoverRef: React.RefObject<HTMLDivElement>;
}> = ({ triggerRef, isOpen, onClose, children, className, popoverRef }) => {
  const [style, setStyle] = useState<React.CSSProperties>({
    opacity: 0,
    position: "fixed",
  });

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isOpen &&
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose, popoverRef, triggerRef]);

  useLayoutEffect(() => {
    const calculatePosition = () => {
      if (isOpen && triggerRef.current && popoverRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const popoverEl = popoverRef.current;

        const popoverWidth = popoverEl.offsetWidth;
        const popoverHeight = popoverEl.offsetHeight;

        let top = rect.bottom + 8;
        let left = rect.right - popoverWidth;

        if (left + popoverWidth > window.innerWidth - 16) {
          left = rect.right - popoverWidth;
        }
        if (left < 16) {
          left = 16;
        }
        if (top + popoverHeight > window.innerHeight - 16) {
          top = rect.top - popoverHeight - 8;
        }
        if (top < 16) {
          top = 16;
        }

        setStyle({
          position: "fixed",
          top: `${top}px`,
          left: `${left}px`,
          opacity: 1,
          transition: "opacity 0.1s ease-out, transform 0.1s ease-out",
          transform: "translateY(0)",
        });
      }
    };

    if (isOpen) {
      setStyle({
        position: "fixed",
        top: "-9999px",
        left: "-9999px",
        opacity: 0,
        transform: "translateY(-10px)",
      });
      requestAnimationFrame(() => {
        calculatePosition();
      });
    } else {
      setStyle({
        ...style,
        opacity: 0,
        transform: "translateY(-10px)",
        pointerEvents: "none",
      });
    }

    window.addEventListener("resize", calculatePosition);
    window.addEventListener("scroll", calculatePosition, true);

    return () => {
      window.removeEventListener("resize", calculatePosition);
      window.removeEventListener("scroll", calculatePosition, true);
    };
  }, [isOpen, triggerRef, popoverRef]);

  return createPortal(
    <div ref={popoverRef} style={style} className={className}>
      {children}
    </div>,
    document.body,
  );
};

/** A router-dependent action is mounted only when the new feature is enabled. */
const SongMedleyAction: React.FC<{ songId: string; label: string; onClose: () => void }> = ({ songId, label, onClose }) => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => { onClose(); navigate('/songs?medleySongId=' + encodeURIComponent(songId)); }} title={label} aria-label={label} className="w-11 h-11 flex-shrink-0 bg-sky-500/10 border border-sky-400/20 hover:bg-sky-500/20 text-sky-300 flex items-center justify-center rounded-[14px] transition-colors"><Layers3 className="w-4 h-4" /></button>;
};

interface SongDetailModalProps {
  song: PopulatedSong | null;
  onClose: () => void;
  onEdit: (song: PopulatedSong) => void;
  onDelete: (song: PopulatedSong) => void;
  onCreateScale: (song: PopulatedSong) => void;
  scaleContext: ScaleSongNavigationContext | null;
  onNavigate: (direction: "next" | "previous" | number) => void;
  onReconcileLiveSetlist?: (scope: { organizationId: string; actorUid: string; scaleId: string; currentSongId: string }, next: ScaleSongNavigationContext, mode: "chords" | "lyrics") => boolean;
  startInPerformanceMode?: boolean;
  openMode?: "detail" | "lyrics" | "chords" | "performance";
}

const statusMap = {
  active: {
    text: "Ativa",
    className:
      "bg-green-100 dark:bg-green-500/20 text-green-800 dark:text-green-300",
  },
  inactive: {
    text: "Inativa",
    className:
      "bg-slate-200 dark:bg-gray-600/50 text-slate-600 dark:text-gray-400",
  },
};

const InfoCard: React.FC<{
  title: string;
  children: React.ReactNode;
  className?: string;
}> = ({ title, children, className = "" }) => (
  <div
    className={`bg-white dark:bg-[#2C2C2E] p-5 rounded-[20px] shadow-[0_2px_8px_rgba(0,0,0,0.04)] dark:shadow-none ${className}`}
  >
    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500 mb-2">
      {title}
    </h4>
    {children}
  </div>
);

const SongDetailModal: React.FC<SongDetailModalProps> = ({
  song: initialSong,
  onClose,
  onEdit,
  onDelete,
  onCreateScale,
  scaleContext,
  onNavigate,
  onReconcileLiveSetlist,
  startInPerformanceMode,
  openMode,
}) => {
  const { t, i18n } = useTranslation();
  const { enabled: medleyStudioEnabled } = useMedleyStudioV2Pilot();
  const api = useApi();
  const { songs, populatedScales: scales, refreshData } = useMusic();
  const { openScaleDetail, saveChord, isSubmitting, openFeedback, openPersistedChordKeyRepair } = useModals();
  const { feedbackToast } = useToast();
  const { userProfile, user, effectiveOrganizationId, isSupportMode } = useAuth();
  const { hasCapability } = useCapability();
  
  const canManageSongs = hasCapability('musicscale.songs.edit');
  const canManageScales = hasCapability('musicscale.scales.manage');

  const [song, setSong] = useState<PopulatedSong | null>(null);
  
  // Performance mode state tracking
  const [performanceStartTime, setPerformanceStartTime] = useState<number | null>(null);

  const [isChordsViewerOpen, setIsChordsViewerOpen] = useState(false);
  const [isWebViewerOpen, setIsWebViewerOpen] = useState(false);
  const [isLyricsViewerOpen, setIsLyricsViewerOpen] = useState(false);
  const [isGenerateLyricsOpen, setIsGenerateLyricsOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [isTechnicalPartsOpen, setIsTechnicalPartsOpen] = useState(false);
  const [liveSearchScope, setLiveSearchScope] = useState<string | null>(null);
  const readerFormat = isLyricsViewerOpen ? "lyrics" : "chords";
  const canSearchLive = !!(user?.uid && !isSupportMode && effectiveOrganizationId && song?.organizationId === effectiveOrganizationId && scaleContext?.scaleId && (isChordsViewerOpen || isLyricsViewerOpen));
  const liveScope = canSearchLive ? JSON.stringify([user?.uid, effectiveOrganizationId, scaleContext?.scaleId, song?.id, readerFormat]) : null;
  const liveSearchOpen = !!liveScope && liveSearchScope === liveScope;
  useEffect(() => { setLiveSearchScope(null); }, [liveScope]);
  const openLiveSearch = canSearchLive ? () => setLiveSearchScope(liveScope) : undefined;
  const latestLiveScope = useRef(liveScope);
  latestLiveScope.current = liveScope;
  useEffect(() => () => { latestLiveScope.current = null; }, []);
  const activeScale = scales.find(item => item.id === scaleContext?.scaleId);
  const currentAnchor = scaleContext?.songs[scaleContext.currentIndex]?.id;
  const mayRequestInsertion = !!(user?.uid && effectiveOrganizationId && scaleContext?.scaleId &&
    activeScale?.status === "published" && onReconcileLiveSetlist &&
    (canManageScales || activeScale.eventAssignments?.some(assignment =>
      assignment.active === true && assignment.userId === user.uid &&
      ["musical_instrument", "vocal", "leadership"].includes(assignment.functionCategory))));
  const saveInsertion = async (candidate: PopulatedSong, placement: "next" | "end", idempotencyKey: string) => {
    const scope = liveScope;
    const scaleId = scaleContext?.scaleId;
    const organizationId = effectiveOrganizationId;
    const actorUid = user?.uid;
    if (!scope || latestLiveScope.current !== scope || !mayRequestInsertion || !scaleId || !organizationId || !actorUid || !currentAnchor ||
        candidate.organizationId !== organizationId || !scaleContext) throw new LiveScaleInsertApiError("SESSION_CHANGED", 401);
    const result = await saveLiveScaleInsertion({ organizationId, scaleId, actorUid, idempotencyKey,
      request: placement === "next" ? { songId: candidate.id, placement, anchorSongId: currentAnchor } : { songId: candidate.id, placement } });
    if (latestLiveScope.current !== scope) return { changed: result.changed, reconciled: false };
    try {
      const snapshot = await getDocFromServer(doc(db, "scales", scaleId));
      if (!snapshot.exists() || latestLiveScope.current !== scope) return { changed: result.changed, reconciled: false };
      const savedScale = { ...snapshot.data(), id: snapshot.id } as Scale;
      let resolvedLibrary=songs;
      if(savedScale.readerRevisionIds){
        const existing=new Set(scaleContext.songs.map(item=>item.id));
        const additions=savedScale.songIds.filter(id=>!existing.has(id)).map(id=>({
          scaleId,songId:id,revisionId:savedScale.readerRevisionIds![id]}));
        if(additions.some(item=>!item.revisionId))return {changed:result.changed,reconciled:false};
        const resolved=new Map<string,PopulatedSong>();
        const token=await user.getIdToken();
        for(let i=0;i<additions.length;i+=16){
          const response=await fetch('/api/orgs/'+encodeURIComponent(organizationId)+'/scale-reader-revisions',{
            method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',
            body:JSON.stringify({items:additions.slice(i,i+16)})});
          if(!response.ok||latestLiveScope.current!==scope)return {changed:result.changed,reconciled:false};
          const data=await response.json();
          if(data.organizationId!==organizationId||data.success!==true||!Array.isArray(data.revisions))return {changed:result.changed,reconciled:false};
          for(const row of data.revisions){
            const canonical=songs.find(item=>item.id===row.songId&&item.organizationId===organizationId);
            if(canonical&&row.scaleId===scaleId&&row.revisionId===savedScale.readerRevisionIds[row.songId])
              resolved.set(row.songId,projectScaleReaderSong(canonical,savedScale,row.version));
          }
        }
        resolvedLibrary=songs.map(item=>resolved.get(item.id)||item);
      }
      const next = reconcileLiveSetlist({ organizationId, savedScale, current: scaleContext, library: resolvedLibrary, insertedId: candidate.id });
      const reconciled = !!next && !!onReconcileLiveSetlist?.({ organizationId, actorUid, scaleId, currentSongId: currentAnchor }, next, readerFormat);
      return { changed: result.changed, reconciled };
    } catch (error) {
      logger.warn("Live insertion saved but reader refresh could not be confirmed", error);
      return { changed: result.changed, reconciled: false };
    }
  };
  const songParts = useMemo(() => buildSongParts(song), [song]);
  const focusedSongParts = useMemo(
    () => getFocusedSongParts(songParts, scaleContext?.assignmentNames),
    [songParts, scaleContext?.assignmentNames],
  );

  const readableLyrics = useMemo(() => getReadableLyrics(song), [song]);

  // Sharing
  const shareRef = useRef<HTMLDivElement>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [isSharePopoverOpen, setSharePopoverOpen] = useState(false);
  const shareButtonRef = useRef<HTMLButtonElement>(null);
  const sharePopoverRef = useRef<HTMLDivElement>(null);
  const [sharingImageSrc, setSharingImageSrc] = useState<string | null>(null);
  const [isIosShareModalOpen, setIsIosShareModalOpen] = useState(false);

  const preferenceKey = userProfile?.uid && initialSong?.organizationId && scaleContext?.scaleId
    ? JSON.stringify(["musicScale.reader", userProfile.uid, initialSong.organizationId, scaleContext.scaleId])
    : null;
  // A scale reader is a session, not a live view of a changing repertoire.
  // Capture all upcoming songs at entry, including those not yet opened.
  const standaloneReaderOpen = startInPerformanceMode || (openMode && openMode !== "detail") ||
    isChordsViewerOpen || isLyricsViewerOpen || isWebViewerOpen;
  const readerSessionScope = user?.uid && effectiveOrganizationId &&
    initialSong?.organizationId === effectiveOrganizationId
    ? scaleContext?.scaleId
      ? JSON.stringify([user.uid, effectiveOrganizationId, "scale", scaleContext.scaleId])
      : standaloneReaderOpen ? JSON.stringify([user.uid, effectiveOrganizationId, "song", initialSong.id]) : null
    : null;
  const readerSnapshots = useRef<{ scope: string; songs: Map<string, PopulatedSong> } | null>(null);
  const lastReaderSelection = useRef<string | null>(null);
  const currentReaderScope = useRef(readerSessionScope);
  currentReaderScope.current = readerSessionScope;
  const updateReaderSong = (updatedSong: PopulatedSong) => {
    if (currentReaderScope.current !== readerSessionScope || updatedSong.id !== initialSong?.id ||
        (readerSessionScope && updatedSong.organizationId !== effectiveOrganizationId)) return;
    if (readerSessionScope && readerSnapshots.current?.scope === readerSessionScope) {
      readerSnapshots.current.songs.set(updatedSong.id, updatedSong);
    }
    setSong(previous => previous?.id === updatedSong.id ? updatedSong : previous);
  };
  const preferredReader = useRef<"lyrics" | "chords" | null>(null);
  useEffect(() => {
    preferredReader.current = null;
    if (!preferenceKey) return;
    try {
      const value = localStorage.getItem(preferenceKey);
      if (value === "lyrics" || value === "chords") preferredReader.current = value;
    } catch { /* Reading still works when storage is unavailable. */ }
  }, [preferenceKey, !!initialSong]);

  function switchReader(mode: "lyrics" | "chords") {
    preferredReader.current = mode;
    if (preferenceKey) {
      try { localStorage.setItem(preferenceKey, mode); } catch { /* Session-only preference. */ }
    }
    setIsLyricsViewerOpen(mode === "lyrics");
    setIsChordsViewerOpen(mode === "chords");
  }

  useEffect(() => {
    if (initialSong) {
      const requestedMode = openMode || (startInPerformanceMode ? "performance" : "detail");
      let resolvedSong: PopulatedSong;
      if (readerSessionScope) {
        if (readerSnapshots.current?.scope !== readerSessionScope) {
          readerSnapshots.current = { scope: readerSessionScope, songs: new Map() };
        }
        const snapshots = readerSnapshots.current.songs;
        for (const item of scaleContext?.songs || []) {
          if (item.organizationId === effectiveOrganizationId && !snapshots.has(item.id)) snapshots.set(item.id, item);
        }
        if (!snapshots.has(initialSong.id)) {
          const standaloneSource = !scaleContext?.scaleId
            ? (song?.id === initialSong.id && song.organizationId === effectiveOrganizationId ? song :
              songs.find(item => item.id === initialSong.id && item.organizationId === effectiveOrganizationId))
            : null;
          snapshots.set(initialSong.id, standaloneSource || initialSong);
        }
        resolvedSong = snapshots.get(initialSong.id)!;
        // A known rights/integrity denial takes precedence over the in-memory
        // session. Rehydrate an unavailable snapshot only from its exact pin.
        const latestPinned = activeScale?.readerRevisionIds && activeScale.songs?.find(item=>
          item.id===initialSong.id&&item.organizationId===effectiveOrganizationId);
        if(latestPinned&&(latestPinned.readerRevisionUnavailable||
          (resolvedSong.readerRevisionUnavailable&&latestPinned.readerRevisionId===resolvedSong.readerRevisionId))){
          resolvedSong=latestPinned;snapshots.set(initialSong.id,latestPinned);
        }
        const selection = JSON.stringify([readerSessionScope, initialSong.id, requestedMode,!!resolvedSong.readerRevisionUnavailable]);
        // Refreshing the library must not reopen the reader or reset its mode.
        if (lastReaderSelection.current === selection) return;
        lastReaderSelection.current = selection;
      } else {
        readerSnapshots.current = null;
        lastReaderSelection.current = null;
        const canonicalSong = songs.find(s => s.id === initialSong.id && s.organizationId === initialSong.organizationId) || initialSong;
        resolvedSong = scaleContext
          ? applyScaleSongSettings(canonicalSong, { key: getEffectiveKey(initialSong), bpm: initialSong.bpm })
          : canonicalSong;
      }
      setSong(resolvedSong);
      if(resolvedSong.readerRevisionUnavailable){
        setIsChordsViewerOpen(false);setIsLyricsViewerOpen(false);setIsWebViewerOpen(false);
        return;
      }

      const preferred = scaleContext?.personalPreparation ? preferredReader.current : null;
      const canUsePreference = preferred === "lyrics" ? !!getReadableLyrics(resolvedSong) : preferred === "chords" && !!resolvedSong.chords;
      const effectiveMode = (requestedMode === "chords" || requestedMode === "lyrics") && canUsePreference ? preferred : requestedMode;
      if (effectiveMode !== "detail") {
        setIsChordsViewerOpen(false);
        setIsLyricsViewerOpen(false);
        setIsWebViewerOpen(false);
      }

      if (effectiveMode === "performance") {
        if (!performanceStartTime) setPerformanceStartTime(Date.now());
        
        if (resolvedSong.chords) {
          setIsChordsViewerOpen(true);
        } else if (resolvedSong.chordsUrl) {
          setIsWebViewerOpen(true);
        } else {
          setIsLyricsViewerOpen(true);
        }
      } else if (effectiveMode === "chords") {
        if (resolvedSong.chords) {
          setIsChordsViewerOpen(true);
        } else if (resolvedSong.chordsUrl) {
          setIsWebViewerOpen(true);
        }
      } else if (effectiveMode === "lyrics") {
        setIsLyricsViewerOpen(true);
      }
    } else {
      readerSnapshots.current = null;
      lastReaderSelection.current = null;
      setMaterialsOpen(false);
      setSong(null);
      setIsChordsViewerOpen(false);
      setIsWebViewerOpen(false);
      setIsLyricsViewerOpen(false);
      setIsTechnicalPartsOpen(false);
    }
  }, [initialSong, songs, startInPerformanceMode, openMode, scaleContext, preferenceKey, readerSessionScope, effectiveOrganizationId, activeScale]);

  const handleClosePerformance = () => {
    setIsChordsViewerOpen(false);
    setIsWebViewerOpen(false);
    setIsLyricsViewerOpen(false);
    
    // Clear recovery state since they explicitly exited
    clearPerformanceState().catch(e => console.error("Could not clear performance state", e));
    
    const isDirectOpen = startInPerformanceMode || (openMode && openMode !== "detail");
    
    // Feedback Logic: If they spent more than 8 seconds in performance mode, ask for feedback
    const isPerformanceRun = startInPerformanceMode || openMode === "performance";
    if (isPerformanceRun && performanceStartTime && Date.now() - performanceStartTime > 8000) {
       setTimeout(() => {
         feedbackToast(
           "Como foi usar o MusicScale no palco?",
           () => { submitFeedback(userProfile?.uid, userProfile?.organizationId, { type: 'rating', rating: 'positive', context: 'performance_mode' }); },
           () => { 
             submitFeedback(userProfile?.uid, userProfile?.organizationId, { type: 'rating', rating: 'negative', context: 'performance_mode' });
             openFeedback('feedback'); 
           },
           "Incrível ✨",
           "Precisa melhorar"
         );
       }, 500);
    }
    
    // Notify parent to close if it was started right into performance mode or specific mode
    if (isDirectOpen) {
      setPerformanceStartTime(null);
      onClose();
    }
  };

  const upcomingScalesForSong = useMemo(() => {
    if (!song) return [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return scales
      .filter(
        (s) =>
          new Date(s.date + "T00:00:00") >= today &&
          s.songs.some((scaleSong) => scaleSong.id === song.id),
      )
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .slice(0, 3);
  }, [song, scales]);

  const handleCopyLink = () => {
    if (!song) return;
    const baseUrl = window.location.href
      .split("#")[0]
      .replace(/index\.html$/, "");
    const link = `${baseUrl}#/?openSongId=${song.id}`;
    navigator.clipboard
      .writeText(link)
      .then(() => {
        alert("Link copiado para a área de transferência!");
      })
      .catch((err) => {
        logger.error("Failed to copy link: ", err);
        alert("Falha ao copiar o link.");
      });
  };

  const handleShare = async () => {
    if (!shareRef.current || !song) return;
    setIsSharing(true);

    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const link = `${window.location.origin}/#/songs/${song.id}`;
    const text = `Confira a música "${song.title}" - ${song.artist}.\n\nAcesso direto: ${link}`;

    if (isIos) {
      try {
        const dataUrl = await toPng(shareRef.current, { cacheBust: true, pixelRatio: 2, backgroundColor: "#111827", skipAutoScale: true });
        setSharingImageSrc(dataUrl);
        setIsIosShareModalOpen(true);
        navigator.clipboard.writeText(text).catch(() => {});
      } catch (e) {
        logger.error("Error generating iOS share image: ", e);
        navigator.clipboard.writeText(text).catch(() => {});
        alert("Link copiado! Pressione e cole onde quiser.");
      } finally {
        setIsSharing(false);
      }
      return;
    }

    const getFilename = () => {
      return `${song.title.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.png`;
    };

    const downloadImageFallback = (blobOrUrl) => {
      const url = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
      const linkElement = document.createElement("a");
      linkElement.download = getFilename();
      linkElement.href = url;
      document.body.appendChild(linkElement);
      linkElement.click();
      document.body.removeChild(linkElement);
      if (typeof blobOrUrl !== "string") setTimeout(() => URL.revokeObjectURL(url), 5000);
    };

    try {
      const blob = await toBlob(shareRef.current, {
        cacheBust: true, pixelRatio: 2, backgroundColor: "#111827", skipAutoScale: true,
        filter: (n) => !["SCRIPT", "OBJECT", "IFRAME", "LINK", "STYLE", "VIDEO", "AUDIO"].includes(n.tagName?.toUpperCase())
      });
      if (!blob) throw new Error("Falha ao gerar blob");

      const file = new File([blob], getFilename(), { type: "image/png" });
      const title = `Música: ${song.title}`;
      const shareDataWithFile = { title, text, files: [file] };

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share(shareDataWithFile);
      } else {
        downloadImageFallback(blob);
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        logger.info("Compartilhamento cancelado pelo usuario");
        return;
      }
      try {
        const dataUrl = await toPng(shareRef.current, { cacheBust: true, pixelRatio: 2, backgroundColor: "#111827", skipAutoScale: true });
        setSharingImageSrc(dataUrl);
        setIsIosShareModalOpen(true);
        navigator.clipboard.writeText(text).catch(() => {});
      } catch (e) {
        alert("Link copiado para a área de transferência!");
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } finally { setIsSharing(false); }
  };

  if (!song) return null;

  const dateFormatter = new Intl.DateTimeFormat(i18n?.language || "pt-BR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const createdAt = toEpochMillis(song.createdAt);
  const createdDate = createdAt !== null && !Number.isNaN(new Date(createdAt).getTime())
    ? dateFormatter.format(createdAt)
    : null;
  const lastPlayedAt = toEpochMillis(song.lastPlayed);
  const lastPlayedDate = lastPlayedAt !== null && !Number.isNaN(new Date(lastPlayedAt).getTime())
    ? dateFormatter.format(lastPlayedAt)
    : t("songs.neverPlayed");

  const fourMonthsAgo = new Date();
  fourMonthsAgo.setMonth(fourMonthsAgo.getMonth() - 4);
  const isConsideredNew =
    !!song.isNew && createdDate !== null && createdAt !== null && createdAt > fourMonthsAgo.getTime();

  const songStatus = song.status as string;
  const statusConfig = (statusMap as any)[songStatus] || {
    text: songStatus || "Desconhecido",
    className:
      "bg-slate-200 dark:bg-gray-600/50 text-slate-600 dark:text-gray-400",
  };

  const renderContent = () => (
    <div className={`fixed inset-0 z-[100] flex flex-col md:items-center justify-end md:justify-center ${song ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'} transition-opacity duration-300 isolate`}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={onClose} />
      
      <div className="relative w-full max-w-2xl bg-[#0b0c10] md:rounded-[2rem] rounded-t-[2rem] shadow-[0_0_40px_rgba(0,0,0,0.5)] border border-white/[0.08] flex flex-col max-h-[94dvh] md:max-h-[85dvh] animate-slide-up-sheet md:animate-scale-in overflow-hidden touch-auto">
        
        {/* Header Compacto */}
        <div className="flex-shrink-0 px-5 pt-3 md:pt-5 pb-4 border-b border-white/[0.08] relative z-20 bg-gradient-to-b from-white/[0.04] to-transparent">
          <div className="w-12 h-1.5 rounded-full bg-white/20 mx-auto mb-4 md:hidden cursor-pointer" onClick={onClose} />
          
          <div className="flex items-start justify-between mt-1">
             <div className="flex-1 min-w-0 pr-4">
                <h2 className="text-[22px] md:text-[26px] font-bold text-white tracking-tight truncate leading-tight">
                  {song.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  <span className="text-[14px] font-medium text-white/70">{song.artist}</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-white/20"></span>
                  <span className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${songStatus === 'active' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-white/5 text-white/50 border border-white/10'}`}>
                    {statusConfig.text}
                  </span>
                  {isConsideredNew && (
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      Nova
                    </span>
                  )}
                </div>
             </div>
             <button onClick={onClose} className="w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/70 transition-colors">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 1l12 12M13 1L1 13"/></svg>
             </button>
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
             {song.tags.map(tag => (
                <span key={tag.id} className="text-[11px] font-semibold bg-white/5 text-white/60 border border-white/10 px-2 py-0.5 rounded-md">
                   {tag.name}
                </span>
             ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar relative z-10 pb-[90px] md:pb-[100px]">
           <div className="p-5 md:p-8 space-y-8">
              
              {song.readerRevisionUnavailable&&<p role="alert" className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-sm text-amber-100">
                {t('curation.restore.readerUnavailable',{defaultValue:'A revisão fixada nesta escala está indisponível. Atualize a conexão ou procure o administrador.'})}
              </p>}
              {/* Resumo Musical / Metadados */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                 <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 flex flex-col justify-center items-center relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
                    {canManageSongs && (
                       <button
                         onClick={() => song && openPersistedChordKeyRepair(song, (updatedSong) => setSong(updatedSong))}
                         className="absolute top-2 right-2 p-1.5 text-white/30 hover:text-white/80 hover:bg-white/10 rounded-lg transition-all focus:outline-none focus:ring-1 focus:ring-indigo-500/30 z-10"
                         title={t('chordKeyRepair.title', 'Ajustar tom da cifra')}
                       >
                         <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                           <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A1.79 1.79 0 0020 18.25l-5.83-5.83M11.42 15.17l2.43-2.43M11.42 15.17L3 12h8l3-3 3 3h-2l-3.58 3.58M12 3v9h9" />
                         </svg>
                       </button>
                    )}
                    <KeyIcon className="w-4 h-4 text-indigo-400 mb-2" />
                    <span className="text-2xl font-black text-white leading-none mb-1"><MusicalNote value={song.key || '-'} /></span>
                    <span className="text-[10px] font-bold text-white/40 uppercase tracking-widest text-center">Tom</span>
                 </div>
                 
                 <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 flex flex-col justify-center items-center relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-pink-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
                    <BpmIcon className="w-4 h-4 text-pink-400 mb-2" />
                    <span className="text-2xl font-black text-white leading-none mb-1">{song.bpm || '-'}</span>
                    <span className="text-[10px] font-bold text-white/40 uppercase tracking-widest text-center">BPM</span>
                 </div>

                 {createdDate && (
                   <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 flex flex-col justify-center items-center text-center">
                      <span className="text-[13px] font-semibold text-white/80 mb-1">{createdDate}</span>
                      <span className="text-[10px] font-bold text-white/40 uppercase tracking-widest">{t("songs.added", "Adicionada")}</span>
                   </div>
                 )}

                 <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 flex flex-col justify-center items-center text-center">
                    <span className="text-[13px] font-semibold text-white/80 mb-1">{lastPlayedDate}</span>
                    <span className="text-[10px] font-bold text-white/40 uppercase tracking-widest">{t("songs.lastPlayed")}</span>
                 </div>
              </div>

              {!scaleContext && !isSupportMode && canManageSongs && song.originGlobalSongId && effectiveOrganizationId===song.organizationId &&
                <LibrarySyncPreview song={song} />}

              {/* Ações Principais (Performance / Cifra / Letra) */}
              <div className="flex flex-col gap-3">
                 <button onClick={() => song.chords ? setIsChordsViewerOpen(true) : setIsWebViewerOpen(true)} className="w-full h-14 rounded-[16px] bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-[15px] flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(79,70,229,0.3)] transition-all active:scale-[0.98]">
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                    {t('premiumV2.performance.openReader')}
                 </button>

                 <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {(song.chords || song.chordsUrl) && (
                       <button onClick={() => song.chords ? setIsChordsViewerOpen(true) : setIsWebViewerOpen(true)} className="h-12 rounded-[14px] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                          <ChordsIcon className="w-4 h-4 text-indigo-400" /> {t('rehearsalClip.chords')}
                       </button>
                    )}
                    {canManageSongs && !song.lyrics?.trim() && !!song.chords?.trim() && !scaleContext && (
                       <button type="button" onClick={() => setIsGenerateLyricsOpen(true)}
                         className="h-12 rounded-[14px] border border-indigo-400/25 bg-indigo-500/10 px-3 text-sm font-semibold text-indigo-200 hover:bg-indigo-500/20">
                         {t('lyricsGeneration.generate')}
                       </button>
                    )}
                    {readableLyrics && (
                       <button onClick={() => setIsLyricsViewerOpen(true)} className="h-12 rounded-[14px] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                          <LyricsIcon className="w-4 h-4 text-emerald-400" /> {t('rehearsalClip.lyrics')}
                       </button>
                    )}
                    <Button variant="secondary" onClick={() => setMaterialsOpen(true)}>{t('materials.title')}</Button>
                    {songParts.length > 0 && (
                       <button
                         onClick={() => setIsTechnicalPartsOpen(true)}
                         className="col-span-2 sm:col-span-1 h-12 rounded-[14px] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                       >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-4 h-4 text-violet-300" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" d="M7 4v16M17 4v16M4 8h16M4 16h16M9.5 6l5 12" />
                          </svg>
                          {t("technicalParts.button")}
                          <span
                            className="min-w-5 h-5 px-1.5 rounded-full bg-violet-400/10 border border-violet-300/10 text-[10px] font-black text-violet-200/70 flex items-center justify-center"
                            title={
                              focusedSongParts.length > 0
                                ? t("technicalParts.focus_badge_title", {
                                    focus: focusedSongParts.length,
                                    total: songParts.length,
                                  })
                                : undefined
                            }
                          >
                            {focusedSongParts.length > 0
                              ? `${focusedSongParts.length}/${songParts.length}`
                              : songParts.length}
                          </span>
                       </button>
                    )}
                 </div>
                 
                 {song.chordsUrl && (
                    <a href={song.chordsUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 text-[12px] text-white/40 hover:text-white/70 transition-colors mt-1 font-medium pb-2">
                       Acessar Cifra Original Externa <ExternalLinkIcon className="w-3.5 h-3.5" />
                    </a>
                 )}
              </div>

              {/* Metrônomo Compacto */}
              {song.bpm ? (
                <div className="bg-white/[0.02] border border-white/[0.05] rounded-3xl p-5 relative overflow-hidden">
                   <h4 className="flex justify-between items-center text-[10px] font-bold uppercase tracking-widest text-white/40 mb-4">
                      <span>Metrônomo</span>
                      <span>{song.bpm} BPM</span>
                   </h4>
                   <div className="relative z-10 w-full mb-3">
                      {/* Reuse existing Metronome component but styled by existing internal classes or wrap it */}
                      {/* Wait, the existing Metronome component is independent and self-contained. Let's just use it natively like before */}
                   </div>
                   
                   {/* Actually, let's just mount the standard Metronome inside, it should adapt if it's responsive. */}
                   {/* However, the design requested a compact one. If we can't change Metronome internally without editing it, we will just mount it. */}
                   <div className="w-full transform sm:scale-100 scale-95 origin-top">
                      <Metronome initialBpm={song.bpm} />
                   </div>
                </div>
              ) : null}

              {/* Referência de Ensaio (Vídeo) */}
              {song.videoUrl && (
                 <div className="mt-2">
                    {!isChordsViewerOpen && !isLyricsViewerOpen && <RehearsalReferenceCard key={song.id} videoUrl={song.videoUrl} />}
                 </div>
              )}

              {/* Notas da Banda */}
              <div className="space-y-3">
                 <h4 className="flex items-center text-[13px] font-bold uppercase tracking-wider text-white/40">
                    📝 Notas da Banda / Collab
                 </h4>
                 <textarea 
                    className="input-base !h-auto min-h-[100px] !rounded-[20px] resize-y" 
                    placeholder="Adicione observações da banda, notas semanais, divisão de vozes..."
                    defaultValue={song.bandNotes || ''}
                    disabled={!canManageSongs}
                    onBlur={async (e) => {
                      if (e.target.value !== song.bandNotes) {
                          setSong({ ...song, bandNotes: e.target.value });
                          if (api && song.id) {
                              try {
                                  await api.songs.update(song.id, { bandNotes: e.target.value });
                              } catch (err) {
                                  logger.error("Failed to save bandnotes", err);
                              }
                          }
                      }
                    }}
                 />
              </div>

              {/* Próximas Escalas */}
              {upcomingScalesForSong.length > 0 && (
                 <div className="space-y-3">
                    <h4 className="flex items-center text-[13px] font-bold uppercase tracking-wider text-white/40">
                       Próximas Escalas ({upcomingScalesForSong.length})
                    </h4>
                    <div className="space-y-2">
                      {upcomingScalesForSong.map((scale) => (
                        <div
                          key={scale.id}
                          className="group flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-white/[0.02] hover:bg-white/[0.04] border border-white/[0.05] hover:border-white/[0.1] rounded-2xl cursor-pointer transition-all active:scale-[0.98]"
                          onClick={() => {
                            onClose();
                            openScaleDetail(scale);
                          }}
                        >
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-[14px] bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-white/60 group-hover:text-white group-hover:bg-white/10 transition-colors">
                              <CalendarIcon className="w-5 h-5" />
                            </div>
                            <div>
                              <p className="font-bold text-[15px] text-white group-hover:text-indigo-300 transition-colors">
                                {getScaleTitle(scale)}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                 <p className="text-[13px] text-white/50">
                                   {new Date(scale.date + "T00:00:00").toLocaleDateString("pt-BR", {
                                     day: "2-digit", month: "short", year: "numeric"
                                   })}
                                 </p>
                                 <span className="text-white/20">•</span>
                                 <span className="text-[12px] text-white/40 capitalize">{scale.location.name}</span>
                              </div>
                            </div>
                          </div>
                          <div className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full bg-white/5 group-hover:bg-white/10 text-white/30 group-hover:text-white transition-colors">
                            <ChevronRightIcon className="w-4 h-4 ml-0.5" />
                          </div>
                        </div>
                      ))}
                    </div>
                 </div>
              )}

           </div>
        </div>

        {/* Footer Actions Compacto */}
        <div className="absolute bottom-0 inset-x-0 bg-[#07080a]/90 backdrop-blur-2xl border-t border-white/[0.08] p-4 px-5 flex items-center justify-between z-20 pb-[max(1rem,env(safe-area-inset-bottom))] md:rounded-b-[2rem]">
           <div className="flex-1 flex gap-2 w-full">
              {canManageScales && (
                <button onClick={() => { onClose(); onCreateScale(song); }} className="flex-1 h-11 bg-white hover:bg-white/90 text-black font-extrabold text-[14px] rounded-[14px] flex items-center justify-center gap-2 transition-colors active:scale-[0.98]">
                   <PlusIcon className="w-4 h-4" /> Criar Escala
                </button>
              )}
              
              {canManageScales && medleyStudioEnabled && <SongMedleyAction songId={song.id} onClose={onClose} label={t('medleyStudioV2.createFromSong')} />}
              <button ref={shareButtonRef} onClick={() => setSharePopoverOpen((o) => !o)} disabled={isSharing} className="w-11 h-11 flex-shrink-0 bg-white/[0.05] border border-white/[0.08] hover:bg-white/[0.1] text-white flex items-center justify-center rounded-[14px] transition-colors" title="Compartilhar">
                 <ShareIcon className="w-4 h-4" />
              </button>

              {canManageSongs && (
                <button onClick={() => { onClose(); onEdit(song); }} className="w-11 h-11 flex-shrink-0 bg-white/[0.05] border border-white/[0.08] hover:bg-white/[0.1] text-white flex items-center justify-center rounded-[14px] transition-colors" title="Editar">
                   <EditIcon className="w-4 h-4" />
                </button>
              )}
              
              {canManageSongs && (
                <button onClick={() => { if(window.confirm('Deseja realmente excluir esta música?')) { onClose(); onDelete(song); } }} className="w-11 h-11 flex-shrink-0 bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center justify-center rounded-[14px] transition-colors" title="Excluir">
                   <TrashIcon className="w-4 h-4" />
                </button>
              )}
           </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {createPortal(renderContent(), document.body)}
      {song && materialsOpen && <SongMaterials key={song.id} song={song} offlineScope={!isSupportMode&&user?.uid&&effectiveOrganizationId===song.organizationId?{userId:user.uid,organizationId:song.organizationId,songId:song.id}:undefined} performanceKey={getEffectiveKey(song)}
        canEdit={canManageSongs || hasCapability('musicscale.chords.edit')} close={() => setMaterialsOpen(false)}
        onTab={tab => updateReaderSong({...song, tabs: mergeTabDescriptors(song.tabs || [], tab)})} />}


      <ChordsViewerModal
        isOpen={isChordsViewerOpen}
        onClose={handleClosePerformance}
        song={song}
        onShowLyrics={readableLyrics ? () => switchReader("lyrics") : undefined}
        onSave={saveChord}
        onSongUpdate={updateReaderSong}
        pinContent={!!readerSessionScope}
        isSubmitting={isSubmitting}
        scaleContext={scaleContext}
        onNavigate={onNavigate}
        onOpenLiveSearch={openLiveSearch}
        liveSearchOpen={liveSearchOpen}
      />

      {isGenerateLyricsOpen && (
        <GenerateLyricsDialog
          song={song}
          onClose={() => setIsGenerateLyricsOpen(false)}
          onSaved={async (songId, lyrics) => {
            if (song.id === songId) updateReaderSong({ ...song, lyrics });
            await refreshData();
          }}
        />
      )}
      <LyricsViewerModal
        onShowChords={song.chords ? () => switchReader("chords") : undefined}
        isOpen={isLyricsViewerOpen}
        onClose={handleClosePerformance}
        song={song}
        scaleContext={scaleContext}
        onNavigate={onNavigate}
        onOpenLiveSearch={openLiveSearch}
        liveSearchOpen={liveSearchOpen}
      />
      {liveSearchOpen && effectiveOrganizationId && scaleContext && (
        <LiveRepertoireSearchDialog isOpen organizationId={effectiveOrganizationId} library={songs}
          scaleSongs={scaleContext.songs} currentIndex={scaleContext.currentIndex}
          preferredFormat={readerFormat} previewOutsideScale
          onSaveInsertion={mayRequestInsertion ? saveInsertion : undefined}
          canInsertNext={!!currentAnchor && !!activeScale?.songs.some(item => item.id === currentAnchor)}
          onClose={() => { setLiveSearchScope(null); }}
          onSelect={selection => {
            if (selection.kind !== "scale") return;
            setLiveSearchScope(null);
            if (selection.index !== scaleContext.currentIndex) onNavigate(selection.index);
          }} />
      )}

      <TechnicalPartsModal
        isOpen={isTechnicalPartsOpen}
        onClose={() => setIsTechnicalPartsOpen(false)}
        song={song}
        focusAssignmentNames={scaleContext?.assignmentNames}
        onOpenPerformance={() => {
          setIsTechnicalPartsOpen(false);
          setPerformanceStartTime(Date.now());
          setIsChordsViewerOpen(true);
        }}
      />

      {song.chordsUrl && !song.chords && (
        <WebViewerModal
          isOpen={isWebViewerOpen}
          onClose={handleClosePerformance}
          url={song.chordsUrl}
          title={`Cifra: ${song.title}`}
        />
      )}

      <Popover
        triggerRef={shareButtonRef}
        isOpen={isSharePopoverOpen}
        onClose={() => setSharePopoverOpen(false)}
        popoverRef={sharePopoverRef}
        className="w-56 bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg shadow-lg z-[110] py-1"
      >
        <button
          onClick={() => {
            handleShare();
            setSharePopoverOpen(false);
          }}
          className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700 flex items-center gap-3"
        >
          <ImageIcon className="w-4 h-4" />
          Compartilhar Imagem
        </button>
        <button
          onClick={() => {
            handleCopyLink();
            setSharePopoverOpen(false);
          }}
          className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700 flex items-center gap-3"
        >
          <LinkIcon className="w-4 h-4" />
          Copiar Link
        </button>
      </Popover>

      <div className="fixed -left-[9999px] -top-[9999px]">
        {song && <SongShareImage ref={shareRef} song={song} />}
      </div>

      <Modal
        isOpen={isIosShareModalOpen}
        onClose={() => setIsIosShareModalOpen(false)}
        title="Compartilhar Música"
      >
        <div className="flex flex-col items-center text-center p-4">
          <p className="text-sm text-slate-500 dark:text-gray-400 mb-4">
            Toque e segure na imagem abaixo para <strong>Salvar na Galeria</strong> ou <strong>Compartilhar</strong>.
          </p>
          {sharingImageSrc ? (
            <img
              src={sharingImageSrc}
              alt="Música"
              className="rounded-lg border border-slate-200 dark:border-gray-700 max-h-[50vh] object-contain shadow-md mb-6"
            />
          ) : (
            <div className="flex justify-center items-center h-48 w-full border border-dashed border-slate-300 dark:border-gray-700 rounded-lg">
              <Spinner size="lg" />
            </div>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              const link = `${window.location.origin}/#/songs/${song.id}`;
              const text = `Confira a música "${song.title}" - ${song.artist}.\n\nAcesso direto: ${link}`;
              navigator.clipboard.writeText(text);
              alert("Texto e link copiados com sucesso!");
            }}
            className="w-full flex items-center justify-center gap-2"
          >
            Copiar Texto e Link
          </Button>
        </div>
      </Modal>
    </>
  );
};

export default SongDetailModal;
