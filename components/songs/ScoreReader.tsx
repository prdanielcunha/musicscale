import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import Modal from '../common/Modal';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Warm only on explicit offline preparation; require evidence of persistent runtime cache. */
export async function prepareScoreReaderOffline():Promise<boolean> {
  if(typeof caches==='undefined'||!navigator.serviceWorker?.controller)return false;
  const worker=await fetch(workerUrl);
  if(!worker.ok)return false;
  await worker.arrayBuffer();
  const [moduleCached,workerCached]=await Promise.all([caches.match(import.meta.url),caches.match(workerUrl)]);
  return !!moduleCached&&!!workerCached;
}

export default function ScoreReader({bytes, name, close}: {bytes: Blob; name: string; close: () => void}) {
  const { t } = useTranslation();
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;
    setPdf(undefined);
    setPage(1);
    setError(false);
    setRendered(false);
    (async () => {
      const data = await bytes.arrayBuffer();
      if (!active) return;
      task = getDocument({ data, isEvalSupported: false, useSystemFonts: true });
      const loaded = await task.promise;
      if (active) setPdf(loaded);
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; void task?.destroy(); };
  }, [bytes]);

  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !width || !canvas.current) return;
    let active = true;
    let rendering: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    setRendered(false);
    setError(false);
    pdf.getPage(page).then(p => {
      if (!active || !canvas.current) return;
      const viewport = p.getViewport({ scale: width * zoom / p.getViewport({scale: 1}).width });
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8000000 / (viewport.width * viewport.height)));
      const el = canvas.current;
      el.width = Math.max(1, Math.floor(viewport.width * ratio));
      el.height = Math.max(1, Math.floor(viewport.height * ratio));
      el.style.width = viewport.width + 'px';
      el.style.height = viewport.height + 'px';
      rendering = p.render({canvas: el, viewport, transform: [ratio, 0, 0, ratio, 0, 0]});
      return rendering.promise.then(() => { if (active) setRendered(true); });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; rendering?.cancel(); };
  }, [pdf, page, width, zoom]);

  return <Modal isOpen fullHeight noPadding onClose={close} title={name} maxWidth="max-w-6xl" zIndexClass="z-[270]">
    <div className="flex h-full min-h-0 min-w-0 flex-col" data-testid="pdf-score-reader">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#15151d] px-3 py-2 text-white sm:px-5">
        <nav className="flex min-w-0 items-center gap-2" aria-label={t('materials.page', {page})}>
          <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-xl text-white transition-colors hover:bg-white/10 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-violet-300 motion-reduce:transition-none" aria-label={t('materials.previous')} disabled={!pdf || page === 1} onClick={() => { setPage(p => Math.max(1, p - 1)); if (host.current) host.current.scrollTop = 0; }}>‹</button>
          <span aria-live="polite" className="min-w-[3.5rem] text-center text-sm font-semibold tabular-nums">{page} / {pdf?.numPages ?? '…'}</span>
          <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-xl text-white transition-colors hover:bg-white/10 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-violet-300 motion-reduce:transition-none" aria-label={t('materials.next')} disabled={!pdf || page >= pdf.numPages} onClick={() => { setPage(p => Math.min(pdf?.numPages ?? p, p + 1)); if (host.current) host.current.scrollTop = 0; }}>›</button>
        </nav>
        <select className="min-h-11 min-w-0 max-w-full rounded-xl border border-white/10 bg-[#20202a] px-3 text-sm text-white focus-visible:outline-2 focus-visible:outline-violet-300" aria-label={t('materials.zoom')} value={zoom} onChange={e => setZoom(Number(e.target.value))}>
          <option value={1}>{t('materials.fit')}</option><option value={1.5}>150%</option><option value={2}>200%</option>
        </select>
      </div>
      {error ? <p role="alert" className="px-4 py-3 text-sm text-slate-300">{t('materials.invalidPdf')}</p> :
        !rendered && <p role="status" className="px-4 py-3 text-sm text-slate-300">{t('materials.working')}</p>}
      <div ref={host} data-testid="score-reader-scroll" tabIndex={0} role="region" aria-label={name} aria-busy={!error && !rendered} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-[#0d0d12] pb-[env(safe-area-inset-bottom)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-300">
        <canvas ref={canvas} aria-label={t('materials.page', {page})} className="block bg-white" style={{visibility: rendered && !error ? 'visible' : 'hidden'}} />
      </div>
    </div>
  </Modal>;
}
