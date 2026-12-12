import React, { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, Minus, Plus, Play, Pause, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Song } from '../../types';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { MusicalNote } from '../common/MusicalNote';
import { buildLiveRepertoireIndex, searchLiveRepertoire } from '../../utils/liveRepertoireSearch';
import { getReadableLyrics } from '../../utils/readableLyrics';
import { LiveScaleInsertApiError } from '../../services/liveScaleInsertApi';
import { ChordsRenderer, parseChordsAndLyrics } from './ChordsRenderer';
import { prepareTemporaryLiveChart } from '../../utils/temporaryLiveChart';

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
  const [shift, setShift] = useState(0);
  const [fontSize, setFontSize] = useState(20);
  const [autoScroll, setAutoScroll] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(24);
  const previewScrollRef = useRef<HTMLDivElement>(null);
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
  const chart = useMemo(() => preview ? prepareTemporaryLiveChart(preview, shift) : null, [preview, shift]);
  const parsedPreview = useMemo(() => preview && chart ? parseChordsAndLyrics(chart.chords, preview.tabs || []) : [], [preview, chart]);
  const showChords = !!preview?.chords?.trim() && (format === 'chords' || !previewLyrics);
  useEffect(() => { if (previewId) backRef.current?.focus(); else inputRef.current?.focus(); }, [previewId]);
  useEffect(() => {
    if (!previewId || !preview || !autoScroll || saving) return;
    const container = previewScrollRef.current;
    if (!container) return;
    let frame = 0, last: number | null = null, position = container.scrollTop;
    const stop = () => setAutoScroll(false);
    const visibility = () => { if (document.hidden) stop(); };
    const step = (now: number) => {
      if (document.hidden || !container.isConnected) { stop(); return; }
      const max = Math.max(0, container.scrollHeight - container.clientHeight);
      if (last !== null) position = Math.min(max, position + Math.min(48, Math.max(0, now - last)) * scrollSpeed / 1000);
      container.scrollTop = position;
      if (position >= max) { stop(); return; }
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    document.addEventListener('visibilitychange', visibility);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', visibility); };
  }, [previewId, preview, autoScroll, scrollSpeed, saving]);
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
    setAutoScroll(false);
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
      setShift(0);
      setAutoScroll(false);
      setSaveNotice(null);
      setPreviewId(selection.song.id);
      return;
    }
    onSelect(selection);
  };

  return (
    <Modal isOpen onClose={() => { if (!savingRef.current) onClose(); }} title={previewId ? tr('temporaryTitle') : tr('title')} maxWidth={previewId ? "max-w-4xl" : "max-w-lg"} fullHeight={!!previewId} noPadding={!!previewId} zIndexClass="z-[180]">
      {previewId ? (
        <div className="flex h-full min-h-0 flex-col" data-testid="live-repertoire-preview">
          <div className="shrink-0 space-y-2 border-b border-white/[0.06] px-3 pb-2 pt-2 sm:px-6 sm:pb-3">
            <div className="flex items-start gap-2 sm:block">
              <button ref={backRef} type="button" disabled={saving} onClick={() => { setAutoScroll(false); setPreviewId(null); setSaveNotice(null); }}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-violet-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 sm:px-3">
                <ChevronLeft size={18} aria-hidden="true" /><span className="sr-only sm:not-sr-only">{tr('backToSearch')}</span>
              </button>
              {preview && <div className="min-w-0 flex-1 sm:mt-1">
                <h4 className="break-words text-base font-semibold leading-snug text-white sm:text-xl">{preview.title}</h4>
                <p className="text-xs text-slate-400 sm:text-sm">{preview.artist}</p>
              </div>}
            </div>
            {preview ? <>
              <p className="text-xs leading-snug text-slate-400">{tr('temporaryHint')}</p>
            {preview.chords?.trim() && previewLyrics && (
              <div role="group" aria-label={tr('format')} className="flex gap-1 rounded-xl border border-white/10 p-1">
                {(['chords', 'lyrics'] as const).map(item => (
                  <button key={item} type="button" aria-pressed={format === item} onClick={() => { setAutoScroll(false); setFormat(item); }}
                    className="min-h-11 flex-1 rounded-lg text-sm font-semibold text-slate-300 hover:bg-white/10 aria-pressed:bg-violet-400/15 aria-pressed:text-white focus-visible:outline-2 focus-visible:outline-violet-300">{tr(item)}</button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
              {showChords && chart?.key && <div role="group" aria-label={tr('temporaryKey')} className="flex items-center rounded-xl border border-white/10">
                <button type="button" aria-label={tr('lowerKey')} disabled={!chart.canTranspose || shift <= -12 || saving} onClick={() => setShift(value => value - 1)}
                  className="grid size-11 place-items-center text-slate-300 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"><Minus size={16} /></button>
                <span data-testid="live-preview-key" aria-live="polite" className="min-w-6 text-center text-sm sm:min-w-10 font-semibold text-violet-200"><MusicalNote value={chart.key} /></span>
                <button type="button" aria-label={tr('raiseKey')} disabled={!chart.canTranspose || shift >= 12 || saving} onClick={() => setShift(value => value + 1)}
                  className="grid size-11 place-items-center text-slate-300 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"><Plus size={16} /></button>
              </div>}
              <div role="group" aria-label={tr('textSize')} className="flex items-center rounded-xl border border-white/10">
                <button type="button" aria-label={tr('smallerText')} disabled={fontSize <= 14} onClick={() => setFontSize(value => Math.max(14, value - 2))}
                  className="grid size-11 place-items-center text-slate-300 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"><Minus size={15} /></button>
                <span className="min-w-6 text-center text-sm sm:min-w-10 tabular-nums text-slate-200" aria-live="polite">{fontSize}</span>
                <button type="button" aria-label={tr('largerText')} disabled={fontSize >= 44} onClick={() => setFontSize(value => Math.min(44, value + 2))}
                  className="grid size-11 place-items-center text-slate-300 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300"><Plus size={15} /></button>
              </div>
              <button type="button" aria-pressed={autoScroll} aria-label={tr(autoScroll ? 'pauseScroll' : 'startScroll')} disabled={saving}
                onClick={() => setAutoScroll(value => !value)} className="premium-interactive grid size-11 place-items-center rounded-xl border border-violet-300/20 bg-violet-300/10 text-violet-100 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-violet-300">
                {autoScroll ? <Pause size={18} /> : <Play size={18} />}
              </button>
            </div>
            {autoScroll && <label className="flex items-center gap-3 text-xs text-slate-400">{tr('scrollSpeed')}
              <input type="range" min={12} max={60} step={12} value={scrollSpeed} onChange={event => setScrollSpeed(Number(event.target.value))}
                className="min-w-0 flex-1 accent-violet-400" />
            </label>}
          </> : <p role="status" className="text-sm text-slate-400">{tr('unavailable')}</p>}
          </div>
          <div ref={previewScrollRef} data-testid="live-preview-scroll" onPointerDown={() => setAutoScroll(false)} onWheel={() => setAutoScroll(false)}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-2 sm:px-6 sm:py-6">
            {preview && (showChords ? (
              <div className="mx-auto max-w-3xl space-y-1 sm:space-y-3">
                <p className="sr-only text-xs text-slate-400 sm:not-sr-only">{tr(chart?.canTranspose ? 'localChart' : 'storedChart')}</p>
                <ChordsRenderer parsedContent={parsedPreview} transpose={chart?.shifted ? shift : 0} baseKey={chart?.baseKey} performanceKey={chart?.key}
                  activeChordsColor="#fbbf24" activeLyricsColor="#f8fafc" className="leading-relaxed" style={{ fontSize }} />
              </div>
            ) : <div className="mx-auto max-w-3xl whitespace-pre-wrap break-words font-semibold leading-relaxed text-slate-100" style={{ fontSize }}>{previewLyrics || tr('noContent')}</div>)}
          </div>
          <div className="shrink-0 space-y-1.5 border-t border-white/[0.07] bg-[#121218] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-3">
            {preview && onSaveInsertion && (
              <div className="space-y-2">
                <p className="text-xs text-slate-300">{tr('insertHint')}</p>
                <div className={canInsertNext ? "grid grid-cols-2 gap-2" : "grid"}>
                  {canInsertNext && <Button type="button" disabled={saving || scaleSongs.some(item => item.id === preview.id)}
                    onClick={() => void save('next')} className="min-w-0 whitespace-normal! px-2! text-center">{tr('insertNext')}</Button>}
                  <Button type="button" variant={canInsertNext ? 'secondary' : 'primary'} disabled={saving || scaleSongs.some(item => item.id === preview.id)}
                    onClick={() => void save('end')} className="min-w-0 whitespace-normal! px-2! text-center">{tr('insertEnd')}</Button>
                </div>
                {saving && <p role="status" className="text-xs text-slate-300">{tr('insertSaving')}</p>}
                {saveNotice && <p role={['insertDenied','insertAnchorChanged','insertUnknown'].includes(saveNotice) ? 'alert' : 'status'} className="text-xs leading-relaxed text-slate-200">{tr(saveNotice)}</p>}
              </div>
            )}
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose} className="w-full whitespace-normal">{tr('returnToReader')}</Button>
          </div>
        </div>
      ) : <div className="space-y-4" data-testid="live-repertoire-search">
        <label htmlFor={inputId} className="sr-only">{tr('input')}</label>
        <div className="flex items-center gap-3 rounded-[18px] border border-violet-300/20 bg-white/[0.045] px-3 focus-within:border-violet-300/60 focus-within:ring-2 focus-within:ring-violet-400/15">
          <Search size={19} className="shrink-0 text-violet-300" aria-hidden="true" />
          <input ref={inputRef} id={inputId} type="search" value={query} maxLength={120}
            autoComplete="off" spellCheck={false} enterKeyHint="search"
            onChange={event => setQuery(event.target.value)}
            placeholder={tr('placeholder')}
            style={{ background: 'transparent', boxShadow: 'none', borderColor: 'transparent' }}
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
            const note = result.key && <span className="grid min-h-10 min-w-10 shrink-0 place-items-center rounded-[13px] border border-indigo-400/15 bg-indigo-400/[0.08] px-2 text-sm font-semibold tabular-nums text-indigo-200"><MusicalNote value={result.key} /></span>;
            const identity = <span className="min-w-0 flex-1 text-left">
              <span className="block break-words text-[15px] font-semibold leading-snug tracking-[-0.015em] text-white">{song.title}</span>
              <span className="mt-1 block break-words text-xs text-slate-400">{song.artist}</span>
              <span className="mt-1.5 block text-[11px] leading-relaxed text-slate-400">{availability}</span>
            </span>;
            if (!result.occurrences.length) return (
              <button key={song.id} type="button" disabled={pending || !(result.hasLocalChords || result.hasReadableLyrics)}
                aria-label={tr('openNamed', { title: song.title })}
                onClick={() => select({ kind: 'repertoire', song })}
                className="premium-interactive flex min-h-[76px] w-full items-center gap-3 rounded-[16px] px-3 py-3 text-left hover:bg-white/[0.045] focus-visible:outline-2 focus-visible:outline-indigo-300 disabled:opacity-40 sm:px-4">
                {identity}{note}<ArrowUpRight size={17} className="shrink-0 text-slate-400" aria-hidden="true" />
              </button>
            );
            return (
              <div key={song.id} className="space-y-2.5 px-3 py-3 sm:px-4">
                <div className="flex min-w-0 items-center justify-between gap-3">{identity}{note}</div>
                {(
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
                )}
              </div>
            );
          })}
        </div>
      </div>}
    </Modal>
  );
}
