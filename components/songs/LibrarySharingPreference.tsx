import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {auth} from '../../services/firebase';
import {ShieldCheck} from 'lucide-react';

type Preference={enabled:boolean;revision:number;noticeVersion:string};
export function LibrarySharingPreference({organizationId}:{organizationId:string;key?:string}){
  const {t}=useTranslation();
  const [value,setValue]=useState<Preference|null>(null);
  const [checked,setChecked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const epoch=useRef(0);
  async function request(method:'GET'|'POST',body?:object){
    const idToken=await auth.currentUser?.getIdToken();
    if(!idToken)throw Error('AUTH_REQUIRED');
    const response=await fetch('/api/orgs/'+encodeURIComponent(organizationId)+'/library-sharing',{
      method,cache:'no-store',headers:{Authorization:'Bearer '+idToken,'Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    if(!response.ok)throw Error('SHARING_REQUEST_FAILED');
    return await response.json() as Preference;
  }
  async function load(){
    const id=++epoch.current;setBusy(true);setError(false);setChecked(false);setValue(null);
    try{const next=await request('GET');if(id===epoch.current)setValue(next);}
    catch{if(id===epoch.current)setError(true);}
    finally{if(id===epoch.current)setBusy(false);}
  }
  useEffect(()=>{void load();return()=>{epoch.current++;};},[organizationId]);
  async function save(enabled:boolean){
    if(!value||busy||enabled&&!checked)return;
    const id=++epoch.current;setBusy(true);setError(false);
    try{
      const next=await request('POST',{enabled,expectedRevision:value.revision,noticeVersion:value.noticeVersion,acknowledged:enabled&&checked});
      if(id===epoch.current){setValue(next);setChecked(false);}
    }catch{if(id===epoch.current){setError(true);setValue(null);}}
    finally{if(id===epoch.current)setBusy(false);}
  }
  return <details className="rounded-2xl border border-slate-200 px-4 dark:border-white/10">
    <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
      <ShieldCheck size={16} aria-hidden="true"/>{t('library.sharing_title')}
      {value&&<span className="ml-auto font-normal text-xs">{t(value.enabled?'library.sharing_on':'library.sharing_off')}</span>}
    </summary>
    <div className="space-y-3 pb-4 text-sm text-slate-600 dark:text-slate-300">
      <p>{t('library.sharing_notice')}</p>
      {error&&<p role="alert">{t('library.sharing_error')}</p>}
      {!value&&!busy&&<button type="button" onClick={()=>void load()} className="min-h-11 rounded-lg border px-3">{t('library.sync_check')}</button>}
      {busy&&<p role="status">{t('library.loading')}</p>}
      {value&&!value.enabled&&<label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/>{t('library.sharing_acknowledge')}</label>}
      {value&&<button type="button" disabled={busy||(!value.enabled&&!checked)} onClick={()=>void save(!value.enabled)} className="min-h-11 rounded-xl bg-indigo-600 px-4 font-semibold text-white disabled:opacity-50">
        {t(value.enabled?'library.sharing_disable':'library.sharing_enable')}
      </button>}
    </div>
  </details>;
}
