import React, {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import Button from '../common/Button';

export async function prepareStaticReaderOffline():Promise<boolean>{
  return typeof caches!=='undefined'&&!!navigator.serviceWorker?.controller&&!!await caches.match(import.meta.url);
}

export default function StaticScoreReader({bytes,name,mime,close,onEditCopy}:{
  bytes:Blob; name:string; mime:string; close:()=>void; onEditCopy?: (value:string)=>void;
}) {
  const {t}=useTranslation();
  const [url,setUrl]=useState('');
  const [content,setContent]=useState<string>();
  const [error,setError]=useState(false);
  const [zoom,setZoom]=useState(1);
  useEffect(()=>{
    let active=true;
    setUrl(''); setContent(undefined); setError(false);
    if(mime==='text/plain'){
      bytes.text().then(value=>{if(active)setContent(value);}).catch(()=>{if(active)setError(true);});
      return ()=>{active=false;};
    }
    const objectUrl=URL.createObjectURL(bytes);
    setUrl(objectUrl);
    return ()=>{URL.revokeObjectURL(objectUrl);};
  },[bytes,mime]);
  return <Modal isOpen fullHeight noPadding onClose={close} title={name} maxWidth="max-w-6xl" zIndexClass="z-[270]">
    <div className="flex h-full min-h-0 min-w-0 flex-col" data-testid="static-score-reader">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#15151d] px-3 py-2 text-white sm:px-5">
        <select className="min-h-11 min-w-0 max-w-full rounded-xl border border-white/10 bg-[#20202a] px-3 text-sm text-white focus-visible:outline-2 focus-visible:outline-violet-300" aria-label={t('materials.zoom')} value={zoom} onChange={e=>setZoom(Number(e.target.value))}>
          <option value={1}>{t('materials.fit')}</option><option value={1.5}>150%</option><option value={2}>200%</option>
        </select>
        {onEditCopy && content!==undefined && !error && <Button onClick={()=>onEditCopy(content)}>{t('materials.editCopy')}</Button>}
      </div>
      <div data-testid="score-reader-scroll" tabIndex={0} role="region" aria-label={name} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-[#0d0d12] pb-[env(safe-area-inset-bottom)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-300">
        {error ? <p role="alert" className="px-4 py-3 text-sm text-slate-300">{t('materials.error')}</p> : mime==='text/plain'
          ? content===undefined ? <p role="status" className="px-4 py-3 text-sm text-slate-300">{t('materials.working')}</p>
            : <pre className="w-max min-w-full whitespace-pre font-mono p-4 text-slate-100" style={{fontSize:16*zoom}}>{content}</pre>
          : url ? <img src={url} alt={name} onError={()=>setError(true)} className="block" style={{width:zoom*100+'%',maxWidth:'none',height:'auto'}} />
            : <p role="status" className="px-4 py-3 text-sm text-slate-300">{t('materials.working')}</p>}
      </div>
    </div>
  </Modal>;
}
