import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarPlus, CheckCircle2, Music2, Plus, Sparkles, Trash2, UserPlus,
} from 'lucide-react';
import type {
  BandMember, BandScale, EventType, FixedBandScale, Instrument, Location,
  Scale, Song, UserProfile,
} from '../../types';
import { composeSpecialtyCatalog } from '../../utils/specialtyCatalog';
import {
  buildCreateScalePlan,
  buildSongTips,
  executeCreateScalePlan,
  executePublishCreatedScale,
  findDuplicateSongs,
  findFixedFormationsForPersonRole,
  findPersonConflicts,
  matchPersonByName,
  mostUsedSundayFormation,
  parseCreateScaleRequest,
  parseSongDraft,
  personHasSpecialty,
  proposeFormationFromBase,
  roleOptionForKey,
  suggestFormationName,
  teamKeyForTitle,
  type CreateScaleActions,
  type CreateScalePlan,
  type FormationMatch,
  type SongDraft,
} from '../../lib/smartAssistant/createStudio';
import type { AssistantProblemId } from '../../lib/smartAssistant/easyInput';
import {
  applyAssignmentCorrection, parseConversationCorrection,
} from '../../lib/smartAssistant/completeStudio';

export type CreateMode = 'scale' | 'song' | 'suggest' | 'guide';

export interface CreateStudioActions extends CreateScaleActions {
  createSong: (draft: SongDraft) => Promise<string>;
  updateSong?: (songId: string, patch: Partial<Song>) => Promise<void>;
  getSong?: (songId: string) => Promise<Song | null>;
  publishScale: (scaleId: string, bandScaleId: string) => Promise<void>;
}

interface Props {
  mode: CreateMode;
  initialText?: string;
  organizationId: string;
  canManageScales: boolean;
  canManageMembers: boolean;
  canManageSongs: boolean;
  users: UserProfile[];
  instruments: Instrument[];
  formations: FixedBandScale[];
  scales: Scale[];
  bandScales: BandScale[];
  songs: Song[];
  eventTypes: EventType[];
  locations: Location[];
  responsesByScaleId?: Record<string, Array<{ userId: string; status: string }>>;
  actions?: CreateStudioActions;
  /** Registro minimizado no banco de dúvidas: sem nomes de pessoas. */
  onLog: (problemId: AssistantProblemId, actionExecuted?: string) => void;
  onBack: () => void;
  onAfterAction?: () => void;
  /** Abre o importador por IA que já existe no app (gate Pro/cota dele). */
  onOpenAiImport?: () => void;
  aiImportAllowed?: boolean;
}

type PanelStep =
  | 'guide' | 'who' | 'disambiguate' | 'fixedFound' | 'notFound'
  | 'swapAdd' | 'builder' | 'event' | 'songs' | 'preview' | 'done'
  | 'songInput' | 'songPreview' | 'songDone' | 'suggest';

interface PrimaryRequest { person: UserProfile; roleKey: string; roleName: string; roleId: string }

const cardClass = 'rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]';
const primaryBtn = 'w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-40';
const ghostBtn = 'w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10';
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/[0.06] dark:text-white';

