import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarCheck2, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronUp,
  Copy, HeartHandshake, Music2, Pencil, Plus, RefreshCw, Share2, Sprout, Sun,
  Users, X,
} from 'lucide-react';
import type {
  BandMember, BandScale, EventType, FixedBandScale, Instrument, Location,
  Scale, Song, UserProfile,
} from '../../types';
import {
  alternativeFormation, assignmentsSignature, buildEditedSundayDraft,
  buildMinisterReport, buildSundayReadyPlan, buildTeamHealth,
  onboardingState, pickSundaySongs, suggestCultSlots, type PersonLoad,
  type SundaySongPick,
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
  const { t, i18n } = useTranslation();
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
  const sunday = useMemo(() => buildSundayReadyPlan({ ...base, users: props.users }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.organizationId, props.users, props.formations, props.scales, props.bandScales, props.songs, eventTypeId, locationId]);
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

  /* ---- Domingo pronto editável: nada grava até aprovar o rascunho ---- */
  const [cultDate, setCultDate] = useState(sunday.date);
  const [cultTime, setCultTime] = useState(sunday.time);
  const [editedAssignments, setEditedAssignments] = useState<BandMember[]>(sunday.assignments);
  const [editedSongs, setEditedSongs] = useState<SundaySongPick[]>(sunday.songs);
  const [formationVariant, setFormationVariant] = useState(0);
  const [songVariant, setSongVariant] = useState(0);
  const [editing, setEditing] = useState(true);
  const [showAddPerson, setShowAddPerson] = useState(false);
  const [showAddSong, setShowAddSong] = useState(false);
  const [pickPersonId, setPickPersonId] = useState('');
  const [pickRoleId, setPickRoleId] = useState('');
  const [pickSongId, setPickSongId] = useState('');
  const [songSearch, setSongSearch] = useState('');
  const sundayDirty = useRef(false);
  const markDirty = () => { sundayDirty.current = true; };
  useEffect(() => {
    if (sundayDirty.current) return;
    setCultDate(sunday.date); setCultTime(sunday.time);
    setEditedAssignments(sunday.assignments); setEditedSongs(sunday.songs);
  }, [sunday]);

  const scopedScales = props.scales.filter((scale) =>
    (!scale.organizationId || scale.organizationId === props.organizationId)
    && scale.status !== 'cancelled');
  const existingAtSlot = scopedScales.find((scale) =>
    scale.date === cultDate && (scale.time || '') === cultTime);
  const sameDayOthers = scopedScales.filter((scale) =>
    scale.date === cultDate && scale.id !== existingAtSlot?.id);
  const slotResponses = existingAtSlot
    ? (props.responsesByScaleId?.[existingAtSlot.id] || []) : [];
  const formationUnchanged = !!sunday.formation
    && assignmentsSignature(editedAssignments) === assignmentsSignature(sunday.formation.assignments);
  const edited = buildEditedSundayDraft({
    organizationId: props.organizationId, date: cultDate, time: cultTime,
    assignments: editedAssignments, songIds: editedSongs.map((pick) => pick.song.id),
    eventTypeId: existingAtSlot?.eventTypeId || eventTypeId,
    locationId: existingAtSlot?.locationId || locationId,
    existingScale: existingAtSlot, responses: slotResponses,
    historyScales: props.scales,
    sourceFormation: formationUnchanged && sunday.formation
      ? { id: sunday.formation.id, name: sunday.formation.name } : undefined,
  });
  const orgUsers = props.users
    .filter((u) => !u.organizationId || u.organizationId === props.organizationId)
    .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
  const repertoire = props.songs
    .filter((song) => song.status !== 'inactive'
      && (!song.organizationId || song.organizationId === props.organizationId)
      && !editedSongs.some((pick) => pick.song.id === song.id)
      && song.title.toLocaleLowerCase().includes(songSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => a.title.localeCompare(b.title));

  // Atalhos só dos cultos que a igreja já cria; sem histórico, nenhum.
  const cultSuggestions = suggestCultSlots({
    organizationId: props.organizationId, scales: props.scales,
  });
  const weekdayLabel = (date: string) => {
    const parsed = new Date(`${date}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return date;
    const label = parsed.toLocaleDateString(i18n.language || 'pt-BR',
      { weekday: 'long', day: '2-digit', month: 'short' });
    return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  };
  const setSlot = (date: string, time: string) => {
    markDirty(); setCultDate(date); setCultTime(time); setNotice('');
  };
  const newFormationSuggestion = () => {
    const nextVariant = formationVariant + 1;
    const next = alternativeFormation({
      organizationId: props.organizationId, formations: props.formations,
      scales: props.scales, bandScales: props.bandScales, users: props.users,
      current: editedAssignments, variant: nextVariant,
    });
    if (!next.length
      || assignmentsSignature(next) === assignmentsSignature(editedAssignments)) {
      setNotice(t('smartAssistant.beta7NoOtherFormation')); return;
    }
    markDirty(); setFormationVariant(nextVariant);
    setEditedAssignments(next); setNotice('');
  };
  const newSongSuggestion = (fromVariant = songVariant): boolean => {
    for (let step = 1; step <= 3; step += 1) {
      const nextVariant = fromVariant + step;
      const next = pickSundaySongs({
        scales: props.scales, songs: props.songs,
        organizationId: props.organizationId, date: cultDate, variant: nextVariant,
      });
      const same = next.map((pick) => pick.song.id).join(',')
        === editedSongs.map((pick) => pick.song.id).join(',');
      if (next.length && !same) {
        markDirty(); setSongVariant(nextVariant); setEditedSongs(next); setNotice('');
        return true;
      }
    }
    setNotice(t('smartAssistant.beta7NoOtherSongs'));
    return false;
  };
  const newCompleteSuggestion = () => {
    newFormationSuggestion();
    newSongSuggestion();
  };
  const addPerson = () => {
    const personId = pickPersonId || orgUsers[0]?.uid || '';
    const roleId = pickRoleId
      || orgUsers.find((u) => u.uid === personId)?.specialtyIds?.[0]
      || props.instruments[0]?.id || '';
    if (!personId || !roleId) return;
    if (editedAssignments.some((a) => a.userId === personId && a.instrumentId === roleId)) {
      setNotice(t('smartAssistant.beta7AlreadyIn')); return;
    }
    markDirty();
    setEditedAssignments((cur) => [...cur, { userId: personId, instrumentId: roleId }]);
    setNotice('');
  };
  const addSong = () => {
    const song = repertoire.find((item) => item.id === pickSongId) || repertoire[0];
    if (!song) return;
    markDirty();
    setEditedSongs((cur) => [...cur, { song, reason: 'known', recentUses: 0 }]);
    setPickSongId(''); setSongSearch(''); setNotice('');
  };
  const moveSong = (index: number, delta: number) => {
    markDirty();
    setEditedSongs((cur) => {
      const next = [...cur];
      const target = index + delta;
      if (target < 0 || target >= next.length) return cur;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };
  const viewExisting = () => {
    if (!existingAtSlot) return;
    const band = props.bandScales.find((b) => b.id === existingAtSlot.bandScaleId);
    const members = band?.assignments?.length ? band.assignments
      : (existingAtSlot.eventAssignments || []).filter((a) => a.active !== false)
        .map((a) => ({ userId: a.userId, instrumentId: a.functionId }));
    const byId = new Map(props.songs.map((song) => [song.id, song]));
    markDirty();
    if (members.length) setEditedAssignments(members);
    const existingSongs = (existingAtSlot.songIds || [])
      .map((id) => byId.get(id)).filter(Boolean) as Song[];
    if (existingSongs.length) {
      setEditedSongs(existingSongs.map((song) => ({ song, reason: 'known', recentUses: 0 })));
    }
  };
  const cultLabel = (() => {
    if (!cultDate || !cultTime) return t('smartAssistant.beta7CultChoose');
    const parsed = new Date(`${cultDate}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return `${cultDate} · ${cultTime}`;
    const label = parsed.toLocaleDateString(i18n.language || 'pt-BR',
      { weekday: 'long', day: '2-digit', month: 'short' });
    return `${label.charAt(0).toUpperCase()}${label.slice(1)} · ${cultTime}`;
  })();
  const pill = 'inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-cyan-500/30 bg-cyan-500/[0.06] px-2.5 py-1.5 text-[11px] font-bold text-cyan-700 transition hover:bg-cyan-500/10 dark:text-cyan-200';
  const removeButton = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';
  const addButton = 'flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500/40 px-3 py-2.5 text-sm font-bold text-cyan-700 transition hover:bg-cyan-500/[0.06] dark:text-cyan-200';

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
  const [onboardingDate, setOnboardingDate] = useState(cultSuggestions[0]?.date || '');
  const [onboardingTime, setOnboardingTime] = useState(cultSuggestions[0]?.time || '');
  const onboardingDraft = savedFormationId && onboardingAssignments.length
    && (savedSongIds.length || props.songs.length) && eventTypeId && locationId
    && onboardingDate && onboardingTime
    ? buildCreateScalePlan({
      organizationId: props.organizationId,
      source: { kind: 'existing_fixed', formationId: savedFormationId, formationName },
      assignments: onboardingAssignments,
      event: {
        date: onboardingDate, time: onboardingTime, eventTypeId, locationId,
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
            t('smartAssistant.beta7SundayTitle'), t('smartAssistant.beta7EditedHint'))}
          <div className={`${card} space-y-4`}>
            <div className="space-y-2.5">
              <p className="flex items-center gap-2 text-sm font-black">
                <CalendarDays className="h-4 w-4 text-cyan-500" aria-hidden />
                {t('smartAssistant.beta7CultWhen')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" className={input} value={cultDate}
                  aria-label={t('smartAssistant.beta7CultDate')}
                  onChange={(e) => e.target.value && setSlot(e.target.value, cultTime)} />
                <input type="time" className={input} value={cultTime}
                  aria-label={t('smartAssistant.beta7CultTime')}
                  onChange={(e) => e.target.value && setSlot(cultDate, e.target.value)} />
              </div>
              {cultSuggestions.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('smartAssistant.beta7CultFromHistory')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {cultSuggestions.map((slot) => (
                      <button key={`${slot.weekday}|${slot.time}`} type="button"
                        className={pill}
                        aria-pressed={cultDate === slot.date && cultTime === slot.time}
                        onClick={() => setSlot(slot.date, slot.time)}>
                        {weekdayLabel(slot.date)} · {slot.time}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.beta7CultManualOnly')}
                </p>
              )}
              <p className="text-sm"><b>{t('smartAssistant.completePreview')}</b> · {cultLabel}
                {formationUnchanged && sunday.formation && <> · {sunday.formation.name}</>}
              </p>
              {existingAtSlot && (
                <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] p-3">
                  <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-100">
                    {t('smartAssistant.beta7ExistingAtSlot', { date: cultDate, time: cultTime })}
                  </p>
                  <button type="button" className={pill} onClick={viewExisting}>
                    {t('smartAssistant.beta7ViewExisting')}
                  </button>
                </div>
              )}
              {!existingAtSlot && sameDayOthers.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.beta7SameDayOther', { time: sameDayOthers[0].time || '—' })}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-black">
                  <Users className="h-4 w-4 text-cyan-500" aria-hidden />
                  {t('smartAssistant.beta7Members')}
                </p>
                {editing && (
                  <button type="button" className={pill} onClick={newFormationSuggestion}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                    {t('smartAssistant.beta7NewFormation')}
                  </button>
                )}
              </div>
              {editedAssignments.length ? (
                <ul className="space-y-1.5">
                  {editedAssignments.map((a, index) => (
                    <li key={`${a.userId}:${a.instrumentId}:${index}`}
                      className="flex items-center gap-2 rounded-xl bg-white/70 py-1 pl-3 pr-1 text-sm dark:bg-white/[0.04]">
                      <b className="min-w-0 flex-1 truncate">{nameOf(a.userId)}</b>
                      <span className="shrink-0 text-xs font-bold text-cyan-600 dark:text-cyan-300">
                        {roleOf(a.instrumentId)}
                      </span>
                      {editing && (
                        <button type="button" className={removeButton}
                          aria-label={t('smartAssistant.beta7RemovePerson', { name: nameOf(a.userId) })}
                          onClick={() => {
                            markDirty();
                            setEditedAssignments((cur) => cur.filter((_, i) => i !== index));
                          }}>
                          <X className="h-4 w-4" aria-hidden />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {sunday.assignments.length
                    ? t('smartAssistant.beta7EmptyMembers')
                    : t('smartAssistant.beta7SundayNoFormation')}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {edited.presence.accepted + edited.presence.maybe + edited.presence.declined > 0
                  ? t('smartAssistant.beta7Presence', { ...edited.presence })
                  : t('smartAssistant.beta7PresenceWaiting', { ...edited.presence })}
              </p>
              {editing && (showAddPerson ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <select className={input} value={pickPersonId || orgUsers[0]?.uid || ''}
                      aria-label={t('smartAssistant.beta7ChoosePerson')}
                      onChange={(e) => {
                        setPickPersonId(e.target.value);
                        const person = orgUsers.find((u) => u.uid === e.target.value);
                        if (person?.specialtyIds?.[0]) setPickRoleId(person.specialtyIds[0]);
                      }}>
                      {orgUsers.map((user) => (
                        <option key={user.uid} value={user.uid}>
                          {user.displayName || t('smartAssistant.beta7Member')}
                        </option>
                      ))}
                    </select>
                    <select className={input}
                      value={pickRoleId
                        || orgUsers.find((u) => u.uid === (pickPersonId || orgUsers[0]?.uid))
                          ?.specialtyIds?.[0]
                        || props.instruments[0]?.id || ''}
                      aria-label={t('smartAssistant.beta7ChooseRole')}
                      onChange={(e) => setPickRoleId(e.target.value)}>
                      {props.instruments.map((instrument) => (
                        <option key={instrument.id} value={instrument.id}>{instrument.name}</option>
                      ))}
                    </select>
                  </div>
                  <button type="button" className={addButton} onClick={addPerson}>
                    <Plus className="h-4 w-4" aria-hidden />
                    {t('smartAssistant.beta7ConfirmAdd')}
                  </button>
                </div>
              ) : (
                <button type="button" className={addButton}
                  onClick={() => { setShowAddPerson(true); setShowAddSong(false); }}>
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('smartAssistant.beta7AddPerson')}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-black">
                  <Music2 className="h-4 w-4 text-cyan-500" aria-hidden />
                  {t('smartAssistant.beta7SongsBlock')}
                </p>
                {editing && (
                  <button type="button" className={pill} onClick={() => newSongSuggestion()}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                    {t('smartAssistant.beta7NewSongs')}
                  </button>
                )}
              </div>
              {editedSongs.length ? (
                <ol className="space-y-1.5">
                  {editedSongs.map((pick, index) => (
                    <li key={`${pick.song.id}:${index}`}
                      className="flex items-center gap-1.5 rounded-xl bg-white/70 py-1 pl-3 pr-1 text-sm dark:bg-white/[0.04]">
                      <span className="min-w-0 flex-1">
                        <b>{index + 1}. {pick.song.title}</b>
                        <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {t(`smartAssistant.beta7SongReason_${pick.reason}`)}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-bold text-cyan-600 dark:text-cyan-300">
                        {pick.song.selectedKey || pick.song.key || '—'}
                        {pick.song.bpm ? ` · ${pick.song.bpm} BPM` : ''}
                      </span>
                      {editing && (
                        <>
                          <span className="flex shrink-0 flex-col">
                            <button type="button" disabled={index === 0}
                              className="flex h-5 w-8 items-center justify-center rounded-md text-slate-400 transition hover:text-cyan-500 disabled:opacity-25"
                              aria-label={t('smartAssistant.beta7MoveUp', { title: pick.song.title })}
                              onClick={() => moveSong(index, -1)}>
                              <ChevronUp className="h-4 w-4" aria-hidden />
                            </button>
                            <button type="button" disabled={index === editedSongs.length - 1}
                              className="flex h-5 w-8 items-center justify-center rounded-md text-slate-400 transition hover:text-cyan-500 disabled:opacity-25"
                              aria-label={t('smartAssistant.beta7MoveDown', { title: pick.song.title })}
                              onClick={() => moveSong(index, 1)}>
                              <ChevronDown className="h-4 w-4" aria-hidden />
                            </button>
                          </span>
                          <button type="button" className={removeButton}
                            aria-label={t('smartAssistant.beta7RemoveSong', { title: pick.song.title })}
                            onClick={() => {
                              markDirty();
                              setEditedSongs((cur) => cur.filter((_, i) => i !== index));
                            }}>
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.beta7EmptySongs')}
                </p>
              )}
              {editing && (showAddSong ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <input className={input} value={songSearch}
                    placeholder={t('smartAssistant.beta7SearchSong')}
                    aria-label={t('smartAssistant.beta7SearchSong')}
                    onChange={(e) => { setSongSearch(e.target.value); setPickSongId(''); }} />
                  <select className={input} value={pickSongId || repertoire[0]?.id || ''}
                    aria-label={t('smartAssistant.beta7ChooseSong')}
                    onChange={(e) => setPickSongId(e.target.value)}>
                    {repertoire.map((song) => (
                      <option key={song.id} value={song.id}>
                        {song.title} · {song.selectedKey || song.key || '—'}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={addButton} disabled={!repertoire.length}
                    onClick={addSong}>
                    <Plus className="h-4 w-4" aria-hidden />
                    {t('smartAssistant.beta7ConfirmAdd')}
                  </button>
                </div>
              ) : (
                <button type="button" className={addButton}
                  onClick={() => { setShowAddSong(true); setShowAddPerson(false); }}>
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('smartAssistant.beta7AddSong')}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="text-sm"><b>{t('smartAssistant.beta7Rehearsal')}</b> ·{' '}
                {existingAtSlot?.rehearsalDate || edited.rehearsal.date} ·{' '}
                {existingAtSlot?.rehearsalTime || edited.rehearsal.time}</p>
              <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                {edited.rehearsal.checklist.map((item) => <li key={item}>• {item}</li>)}
              </ul>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={ghost} onClick={newCompleteSuggestion}>
                <RefreshCw className="mr-1.5 inline h-4 w-4 text-cyan-500" aria-hidden />
                {t('smartAssistant.beta7NewAll')}
              </button>
              <button type="button" className={ghost}
                onClick={() => setEditing((cur) => !cur)}>
                {editing
                  ? <Check className="mr-1.5 inline h-4 w-4 text-cyan-500" aria-hidden />
                  : <Pencil className="mr-1.5 inline h-4 w-4 text-cyan-500" aria-hidden />}
                {editing ? t('smartAssistant.beta7DoneEditing') : t('smartAssistant.beta7EditAll')}
              </button>
            </div>
            {existingAtSlot
              ? <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.beta7SundayExistingHint')}
                </p>
              : draftActions(edited.draftPlan, 'sunday_ready_draft')}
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
          {savedFormationId && (
            <div className={`${card} space-y-2.5`}>
              <p className="flex items-center gap-2 text-sm font-black">
                <CalendarDays className="h-4 w-4 text-cyan-500" aria-hidden />
                {t('smartAssistant.beta7CultWhen')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" className={input} value={onboardingDate}
                  aria-label={t('smartAssistant.beta7CultDate')}
                  onChange={(e) => setOnboardingDate(e.target.value)} />
                <input type="time" className={input} value={onboardingTime}
                  aria-label={t('smartAssistant.beta7CultTime')}
                  onChange={(e) => setOnboardingTime(e.target.value)} />
              </div>
              {!cultSuggestions.length && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.beta7CultManualOnly')}
                </p>
              )}
            </div>
          )}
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
