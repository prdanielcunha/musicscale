import React from 'react';
import {useTranslation} from 'react-i18next';
export type PublicationEvidence={basis:string;evidenceRef:string;confirmedRights:boolean};
export const emptyPublicationEvidence=():PublicationEvidence=>({basis:'license',evidenceRef:'',confirmedRights:false});
export const validPublicationEvidence=(value:PublicationEvidence)=>value.confirmedRights&&/^[\w.:-]{3,200}$/.test(value.evidenceRef.trim());
export function PublicationAttestation({value,onChange}:{value:PublicationEvidence;onChange:(v:PublicationEvidence)=>void}){
  const {t}=useTranslation();
  const style='w-full rounded-lg border border-slate-300 dark:border-white/20 bg-transparent p-2 text-sm';
  return <div className="space-y-3 text-left">
    <p className="text-xs text-slate-500">{t('curation.revisions.rightsInstructions')}</p>
    <label className="block text-sm">{t('curation.revisions.basis')}
      <select className={style} value={value.basis} onChange={e=>onChange({...value,basis:e.target.value,confirmedRights:false})}>
        {['license','public_domain','owned_work','rights_holder_permission'].map(b=><option key={b} value={b}>{t('curation.revisions.basisOptions.'+b)}</option>)}
      </select>
    </label>
    <label className="block text-sm">{t('curation.revisions.evidence')}
      <input className={style} value={value.evidenceRef} maxLength={200} onChange={e=>onChange({...value,evidenceRef:e.target.value,confirmedRights:false})}/>
    </label>
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={value.confirmedRights} onChange={e=>onChange({...value,confirmedRights:e.target.checked})}/>
      <span>{t('curation.publication.verify')}</span>
    </label>
  </div>
}