export const CreateStudioPanel: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const {
    users, instruments, formations, scales, bandScales, songs,
    eventTypes, locations, actions,
  } = props;
  const [mode, setMode] = useState<CreateMode>(props.mode);
  const [step, setStep] = useState<PanelStep>(
    props.mode === 'guide' ? 'guide'
      : props.mode === 'song' ? 'songInput'
        : props.mode === 'suggest' ? 'suggest' : 'who',
  );
  const [text, setText] = useState(props.initialText || '');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [primary, setPrimary] = useState<PrimaryRequest | undefined>();
  const [extraAssignments, setExtraAssignments] = useState<BandMember[]>([]);
  const [candidates, setCandidates] = useState<UserProfile[]>([]);
  const [pendingRoleKey, setPendingRoleKey] = useState('');
  const [fixedMatches, setFixedMatches] = useState<FormationMatch[]>([]);
  const [source, setSource] = useState<CreateScalePlan['source']>({ kind: 'event_only' });
  const [assignments, setAssignments] = useState<BandMember[]>([]);
  const [formationName, setFormationName] = useState('');
  const [sundayBase, setSundayBase] = useState<FormationMatch | undefined>();
  const [occupants, setOccupants] = useState<BandMember[]>([]);
  const [markSpecialty, setMarkSpecialty] = useState(false);
  const lastScale = useMemo(() => [...scales]
    .filter((scale) => scale.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0], [scales]);
  const nextSunday = useMemo(() => {
    const parsed = props.initialText
      ? parseCreateScaleRequest(props.initialText).date : undefined;
    if (parsed) return parsed;
    const base = new Date();
    const delta = (7 - base.getDay()) % 7 || 7;
    base.setDate(base.getDate() + delta);
    return base.toISOString().slice(0, 10);
  }, [props.initialText]);
  const [date, setDate] = useState(nextSunday);
  const [time, setTime] = useState(
    (props.initialText && parseCreateScaleRequest(props.initialText).time)
    || lastScale?.time || '18:00',
  );
  const [eventTypeId, setEventTypeId] = useState(lastScale?.eventTypeId || eventTypes[0]?.id || '');
  const [locationId, setLocationId] = useState(lastScale?.locationId || locations[0]?.id || '');
  const [selectedSongIds, setSelectedSongIds] = useState<string[]>([]);
  const [songSearch, setSongSearch] = useState('');
  const [created, setCreated] = useState<{ fixedFormationId?: string; bandScaleId?: string; scaleId?: string }>({});
  const [published, setPublished] = useState(false);
  const [songText, setSongText] = useState(props.mode === 'song' ? (props.initialText || '') : '');
  const [songDraft, setSongDraft] = useState<SongDraft | undefined>();
  const [savedSongTitle, setSavedSongTitle] = useState('');
  const [confirmUpdateSongId, setConfirmUpdateSongId] = useState('');
  const [correctionText, setCorrectionText] = useState('');
  const loggedRef = useRef<Set<string>>(new Set());

  const catalog = useMemo(() => composeSpecialtyCatalog(instruments), [instruments]);
  const userName = (uid: string) =>
    users.find((user) => user.uid === uid)?.displayName || 'Integrante';
  const roleName = (instrumentId: string) =>
    catalog.find((option) => option.aliasIds.includes(instrumentId))?.name
    || instruments.find((item) => item.id === instrumentId)?.name || instrumentId;

  const logOnce = (problemId: AssistantProblemId, action?: string) => {
    const key = `${problemId}:${action || 'started'}`;
    if (loggedRef.current.has(key)) return;
    loggedRef.current.add(key);
    props.onLog(problemId, action);
  };

  const tips = useMemo(() => buildSongTips({ songs, scales }), [songs, scales]);

  const conflicts = useMemo(() => (primary ? findPersonConflicts({
    personUid: primary.person.uid,
    date,
    scales,
    bandScales,
    responsesByScaleId: props.responsesByScaleId,
  }) : []), [primary, date, scales, bandScales, props.responsesByScaleId]);

  const missingSpecialty = useMemo(() => assignments.filter((assignment) => {
    const person = users.find((user) => user.uid === assignment.userId);
    const option = catalog.find((item) => item.aliasIds.includes(assignment.instrumentId));
    return person && option && !personHasSpecialty(person, option);
  }), [assignments, users, catalog]);

  /** Depois de escolher a formação: junta pedidos extras e vai ao culto. */
  const adoptFormation = (
    nextSource: CreateScalePlan['source'],
    nextAssignments: BandMember[],
  ) => {
    const merged = [...nextAssignments];
    for (const extra of extraAssignments) {
      if (!merged.some((item) => item.userId === extra.userId
        && item.instrumentId === extra.instrumentId)) merged.push(extra);
    }
    setSource(nextSource);
    setAssignments(merged);
    setStep('event');
  };

  const resolvePrimary = (person: UserProfile, roleKey: string) => {
    const option = roleOptionForKey(instruments, roleKey);
    if (!option) { setNotice(t('smartAssistant.createAskWho')); setStep('who'); return; }
    const nextPrimary: PrimaryRequest = {
      person, roleKey, roleName: option.name, roleId: option.id,
    };
    setPrimary(nextPrimary);
    // REGRA CENTRAL: pesquisar as fixas primeiro.
    const matches = findFixedFormationsForPersonRole({
      personUid: person.uid, role: option, formations, scales, bandScales,
    });
    setFixedMatches(matches);
    setSundayBase(mostUsedSundayFormation({ formations, scales, bandScales }));
    setFormationName(suggestFormationName({
      personName: person.displayName || 'Equipe',
      roleName: option.name,
      existingNames: formations.map((formation) => formation.name),
    }));
    logOnce('create_scale_event');
    setStep(matches.length ? 'fixedFound' : 'notFound');
  };

  const understandWho = () => {
    setNotice('');
    if (!props.canManageScales) { setNotice(t('smartAssistant.createNoPermission')); return; }
    const parsed = parseCreateScaleRequest(text);
    if (parsed.date) setDate(parsed.date);
    if (parsed.time) setTime(parsed.time);
    if (!parsed.assignments.length) { setNotice(t('smartAssistant.createAskWho')); return; }
    const [first, ...rest] = parsed.assignments;
    const extras: BandMember[] = [];
    for (const item of rest) {
      const match = matchPersonByName(item.personName, users, props.organizationId);
      const option = roleOptionForKey(instruments, item.roleKey);
      if (match.person && option) {
        extras.push({ userId: match.person.uid, instrumentId: option.id });
      }
    }
    setExtraAssignments(extras);
    const match = matchPersonByName(first.personName, users, props.organizationId);
    if (match.person) { resolvePrimary(match.person, first.roleKey); return; }
    if (match.candidates.length > 1) {
      setCandidates(match.candidates);
      setPendingRoleKey(first.roleKey);
      setStep('disambiguate');
      return;
    }
    setNotice(t('smartAssistant.createPersonNotMember', { name: first.personName }));
  };

  // Pedido já contado na porta de criação: entende direto, sem pedir de novo.
  const autoUnderstoodRef = useRef(false);
  useEffect(() => {
    if (autoUnderstoodRef.current) return;
    if (props.mode !== 'scale' || !props.initialText?.trim()) return;
    if (!users.length || !instruments.length) return;
    if (!parseCreateScaleRequest(props.initialText).assignments.length) return;
    autoUnderstoodRef.current = true;
    understandWho();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users.length, instruments.length, formations.length]);

  const chooseReuseSunday = () => {
    if (!primary || !sundayBase) return;
    const option = roleOptionForKey(instruments, primary.roleKey);
    if (!option) return;
    const proposal = proposeFormationFromBase({
      base: sundayBase.formation, personUid: primary.person.uid, role: option, mode: 'add',
    });
    if (proposal.occupants.length) {
      setOccupants(proposal.occupants);
      setStep('swapAdd');
      return;
    }
    adoptFormation(
      { kind: 'new_fixed', formationName },
      proposal.assignments,
    );
  };

  const chooseSwapAdd = (swapMode: 'add' | 'swap') => {
    if (!primary || !sundayBase) return;
    const option = roleOptionForKey(instruments, primary.roleKey);
    if (!option) return;
    const proposal = proposeFormationFromBase({
      base: sundayBase.formation, personUid: primary.person.uid, role: option, mode: swapMode,
    });
    adoptFormation({ kind: 'new_fixed', formationName }, proposal.assignments);
  };

  const plan: CreateScalePlan | undefined = useMemo(() => {
    if (!assignments.length) return undefined;
    const withSongs = selectedSongIds.length > 0;
    const fixedOnly = !withSongs && source.kind === 'new_fixed';
    return buildCreateScalePlan({
      organizationId: props.organizationId,
      source: source.kind === 'new_fixed'
        ? { kind: 'new_fixed', formationName: formationName.trim() || source.formationName }
        : source,
      assignments,
      event: fixedOnly ? null : {
        date, time, eventTypeId, locationId, eventNameId: null,
        songIds: selectedSongIds,
      },
      markSpecialtyFor: markSpecialty && props.canManageMembers
        ? missingSpecialty.map((item) => ({ userId: item.userId, instrumentId: item.instrumentId }))
        : [],
    });
  }, [assignments, selectedSongIds, source, formationName, date, time,
    eventTypeId, locationId, markSpecialty, missingSpecialty,
    props.organizationId, props.canManageMembers]);

  const confirmSave = async () => {
    if (!plan || !actions || busy) return;
    setBusy(true);
    const result = await executeCreateScalePlan({
      plan,
      confirmationToken: plan.confirmationToken,
      organizationId: props.organizationId,
      canManageScales: props.canManageScales,
      canManageMembers: props.canManageMembers,
      users,
      actions,
      alreadyCreated: created,
    });
    setBusy(false);
    setCreated({
      fixedFormationId: result.fixedFormationId || created.fixedFormationId,
      bandScaleId: result.bandScaleId || created.bandScaleId,
      scaleId: result.scaleId || created.scaleId,
    });
    if (result.ok) {
      logOnce(
        plan.source.kind === 'new_fixed' && !plan.event
          ? 'create_fixed_formation' : 'create_scale_event',
        plan.event ? 'draft_created' : 'fixed_formation_created',
      );
      props.onAfterAction?.();
      setStep('done');
    } else {
      setNotice(t('smartAssistant.createFailed'));
    }
  };

  const publishNow = async () => {
    if (!actions || !created.scaleId || !created.bandScaleId || busy) return;
    setBusy(true);
    const result = await executePublishCreatedScale({
      scaleId: created.scaleId,
      bandScaleId: created.bandScaleId,
      explicitPublishConfirmation: true,
      publish: actions.publishScale,
      getScale: actions.getScale,
    });
    setBusy(false);
    if (result.ok) {
      setPublished(true);
      logOnce('create_scale_event', 'published');
      props.onAfterAction?.();
    } else {
      setNotice(t('smartAssistant.createFailed'));
    }
  };

  const applyCorrection = () => {
    const correction = parseConversationCorrection(correctionText);
    if (correction.kind === 'change_time') {
      setTime(correction.time);
      setNotice(t('smartAssistant.completeCorrectionDone'));
      setCorrectionText('');
      return;
    }
    const result = applyAssignmentCorrection({
      assignments, correction, users, instruments,
      organizationId: props.organizationId,
    });
    if (result.applied) {
      setAssignments(result.assignments);
      setNotice(t('smartAssistant.completeCorrectionDone'));
      setCorrectionText('');
    } else {
      setNotice(t('smartAssistant.completeCorrectionFailed'));
    }
  };
  const correctionBox = (
    <div className={`${cardClass} space-y-2`}>
      <p className="text-sm font-black">{t('smartAssistant.completeCorrection')}</p>
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {t('smartAssistant.completeCorrectionHint')}
      </p>
      <input value={correctionText} onChange={(e) => setCorrectionText(e.target.value)}
        className={inputClass} aria-label={t('smartAssistant.completeCorrection')} />
      <button type="button" className={ghostBtn} disabled={!correctionText.trim()} onClick={applyCorrection}>
        {t('smartAssistant.completeCorrectionApply')}
      </button>
    </div>
  );

  const formationList = (items: BandMember[], highlightUid?: string) => (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li
          key={`${item.userId}-${item.instrumentId}-${index}`}
          className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${
            item.userId === highlightUid
              ? 'bg-gradient-to-r from-fuchsia-500/15 via-indigo-500/15 to-cyan-500/15 font-black ring-1 ring-cyan-400/40'
              : 'bg-white/60 dark:bg-white/[0.04]'}`}
        >
          <span>{userName(item.userId)}</span>
          <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">
            {roleName(item.instrumentId)}
          </span>
        </li>
      ))}
    </ul>
  );

  const toggleSong = (songId: string) => setSelectedSongIds((current) =>
    current.includes(songId)
      ? current.filter((id) => id !== songId) : [...current, songId]);

  const songRow = (song: Song, hint?: string) => {
    const selected = selectedSongIds.includes(song.id);
    return (
      <button
        key={song.id}
        type="button"
        aria-pressed={selected}
        onClick={() => toggleSong(song.id)}
        className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
          selected
            ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/20 dark:bg-indigo-500/15'
            : 'border-slate-200 bg-slate-50 hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.04]'}`}
      >
        <Music2 className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold">{song.title}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {[song.artist, song.selectedKey || song.key, hint].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
    );
  };

  const tipGroups: Array<{ kind: string; label: string }> = [
    { kind: 'most_used', label: t('smartAssistant.songTipMostUsed') },
    { kind: 'forgotten', label: '' },
    { kind: 'fresh', label: t('smartAssistant.songTipFresh') },
    { kind: 'overused_swap', label: '' },
  ];

  const renderTips = (onUseInScale?: () => void) => (
    <div className="space-y-3">
      {tips.length === 0 && (
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {t('smartAssistant.songTipsEmpty')}
        </p>
      )}
      {tipGroups.map((group) => {
        const items = tips.filter((tip) => tip.kind === group.kind);
        if (!items.length) return null;
        return (
          <div key={group.kind} className="space-y-2">
            <p className="text-xs font-black uppercase tracking-wide text-cyan-600 dark:text-cyan-300">
              {group.kind === 'forgotten'
                ? t('smartAssistant.songTipForgotten', { weeks: items[0].weeksSinceUse || 6 })
                : group.kind === 'overused_swap'
                  ? t('smartAssistant.songTipOverused', { swap: items[0].swapSong?.title || '—' })
                  : group.label}
            </p>
            {items.map((tip) => songRow(
              tip.kind === 'overused_swap' && tip.swapSong ? tip.swapSong : tip.song,
              [t('smartAssistant.songTipUses', {
                count: tip.useCount, date: tip.lastUsedDate || '—',
              }), (tip.song.originGlobalSongId || tip.song.isNew)
                ? t('smartAssistant.completeLibraryViva') : ''].filter(Boolean).join(' · '),
            ))}
          </div>
        );
      })}
      {onUseInScale && selectedSongIds.length > 0 && (
        <button type="button" onClick={onUseInScale} className={primaryBtn}>
          {t('smartAssistant.songTipsUseInScale')} ({selectedSongIds.length})
        </button>
      )}
    </div>
  );

  const duplicates = songDraft ? findDuplicateSongs(songDraft, songs) : [];

  const saveSong = async () => {
    if (!songDraft || !actions || busy) return;
    setBusy(true);
    try {
      await actions.createSong(songDraft);
      setSavedSongTitle(songDraft.title);
      logOnce('create_song', 'song_created');
      props.onAfterAction?.();
      setStep('songDone');
    } catch {
      setNotice(t('smartAssistant.createFailed'));
    } finally { setBusy(false); }
  };

  const updateExistingSong = async (existing: Song) => {
    if (!songDraft || !actions?.updateSong || busy) return;
    setBusy(true);
    try {
      await actions.updateSong(existing.id, {
        title: songDraft.title,
        artist: songDraft.artist || existing.artist,
        key: songDraft.key || existing.key,
        lyrics: songDraft.lyrics || existing.lyrics,
        chords: songDraft.chords || existing.chords,
      });
      if (actions.getSong) await actions.getSong(existing.id);
      setSavedSongTitle(songDraft.title);
      logOnce('create_song', 'song_updated');
      props.onAfterAction?.();
      setStep('songDone');
    } catch {
      setNotice(t('smartAssistant.createFailed'));
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      {notice && (
        <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
          {notice}
        </p>
      )}

      {step === 'guide' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createGuideTitle')}</p>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('smartAssistant.createGuideBody')}
          </p>
          <button type="button" className={primaryBtn} onClick={() => { setMode('scale'); setStep('who'); }}>
            <CalendarPlus className="mr-2 inline h-4 w-4" aria-hidden />{t('smartAssistant.createScaleShortcut')}
          </button>
          <button type="button" className={ghostBtn} onClick={() => { setMode('song'); setStep('songInput'); }}>
            {t('smartAssistant.createSongShortcut')}
          </button>
          <button type="button" className={ghostBtn} onClick={() => { setMode('suggest'); logOnce('suggest_songs'); setStep('suggest'); }}>
            {t('smartAssistant.suggestSongsShortcut')}
          </button>
        </>
      )}

      {step === 'who' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createScaleShortcut')}</p>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('smartAssistant.createAskWho')}
          </p>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            placeholder={t('smartAssistant.createScaleShortcutHint')}
            className={inputClass}
            aria-label={t('smartAssistant.createScaleShortcut')}
          />
          <button type="button" className={primaryBtn} disabled={!text.trim()} onClick={understandWho}>
            {t('smartAssistant.createUnderstood')} →
          </button>
        </>
      )}

      {step === 'disambiguate' && (
        <>
          <p className="text-sm font-black">
            {t('smartAssistant.createDisambiguate', { name: candidates[0]?.displayName?.split(' ')[0] || '' })}
          </p>
          {candidates.map((candidate) => (
            <button
              key={candidate.uid}
              type="button"
              className={ghostBtn}
              onClick={() => resolvePrimary(candidate, pendingRoleKey)}
            >
              {candidate.displayName}
            </button>
          ))}
        </>
      )}

      {step === 'fixedFound' && primary && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createFixedFoundTitle')}</p>
          {fixedMatches.map((match) => (
            <div key={match.formation.id} className={`${cardClass} space-y-3`}>
              <p className="text-sm leading-relaxed">
                {t('smartAssistant.createFixedFound', {
                  name: primary.person.displayName || '',
                  formation: match.formation.name,
                  role: primary.roleName,
                })}
              </p>
              {match.lastUsedDate && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.createFixedLastUsed', {
                    date: match.lastUsedDate, count: match.useCount,
                  })}
                </p>
              )}
              {formationList(match.formation.assignments, primary.person.uid)}
              <button
                type="button"
                className={primaryBtn}
                onClick={() => adoptFormation(
                  { kind: 'existing_fixed', formationId: match.formation.id, formationName: match.formation.name },
                  match.formation.assignments,
                )}
              >
                {t('smartAssistant.createUseThisFormation')}
              </button>
            </div>
          ))}
          <button type="button" className={ghostBtn} onClick={() => setStep('notFound')}>
            {t('smartAssistant.createOptionFromScratch')}
          </button>
        </>
      )}

      {step === 'notFound' && primary && (
        <>
          <p className="text-sm leading-relaxed">
            {t('smartAssistant.createFixedNotFound', {
              name: primary.person.displayName || '', role: primary.roleName,
            })}
          </p>
          {sundayBase && (
            <button type="button" className={`${ghostBtn} text-left`} onClick={chooseReuseSunday}>
              <span className="block font-black">{t('smartAssistant.createOptionReuseSunday')}</span>
              <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
                {t('smartAssistant.createOptionReuseSundayHint', { formation: sundayBase.formation.name })}
              </span>
            </button>
          )}
          <button
            type="button"
            className={`${ghostBtn} text-left`}
            onClick={() => {
              setAssignments([{ userId: primary.person.uid, instrumentId: primary.roleId }]);
              setSource({ kind: 'new_fixed', formationName });
              setStep('builder');
            }}
          >
            <span className="block font-black">{t('smartAssistant.createOptionFromScratch')}</span>
            <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
              {t('smartAssistant.createOptionFromScratchHint')}
            </span>
          </button>
          <button
            type="button"
            className={`${ghostBtn} text-left`}
            onClick={() => adoptFormation(
              { kind: 'event_only' },
              [{ userId: primary.person.uid, instrumentId: primary.roleId }],
            )}
          >
            <span className="block font-black">{t('smartAssistant.createOptionEventOnly')}</span>
            <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
              {t('smartAssistant.createOptionEventOnlyHint')}
            </span>
          </button>
        </>
      )}

      {step === 'swapAdd' && primary && (
        <>
          <p className="text-sm leading-relaxed">
            {t('smartAssistant.createSwapOrAdd', {
              occupants: occupants.map((item) => userName(item.userId)).join(', '),
              role: primary.roleName,
            })}
          </p>
          <button type="button" className={primaryBtn} onClick={() => chooseSwapAdd('swap')}>
            {t('smartAssistant.createSwap')}
          </button>
          <button type="button" className={ghostBtn} onClick={() => chooseSwapAdd('add')}>
            {t('smartAssistant.createAddAlongside')}
          </button>
        </>
      )}

      {step === 'builder' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createBuilderTitle')}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('smartAssistant.createBuilderHint')}</p>
          {formationList(assignments, primary?.person.uid)}
          <div className="flex flex-wrap gap-2">
            {assignments.map((item, index) => (
              <button
                key={`${item.userId}-${index}`}
                type="button"
                className="flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-bold dark:border-white/10"
                onClick={() => setAssignments(assignments.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {userName(item.userId)} · {roleName(item.instrumentId)}
              </button>
            ))}
          </div>
          {catalog.map((option) => {
            const people = [...users]
              .filter((user) => !assignments.some((item) =>
                item.userId === user.uid && option.aliasIds.includes(item.instrumentId)))
              .sort((a, b) => Number(personHasSpecialty(b, option)) - Number(personHasSpecialty(a, option)))
              .slice(0, 6);
            if (!people.length) return null;
            return (
              <div key={option.key} className="space-y-1.5">
                <p className="text-xs font-black uppercase tracking-wide text-cyan-600 dark:text-cyan-300">
                  {option.name}
                </p>
                <div className="flex flex-wrap gap-2">
                  {people.map((person) => (
                    <button
                      key={person.uid}
                      type="button"
                      className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-2 text-xs font-bold hover:border-cyan-400/60 dark:border-white/10"
                      onClick={() => setAssignments([...assignments, {
                        userId: person.uid, instrumentId: option.id,
                      }])}
                    >
                      <Plus className="h-3.5 w-3.5 text-cyan-500" aria-hidden />
                      {person.displayName}
                      <span className="font-normal text-slate-400">
                        {personHasSpecialty(person, option)
                          ? t('smartAssistant.createHasSpecialty')
                          : t('smartAssistant.createNoSpecialty')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          <label className="block text-xs font-bold">
            {t('smartAssistant.createFormationName')}
            <input
              value={formationName}
              onChange={(event) => setFormationName(event.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
          <button
            type="button"
            className={primaryBtn}
            disabled={!assignments.length || !formationName.trim()}
            onClick={() => adoptFormation({ kind: 'new_fixed', formationName }, assignments)}
          >
            {t('smartAssistant.createContinue')}
          </button>
        </>
      )}

      {step === 'event' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createEventTitle')}</p>
          {formationList(assignments, primary?.person.uid)}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold">
              {t('smartAssistant.createDate')}
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs font-bold">
              {t('smartAssistant.createTime')}
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs font-bold">
              {t('smartAssistant.createEventType')}
              <select value={eventTypeId} onChange={(e) => setEventTypeId(e.target.value)} className={`${inputClass} mt-1`}>
                {eventTypes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold">
              {t('smartAssistant.createLocation')}
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className={`${inputClass} mt-1`}>
                {locations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          </div>
          {correctionBox}
          {conflicts.map((warning, index) => (
            <p key={index} role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
              {t(warning.kind === 'declined_same_day'
                ? 'smartAssistant.createConflictDeclined'
                : 'smartAssistant.createConflictAlready', {
                name: primary?.person.displayName || '',
              })}
            </p>
          ))}
          <button
            type="button"
            className={primaryBtn}
            disabled={!date || !eventTypeId || !locationId}
            onClick={() => setStep('songs')}
          >
            {t('smartAssistant.createChooseSongs')}
          </button>
        </>
      )}

      {step === 'songs' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createSongsTitle')}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('smartAssistant.createSongsHint')}</p>
          {renderTips()}
          <input
            value={songSearch}
            onChange={(event) => setSongSearch(event.target.value)}
            placeholder={t('smartAssistant.createSongsTitle')}
            className={inputClass}
            aria-label={t('smartAssistant.createSongsTitle')}
          />
          <div className="space-y-2">
            {songs
              .filter((song) => song.status !== 'inactive'
                && song.title.toLowerCase().includes(songSearch.toLowerCase()))
              .slice(0, 12)
              .map((song) => songRow(song))}
          </div>
          {selectedSongIds.length === 0 && source.kind === 'new_fixed' && (
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {t('smartAssistant.createNoSongSaveFixedOnly')}
            </p>
          )}
          <button
            type="button"
            className={primaryBtn}
            disabled={selectedSongIds.length === 0 && source.kind !== 'new_fixed'}
            onClick={() => setStep('preview')}
          >
            {t('smartAssistant.createPreviewTitle')} ({selectedSongIds.length})
          </button>
        </>
      )}

      {step === 'preview' && plan && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createPreviewTitle')}</p>
          <div className={`${cardClass} space-y-3`}>
            <p className="text-sm font-bold">
              {plan.source.kind === 'new_fixed'
                ? t('smartAssistant.createPreviewNewFixed', { name: plan.source.formationName })
                : plan.source.kind === 'existing_fixed'
                  ? t('smartAssistant.createPreviewExistingFixed', { name: plan.source.formationName })
                  : t('smartAssistant.createPreviewEventOnly')}
            </p>
            {formationList(assignments, primary?.person.uid)}
            {plan.event ? (
              <>
                <p className="text-sm">
                  {plan.event.date} · {plan.event.time || ''} ·{' '}
                  {eventTypes.find((item) => item.id === plan.event!.eventTypeId)?.name || ''} ·{' '}
                  {locations.find((item) => item.id === plan.event!.locationId)?.name || ''}
                </p>
                <ul className="space-y-1 text-sm">
                  {plan.event.songIds.map((songId) => (
                    <li key={songId}>♪ {songs.find((song) => song.id === songId)?.title || songId}</li>
                  ))}
                </ul>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.createPreviewDraft')}
                </p>
              </>
            ) : (
              <p className="text-sm">
                {t('smartAssistant.createPreviewFixedOnly', {
                  name: plan.source.kind === 'new_fixed' ? plan.source.formationName : '',
                })}
              </p>
            )}
          </div>
          {correctionBox}
          {missingSpecialty.length > 0 && props.canManageMembers && (
            <div className={`${cardClass} space-y-2`}>
              {missingSpecialty.map((item) => (
                <p key={`${item.userId}-${item.instrumentId}`} className="text-sm">
                  {t('smartAssistant.createSpecialtyScopeTitle', {
                    name: userName(item.userId), role: roleName(item.instrumentId),
                  })}
                </p>
              ))}
              <button
                type="button"
                aria-pressed={!markSpecialty}
                className={!markSpecialty ? primaryBtn : ghostBtn}
                onClick={() => setMarkSpecialty(false)}
              >
                {t('smartAssistant.createSpecialtyOnlyScale')}
              </button>
              <button
                type="button"
                aria-pressed={markSpecialty}
                className={markSpecialty ? primaryBtn : ghostBtn}
                onClick={() => setMarkSpecialty(true)}
              >
                {t('smartAssistant.createSpecialtyMarkToo')}
              </button>
            </div>
          )}
          <button type="button" className={primaryBtn} disabled={busy || !actions} onClick={() => void confirmSave()}>
            {t('smartAssistant.createConfirmSave')}
          </button>
          <button type="button" className={ghostBtn} onClick={() => setStep('songs')}>
            {t('smartAssistant.back')}
          </button>
        </>
      )}

      {step === 'done' && (
        <>
          <p className="flex items-center gap-2 text-sm font-black">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
            {t('smartAssistant.createDoneTitle')}
          </p>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {created.scaleId
              ? t('smartAssistant.createDoneDraft', { date, count: selectedSongIds.length })
              : t('smartAssistant.createDoneFixedOnly', { name: formationName })}
          </p>
          {published ? (
            <p role="status" className="text-sm font-bold text-emerald-600 dark:text-emerald-300">
              {t('smartAssistant.createPublished')}
            </p>
          ) : created.scaleId ? (
            <>
              <p className="text-sm">{t('smartAssistant.createPublishAsk')}</p>
              <button type="button" className={primaryBtn} disabled={busy} onClick={() => void publishNow()}>
                {t('smartAssistant.createPublishNow')}
              </button>
              <button type="button" className={ghostBtn} onClick={props.onBack}>
                {t('smartAssistant.createPublishLater')}
              </button>
            </>
          ) : (
            <button type="button" className={ghostBtn} onClick={props.onBack}>
              {t('smartAssistant.back')}
            </button>
          )}
        </>
      )}

      {step === 'suggest' && (
        <>
          <p className="flex items-center gap-2 text-sm font-black">
            <Sparkles className="h-5 w-5 text-cyan-500" aria-hidden />
            {t('smartAssistant.songTipsTitle')}
          </p>
          {renderTips(() => { setMode('scale'); setStep('who'); })}
        </>
      )}

      {step === 'songInput' && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createSongTitle')}</p>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('smartAssistant.createSongHint')}
          </p>
          {props.onOpenAiImport && (
            <button
              type="button"
              className={`${ghostBtn} text-left`}
              onClick={() => { logOnce('create_song', 'ai_import_opened'); props.onOpenAiImport?.(); }}
            >
              <span className="block font-black">
                <Sparkles className="mr-2 inline h-4 w-4 text-cyan-500" aria-hidden />
                {t('smartAssistant.createSongAiPath')}
                {!props.aiImportAllowed && (
                  <span className="ml-2 rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                    Pro
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
                {props.aiImportAllowed
                  ? t('smartAssistant.createSongAiPathHint')
                  : t('smartAssistant.createSongAiProHint')}
              </span>
            </button>
          )}
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {t('smartAssistant.createSongManualPath')}
          </p>
          <textarea
            value={songText}
            onChange={(event) => setSongText(event.target.value)}
            rows={8}
            className={inputClass}
            aria-label={t('smartAssistant.createSongTitle')}
          />
          <button
            type="button"
            className={primaryBtn}
            disabled={!songText.trim()}
            onClick={() => {
              const draft = parseSongDraft(songText);
              const withTeamKey = draft.key
                ? draft : { ...draft, key: teamKeyForTitle(draft.title, songs) || '' };
              setSongDraft(withTeamKey);
              if (!withTeamKey.title) setNotice(t('smartAssistant.createSongNeedTitle'));
              else { setNotice(''); logOnce('create_song'); setStep('songPreview'); }
            }}
          >
            {t('smartAssistant.createSongOrganize')}
          </button>
        </>
      )}

      {step === 'songPreview' && songDraft && (
        <>
          <p className="text-sm font-black">{t('smartAssistant.createSongPreviewTitle')}</p>
          <label className="block text-xs font-bold">
            {t('smartAssistant.createSongFieldTitle')}
            <input
              value={songDraft.title}
              onChange={(e) => setSongDraft({ ...songDraft, title: e.target.value })}
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold">
              {t('smartAssistant.createSongFieldArtist')}
              <input
                value={songDraft.artist}
                onChange={(e) => setSongDraft({ ...songDraft, artist: e.target.value })}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-bold">
              {t('smartAssistant.createSongFieldKey')}
              <input
                value={songDraft.key}
                onChange={(e) => setSongDraft({ ...songDraft, key: e.target.value })}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>
          {(songDraft.chords || songDraft.lyrics) && (
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-4 font-mono text-xs leading-relaxed dark:bg-white/[0.04]">
              {songDraft.chords || songDraft.lyrics}
            </pre>
          )}
          {duplicates.length > 0 && (
            <div className="space-y-2 rounded-2xl bg-amber-50 p-3 dark:bg-amber-500/10">
              <p role="status" className="text-sm text-amber-900 dark:text-amber-100">
                {t('smartAssistant.createSongDuplicate', { title: duplicates[0].title })}
              </p>
              {actions?.updateSong && props.canManageSongs && (
                confirmUpdateSongId === duplicates[0].id ? (
                  <>
                    <p className="text-xs leading-relaxed text-amber-900 dark:text-amber-100">
                      {t('smartAssistant.createSongUpdatePreview', {
                        title: duplicates[0].title,
                        key: songDraft.key || duplicates[0].selectedKey || duplicates[0].key || '—',
                        lines: (songDraft.chords || songDraft.lyrics || '').split('\n').filter(Boolean).length,
                      })}
                    </p>
                    <button
                      type="button"
                      className={primaryBtn}
                      disabled={busy}
                      onClick={() => void updateExistingSong(duplicates[0])}
                    >
                      {t('smartAssistant.createSongUpdateConfirm')}
                    </button>
                    <button type="button" className={ghostBtn} onClick={() => setConfirmUpdateSongId('')}>
                      {t('smartAssistant.back')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={ghostBtn}
                    onClick={() => setConfirmUpdateSongId(duplicates[0].id)}
                  >
                    {t('smartAssistant.createSongUpdateExisting', { title: duplicates[0].title })}
                  </button>
                )
              )}
            </div>
          )}
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !actions || !songDraft.title.trim() || !props.canManageSongs}
            onClick={() => void saveSong()}
          >
            {duplicates.length
              ? t('smartAssistant.createSongSaveAnyway')
              : t('smartAssistant.createSongSave')}
          </button>
          <button type="button" className={ghostBtn} onClick={() => setStep('songInput')}>
            {t('smartAssistant.back')}
          </button>
        </>
      )}

      {step === 'songDone' && (
        <>
          <p className="flex items-center gap-2 text-sm font-black">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
            {t('smartAssistant.createSongSaved', { title: savedSongTitle })}
          </p>
          <button
            type="button"
            className={primaryBtn}
            onClick={() => { setMode('scale'); setStep('who'); }}
          >
            <UserPlus className="mr-2 inline h-4 w-4" aria-hidden />
            {t('smartAssistant.createSongPutInScale')}
          </button>
          <button type="button" className={ghostBtn} onClick={props.onBack}>
            {t('smartAssistant.back')}
          </button>
        </>
      )}

      {['who', 'suggest', 'songInput'].includes(step) && (
        <button type="button" className={ghostBtn} onClick={props.onBack}>
          {t('smartAssistant.back')}
        </button>
      )}
    </div>
  );
};
