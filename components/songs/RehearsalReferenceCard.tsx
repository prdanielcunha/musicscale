import React, { useState } from 'react';
import { ExternalLink, Film } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRehearsalVideo } from '../../utils/rehearsalVideo';

export const RehearsalReferenceCard: React.FC<{ videoUrl: string }> = ({ videoUrl }) => {
  const { t } = useTranslation();
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const video = getRehearsalVideo(videoUrl);
  if (!video) return null;
  const open = openUrl === video.href;
  return (
    <div className="mb-4 rounded-xl border border-slate-400/30 p-2" onClick={event => event.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {(video.embed || video.nativeVideo) && (
          <button type="button" aria-expanded={open} onClick={() => setOpenUrl(open ? null : video.href)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-semibold text-blue-500">
            <Film size={18} aria-hidden />{t(open ? 'rehearsalClip.close' : 'rehearsalClip.play')}
          </button>
        )}
        <a href={video.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 px-3 text-sm text-blue-500">
          {t('rehearsalClip.external')}<ExternalLink size={15} aria-hidden />
        </a>
      </div>
      {open && video.embed && <iframe src={video.embed} title={t('rehearsalClip.play')} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded-lg bg-black" />}
      {open && video.nativeVideo && <video src={video.href} controls playsInline autoPlay className="aspect-video w-full rounded-lg bg-black" />}
    </div>
  );
}
