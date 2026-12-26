import { FavoriteSongButton } from "./FavoriteSongControls";
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { ReaderFormatSwitch } from "./ReaderFormatSwitch";
import { RehearsalReferenceCard } from "./RehearsalReferenceCard";
import { getReadableLyrics } from "../../utils/readableLyrics";
import type { PopulatedSong, ScaleSongNavigationContext } from "../../types";
import {
  parseLyricsAndSections,
  buildSongSectionNavigatorItems,
} from "./ChordsRenderer";
import { 
  CopyIcon, X, Settings2, Play, Pause, ChevronLeft, ChevronRight,
  AlignLeft, AlignCenter, Type, Minus, Plus, Maximize, Minimize, Search 
} from "lucide-react";

interface LyricsViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  song: PopulatedSong | null;
  scaleContext?: ScaleSongNavigationContext | null;
  onNavigate?: (direction: "next" | "previous" | number) => void;
  onShowChords?: () => void;
  onOpenLiveSearch?: () => void;
  liveSearchOpen?: boolean;
}

interface LyricsSettings {
  fontSize: number;
  align: 'left' | 'center';
  lineSpacing: 'normal' | 'relaxed' | 'loose';
}

const DEFAULT_SETTINGS: LyricsSettings = {
  fontSize: 20,
  align: 'left',
  lineSpacing: 'relaxed',
};

const MAX_AUTOSCROLL_FRAME_DELTA_MS = 100;
const AUTOSCROLL_BASELINE_FPS = 60;

const useFullscreen = () => {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const canFullscreen = Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen && document.exitFullscreen);
  const toggleFullscreen = async () => {
    if (!canFullscreen) return;
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (error) {
      console.warn("Fullscreen unavailable", error);
    }
  };

  return { isFullscreen, toggleFullscreen, canFullscreen };
};

