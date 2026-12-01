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
    if(mime==='text/plain'){
      bytes.text().then(value=>{if(active)setContent(value);}).catch(()=>{if(active)setError(true);});
      return ()=>{active=false;};
    }
    const objectUrl=URL.createObjectURL(bytes);
    setUrl(objectUrl);
    return ()=>{URL.revokeObjectURL(objectUrl);};
  },[bytes,mime]);
  return <Modal isOpen fullHeight onClose={close} title={name} maxWidth="max-w-6xl" zIndexClass="z-[270]">
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-slate-900 p-2 text-white">
      <select className="bg-slate-900 min-h-11" aria-label={t('materials.zoom')} value={zoom} onChange={e=>setZoom(Number(e.target.value))}>
        <option value={1}>{t('materials.fit')}</option><option value={1.5}>150%</option><option value={2}>200%</option>
      </select>
      {onEditCopy && content!==undefined && <Button onClick={()=>onEditCopy(content)}>{t('materials.editCopy')}</Button>}
    </div>
    {error ? <p role="alert">{t('materials.error')}</p> : mime==='text/plain'
      ? content===undefined ? <p role="status">{t('materials.working')}</p>
        : <div className="overflow-auto"><pre className="whitespace-pre font-mono p-4" style={{fontSize:16*zoom}}>{content}</pre></div>
      : url ? <div className="overflow-auto"><img src={url} alt={name} onError={()=>setError(true)} style={{width:zoom*100+'%',maxWidth:'none',height:'auto'}} /></div>
        : <p role="status">{t('materials.working')}</p>}
  </Modal>;
}
