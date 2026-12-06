import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, LoaderCircle, RotateCcw } from "lucide-react";
import { useOffline } from "../../contexts/OfflineContext";
import { useEcosystem } from "../../contexts/EcosystemContext";

type PersistentStatus = "offline" | "slow" | "syncing" | "degraded";
type TransientStatus = "saved" | "restored" | "connected";

export const SyncConfidenceLayer: React.FC = () => {
  const { isOffline, syncPending, isSlowConnection } = useOffline();
  const { isDegraded } = useEcosystem();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const persistent: PersistentStatus | null = isDegraded ? "degraded" : isOffline ? "offline" : isSlowConnection ? "slow" : syncPending ? "syncing" : null;
  const previous = useRef<PersistentStatus | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [notice, setNotice] = useState<TransientStatus | null>(null);
  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const showTransient = useCallback((status: TransientStatus, duration: number) => {
    clearTimer();
    setNotice(status);
    timer.current = setTimeout(() => { setNotice(null); timer.current = null; }, duration);
  }, [clearTimer]);

  useEffect(() => {
    const last = previous.current;
    previous.current = persistent;
    if (persistent) { clearTimer(); setNotice(null); }
    else if (last) showTransient(last === "syncing" ? "saved" : "connected", 3000);
  }, [persistent, clearTimer, showTransient]);

  useEffect(() => {
    const restored = () => { if (!persistent) showTransient("restored", 3000); };
    const saved = () => { if (!persistent) showTransient("saved", 2000); };
    window.addEventListener("musicscale:restored", restored);
    window.addEventListener("musicscale:local_save", saved);
    return () => {
      window.removeEventListener("musicscale:restored", restored);
      window.removeEventListener("musicscale:local_save", saved);
    };
  }, [persistent, showTransient]);
  useEffect(() => clearTimer, [clearTimer]);

  const status = persistent ?? notice;
  const warning = status === "offline" || status === "slow" || status === "degraded";
  const Icon = warning ? AlertTriangle : status === "syncing" ? LoaderCircle : status === "restored" ? RotateCcw : Check;
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-testid="sync-confidence-region" className="min-w-0 shrink-0">
      <AnimatePresence initial={false}>
        {status && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.15 }}
            className="flex min-w-0 justify-end px-4 pb-1 sm:px-6 md:px-8"
          >
            <div className="flex min-w-0 max-w-full items-center gap-2 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-[#1c1c21] dark:text-slate-200">
              <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${warning ? "text-amber-500" : status === "syncing" ? "text-indigo-400 motion-safe:animate-spin" : "text-emerald-500"}`} />
              <span className="min-w-0 break-words">{t(`premiumV2.syncStatus.${status}`)}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