const LyricsViewerModal: React.FC<LyricsViewerModalProps> = ({
  isOpen,
  onClose,
  song, scaleContext, onNavigate, onShowChords, onOpenLiveSearch, liveSearchOpen = false,
}) => {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const lyrics = useMemo(() => getReadableLyrics(song), [song]);
  const [settings, setSettings] = useState<LyricsSettings>(() => {
    const saved = localStorage.getItem("lyrics-viewer-settings");
    if (saved) {
      try {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      } catch (e) {
        return DEFAULT_SETTINGS;
      }
    }
    return DEFAULT_SETTINGS;
  });

  const [showSettings, setShowSettings] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"copied" | "copyError" | null>(null);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(1.5);
  const contentRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());
  const [activeSectionIndex, setActiveSectionIndex] = useState<number | null>(null);
  const parsedLyrics = useMemo(
    () => parseLyricsAndSections(lyrics),
    [lyrics],
  );
  const sectionNavigatorItems = useMemo(
    () => buildSongSectionNavigatorItems(parsedLyrics),
    [parsedLyrics],
  );
  const animationFrameRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const { isFullscreen, toggleFullscreen, canFullscreen } = useFullscreen();

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
      setIsAutoScrolling(false);
      setShowSettings(false);
      setActiveSectionIndex(null);
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  useEffect(() => {
    localStorage.setItem("lyrics-viewer-settings", JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
    setIsAutoScrolling(false);
    setActiveSectionIndex(null);
    setCopyStatus(null);
  }, [song?.id]);

  const updateSetting = <K extends keyof LyricsSettings>(
    key: K,
    value: LyricsSettings[K],
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const updateActiveSection = useCallback(() => {
    const container = contentRef.current;
    if (!container) return;

    const scrollPos = container.scrollTop;
    const offset = 150;
    let closest: number | null = null;

    const keys = Array.from(sectionRefs.current.keys()) as number[];
    keys.sort((a, b) => a - b);
    for (const key of keys) {
      const element = sectionRefs.current.get(key);
      if (element && element.offsetTop <= scrollPos + offset) {
        closest = key;
      }
    }

    setActiveSectionIndex((current) => (current === closest ? current : closest));
  }, []);

  const scrollToSection = useCallback((sectionIndex: number) => {
    const container = contentRef.current;
    const target = sectionRefs.current.get(sectionIndex);
    if (!container || !target) return;

    setIsAutoScrolling(false);
    const top = Math.max(0, target.offsetTop - (onShowChords || (scaleContext && onNavigate) ? 16 : 132));
    container.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
    setActiveSectionIndex(sectionIndex);
  }, [onShowChords, scaleContext, onNavigate, reduceMotion]);

  const handleCopy = async () => {
    if (!song || !lyrics) return;
    try {
      await navigator.clipboard.writeText(song.title + "\n\n" + lyrics);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("copyError");
    }
  };

  // Autoscroll Logic
  const autoScroll = useCallback((timestamp: number) => {
    const content = contentRef.current;
    if (!content || !isAutoScrolling) return;

    const previousTimestamp = lastFrameTimeRef.current;
    lastFrameTimeRef.current = timestamp;
    const elapsedMs = previousTimestamp === null
      ? 0
      : Math.min(
          Math.max(timestamp - previousTimestamp, 0),
          MAX_AUTOSCROLL_FRAME_DELTA_MS,
        );
    const pixelsPerSecond = scrollSpeed * AUTOSCROLL_BASELINE_FPS;
    content.scrollTop += (pixelsPerSecond / 1000) * elapsedMs;

    if (content.scrollTop + content.clientHeight >= content.scrollHeight - 1) {
      setIsAutoScrolling(false);
      animationFrameRef.current = null;
      lastFrameTimeRef.current = null;
      return;
    }

    animationFrameRef.current = requestAnimationFrame(autoScroll);
  }, [isAutoScrolling, scrollSpeed]);

  useEffect(() => {
    if (isAutoScrolling) {
      lastFrameTimeRef.current = null;
      animationFrameRef.current = requestAnimationFrame(autoScroll);
    } else {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      animationFrameRef.current = null;
      lastFrameTimeRef.current = null;
    }
    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      animationFrameRef.current = null;
      lastFrameTimeRef.current = null;
    };
  }, [isAutoScrolling, autoScroll]);

  useEffect(() => {
    const resetAutoScrollClock = () => {
      lastFrameTimeRef.current = null;
    };

    document.addEventListener("visibilitychange", resetAutoScrollClock);
    return () =>
      document.removeEventListener("visibilitychange", resetAutoScrollClock);
  }, []);

  // Handle double tap to toggle fullscreen/nav logic if needed
  const [isNavVisible, setIsNavVisible] = useState(true);
  const navTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (isAutoScrolling && isFullscreen && !showSettings && !liveSearchOpen) {
      navTimeoutRef.current = setTimeout(() => setIsNavVisible(false), 3000);
    } else {
      setIsNavVisible(true);
    }
    return () => {
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
    };
  }, [isAutoScrolling, isFullscreen, showSettings, liveSearchOpen]);

  const handleInteraction = () => {
    setIsNavVisible(true);
    if (isAutoScrolling && isFullscreen && !showSettings && !liveSearchOpen) {
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
      navTimeoutRef.current = setTimeout(() => setIsNavVisible(false), 3000);
    }
  };

  if (!isOpen || !song) return null;

  const fontSizes = {
    normal: "leading-[1.6]",
    relaxed: "leading-[1.8]",
    loose: "leading-[2.2]",
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div 
          data-testid="lyrics-reader"
          className="dark ms-black-material fixed inset-0 z-[120] flex h-dvh flex-col overflow-hidden bg-[#0A0A0C] isolate [--reader-header:calc(5rem+env(safe-area-inset-top))] md:[--reader-header:calc(6rem+env(safe-area-inset-top))]"
          onMouseMove={handleInteraction}
          onTouchStart={handleInteraction}
          onFocusCapture={() => {
            if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
            setIsNavVisible(true);
          }}
        >
          {/* Header */}
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: isNavVisible ? 1 : 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
            className={`flex-none h-[var(--reader-header)] pt-[env(safe-area-inset-top)] border-b border-white/[0.06] flex items-center justify-between gap-2 px-3 sm:px-6 bg-[#0A0A0C]/95 absolute top-0 inset-x-0 z-20 ${isNavVisible ? "" : "pointer-events-none"}` }
          >
            <div className="flex flex-col min-w-0 flex-1">
              <h2 className="text-lg md:text-xl font-bold text-white tracking-tight truncate" title={song.title} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {song.title}
              </h2>
              <p className="text-xs sm:text-sm font-medium text-white/60 truncate tracking-wide mt-0.5">
                {song.artist}
              </p>
            </div>
            
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              <button
                onClick={() => setIsAutoScrolling(!isAutoScrolling)}
                className={`size-11 shrink-0 rounded-full transition-all motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-300 flex items-center justify-center border ${isAutoScrolling ? 'bg-[#34d399] text-black border-[#34d399] shadow-sm scale-105' : 'bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border-white/5 shadow-sm'}`}
                type="button" aria-pressed={isAutoScrolling}
                aria-label={t(isAutoScrolling ? "stageDock.pause" : "stageDock.play")}
                title={t(isAutoScrolling ? "stageDock.pause" : "stageDock.play")}
              >
                {isAutoScrolling ? <Pause className="w-4 h-4 sm:w-5 sm:h-5" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 ml-0.5" />}
              </button>
              
              <button
                onClick={() => setShowSettings(!showSettings)}
                className={`size-11 shrink-0 rounded-full transition-all motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-300 flex items-center justify-center border ${showSettings ? 'bg-white text-black border-white shadow-md shadow-white/20' : 'bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border-white/5 shadow-sm'}`}
                type="button" aria-expanded={showSettings} aria-controls="lyrics-reader-settings"
                aria-label={t("premiumV2.lyricsReader.settings")}
                title={t("premiumV2.lyricsReader.settings")}
              >
                <Settings2 className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {canFullscreen && <button
                onClick={toggleFullscreen}
                className="hidden sm:flex size-11 shrink-0 items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/5 transition-all motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-300 shadow-sm"
                type="button" aria-pressed={isFullscreen}
                aria-label={t(isFullscreen ? "premiumV2.lyricsReader.exitFullscreen" : "readerDesign.fullscreen")}
                title={t(isFullscreen ? "premiumV2.lyricsReader.exitFullscreen" : "readerDesign.fullscreen")}
              >
                {isFullscreen ? <Minimize className="w-4 h-4 md:w-5 md:h-5" /> : <Maximize className="w-4 h-4 md:w-5 md:h-5" />}
              </button>}

              <div className="hidden sm:block w-px h-6 bg-white/10 mx-1" aria-hidden="true"></div>

              <button
                onClick={onClose}
                type="button" aria-label={t("rehearsalClip.closeReader")}
                className="size-11 shrink-0 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/5 transition-all motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-300 shadow-sm"
              >
                <X className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            </div>
          </motion.div>

          {isNavVisible && sectionNavigatorItems.length > 1 && (
            <div className="absolute top-[var(--reader-header)] inset-x-0 z-[19] pointer-events-none px-3 sm:px-8">
              <div className="mx-auto max-w-4xl pt-2">
                <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto hide-scrollbar rounded-xl border border-white/10 bg-[#15141c]/95 p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.28)]">
                  {sectionNavigatorItems.map((section) => (
                    <button
                      key={`${section.index}-${section.displayLabel}`}
                      type="button"
                      onClick={() => scrollToSection(section.index)}
                      aria-current={activeSectionIndex === section.index ? "location" : undefined}
                      className={`shrink-0 min-h-11 px-3 rounded-lg text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-300 ${
                        activeSectionIndex === section.index
                          ? "bg-[#32304b] text-white"
                          : "text-slate-300 hover:text-white hover:bg-white/[0.055]"
                      }`}
                    >
                      {section.displayLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Settings Popover/Drawer */}
          <AnimatePresence>
            {showSettings && (
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.18 }}
                id="lyrics-reader-settings" role="region" aria-label={t("premiumV2.lyricsReader.settings")}
                className="absolute top-[var(--reader-header)] left-3 right-3 sm:left-auto sm:right-6 sm:w-80 max-h-[calc(100dvh-var(--reader-header)-env(safe-area-inset-bottom)-1rem)] overflow-y-auto overscroll-contain bg-[#15151d] border border-white/10 shadow-2xl rounded-2xl z-30 p-4 sm:p-5"
              >
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <h3 className="flex-1 text-sm font-semibold text-white">{t("premiumV2.lyricsReader.settings")}</h3>
                  <FavoriteSongButton song={song} />
                  <button type="button" aria-label={t("common.close")} onClick={() => setShowSettings(false)} className="grid size-11 place-items-center rounded-xl bg-white/5 text-white focus-visible:outline-2 focus-visible:outline-violet-300"><X size={18} aria-hidden="true" /></button>
                </div>
                <div className="space-y-5">
                  {/* Font Size */}
                  <div>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-widest mb-3 flex items-center gap-2">
                      <Type className="w-3.5 h-3.5" aria-hidden="true" /> {t("premiumV2.performance.textSize")}
                    </p>
                    <div className="flex items-center gap-3">
                      <button 
                        type="button" disabled={settings.fontSize <= 12} aria-label={t("readerDesign.smallerText")}
                        onClick={() => updateSetting('fontSize', Math.max(12, settings.fontSize - 2))}
                        className="size-11 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/80 transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <div className="flex-1 text-center font-mono text-sm font-bold text-white">
                        {settings.fontSize}px
                      </div>
                      <button 
                        type="button" disabled={settings.fontSize >= 64} aria-label={t("readerDesign.largerText")}
                        onClick={() => updateSetting('fontSize', Math.min(64, settings.fontSize + 2))}
                        className="size-11 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/80 transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Alignment */}
                  <div>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-widest mb-3">
                      {t("premiumV2.lyricsReader.alignment")}
                    </p>
                    <div className="flex bg-white/5 p-1 rounded-xl">
                      <button
                        type="button" aria-pressed={settings.align === 'left'} aria-label={t("premiumV2.lyricsReader.left")}
                        onClick={() => updateSetting('align', 'left')}
                        className={`flex-1 min-h-11 flex justify-center items-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-violet-300 ${settings.align === 'left' ? 'bg-white/10 text-white shadow-sm' : 'text-white/50 hover:text-white/80'}`}
                      >
                        <AlignLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button" aria-pressed={settings.align === 'center'} aria-label={t("premiumV2.lyricsReader.center")}
                        onClick={() => updateSetting('align', 'center')}
                        className={`flex-1 min-h-11 flex justify-center items-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-violet-300 ${settings.align === 'center' ? 'bg-white/10 text-white shadow-sm' : 'text-white/50 hover:text-white/80'}`}
                      >
                        <AlignCenter className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Auto-scroll speed */}
                  <div>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-widest mb-3">
                      {t("premiumV2.lyricsReader.scrollSpeed")}
                    </p>
                    <input 
                      type="range" aria-label={t("premiumV2.lyricsReader.scrollSpeed")} 
                      min="0.2" 
                      max="4" 
                      step="0.1" 
                      value={scrollSpeed}
                      onChange={(e) => setScrollSpeed(parseFloat(e.target.value))}
                      className="w-full min-h-11 accent-[#34d399]"
                    />
                  </div>

                  <div className="pt-2 border-t border-white/5">
                    <button 
                      type="button" disabled={!lyrics} onClick={handleCopy}
                      className="w-full min-h-11 px-3 bg-white/5 hover:bg-white/10 text-white/90 text-sm font-semibold rounded-xl transition-colors disabled:opacity-40 flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-violet-300"
                    >
                      <CopyIcon className="w-4 h-4" aria-hidden="true" /> {t("premiumV2.lyricsReader.copy")}
                    </button>
                    {copyStatus && <p role="status" className="mt-2 text-xs text-slate-200">{t(`premiumV2.lyricsReader.${copyStatus}`)}</p>}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {(onShowChords || (scaleContext && onNavigate)) && (
            <div className={`relative z-[21] shrink-0 ${isNavVisible ? (sectionNavigatorItems.length > 1 ? 'mt-[calc(var(--reader-header)+4rem)]' : 'mt-[var(--reader-header)]') : 'mt-0'}`}>
              {(onShowChords || (scaleContext && onNavigate)) && (
                <div data-testid="lyrics-reader-top-controls" className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-8 py-2 bg-[#0A0A0C] border-b border-white/[0.06]">
                  {onShowChords && <ReaderFormatSwitch format="lyrics" onSwitch={onShowChords} />}
                  {scaleContext && onNavigate && (
                    <nav aria-label={t("rehearsalClip.setlist")}
                      className="ml-auto flex items-center rounded-xl border border-white/10 bg-white/[0.04]">
                      <button type="button" aria-label={t("rehearsalClip.previous")}
                        className="grid h-11 w-11 place-items-center rounded-xl text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-30"
                        disabled={scaleContext.currentIndex <= 0} onClick={() => onNavigate("previous")}>
                        <ChevronLeft size={18} aria-hidden />
                      </button>
                      {onOpenLiveSearch && <button type="button" aria-label={t("premiumV2.liveSearch.title")} aria-haspopup="dialog" data-testid="lyrics-live-search"
                        onClick={() => { setIsAutoScrolling(false); setShowSettings(false); onOpenLiveSearch(); }}
                        className="grid size-11 place-items-center rounded-xl text-violet-200 hover:bg-violet-300/10 focus-visible:outline-2 focus-visible:outline-violet-300"><Search size={18} aria-hidden="true" /></button>}
                      <span aria-live="polite" className="px-1 text-xs font-semibold tabular-nums text-slate-300">
                        {scaleContext.currentIndex + 1} / {scaleContext.songs.length}
                      </span>
                      <button type="button" aria-label={t("rehearsalClip.next")}
                        className="grid h-11 w-11 place-items-center rounded-xl text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-30"
                        disabled={scaleContext.currentIndex >= scaleContext.songs.length - 1} onClick={() => onNavigate("next")}>
                        <ChevronRight size={18} aria-hidden />
                      </button>
                    </nav>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Body/Content */}
          <div 
            ref={contentRef}
            data-testid="lyrics-reader-scroll"
            className={`flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-8 ${onShowChords || (scaleContext && onNavigate) ? "pt-4" : sectionNavigatorItems.length > 1 ? "pt-[calc(var(--reader-header)+4.5rem)]" : "pt-[calc(var(--reader-header)+1rem)]"} pb-[50vh] z-0 ${settings.align === 'center' ? 'text-center' : 'text-left'}`}
            onScroll={updateActiveSection}
            onClick={() => showSettings && setShowSettings(false)}
          >
            <div className="max-w-4xl mx-auto">
              {song.videoUrl && <RehearsalReferenceCard key={song.id} videoUrl={song.videoUrl} />}
              <div 
                className={`whitespace-pre-wrap font-sans text-white/95 font-semibold tracking-tight ${fontSizes[settings.lineSpacing]}`}
                style={{ fontSize: `${settings.fontSize}px`, textShadow: "0 1px 2px rgba(0,0,0,0.1)" }}
              >
                {parsedLyrics.length > 0 ? (
                  parsedLyrics.map((line, index) =>
                    line.type === "section" ? (
                      <div
                        key={`section-${index}`}
                        ref={(element) => {
                          if (element) sectionRefs.current.set(index, element);
                          else sectionRefs.current.delete(index);
                        }}
                        className="mb-3 mt-7 border-l-2 border-violet-400 pl-3 text-xs font-bold uppercase leading-5 tracking-[0.12em] text-violet-200"
                      >
                        {line.content.replace(/^\[?|\]?:?$/g, "")}
                      </div>
                    ) : (
                      <div
                        key={`lyric-${index}`}
                        className={line.content.trim() === "" ? "h-[1.2em]" : ""}
                      >
                        {line.content || " "}
                      </div>
                    ),
                  )
                ) : (
                  <span className="italic text-white/50">
                    {t("premiumV2.lyricsReader.empty")}
                  </span>
                )}
              </div>
            </div>
          </div>
          
          {/* Subtle gradient overlay at bottom to indicate scrollable content */}
          <div className="absolute inset-x-0 bottom-0 h-16 sm:h-24 bg-gradient-to-t from-[#0A0A0C] to-transparent pointer-events-none z-10" />
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export default LyricsViewerModal;
