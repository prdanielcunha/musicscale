import React,{useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {RefreshCw,GitCompareArrows} from 'lucide-react';
import type {Song} from '../../types';
import type {SyncField,SyncFieldState} from '../../utils/songDiscovery/librarySyncComparison';
import {auth} from '../../services/firebase';

type Preview={status:string;importedRevision?:number;latestRevision?:number;fields:{field:SyncField;state:SyncFieldState}[];applyPlan?:{token:string;changes:{field:SyncField;before:string;after:string;conflict?:boolean}[]}};
export const LibrarySyncPreview:React.FC<{song:Song}>=({song})=>{
 const {t}=useTranslation();
 const [preview,setPreview]=useState<Preview|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState(false);
 const [selected,setSelected]=useState<SyncField[]>([]);
 const [applied,setApplied]=useState(false);
 const seq=useRef(0);
 const scope=JSON.stringify([song.organizationId,song.id,song.originGlobalSongId]);
 useEffect(()=>{seq.current++;setPreview(null);setError(false);setLoading(false);setSelected([]);setApplied(false);return()=>{seq.current++;};},[scope]);
 async function load(){
  const request=++seq.current;
  setLoading(true);setError(false);setPreview(null);setSelected([]);setApplied(false);
  try{
   const token=await auth.currentUser?.getIdToken();
   if(!token)throw Error('AUTH_REQUIRED');
   const response=await fetch('/api/orgs/'+encodeURIComponent(song.organizationId)+'/songs/'+encodeURIComponent(song.id)+'/library-sync-preview',
    {headers:{Authorization:'Bearer '+token},cache:'no-store'});
   if(!response.ok)throw Error('PREVIEW_FAILED');
   const data=await response.json();
   if(request===seq.current)setPreview(data);
  }catch{if(request===seq.current)setError(true);}
  finally{if(request===seq.current)setLoading(false);}
 }
 async function apply(){
  if(!preview?.applyPlan||!selected.length||loading)return;
  const request=++seq.current;
  setLoading(true);setError(false);
  try{
   const token=await auth.currentUser?.getIdToken();if(!token)throw Error('AUTH_REQUIRED');
   const response=await fetch('/api/orgs/'+encodeURIComponent(song.organizationId)+'/songs/'+encodeURIComponent(song.id)+'/library-sync-apply',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',
    body:JSON.stringify({token:preview.applyPlan.token,fields:selected})});
   if(!response.ok)throw Error('SYNC_APPLY_FAILED');
   if(request===seq.current){setPreview(null);setSelected([]);setApplied(true);}
  }catch{if(request===seq.current){setError(true);setPreview(null);setSelected([]);}}
  finally{if(request===seq.current)setLoading(false);}
 }
 if(!song.originGlobalSongId)return null;
 return <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3" aria-label={t('library.sync_title')}>
  <div className="flex items-center gap-2"><GitCompareArrows size={18} className="text-indigo-300" aria-hidden="true"/><h3 className="text-sm font-semibold text-white">{t('library.sync_title')}</h3></div>
  <p className="text-xs leading-relaxed text-slate-300">{t('library.sync_hint')}</p>
  <button type="button" disabled={loading} onClick={()=>void load()} className="flex items-center justify-center gap-2 w-full min-h-11 rounded-xl border border-white/10 text-sm font-semibold text-white disabled:opacity-50">
    <RefreshCw size={15} className={loading?'animate-spin':''} aria-hidden="true"/>{t(loading?'library.loading':'library.sync_check')}
  </button>
  {error&&<p role="alert" className="text-sm text-red-300">{t('library.sync_error')}</p>}
  {applied&&<p role="status" className="text-sm text-emerald-300">{t('library.sync_applied')}</p>}
  {preview&&<div className="space-y-2" role="status">
    <p className="text-sm font-semibold text-slate-200">{t('library.sync_status_'+preview.status)}</p>
    {preview.latestRevision!==undefined&&<p className="text-xs text-slate-400">{t('library.sync_revisions',{local:preview.importedRevision??'—',latest:preview.latestRevision})}</p>}
    {preview.fields.filter(f=>f.state!=='unchanged').map(f=><div key={f.field} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs">
      <span className="text-slate-200">{t('library.sync_field_'+f.field)}</span>
      <span className={f.state==='conflict'||f.state==='chart_review'?'text-amber-300':'text-slate-300'}>{t('library.sync_state_'+f.state)}</span>
    </div>)}
    {preview.applyPlan?<div className="space-y-3 pt-2">
      <p className="text-xs text-slate-300">{t('library.sync_apply_hint')}</p>
      {preview.applyPlan.changes.map(change=><div key={change.field} className="rounded-xl border border-white/10 p-3 space-y-2">
        <label className="flex gap-2 items-center text-sm font-semibold text-white"><input type="checkbox" checked={selected.includes(change.field)} disabled={loading} onChange={e=>setSelected(old=>e.target.checked?[...old,change.field]:old.filter(f=>f!==change.field))}/>{t('library.sync_field_'+change.field)}</label>
        {change.conflict&&<p className="text-xs text-amber-300" role="note">{t('library.sync_conflict_warning')}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="min-w-0 bg-white/5 p-2 rounded-lg"><p className="text-xs text-slate-400">{t('library.sync_before')}</p><pre className="whitespace-pre-wrap break-words max-h-40 overflow-auto text-xs text-slate-200">{change.before||'—'}</pre></div>
          <div className="min-w-0 bg-white/5 p-2 rounded-lg"><p className="text-xs text-slate-400">{t('library.sync_after')}</p><pre className="whitespace-pre-wrap break-words max-h-40 overflow-auto text-xs text-slate-200">{change.after}</pre></div>
        </div>
      </div>)}
      <button type="button" disabled={!selected.length||loading} onClick={()=>void apply()} className="min-h-11 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-40">{t('library.sync_apply_selected')}</button>
    </div>:<p className="text-xs text-slate-400">{t('library.sync_read_only')}</p>}
  </div>}
 </section>;
};
