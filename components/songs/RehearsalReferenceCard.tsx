import React, { useId, useState } from "react";
import { ExternalLink, Play, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getRehearsalVideo } from "../../utils/rehearsalVideo";

export const RehearsalReferenceCard: React.FC<{ videoUrl: string }> = ({ videoUrl }) => {
  const { t } = useTranslation();
  const playerId = useId();
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const video = getRehearsalVideo(videoUrl);
  if (!video) return null;

  const open = openUrl === video.href;
  const canPlay = video.embed || video.nativeVideo;
  const actionClass = "inline-flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left focus-visible:outline-2 focus-visible:outline-violet-300";
  const actionLabel = open ? t("rehearsalClip.close") : t("rehearsalClip.play");

  return (
    <div className="mb-4 overflow-hidden rounded-2xl border border-[#39354f] bg-[#1a1825] font-sans text-white"
      onClick={event => event.stopPropagation()}>
      <div className="flex items-center gap-1 p-1 pr-2">
        {canPlay ? (
          <button type="button" aria-expanded={open} aria-controls={playerId} aria-label={actionLabel}
            onClick={() => setOpenUrl(open ? null : video.href)}
            className={`${actionClass} transition-colors hover:bg-white/[0.05]`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#c4b5fd] to-[#818cf8] text-[#16112c]">
              {open ? <X size={19} aria-hidden /> : <Play size={17} fill="currentColor" aria-hidden />}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight">{actionLabel}</span>
              <span className="mt-1 block truncate text-xs text-slate-300">
                {video.embed ? "YouTube" : t("rehearsalClip.video")}
              </span>
            </span>
          </button>
        ) : (
          <a href={video.href} target="_blank" rel="noopener noreferrer" className={`${actionClass} min-h-14 px-3 text-sm font-semibold text-violet-200 hover:bg-white/5`}>
            <ExternalLink size={17} aria-hidden />{t("rehearsalClip.external")}
          </a>
        )}
        {canPlay && (
          <a href={video.href} target="_blank" rel="noopener noreferrer"
            aria-label={t("rehearsalClip.external")} title={t("rehearsalClip.external")}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-violet-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300">
            <ExternalLink size={17} aria-hidden />
          </a>
        )}
      </div>
      <div id={playerId} hidden={!open} className="border-t border-[#39354f] bg-black">
        {open && video.embed && <iframe src={video.embed} title={t("rehearsalClip.play")} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="mx-auto block aspect-video w-full max-w-[min(75svh,100%)]" />}
        {open && video.nativeVideo && <video src={video.href} controls playsInline autoPlay className="mx-auto block aspect-video w-full max-w-[min(75svh,100%)]" />}
      </div>
    </div>
  );
};
