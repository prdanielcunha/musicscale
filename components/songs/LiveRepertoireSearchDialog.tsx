import React, { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Song } from '../../types';
import Modal from '../common/Modal';
import { MusicalNote } from '../common/MusicalNote';
import { buildLiveRepertoireIndex, searchLiveRepertoire } from '../../utils/liveRepertoireSearch';
import { getReadableLyrics } from '../../utils/readableLyrics';
import { LiveScaleInsertApiError } from '../../services/liveScaleInsertApi';
import { ChordsRenderer, parseChordsAndLyrics } from './ChordsRenderer';

export type LiveSearchSelection<T extends Song> =
  | { kind: 'scale'; index: number }
  | { kind: 'repertoire'; song: T };

interface Props<T extends Song> {
  key?: React.Key;
  isOpen: boolean;
  organizationId: string;
  library: readonly T[];
  scaleSongs: readonly T[];
  currentIndex: number;
  onClose: () => void;
  onSelect: (selection: LiveSearchSelection<T>) => void;
  previewOutsideScale?: boolean;
  preferredFormat?: 'chords' | 'lyrics';
  onSaveInsertion?: (song: T, placement: 'next' | 'end', idempotencyKey: string) => Promise<{ reconciled: boolean; changed: boolean }>;
  canInsertNext?: boolean;
}

/** Keep the index and the query out of the live reader's idle render path. */
export function LiveRepertoireSearchDialog<T extends Song>(props: Props<T>) {
  if (!props.isOpen || !props.organizationId) return null;
  return <SearchSurface key={props.organizationId} {...props} />;
}

