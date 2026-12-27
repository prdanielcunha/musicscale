import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock, CheckCircle2, Copy, Layers3, Radio, UserPlus, Volume2,
} from 'lucide-react';
import type { Instrument, Role, Scale, Song, UserProfile } from '../../types';
import {
  buildLivePlan, buildMedleyPlan, buildRehearsalPlan, parseInviteRequest,
  speakShort, type InvitePlan,
} from '../../lib/smartAssistant/completeStudio';
import type { AssistantProblemId } from '../../lib/smartAssistant/easyInput';

export type CompleteMode = 'medley' | 'live' | 'rehearsal' | 'inviteSmart';
export interface CompleteStudioActions {
  saveMedley?: (plan: NonNullable<ReturnType<typeof buildMedleyPlan>>) => Promise<void>;
  startLive?: (scaleId: string, mode: 'worship' | 'rehearsal', songIds: string[]) => Promise<void>;
  saveRehearsal?: (scaleId: string, date: string, time: string) => Promise<void>;
  createInviteLink?: (plan: InvitePlan) => Promise<string>;
}
interface Props {
  mode: CompleteMode; initialText?: string; organizationId: string;
  canManageScales: boolean; canManageMembers: boolean;
  users: UserProfile[]; instruments: Instrument[]; roles?: Role[];
  scales: Scale[]; songs: Song[]; actions?: CompleteStudioActions;
  onLog: (problemId: AssistantProblemId, actionExecuted?: string) => void;
  onBack: () => void; onAfterAction?: () => void; onNavigate: (path: string) => void;
}
const card = 'rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]';
const primary = 'w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-40';
const ghost = 'w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10';
const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/[0.06] dark:text-white';

