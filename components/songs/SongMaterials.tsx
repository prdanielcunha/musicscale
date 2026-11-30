import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { arrayUnion, doc, getDoc, updateDoc } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { auth, db } from '../../services/firebase';
import type { Song } from '../../types';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { buildSongSectionNavigatorItems, parseChordsAndLyrics } from './ChordsRenderer';

const ScoreReader = lazy(() => import('./ScoreReader'));
type Score = {id: string; name: string};

interface MaterialsProps {
  song: Pick<Song, 'id' | 'organizationId' | 'chords'>; canEdit: boolean; close: () => void;
  onTab: (tab: {section: string; content: string}) => void;
}
const SongMaterials: React.FC<MaterialsProps> = ({song, canEdit, close, onTab}) => {
  const {t} = useTranslation();
  const [scores, setScores] = useState<Score[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState('');
  const [content, setContent] = useState('');
  const [reader, setReader] = useState<{name: string; bytes: Blob}>();
  const sections = useMemo(() => buildSongSectionNavigatorItems(parseChordsAndLyrics(song.chords || '')), [song.chords]);
  const endpoint = '/api/song-materials/' + encodeURIComponent(song.id) + '/scores';
  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'songs', song.id)).then(snapshot => {
      if (active) { setScores(snapshot.data()?.scores || []); setReady(true); }
    }).catch(() => { if (active) setMessage('error'); });
    return () => { active = false; };
  }, [song.id, song.organizationId]);

  async function run(action: () => Promise<void>) {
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
  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024 || !(await file.slice(0,5).text()).startsWith('%PDF-')) { setMessage('invalidPdf'); return; }
    const name = file.name.slice(0,140);
    const params = new URLSearchParams({name});
    const response = await request(endpoint + '?' + params, {method: 'POST', body: file, headers: {'content-type':'application/pdf'}});
    const {id} = await response.json();
    setScores(prev => [...prev.filter(s => s.id !== id || s.name !== name), {id, name}]); setMessage('saved');
  }
  async function addTab() {
    const tab = {section, content: content.replace(/\r\n?/g,'\n')};
    await updateDoc(doc(db,'songs',song.id), {tabs: arrayUnion(tab)});
    onTab(tab); setEditing(false); setContent(''); setMessage('saved');
  }

  return <>
    <Modal isOpen title={t('materials.title')} onClose={close} zIndexClass="z-[260]">
      <div className="space-y-4">
        {ready && scores.length === 0 && <p>{t('materials.empty')}</p>}
        {scores.map(score => <Button key={score.id + score.name} disabled={busy} onClick={() => run(async () => {
          const res = await request(endpoint + '/' + score.id);
          setReader({name: score.name, bytes: await res.blob()});
        })}>{score.name}</Button>)}
        {canEdit && <>
          <label className="block">{t('materials.upload')}
            <input className="block w-full py-2" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(() => upload(file));
            }}/>
          </label>
          <Button disabled={busy} onClick={() => setEditing(!editing)}>{t('materials.addTab')}</Button>
          {editing && <div className="space-y-3">
            <label className="block">{t('materials.position')}<select className="input-base" value={section} onChange={e => setSection(e.target.value)}>
              <option value="">{t('materials.whole')}</option>
              {sections.map(s => <option key={s.index} value={s.displayLabel}>{s.displayLabel}</option>)}
            </select></label>
            <label className="block">{t('materials.paste')}<textarea wrap="off" maxLength={48000} rows={7} className="input-base font-mono" value={content} onChange={e => setContent(e.target.value)}/></label>
            <Button disabled={busy || !content.trim()} onClick={() => run(addTab)}>{t('materials.saveTab')}</Button>
          </div>}
        </>}
        <p role="status">{busy ? t('materials.working') : message && t('materials.' + message)}</p>
      </div>
    </Modal>
    {reader && <Suspense fallback={<p role="status">{t('materials.working')}</p>}>
      <ScoreReader {...reader} close={() => setReader(undefined)} />
    </Suspense>}
  </>;
}

export default SongMaterials;
