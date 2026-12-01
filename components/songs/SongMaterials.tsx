import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { arrayUnion, doc, getDoc, updateDoc } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { ChevronRight, FileImage, FileMusic, FileText, Guitar, Upload } from 'lucide-react';
import { auth, db } from '../../services/firebase';
import type { Song, TablatureSetup, ScoreDescriptor, ScoreInstrument } from '../../types';
import { SCORE_INSTRUMENTS, SCORE_KEYS, parseScoreMetadata, scoreIdentity } from '../../utils/scoreMetadata';
import { MusicalNote, formatMusicalNote } from '../common/MusicalNote';
import { parseTabTuning } from '../../utils/tablatureTranspose';
import { isValidKey, areKeysEnharmonicallyEquivalent } from '../../utils/chordEngine';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { buildSongSectionNavigatorItems, parseChordsAndLyrics } from './ChordsRenderer';
import { mergeScoreDescriptors } from './scoreDescriptors';
import type { ScoreScope } from '../../services/offline/scoreStorage';

const ScoreReader = lazy(() => import('./ScoreReader'));
const StaticScoreReader = lazy(() => import('./StaticScoreReader'));
type ScoreMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'text/plain';
type Score = ScoreDescriptor;
const supportedFiles: Record<string, ScoreMime> = {
  pdf:'application/pdf', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', txt:'text/plain',
};
const allowedTypes = Object.values(supportedFiles);
const materialAction = 'flex min-h-12 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-2.5 py-2 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-violet-300/10 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-violet-300';
function fileMime(file: File): ScoreMime | undefined {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  return allowedTypes.find(type => type === file.type) || supportedFiles[extension];
}

