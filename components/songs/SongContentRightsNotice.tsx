import { useTranslation } from 'react-i18next';
import { ShieldCheck } from 'lucide-react';

/** Informational only: never gates saving and is not proof of licensing. */
export default function SongContentRightsNotice() {
  const { t } = useTranslation();
  return (
    <div className="flex w-full items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300" data-testid="song-content-rights-notice">
      <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
      <p className="min-w-0 text-xs leading-relaxed">{t('songs.contentRightsNotice')}</p>
    </div>
  );
}
