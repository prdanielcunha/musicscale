import SongMaterials from './SongMaterials';
import { MusicalNote, MusicalChordLine } from '../common/MusicalNote';
import { mergeTabDescriptors } from '../../utils/tablatureTranspose';
import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import type { PopulatedSong, ScaleSongNavigationContext } from "../../types";
import Button from "../common/Button";
import Modal from "../common/Modal";
import { ChevronLeft, ChevronRight, FileMusic, ListMusic, Save, SlidersHorizontal, X } from "lucide-react";
import { useToast } from "../../contexts/ToastContext";
import { requestChordRepair } from "../../services/chordRepairClient";
import { applyScaleSongSettings, getEffectiveKey } from "../../utils/scaleSongSettings";
import { areKeysEnharmonicallyEquivalent, isValidKey, resolveChordContentSourceKey, transposeChordDocument, validateChordContentKeyConsistency } from "../../utils/chordEngine";
import { useAuth } from "../../contexts/AuthContext";
import { useTheme } from "../../contexts/ThemeContext";
import { KeyIcon } from "../icons/KeyIcon";
import { BpmIcon } from "../icons/BpmIcon";
import Spinner from "../common/Spinner";
import { SettingsIcon } from "../icons/SettingsIcon";
import { useApi } from "../../contexts/ApiContext";
import { ChevronLeftIcon } from "../icons/ChevronLeftIcon";
import { ChevronRightIcon } from "../icons/ChevronRightIcon";
import { FullscreenIcon } from "../icons/FullscreenIcon";
import { FullscreenExitIcon } from "../icons/FullscreenExitIcon";
import { useTranslation } from "react-i18next";
import {
  savePerformanceState,
  getPerformanceState,
} from "../../services/offline/database";
import { getSafeRecoveryScrollPosition } from "../../utils/performanceRecovery";
import { useMusic } from "../../contexts/MusicDataContext";
import { useModals } from "../../contexts/ModalContext";
import { AiContextualSuggestions } from "../scales/AiContextualSuggestions";
import { LiveWorshipDirector } from "./LiveWorshipDirector";
import { useLiveWorshipSession } from "../../hooks/useLiveWorshipSession";
import { useLiveDirectionFollow } from "../../hooks/useLiveDirectionFollow";
import Metronome from "../common/Metronome";
import StagePadPlayer from "./StagePadPlayer";
import { formatPadDisplayKey } from "../../services/stagePadEngine";
import { buildSongParts, getFocusedSongParts } from "./songParts";

// --- Adaptive UI & Battery Detection (Experimental API) ---
const useAdaptivePerformance = () => {
  const [isPowerSave, setIsPowerSave] = useState(false);

  useEffect(() => {
    let battery: any;
    const updateBatteryStatus = (b: any) => {
      if (b.level <= 0.2 || b.savePower) setIsPowerSave(true);
      else setIsPowerSave(false);
    };

    if ("getBattery" in navigator) {
      (navigator as any).getBattery().then((b: any) => {
        battery = b;
        updateBatteryStatus(b);
        b.addEventListener("levelchange", () => updateBatteryStatus(b));
      });
    }
  }, []);

  return { isPowerSave };
};

const PlayIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    className="w-6 h-6"
    {...props}
  >
    <path
      fillRule="evenodd"
      d="M4.5 5.653c0-1.426 1.529-2.33 2.779-1.643l11.54 6.348c1.295.712 1.295 2.573 0 3.285L7.28 19.991c-1.25.687-2.779-.217-2.779-1.643V5.653z"
      clipRule="evenodd"
    />
  </svg>
);
const PauseIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    className="w-6 h-6"
    {...props}
  >
    <path
      fillRule="evenodd"
      d="M6.75 5.25a.75.75 0 01.75-.75H9a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75H7.5a.75.75 0 01-.75-.75V5.25zm7.5 0a.75.75 0 01.75-.75h1.5a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75h-1.5a.75.75 0 01-.75-.75V5.25z"
      clipRule="evenodd"
    />
  </svg>
);
const CloseIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    className="w-6 h-6"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M6 18L18 6M6 6l12 12"
    />
  </svg>
);
const EditIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    className="w-5 h-5"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125"
    />
  </svg>
);

import {
  getNotesArray,
  getKeyDifference,
  transposeChord,
  isChordLine,
  parseChordsAndLyrics,
  TechnicalPassage,
  buildSongSectionNavigatorItems,
  foldSectionLabel,
  lightThemeColors,
  darkThemeColors
} from "./ChordsRenderer";

const fontFamilies = [
  { name: "Mono", class: "font-mono" },
  { name: "Modern", class: "font-sans" },
  { name: "Editorial", class: "font-serif" },
];

const defaultSettings = {
  fontSize: 19,
  fontFamily: "font-sans",
  lyricsColorIndex: 0,
  chordsColorIndex: 0,
};

const MAX_AUTOSCROLL_FRAME_DELTA_MS = 100;
const CHORDS_AUTOSCROLL_SPEEDS_PX_PER_SECOND = [0, 6, 15, 35, 70, 125] as const;
const TAP_MOVEMENT_TOLERANCE_PX = 18;
const DOUBLE_TAP_MAX_DISTANCE_PX = 36;
const DOUBLE_TAP_INTERVAL_MS = 300;
const PERFORMANCE_CONTROLS_IDLE_MS = 3200;

