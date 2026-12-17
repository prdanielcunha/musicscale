import React,{useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {RefreshCw,GitCompareArrows} from 'lucide-react';
import type {Song} from '../../types';
import type {SyncField,SyncFieldState} from '../../utils/songDiscovery/librarySyncComparison';
import {auth} from '../../services/firebase';

type Preview={status:string;importedRevision?:number;latestRevision?:number;fields:{field:SyncField;state:SyncFieldState}[]};
export const LibrarySyncPreview:React.FC<{song:Song}>=({song})=>{
 const {t}=useTranslation();
 const [preview,setPreview]=useState<Preview|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState(false);
 const seq=useRef(0);
 const scope=JSON.stringify([song.organizationId,song.id,song.originGlobalSongId]);
 useEffect(()=>{seq.current++;setPreview(null);setError(false);setLoading(false);return()=>{seq.current++;};},[scope]);
 async function load(){
  const request=++seq.current;
  setLoading(true);setError(false);setPreview(null);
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
 if(!song.originGlobalSongId)return null;
 return <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3" aria-label={t('library.sync_title')}>
  <div className="flex items-center gap-2"><GitCompareArrows size={18} className="text-indigo-300" aria-hidden="true"/><h3 className="text-sm font-semibold text-white">{t('library.sync_title')}</h3></div>
  <p className="text-xs leading-relaxed text-slate-300">{t('library.sync_hint')}</p>
  <button type="button" disabled={loading} onClick={()=>void load()} className="flex items-center justify-center gap-2 w-full min-h-11 rounded-xl border border-white/10 text-sm font-semibold text-white disabled:opacity-50">
    <RefreshCw size={15} className={loading?'animate-spin':''} aria-hidden="true"/>{t(loading?'library.loading':'library.sync_check')}
  </button>
  {error&&<p role="alert" className="text-sm text-red-300">{t('library.sync_error')}</p>}
  {preview&&<div className="space-y-2" role="status">
    <p className="text-sm font-semibold text-slate-200">{t('library.sync_status_'+preview.status)}</p>
    {preview.latestRevision!==undefined&&<p className="text-xs text-slate-400">{t('library.sync_revisions',{local:preview.importedRevision??'—',latest:preview.latestRevision})}</p>}
    {preview.fields.filter(f=>f.state!=='unchanged').map(f=><div key={f.field} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs">
      <span className="text-slate-200">{t('library.sync_field_'+f.field)}</span>
      <span className={f.state==='conflict'||f.state==='chart_review'?'text-amber-300':'text-slate-300'}>{t('library.sync_state_'+f.state)}</span>
    </div>)}
    <p className="text-xs text-slate-400">{t('library.sync_read_only')}</p>
  </div>}
 </section>;
};