export const CompleteStudioPanel: React.FC<Props> = (props) => {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [notice, setNotice] = useState('');
  const [inviteText, setInviteText] = useState(props.initialText || '');
  const [invitePlan, setInvitePlan] = useState<InvitePlan | undefined>();
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const medley = useMemo(() => buildMedleyPlan(props), [props.scales, props.songs, props.organizationId]);
  const live = useMemo(() => buildLivePlan(props), [props.scales, props.songs, props.organizationId]);
  const rehearsal = useMemo(() => buildRehearsalPlan(props), [props.scales, props.songs, props.organizationId]);
  const speak = (text: string) => speakShort(text, i18n.language || 'pt-BR');
  const run = async (fn: () => Promise<void>, success: string, problem: AssistantProblemId, action: string) => {
    if (busy) return; setBusy(true); setNotice('');
    try {
      await fn(); setDone(success); props.onLog(problem, action); props.onAfterAction?.();
    } catch { setNotice(t('smartAssistant.completeFailed')); }
    finally { setBusy(false); }
  };
  const songList = (songs: Song[]) => (
    <ol className="space-y-2">
      {songs.map((song, index) => (
        <li key={song.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
          <span><b>{index + 1}. {song.title}</b>
            {(song.originGlobalSongId || song.isNew) && (
              <span className="ml-2 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-cyan-600 dark:text-cyan-300">
                {t('smartAssistant.completeLibraryViva')}
              </span>
            )}
          </span>
          <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">
            {song.selectedKey || song.key || '—'}{song.bpm ? ` · ${song.bpm} BPM` : ''}
          </span>
        </li>
      ))}
    </ol>
  );
  const header = (icon: React.ReactNode, title: string, hint: string, spoken: string) => (
    <>
      <p className="flex items-center gap-2 text-sm font-black">{icon}{title}</p>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{hint}</p>
      <button type="button" className={ghost} onClick={() => speak(spoken)}>
        <Volume2 className="mr-2 inline h-4 w-4 text-cyan-500" aria-hidden />
        {t('smartAssistant.completeSpeak')}
      </button>
    </>
  );
  return (
    <div className="space-y-3">
      {notice && <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">{notice}</p>}
      {done ? (
        <>
          <p className="flex items-center gap-2 text-sm font-black">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />{done}
          </p>
          {inviteUrl && (
            <>
              <p className="break-all rounded-2xl bg-slate-50 p-3 text-xs dark:bg-white/[0.04]">{inviteUrl}</p>
              <button type="button" className={primary} onClick={async () => {
                try { await navigator.clipboard.writeText(inviteUrl); setCopied(true); } catch { setNotice(t('smartAssistant.completeFailed')); }
              }}>
                <Copy className="mr-2 inline h-4 w-4" aria-hidden />
                {copied ? t('smartAssistant.humanCopiedMessage') : t('smartAssistant.completeInviteCopy')}
              </button>
              <a className={`${ghost} block text-center`} target="_blank" rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(inviteUrl)}`}>
                {t('smartAssistant.completeInviteWhatsApp')}
              </a>
            </>
          )}
        </>
      ) : props.mode === 'medley' ? (
        <>
          {header(<Layers3 className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.completeMedleyTitle'), t('smartAssistant.completeMedleyHint'),
            t('smartAssistant.completeMedleyHint'))}
          {!medley ? <p className="text-sm">{t('smartAssistant.completeNeedSongs')}</p> : (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{t('smartAssistant.completePreview')}</b> · {medley.reason}</p>
              {songList(medley.songs)}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {medley.scale
                  ? t('smartAssistant.completeMedleyScale', { date: medley.scale.date })
                  : t('smartAssistant.completeMedleyNoScale')}
              </p>
              <button type="button" className={primary}
                disabled={busy || !props.canManageScales || !props.actions?.saveMedley}
                onClick={() => void run(
                  () => props.actions!.saveMedley!(medley),
                  t('smartAssistant.completeMedleyDone'), 'create_scale_event', 'medley_created')}>
                {t('smartAssistant.completeConfirmSave')}
              </button>
            </div>
          )}
        </>
      ) : props.mode === 'live' ? (
        <>
          {header(<Radio className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.completeLiveTitle'), t('smartAssistant.completeLiveHint'),
            t('smartAssistant.completeLiveHint'))}
          {!live ? <p className="text-sm">{t('smartAssistant.completeNeedScale')}</p> : (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{live.scale.date} · {live.scale.time || ''}</b></p>
              {songList(live.songs)}
              <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                {live.cues.map((cue) => <li key={cue}>• {cue}</li>)}
              </ul>
              <button type="button" className={primary}
                disabled={busy || !props.canManageScales || !props.actions?.startLive}
                onClick={() => void run(
                  () => props.actions!.startLive!(live.scale.id, 'worship', live.songs.map((s) => s.id)),
                  t('smartAssistant.completeLiveDone'), 'create_scale_event', 'live_started')}>
                {t('smartAssistant.completeLiveStart')}
              </button>
              <button type="button" className={ghost} onClick={() => props.onNavigate(`/scales/${live.scale.id}`)}>
                {t('smartAssistant.openScale')}
              </button>
            </div>
          )}
        </>
      ) : props.mode === 'rehearsal' ? (
        <>
          {header(<CalendarClock className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.completeRehearsalTitle'), t('smartAssistant.completeRehearsalHint'),
            t('smartAssistant.completeRehearsalHint'))}
          {!rehearsal ? <p className="text-sm">{t('smartAssistant.completeNeedScale')}</p> : (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{t('smartAssistant.completePreview')}</b> · {rehearsal.rehearsalDate} · {rehearsal.rehearsalTime}</p>
              {songList(rehearsal.songs)}
              <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                {rehearsal.checklist.map((item) => <li key={item}>• {item}</li>)}
              </ul>
              <button type="button" className={primary}
                disabled={busy || !props.canManageScales || !props.actions?.saveRehearsal}
                onClick={() => void run(
                  () => props.actions!.saveRehearsal!(rehearsal.scale.id, rehearsal.rehearsalDate, rehearsal.rehearsalTime),
                  t('smartAssistant.completeRehearsalDone'), 'create_scale_event', 'rehearsal_saved')}>
                {t('smartAssistant.completeConfirmSave')}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          {header(<UserPlus className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.completeInviteTitle'), t('smartAssistant.completeInviteHint'),
            t('smartAssistant.completeInviteHint'))}
          <textarea value={inviteText} onChange={(e) => setInviteText(e.target.value)} rows={3}
            className={input} aria-label={t('smartAssistant.completeInviteTitle')}
            placeholder={t('smartAssistant.completeInvitePlaceholder')} />
          <button type="button" className={primary} disabled={!inviteText.trim()}
            onClick={() => setInvitePlan(parseInviteRequest(inviteText, props.instruments, props.roles || []) || undefined)}>
            {t('smartAssistant.createUnderstood')} →
          </button>
          {invitePlan && (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{t('smartAssistant.completePreview')}</b></p>
              <p className="text-sm">{invitePlan.name || t('smartAssistant.completeInviteNoName')} · {invitePlan.roleName}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {invitePlan.email || t('smartAssistant.completeInviteLinkOnly')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.completeInviteNoSend')}</p>
              <button type="button" className={primary}
                disabled={busy || !props.canManageMembers || !props.actions?.createInviteLink}
                onClick={() => void run(async () => {
                  setInviteUrl(await props.actions!.createInviteLink!(invitePlan));
                }, t('smartAssistant.completeInviteDone'), 'invite', 'invite_link_created')}>
                {t('smartAssistant.completeInviteCreate')}
              </button>
            </div>
          )}
        </>
      )}
      <button type="button" className={ghost} onClick={props.onBack}>{t('smartAssistant.back')}</button>
    </div>
  );
};
