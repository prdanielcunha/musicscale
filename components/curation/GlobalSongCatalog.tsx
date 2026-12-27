import {PublicationAttestation,emptyPublicationEvidence,validPublicationEvidence} from './PublicationAttestation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import LibraryRevisionRestore from './LibraryRevisionRestore';

type SongRow = {
  id: string; title: string; artist: string; key: string; bpm: number | null; revision: number;
  lyrics: string; chords: string; organizationId: string; organizationName: string;
  language: string; workId: string | null; identityResolution: string; relationToken: string;
  addedBy: string; addedByUid: string; publicationMethod: string; addedAt: string | null;
};
type SongPage = { songs: SongRow[]; nextCursor: string | null; hasMore: boolean };

export function GlobalSongCatalog() {
  const { user, isCurationAdmin, isGlobalAdmin } = useAuth();
  const { t, i18n } = useTranslation();
  const [songs, setSongs] = useState<SongRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<SongRow | null>(null);
  const [editEvidence,setEditEvidence]=useState(emptyPublicationEvidence);
  const priorEdit=songs.find(s=>s.id===editing?.id);
  const needsEditRights=!!editing&&!!priorEdit&&(['title','artist','key','lyrics','chords'] as const).some(field=>editing[field]!==priorEdit[field]);
  const [restoring,setRestoring]=useState<SongRow|null>(null);
  const [relating, setRelating] = useState<{source:SongRow;target:SongRow} | null>(null);
  const [relationKind,setRelationKind]=useState('same_work');
  const [restricting,setRestricting]=useState<SongRow|null>(null);
  const [restrictionReason,setRestrictionReason]=useState('rights_holder_request');
  const [evidenceRef,setEvidenceRef]=useState('');
  const [restrictionConfirmed,setRestrictionConfirmed]=useState(false);
  const locale = (i18n.resolvedLanguage || i18n.language || 'pt').startsWith('en') ? 'en-US'
    : (i18n.resolvedLanguage || i18n.language || 'pt').startsWith('es') ? 'es-ES' : 'pt-BR';

  const request = useCallback(async (url: string, init: RequestInit = {}) => {
    const token = await user?.getIdToken();
    if (!token) throw new Error('AUTH_REQUIRED');
    const response = await fetch(url, {
      ...init,
      headers: { Authorization: 'Bearer ' + token,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers }
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'REQUEST_FAILED');
    return body;
  }, [user]);

  const loadPage = useCallback(async (more = false) => {
    if (!isCurationAdmin) return;
    setLoading(true);
    setError('');
    try {
      const last = more ? cursor : null;
      const data = await request('/api/curation/global-songs?limit=25' +
        (last ? '&after=' + encodeURIComponent(last) : '')) as SongPage;
      setSongs(previous => more ? [...previous, ...data.songs] : data.songs);
      setCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch (e: any) {
      setError(e?.message || 'REQUEST_FAILED');
    } finally {
      setLoading(false);
    }
  }, [cursor, isCurationAdmin, request]);

  useEffect(() => {
    // Initial load is driven only by authentication; cursor changes must not
    // inadvertently reset an already paginated list.
    if (!isCurationAdmin || !user) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const data = await request('/api/curation/global-songs?limit=25') as SongPage;
        if (active) {
          setSongs(data.songs);
          setCursor(data.nextCursor);
          setHasMore(data.hasMore);
        }
      } catch (e: any) {
        if (active) setError(e?.message || 'REQUEST_FAILED');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [isCurationAdmin, user, request]);

  const displayed = useMemo(() => {
    const term = query.toLowerCase().trim();
    if (!term) return songs;
    return songs.filter(song => [song.title, song.artist, song.organizationName, song.organizationId]
      .some(value => (value || '').toLowerCase().includes(term)));
  }, [songs, query]);

  async function archiveChunk(ids: string[]) {
    const result = await request('/api/curation/global-songs/bulk-archive', {
      method: 'POST', body: JSON.stringify({ ids })
    });
    const failed = (result.results || []).filter((item: any) => item.status === 'failed');
    if (failed.length) throw new Error('ARCHIVE_PARTIAL_FAILURE');
  }
  async function archiveSelected() {
    if (!selected.length || busy) return;
    if (!window.confirm(t('curation.added.confirmSelected', { count: selected.length }))) return;
    setBusy(true);
    setError('');
    try {
      for (let i = 0; i < selected.length; i += 25) await archiveChunk(selected.slice(i, i + 25));
      setSelected([]);
      setMessage(t('curation.added.archived'));
      await loadPage(false);
    } catch (e: any) { setError(e?.message || 'REQUEST_FAILED'); }
    finally { setBusy(false); }
  }
  async function archiveAll() {
    if (busy) return;
    const required = t('curation.added.confirmWord');
    if (window.prompt(t('curation.added.confirmAll', { word: required })) !== required) return;
    setBusy(true);
    setError('');
    let after: string | null = null;
    let archived = 0;
    try {
      while (true) {
        const page: SongPage = await request('/api/curation/global-songs?limit=25' +
          (after ? '&after=' + encodeURIComponent(after) : ''));
        if (!page.songs.length) break;
        await archiveChunk(page.songs.map(song => song.id));
        archived += page.songs.length;
        setMessage(t('curation.added.progress', { count: archived }));
        after = page.nextCursor;
        if (!page.hasMore) break;
      }
      setSelected([]);
      await loadPage(false);
      setMessage(t('curation.added.finished', { count: archived }));
    } catch (e: any) {
      setError(e?.message || 'REQUEST_FAILED');
      await loadPage(false);
    } finally { setBusy(false); }
  }
  const openRelation = () => {
    const target=songs.find(song=>song.id===selected[0]),source=songs.find(song=>song.id===selected[1]);
    if (!source || !target) return;
    setRelationKind('same_work');setRelating({source,target});setError('');
  };
  async function saveRelation() {
    if (!relating || busy) return;
    setBusy(true);setError('');
    try {
      await request('/api/curation/work-relations',{method:'POST',body:JSON.stringify({
        sourceId:relating.source.id,targetId:relating.target.id,kind:relationKind,
        sourceToken:relating.source.relationToken,targetToken:relating.target.relationToken
      })});
      setRelating(null);setSelected([]);setMessage(t('curation.relations.success'));
      await loadPage(false);
    } catch(e:any) { setError(e?.message || 'REQUEST_FAILED'); }
    finally { setBusy(false); }
  }
  function openRestriction(){
    const song=songs.find(item=>item.id===selected[0]);
    if(!song||selected.length!==1)return;
    setRestricting(song);setRestrictionReason('rights_holder_request');setEvidenceRef('');setRestrictionConfirmed(false);setError('');
  }
  async function restrictRights(){
    if(!restricting||busy||!restrictionConfirmed||!evidenceRef.trim())return;
    setBusy(true);setError('');
    try{
      await request('/api/curation/global-songs/'+encodeURIComponent(restricting.id)+'/restrict-rights',{
        method:'POST',body:JSON.stringify({expectedRevision:restricting.revision,reason:restrictionReason,evidenceRef:evidenceRef.trim()})
      });
      setRestricting(null);setSelected([]);setMessage(t('curation.rights.success'));await loadPage(false);
    }catch(e:any){setError(e?.message||'RIGHTS_RESTRICTION_FAILED');}
    finally{setBusy(false);}
  }
  async function saveEdit() {
    if (!editing || busy || (needsEditRights&&!validPublicationEvidence(editEvidence))) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/curation/global-songs/' + encodeURIComponent(editing.id), {
        method: 'PATCH',
        body: JSON.stringify({
          expectedRevision: editing.revision, title: editing.title, artist: editing.artist, key: editing.key,
          bpm: editing.bpm, lyrics: editing.lyrics, chords: editing.chords,
          ...(needsEditRights?{rights:{...editEvidence,evidenceRef:editEvidence.evidenceRef.trim()}}:{})
        })
      });
      setEditing(null);
      setMessage(t('curation.added.updated'));
      await loadPage(false);
    } catch (e: any) { setError(e?.message || 'REQUEST_FAILED'); }
    finally { setBusy(false); }
  }
  if (!isCurationAdmin) return null;
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#1A1A1A] p-4 sm:p-6 space-y-4" aria-label={t('curation.added.title')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t('curation.added.title')}</h2>
          <p className="text-sm text-slate-500">{t('curation.added.subtitle')}</p>
        </div>
        <button type="button" onClick={() => void loadPage(false)} disabled={busy || loading}
          className="rounded-lg px-3 py-2 text-sm border border-slate-300 dark:border-white/20">
          {t('curation.added.refresh')}
        </button>
      </div>
      <input value={query} onChange={e => setQuery(e.target.value)}
        placeholder={t('curation.added.searchLoaded')} aria-label={t('curation.added.searchLoaded')}
        className="w-full rounded-xl border border-slate-300 dark:border-white/20 bg-transparent p-3 text-sm" />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {message && <p role="status" className="text-sm text-sky-600 dark:text-sky-300">{message}</p>}
      <div className="flex flex-wrap gap-2 items-center">
        <button type="button" onClick={() => setSelected(displayed.map(song => song.id))}
          disabled={busy || !displayed.length} className="rounded-lg px-3 py-2 text-xs border border-slate-300 dark:border-white/20">
          {t('curation.added.selectLoaded')}
        </button>
        <button type="button" onClick={() => setSelected([])} disabled={busy}
          className="rounded-lg px-3 py-2 text-xs border border-slate-300 dark:border-white/20">
          {t('curation.added.clear')}
        </button>
        <button type="button" onClick={openRelation} disabled={busy || selected.length !== 2}
          className="rounded-lg px-3 py-2 text-xs font-semibold border border-indigo-500 text-indigo-600 dark:text-indigo-300 disabled:opacity-40">{t('curation.relations.link')}</button>
        {isGlobalAdmin&&<button type="button" disabled={busy||selected.length!==1||!songs.some(song=>song.id===selected[0]&&song.revision>1)}
          onClick={()=>setRestoring(songs.find(song=>song.id===selected[0])||null)}
          className="rounded-lg px-3 py-2 text-xs font-semibold border border-indigo-500 text-indigo-600 dark:text-indigo-300 disabled:opacity-40">{t('curation.restore.action')}</button>}
        {isGlobalAdmin&&<button type="button" onClick={openRestriction} disabled={busy||selected.length!==1}
          className="rounded-lg px-3 py-2 text-xs font-semibold border border-amber-500 text-amber-800 dark:text-amber-300 disabled:opacity-40">{t('curation.rights.action')}</button>}
        <button type="button" onClick={() => void archiveSelected()} disabled={busy || !selected.length}
          className="rounded-lg px-3 py-2 text-xs font-semibold bg-red-600 text-white disabled:opacity-40">
          {t('curation.added.archiveSelected', { count: selected.length })}
        </button>
        <button type="button" onClick={() => void archiveAll()} disabled={busy || loading}
          className="rounded-lg px-3 py-2 text-xs font-semibold border border-red-500 text-red-600 dark:text-red-400">
          {t('curation.added.archiveAll')}
        </button>
      </div>
      {loading && songs.length === 0 && <p role="status">{t('curation.added.loading')}</p>}
      {!loading && !songs.length && <p className="text-sm text-slate-500">{t('curation.added.empty')}</p>}
      <ul className="divide-y divide-slate-200 dark:divide-white/10">
        {displayed.map(song => (
          <li key={song.id} className="flex gap-3 py-4 items-start">
            <input type="checkbox" aria-label={t('curation.added.selectSong', { title: song.title })}
              checked={selected.includes(song.id)} disabled={busy}
              onChange={e => setSelected(previous => e.target.checked
                ? [...previous, song.id] : previous.filter(id => id !== song.id))}
              className="mt-1 h-4 w-4" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white break-words">{song.title}</p>
              <p className="text-xs text-slate-500">{song.artist} · {song.key} · {song.language}</p>
              {song.workId && <p className="text-xs text-slate-500 break-all">{t('curation.relations.work')}: {song.workId} · {t('curation.relations.'+song.identityResolution)}</p>}
              <p className="mt-1 text-xs text-slate-500 break-words">
                {song.organizationName || song.organizationId || t('curation.added.unknown')}
                {' · '}{song.addedBy || song.addedByUid || t('curation.added.unknown')}
                {' · '}{song.addedAt ? new Date(song.addedAt).toLocaleString(locale) : '—'}
              </p>
            </div>
            <button type="button" disabled={busy} onClick={() => {setEditEvidence(emptyPublicationEvidence());setEditing(song);}}
              className="rounded-lg px-3 py-2 border border-slate-300 dark:border-white/20 text-sm">
              {t('curation.added.edit')}
            </button>
            <button type="button" disabled={busy}
              onClick={() => { setSelected([song.id]); setMessage(t('curation.added.selectedOne')); }}
              className="rounded-lg px-3 py-2 border border-red-500/40 text-red-600 dark:text-red-400 text-sm">
              {t('curation.added.selectArchive')}
            </button>
          </li>
        ))}
      </ul>
      {hasMore && <button type="button" disabled={busy || loading}
        onClick={() => void loadPage(true)} className="w-full rounded-lg px-4 py-3 border border-slate-300 dark:border-white/20 text-sm">
        {t('curation.loadMore')}
      </button>}
      {isGlobalAdmin&&restoring&&<LibraryRevisionRestore key={user?.uid+':'+restoring.id} song={restoring} request={request}
        onClose={()=>setRestoring(null)} onRestored={()=>{setRestoring(null);setSelected([]);setMessage(t('curation.restore.success'));void loadPage(false);}}/>}
      {restricting&&<div role="dialog" aria-modal="true" aria-label={t('curation.rights.action')} className="fixed inset-0 z-[1000] bg-black/70 flex items-center justify-center p-4">
        <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1D2029] p-5 space-y-4">
          <h3 className="font-bold text-lg">{t('curation.rights.action')}</h3>
          <p className="font-semibold break-words">{restricting.title} · {restricting.artist}</p>
          <p className="text-sm text-slate-500">{t('curation.rights.explain')}</p>
          <label className="block text-sm">{t('curation.rights.reason')}<select value={restrictionReason} onChange={e=>setRestrictionReason(e.target.value)} className="block w-full min-h-11 border rounded-lg bg-transparent p-2 mt-1">
            {['rights_holder_request','license_expired','rights_review'].map(reason=><option key={reason} value={reason}>{t('curation.rights.reasons.'+reason)}</option>)}
          </select></label>
          <label className="block text-sm">{t('curation.rights.evidence')}<input value={evidenceRef} maxLength={200} onChange={e=>setEvidenceRef(e.target.value)} className="block w-full min-h-11 border rounded-lg bg-transparent p-2 mt-1"/></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={restrictionConfirmed} onChange={e=>setRestrictionConfirmed(e.target.checked)} className="mt-1"/>{t('curation.rights.verify')}</label>
          {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={busy} onClick={()=>setRestricting(null)} className="rounded-lg border px-4 py-2">{t('curation.added.cancel')}</button>
            <button type="button" disabled={busy||!restrictionConfirmed||!evidenceRef.trim()} onClick={()=>void restrictRights()} className="rounded-lg bg-red-600 text-white font-semibold px-4 py-2 disabled:opacity-40">{t('curation.rights.confirm')}</button>
          </div>
        </div>
      </div>}
      {relating && <div role="dialog" aria-modal="true" aria-label={t('curation.relations.link')}
        className="fixed inset-0 z-[1000] bg-black/70 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-[#1D2029] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
          <h3 className="font-bold text-lg">{t('curation.relations.link')}</h3>
          <p className="text-sm text-slate-500">{t('curation.relations.explain')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['target','source'] as const).map(side=><div key={side} className="min-w-0 rounded-xl border border-slate-200 dark:border-white/10 p-3">
              <p className="text-xs text-slate-500">{t('curation.relations.'+side)}</p>
              <p className="font-semibold break-words">{relating[side].title}</p>
              <p className="text-sm">{relating[side].artist} · {relating[side].language}</p>
              <p className="text-xs break-all">{relating[side].workId || '—'}</p>
            </div>)}
          </div>
          <button type="button" disabled={busy} className="rounded-lg px-3 py-2 border text-sm" onClick={()=>setRelating({source:relating.target,target:relating.source})}>{t('curation.relations.swap')}</button>
          <label className="block text-sm">{t('curation.relations.kind')}
            <select className="block w-full rounded-lg border p-2 bg-transparent mt-1" value={relationKind} onChange={e=>setRelationKind(e.target.value)}>
              {['same_work','translation','interpretation','arrangement'].map(kind=><option key={kind} value={kind}>{t('curation.relations.'+kind)}</option>)}
            </select>
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={busy} onClick={()=>setRelating(null)} className="rounded-lg border px-4 py-2">{t('curation.added.cancel')}</button>
            <button type="button" disabled={busy} onClick={()=>void saveRelation()} className="rounded-lg bg-indigo-600 text-white font-semibold px-4 py-2">{t('curation.relations.confirm')}</button>
          </div>
        </div>
      </div>}
      {editing && (
        <div role="dialog" aria-modal="true" aria-label={t('curation.added.edit')}
          className="fixed inset-0 z-[1000] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1D2029] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3">
            <h3 className="font-bold text-lg">{t('curation.added.edit')}</h3>
            {(['title', 'artist', 'key'] as const).map(field => (
              <label key={field} className="block text-sm space-y-1">
                <span>{t('curation.added.' + field)}</span>
                <input value={editing[field]} onChange={e => {setEditEvidence(v=>({...v,confirmedRights:false}));setEditing({ ...editing, [field]: e.target.value });}}
                  className="w-full rounded-lg border border-slate-300 dark:border-white/20 bg-transparent p-2" />
              </label>
            ))}
            <label className="block text-sm space-y-1">
              <span>BPM</span>
              <input type="number" min={20} max={350} value={editing.bpm ?? ''}
                onChange={e => setEditing({ ...editing, bpm: e.target.value === '' ? null : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-white/20 bg-transparent p-2" />
            </label>
            {(['lyrics', 'chords'] as const).map(field => (
              <label key={field} className="block text-sm space-y-1">
                <span>{t('curation.added.' + field)}</span>
                <textarea rows={6} value={editing[field]}
                  onChange={e => {setEditEvidence(v=>({...v,confirmedRights:false}));setEditing({ ...editing, [field]: e.target.value });}}
                  className="w-full rounded-lg border border-slate-300 dark:border-white/20 bg-transparent p-2" />
              </label>
            ))}
            {needsEditRights&&<PublicationAttestation value={editEvidence} onChange={setEditEvidence}/>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setEditing(null)}
                className="rounded-lg px-4 py-2 border border-slate-300 dark:border-white/20">
                {t('curation.added.cancel')}
              </button>
              <button type="button" disabled={busy||(needsEditRights&&!validPublicationEvidence(editEvidence))} onClick={() => void saveEdit()}
                className="rounded-lg px-4 py-2 bg-indigo-600 text-white font-semibold">
                {t('curation.added.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
