import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarCheck2, CheckCircle2, Copy, HeartHandshake, Music2, Share2,
  Sprout, Sun, Users,
} from 'lucide-react';
import type {
  BandMember, BandScale, EventType, FixedBandScale, Instrument, Location,
  Scale, Song, UserProfile,
} from '../../types';
import {
  buildMinisterReport, buildSundayReadyPlan, buildTeamHealth, nextSundayDate,
  onboardingState, type PersonLoad,
} from '../../lib/smartAssistant/beta7Studio';
import {
  buildCreateScalePlan, executeCreateScalePlan, executePublishCreatedScale,
  type CreateScalePlan,
} from '../../lib/smartAssistant/createStudio';
import { readApprovedKnowledgeLocally } from '../../lib/smartAssistant/completeStudio';
import type { CreateStudioActions } from './CreateStudioPanel';
import type { AssistantProblemId } from '../../lib/smartAssistant/easyInput';

export type Beta7Mode = 'sunday' | 'team' | 'report' | 'onboarding';
interface Props {
  mode: Beta7Mode; organizationId: string; organizationName?: string;
  canManageScales: boolean; canManageMembers: boolean; canManageSongs: boolean;
  users: UserProfile[]; instruments: Instrument[]; formations: FixedBandScale[];
  scales: Scale[]; bandScales: BandScale[]; songs: Song[];
  eventTypes: EventType[]; locations: Location[];
  responsesByScaleId?: Record<string, Array<{ userId: string; status: string }>>;
  actions?: CreateStudioActions;
  onLog: (problemId: AssistantProblemId, actionExecuted?: string) => void;
  onAfterAction?: () => void;
}
const card = 'rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]';
const primary = 'w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-40';
const ghost = 'w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10';
const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/[0.06] dark:text-white';