function SearchSurface<T extends Song>({
  organizationId, library, scaleSongs, currentIndex, onClose, onSelect,
  previewOutsideScale = false, preferredFormat = 'chords', onSaveInsertion, canInsertNext = false,
}: Props<T>) {
  const { t } = useTranslation();
  const tr = (key: string, options?: Record<string, string | number>) =>
    t('premiumV2.liveSearch.' + key, options);
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [format, setFormat] = useState<'chords' | 'lyrics'>(preferredFormat);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const requestKeys = useRef(new Map<string, string>());
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const preview = previewId ? library.find(item => item.id === previewId && item.organizationId === organizationId && item.status === 'active') : undefined;
  const previewLyrics = useMemo(() => preview ? getReadableLyrics(preview) : '', [preview]);
  const parsedPreview = useMemo(() => preview ? parseChordsAndLyrics(preview.chords || '', preview.tabs || []) : [], [preview]);
  const showChords = !!preview?.chords?.trim() && (format === 'chords' || !previewLyrics);
  useEffect(() => { if (previewId) backRef.current?.focus(); else inputRef.current?.focus(); }, [previewId]);
  const deferredQuery = useDeferredValue(query);
  const pending = query !== deferredQuery;
  const index = useMemo(
    () => buildLiveRepertoireIndex(organizationId, library, scaleSongs),
    [organizationId, library, scaleSongs],
  );
  const results = useMemo(
    () => searchLiveRepertoire(index, organizationId, deferredQuery),
    [index, organizationId, deferredQuery],
  );
  const save = async (placement: 'next' | 'end') => {
    if (!preview || !onSaveInsertion || savingRef.current || (placement === 'next' && !canInsertNext)) return;
    const scope = JSON.stringify([preview.id, placement, scaleSongs[currentIndex]?.id]);
    let key = requestKeys.current.get(scope);
    if (!key) { key = crypto.randomUUID(); requestKeys.current.set(scope, key); }
    savingRef.current = true;
    setSaving(true);
    setSaveNotice(null);
    try {
      const result = await onSaveInsertion(preview, placement, key);
      if (!mountedRef.current) return;
      setSaveNotice(result.reconciled ? (result.changed ? 'insertSaved' : 'insertAlready') : 'insertRefreshRequired');
      requestKeys.current.delete(scope);
    } catch (error) {
      if (!mountedRef.current) return;
      setSaveNotice(error instanceof LiveScaleInsertApiError && error.status === 403 ? 'insertDenied' :
        error instanceof LiveScaleInsertApiError && error.code === 'ANCHOR_CHANGED' ? 'insertAnchorChanged' : 'insertUnknown');
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };
  const select = (selection: LiveSearchSelection<T>) => {
    if (pending) return;
    if (previewOutsideScale && selection.kind === 'repertoire') {
      setFormat(preferredFormat);
      setSaveNotice(null);
      setPreviewId(selection.song.id);
      return;
    }
    onSelect(selection);
  };

  return (
    <Modal isOpen onClose={() => { if (!savingRef.current) onClose(); }} title={previewId ? tr('temporaryTitle') : tr('title')} maxWidth="max-w-lg" zIndexClass="z-[180]">
      {previewId ? (
        <div className="space-y-4" data-testid="live-repertoire-preview">
          <button ref={backRef} type="button" disabled={saving} onClick={() => { setPreviewId(null); setSaveNotice(null); }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-violet-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300">
            <ChevronLeft size={18} aria-hidden="true" />{tr('backToSearch')}
          </button>
          {preview ? <>
            <div className="space-y-1">
              <h4 className="break-words text-xl font-semibold text-white">{preview.title}</h4>
              <p className="text-sm text-slate-400">{preview.artist}</p>
              <p className="rounded-xl border border-violet-300/15 bg-violet-300/[0.06] p-3 text-xs leading-relaxed text-violet-100">{tr('temporaryHint')}</p>
            </div>
            {preview.chords?.trim() && previewLyrics && (
              <div role="group" aria-label={tr('format')} className="flex gap-1 rounded-xl border border-white/10 p-1">
                {(['chords', 'lyrics'] as const).map(item => (
                  <button key={item} type="button" aria-pressed={format === item} onClick={() => setFormat(item)}
                    className="min-h-11 flex-1 rounded-lg text-sm font-semibold text-slate-300 hover:bg-white/10 aria-pressed:bg-violet-400/15 aria-pressed:text-white focus-visible:outline-2 focus-visible:outline-violet-300">{tr(item)}</button>
                ))}
              </div>
            )}
            {showChords ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">{tr('storedChart')}</p>
                <ChordsRenderer parsedContent={parsedPreview} transpose={0} activeChordsColor="#fbbf24" activeLyricsColor="#f8fafc" className="text-base leading-relaxed" />
              </div>
            ) : <div className="whitespace-pre-wrap break-words text-base leading-relaxed text-slate-100">{previewLyrics || tr('noContent')}</div>}
            {onSaveInsertion && (
              <div className="space-y-2 rounded-[18px] border border-white/10 bg-white/[0.035] p-3">
                <p className="text-xs text-slate-300">{tr('insertHint')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {canInsertNext && <button type="button" disabled={saving || scaleSongs.some(item => item.id === preview.id)}
                    onClick={() => void save('next')} className="min-h-11 rounded-xl bg-violet-500/20 px-3 text-xs font-semibold text-violet-100 hover:bg-violet-500/30 disabled:opacity-40">{tr('insertNext')}</button>}
                  <button type="button" disabled={saving || scaleSongs.some(item => item.id === preview.id)}
                    onClick={() => void save('end')} className="min-h-11 rounded-xl border border-white/10 px-3 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-40">{tr('insertEnd')}</button>
                </div>
                {saving && <p role="status" className="text-xs text-slate-300">{tr('insertSaving')}</p>}
                {saveNotice && <p role={['insertDenied','insertAnchorChanged','insertUnknown'].includes(saveNotice) ? 'alert' : 'status'} className="text-xs leading-relaxed text-slate-200">{tr(saveNotice)}</p>}
              </div>
            )}
          </> : <p role="status" className="text-sm text-slate-400">{tr('unavailable')}</p>}
          <button type="button" disabled={saving} onClick={onClose} className="min-h-11 w-full rounded-xl bg-violet-400/15 px-3 text-sm font-semibold text-violet-100 hover:bg-violet-400/25 focus-visible:outline-2 focus-visible:outline-violet-300">{tr('returnToReader')}</button>
        </div>
      ) : <div className="space-y-4" data-testid="live-repertoire-search">
        <label htmlFor={inputId} className="sr-only">{tr('input')}</label>
        <div className="flex items-center gap-3 rounded-[18px] border border-violet-300/20 bg-white/[0.045] px-3 focus-within:border-violet-300/60 focus-within:ring-2 focus-within:ring-violet-400/15">
          <Search size={19} className="shrink-0 text-violet-300" aria-hidden="true" />
          <input ref={inputRef} id={inputId} type="search" value={query} maxLength={120}
            autoComplete="off" spellCheck={false} enterKeyHint="search"
            onChange={event => setQuery(event.target.value)}
            placeholder={tr('placeholder')}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label={tr('clear')}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300"><X size={17} aria-hidden="true" /></button>}
        </div>
        <p className="text-xs leading-relaxed text-slate-400">{tr('hint')}</p>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{tr(query.trim() ? 'matches' : 'setlist')}</h4>
          <span role="status" className="text-xs tabular-nums text-slate-400">{pending ? tr('searching') : tr('shown', { count: results.length })}</span>
        </div>
        <div aria-busy={pending} className="divide-y divide-white/[0.06] rounded-[20px] border border-white/[0.08] bg-white/[0.025]">
          {results.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-400">{tr(query.trim() ? 'empty' : 'start')}</p>}
          {results.map(result => {
            const song = result.song;
            const availability = [
              result.hasLocalChords ? tr('chords') : result.hasExternalChords ? tr('external') : '',
              result.hasReadableLyrics ? tr('lyrics') : '',
            ].filter(Boolean).join(' · ') || tr('noContent');
            return (
              <div key={song.id} className="space-y-2 px-3 py-3 sm:px-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold leading-snug text-white">{song.title}</p>
                    <p className="mt-1 break-words text-xs text-slate-400">{song.artist}</p>
                    <p className="mt-1 text-xs text-slate-400">{availability}</p>
                  </div>
                  {result.key && <span className="shrink-0 rounded-xl bg-violet-400/10 px-3 py-2 text-sm font-semibold text-violet-200"><MusicalNote value={result.key} /></span>}
                </div>
                {result.occurrences.length ? (
                  <div className="flex flex-wrap gap-2">
                    {result.occurrences.map(occurrence => (
                      <button key={occurrence.index} type="button" disabled={pending}
                        aria-current={occurrence.index === currentIndex ? 'step' : undefined}
                        aria-label={tr('goTo', { title: song.title, position: occurrence.index + 1 })}
                        onClick={() => select({ kind: 'scale', index: occurrence.index })}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 text-xs font-semibold text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 aria-[current=step]:border-violet-300/35 aria-[current=step]:bg-violet-400/15 disabled:opacity-50">
                        <span>{tr('position', { position: occurrence.index + 1 })}</span>
                        {occurrence.key && <MusicalNote value={occurrence.key} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button type="button" disabled={pending || !(result.hasLocalChords || result.hasReadableLyrics)}
                    aria-label={tr('openNamed', { title: song.title })}
                    onClick={() => select({ kind: 'repertoire', song })}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-violet-400/10 px-3 text-xs font-semibold text-violet-100 hover:bg-violet-400/20 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">
                    <span>{tr('open')}</span><ArrowUpRight size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>}
    </Modal>
  );
}
