import React,{useState} from 'react';
import {useTranslation} from 'react-i18next';
import {auth} from '../../services/firebase';

type MusicalView={title:string;artist:string;language:string;lyrics:string;chords:string;key:string};
type Plan={token:string;target:MusicalView;proposed:MusicalView;workId:string};
export const RelatedVersionApproval:React.FC<{candidateId:string;occurrenceId:string;reviewedSourceDigest:string;matchIds:string[];onApproved:()=>void}>=({candidateId,occurrenceId,reviewedSourceDigest,matchIds,onApproved})=>{
  const {t}=useTranslation();
  const [open,setOpen]=useState(false);
  const [targetId,setTargetId]=useState(matchIds[0]||'');
  const [kind,setKind]=useState('translation');
  const [basis,setBasis]=useState('license');
  const [evidenceRef,setEvidenceRef]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [plan,setPlan]=useState<Plan|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const tr=(key:string)=>t('curation.relatedPublication.'+key);
  async function submit(publish:boolean){
    if(busy||!targetId.trim()||!evidenceRef.trim()||!confirmed||(publish&&!plan))return;
    setBusy(true);setError('');
    try{
      const token=await auth.currentUser?.getIdToken();
      if(!token)throw Error('FORBIDDEN');
      const response=await fetch('/api/curation/related-version/'+(publish?'publish':'prepare'),{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',
        body:JSON.stringify({candidateId,occurrenceId,reviewedSourceDigest,targetId:targetId.trim(),kind,basis,evidenceRef:evidenceRef.trim(),...(publish?{token:plan!.token}:{})})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'RELATED_PUBLICATION_FAILED');
      if(publish){setPlan(null);setOpen(false);onApproved();}
      else setPlan(data);
    }catch(e:any){setPlan(null);setError(e.message||'RELATED_PUBLICATION_FAILED');}
    finally{setBusy(false);}
  }
  return <section className="rounded-2xl border border-slate-200 dark:border-white/10 p-4 space-y-3">
    <button type="button" className="min-h-11 w-full text-left font-semibold text-primary" disabled={busy} onClick={()=>{setOpen(v=>!v);setPlan(null);setError('');}}>{tr('action')}</button>
    {open&&<div className="space-y-3 text-sm">
      <p className="text-slate-500">{tr('hint')}</p>
      {matchIds.length>0&&<label className="block">{tr('matches')}<select disabled={busy||!!plan} value={matchIds.includes(targetId)?targetId:''} onChange={e=>setTargetId(e.target.value)} className="block w-full min-h-11 rounded-lg border bg-transparent p-2 mt-1">
        <option value="">{tr('manualTarget')}</option>{matchIds.map(id=><option key={id} value={id}>{id}</option>)}
      </select></label>}
      <label className="block">{tr('target')}<input disabled={busy||!!plan} value={targetId} maxLength={200} onChange={e=>setTargetId(e.target.value)} className="block w-full min-h-11 rounded-lg border bg-transparent p-2 mt-1"/></label>
      <label className="block">{t('curation.relations.kind')}<select disabled={busy||!!plan} value={kind} onChange={e=>setKind(e.target.value)} className="block w-full min-h-11 rounded-lg border bg-transparent p-2 mt-1">
        {['translation','interpretation','arrangement'].map(k=><option key={k} value={k}>{t('curation.relations.'+k)}</option>)}
      </select></label>
      <label className="block">{t('curation.revisions.basis')}<select disabled={busy||!!plan} value={basis} onChange={e=>setBasis(e.target.value)} className="block w-full min-h-11 rounded-lg border bg-transparent p-2 mt-1">
        {['license','public_domain','owned_work','rights_holder_permission'].map(b=><option key={b} value={b}>{t('curation.revisions.basisOptions.'+b)}</option>)}
      </select></label>
      <label className="block">{t('curation.revisions.evidence')}<input disabled={busy||!!plan} value={evidenceRef} maxLength={200} onChange={e=>setEvidenceRef(e.target.value)} className="block w-full min-h-11 rounded-lg border bg-transparent p-2 mt-1"/></label>
      <label className="flex gap-2 items-start"><input type="checkbox" disabled={busy||!!plan} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{tr('verify')}</label>
      {!plan&&<button type="button" disabled={busy||!confirmed||!targetId.trim()||!evidenceRef.trim()} onClick={()=>void submit(false)} className="min-h-11 rounded-xl border px-4 font-semibold disabled:opacity-40">{tr('compare')}</button>}
      {plan&&<div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{(['target','proposed'] as const).map(side=><div key={side} className="min-w-0 rounded-xl border p-3">
          <p className="text-xs text-slate-500">{tr(side)}</p><p className="font-semibold break-words">{plan[side].title}</p>
          <p className="text-xs">{plan[side].artist} · {plan[side].language} · {plan[side].key}</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs mt-2">{plan[side].lyrics}</pre>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs mt-2">{plan[side].chords}</pre>
        </div>)}</div>
        <button type="button" disabled={busy} onClick={()=>void submit(true)} className="min-h-11 rounded-xl bg-primary text-white px-4 font-semibold disabled:opacity-40">{tr('publish')}</button>
        <button type="button" disabled={busy} onClick={()=>setPlan(null)} className="min-h-11 px-4">{t('curation.modals.common.cancel')}</button>
      </div>}
      {error&&<p role="alert" className="text-red-600 dark:text-red-300">{tr('error')} ({error})</p>}
    </div>}
  </section>;
};