interface MaterialsProps {
  song: Pick<Song, 'id' | 'organizationId' | 'chords' | 'scores'>; offlineScope?: ScoreScope; performanceKey?: string; canEdit: boolean; close: () => void;
  onScoresChange?: (scores: ScoreDescriptor[]) => void;
  onTab: (tab: {section: string; content: string; referenceKey?: string; setup?: TablatureSetup}) => void;
}
const SongMaterials: React.FC<MaterialsProps> = ({song, offlineScope, performanceKey, canEdit, close, onScoresChange, onTab}) => {
  const {t} = useTranslation();
  const [scores, setScores] = useState<Score[]>(() => navigator.onLine ? song.scores || [] : []);
  const [offlineIds,setOfflineIds]=useState<string[]>([]);
  const scopeValid=!!offlineScope&&offlineScope.songId===song.id&&offlineScope.organizationId===song.organizationId&&offlineScope.userId===auth.currentUser?.uid;
  const scopeRef=React.useRef(offlineScope);
  scopeRef.current=scopeValid?offlineScope:undefined;
  const activeScope=scopeValid?offlineScope:undefined;
  const [instrumentFilter,setInstrumentFilter]=useState('');
  const [scoreInstrument,setScoreInstrument]=useState<ScoreInstrument|''>('');
  const [writtenKey,setWrittenKey]=useState('');
  const [scoreCapo,setScoreCapo]=useState('');
  const visibleScores=scores.filter(score=>!instrumentFilter||score.instrument===instrumentFilter||(!score.instrument&&instrumentFilter==='unknown'));
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState('');
  const [referenceKey,setReferenceKey] = useState('');
  const [setupOpen,setSetupOpen] = useState(false);
  const [tuning,setTuning] = useState('');
  const [capo,setCapo] = useState(0);
  const [maxFret,setMaxFret] = useState(24);
  const tuningInvalid=!!tuning.trim()&&!parseTabTuning(tuning);
  const [content, setContent] = useState('');
  const [reader, setReader] = useState<{name: string; bytes: Blob; mime: ScoreMime; descriptor:Score}>();
  const [textOpen,setTextOpen] = useState(false);
  const [textName,setTextName] = useState('');
  const [scoreText,setScoreText] = useState('');
  const sections = useMemo(() => buildSongSectionNavigatorItems(parseChordsAndLyrics(song.chords || '')), [song.chords]);
  const endpoint = '/api/song-materials/' + encodeURIComponent(song.id) + '/scores';
  const fileInput = React.useRef<HTMLInputElement>(null);
  useEffect(() => { if (ready) onScoresChange?.(scores); }, [ready, scores, onScoresChange]);
  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'songs', song.id)).then(snapshot => {
      if (active) {
        // A slow initial read can finish after a successful upload. Do not erase
        // materials already acknowledged by the upload API in this session.
        const stored: Score[] = snapshot.data()?.scores || [];
        setScores(current => mergeScoreDescriptors(stored, current));
        setReady(true);
      }
    }).catch(() => { if (active) setMessage('error'); });
    return () => { active = false; };
  }, [song.id, song.organizationId]);
  useEffect(()=>{
    let active=true;
    setOfflineIds([]);
    setReader(undefined);
    if(activeScope)void import('../../services/offline/scoreStorage').then(async storage=>{
      const ids=await storage.listOfflineScoreIds(activeScope);
      if(active){setOfflineIds(ids);if(!navigator.onLine){setScores(current=>mergeScoreDescriptors((song.scores||[]).filter(score=>ids.includes(score.id)),current));setReady(true);}}
    }).catch(()=>{});
    return ()=>{active=false;};
  },[activeScope?.userId,activeScope?.organizationId,activeScope?.songId]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setMessage('');
    try { await action(); } catch { setMessage('error'); } finally { setBusy(false); }
  }
  async function request(url: string, options?: RequestInit) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('auth');
    const response = await fetch(url, {...options, headers: {authorization: 'Bearer ' + token, ...options?.headers}});
    if (!response.ok) throw new Error('score');
    return response;
  }
  function sameScope(scope:ScoreScope):boolean {
    const now=scopeRef.current;
    return !!now&&now.userId===scope.userId&&now.organizationId===scope.organizationId&&now.songId===scope.songId&&auth.currentUser?.uid===scope.userId;
  }
  async function fetchScore(score:Score) {
    const res=await request(endpoint+'/'+score.id);
    const bytes=await res.blob();
    const mime=allowedTypes.find(type=>type===bytes.type.split(';')[0]);
    if(!mime)throw Error('unsupported score');
    return {bytes:bytes.slice(0,bytes.size,mime),mime};
  }
  async function openScore(score:Score) {
    // Online reads must reauthorize; never fall back to disk after an HTTP denial.
    if(navigator.onLine){
      const {bytes,mime}=await fetchScore(score);
      setReader({name:score.name,bytes,mime,descriptor:score});
      return;
    }
    const scope=activeScope;
    if(!scope||!sameScope(scope)||!(song.scores||[]).some(item=>scoreIdentity(item)===scoreIdentity(score)))throw Error('offline scope');
    const storage=await import('../../services/offline/scoreStorage');
    const bytes=await storage.readOfflineScore(scope,score.id);
    const mime=allowedTypes.find(type=>type===bytes?.type);
    if(!bytes||!mime||!sameScope(scope))throw Error('offline unavailable');
    setReader({name:score.name,bytes,mime,descriptor:score});
  }
  async function prepareOffline(score:Score) {
    const scope=activeScope;
    if(!scope||!sameScope(scope)||!navigator.onLine)throw Error('offline scope');
    const {bytes,mime}=await fetchScore(score);
    if(!sameScope(scope))throw Error('offline scope');
    if(mime==='application/pdf'){
      const reader=await import('./ScoreReader');
      if(!await reader.prepareScoreReaderOffline()){setMessage('offlineReaderUnavailable');return;}
    }else{
      const reader=await import('./StaticScoreReader');
      if(!await reader.prepareStaticReaderOffline()){setMessage('offlineReaderUnavailable');return;}
    }
    const storage=await import('../../services/offline/scoreStorage');
    if(!sameScope(scope))throw Error('offline scope');
    await storage.saveOfflineScore(scope,score.id,bytes);
    if(!sameScope(scope)){await storage.removeOfflineScore(scope,score.id);throw Error('offline scope');}
    setOfflineIds(await storage.listOfflineScoreIds(scope));setMessage('offlineSaved');
  }
  async function upload(file: File): Promise<boolean> {
    const mime = fileMime(file);
    if (!mime || !file.size || file.size > (mime === 'text/plain' ? 256 * 1024 : 10 * 1024 * 1024)) {
      setMessage('invalidFile'); return false;
    }
    if (mime === 'application/pdf' && !(await file.slice(0,5).text()).startsWith('%PDF-')) {
      setMessage('invalidPdf'); return false;
    }
    const name = file.name.trim().slice(0,140);
    if (!name) { setMessage('invalidFile'); return false; }
    const metadata=parseScoreMetadata({instrument:scoreInstrument,writtenKey,capo:scoreCapo});
    if(!metadata){setMessage('invalidFile');return false;}
    const params = new URLSearchParams({name});
    if(metadata.instrument)params.set('instrument',metadata.instrument);
    if(metadata.writtenKey)params.set('writtenKey',metadata.writtenKey);
    if(metadata.capo!==undefined)params.set('capo',String(metadata.capo));
    const response = await request(endpoint + '?' + params, {method: 'POST', body: file, headers: {'content-type':mime}});
    const {id} = await response.json();
    setScores(prev => mergeScoreDescriptors(prev, [{id, name, mime,...metadata}])); setReady(true); setMessage('saved');
    return true;
  }
  async function saveText() {
    if (!scoreText.trim() || !textName.trim()) return;
    const name = textName.trim().replace(/\.txt$/i,'').slice(0,136) + '.txt';
    if (await upload(new File([scoreText.replace(/\r\n?/g,'\n')],name,{type:'text/plain'}))) {
      setTextOpen(false); setScoreText(''); setTextName('');
    }
  }
  async function addTab() {
    if(setupOpen && (tuningInvalid || capo>maxFret))return;
    const parsedTuning=parseTabTuning(tuning);
    const setup:TablatureSetup={...(parsedTuning?{tuning:parsedTuning}:{}),capo,maxFret};
    const tab = {section, content: content.replace(/\r\n?/g,'\n'), ...(referenceKey && isValidKey(referenceKey) ? {referenceKey} : {}), ...(setupOpen?{setup}:{})};
    await updateDoc(doc(db,'songs',song.id), {tabs: arrayUnion(tab)});
    onTab(tab); setEditing(false); setContent(''); setReferenceKey(''); setSetupOpen(false); setTuning(''); setCapo(0); setMaxFret(24); setMessage('saved');
  }

  return <>
    <Modal isOpen title={
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl border border-violet-300/25 bg-violet-300/12 text-violet-200"><FileMusic size={21} aria-hidden="true" /></span>
        <h3 className="text-lg font-semibold tracking-tight text-white">{t('materials.title')}</h3>
      </div>
    } onClose={close} maxWidth="max-w-lg" zIndexClass="z-[260]">
      <div className="space-y-4 text-slate-100">
        {ready && scores.length === 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.055] text-slate-400"><FileMusic size={19} aria-hidden="true" /></span>
            <p className="text-sm text-slate-300">{t('materials.empty')}</p>
          </div>
        )}
        {scores.length>1 && <label className="block space-y-1.5 text-xs font-medium text-slate-300">{t('materials.filterInstrument')}<select className="input-base" value={instrumentFilter} onChange={e=>setInstrumentFilter(e.target.value)}>
          <option value="">{t('materials.allInstruments')}</option>
          <option value="unknown">{t('materials.unspecified')}</option>
          {SCORE_INSTRUMENTS.map(item=><option key={item} value={item}>{t('technicalParts.instrument.'+item)}</option>)}
        </select></label>}
        {ready && scores.length>0 && visibleScores.length===0 && <p>{t('materials.noMatchingMaterials')}</p>}
        {visibleScores.map(score => {
          const extension = score.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
          const mime = score.mime || (extension ? supportedFiles[extension] : undefined);
          const FormatIcon = mime?.startsWith('image/') ? FileImage : mime === 'text/plain' ? FileText : FileMusic;
          const format = mime === 'application/pdf' ? 'PDF' : extension && supportedFiles[extension] ? extension.toUpperCase() : undefined;
          return <article key={scoreIdentity(score)} className="overflow-hidden rounded-2xl border border-white/10 bg-[#15151f]">
            <button type="button" disabled={busy} aria-label={score.name} onClick={() => void run(()=>openScore(score))}
              className="flex min-h-[68px] w-full items-center gap-3 p-3 text-left transition-colors hover:bg-violet-300/10 disabled:opacity-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-300">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-violet-300/12 text-violet-200"><FormatIcon size={22} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block break-words text-sm font-semibold">{score.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                  {format && <span className="font-semibold text-violet-200">{format}</span>}
                  {score.instrument && <span>{t('technicalParts.instrument.'+score.instrument)}</span>}
                  {score.writtenKey && <span>{t('materials.writtenKey')} <MusicalNote value={score.writtenKey}/></span>}
                  {score.capo!==undefined && <span>{t('technicalParts.tab_capo')} {score.capo}</span>}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden="true" className="shrink-0 text-slate-400" />
            </button>
            {score.writtenKey && performanceKey && isValidKey(performanceKey) &&
              !areKeysEnharmonicallyEquivalent(score.writtenKey,performanceKey) &&
              <p className="mx-3 mb-3 rounded-lg bg-amber-300/10 px-2.5 py-2 text-xs font-medium text-amber-200">{t('materials.scoreKeyDifference',{written:formatMusicalNote(score.writtenKey),current:formatMusicalNote(performanceKey)})}</p>}
            {activeScope && <div className="flex flex-wrap items-center gap-x-3 border-t border-white/[0.07] px-3 py-2">
              {offlineIds.includes(score.id)?<>
                <span className="text-sm">{t('materials.offlineSaved')}</span>
                <Button disabled={busy} onClick={()=>run(async()=>{
                  const scope=activeScope;
                  const storage=await import('../../services/offline/scoreStorage');
                  await storage.removeOfflineScore(scope,score.id);
                  if(sameScope(scope))setOfflineIds(await storage.listOfflineScoreIds(scope));
                })}>{t('materials.removeOffline')}</Button>
                <Button disabled={busy||!navigator.onLine} onClick={()=>run(()=>prepareOffline(score))}>{t('materials.refreshOffline')}</Button>
              </>:<Button disabled={busy||!navigator.onLine} onClick={()=>run(()=>prepareOffline(score))}>{t('materials.prepareOffline')}</Button>}
            </div>}
          </article>;
        })}
        {canEdit && <>
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3">
            <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-200 px-3 py-2 text-sm font-semibold text-violet-950 transition-colors hover:bg-violet-100 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300">
              <Upload size={17} aria-hidden="true" />{t('materials.upload')}
            </button>
            <input ref={fileInput} aria-label={t('materials.upload')} hidden type="file" accept="application/pdf,image/png,image/jpeg,image/webp,text/plain,.pdf,.png,.jpg,.jpeg,.webp,.txt" disabled={busy} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { await upload(file); });
            }}/>
            <p className="mt-2 px-1 text-xs leading-relaxed text-slate-400">{t('materials.formats')}</p>
            <details className="group mt-2 border-t border-white/10 px-1">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-slate-300 [&::-webkit-details-marker]:hidden">{t('materials.scoreMetadata')}<ChevronRight size={15} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-90" /></summary>
              <div className="space-y-3 pt-2">
                <label className="block">{t('materials.instrument')}<select className="input-base" value={scoreInstrument} onChange={e=>setScoreInstrument(e.target.value as ScoreInstrument|'')}>
                  <option value="">{t('materials.unspecified')}</option>
                  {SCORE_INSTRUMENTS.map(item=><option key={item} value={item}>{t('technicalParts.instrument.'+item)}</option>)}
                </select></label>
                <label className="block">{t('materials.writtenKey')}<select className="input-base" value={writtenKey} onChange={e=>setWrittenKey(e.target.value)}>
                  <option value="">{t('materials.unspecified')}</option>
                  {SCORE_KEYS.map(key=><option key={key} value={key}>{formatMusicalNote(key)}</option>)}
                </select></label>
                <label className="block">{t('technicalParts.tab_capo')}<select className="input-base" value={scoreCapo} onChange={e=>setScoreCapo(e.target.value)}>
                  <option value="">{t('materials.unspecified')}</option>
                  {Array.from({length:13},(_,i)=><option key={i} value={i}>{i}</option>)}
                </select></label>
                <p className="text-sm opacity-75">{t('materials.scoreMetadataHelp')}</p>
              </div>
            </details>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={materialAction} disabled={busy} aria-expanded={textOpen} onClick={() => { setEditing(false); setTextOpen(!textOpen); }}>
              <FileText size={16} className="shrink-0 text-violet-200" aria-hidden="true" />{t('materials.pasteScore')}
            </button>
            <button type="button" className={materialAction} disabled={busy} aria-expanded={editing} onClick={() => { setTextOpen(false); setEditing(!editing); }}>
              <Guitar size={16} className="shrink-0 text-violet-200" aria-hidden="true" />{t('materials.addTab')}
            </button>
          </div>
          {textOpen && <div className="space-y-3 rounded-xl border border-white/10 p-3 text-sm">
            <label className="block">{t('materials.scoreName')}<input className="input-base" maxLength={136} value={textName} onChange={e=>setTextName(e.target.value)} /></label>
            <label className="block">{t('materials.scoreText')}<textarea className="input-base font-mono" wrap="off" rows={8} maxLength={64000} value={scoreText} onChange={e=>setScoreText(e.target.value)} /></label>
            <Button disabled={busy || !textName.trim() || !scoreText.trim()} onClick={() => run(saveText)}>{t('materials.saveScore')}</Button>
          </div>}
          {editing && <div className="space-y-3 rounded-xl border border-white/10 p-3 text-sm">
            <label className="block">{t('materials.position')}<select className="input-base" value={section} onChange={e => setSection(e.target.value)}>
              <option value="">{t('materials.whole')}</option>
              {sections.map(s => <option key={s.index} value={s.displayLabel}>{s.displayLabel}</option>)}
            </select></label>
            <label className="block">{t('technicalParts.tab_reference_input')}<select className="input-base" value={referenceKey} onChange={e=>setReferenceKey(e.target.value)}>
              <option value="">{t('technicalParts.tab_reference_unspecified')}</option>
              {['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'].flatMap(key=>[key,key+'m']).map(key=><option key={key} value={key}>{key}</option>)}
            </select></label>
            <Button disabled={busy} onClick={()=>setSetupOpen(value=>!value)}>{t('technicalParts.tab_setup')}</Button>
            {setupOpen && <div className="space-y-3 border-l pl-3">
              <label className="block">{t('technicalParts.tab_tuning')}<input className="input-base" placeholder="E4 B3 G3 D3 A2 E2" value={tuning} onChange={e=>setTuning(e.target.value)} maxLength={48} aria-invalid={tuningInvalid}/></label>
              <p className="text-sm opacity-75">{t('technicalParts.tab_tuning_help')}</p>
              {tuningInvalid && <p role="alert">{t('technicalParts.tab_tuning_invalid')}</p>}
              <label className="block">{t('technicalParts.tab_capo')}<select className="input-base" value={capo} onChange={e=>setCapo(Number(e.target.value))}>{Array.from({length:13},(_,i)=><option key={i} value={i}>{i}</option>)}</select></label>
              <label className="block">{t('technicalParts.tab_frets')}<select className="input-base" value={maxFret} onChange={e=>setMaxFret(Number(e.target.value))}>{Array.from({length:21},(_,i)=>i+16).map(n=><option key={n} value={n}>{n}</option>)}</select></label>
            </div>}
            <label className="block">{t('materials.paste')}<textarea wrap="off" maxLength={48000} rows={7} className="input-base font-mono" value={content} onChange={e => setContent(e.target.value)}/></label>
            <Button disabled={busy || !content.trim() || (setupOpen && (tuningInvalid || capo>maxFret))} onClick={() => run(addTab)}>{t('materials.saveTab')}</Button>
          </div>}
        </>}
        {(busy || message || !ready) && <p role="status" className="text-sm text-slate-300">
          {busy || !message ? t('materials.working') : t('materials.' + message)}
        </p>}
      </div>
    </Modal>
    {reader && <Suspense fallback={<p role="status">{t('materials.working')}</p>}>
      {reader.mime === 'application/pdf'
        ? <ScoreReader bytes={reader.bytes} name={reader.name} close={() => setReader(undefined)} />
        : <StaticScoreReader {...reader} close={() => setReader(undefined)}
            onEditCopy={canEdit && reader.mime === 'text/plain' ? (value:string) => {
              setTextName(reader.name.replace(/\.txt$/i,'') + ' - ' + t('materials.copy'));
              setScoreInstrument(reader.descriptor.instrument??''); setWrittenKey(reader.descriptor.writtenKey??''); setScoreCapo(reader.descriptor.capo===undefined?'':String(reader.descriptor.capo));
              setScoreText(value); setEditing(false); setTextOpen(true); setReader(undefined);
            } : undefined} />}
    </Suspense>}
  </>;
}

export default SongMaterials;
