import React, { useState, useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { motion, useReducedMotion } from "motion/react";
import { DashboardIcon } from "../icons/DashboardIcon";
import { MusicNoteIcon } from "../icons/MusicNoteIcon";
import { CalendarIcon } from "../icons/CalendarIcon";
import { BookOpenIcon } from "../icons/BookOpenIcon";
import { GlobalCreateAction } from "./GlobalCreateAction";
import "./adaptive-dock.css";

const COMPACT_AFTER_PX = 92;
const SCROLL_DIRECTION_THRESHOLD_PX = 10;
const DOCK_REST_DELAY_MS = 1800;

export const BottomNav: React.FC = () => {
  const location = useLocation();
  const { t } = useTranslation();
  const shouldReduceMotion = useReducedMotion();
  const isContextRoute = /^\/scales\/[^/]+/.test(location.pathname);
  const [isCompact, setIsCompact] = useState(isContextRoute);
  const [isPerformanceActive, setIsPerformanceActive] = useState(false);
  const previousScrollTopRef = useRef(0);

  // Four destinations + the centered Create action keep the mobile dock to five
  // intentional slots. Account remains available through the existing menu/header.
  const navLinks = [
    { id: "dashboard", to: "/", label: t("nav.bottom.dashboard", "Painel"), icon: <DashboardIcon /> },
    { id: "songs", to: "/songs", label: t("nav.bottom.songs", "Músicas"), icon: <MusicNoteIcon /> },
    { id: "scales", to: "/scales", label: t("nav.bottom.scales", "Escalas"), icon: <CalendarIcon /> },
    { id: "library", to: "/library", label: t("nav.bottom.library", "Biblioteca"), icon: <BookOpenIcon /> },
  ];

  const activeIndex = navLinks.findIndex(link =>
    location.pathname === link.to || (link.to !== "/" && location.pathname.startsWith(link.to))
  );
  const previousIndexRef = useRef(activeIndex);
  const [direction, setDirection] = useState(0);

  useEffect(() => {
    if (activeIndex !== previousIndexRef.current) {
      setDirection(activeIndex > previousIndexRef.current ? 1 : -1);
      previousIndexRef.current = activeIndex;
    }
  }, [activeIndex]);

  useEffect(() => {
    // A nested scale is already a focused musical context, so the dock starts in
    // its quiet/compact form instead of competing with the scale workspace.
    setIsCompact(isContextRoute);
    previousScrollTopRef.current = 0;

    const scrollContainer = document.querySelector("main");
    if (!(scrollContainer instanceof HTMLElement)) return;

    let restTimer: ReturnType<typeof setTimeout> | undefined;
    let directionAnchor = scrollContainer.scrollTop;
    previousScrollTopRef.current = directionAnchor;
    const handleScroll = () => {
      const current = Math.max(0, scrollContainer.scrollTop);
      const delta = current - previousScrollTopRef.current;
      if (delta === 0) return;
      if (restTimer !== undefined) clearTimeout(restTimer);

      if (current <= 28) {
        setIsCompact(isContextRoute);
        directionAnchor = current;
      } else if (current >= COMPACT_AFTER_PX && current - directionAnchor > SCROLL_DIRECTION_THRESHOLD_PX) {
        setIsCompact(true);
        directionAnchor = current;
      } else if (current - directionAnchor < -SCROLL_DIRECTION_THRESHOLD_PX) {
        setIsCompact(isContextRoute);
        directionAnchor = current;
      }

      // Accumulate slow scrolling, not only large per-frame deltas. On global
      // pages restore labels once motion stops; focused scales stay compact.
      previousScrollTopRef.current = current;
      if (!isContextRoute) {
        restTimer = setTimeout(() => {
          directionAnchor = Math.max(0, scrollContainer.scrollTop);
          setIsCompact(false);
        }, DOCK_REST_DELAY_MS);
      }
    };

    scrollContainer.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener("scroll", handleScroll);
      if (restTimer !== undefined) clearTimeout(restTimer);
    };
  }, [location.pathname, isContextRoute]);

  // Performance is content-first, so the global dock recedes while the dedicated
  // chord/performance surface is mounted. Do not infer Performance from body scroll
  // locking: regular mobile dialogs (including Create) also lock body overflow and
  // must keep their owning BottomNav mounted for the portal to remain alive.
  useEffect(() => {
    const syncPerformanceState = () => {
      const chordPerformanceOpen = Boolean(
        document.querySelector('[data-testid="close-chords-viewer"]'),
      );
      setIsPerformanceActive(chordPerformanceOpen);
    };

    syncPerformanceState();
    const observer = new MutationObserver(syncPerformanceState);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, []);

  const transition = shouldReduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 500, damping: 42, mass: 0.72 };

  if (isPerformanceActive) return null;

  return (
    <motion.nav
      aria-label={t("nav.bottom.ariaLabel", "Navegação Principal")}
      data-testid="adaptive-bottom-nav"
      data-compact={isCompact ? "true" : "false"}
      data-context={isContextRoute ? "scale" : "global"}
      initial={false}
      animate={{ y: 0, opacity: 1 }}
      transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.18 }}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(10px+env(safe-area-inset-bottom))] z-[100] flex justify-center px-3 md:hidden"
    >
      <motion.div
        className="relative w-full"
        animate={{ maxWidth: isCompact ? 342 : 400 }}
        transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      >
        <motion.div
          data-testid="adaptive-dock-material"
          className="dark ms-black-material ms-adaptive-dock pointer-events-auto relative flex w-full items-center justify-between border p-[4px]"
          animate={{ borderRadius: isCompact ? 22 : 28 }}
          transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.2 }}
        >
          {navLinks.map((link, index) => {
            const isActive = index === activeIndex;
            return (
              <React.Fragment key={link.id}>
                {index === 2 && (
                  <div
                    data-testid="mobile-create-highlight"
                    className="relative flex min-w-[44px] flex-1 justify-center"
                  >
                    <GlobalCreateAction variant="mobile" compact={isCompact} />
                  </div>
                )}
                <NavLink
                  to={link.to}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={link.label}
                  className={`group relative flex min-w-[44px] flex-1 flex-col items-center justify-center overflow-hidden transition-[height,transform] duration-200 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 motion-reduce:transition-none ${
                    isCompact ? "h-[44px] rounded-[19px]" : "h-[50px] rounded-[24px]"
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="bottom-nav-liquid-indicator"
                      aria-hidden="true"
                      className={`absolute inset-0 -z-10 border border-white/[0.105] bg-[linear-gradient(180deg,rgba(255,255,255,0.105),rgba(255,255,255,0.05))] shadow-[inset_0_1px_0_rgba(255,255,255,0.075)] ${
                        isCompact ? "rounded-[19px]" : "rounded-[24px]"
                      }`}
                      transition={transition}
                    >
                      <div className="absolute inset-x-[28%] top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent" />
                      {!shouldReduceMotion && direction !== 0 && (
                        <motion.div
                          initial={{ opacity: 0, x: direction * -16 }}
                          animate={{ opacity: [0, 0.38, 0], x: [direction * -16, direction * 16] }}
                          transition={{ duration: 0.32, ease: "easeInOut" }}
                          className={`pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/[0.08] to-transparent ${
                            isCompact ? "rounded-[19px]" : "rounded-[24px]"
                          }`}
                        />
                      )}
                    </motion.div>
                  )}

                  <div className="relative z-10 flex h-[22px] items-center justify-center">
                    {React.cloneElement(link.icon as React.ReactElement, {
                      className: `h-[20px] w-[20px] transition-colors duration-150 sm:h-[21px] sm:w-[21px] ${
                        isActive ? "text-white" : "text-white/[0.74] group-hover:text-white/[0.9]"
                      }`,
                    })}
                  </div>

                  <span
                    aria-hidden={isCompact ? "true" : undefined}
                    className={`relative z-10 w-full truncate px-1 text-center text-[10px] leading-[12px] transition-[opacity,max-height,margin] duration-180 sm:text-[10.5px] ${
                      isActive ? "font-semibold text-white" : "font-medium text-white/[0.74] group-hover:text-white/[0.9]"
                    } ${isCompact ? "mt-0 max-h-0 opacity-0" : "mt-[2px] max-h-4 opacity-100"}`}
                  >
                    {link.label}
                  </span>
                </NavLink>
              </React.Fragment>
            );
          })}
        </motion.div>
      </motion.div>
    </motion.nav>
  );
};
