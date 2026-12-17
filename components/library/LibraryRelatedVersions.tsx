import React,{useRef,useState,useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {GitBranch,ChevronRight,Loader2} from 'lucide-react';
import type {GlobalSong} from '../../types';
import {getRelatedLibrarySongs} from '../../services/globalLibraryService';
import {verifiedWorkId,selectRelatedVersions} from '../../utils/libraryWorkGrouping';

type Page=Awaited<ReturnType<typeof getRelatedLibrarySongs>>;
export const LibraryRelatedVersions: React.FC<{song:GlobalSong;onSelect:(song:GlobalSong)=>void}> = ({song,onSelect}) => {
  const {t}=useTranslation();
  const workId=verifiedWorkId(song);
  const [rows,setRows]=useState<GlobalSong[]>([]);
  const [cursor,setCursor]=useState<Page['lastVisible']>(undefined);
  const [hasMore,setHasMore]=useState(false);
  const [opened,setOpened]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const generation=useRef(0);
  const inFlight=useRef(false);
  useEffect(()=>{
    generation.current++;inFlight.current=false;
    setRows([]);setCursor(undefined);setHasMore(false);setOpened(false);setError(false);setLoading(false);
    return ()=>{generation.current++;inFlight.current=false;};
  },[song.id,workId]);
  async function load(more=false){
    if(!workId||inFlight.current||(more&&!cursor))return;
    inFlight.current=true;
    const current=++generation.current;
    setOpened(true);setLoading(true);setError(false);
    try{
      const result=await getRelatedLibrarySongs(song,more?cursor:undefined);
      if(current!==generation.current)return;
      setRows(old=>selectRelatedVersions(more?[...old,...result.songs]:result.songs,workId,song.id));
      setCursor(result.lastVisible);setHasMore(result.hasMore);
    }catch{
      if(current===generation.current)setError(true);
    }finally{
      if(current===generation.current){setLoading(false);inFlight.current=false;}
    }
  }
  if(!workId)return null;
  return <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3 space-y-3" aria-label={t('library.related_versions')}>
    <div className="flex items-center gap-2 text-slate-200">
      <GitBranch size={17} aria-hidden="true" className="text-primary-light"/>
      <h3 className="font-semibold text-sm">{t('library.related_versions')}</h3>
    </div>
    <p className="text-xs leading-relaxed text-slate-400">{t('library.related_versions_hint')}</p>
    {!opened&&<button type="button" onClick={()=>void load()} className="min-h-11 rounded-xl border border-white/10 w-full text-sm font-semibold text-slate-200">{t('library.related_versions_open')}</button>}
    {loading&&<p role="status" className="flex items-center gap-2 text-sm text-slate-300"><Loader2 size={16} className="animate-spin" aria-hidden="true"/>{t('library.loading')}</p>}
    {error&&<div role="alert" className="space-y-2 text-sm text-slate-300"><p>{t('library.related_versions_error')}</p><button type="button" disabled={loading} onClick={()=>void load(Boolean(cursor))} className="min-h-11 underline">{t('libraryWindow.retry')}</button></div>}
    {opened&&!loading&&!error&&!rows.length&&!hasMore&&<p className="text-sm text-slate-400">{t('library.related_versions_empty')}</p>}
    {rows.length>0&&<ul className="divide-y divide-white/[0.07]">
      {rows.map(related=><li key={related.id}>
        <button type="button" disabled={loading} onClick={()=>onSelect(related)} className="flex w-full min-h-14 items-center justify-between gap-3 py-2 text-left">
          <span className="min-w-0"><span className="block text-sm font-semibold text-white break-words">{related.title}</span>
            <span className="block text-xs text-slate-400 break-words">{related.artist} · {t('library.related_language_'+(related.language||'unknown'))} · {related.key||'—'}</span></span>
          <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden="true"/>
        </button>
      </li>)}
    </ul>}
    {hasMore&&!error&&<button type="button" disabled={loading} onClick={()=>void load(true)} className="min-h-11 w-full text-sm text-primary-light">{t('library.load_more')}</button>}
  </section>;
}
