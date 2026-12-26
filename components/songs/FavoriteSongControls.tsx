import React from 'react';
import { Heart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PopulatedSong } from '../../types';
import { useSongFavorites } from '../../hooks/useSongFavorites';

export function FavoriteSongButton({ song }: { song: PopulatedSong }) {
  const { t } = useTranslation();
  const { ids, enabled, organizationId, toggle } = useSongFavorites();
  if (!enabled || song.organizationId !== organizationId) return null;
  const active = ids.has(song.id);
  const label = t(active ? 'songFavorites.remove' : 'songFavorites.add');
  return <button type="button" aria-pressed={active} aria-label={label + ': ' + song.title} title={label}
    data-testid={'favorite-song-' + song.id}
    className={'grid size-11 shrink-0 place-items-center rounded-full border focus-visible:outline-2 focus-visible:outline-indigo-400 ' +
      (active ? 'border-rose-400/30 bg-rose-500/10 text-rose-500' : 'border-slate-400/20 text-slate-500 dark:text-slate-300 hover:bg-slate-500/10')}
    onClick={event => { event.preventDefault(); event.stopPropagation(); toggle(song.id); }}>
    <Heart size={19} fill={active ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>;
}
export function FavoriteSongsFilter({ active, onChange }: {active: boolean; onChange: (value: boolean) => void}) {
  const { t } = useTranslation();
  const { enabled } = useSongFavorites();
  if (!enabled) return null;
  return <div className="flex flex-wrap items-center gap-2" aria-label={t('songFavorites.device')}>
    <button type="button" aria-pressed={!active} onClick={() => onChange(false)}
      className={'min-h-11 rounded-full px-4 text-sm font-semibold border border-slate-400/20 focus-visible:outline-2 focus-visible:outline-indigo-400 ' + (!active ? 'bg-primary/15 text-primary' : 'text-slate-500 dark:text-slate-300')}>{t('songFavorites.all')}</button>
    <button type="button" aria-pressed={active} onClick={() => onChange(true)} data-testid="favorite-songs-filter"
      className={'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold border border-slate-400/20 focus-visible:outline-2 focus-visible:outline-indigo-400 ' + (active ? 'bg-rose-500/10 text-rose-500' : 'text-slate-500 dark:text-slate-300')}>
      <Heart size={17} fill={active ? 'currentColor' : 'none'} aria-hidden="true" />{t('songFavorites.title')}
    </button>
    <span className="text-xs text-slate-500 dark:text-slate-400">{t('songFavorites.device')}</span>
  </div>;
}