export const Beta7StudioPanel: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [savedDraft, setSavedDraft] = useState<{ scaleId: string; bandScaleId: string } | null>(null);
  const [published, setPublished] = useState(false);
  const [copied, setCopied] = useState(false);
  const eventTypeId = props.eventTypes[0]?.id;
  const locationId = props.locations[0]?.id;
  const base = {
    organizationId: props.organizationId, formations: props.formations,
    scales: props.scales, bandScales: props.bandScales, songs: props.songs,
    eventTypeId, locationId,
  };
  const sunday = useMemo(() => buildSundayReadyPlan({
    ...base,
    responses: Object.values(props.responsesByScaleId || {})
      .flat() as Array<{ userId: string; status: string }>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [props.organizationId, props.formations, props.scales, props.bandScales, props.songs, eventTypeId, locationId]);
  const team = useMemo(() => buildTeamHealth({ ...base, users: props.users }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.organizationId, props.users, props.formations, props.scales, props.bandScales, props.songs, eventTypeId, locationId]);
  const report = useMemo(() => buildMinisterReport({
    ...base, users: props.users, organizationName: props.organizationName,
    approvedCustoms: readApprovedKnowledgeLocally(props.organizationId).map((k) => k.answer),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [props.organizationId, props.users, props.formations, props.scales, props.bandScales, props.songs]);
  const onboarding = useMemo(() => onboardingState(base),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.organizationId, props.formations, props.scales, props.songs]);

  const nameOf = (uid: string) =>
    props.users.find((u) => u.uid === uid)?.displayName || t('smartAssistant.beta7Member');
  const roleOf = (instrumentId: string) =>
    props.instruments.find((i) => i.id === instrumentId)?.name || instrumentId;
  const assignmentsList = (assignments: BandMember[]) => (
    <ul className="space-y-1.5">
      {assignments.map((a) => (
        <li key={`${a.userId}:${a.instrumentId}`}
          className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
          <b>{nameOf(a.userId)}</b>
          <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">{roleOf(a.instrumentId)}</span>
        </li>
      ))}
    </ul>
  );

  const saveDraft = async (plan: CreateScalePlan | null, action: string) => {
    if (!plan || !props.actions || busy) return;
    setBusy(true); setNotice('');
    try {
      const result = await executeCreateScalePlan({
        plan, confirmationToken: plan.confirmationToken,
        organizationId: props.organizationId,
        canManageScales: props.canManageScales,
        canManageMembers: props.canManageMembers,
        users: props.users, actions: props.actions,
      });
      if (!result.ok || !result.scaleId || !result.bandScaleId) throw new Error(result.errorCode);
      setSavedDraft({ scaleId: result.scaleId, bandScaleId: result.bandScaleId });
      props.onLog('create_scale_event', action);
      props.onAfterAction?.();
    } catch { setNotice(t('smartAssistant.completeFailed')); }
    finally { setBusy(false); }
  };
  const publishSaved = async () => {
    if (!savedDraft || !props.actions || busy) return;
    setBusy(true); setNotice('');
    try {
      const result = await executePublishCreatedScale({
        ...savedDraft, explicitPublishConfirmation: true,
        publish: props.actions.publishScale, getScale: props.actions.getScale,
      });
      if (!result.ok) throw new Error(result.errorCode);
      setPublished(true);
      props.onLog('create_scale_event', 'beta7_published');
      props.onAfterAction?.();
    } catch { setNotice(t('smartAssistant.completeFailed')); }
    finally { setBusy(false); }
  };
  const draftActions = (plan: CreateScalePlan | null, action: string) => (
    savedDraft ? (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm font-black">
          <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
          {published ? t('smartAssistant.beta7Published') : t('smartAssistant.beta7DraftSaved')}
        </p>
        {!published && (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.beta7PublishHint')}</p>
            <button type="button" className={primary} disabled={busy || !props.canManageScales}
              onClick={() => void publishSaved()}>
              {t('smartAssistant.beta7Publish')}
            </button>
          </>
        )}
      </div>
    ) : (
      <button type="button" className={primary}
        disabled={busy || !plan || !props.canManageScales || !props.actions}
        onClick={() => void saveDraft(plan, action)}>
        {t('smartAssistant.beta7SaveDraft')}
      </button>
    )
  );
  const header = (icon: React.ReactNode, title: string, hint: string) => (
    <>
      <p className="flex items-center gap-2 text-sm font-black">{icon}{title}</p>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{hint}</p>
    </>
  );

  /* Onboarding conversacional: cada gravação com prévia e confirmação própria. */
  const [formationName, setFormationName] = useState(onboarding.suggestedFormationName);
  const [pickedPeople, setPickedPeople] = useState<string[]>([]);
  const [pickedTitles, setPickedTitles] = useState<string[]>(onboarding.starterSongTitles.slice(0, 4));
  const [customTitles, setCustomTitles] = useState('');
  const [savedFormationId, setSavedFormationId] = useState('');
  const [savedSongIds, setSavedSongIds] = useState<string[]>([]);
  const onboardingAssignments: BandMember[] = pickedPeople.map((uid) => {
    const user = props.users.find((u) => u.uid === uid);
    const instrumentId = user?.specialtyIds?.[0]
      || props.instruments.find((i) => /vocal/i.test(i.name))?.id
      || props.instruments[0]?.id || 'vocal';
    return { userId: uid, instrumentId };
  });
  const titlesToCreate = [...pickedTitles,
    ...customTitles.split('\n').map((s) => s.trim()).filter(Boolean)].slice(0, 12);
  const onboardingDraft = savedFormationId && onboardingAssignments.length
    && (savedSongIds.length || props.songs.length) && eventTypeId && locationId
    ? buildCreateScalePlan({
      organizationId: props.organizationId,
      source: { kind: 'existing_fixed', formationId: savedFormationId, formationName },
      assignments: onboardingAssignments,
      event: {
        date: nextSundayDate(), time: '18:00', eventTypeId, locationId,
        songIds: (savedSongIds.length ? savedSongIds : props.songs.slice(0, 4).map((s) => s.id)),
      },
      markSpecialtyFor: [],
    })
    : null;

  const personLine = (p: PersonLoad, detail: string) => (
    <li key={p.user.uid} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
      <b>{p.user.displayName || t('smartAssistant.beta7Member')}</b>
      <span className="text-xs text-slate-500 dark:text-slate-400">{detail}</span>
    </li>
  );

  return (
    <div className="space-y-3">
      {notice && <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">{notice}</p>}

      {props.mode === 'sunday' && (
        <>
          {header(<Sun className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.beta7SundayTitle'), t('smartAssistant.beta7SundayHint'))}
          <div className={`${card} space-y-3`}>
            <p className="text-sm"><b>{t('smartAssistant.completePreview')}</b> · {sunday.date} · {sunday.time}
              {sunday.formation && <> · {sunday.formation.name}</>}
              {sunday.existingScale && <> · {t('smartAssistant.beta7SundayExisting')}</>}
            </p>
            {sunday.assignments.length ? assignmentsList(sunday.assignments)
              : <p className="text-sm">{t('smartAssistant.beta7SundayNoFormation')}</p>}
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('smartAssistant.beta7Presence', sunday.presence)}
            </p>
            <ol className="space-y-2">
              {sunday.songs.map((pick, index) => (
                <li key={pick.song.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
                  <span><b>{index + 1}. {pick.song.title}</b>
                    <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {t(`smartAssistant.beta7SongReason_${pick.reason}`)}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">
                    {pick.song.selectedKey || pick.song.key || '—'}{pick.song.bpm ? ` · ${pick.song.bpm} BPM` : ''}
                  </span>
                </li>
              ))}
            </ol>
            <p className="text-sm"><b>{t('smartAssistant.beta7Rehearsal')}</b> · {sunday.rehearsal.date} · {sunday.rehearsal.time}</p>
            <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
              {sunday.rehearsal.checklist.map((item) => <li key={item}>• {item}</li>)}
            </ul>
            {sunday.existingScale
              ? <p className="text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.beta7SundayExistingHint')}</p>
              : draftActions(sunday.draftPlan, 'sunday_ready_draft')}
          </div>
        </>
      )}

      {props.mode === 'team' && (
        <>
          {header(<HeartHandshake className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.beta7TeamTitle'), t('smartAssistant.beta7TeamHint'))}
          {team.overloaded.length > 0 && (
            <div className={`${card} space-y-2`}>
              <p className="text-sm font-black">{t('smartAssistant.beta7Overloaded')}</p>
              <ul className="space-y-1.5">{team.overloaded.map((p) =>
                personLine(p, t('smartAssistant.beta7Calls60', { count: p.calls60d })))}</ul>
            </div>
          )}
          {team.away.length > 0 && (
            <div className={`${card} space-y-2`}>
              <p className="text-sm font-black">{t('smartAssistant.beta7Away')}</p>
              <ul className="space-y-1.5">{team.away.map((p) =>
                personLine(p, t('smartAssistant.beta7LastCalled', { date: p.lastCalledDate || '—' })))}</ul>
            </div>
          )}
          {team.neverCalled.length > 0 && (
            <div className={`${card} space-y-2`}>
              <p className="text-sm font-black">{t('smartAssistant.beta7NeverCalled')}</p>
              <ul className="space-y-1.5">{team.neverCalled.map((p) =>
                personLine(p, t('smartAssistant.beta7NeverCalledDetail')))}</ul>
            </div>
          )}
          {!team.overloaded.length && !team.away.length && !team.neverCalled.length && (
            <p className="text-sm">{t('smartAssistant.beta7TeamBalanced')}</p>
          )}
          {team.rotation.length > 0 && (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{t('smartAssistant.beta7Rotation')}</b> ·{' '}
                {t('smartAssistant.beta7RotationChanges', { count: team.rotationChanges })}</p>
              {assignmentsList(team.rotation)}
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.beta7TeamNoSend')}</p>
              {draftActions(team.draftPlan, 'team_rotation_draft')}
            </div>
          )}
        </>
      )}

      {props.mode === 'report' && (
        <>
          {header(<CalendarCheck2 className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.beta7ReportTitle'), t('smartAssistant.beta7ReportHint'))}
          <div className={`${card} space-y-3`}>
            <p className="text-sm"><b>{report.monthLabel}</b> ·{' '}
              {t('smartAssistant.beta7ReportCounts', {
                celebrations: report.celebrations, published: report.published, drafts: report.drafts,
              })}</p>
            {report.topSongs.length > 0 && (
              <>
                <p className="text-sm font-black">{t('smartAssistant.beta7TopSongs')}</p>
                <ol className="space-y-1.5">
                  {report.topSongs.map(({ song, uses }) => (
                    <li key={song.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
                      <b>{song.title}</b>
                      <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">
                        {uses}x · {song.selectedKey || song.key || '—'}
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {report.topPeople.length > 0 && (
              <>
                <p className="text-sm font-black">{t('smartAssistant.beta7TopPeople')}</p>
                <ul className="space-y-1.5">
                  {report.topPeople.map(({ user, calls }) => (
                    <li key={user.uid} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
                      <b>{user.displayName || t('smartAssistant.beta7Member')}</b>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{calls}x</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {report.customs.length > 0 && (
              <>
                <p className="text-sm font-black">{t('smartAssistant.beta7ChurchMemory')}</p>
                <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                  {report.customs.map((custom) => <li key={custom}>• {custom}</li>)}
                </ul>
              </>
            )}
            <button type="button" className={primary} onClick={async () => {
              try { await navigator.clipboard.writeText(report.shareText); setCopied(true); }
              catch { setNotice(t('smartAssistant.completeFailed')); }
            }}>
              <Copy className="mr-2 inline h-4 w-4" aria-hidden />
              {copied ? t('smartAssistant.humanCopiedMessage') : t('smartAssistant.beta7CopyReport')}
            </button>
            <a className={`${ghost} block text-center`} target="_blank" rel="noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(report.shareText)}`}>
              <Share2 className="mr-2 inline h-4 w-4 text-cyan-500" aria-hidden />
              {t('smartAssistant.beta7ShareReport')}
            </a>
          </div>
        </>
      )}

      {props.mode === 'onboarding' && (
        <>
          {header(<Sprout className="h-5 w-5 text-cyan-500" aria-hidden />,
            t('smartAssistant.beta7OnboardingTitle'), t('smartAssistant.beta7OnboardingHint'))}
          <div className={`${card} space-y-3`}>
            <p className="flex items-center gap-2 text-sm font-black">
              <Users className="h-4 w-4 text-cyan-500" aria-hidden />
              {t('smartAssistant.beta7OnboardingFormation')}
            </p>
            <input className={input} value={formationName}
              onChange={(e) => setFormationName(e.target.value)}
              aria-label={t('smartAssistant.beta7OnboardingFormation')} />
            <div className="space-y-1.5">
              {props.users.slice(0, 24).map((user) => (
                <label key={user.uid} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
                  <input type="checkbox" checked={pickedPeople.includes(user.uid)}
                    onChange={(e) => setPickedPeople((cur) => e.target.checked
                      ? [...cur, user.uid] : cur.filter((uid) => uid !== user.uid))} />
                  <b>{user.displayName || t('smartAssistant.beta7Member')}</b>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {user.specialtyIds?.[0] ? roleOf(user.specialtyIds[0]) : ''}
                  </span>
                </label>
              ))}
            </div>
            {savedFormationId ? (
              <p className="flex items-center gap-2 text-sm font-black">
                <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
                {t('smartAssistant.beta7OnboardingFormationSaved')}
              </p>
            ) : (
              <button type="button" className={primary}
                disabled={busy || !formationName.trim() || !onboardingAssignments.length
                  || !props.canManageScales || !props.actions}
                onClick={async () => {
                  if (!props.actions) return;
                  setBusy(true); setNotice('');
                  try {
                    const id = await props.actions.createFixedFormation(
                      formationName.trim(), onboardingAssignments);
                    setSavedFormationId(id);
                    props.onLog('create_fixed_formation', 'onboarding_formation');
                    props.onAfterAction?.();
                  } catch { setNotice(t('smartAssistant.completeFailed')); }
                  finally { setBusy(false); }
                }}>
                {t('smartAssistant.beta7OnboardingSaveFormation')}
              </button>
            )}
          </div>
          <div className={`${card} space-y-3`}>
            <p className="flex items-center gap-2 text-sm font-black">
              <Music2 className="h-4 w-4 text-cyan-500" aria-hidden />
              {t('smartAssistant.beta7OnboardingSongs')}
            </p>
            <div className="space-y-1.5">
              {onboarding.starterSongTitles.map((title) => (
                <label key={title} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/[0.04]">
                  <input type="checkbox" checked={pickedTitles.includes(title)}
                    onChange={(e) => setPickedTitles((cur) => e.target.checked
                      ? [...cur, title] : cur.filter((x) => x !== title))} />
                  <b>{title}</b>
                </label>
              ))}
            </div>
            <textarea className={input} rows={3} value={customTitles}
              onChange={(e) => setCustomTitles(e.target.value)}
              placeholder={t('smartAssistant.beta7OnboardingCustomSongs')} />
            {savedSongIds.length > 0 ? (
              <p className="flex items-center gap-2 text-sm font-black">
                <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
                {t('smartAssistant.beta7OnboardingSongsSaved', { count: savedSongIds.length })}
              </p>
            ) : (
              <button type="button" className={primary}
                disabled={busy || !titlesToCreate.length || !props.canManageSongs || !props.actions}
                onClick={async () => {
                  if (!props.actions) return;
                  setBusy(true); setNotice('');
                  try {
                    const ids: string[] = [];
                    for (const title of titlesToCreate) {
                      ids.push(await props.actions.createSong({
                        title, artist: '', key: '', lyrics: '', chords: '',
                      } as Parameters<CreateStudioActions['createSong']>[0]));
                    }
                    setSavedSongIds(ids);
                    props.onLog('create_song', 'onboarding_songs');
                    props.onAfterAction?.();
                  } catch { setNotice(t('smartAssistant.completeFailed')); }
                  finally { setBusy(false); }
                }}>
                {t('smartAssistant.beta7OnboardingSaveSongs', { count: titlesToCreate.length })}
              </button>
            )}
          </div>
          {onboardingDraft && (
            <div className={`${card} space-y-3`}>
              <p className="text-sm"><b>{t('smartAssistant.beta7OnboardingFirstScale')}</b> ·{' '}
                {onboardingDraft.event?.date} · {onboardingDraft.event?.time}</p>
              {assignmentsList(onboardingDraft.assignments)}
              {draftActions(onboardingDraft, 'onboarding_first_draft')}
            </div>
          )}
        </>
      )}
    </div>
  );
};