const ColorPicker: React.FC<{
  label: string;
  colors: string[];
  selectedColor: string;
  onSelect: (color: string) => void;
}> = ({ label, colors, selectedColor, onSelect }) => {
  const [isOpen, setIsOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      )
        setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div
      ref={pickerRef}
      className="relative flex items-center justify-between w-full"
    >
      <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
        {label}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        className="w-8 h-8 rounded-full border border-slate-200 dark:border-white/10 shrink-0 outline-none ring-offset-2 dark:ring-offset-slate-900 focus:ring-2 focus:ring-primary/50 transition-transform hover:scale-105"
        style={{ backgroundColor: selectedColor || "#000000" }}
      />
      {isOpen && (
        <div className="absolute right-0 bottom-12 p-3 bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-2xl shadow-xl flex flex-wrap gap-2 w-48 z-10 animate-scale-in">
          {colors.map((color) => (
            <button
              key={color}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(color);
                setIsOpen(false);
              }}
              className={`w-8 h-8 rounded-full transition-transform hover:scale-110 ${(selectedColor || "").toLowerCase() === color.toLowerCase() ? "ring-2 ring-primary ring-offset-2 dark:ring-offset-slate-800" : ""}`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

import { ReaderFormatSwitch } from "./ReaderFormatSwitch";
import { RehearsalReferenceCard } from "./RehearsalReferenceCard";

interface ChordsViewerModalProps {
  onShowLyrics?: () => void;
  isOpen: boolean;
  onClose: () => void;
  song: PopulatedSong | null;
  onSave: (data: { songId: string; chords: string }) => Promise<void>;
  onSongUpdate?: (updatedSong: PopulatedSong) => void;
  isSubmitting: boolean;
  scaleContext: ScaleSongNavigationContext | null;
  onNavigate: (direction: "next" | "previous" | number) => void;
}

const ChordsViewerModal: React.FC<ChordsViewerModalProps> = ({
  isOpen,
  onClose,
  song,
  onSave,
  onSongUpdate, onShowLyrics,
  isSubmitting,
  scaleContext,
  onNavigate,
}) => {
  const { t } = useTranslation();
  const { user, permissions, userProfile, effectiveOrganizationId, isSupportMode } = useAuth();
  const { theme } = useTheme();
  const { songs: librarySongs, scales, refreshData } = useMusic();
  const { toast } = useToast();
  const api = useApi();
  const { isPowerSave } = useAdaptivePerformance();

  const canManageChords = !!(permissions?.manageSongs || permissions?.manageChords || permissions?.['musicscale.chords.edit']);
  const { openPersistedChordKeyRepair } = useModals();
  const canRepairChordKey = !!(permissions?.['musicscale.songs.edit'] || permissions?.manageSongs || permissions?.['musicScale.manageSongs']);

  const { lyrics: lyricsPalette, chords: chordsPalette } = useMemo(
    () => (theme === "dark" ? darkThemeColors : lightThemeColors),
    [theme],
  );

  const [settings, setSettings] = useState(() => ({
    ...defaultSettings,
    ...(userProfile?.chordViewerSettings || {}),
  }));
  const [songOrderOpen, setSongOrderOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [showTabsByDefault, setShowTabsByDefault] = useState(false);
  const tablaturePreferenceKey = user?.uid ? `musicScale.tablatureExpanded.${user.uid}` : null;
  useEffect(() => {
    try {
      setShowTabsByDefault(tablaturePreferenceKey ? localStorage.getItem(tablaturePreferenceKey) === 'true' : false);
    } catch {
      setShowTabsByDefault(false);
    }
  }, [tablaturePreferenceKey]);

  const updateTablaturePreference = (expanded: boolean) => {
    setShowTabsByDefault(expanded);
    try {
      if (tablaturePreferenceKey) localStorage.setItem(tablaturePreferenceKey, String(expanded));
    } catch { /* This session can still use the preference. */ }
  };
  const activeLyricsColor =
    lyricsPalette[settings.lyricsColorIndex ?? 0] || lyricsPalette[0];
  const activeChordsColor =
    chordsPalette[settings.chordsColorIndex ?? 0] || chordsPalette[0];

  const [transpose, setTranspose] = useState(0);
  const [isKeySaveOpen, setKeySaveOpen] = useState(false);
  const [isKeySaveDismissed, setKeySaveDismissed] = useState(false);
  const [isSavingKey, setSavingKey] = useState(false);
  const keySaveLock = useRef(false);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [persistedScaleKey, setPersistedScaleKey] = useState<string | null>(null);
  const operationScope = `${effectiveOrganizationId}:${song?.id}:${scaleContext?.scaleId || ''}`;
  const operationScopeRef = useRef(operationScope);
  operationScopeRef.current = operationScope;
  const canSaveScaleKey = !!(permissions?.manageScales || permissions?.['musicscale.scales.manage']);
  useEffect(() => { setSavedKey(null); setPersistedScaleKey(null); setKeySaveOpen(false); }, [song?.id, effectiveOrganizationId, scaleContext?.scaleId, isOpen]);
  const basePerformanceKey = useMemo(
    () => song?.selectedKey || song?.key || song?.originalKey || "C",
    [song?.selectedKey, song?.key, song?.originalKey],
  );
  const { liveSession, isLeader, changeKeyOverride } = useLiveWorshipSession(
    scaleContext?.scaleId,
  );
  const { isFollowingDirection } = useLiveDirectionFollow(scaleContext?.scaleId);

  useEffect(() => {
    if (song && liveSession?.keyOverrides?.[song.id]) {
      const targetKey = liveSession.keyOverrides[song.id];
      const diff = getKeyDifference(basePerformanceKey, targetKey);
      setTranspose(diff);
    } else {
      setTranspose(0);
    }
  }, [song?.id, basePerformanceKey, liveSession?.keyOverrides]);

  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [speedLevel, setSpeedLevel] = useState(3);
  const [isEditing, setIsEditing] = useState(false);
  const [editedChords, setEditedChords] = useState("");

  const [isUIVisible, setIsUIVisible] = useState(true);
  const [activeTab, setActiveTab] = useState<"none" | "font">("none");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isStageMetronomeOpen, setIsStageMetronomeOpen] = useState(false);
  const [isStagePadOpen, setIsStagePadOpen] = useState(false);
  const [sectionRailMode, setSectionRailMode] = useState<"focus" | "all">("focus");
  const [controlsActivityTick, setControlsActivityTick] = useState(0);

  const markControlsActivity = useCallback(() => {
    setIsUIVisible(true);
    setControlsActivityTick((current) => current + 1);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.error(
          `Error attempting to enable full-screen mode: ${err.message} (${err.name})`,
        );
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const touchScrollInteractionRef = useRef(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const scaleRef = useRef<number>(1);
  const initialPinchDistRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const lastTapXRef = useRef<number | null>(null);
  const lastTapYRef = useRef<number | null>(null);
  const touchGestureHadMultiplePointersRef = useRef(false);

  const [isWorshipFlow, setIsWorshipFlow] = useState(false);

  useEffect(() => {
    if (liveSession?.mode === 'worship') {
        setIsWorshipFlow(true);
    } else if (liveSession?.mode === 'rehearsal') {
        setIsWorshipFlow(false);
    }
  }, [liveSession?.mode]);

  useEffect(() => {
    if (
      !isOpen ||
      !isUIVisible ||
      isEditing ||
      isKeySaveOpen ||
      isWorshipFlow ||
      isAutoScrolling ||
      activeTab !== "none" ||
      isStageMetronomeOpen ||
      isStagePadOpen
    ) {
      return;
    }

    const idleTimer = window.setTimeout(() => {
      setIsUIVisible(false);
    }, PERFORMANCE_CONTROLS_IDLE_MS);

    return () => window.clearTimeout(idleTimer);
  }, [
    isOpen,
    isUIVisible,
    isEditing,
    isWorshipFlow,
    isAutoScrolling,
    activeTab,
    isStageMetronomeOpen,
    isStagePadOpen,
    isKeySaveOpen,
    controlsActivityTick,
    song?.id,
  ]);

  const clearTapCandidate = () => {
    lastTapRef.current = 0;
    lastTapXRef.current = null;
    lastTapYRef.current = null;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    // Navigating by touch must never toggle the player's Play/Pause state.
    touchScrollInteractionRef.current = true;

    if (e.touches.length === 1) {
      touchGestureHadMultiplePointersRef.current = false;
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
    } else {
      touchGestureHadMultiplePointersRef.current = true;
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      clearTapCandidate();

      if (e.touches.length === 2) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        initialPinchDistRef.current = dist;
        scaleRef.current = settings.fontSize;
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length > 1) {
      touchGestureHadMultiplePointersRef.current = true;
      clearTapCandidate();
    }

    if (e.touches.length === 2 && initialPinchDistRef.current !== null) {
      e.preventDefault();
      const currentDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const delta = currentDist - initialPinchDistRef.current;

      const newSize = Math.min(
        Math.max(12, scaleRef.current + delta * 0.05),
        48,
      );

      if (Math.abs(newSize - settings.fontSize) > 1) {
        handleSettingsChange({ fontSize: Math.round(newSize) });
      }
    }
  };

  const handleTouchCancel = () => {
    touchScrollInteractionRef.current = false;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    initialPinchDistRef.current = null;
    clearTapCandidate();
    lastTimeRef.current = undefined;
  };

  const [showWorshipFlowBadge, setShowWorshipFlowBadge] = useState(false);

  const handleTouchEnd = (e: React.TouchEvent) => {
    initialPinchDistRef.current = null;

    const finishTouchGesture = () => {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      if (e.touches.length === 0) {
        touchGestureHadMultiplePointersRef.current = false;
        touchScrollInteractionRef.current = false;
        lastTimeRef.current = undefined;
        if (scrollContainerRef.current) {
          scrollPosRef.current = scrollContainerRef.current.scrollTop;
        }
      }
    };

    const changedTouch = e.changedTouches[0];
    if (
      !changedTouch ||
      touchGestureHadMultiplePointersRef.current ||
      touchStartXRef.current === null ||
      touchStartYRef.current === null
    ) {
      clearTapCandidate();
      finishTouchGesture();
      return;
    }

    const touchEndX = changedTouch.clientX;
    const touchEndY = changedTouch.clientY;
    const deltaX = touchEndX - touchStartXRef.current;
    const deltaY = touchEndY - touchStartYRef.current;
    const movement = Math.hypot(deltaX, deltaY);
    const isStationaryTap = movement <= TAP_MOVEMENT_TOLERANCE_PX;

    const now = Date.now();
    if (isStationaryTap) {
      const hasPreviousTap =
        lastTapRef.current > 0 &&
        lastTapXRef.current !== null &&
        lastTapYRef.current !== null;
      const previousTapDistance = hasPreviousTap
        ? Math.hypot(
            touchEndX - lastTapXRef.current!,
            touchEndY - lastTapYRef.current!,
          )
        : Number.POSITIVE_INFINITY;

      if (
        hasPreviousTap &&
        now - lastTapRef.current < DOUBLE_TAP_INTERVAL_MS &&
        previousTapDistance <= DOUBLE_TAP_MAX_DISTANCE_PX
      ) {
        setIsWorshipFlow((prev) => {
          const next = !prev;
          if (next) {
            setShowWorshipFlowBadge(true);
            setTimeout(() => setShowWorshipFlowBadge(false), 3000);
          }
          return next;
        });
        if (!document.fullscreenElement && !isWorshipFlow) {
          toggleFullscreen();
        }
        clearTapCandidate();
        finishTouchGesture();
        return;
      }

      lastTapRef.current = now;
      lastTapXRef.current = touchEndX;
      lastTapYRef.current = touchEndY;
    } else {
      clearTapCandidate();
    }

    const swipeThreshold = isWorshipFlow ? 120 : 60;
    const maxVerticalDrift = 60;

    if (
      Math.abs(deltaX) > swipeThreshold &&
      Math.abs(deltaY) < maxVerticalDrift
    ) {
      if (deltaX > 0 && scaleContext && scaleContext.currentIndex > 0) {
        onNavigate("previous");
      } else if (
        deltaX < 0 &&
        scaleContext &&
        scaleContext.currentIndex < scaleContext.songs.length - 1
      ) {
        onNavigate("next");
      }
    }
    finishTouchGesture();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (materialsOpen || songOrderOpen) return;
      if (
        isEditing ||
        isKeySaveOpen ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const scrollAmount = window.innerHeight * 0.6;
      const scrollContainer = scrollContainerRef.current;

      const goNext = () => {
        if (scaleContext && scaleContext.currentIndex < scaleContext.songs.length - 1) {
          onNavigate("next");
        }
      };

      const goPrev = () => {
        if (scaleContext && scaleContext.currentIndex > 0) {
          onNavigate("previous");
        }
      };

      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
        return;
      }

      if (scrollContainer && (e.key === "ArrowDown" || e.key === "PageDown")) {
        e.preventDefault();
        const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
        if (scrollTop + clientHeight >= scrollHeight - 20) {
          goNext();
        } else {
          scrollContainer.scrollBy({ top: scrollAmount, behavior: "smooth" });
        }
        return;
      }

      if (scrollContainer && (e.key === "ArrowUp" || e.key === "PageUp")) {
        e.preventDefault();
        const { scrollTop } = scrollContainer;
        if (scrollTop <= 10) {
          goPrev();
        } else {
          scrollContainer.scrollBy({ top: -scrollAmount, behavior: "smooth" });
        }
        return;
      }

      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          setIsAutoScrolling((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isEditing, isKeySaveOpen, scaleContext, onNavigate, materialsOpen, songOrderOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let disposed = false;
    let wakeLock: any = null;
    let requestInFlight = false;

    const releaseWakeLock = (sentinel: any) => {
      if (!sentinel) return;
      sentinel.release().catch(console.warn);
    };

    const requestWakeLock = async () => {
      if (
        disposed ||
        requestInFlight ||
        document.visibilityState !== "visible" ||
        !("wakeLock" in navigator)
      ) {
        return;
      }

      requestInFlight = true;
      try {
        const sentinel = await (navigator as any).wakeLock.request("screen");

        if (disposed) {
          releaseWakeLock(sentinel);
          return;
        }

        if (wakeLock && wakeLock !== sentinel) {
          releaseWakeLock(wakeLock);
        }
        wakeLock = sentinel;
      } catch (err: any) {
        if (!disposed) {
          console.warn(`WakeLock error: ${err.name}, ${err.message}`);
        }
      } finally {
        requestInFlight = false;
      }
    };

    void requestWakeLock();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void requestWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      disposed = true;
      const currentWakeLock = wakeLock;
      wakeLock = null;
      releaseWakeLock(currentWakeLock);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isOpen]);

  const scrollAnimationRef = useRef<number>();
  const lastTimeRef = useRef<number>();
  const scrollPosRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const saveTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const resetAutoScrollClock = () => {
      lastTimeRef.current = undefined;
      if (scrollContainerRef.current) {
        scrollPosRef.current = scrollContainerRef.current.scrollTop;
      }
    };

    document.addEventListener("visibilitychange", resetAutoScrollClock);
    return () =>
      document.removeEventListener("visibilitychange", resetAutoScrollClock);
  }, [isOpen]);

  const [activeSectionIndex, setActiveSectionIndex] = useState<number | null>(null);
  const sectionRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());

  const saveScrollTimeoutRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const scrollPos = container.scrollTop;
    const organizationId = effectiveOrganizationId;
    const songId = song?.id;
    const scaleId = scaleContext?.scaleId;

    if (organizationId && songId) {
      if (saveScrollTimeoutRef.current) {
        window.clearTimeout(saveScrollTimeoutRef.current);
      }
      saveScrollTimeoutRef.current = window.setTimeout(() => {
        saveScrollTimeoutRef.current = null;
        void savePerformanceState({
          organizationId,
          songId,
          scaleId,
          scrollPosition: scrollPos,
        });
        window.dispatchEvent(new Event("musicscale:local_save"));
      }, 1000);
    }

    let closestSectionIndex: number | null = null;
    const offset = 150;

    const keys = Array.from(sectionRefs.current.keys()) as number[];
    keys.sort((a, b) => a - b);
    for (const key of keys) {
      const el = sectionRefs.current.get(key);
      if (el && el.offsetTop <= scrollPos + offset) {
        closestSectionIndex = key;
      }
    }

    if (closestSectionIndex !== activeSectionIndex) {
      setActiveSectionIndex(closestSectionIndex);
    }
  }, [activeSectionIndex, effectiveOrganizationId, song?.id, scaleContext?.scaleId]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) {
      container.addEventListener("scroll", handleScroll);
      return () => container.removeEventListener("scroll", handleScroll);
    }
  }, [handleScroll]);

  useEffect(() => {
    return () => {
      if (saveScrollTimeoutRef.current) {
        window.clearTimeout(saveScrollTimeoutRef.current);
        saveScrollTimeoutRef.current = null;
      }
    };
  }, [effectiveOrganizationId, song?.id, scaleContext?.scaleId]);

  useEffect(() => {
    if (!isOpen) return;

    const organizationId = effectiveOrganizationId;
    const songId = song?.id;
    const scaleId = scaleContext?.scaleId;
    let cancelled = false;
    let restoreFrame: number | null = null;
    let restoreFallback: number | null = null;

    const setScrollPosition = (position: number) => {
      if (cancelled || !scrollContainerRef.current) return;
      scrollContainerRef.current.scrollTop = position;
    };

    const restoreState = async () => {
      if (!organizationId || !songId) {
        setScrollPosition(0);
        return;
      }

      try {
        const state = await getPerformanceState();
        if (cancelled) return;

        const scrollPosition = getSafeRecoveryScrollPosition(state, {
          organizationId,
          songId,
          scaleId,
        });

        if (scrollPosition > 0) {
          restoreFrame = requestAnimationFrame(() => {
            setScrollPosition(scrollPosition);
            restoreFallback = window.setTimeout(() => {
              setScrollPosition(scrollPosition);
            }, 50);
          });
        } else {
          setScrollPosition(0);
        }
      } catch (e) {
        setScrollPosition(0);
      }
    };

    setIsAutoScrolling(false);
    setIsEditing(false);
    setEditedChords("");
    setIsUIVisible(true);
    setActiveTab("none");
    setActiveSectionIndex(null);
    setSongOrderOpen(false);
    void restoreState();

    return () => {
      cancelled = true;
      if (restoreFrame !== null) cancelAnimationFrame(restoreFrame);
      if (restoreFallback !== null) window.clearTimeout(restoreFallback);
    };
  }, [song?.id, scaleContext?.scaleId, effectiveOrganizationId, isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
      if (userProfile)
        setSettings({
          ...defaultSettings,
          ...(userProfile.chordViewerSettings || {}),
        });
    } else {
      document.body.style.overflow = "auto";
    }
    return () => {
      document.body.style.overflow = "auto";
    };
  }, [isOpen, userProfile]);

  useEffect(() => {
    if (speedLevel === 0) setIsAutoScrolling(false);
  }, [speedLevel]);

  const scrollStep = useCallback(
    (timestamp: number) => {
      if (!isAutoScrolling) return;
      const scrollContainer = scrollContainerRef.current;
      if (!scrollContainer) return;
      
      // Follow the reader's real position after a swipe, wheel or trackpad jump.
      // While a finger is down, let native touch scrolling control the viewport.
      const currentTop = scrollContainer.scrollTop;
      if (
        touchScrollInteractionRef.current ||
        Math.abs(currentTop - scrollPosRef.current) > 1
      ) {
        scrollPosRef.current = currentTop;
        lastTimeRef.current = undefined;
      }
      if (touchScrollInteractionRef.current) {
        scrollAnimationRef.current = requestAnimationFrame(scrollStep);
        return;
      }

      if (lastTimeRef.current === undefined) lastTimeRef.current = timestamp;
      const elapsed = Math.min(
        Math.max(timestamp - lastTimeRef.current, 0),
        MAX_AUTOSCROLL_FRAME_DELTA_MS,
      );

      const pxPerSecond = CHORDS_AUTOSCROLL_SPEEDS_PX_PER_SECOND[speedLevel] ?? 0;
      const scrollDelta = (pxPerSecond / 1000) * elapsed;
      const maxScrollTop = Math.max(
        0,
        scrollContainer.scrollHeight - scrollContainer.clientHeight,
      );

      scrollPosRef.current = Math.min(scrollPosRef.current + scrollDelta, maxScrollTop);
      scrollContainer.scrollTop = Math.round(scrollPosRef.current);

      // Stay in Play mode even at the bottom: scrolling upward should resume
      // automatically from the new position without another button press.
      lastTimeRef.current = timestamp;
      scrollAnimationRef.current = requestAnimationFrame(scrollStep);
    },
    [speedLevel, isAutoScrolling],
  );

  useEffect(() => {
    if (isAutoScrolling && scrollContainerRef.current) {
      scrollPosRef.current = scrollContainerRef.current.scrollTop;
      lastTimeRef.current = undefined;
      scrollAnimationRef.current = requestAnimationFrame(scrollStep);
    } else {
      if (scrollAnimationRef.current) {
        cancelAnimationFrame(scrollAnimationRef.current);
        scrollAnimationRef.current = undefined;
      }
    }
    return () => {
      if (scrollAnimationRef.current) {
        cancelAnimationFrame(scrollAnimationRef.current);
        scrollAnimationRef.current = undefined;
      }
    };
  }, [isAutoScrolling, scrollStep]);

  const handleSettingsChange = (newSettingsPart: Partial<typeof settings>) => {
    const newSettings = { ...settings, ...newSettingsPart };
    setSettings(newSettings);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = window.setTimeout(async () => {
      if (user && api) {
        await api.users.update(user.uid, { chordViewerSettings: newSettings });
        window.dispatchEvent(new Event("musicscale:local_save"));
      }
    }, 1500);
  };

  const handleSafeClose = () => {
    if (isWorshipFlow || liveSession?.mode === "worship") {
      if (
        !window.confirm(
          t("premiumV2.performance.exitConfirm"),
        )
      ) {
        return;
      }
    }
    if (song?.id && scrollContainerRef.current) {
      sessionStorage.setItem(
        `scroll_${song.id}`,
        scrollContainerRef.current.scrollTop.toString(),
      );
    }
    onClose();
  };

  const handleScreenClick = (e: React.MouseEvent) => {
    if (isEditing) return;
    if (
      (e.target as HTMLElement).closest("button, .dock, .reader-header, .popup-panel")
    )
      return;

    if (isWorshipFlow) {
      setShowWorshipFlowBadge(true);
      setTimeout(() => setShowWorshipFlowBadge(false), 3000);
      return;
    }

    if (isUIVisible) {
      setIsUIVisible(false);
      setActiveTab("none");
    } else {
      markControlsActivity();
    }
  };

  const effectivePerformanceKey = useMemo(
    () => transposeChord(basePerformanceKey, transpose),
    [basePerformanceKey, transpose],
  );
  const canonicalPerformanceSong = useMemo(() => librarySongs.find(item => item.id === song?.id) || song, [librarySongs, song]);
  const performanceChart = useMemo(() => canonicalPerformanceSong
    ? applyScaleSongSettings(canonicalPerformanceSong, { key: effectivePerformanceKey })
    : null, [canonicalPerformanceSong, effectivePerformanceKey]);
  const editorSourceKey = useMemo(() => {
    const original = librarySongs.find(item => item.id === song?.id) || song;
    return original ? resolveChordContentSourceKey(original.metadata)?.key || getEffectiveKey(original) : '';
  }, [librarySongs, song]);
  const parsedContent = useMemo(() => {
    if (!performanceChart?.chords) return [];
    // Legacy/unknown key labels must never prevent the musician reading a chart.
    if (!isValidKey(basePerformanceKey) || !isValidKey(effectivePerformanceKey)) {
      return parseChordsAndLyrics(performanceChart.chords, performanceChart.tabs);
    }
    return parseChordsAndLyrics(performanceChart.chords, performanceChart.tabs);
  }, [performanceChart, basePerformanceKey, effectivePerformanceKey]);
  const sourceCheck = useMemo(() => validateChordContentKeyConsistency(
    canonicalPerformanceSong?.chords || '',
    canonicalPerformanceSong ? resolveChordContentSourceKey(canonicalPerformanceSong.metadata)?.key || getEffectiveKey(canonicalPerformanceSong) : '',
  ), [canonicalPerformanceSong]);
  const keyCheck = useMemo(() => validateChordContentKeyConsistency(
    performanceChart?.chords || '', effectivePerformanceKey,
  ), [performanceChart?.chords, effectivePerformanceKey]);
  const needsKeyReview = sourceCheck.status === 'MISMATCH' || keyCheck.status === 'MISMATCH';
  const hasUnsavedKey = !areKeysEnharmonicallyEquivalent(savedKey || basePerformanceKey, effectivePerformanceKey);
  const showKeySavePrompt = hasUnsavedKey && keyCheck.status !== 'MISMATCH' && !isKeySaveDismissed &&
    (canManageChords || (scaleContext?.scaleId && canSaveScaleKey));
  // Dismiss only the current suggestion; another key/song gets a fresh prompt.
  useEffect(() => { setKeySaveDismissed(false); }, [effectivePerformanceKey, operationScope, isOpen]);

  const openKeyReview = () => {
    const canonical = librarySongs.find(item => item.id === song?.id);
    if (!canonical || !song) return;
    setActiveTab("none");
    openPersistedChordKeyRepair(canonical, updatedSong => {
      onSongUpdate?.(applyScaleSongSettings(updatedSong, { key: effectivePerformanceKey }));
      void refreshData();
    });
  };

  const saveKey = async (scope: 'scale' | 'repertoire') => {
    if (keySaveLock.current || !api || !song) return;
    if (scope === 'scale' ? !canSaveScaleKey : !canManageChords) return;
    if (keyCheck.status === 'MISMATCH' || (scope === 'repertoire' && sourceCheck.status === 'MISMATCH')) {
      setKeySaveOpen(false);
      toast({ type: 'info', message: t('premiumV2.performance.keyReviewRequired') });
      if (canRepairChordKey) openKeyReview();
      return;
    }
    const canonical = librarySongs.find(item => item.id === song.id);
    if (!canonical || canonical.organizationId !== effectiveOrganizationId) {
      toast({ type: 'error', message: t('premiumV2.performance.keySaveError') });
      return;
    }
    const scopeAtStart = operationScope;
    keySaveLock.current = true;
    setSavingKey(true);
    try {
      await api.savePerformanceSongKey({
        songId: song.id, targetKey: effectivePerformanceKey, scope,
        scaleId: scaleContext?.scaleId, expectedChords: canonical.chords || '',
        expectedKey: scope === 'scale' ? persistedScaleKey || basePerformanceKey : getEffectiveKey(canonical),
      });
      if (operationScopeRef.current !== scopeAtStart) return;
      const scaleKey = scales.find(item => item.id === scaleContext?.scaleId)?.songSettings?.[song.id]?.key;
      setPersistedScaleKey(scope === 'scale' || !scaleKey ? effectivePerformanceKey : scaleKey);
      setSavedKey(effectivePerformanceKey);
      setKeySaveOpen(false);
      toast({ type: 'success', message: t('premiumV2.performance.keySaved') });
      void refreshData();
    } catch (error) {
      if (error instanceof Error && error.message === 'CHORD_KEY_REVIEW_REQUIRED') {
        setKeySaveOpen(false);
        toast({ type: 'info', message: t('premiumV2.performance.keyReviewRequired') });
        openKeyReview();
      } else {
        toast({ type: 'error', message: t('premiumV2.performance.keySaveError') });
      }
    } finally {
      keySaveLock.current = false;
      setSavingKey(false);
    }
  };

  const sectionNavigatorItems = useMemo(
    () => buildSongSectionNavigatorItems(parsedContent),
    [parsedContent],
  );

  const passageSectionLabels = useMemo(() => {
    const headings = new Map<number, string>(sectionNavigatorItems.map(item => [item.index, item.displayLabel]));
    let section: string | undefined;
    return parsedContent.map((line, index) => {
      if (line.type === 'section') section = headings.get(index);
      return section;
    });
  }, [parsedContent, sectionNavigatorItems]);

  const performanceSongParts = useMemo(() => buildSongParts(song), [song]);
  const focusedPerformanceParts = useMemo(
    () =>
      getFocusedSongParts(
        performanceSongParts,
        scaleContext?.assignmentNames,
      ),
    [performanceSongParts, scaleContext?.assignmentNames],
  );

  const focusedSectionNavigatorItems = useMemo(() => {
    const seen = new Set<number>();
    return focusedPerformanceParts
      .map((part) => {
        if (part.sectionIndex === null) return null;
        const target = sectionNavigatorItems[part.sectionIndex];
        if (
          !target ||
          foldSectionLabel(target.label) !== foldSectionLabel(part.label) ||
          seen.has(target.index)
        ) {
          return null;
        }
        seen.add(target.index);
        return target;
      })
      .filter(
        (
          section,
        ): section is (typeof sectionNavigatorItems)[number] =>
          Boolean(section),
      );
  }, [focusedPerformanceParts, sectionNavigatorItems]);

  const focusedSectionIndexes = useMemo(
    () =>
      new Set(
        focusedSectionNavigatorItems.map((section) => section.index),
      ),
    [focusedSectionNavigatorItems],
  );
  const hasPerformanceFocus = focusedSectionNavigatorItems.length > 0;
  const visibleSectionNavigatorItems =
    sectionRailMode === "focus" && hasPerformanceFocus
      ? focusedSectionNavigatorItems
      : sectionNavigatorItems;
  const performanceAssignmentLabel = useMemo(
    () =>
      Array.from(
        new Set(
          (scaleContext?.assignmentNames || [])
            .map((name) => name.trim())
            .filter(Boolean),
        ),
      ).join(" · "),
    [scaleContext?.assignmentNames],
  );

  useEffect(() => {
    setSectionRailMode("focus");
  }, [song?.id, performanceAssignmentLabel]);

  const scrollToSectionIndex = useCallback((sectionIndex: number, preserveAutoScroll = false) => {
    const container = scrollContainerRef.current;
    const target = sectionRefs.current.get(sectionIndex);
    if (!container || !target) return false;

    const targetTop = Math.max(0, target.offsetTop - (onShowLyrics || needsKeyReview ? 16 : 126));
    if (preserveAutoScroll || isAutoScrolling) {
      // Both live and manual jumps preserve Play; avoid fighting smooth scrolling.
      container.scrollTop = targetTop;
      scrollPosRef.current = container.scrollTop;
      lastTimeRef.current = undefined;
    } else {
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    }
    return true;
  }, [isAutoScrolling, onShowLyrics, needsKeyReview]);

  const lastHandledLiveSectionCommandRef = useRef<string | null>(null);

  useEffect(() => {
    const target = liveSession?.activeSection;
    if (
      !isOpen ||
      !isFollowingDirection ||
      !song ||
      !target ||
      target.songId !== song.id
    ) {
      return;
    }

    if (lastHandledLiveSectionCommandRef.current === target.commandId) return;
    lastHandledLiveSectionCommandRef.current = target.commandId;

    let frame: number | null = null;
    let fallback: number | null = null;
    frame = requestAnimationFrame(() => {
      if (!scrollToSectionIndex(target.sectionIndex, true)) {
        fallback = window.setTimeout(() => {
          scrollToSectionIndex(target.sectionIndex, true);
        }, 80);
      }
    });

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      if (fallback !== null) window.clearTimeout(fallback);
    };
  }, [
    isOpen,
    isFollowingDirection,
    liveSession?.activeSection?.commandId,
    liveSession?.activeSection?.songId,
    liveSession?.activeSection?.sectionIndex,
    parsedContent,
    scrollToSectionIndex,
    song?.id,
  ]);

  const [isFixingChords, setIsFixingChords] = useState(false);
  const [originalBackup, setOriginalBackup] = useState<{ songId: string; organizationId: string | null; chords: string } | null>(null);

  const handleAIAjuste = async (fromEditor: boolean = false) => {
    const prompt = window.prompt(
      t("premiumV2.performance.aiInstructions"),
    );
    if (prompt === null) return;
    const sourceChords = fromEditor ? editedChords : song?.chords;
    if (!sourceChords || !user || !effectiveOrganizationId) {
      if (!user || !effectiveOrganizationId) {
        alert(t("premiumV2.performance.aiFixError"));
      }
      setIsFixingChords(false);
      return;
    }

    const scopeAtStart = operationScope;
    setIsFixingChords(true);
    try {
      const canonical = librarySongs.find(item => item.id === song?.id);
      const context = canonical?.metadata;
      const fixedChords = await requestChordRepair({
        organizationId: effectiveOrganizationId,
        chords: sourceChords,
        instructions: [
          'Review harmony, source key and capo before suggesting changes. Non-diatonic chords, borrowed chords and modulations may be intentional. Preserve lyrics, sections and chord alignment. Return only the chart, no explanations or markdown fences. Do not transpose to the performance key without an explicit request.',
          `Written key: ${context?.chordContentKey || getEffectiveKey(canonical || song!)}; shape: ${context?.shapeKey || 'unknown'}; capo: ${context?.capo ?? 'unknown'}; performance key: ${effectivePerformanceKey}.`,
          prompt.slice(0, 1400),
        ].join('\n').slice(0, 2000),
      });
      // AI suggestions are drafts. The existing chart changes only after Save.
      if (operationScopeRef.current !== scopeAtStart) return;
      setEditedChords(fixedChords);
      setIsEditing(true);
    } catch (err) {
      const code = err instanceof Error && ['aiLimitError', 'aiAccessError'].includes(err.message) ? err.message : 'aiFixError';
      toast({ type: 'error', message: t(`premiumV2.performance.${code}`) });
    } finally {
      setIsFixingChords(false);
    }
  };

  if (!isOpen || !song) return null;

  const canGoPrevious = scaleContext && scaleContext.currentIndex > 0;
  const canGoNext =
    scaleContext && scaleContext.currentIndex < scaleContext.songs.length - 1;

  return createPortal(
    <div
      data-performance-mode="true"
      className={`fixed inset-x-0 top-0 h-dvh z-[120] overflow-hidden flex flex-col font-sans transition-colors duration-300 ${isWorshipFlow ? "bg-[#0A0A0C]" : "bg-[#0A0A0C]"}`}
    >
      <header
        onPointerDown={markControlsActivity}
        className="reader-header relative z-40 pt-[env(safe-area-inset-top)] shrink-0 border-b border-white/10 bg-[#12121a]"
        hidden={!isUIVisible && !isEditing}
      >
        <div className="mx-auto flex min-h-[62px] max-w-4xl items-center gap-2 px-3 md:px-6">
          <button
            type="button"
            onClick={handleSafeClose}
            data-testid="close-chords-viewer"
            aria-label={t("common.close")}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300"
          >
            <CloseIcon className="size-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-semibold leading-tight tracking-tight text-white md:text-[21px]" title={song.title}>{song.title}</h2>
            <p className="truncate text-[13px] leading-snug text-slate-400">{song.artist}</p>
          </div>
          {(isStagePadOpen || isStageMetronomeOpen) && (
            <button type="button" className="min-h-11 rounded-xl bg-violet-300/15 px-2.5 text-xs font-semibold text-violet-100"
              onClick={() => { setIsStagePadOpen(false); setIsStageMetronomeOpen(false); }}>
              {isStagePadOpen ? 'PAD' : t('readerDesign.metronome')} <span aria-hidden="true">×</span>
            </button>
          )}
          <button
            type="button"
            aria-expanded={activeTab === "font"}
            aria-controls="chord-reader-tools"
            onClick={() => setActiveTab(activeTab === "font" ? "none" : "font")}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-violet-300/20 bg-violet-300/10 px-2.5 text-xs font-semibold text-violet-100 hover:bg-violet-300/20 focus-visible:outline-2 focus-visible:outline-violet-300"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {t("readerDesign.tools")}
          </button>
          {activeTab === "font" && (
            <div
              id="chord-reader-tools"
              className="popup-panel absolute right-3 top-full z-50 flex max-h-[75dvh] w-[min(400px,calc(100vw-1.5rem))] flex-col gap-4 overflow-y-auto rounded-2xl border border-white/15 bg-[#191923] p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">{t("readerDesign.tools")}</h3>
                <button type="button" className="grid size-11 place-items-center rounded-xl text-slate-300 hover:bg-white/10"
                  aria-label={t("common.close")} onClick={() => setActiveTab("none")}><X size={18} aria-hidden="true" /></button>
              </div>
              <button type="button" className="flex min-h-14 items-center gap-3 rounded-xl border border-violet-300/20 bg-violet-400/10 px-3 text-left font-semibold text-violet-100 hover:bg-violet-400/20"
                onClick={() => { setActiveTab("none"); setIsAutoScrolling(false); setMaterialsOpen(true); }}>
                <FileMusic size={19} className="shrink-0" aria-hidden="true" />
                <span className="flex-1">{t("readerDesign.sheetMusic")}</span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
              <div className="grid grid-cols-2 gap-2 border-b border-white/10 pb-3">
          {liveSession?.mode === 'rehearsal' && (
            <div className="flex px-3 h-9 items-center gap-1.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs font-semibold tracking-wide">
               {t('songs.rehearsal_mode_active', 'Modo Ensaio Ativo')}
            </div>
          )}

          {canManageChords && !isEditing && (
            <button
              onClick={() => {
                setActiveTab("none");
                setIsEditing(true);
                setEditedChords(librarySongs.find(item => item.id === song.id)?.chords || song.chords);
                setIsUIVisible(true);
              }}
              className="px-3 min-h-12 flex items-center gap-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/5 transition-all text-[13px] font-semibold tracking-wide"
            >
              <span className="inline">{t("premiumV2.performance.edit")}</span>
              <EditIcon className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setActiveTab("none");
              setIsStageMetronomeOpen((current) => {
                const next = !current;
                if (next) setIsStagePadOpen(false);
                return next;
              });
            }}
            className={`min-h-12 flex items-center justify-start gap-2 px-3 text-xs font-semibold rounded-xl border transition-all ${
              isStageMetronomeOpen
                ? "bg-white text-black border-white"
                : "bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border-white/5"
            }`}
            aria-label={t("metronome.stage_open", "Abrir metrônomo de palco")}
            aria-pressed={isStageMetronomeOpen}
          >
            <span>{t("readerDesign.metronome")}</span>
            <div className="ml-auto flex flex-col items-center justify-center leading-none">
              <BpmIcon className="w-3.5 h-3.5" />
              {song.bpm ? (
                <span className="text-[7px] font-black mt-0.5">{song.bpm}</span>
              ) : null}
            </div>
          </button>

          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setActiveTab("none");
              setIsStagePadOpen((current) => {
                const next = !current;
                if (next) setIsStageMetronomeOpen(false);
                return next;
              });
            }}
            className={`min-h-12 flex items-center justify-start gap-2 px-3 text-xs font-semibold rounded-xl border transition-all ${
              isStagePadOpen
                ? "bg-violet-200 text-black border-violet-100"
                : "bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border-white/5"
            }`}
            aria-label={t("pad.stage_open", "Abrir Pad de palco")}
            aria-pressed={isStagePadOpen}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-semibold">Pad</span>
              <span className="text-xs font-semibold text-violet-200">
                <MusicalNote value={formatPadDisplayKey(effectivePerformanceKey)} />
              </span>
            </div>
          </button>

          <button
            onClick={toggleFullscreen}
            aria-label={t("readerDesign.fullscreen")}
            className="min-h-12 hidden md:flex items-center justify-between gap-2 px-3 text-xs font-semibold rounded-xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/5 transition-all"
          >
            <span>{t("readerDesign.fullscreen")}</span>
            {isFullscreen ? (
              <FullscreenExitIcon className="w-4 h-4 md:w-5 md:h-5" />
            ) : (
              <FullscreenIcon className="w-4 h-4 md:w-5 md:h-5" />
            )}
          </button>

              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  {t("premiumV2.performance.textSize")}
                </span>
                <div className="flex items-center gap-1 bg-black/40 rounded-full p-1 border border-white/5">
                  <button
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 font-bold transition-colors"
                    onClick={() =>
                      handleSettingsChange({
                        fontSize: Math.max(12, settings.fontSize - 1),
                      })
                    }
                  >
                    A-
                  </button>
                  <span className="w-8 text-center font-bold text-sm text-white">
                    {settings.fontSize}
                  </span>
                  <button
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 font-bold transition-colors"
                    onClick={() =>
                      handleSettingsChange({
                        fontSize: Math.min(48, settings.fontSize + 1),
                      })
                    }
                  >
                    A+
                  </button>
                </div>
              </div>

              <div className="flex bg-black/40 p-1 rounded-2xl border border-white/5">
                {fontFamilies.map((f) => (
                  <button
                    key={f.class}
                    className={`flex-1 py-2 text-sm font-medium rounded-xl transition-colors ${settings.fontFamily === f.class ? "bg-[#2C2C2E] text-white shadow-md shadow-black/50" : "text-white/50 hover:text-white/80"}`}
                    onClick={() =>
                      handleSettingsChange({ fontFamily: f.class })
                    }
                  >
                    {f.name}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  {t("premiumV2.performance.transpose")}
                </span>
                <div className="flex items-center gap-1 bg-black/40 rounded-full p-1 border border-white/5">
                  <button
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 font-bold transition-colors"
                    onClick={() => setTranspose(t => t - 1)}
                  >
                    -
                  </button>
                  <span className="w-8 text-center font-bold text-sm text-white">
                    {transpose > 0 ? `+${transpose}` : transpose}
                  </span>
                  <button
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 font-bold transition-colors"
                    onClick={() => setTranspose(t => t + 1)}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-4 pt-4 border-t border-white/5">
                <ColorPicker
                  label={t("premiumV2.performance.lyricsColor")}
                  colors={lyricsPalette}
                  selectedColor={activeLyricsColor}
                  onSelect={(c) =>
                    handleSettingsChange({
                      lyricsColorIndex: lyricsPalette.indexOf(c) || 0,
                    })
                  }
                />
                <ColorPicker
                  label={t("premiumV2.performance.chordsColor")}
                  colors={chordsPalette}
                  selectedColor={activeChordsColor}
                  onSelect={(c) =>
                    handleSettingsChange({
                      chordsColorIndex: chordsPalette.indexOf(c) || 0,
                    })
                  }
                />
              </div>

              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-white">
                <input type="checkbox" checked={showTabsByDefault}
                  onChange={event => updateTablaturePreference(event.currentTarget.checked)}
                  className="size-4 accent-violet-500" />
                {t('technicalParts.expand_tabs_by_default')}
              </label>

              <div className="pt-2 flex flex-col gap-2 border-t border-white/5">
                {canRepairChordKey && (
                  <Button
                    size="sm"
                    variant="primary"
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white border-none transition-colors"
                    onClick={openKeyReview}
                  >
                    {t("premiumV2.performance.adjustChordKey")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-full bg-white/5 hover:bg-white/10 text-white/90 border-none transition-colors"
                  onClick={() => { handleSettingsChange(defaultSettings); updateTablaturePreference(false); }}
                >
                  {t("premiumV2.performance.resetDefaults")}
                </Button>
                {canManageChords && originalBackup?.songId === song.id && originalBackup.organizationId === effectiveOrganizationId && (
                  <Button
                    size="sm"
                    variant="danger"
                    className="w-full"
                    onClick={async () => {
                      if (window.confirm(t("premiumV2.performance.restoreOriginalConfirm"))) {
                        try {
                          await onSave({ songId: song.id, chords: originalBackup.chords });
                          setOriginalBackup(null);
                        } catch {
                          toast({ type: 'error', message: t('premiumV2.performance.keySaveError') });
                        }
                      }
                    }}
                  >
                    {t("premiumV2.performance.restoreOriginal")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {!isEditing && isUIVisible && sectionNavigatorItems.length > 1 && (
        <div className="relative z-[38] shrink-0 border-b border-white/[0.06] bg-[#12121a]">
          <div className="mx-auto max-w-4xl px-3 md:px-6">
            <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar py-1">
              {hasPerformanceFocus && (
                <div className="shrink-0 inline-flex items-center rounded-full border border-violet-300/10 bg-violet-400/[0.06] p-1">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSectionRailMode("focus");
                      markControlsActivity();
                    }}
                    className={`h-7 px-2.5 rounded-full text-[8px] md:text-[9px] font-black uppercase tracking-[0.11em] transition-all ${
                      sectionRailMode === "focus"
                        ? "bg-violet-100 text-violet-950 shadow-sm"
                        : "text-violet-100/55 hover:text-violet-100"
                    }`}
                    title={
                      performanceAssignmentLabel
                        ? t("performance.focus_for_assignment", {
                            assignment: performanceAssignmentLabel,
                          })
                        : undefined
                    }
                  >
                    {t("performance.my_focus")}
                  </button>
                  {focusedSectionNavigatorItems.length <
                    sectionNavigatorItems.length && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setSectionRailMode("all");
                        markControlsActivity();
                      }}
                      className={`h-7 px-2.5 rounded-full text-[8px] md:text-[9px] font-black uppercase tracking-[0.11em] transition-all ${
                        sectionRailMode === "all"
                          ? "bg-white text-black shadow-sm"
                          : "text-white/35 hover:text-white/70"
                      }`}
                    >
                      {t("performance.all_sections")}
                    </button>
                  )}
                </div>
              )}
              {visibleSectionNavigatorItems.map((section) => {
                const isActive = activeSectionIndex === section.index;
                const isFocused = focusedSectionIndexes.has(section.index);
                return (
                  <button
                    key={`${section.index}-${section.label}`}
                    type="button"
                    aria-current={isActive ? "location" : undefined}
                    onClick={(event) => {
                      event.stopPropagation();
                      scrollToSectionIndex(section.index);
                    }}
                    className={`shrink-0 min-h-11 px-3 rounded-lg text-xs font-medium transition-all active:scale-[0.97] ${
                      isActive
                        ? "bg-violet-300/15 text-violet-100"
                        : isFocused
                          ? "text-violet-200/80 bg-violet-400/[0.06] hover:bg-violet-400/[0.1]"
                          : "text-slate-300 hover:text-white hover:bg-white/[0.055]"
                    }`}
                  >
                    {section.displayLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {!isEditing && isUIVisible && (onShowLyrics || needsKeyReview) && (
        <div data-testid="chord-reader-top-controls"
          className={`relative z-[37] shrink-0 bg-[#0A0A0C] border-b border-white/[0.06]`}>
          <div className="flex w-full flex-wrap items-center justify-between gap-2 px-3 md:px-6 py-2">
            {onShowLyrics && <ReaderFormatSwitch format="chords" onSwitch={onShowLyrics} />}
            {needsKeyReview && (
              <div data-testid="performance-key-actions" className="ml-auto" onClick={event => event.stopPropagation()}>
                <button className="rounded-xl border border-white/10 bg-[#15151a]/95 px-3 py-2 text-sm text-amber-200 shadow-xl" onClick={canRepairChordKey ? openKeyReview : undefined} disabled={!canRepairChordKey}>
                  {t('premiumV2.performance.keyMismatch')}
                  {sourceCheck.detectedKey && sourceCheck.status === 'MISMATCH' && (
                    <span className="block text-xs opacity-90">{sourceCheck.expectedKey} → {sourceCheck.detectedKey}</span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        data-testid="chord-reader-scroll"
        className={`flex-1 min-h-0 w-full overflow-y-auto cursor-pointer hide-scrollbar touch-pan-y ${isWorshipFlow ? "bg-black" : ""}`}
        onClick={handleScreenClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        <AnimatePresence>
          {showWorshipFlowBadge && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 1.05 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
              className="pointer-events-none fixed top-10 w-full flex flex-col items-center gap-2 z-[130]"
            >
              <div className="bg-white/10 dark:bg-white/5 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 text-white/50 text-[10px] font-black tracking-[0.2em] uppercase flex items-center gap-2">
                <svg
                  className="w-3 h-3"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                  />
                </svg>
                Worship Flow
              </div>
              <div className="bg-amber-500/10 dark:bg-amber-400/10 backdrop-blur-md px-3 py-1 rounded-full border border-amber-500/20 text-amber-600 dark:text-amber-200/90 text-[11px] font-bold tracking-wide">
                {t("performance.double_tap_to_unlock", "Dê um toque duplo na tela para sair")}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence mode="wait">
          <motion.div
            key={song.id + (isWorshipFlow ? "wflow" : "normal")}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            {isEditing ? (
              <div
                className="w-full max-w-4xl mx-auto pt-24 pb-32 px-5 cursor-default mt-4"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="mb-3 text-sm text-slate-400">{t('premiumV2.performance.editingRepertoire', { key: editorSourceKey })}</p>
                <textarea
                  value={editedChords}
                  onChange={(e) => setEditedChords(e.target.value)}
                  className="input-base !h-[65vh] font-mono text-[15px] !rounded-[32px] p-6 resize-none"
                  placeholder={t("premiumV2.performance.editorPlaceholder")}
                />
              </div>
            ) : (
              <div
                className={`w-full max-w-4xl mx-auto pt-3 pb-8 px-4 md:px-10 select-none`}
                style={{
                  fontFamily: fontFamilies.find(
                    (f) => f.class === settings.fontFamily,
                  )?.name,
                }}
              >
                {song.videoUrl && <RehearsalReferenceCard key={song.id} videoUrl={song.videoUrl} />}
                {liveSession?.mode === 'rehearsal' && song.bandNotes && (
                  <div className="mb-10 p-5 rounded-2xl bg-blue-500/10 border border-blue-500/20 backdrop-blur-sm" onClick={(e) => e.stopPropagation()}>
                    <h3 className="text-blue-400 text-[10px] font-bold uppercase tracking-[0.2em] mb-2 flex items-center gap-2">
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                      {t("premiumV2.performance.rehearsalNotes")}
                    </h3>
                    {song.bandNotes && (
                      <p className="text-blue-100 text-sm leading-relaxed whitespace-pre-wrap mb-4">{song.bandNotes}</p>
                    )}

                  </div>
                )}

                {parsedContent.length > 0 ? (
                  <div
                    className={`whitespace-pre-wrap ${settings.fontFamily}`}
                    style={{
                      fontSize: `${settings.fontSize}px`,
                      lineHeight: isWorshipFlow ? 1.6 : 1.55,
                      letterSpacing: "-0.01em",
                      fontWeight: 600,
                      transition: "all 0.3s ease",
                    }}
                  >
                    {parsedContent.map((line, index) => {
                      const isPrevChord =
                        index > 0 && parsedContent[index - 1]?.type === "chord";
                      const isNextLyric =
                        index < parsedContent.length - 1 &&
                        parsedContent[index + 1]?.type === "lyric";
                      const isFocusedSection =
                        focusedSectionIndexes.has(index);

                      if (line.type === "technical") {
                        return <TechnicalPassage key={`${song.id}:${index}:${showTabsByDefault}`}
                          content={line.content} color={activeChordsColor} showByDefault={showTabsByDefault}
                          section={passageSectionLabels[index]} unplaced={line.unplaced} referenceKey={line.referenceKey} performanceKey={effectivePerformanceKey} baseKey={basePerformanceKey} transpose={transpose} setup={line.setup} />;
                      }
                      if (line.type === "section") {
                        return (
                          <div
                            key={index}
                            ref={(el) => {
                              if (el) sectionRefs.current.set(index, el);
                              else sectionRefs.current.delete(index);
                            }}
                            className={`flex w-fit items-center gap-2 border-l-2 py-1 pl-2.5 mt-5 mb-1 font-sans text-[14px] font-semibold tracking-wide ${
                              isFocusedSection
                                ? "border-violet-300 bg-violet-400/[0.08] pr-2"
                                : "border-current/50"
                            }`}
                            style={{ color: activeChordsColor }}
                          >
                            {line.content.replace(/^\[?|\]?:?$/g, "")}
                            {isFocusedSection && (
                              <span className="rounded-full border border-violet-200/10 bg-violet-200/[0.08] px-2 py-0.5 text-[0.55em] font-black tracking-[0.12em] text-violet-100/70">
                                {t("performance.your_part")}
                              </span>
                            )}
                          </div>
                        );
                      } else if (line.type === "chord") {
                        return (
                          <div
                            key={index}
                            className="font-mono font-bold tracking-normal"
                            style={{
                              color: activeChordsColor,
                              marginBottom: isNextLyric ? "-0.1em" : "0",
                              marginTop: isPrevChord ? "0" : "0.35em",
                              textShadow: "0 1px 2px rgba(0,0,0,0.1)",
                            }}
                          >
                            <motion.div
                              key={transpose}
                              initial={{
                                opacity: 0.5,
                                y: isPowerSave ? 0 : -2,
                              }}
                              animate={{
                                opacity: 1,
                                y: 0,
                              }}
                              transition={{
                                duration: isPowerSave ? 0 : 0.2,
                                ease: "easeOut",
                              }}
                            >
                              <MusicalChordLine value={line.content || " "} />
                            </motion.div>
                          </div>
                        );
                      } else {
                        return (
                          <div
                            key={index}
                            className="font-mono font-semibold tracking-normal"
                            style={{
                              color: activeLyricsColor,
                              marginBottom:
                                line.content.trim() === "" ? "0.45em" : "0",
                              paddingBottom: isNextLyric ? "0" : "0",
                            }}
                          >
                            {line.content || " "}
                          </div>
                        );
                      }
                    })}
                  </div>
                ) : (
                  <div className="text-center text-slate-400 py-48 font-medium">
                    Nenhuma cifra disponível.
                  </div>
                )}

                {scaleContext &&
                  scaleContext.currentIndex ===
                    scaleContext.songs.length - 1 && (
                    <div
                      className="mt-20 pt-10 border-t border-slate-200/50 dark:border-white/10"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <AiContextualSuggestions
                        currentSongs={scaleContext.songs}
                        librarySongs={librarySongs}
                        title="Quer continuar este fluxo?"
                      />
                    </div>
                  )}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {isStagePadOpen && !isEditing && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="fixed left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 bottom-28 md:bottom-32 z-[145] md:w-[520px] rounded-[24px] border border-violet-200/[0.09] bg-[#0D0D11]/[0.95] backdrop-blur-3xl shadow-[0_24px_80px_rgba(0,0,0,0.52)] p-4 md:p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <StagePadPlayer songKey={effectivePerformanceKey} />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isStageMetronomeOpen && !isEditing && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="fixed left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 bottom-28 md:bottom-32 z-[145] md:w-[480px] rounded-[24px] border border-white/[0.08] bg-[#0D0D11]/[0.94] backdrop-blur-3xl shadow-[0_24px_80px_rgba(0,0,0,0.50)] p-4 md:p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <Metronome initialBpm={song.bpm || 72} />
          </motion.div>
        )}
      </AnimatePresence>

      {materialsOpen && <SongMaterials key={song.id} song={song} offlineScope={!isSupportMode&&user?.uid&&effectiveOrganizationId===song.organizationId?{userId:user.uid,organizationId:song.organizationId,songId:song.id}:undefined} performanceKey={effectivePerformanceKey} canEdit={canManageChords} close={() => setMaterialsOpen(false)}
        onTab={tab => onSongUpdate?.({...song, tabs: mergeTabDescriptors(song.tabs || [], tab)})} />}
      {scaleContext && (
        <Modal isOpen={songOrderOpen} onClose={() => setSongOrderOpen(false)} title={t("stageDock.order")} maxWidth="max-w-md" zIndexClass="z-[180]">
          <ol className="space-y-1">
            {scaleContext.songs.map((item, index) => (
              <li key={`${index}:${item.id}`}>
                <button type="button" aria-current={index === scaleContext.currentIndex ? "step" : undefined}
                  className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/10 aria-[current=step]:bg-violet-400/15"
                  onClick={() => { setSongOrderOpen(false); if (index !== scaleContext.currentIndex) onNavigate(index); }}>
                  <span className="min-w-5 text-xs tabular-nums text-violet-300">{index + 1}</span>
                  <span className="break-words">{item.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </Modal>
      )}
      <Modal isOpen={isKeySaveOpen} onClose={() => { if (!isSavingKey) setKeySaveOpen(false); }} title={t('premiumV2.performance.saveKeyTitle', { key: effectivePerformanceKey })} maxWidth="max-w-md" zIndexClass="z-[180]">
        <div className="space-y-3">
          {scaleContext?.scaleId && canSaveScaleKey && (
            <Button className="w-full" disabled={isSavingKey} onClick={() => void saveKey('scale')}>
              {t('premiumV2.performance.saveInScale')}
            </Button>
          )}
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('premiumV2.performance.saveInScaleHint')}</p>
          {canManageChords && (
            <Button className="w-full" variant="secondary" disabled={isSavingKey} onClick={() => void saveKey('repertoire')}>
              {t('premiumV2.performance.saveInRepertoire')}
            </Button>
          )}
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('premiumV2.performance.saveInRepertoireHint')}</p>
          {isSavingKey && <Spinner size="sm" />}
        </div>
      </Modal>

      {!isEditing && (isUIVisible || isAutoScrolling || showKeySavePrompt) && (
        <footer data-testid="chord-reader-footer" onPointerDown={markControlsActivity}
          className="relative z-40 shrink-0 bg-[#0A0A0C] border-t border-white/[0.06] flex flex-col items-center gap-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          {showKeySavePrompt && (
            <div data-testid="performance-save-actions" className="flex w-full justify-end px-3" onClick={event => event.stopPropagation()}>
              <div className="inline-flex items-center gap-1 rounded-2xl border border-white/10 bg-[#15151a]/95 p-1.5 shadow-xl">
                  <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white text-black px-2 sm:px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap" onClick={() => { markControlsActivity(); setKeySaveOpen(true); }}>
                    <Save size={16} className="hidden sm:block" />{t('premiumV2.performance.saveKey', { key: effectivePerformanceKey })}
                  </button>
                  <button type="button" className="inline-flex h-11 w-8 sm:w-11 shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white" aria-label={t('premiumV2.performance.dismissKeySave')} title={t('premiumV2.performance.dismissKeySave')} onClick={() => { markControlsActivity(); setKeySaveDismissed(true); }}>
                    <X size={18} aria-hidden="true" />
                  </button>
              </div>
            </div>
          )}
          {(isUIVisible || isAutoScrolling) && (
            <div className="flex w-full max-w-3xl flex-col items-stretch md:flex-row md:items-center">
              {scaleContext && isUIVisible && (
                <div className="flex min-w-0 items-center border-b border-white/10 px-2 md:flex-1 md:border-b-0 md:border-r">
                  <button type="button" aria-label={canGoPrevious ? t("stageDock.previous") : t("stageDock.exit")}
                    className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10"
                    onClick={() => canGoPrevious ? onNavigate("previous") : handleSafeClose()}>
                    <ChevronLeft size={19} aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t("stageDock.order")} aria-haspopup="dialog"
                    className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 text-xs font-semibold text-slate-200"
                    onClick={() => setSongOrderOpen(true)}>
                    <ListMusic size={16} className="shrink-0 text-violet-300" aria-hidden="true" />
                    <span className="truncate">{scaleContext.scaleTitle || t("stageDock.scale")}</span>
                    <span className="shrink-0 tabular-nums text-slate-400">{scaleContext.currentIndex + 1}/{scaleContext.songs.length}</span>
                  </button>
                  <button type="button" aria-label={canGoNext ? t("stageDock.next") : t("stageDock.finish")}
                    className="grid size-11 shrink-0 place-items-center rounded-lg text-violet-200 hover:bg-white/10"
                    onClick={() => canGoNext ? onNavigate("next") : handleSafeClose()}>
                    <ChevronRight size={19} aria-hidden="true" />
                  </button>
                </div>
              )}
              <div className="flex min-w-0 flex-1 items-center justify-center gap-2 px-2 py-1">
                <div className="flex items-center bg-[#000000]/50 rounded-full border border-white/[0.04] shadow-inner">
                  <button
                    aria-label={t("technicalParts.transpose_down")}
                    className="size-11 flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 rounded-l-full transition-colors font-medium text-lg px-2"
                    onClick={(e) => {
                      e.stopPropagation();
                      const newT = transpose - 1;
                      setTranspose(newT);
                      if (song && isLeader) {
                        changeKeyOverride(song.id, transposeChord(basePerformanceKey, newT));
                      }
                    }}
                  >
                    -
                  </button>
                  <div className="px-1 text-center min-w-8 select-none flex flex-col items-center justify-center">
                    <span className="text-[8px] font-bold uppercase tracking-widest text-white/40 mb-[1px]">
                      {t("stageDock.key")}
                    </span>
                    <span className="text-[18px] font-semibold text-sky-300 leading-none" data-testid="chords-viewer-transposed-key">
                      <MusicalNote value={song ? effectivePerformanceKey : ""} />
                    </span>
                  </div>
                  <button
                    aria-label={t("technicalParts.transpose_up")}
                    className="size-11 flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 rounded-r-full transition-colors font-medium text-lg px-2"
                    onClick={(e) => {
                      e.stopPropagation();
                      const newT = transpose + 1;
                      setTranspose(newT);
                      if (song && isLeader) {
                        changeKeyOverride(song.id, transposeChord(basePerformanceKey, newT));
                      }
                    }}
                  >
                    +
                  </button>
                </div>

                <button
                  aria-label={isAutoScrolling ? t("stageDock.pause") : t("stageDock.play")}
                  aria-pressed={isAutoScrolling}
                  className={`size-11 flex items-center justify-center rounded-full transition-all duration-300 ease-out shadow-sm ${isAutoScrolling ? "bg-[#34d399] text-black hover:bg-[#10b981] scale-105" : "bg-white text-black hover:bg-slate-200"}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (speedLevel === 0) setSpeedLevel(3);
                    setIsAutoScrolling(!isAutoScrolling);
                  }}
                >
                  {isAutoScrolling ? (
                    <PauseIcon className="w-5 h-5 md:w-6 md:h-6 flex-shrink-0" />
                  ) : (
                    <PlayIcon className="w-5 h-5 md:w-6 md:h-6 ml-1 flex-shrink-0" />
                  )}
                </button>

                <div className="flex items-center bg-[#000000]/50 rounded-full border border-white/[0.04] shadow-inner">
                  <button
                    aria-label={t("stageDock.slower")}
                    className="size-11 flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 rounded-l-full transition-colors font-medium text-lg px-2"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSpeedLevel(Math.max(0, speedLevel - 1));
                    }}
                  >
                    -
                  </button>
                  <div className="px-1 text-center min-w-6 select-none flex flex-col items-center justify-center">
                    <span className="text-[8px] font-bold uppercase tracking-[0.1em] text-white/40 mb-[1px]">
                      {t("stageDock.speed")}
                    </span>
                    <span className="text-[15px] font-bold text-white font-mono leading-none">
                      {speedLevel}
                    </span>
                  </div>
                  <button
                    aria-label={t("stageDock.faster")}
                    className="size-11 flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 rounded-r-full transition-colors font-medium text-lg px-2"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSpeedLevel(Math.min(5, speedLevel + 1));
                    }}
                  >
                    +
                  </button>
                </div>

              </div>
            </div>
          )}
        </footer>
      )}

      {isEditing && (
        <div className="absolute bottom-0 w-full pointer-events-auto bg-white/95 dark:bg-[#0A0A0C]/95 backdrop-blur-2xl p-4 border-t border-slate-200/50 dark:border-white/5 shadow-2xl flex flex-wrap gap-3 items-center justify-end z-50">
          <Button
            variant="secondary"
            onClick={() =>
              setEditedChords(
                editedChords
                  .split("\n")
                  .map((line) =>
                    isChordLine(line) ? line.trim().replace(/\s+/g, " ") : line,
                  )
                  .join("\n"),
              )
            }
          >
            {t('premiumV2.performance.normalizeSpaces')}
          </Button>
          <Button
            variant="outline"
            className="border-indigo-500 text-indigo-500"
            onClick={() => handleAIAjuste(true)}
            disabled={isFixingChords}
          >
            {isFixingChords ? <Spinner size="sm" /> : t("premiumV2.performance.aiAdjust")}
          </Button>
          <div className="flex-1 min-w-0" />
          <Button
            variant="secondary"
            onClick={() => setIsEditing(false)}
            disabled={isSubmitting}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                const canonical = librarySongs.find(item => item.id === song.id);
                await onSave({ songId: song.id, chords: editedChords.trim() });
                setOriginalBackup({ songId: song.id, organizationId: effectiveOrganizationId, chords: canonical?.chords || song.chords || '' });
                setIsEditing(false);
              } catch {
                toast({ type: 'error', message: t('premiumV2.performance.keySaveError') });
              }
            }}
            disabled={isSubmitting || isFixingChords}
          >
            {isSubmitting ? <Spinner size="sm" /> : t("premiumV2.performance.saveChart")}
          </Button>
        </div>
      )}

      {scaleContext?.scaleId && song && (
        <LiveWorshipDirector
          scaleId={scaleContext.scaleId}
          songs={scaleContext.songs}
          currentSongId={song.id}
          onNavigateToSong={(songId) => {
            const targetIndex = scaleContext.songs.findIndex(
              (s) => s.id === songId,
            );
            if (
              targetIndex !== -1 &&
              targetIndex !== scaleContext.currentIndex
            ) {
              onNavigate(targetIndex);
            }
          }}
        />
      )}
    </div>,
    document.body,
  );
};

export default ChordsViewerModal;
