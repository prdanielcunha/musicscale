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
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;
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
      return rendering.promise;
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; rendering?.cancel(); };
  }, [pdf, page, width, zoom]);

  return <Modal isOpen fullHeight onClose={close} title={name} maxWidth="max-w-6xl" zIndexClass="z-[270]">
    <nav className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-slate-900 p-2 text-white">
      <button type="button" className="min-h-11 px-3" aria-label={t('materials.previous')} disabled={page === 1} onClick={() => setPage(page - 1)}>‹</button>
      <span aria-live="polite">{page} / {pdf?.numPages ?? '…'}</span>
      <button type="button" className="min-h-11 px-3" aria-label={t('materials.next')} disabled={!pdf || page >= pdf.numPages} onClick={() => setPage(page + 1)}>›</button>
      <select className="bg-slate-900" aria-label={t('materials.zoom')} value={zoom} onChange={e => setZoom(Number(e.target.value))}>
        <option value={1}>{t('materials.fit')}</option><option value={1.5}>150%</option><option value={2}>200%</option>
      </select>
    </nav>
    {error && <p role="alert">{t('materials.invalidPdf')}</p>}
    <div ref={host} className="min-w-0 overflow-auto"><canvas ref={canvas} aria-label={t('materials.page', {page})} /></div>
  </Modal>;
}
