import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PopulatedSong } from "../../types";
import { RepertoireMetricsView } from "./RepertoireMetricsView";

const views = [
  { path: "/songs", label: "nav.songs" },
  { path: "/chords", label: "songs.chords" },
  { path: "/lyrics", label: "songs.lyrics" },
];

export function RepertoireViews() {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("nav.repertoire")} className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-white/[0.035] p-1 sm:w-fit">
      {views.map(({ path, label }) => (
        <NavLink
          key={path}
          to={path}
          end
          className={({ isActive }) =>
            `inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-indigo-300 sm:flex-none ${isActive ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"}`
          }
        >
          {t(label)}
        </NavLink>
      ))}
    </nav>
  );
}

export function RepertoireSummary({ songs, mode }: {
  songs: PopulatedSong[];
  mode: "repertoire" | "chords" | "lyrics";
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <details className="rounded-2xl border border-white/10 bg-white/[0.035] px-4" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
        {t("songs.repertoire_summary")}
        <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} aria-hidden="true" />
      </summary>
      {open && <div className="pb-4"><RepertoireMetricsView songs={songs} mode={mode} /></div>}
    </details>
  );
}
