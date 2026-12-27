import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Song = { id:string; title:string; artist:string; revision:number };
type Page = { revisions:number[]; nextBefore:number|null; publicationEnabled:boolean };
type Preview = { token:string; before:Record<string,unknown>; after:Record<string,unknown> };
const bases=['license','public_domain','owned_work','rights_holder_permission'];
const fields=['title','artist','lyrics','chords','key','originalKey','chordContentKey','bpm','language','version','rhythm','sections','videoUrl','chordsUrl'];
const value=(v:unknown)=>v===null||v===undefined?'—':Array.isArray(v)?v.join('\n'):String(v);

export default function LibraryRevisionRestore({song,request,onClose,onRestored}:{
  key?:string; song:Song; request:(url:string,init?:RequestInit)=>Promise<any>; onClose:()=>void; onRestored:()=>void;
}) {
  const {t}=useTranslation();
  const tr=(key:string,options?:Record<string,unknown>)=>String(t('curation.restore.'+key,options as any));
  const [page,setPage]=useState<Page|null>(null);
  const [selected,setSelected]=useState<number|null>(null);
  const [basis,setBasis]=useState('license');
  const [evidenceRef,setEvidenceRef]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const endpoint='/api/curation/global-songs/'+encodeURIComponent(song.id);
  const pageUrl=endpoint+'/revisions?expectedRevision='+song.revision;
  useEffect(()=>{
    let active=true;
    setBusy(true);
    request(pageUrl,{cache:'no-store'}).then((data:Page)=>{if(active)setPage(data);})
      .catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[pageUrl,request]);
  const more=async()=>{
    if(!page?.nextBefore||busy)return;
    setBusy(true);setError('');
    try{
      const next:Page=await request(pageUrl+'&before='+page.nextBefore,{cache:'no-store'});
      setPage({...next,revisions:[...page.revisions,...next.revisions.filter(n=>!page.revisions.includes(n))]});
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  };
  const perform=async(publish:boolean)=>{
    if(busy||!page?.publicationEnabled||!selected||!confirmed||!evidenceRef.trim()||(publish&&!preview))return;
    if(publish&&!window.confirm(tr('confirmRestore')))return;
    setBusy(true);setError('');
    const body={expectedRevision:song.revision,restoreRevision:selected,basis,evidenceRef:evidenceRef.trim(),confirmedRights:confirmed};
    try{
      const result=await request(endpoint+(publish?'/restore':'/restore-preview'),{
        method:'POST',cache:'no-store',body:JSON.stringify(publish?{...body,token:preview?.token}:body)});
      if(publish)onRestored();else setPreview(result);
    }catch(e:any){setPreview(null);setError(e.message);}finally{setBusy(false);}
  };
  const button='min-h-11 rounded-lg border border-slate-300 dark:border-white/20 px-4 py-2 text-sm font-semibold disabled:opacity-40';
  const changed=preview?fields.filter(f=>JSON.stringify(preview.before[f])!==JSON.stringify(preview.after[f])):[];
  return <div role="dialog" aria-modal="true" aria-label={tr('action')}
    className="fixed inset-0 z-[1000] bg-black/70 flex items-center justify-center p-4">
    <div className="bg-white dark:bg-[#1D2029] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
      <div className="flex justify-between items-start gap-2">
        <div><h3 className="font-bold text-lg">{tr('action')}</h3><p className="font-semibold break-words">{song.title} · {song.artist}</p>
          <p className="text-xs text-slate-500">{tr('current',{revision:song.revision})}</p></div>
        <button type="button" className={button} disabled={busy} onClick={onClose}>{t('curation.added.cancel')}</button>
      </div>
      <p className="text-sm text-slate-500">{tr('explain')}</p>
      {error&&<p role="alert" className="rounded-lg p-2 bg-red-500/10 text-sm text-red-600">{tr('error',{code:error})}</p>}
      {busy&&!page&&<p role="status">{t('curation.revisions.loading')}</p>}
      {page&&!page.publicationEnabled&&<p className="text-sm text-amber-600">{t('curation.revisions.policyPending')}</p>}
      {page&&<div className="space-y-3">
        <label className="block text-sm font-semibold">{tr('choose')}
          <select disabled={busy||!page.publicationEnabled} value={selected??''}
            onChange={e=>{setSelected(e.target.value?Number(e.target.value):null);setPreview(null);setConfirmed(false);}}
            className="block w-full min-h-11 border rounded-lg bg-transparent p-2 mt-1">
            <option value="">{tr('choose')}</option>
            {page.revisions.map(n=><option key={n} value={n}>{tr('revision',{revision:n})}</option>)}
          </select>
        </label>
        {!page.revisions.length&&!page.nextBefore&&<p className="text-sm text-slate-500">{tr('empty')}</p>}
        {page.nextBefore&&<button type="button" className={button} disabled={busy} onClick={()=>void more()}>{t('curation.loadMore')}</button>}
        {selected&&page.publicationEnabled&&<>
          <label className="block text-sm">{t('curation.revisions.basis')}
            <select disabled={busy} value={basis} onChange={e=>{setBasis(e.target.value);setPreview(null);setConfirmed(false);}}
              className="block w-full min-h-11 border rounded-lg bg-transparent p-2 mt-1">
              {bases.map(b=><option key={b} value={b}>{t('curation.revisions.basisOptions.'+b)}</option>)}
            </select>
          </label>
          <label className="block text-sm">{t('curation.revisions.evidence')}
            <input disabled={busy} maxLength={200} value={evidenceRef} onChange={e=>{setEvidenceRef(e.target.value);setPreview(null);setConfirmed(false);}}
              className="block w-full min-h-11 border rounded-lg bg-transparent p-2 mt-1"/>
          </label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1"
            checked={confirmed} disabled={busy} onChange={e=>{setConfirmed(e.target.checked);setPreview(null);}}/>{tr('verify')}</label>
          <button type="button" className={button} disabled={busy||!confirmed||!evidenceRef.trim()} onClick={()=>void perform(false)}>{t('curation.revisions.compare')}</button>
        </>}
      </div>}
      {preview&&<div className="space-y-3">
        {changed.map(field=><div key={field} className="space-y-1">
          <h4 className="font-semibold text-sm">{tr('fields.'+field)}</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {(['before','after'] as const).map(side=><div key={side} className="min-w-0 bg-slate-50 dark:bg-white/5 rounded-lg p-3">
              <p className="text-xs font-semibold mb-1">{tr(side)}</p>
              <pre className="whitespace-pre-wrap break-words max-h-60 overflow-auto text-xs">{value(preview[side][field])}</pre>
            </div>)}
          </div>
        </div>)}
        <button type="button" className={button+' bg-indigo-600 text-white'} disabled={busy||!confirmed} onClick={()=>void perform(true)}>{tr('publish')}</button>
      </div>}
    </div>
  </div>;
}
