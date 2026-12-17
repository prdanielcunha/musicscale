import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, RefreshCw, ShieldCheck, ChevronDown, GitCompareArrows } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

type Row = { id: string; organizationId: string; songId: string; title: string; artist: string;
  kind: string; status: string; proposalRevision: number; baseGlobalRevision: number | null;
  changedFields: string[]; updatedAt: number | null };
type Page = { proposals: Row[]; nextCursor: string | null; hasMore: boolean; publicationEnabled: boolean; canReject: boolean };
type Preview = { changedFields: string[]; before: Record<string, unknown>; after: Record<string, unknown>; reviewDigest: string; targetDigest: string };
const states = ['awaiting_authorization','authorized','target_unavailable','approved','rejected','withdrawn','no_changes'];
const bases = ['license','public_domain','owned_work','rights_holder_permission'];

export function LibraryRevisionQueue() {
  const { t, i18n } = useTranslation();
  const { user, isCurationAdmin } = useAuth();
  const [status, setStatus] = useState('awaiting_authorization');
  const [rows, setRows] = useState<Row[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [publicationEnabled, setPublicationEnabled] = useState(false);
  const [canReject, setCanReject] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Row | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [basis, setBasis] = useState('license');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [expiry, setExpiry] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const sequence = useRef(0);
  const locale = i18n.resolvedLanguage || i18n.language || 'pt-BR';
  const tr = (key: string, options?: Record<string, string | number>): string => String(t('curation.revisions.' + key, options));
  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    const token = await user?.getIdToken();
    if (!token) throw new Error('FORBIDDEN');
    const response = await fetch(path, { ...init, cache: 'no-store', headers: {
      Authorization: 'Bearer ' + token, ...(init.body ? {'Content-Type':'application/json'} : {})
    } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'REVISION_REVIEW_FAILED');
    return data;
  }, [user]);
  const load = useCallback(async (after: string | null = null) => {
    if (!isCurationAdmin || !user) return;
    const seq = ++sequence.current;
    setLoading(true); setError('');
    try {
      const data = await request('/api/curation/revision-proposals?limit=20&status=' + encodeURIComponent(status)
        + (after ? '&after=' + encodeURIComponent(after) : '')) as Page;
      if (seq !== sequence.current) return;
      setRows(old => after ? [...old, ...data.proposals.filter(r => !old.some(o => o.id === r.id))] : data.proposals);
      setCursor(data.nextCursor); setHasMore(data.hasMore);
      setPublicationEnabled(data.publicationEnabled); setCanReject(data.canReject);
    } catch (e: any) { if (seq === sequence.current) setError(e.message); }
    finally { if (seq === sequence.current) setLoading(false); }
  }, [isCurationAdmin, user, status, request]);
  useEffect(() => {
    setRows([]); setCursor(null); setHasMore(false); setSelected(null); setPreview(null);
    setNotice(''); void load();
    return () => { sequence.current++; };
  }, [load]);
  const open = (row: Row) => {
    setSelected(row); setPreview(null); setEvidenceRef(''); setExpiry('');
    setBasis('license'); setConfirmed(false); setError(''); setNotice('');
  };
  const endpoint = (row: Row, action: string) => '/api/curation/revision-proposals/' + encodeURIComponent(row.id) + '/' + action;
  const execute = async (row: Row, action: string) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (action === 'preview') {
        setPreview(await request(endpoint(row, action) + '?revision=' + row.proposalRevision));
      } else {
        let body: Record<string, unknown> = { proposalRevision: row.proposalRevision };
        if (action === 'authorize') {
          if (!confirmed || !evidenceRef.trim()) return;
          const validUntil = expiry ? Date.parse(expiry + 'T23:59:59Z') : null;
          body = { ...body, basis, evidenceRef: evidenceRef.trim(), validUntil };
        }
        if (action === 'approve') {
          if (!preview || !window.confirm(tr('confirmApprove'))) return;
          body = { ...body, reviewDigest: preview.reviewDigest, targetDigest: preview.targetDigest };
        }
        if (action === 'reject' && !window.confirm(tr('confirmReject'))) return;
        await request(endpoint(row, action), { method:'POST', body:JSON.stringify(body) });
        setSelected(null); setPreview(null); setEvidenceRef(''); setConfirmed(false);
        setNotice(tr(action === 'authorize' ? 'authorizedNotice' : action === 'approve' ? 'approvedNotice' : action === 'reconcile' ? 'reconciledNotice' : 'rejectedNotice'));
        await load();
      }
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  if (!isCurationAdmin) return null;
  const errorMessage = error ? tr('errors.' + error, { defaultValue: tr('errors.generic') }) : '';
  const button = 'min-h-11 rounded-xl px-4 py-2 text-sm font-semibold border border-slate-200 dark:border-white/10 disabled:opacity-40';
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#1A1A1A] p-4 sm:p-6" aria-label={tr('title')} data-testid="library-revision-queue">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="rounded-xl bg-primary/10 p-3 text-primary"><History size={22} aria-hidden="true" /></div>
          <div><h2 className="font-bold text-lg text-slate-900 dark:text-white">{tr('title')}</h2>
            <p className="text-sm text-slate-500">{tr('subtitle')}</p></div>
        </div>
        <button type="button" className={button + ' inline-flex items-center gap-2'} disabled={loading || busy} onClick={() => void load()}>
          <RefreshCw size={16} aria-hidden="true" />{tr('refresh')}
        </button>
      </div>
      {!publicationEnabled && <div className="flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-white/5 p-3 text-sm text-slate-600 dark:text-slate-300">
        <ShieldCheck className="shrink-0 mt-0.5" size={18} aria-hidden="true" />{tr('policyPending')}
      </div>}
      <label className="block text-sm font-medium">{tr('filter')}
        <span className="relative block mt-1"><select className="w-full sm:w-auto min-h-11 appearance-none rounded-xl border border-slate-200 dark:border-white/10 bg-transparent pl-3 pr-10" value={status} disabled={busy}
          onChange={e => setStatus(e.target.value)}>{states.map(s => <option key={s} value={s}>{tr('status.' + s)}</option>)}</select>
          <ChevronDown size={16} className="pointer-events-none absolute top-3.5 right-3 sm:hidden" aria-hidden="true" /></span>
      </label>
      {errorMessage && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>}
      {notice && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
      {loading && <p role="status" className="text-sm text-slate-500">{tr('loading')}</p>}
      {!loading && !rows.length && <div className="py-12 text-center text-sm text-slate-500">{tr('empty')}</div>}
      <ul className="divide-y divide-slate-100 dark:divide-white/10">
        {rows.map(row => <li key={row.id} className="py-4 flex flex-col sm:flex-row sm:items-start gap-3">
          <div className="flex-1 min-w-0 space-y-1">
            <p className="font-semibold break-words">{row.title || tr('pendingCandidate')}</p>
            {row.artist && <p className="text-sm text-slate-500">{row.artist}</p>}
            <p className="text-xs text-slate-500 break-all">{tr('organization')}: {row.organizationId} · {tr('source')}: {row.songId}</p>
            <p className="text-xs text-slate-500">{tr('proposalRevision', { revision: row.proposalRevision })}{row.baseGlobalRevision ? ' · ' + tr('baseRevision', { revision: row.baseGlobalRevision }) : ''}{row.updatedAt ? ' · ' + new Date(row.updatedAt).toLocaleString(locale) : ''}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">{row.changedFields.map(f => <span key={f} className="rounded-md bg-slate-100 dark:bg-white/5 px-2 py-1 text-xs">{tr('fields.' + f)}</span>)}</div>
          </div>
          <div className="flex flex-wrap sm:justify-end items-center gap-2">
            <span className="text-xs text-slate-500">{tr('status.' + row.status)}</span>
            {((canReject && ['awaiting_authorization','authorized','target_unavailable'].includes(row.status))) && <button type="button" className={button} disabled={busy} onClick={() => open(row)}>{tr('review')}</button>}
          </div>
        </li>)}
      </ul>
      {hasMore && <button type="button" className={button + ' w-full'} disabled={loading || busy} onClick={() => void load(cursor)}>{t('curation.loadMore')}</button>}
      {selected && <div className="rounded-2xl border border-primary/30 p-4 space-y-4" data-testid="revision-review-panel">
        <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-bold">{selected.title || tr('pendingCandidate')}</h3>
          <button type="button" className={button} disabled={busy} onClick={() => {setSelected(null);setPreview(null);setError('');}}>{tr('close')}</button></div>
        {publicationEnabled && selected.kind === 'published_song_update' && selected.status === 'awaiting_authorization' &&
          <div className="space-y-3">
            <p className="text-sm text-slate-500">{tr('rightsInstructions')}</p>
            <label className="block text-sm">{tr('basis')}<select className="block w-full min-h-11 border rounded-xl bg-transparent p-2 mt-1" value={basis} onChange={e => setBasis(e.target.value)}>{bases.map(b => <option key={b} value={b}>{tr('basisOptions.' + b)}</option>)}</select></label>
            <label className="block text-sm">{tr('evidence')}<input className="block w-full min-h-11 border rounded-xl bg-transparent p-2 mt-1" value={evidenceRef} maxLength={200} onChange={e => setEvidenceRef(e.target.value)} /></label>
            <label className="block text-sm">{tr('expiry')}<input type="date" className="block w-full min-h-11 border rounded-xl bg-transparent p-2 mt-1" value={expiry} onChange={e => setExpiry(e.target.value)} /></label>
            <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{tr('confirmRights')}</label>
            <button type="button" className={button + ' bg-primary text-white'} disabled={busy || !confirmed || !evidenceRef.trim()} onClick={() => void execute(selected, 'authorize')}>{tr('authorize')}</button>
          </div>}
        {publicationEnabled && selected.status === 'authorized' && <button type="button" className={button + ' inline-flex items-center gap-2'} disabled={busy} onClick={() => void execute(selected, 'preview')}><GitCompareArrows size={18} aria-hidden="true" />{tr('compare')}</button>}
        {preview && <div className="space-y-3">
          {preview.changedFields.map(field => <div key={field} className="space-y-2"><h4 className="text-sm font-semibold">{tr('fields.'+field)}</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(['before','after'] as const).map(side => <div key={side} className="min-w-0 rounded-xl bg-slate-50 dark:bg-white/5 p-3"><p className="text-xs font-semibold mb-2">{tr(side)}</p><pre className="text-sm whitespace-pre-wrap break-words max-h-72 overflow-auto font-mono">{Array.isArray(preview[side][field]) ? (preview[side][field] as unknown[]).join('\n') : String(preview[side][field] ?? '')}</pre></div>)}
            </div></div>)}
          {preview.changedFields.includes('chords') && <p className="text-sm">{tr('fields.key')}: {String(preview.before.key || '—')} → {String(preview.after.key || '—')}</p>}
          <button type="button" className={button + ' bg-primary text-white'} disabled={busy} onClick={() => void execute(selected, 'approve')}>{tr('approve')}</button>
        </div>}
        {selected.kind === 'published_song_update' && <button type="button" className={button} disabled={busy} onClick={() => void execute(selected, 'reconcile')}>{tr('reconcile')}</button>}
        <button type="button" className={button + ' text-red-600 dark:text-red-400'} disabled={busy} onClick={() => void execute(selected, 'reject')}>{tr('reject')}</button>
      </div>}
    </section>
  );
}
