import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { arrayUnion, doc, getDoc, updateDoc } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { auth, db } from '../../services/firebase';
import type { Song } from '../../types';
import { isValidKey } from '../../utils/chordEngine';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { buildSongSectionNavigatorItems, parseChordsAndLyrics } from './ChordsRenderer';
import { mergeScoreDescriptors } from './scoreDescriptors';

const ScoreReader = lazy(() => import('./ScoreReader'));
const StaticScoreReader = lazy(() => import('./StaticScoreReader'));
type ScoreMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'text/plain';
type Score = {id: string; name: string; mime?: ScoreMime};
const supportedFiles: Record<string, ScoreMime> = {
  pdf:'application/pdf', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', txt:'text/plain',
};
const allowedTypes = Object.values(supportedFiles);
function fileMime(file: File): ScoreMime | undefined {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  return allowedTypes.find(type => type === file.type) || supportedFiles[extension];
}

interface MaterialsProps {
  song: Pick<Song, 'id' | 'organizationId' | 'chords'>; canEdit: boolean; close: () => void;
  onTab: (tab: {section: string; content: string; referenceKey?: string}) => void;
}
const SongMaterials: React.FC<MaterialsProps> = ({song, canEdit, close, onTab}) => {
  const {t} = useTranslation();
  const [scores, setScores] = useState<Score[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState('');
  const [referenceKey,setReferenceKey] = useState('');
  const [content, setContent] = useState('');
  const [reader, setReader] = useState<{name: string; bytes: Blob; mime: ScoreMime}>();
  const [textOpen,setTextOpen] = useState(false);
  const [textName,setTextName] = useState('');
  const [scoreText,setScoreText] = useState('');
  const sections = useMemo(() => buildSongSectionNavigatorItems(parseChordsAndLyrics(song.chords || '')), [song.chords]);
  const endpoint = '/api/song-materials/' + encodeURIComponent(song.id) + '/scores';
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
    const params = new URLSearchParams({name});
    const response = await request(endpoint + '?' + params, {method: 'POST', body: file, headers: {'content-type':mime}});
    const {id} = await response.json();
    setScores(prev => mergeScoreDescriptors(prev, [{id, name, mime}])); setMessage('saved');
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
    const tab = {section, content: content.replace(/\r\n?/g,'\n'), ...(referenceKey && isValidKey(referenceKey) ? {referenceKey} : {})};
    await updateDoc(doc(db,'songs',song.id), {tabs: arrayUnion(tab)});
    onTab(tab); setEditing(false); setContent(''); setReferenceKey(''); setMessage('saved');
  }

  return <>
    <Modal isOpen title={t('materials.title')} onClose={close} zIndexClass="z-[260]">
      <div className="space-y-4">
        {ready && scores.length === 0 && <p>{t('materials.empty')}</p>}
        {scores.map(score => <Button key={score.id + score.name} disabled={busy} onClick={() => run(async () => {
          const res = await request(endpoint + '/' + score.id);
          const bytes = await res.blob();
          const mime = allowedTypes.find(type => type === bytes.type.split(';')[0]);
          if (!mime) throw new Error('unsupported score');
          setReader({name: score.name, bytes, mime});
        })}>{score.name}</Button>)}
        {canEdit && <>
          <label className="block">{t('materials.upload')}
            <input className="block w-full py-2" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,text/plain,.pdf,.png,.jpg,.jpeg,.webp,.txt" disabled={busy} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { await upload(file); });
            }}/>
          </label>
          <p className="text-sm opacity-75">{t('materials.formats')}</p>
          <Button disabled={busy} onClick={() => setTextOpen(!textOpen)}>{t('materials.pasteScore')}</Button>
          {textOpen && <div className="space-y-3">
            <label className="block">{t('materials.scoreName')}<input className="input-base" maxLength={136} value={textName} onChange={e=>setTextName(e.target.value)} /></label>
            <label className="block">{t('materials.scoreText')}<textarea className="input-base font-mono" wrap="off" rows={8} maxLength={64000} value={scoreText} onChange={e=>setScoreText(e.target.value)} /></label>
            <Button disabled={busy || !textName.trim() || !scoreText.trim()} onClick={() => run(saveText)}>{t('materials.saveScore')}</Button>
          </div>}
          <Button disabled={busy} onClick={() => setEditing(!editing)}>{t('materials.addTab')}</Button>
          {editing && <div className="space-y-3">
            <label className="block">{t('materials.position')}<select className="input-base" value={section} onChange={e => setSection(e.target.value)}>
              <option value="">{t('materials.whole')}</option>
              {sections.map(s => <option key={s.index} value={s.displayLabel}>{s.displayLabel}</option>)}
            </select></label>
            <label className="block">{t('technicalParts.tab_reference_input')}<select className="input-base" value={referenceKey} onChange={e=>setReferenceKey(e.target.value)}>
              <option value="">{t('technicalParts.tab_reference_unspecified')}</option>
              {['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'].flatMap(key=>[key,key+'m']).map(key=><option key={key} value={key}>{key}</option>)}
            </select></label>
            <label className="block">{t('materials.paste')}<textarea wrap="off" maxLength={48000} rows={7} className="input-base font-mono" value={content} onChange={e => setContent(e.target.value)}/></label>
            <Button disabled={busy || !content.trim()} onClick={() => run(addTab)}>{t('materials.saveTab')}</Button>
          </div>}
        </>}
        <p role="status">{busy ? t('materials.working') : message && t('materials.' + message)}</p>
      </div>
    </Modal>
    {reader && <Suspense fallback={<p role="status">{t('materials.working')}</p>}>
      {reader.mime === 'application/pdf'
        ? <ScoreReader bytes={reader.bytes} name={reader.name} close={() => setReader(undefined)} />
        : <StaticScoreReader {...reader} close={() => setReader(undefined)}
            onEditCopy={canEdit && reader.mime === 'text/plain' ? (value:string) => {
              setTextName(reader.name.replace(/\.txt$/i,'') + ' - ' + t('materials.copy'));
              setScoreText(value); setTextOpen(true); setReader(undefined);
            } : undefined} />}
    </Suspense>}
  </>;
}

export default SongMaterials;
