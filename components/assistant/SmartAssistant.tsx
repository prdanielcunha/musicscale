import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, Bell, CalendarPlus, CalendarSearch, CheckCircle2, ClipboardPaste, Copy, Gauge, HelpCircle, ImagePlus, KeyRound, LifeBuoy, MessageCircle, Mic, Music2, Radio, ShieldCheck, Sparkles, Square, ThumbsDown, ThumbsUp, Trash2, Upload, UserPlus, UserSearch, UserCheck, WifiOff, X } from 'lucide-react';
import { useAuth, useLimits } from '../../contexts/AuthContext';
import { buildMedleyRepertoireSong, isSongForMedley } from '../../utils/medleyRepertoireSong';
import { upsertMedleyRepertoireSong } from '../../services/medleyRepertoireWrite';
import { useMusic } from '../../contexts/MusicDataContext';
import { useOptionalApi } from '../../contexts/ApiContext';
import type { BandScale, EventAssignmentResponse, EventType, FixedBandScale, Instrument, Location, Role, Scale, Song, UserProfile } from '../../types';
import { CreateStudioPanel, type CreateMode, type CreateStudioActions } from './CreateStudioPanel';
import { CompleteStudioPanel, type CompleteMode, type CompleteStudioActions } from './CompleteStudioPanel';
import { Beta7StudioPanel, type Beta7Mode } from './Beta7StudioPanel';
import { requestAssistantAi } from '../../lib/smartAssistant/adapters';
import {
  buildCompleteProactiveAlerts, knowledgeFromLearning, matchApprovedKnowledge,
  readApprovedKnowledgeLocally, saveApprovedKnowledgeLocally,
} from '../../lib/smartAssistant/completeStudio';
import { detectPastedSongIntent, parseCreateScaleRequest } from '../../lib/smartAssistant/createStudio';
import { useModals } from '../../contexts/ModalContext';
import { useMusicScaleFeature } from '../../hooks/useMusicScaleEntitlements';
import { addDoc, collection, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useFeatureFlag } from '../../hooks/useFeatureFlag';
import { canAccessSmartAssistantFromEnv, canViewSmartAssistantMetrics } from '../../lib/smartAssistant/access';
import {
  appendLearningRecordLocally,
  buildActionPlan,
  buildHumanHandoffPacket,
  buildLearningRecord,
  diagnoseVocalProblem,
  executeActionPlan,
  findPersonCandidates,
  parseVocalRequest,
  readLearningRecordsLocally,
  updateLearningRecordLocally,
  type LearningRecord,
  type ActionPlan,
  type AssistantActions,
  type AssistantContext,
  type AssistantScope,
  type Diagnosis,
  type HumanHandoffPacket,
  type PersonCandidate,
} from '../../lib/smartAssistant/engine';
import {
  buildProactiveScaleAlerts,
  summarizeLocalLearning,
  summarizeScalePresence,
} from '../../lib/smartAssistant/presenceInsights';
import {
  assessEventOnlyAssignmentEligibility,
  buildEventOnlyAssignmentPlan,
  buildSongTranspositionPlan,
  diagnoseOrganizationSong,
  executeEventOnlyAssignmentPlan,
  executeSongTranspositionPlan,
  searchOrganizationSongs,
  type EventOnlyAssignmentPlan,
  type SongTranspositionPlan,
} from '../../lib/smartAssistant/songAndEvent';
import {
  analyzePastedText,
  problemOptionsForRoute,
  summarizeCombinedInput,
  validateScreenshot,
  type AssistantProblemId,
  type CombinedInputSummary,
  type ScreenshotAttachmentMeta,
} from '../../lib/smartAssistant/easyInput';
import {
  buildWhatsAppHandoffMessage,
  buildWhatsAppHandoffUrl,
} from '../../lib/smartAssistant/humanHandoff';
import {
  rankProblemsByUsage,
  readUsageSignalsLocally,
  recordUsageSignalLocally,
  type AssistantUsageSignals,
} from '../../lib/smartAssistant/learningSignals';
import { HELP_GROUPS, HELP_TOPICS, helpTopicById } from '../../lib/smartAssistant/helpCatalog';
import {
  aggregateAssistantMetrics,
  assistantCasesToCsv,
  buildAssistantCaseEvent,
  type AssistantCaseEvent,
  type AssistantCaseEventType,
  type AssistantEntryChannel,
} from '../../lib/smartAssistant/caseLog';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: {
    results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
  }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const isSmartAssistantEnabled = (input: {
  isAuthenticated?: boolean;
  hasOrganization?: boolean;
}): boolean => canAccessSmartAssistantFromEnv(input);

type Step =
  | 'ask'
  | 'understood'
  | 'presence'
  | 'presencePreview'
  | 'songs'
  | 'songDetail'
  | 'songPreview'
  | 'invite'
  | 'alerts'
  | 'plan'
  | 'learning'
  | 'eventScale'
  | 'eventPreview'
  | 'disambiguate'
  | 'formation'
  | 'scope'
  | 'preview'
  | 'guide'
  | 'done'
  | 'human'
  | 'discover'
  | 'guideTopic'
  | 'metrics'
  | 'create'
  | 'complete'
  | 'beta7'
  | 'message';

export interface SmartAssistantExpandedActions {
  respondOwn?: (scaleId: string, status: 'accepted' | 'maybe' | 'declined') => Promise<void>;
  updateSong?: (songId: string, patch: Partial<Song>) => Promise<void>;
  listSongs?: () => Promise<Song[]>;
  getSong?: (songId: string) => Promise<Song | null>;
  updateBandScaleAssignments?: (bandScaleId: string, assignments: BandScale['assignments']) => Promise<void>;
  listBandScales?: () => Promise<BandScale[]>;
}

export interface SmartAssistantShellProps {
  context: AssistantContext;
  /** Identidade para a mensagem de ajuda humana (só o que a pessoa já vê na tela). */
  organizationName?: string;
  actorName?: string;
  actorRoleLabel?: string;
  users: UserProfile[];
  instruments: Instrument[];
  formations: FixedBandScale[];
  actions: AssistantActions;
  scales?: Scale[];
  bandScales?: BandScale[];
  songs?: Song[];
  responsesByScaleId?: Record<string, EventAssignmentResponse[]>;
  planInfo?: { plan: string; status: string; trialEndsAt?: string | null };
  expandedActions?: SmartAssistantExpandedActions;
  eventTypes?: EventType[];
  locations?: Location[];
  createActions?: CreateStudioActions;
  completeActions?: CompleteStudioActions;
  roles?: Role[];
  onNavigate: (path: string) => void;
  onAfterAction?: () => void;
  /** Métricas, fila de aprendizado e exportação: só administrador global/CEO. */
  canViewMetrics?: boolean;
  initialOpen?: boolean;
  /** Importador por IA já existente no app (gate Pro/cota dele). */
  onOpenAiImport?: () => void;
  aiImportAllowed?: boolean;
}

export const SmartAssistantShell: React.FC<SmartAssistantShellProps> = ({
  context,
  organizationName,
  actorName,
  actorRoleLabel,
  users,
  instruments,
  formations,
  actions,
  scales = [],
  bandScales = [],
  songs = [],
  responsesByScaleId = {},
  planInfo,
  expandedActions,
  eventTypes = [],
  locations = [],
  createActions,
  completeActions,
  roles = [],
  onNavigate,
  onAfterAction,
  canViewMetrics = false,
  initialOpen = false,
  onOpenAiImport,
  aiImportAllowed = false,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(initialOpen);
  const [step, setStep] = useState<Step>('ask');
  const [text, setText] = useState('');
  const [requestText, setRequestText] = useState('');
  const [candidates, setCandidates] = useState<PersonCandidate[]>([]);
  const [person, setPerson] = useState<UserProfile | undefined>();
  const [formationId, setFormationId] = useState<string | undefined>();
  const [diagnosis, setDiagnosis] = useState<Diagnosis | undefined>();
  const [plan, setPlan] = useState<ActionPlan | undefined>();
  const [message, setMessage] = useState('');
  const [packet, setPacket] = useState<HumanHandoffPacket | undefined>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [presenceStatus, setPresenceStatus] = useState<'accepted' | 'maybe' | 'declined'>('accepted');
  const [songQuery, setSongQuery] = useState('');
  const [selectedSong, setSelectedSong] = useState<Song | undefined>();
  const [songPlan, setSongPlan] = useState<SongTranspositionPlan | undefined>();
  const [eventPlan, setEventPlan] = useState<EventOnlyAssignmentPlan | undefined>();
  const [alertsEnabled, setAlertsEnabled] = useState(() => {
    try { return window.localStorage.getItem(`smart-assistant-alerts:${context.organizationId}`) !== 'off'; } catch { return true; }
  });
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>(() => {
    try { return JSON.parse(window.localStorage.getItem(`smart-assistant-dismissed:${context.organizationId}`) || '[]'); } catch { return []; }
  });
  const [learningRecords, setLearningRecords] = useState<LearningRecord[]>([]);
  const [selectedProblem, setSelectedProblem] = useState<AssistantProblemId | undefined>();
  const [usedVoice, setUsedVoice] = useState(false);
  const [usedPaste, setUsedPaste] = useState(false);
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'done' | 'unavailable' | 'error'>('idle');
  const [screenshot, setScreenshot] = useState<{ meta: ScreenshotAttachmentMeta; url: string } | undefined>();
  const [inputNotice, setInputNotice] = useState('');
  const [inputSummary, setInputSummary] = useState<CombinedInputSummary | undefined>();
  const [discoverStage, setDiscoverStage] = useState(0);
  const [usageSignals, setUsageSignals] = useState<AssistantUsageSignals>(() =>
    readUsageSignalsLocally(context.organizationId));
  const [feedbackGiven, setFeedbackGiven] = useState<boolean | undefined>();
  const [whatsAppMessage, setWhatsAppMessage] = useState('');
  const [showMoreHelps, setShowMoreHelps] = useState(false);
  const [createMode, setCreateMode] = useState<CreateMode>('scale');
  const [createInitialText, setCreateInitialText] = useState('');
  const [completeMode, setCompleteMode] = useState<CompleteMode>('medley');
  const [beta7Mode, setBeta7Mode] = useState<Beta7Mode>('sunday');
  const [knowledgeTrigger, setKnowledgeTrigger] = useState('');
  const [knowledgeAnswer, setKnowledgeAnswer] = useState('');
  const [knowledgeDone, setKnowledgeDone] = useState(false);
  const [metricsDays, setMetricsDays] = useState<7 | 30>(30);
  const [metricsEvents, setMetricsEvents] = useState<AssistantCaseEvent[] | null>(null);
  const [metricsError, setMetricsError] = useState(false);
  const sessionIdRef = useRef(`assistant-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const [fabExpanded, setFabExpanded] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem('smart-assistant-fab-seen') === '1') return;
      setFabExpanded(true);
      const timer = window.setTimeout(() => {
        setFabExpanded(false);
        try { window.localStorage.setItem('smart-assistant-fab-seen', '1'); } catch { /* ignore */ }
      }, 4000);
      return () => window.clearTimeout(timer);
    } catch { return undefined; }
  }, []);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const formation = useMemo(
    () => formations.find((item) => item.id === formationId) || formations[0],
    [formations, formationId],
  );

  useEffect(() => () => {
    recognitionRef.current?.stop();
    if (screenshot?.url) URL.revokeObjectURL(screenshot.url);
  }, [screenshot?.url]);

  const nextPresenceScale = useMemo(() => scales
    .filter((scale) => scale.status === 'published' && (scale.eventAssignments?.length || 0) > 0)
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))[0], [scales]);
  const presenceSummary = useMemo(() => nextPresenceScale ? summarizeScalePresence({
    scale: nextPresenceScale,
    responses: responsesByScaleId[nextPresenceScale.id] || [],
    actorUid: context.actorUid,
    organizationId: context.organizationId,
  }) : undefined, [nextPresenceScale, responsesByScaleId, context]);
  const baseAlerts = useMemo(() => alertsEnabled ? buildProactiveScaleAlerts({
    scales,
    responsesByScaleId,
    organizationId: context.organizationId,
    dismissedIds: dismissedAlerts,
  }) : [], [alertsEnabled, scales, responsesByScaleId, context.organizationId, dismissedAlerts]);
  const completeAlerts = useMemo(() => alertsEnabled ? buildCompleteProactiveAlerts({
    scales, songs, organizationId: context.organizationId, dismissedIds: dismissedAlerts,
  }) : [], [alertsEnabled, scales, songs, context.organizationId, dismissedAlerts]);
  const alerts = useMemo(() => [...baseAlerts, ...completeAlerts]
    .sort((a, b) => a.daysUntil - b.daysUntil).slice(0, 8),
  [baseAlerts, completeAlerts]);
  const songResults = useMemo(() => searchOrganizationSongs({
    organizationId: context.organizationId, query: songQuery, songs, limit: 8,
  }), [context.organizationId, songQuery, songs]);
  const learningSummary = useMemo(() => summarizeLocalLearning(learningRecords, {
    organizationId: context.organizationId,
  }), [learningRecords, context.organizationId]);

  const record = (outcome: 'resolved' | 'guided' | 'human_handoff' | 'failed' | 'cancelled', scope?: AssistantScope) => {
    appendLearningRecordLocally(buildLearningRecord({
      organizationId: context.organizationId,
      diagnosisCode: diagnosis?.code || 'not_diagnosed',
      scope,
      outcome,
    }));
  };

  const signal = (event: Parameters<typeof recordUsageSignalLocally>[1]) => {
    setUsageSignals(recordUsageSignalLocally(context.organizationId, event));
  };

  const logCase = (
    eventType: AssistantCaseEventType,
    options: {
      problemId?: AssistantProblemId;
      entryChannel?: AssistantEntryChannel;
      summary?: string;
      diagnosisCode?: string;
      actionExecuted?: string;
    } = {},
  ) => {
    // Banco de dúvidas: evento mascarado, create-only; falha nunca bloqueia
    // a ajuda. Leitura só administrador global (firestore.rules).
    const event = buildAssistantCaseEvent({
      sessionId: sessionIdRef.current,
      organizationId: context.organizationId,
      organizationName,
      userId: context.actorUid,
      userRole: actorRoleLabel,
      eventType,
      problemId: options.problemId || selectedProblem,
      entryChannel: options.entryChannel
        || (usedVoice ? 'voice' : screenshot ? 'screenshot' : usedPaste ? 'paste' : selectedProblem ? 'problem_phrase' : 'text'),
      summary: options.summary || (requestText || text).trim() || undefined,
      diagnosisCode: options.diagnosisCode || diagnosis?.code,
      actionExecuted: options.actionExecuted,
      route: window.location.pathname,
    });
    addDoc(collection(db, 'assistant_cases'), { ...event, createdAt: serverTimestamp() })
      .catch(() => undefined);
  };

  const giveFeedback = (resolved: boolean) => {
    setFeedbackGiven(resolved);
    if (selectedProblem) signal({ kind: 'feedback', problem: selectedProblem, resolved });
    logCase(resolved ? 'feedback_positive' : 'feedback_negative');
    logCase(resolved ? 'resolved' : 'unresolved');
    if (!resolved) {
      // Não resolveu entra na fila de aprendizado: nenhuma resposta muda sem aprovação humana.
      appendLearningRecordLocally(buildLearningRecord({
        organizationId: context.organizationId,
        diagnosisCode: diagnosis?.code || `feedback_unresolved:${selectedProblem || 'unknown'}`,
        outcome: 'failed',
      }));
    }
  };

  const feedbackBlock = (
    <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
      {feedbackGiven === undefined ? (
        <>
          <p className="text-sm font-bold">{t('smartAssistant.feedbackQuestion')}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => giveFeedback(true)} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-black text-white">
              <ThumbsUp className="h-4 w-4" aria-hidden /> {t('smartAssistant.feedbackYes')}
            </button>
            <button type="button" onClick={() => giveFeedback(false)} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-black dark:border-white/15">
              <ThumbsDown className="h-4 w-4" aria-hidden /> {t('smartAssistant.feedbackNo')}
            </button>
          </div>
        </>
      ) : (
        <p role="status" className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {t(feedbackGiven ? 'smartAssistant.feedbackThanks' : 'smartAssistant.feedbackQueued')}
        </p>
      )}
    </div>
  );

  const resetAssistant = () => {
    recognitionRef.current?.stop();
    if (screenshot?.url) URL.revokeObjectURL(screenshot.url);
    setStep('ask');
    setText('');
    setRequestText('');
    setCandidates([]);
    setPerson(undefined);
    setFormationId(undefined);
    setDiagnosis(undefined);
    setPlan(undefined);
    setMessage('');
    setPacket(undefined);
    setCopied(false);
    setBusy(false);
    setSongQuery('');
    setSelectedSong(undefined);
    setSongPlan(undefined);
    setEventPlan(undefined);
    setSelectedProblem(undefined);
    setUsedVoice(false);
    setUsedPaste(false);
    setVoiceState('idle');
    setScreenshot(undefined);
    setInputNotice('');
    setInputSummary(undefined);
    setFeedbackGiven(undefined);
    setWhatsAppMessage('');
    setShowMoreHelps(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openMetrics = async () => {
    if (!canViewMetrics) return;
    setStep('metrics');
    setMetricsError(false);
    setMetricsEvents(null);
    try {
      const snapshot = await getDocs(query(
        collection(db, 'assistant_cases'),
        orderBy('createdAtMs', 'desc'),
        limit(1000),
      ));
      setMetricsEvents(snapshot.docs.map((item) => item.data() as unknown as AssistantCaseEvent));
    } catch {
      setMetricsError(true);
      setMetricsEvents([]);
    }
  };

  const downloadMetrics = (kind: 'csv' | 'json') => {
    if (!canViewMetrics) return;
    const events = metricsEvents || [];
    const content = kind === 'csv'
      ? assistantCasesToCsv(events)
      : JSON.stringify(events, null, 2);
    const url = URL.createObjectURL(new Blob([content], {
      type: kind === 'csv' ? 'text/csv' : 'application/json',
    }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `musicscale-assistente-casos.${kind}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const prepareHuman = () => {
    const summary = inputSummary || summarizeCombinedInput({
      selectedProblem, text: requestText || text, hasScreenshot: !!screenshot, usedVoice,
    });
    const nextPacket = buildHumanHandoffPacket({
      context,
      request: requestText || text,
      diagnosisCode: diagnosis?.code || 'not_diagnosed',
      attempted: diagnosis ? [`diagnosis:${diagnosis.code}`] : [],
      selectedProblem: summary.selectedProblem,
      inputSources: [
        ...(selectedProblem ? ['problem_selector' as const] : []),
        ...(text.trim() ? ['text' as const] : []),
        ...(usedVoice ? ['voice' as const] : []),
        ...(usedPaste ? ['paste' as const] : []),
        ...(screenshot ? ['screenshot' as const] : []),
      ],
      pastedKind: summary.pastedKind,
      screenshot: screenshot?.meta,
    });
    setPacket(nextPacket);
    const problemText = (requestText || text).trim()
      || (selectedProblem ? problemLabel(selectedProblem).title : '');
    const attemptedText = diagnosis
      ? t('smartAssistant.waTriedDiagnosis', { diagnosis: diagnosisMessage() })
      : selectedProblem
        ? t('smartAssistant.waTriedProblem', { problem: problemLabel(selectedProblem).title })
        : '';
    setWhatsAppMessage(buildWhatsAppHandoffMessage({
      organizationName,
      actorName,
      actorRoleLabel,
      problemSummary: problemText || undefined,
      attemptedSummary: attemptedText || undefined,
      labels: {
        greeting: t('smartAssistant.waGreeting'),
        church: t('smartAssistant.waChurch'),
        iAm: t('smartAssistant.waIAm'),
        whatHappened: t('smartAssistant.waWhatHappened'),
        alreadyTried: t('smartAssistant.waAlreadyTried'),
        closing: t('smartAssistant.waClosing'),
      },
    }));
    setCopied(false);
    setStep('human');
    record('human_handoff');
    logCase('whatsapp_handoff', { summary: problemText || undefined });
  };

  const continueWithPerson = (selected: UserProfile, selectedFormationId?: string) => {
    const nextDiagnosis = diagnoseVocalProblem({
      context,
      person: selected,
      instruments,
      formations,
      formationId: selectedFormationId || formationId,
    });
    setPerson(selected);
    setDiagnosis(nextDiagnosis);
    if (nextDiagnosis.code === 'already_ready') {
      setMessage(t('smartAssistant.diagnosisReady'));
      setStep('message');
      record('resolved');
      return;
    }
    if (formations.length > 1 && !selectedFormationId && !formationId) {
      setStep('formation');
      return;
    }
    setStep('scope');
  };

  const navigateWithHighlight = (path: string, labels: string[]) => {
    setOpen(false);
    onNavigate(path);
    const startedAt = Date.now();
    const findAndHighlight = () => {
      const elements = Array.from(document.querySelectorAll('button, a, [role="button"]')) as HTMLElement[];
      const target = elements.find((element) => {
        const rect = element.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0
          && window.getComputedStyle(element).visibility !== 'hidden'
          && window.getComputedStyle(element).display !== 'none';
        return visible && labels.some((label) => label.trim()
          && element.textContent?.trim().toLowerCase().includes(label.trim().toLowerCase()));
      });
      if (!target) {
        // Destination pages are lazy and may hydrate after the route change.
        // Keep looking briefly instead of silently giving up after one tick.
        if (Date.now() - startedAt < 8000) {
          window.setTimeout(findAndHighlight, 250);
        }
        return;
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const previous = target.style.cssText;
      target.style.outline = '3px solid #6366f1';
      target.style.outlineOffset = '3px';
      window.setTimeout(() => { target.style.cssText = previous; }, 6000);
    };
    window.setTimeout(findAndHighlight, 250);
  };

  const openLearning = () => {
    if (!canViewMetrics) return;
    setLearningRecords(readLearningRecordsLocally(context.organizationId));
    setStep('learning');
  };

  const problemLabel = (problem: AssistantProblemId): { title: string; hint: string } => {
    switch (problem) {
      case 'vocal_missing': return { title: t('smartAssistant.problemVocal'), hint: t('smartAssistant.problemVocalHint') };
      case 'presence': return { title: t('smartAssistant.topicPresence'), hint: t('smartAssistant.topicPresenceHint') };
      case 'songs': return { title: t('smartAssistant.topicSongs'), hint: t('smartAssistant.topicSongsHint') };
      case 'invite': return { title: t('smartAssistant.topicInvite'), hint: t('smartAssistant.topicInviteHint') };
      case 'alerts': return { title: t('smartAssistant.topicAlerts'), hint: alerts.length ? `${alerts.length}` : t('smartAssistant.topicAlertsHint') };
      case 'plan': return { title: t('smartAssistant.topicPlan'), hint: t('smartAssistant.topicPlanHint') };
      case 'learning': return { title: t('smartAssistant.topicLearning'), hint: t('smartAssistant.topicLearningHint') };
      case 'create_scale_event': return { title: t('smartAssistant.createProblemCreateScaleEvent'), hint: t('smartAssistant.createScaleShortcutHint') };
      case 'create_fixed_formation': return { title: t('smartAssistant.createProblemCreateFixed'), hint: t('smartAssistant.createOptionFromScratchHint') };
      case 'create_song': return { title: t('smartAssistant.createProblemCreateSong'), hint: t('smartAssistant.createSongShortcutHint') };
      case 'suggest_songs': return { title: t('smartAssistant.createProblemSuggestSongs'), hint: t('smartAssistant.suggestSongsShortcutHint') };
      case 'create_scale':
      case 'permissions_roles':
      case 'import_chart':
      case 'duplicate_song':
      case 'login_access':
      case 'notifications':
      case 'offline':
      case 'stage_tools':
      case 'live_direction':
        return {
          title: t(`smartAssistant.help_${problem}_title`),
          hint: t(`smartAssistant.help_${problem}_hint`),
        };
      default: return { title: t('smartAssistant.problemOther'), hint: t('smartAssistant.problemOtherHint') };
    }
  };

  const attachScreenshot = (file?: File | null) => {
    if (!file) return;
    const result = validateScreenshot(file);
    if (result.ok === false) {
      setInputNotice(t(result.errorCode === 'too_large'
        ? 'smartAssistant.printTooLarge'
        : result.errorCode === 'empty_file'
          ? 'smartAssistant.printEmpty'
          : 'smartAssistant.printUnsupported'));
      return;
    }
    if (screenshot?.url) URL.revokeObjectURL(screenshot.url);
    setScreenshot({ meta: result.meta, url: URL.createObjectURL(file) });
    setInputNotice(t('smartAssistant.printPrivacy'));
  };

  const removeScreenshot = () => {
    if (screenshot?.url) URL.revokeObjectURL(screenshot.url);
    setScreenshot(undefined);
    setInputNotice('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const applyPastedText = (raw: string) => {
    const analysis = analyzePastedText(raw);
    setText(analysis.cleanedText);
    setUsedPaste(true);
    if (!selectedProblem && analysis.suggestedProblem) setSelectedProblem(analysis.suggestedProblem);
    setInputNotice(t('smartAssistant.pasteDetected'));
  };

  const pasteFromClipboard = async () => {
    try {
      const raw = await navigator.clipboard.readText();
      if (!raw.trim()) throw new Error('empty clipboard');
      applyPastedText(raw);
    } catch {
      setInputNotice(t('smartAssistant.pasteUnavailable'));
    }
  };

  const toggleVoice = () => {
    if (voiceState === 'listening') {
      recognitionRef.current?.stop();
      return;
    }
    const browserWindow = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Recognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceState('unavailable');
      setInputNotice(t('smartAssistant.voiceUnavailable'));
      return;
    }
    const recognition = new Recognition();
    recognition.lang = t('smartAssistant.voiceLang', 'pt-BR');
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(' ')
        .trim();
      if (transcript) {
        setText(transcript);
        setUsedVoice(true);
        const suggested = analyzePastedText(transcript).suggestedProblem;
        if (!selectedProblem && suggested) setSelectedProblem(suggested);
      }
    };
    recognition.onerror = () => {
      setVoiceState('error');
      setInputNotice(t('smartAssistant.voiceError'));
    };
    recognition.onend = () => {
      setVoiceState((current) => current === 'listening' ? 'done' : current);
      setInputNotice(t('smartAssistant.voiceTranscribing'));
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceState('listening');
      setInputNotice(t('smartAssistant.voiceListening'));
    } catch {
      setVoiceState('error');
      setInputNotice(t('smartAssistant.voiceError'));
    }
  };

  const prepareStart = () => {
    const summary = summarizeCombinedInput({
      selectedProblem,
      text,
      hasScreenshot: !!screenshot,
      usedVoice,
    });
    setInputSummary(summary);
    setRequestText(text);
    setStep('understood');
  };

  const start = () => {
    const summary = inputSummary || summarizeCombinedInput({
      selectedProblem, text, hasScreenshot: !!screenshot, usedVoice,
    });
    const problem = summary.selectedProblem;
    setRequestText(text);
    const createIntent = parseCreateScaleRequest(text);
    const isCreateProblem = problem === 'create_scale_event' || problem === 'create_fixed_formation'
      || problem === 'create_song' || problem === 'suggest_songs'
      || (createIntent.wantsScale && createIntent.assignments.length > 0);
    if (isCreateProblem) {
      const mode: CreateMode = problem === 'create_song' ? 'song'
        : problem === 'suggest_songs' ? 'suggest' : 'scale';
      const problemId = problem === 'create_song' || problem === 'suggest_songs'
        || problem === 'create_fixed_formation' ? problem : 'create_scale_event';
      setSelectedProblem(problemId);
      setCreateMode(mode);
      setCreateInitialText(text);
      // Resumo minimizado: sem nomes de pessoas no banco de dúvidas.
      logCase('case_started', { problemId, summary: problemId });
      setStep('create');
      return;
    }
    const normalizedIntent = text.toLowerCase();
    const beta7Intent: Beta7Mode | null = /(domingo pronto|prepara.*domingo|monta.*domingo|escala de domingo)/.test(normalizedIntent) ? 'sunday'
      : /(saúde da equipe|saude da equipe|sobrecarga|rodízio|rodizio|quem sumiu|nunca.*chamad)/.test(normalizedIntent) ? 'team'
      : /(relatório do ministro|relatorio do ministro|relatório do mês|relatorio do mes|memória da igreja|memoria da igreja|mais cantadas)/.test(normalizedIntent) ? 'report'
      : /(primeira escala|começar do zero|comecar do zero|igreja nova|onboarding|repertório inicial|repertorio inicial)/.test(normalizedIntent) ? 'onboarding' : null;
    if (beta7Intent) {
      setBeta7Mode(beta7Intent);
      setCreateInitialText(text);
      logCase('case_started', { problemId: 'create_scale_event', summary: `beta7_${beta7Intent}` });
      setStep('beta7');
      return;
    }
    const completeIntent: CompleteMode | null = /medley/.test(normalizedIntent) ? 'medley'
      : /(direção ao vivo|direcao ao vivo|ao vivo|live)/.test(normalizedIntent) ? 'live'
      : /(ensaio|ensaiar)/.test(normalizedIntent) ? 'rehearsal'
      : /(convida|convidar|convite)/.test(normalizedIntent) ? 'inviteSmart' : null;
    if (completeIntent) {
      setCompleteMode(completeIntent);
      setCreateInitialText(text);
      logCase('case_started', { problemId: completeIntent === 'inviteSmart' ? 'invite' : 'create_scale_event', summary: completeIntent });
      setStep('complete');
      return;
    }
    const approvedKnowledge = matchApprovedKnowledge(
      text, readApprovedKnowledgeLocally(context.organizationId), context.organizationId,
    );
    if (approvedKnowledge && problem === 'other') {
      logCase('resolved', { summary: 'approved_knowledge', actionExecuted: 'approved_knowledge_used' });
      setMessage(approvedKnowledge.answer);
      setStep('message');
      return;
    }
    logCase('case_started', { problemId: problem === 'other' ? undefined : problem, summary: text.trim() || undefined });
    if (problem === 'presence') { setStep('presence'); return; }
    if (problem === 'invite') { setStep('invite'); return; }
    if (problem === 'plan') { setStep('plan'); return; }
    if (problem === 'alerts') { setStep('alerts'); return; }
    if (problem === 'learning') { if (canViewMetrics) openLearning(); return; }
    if (helpTopicById(problem)) { setStep('guideTopic'); return; }
    if (problem === 'songs') {
      setSongQuery(text.replace(/.*?(musica|repertorio|cifra|tom|transpor|song|repertoire|chart|key|transpose|cancion|tono)\s*/i, '').trim());
      setStep('songs');
      return;
    }
    if (problem === 'other') {
      const plan = (planInfo?.plan || '').toLowerCase();
      const status = (planInfo?.status || '').toLowerCase();
      const isPro = ['pro', 'premium', 'pro_unlimited'].includes(plan)
        && ['active', 'trialing'].includes(status);
      if (isPro && text.trim()) {
        // NestAI (servidor, gate Pro + balde assistant): só entende e
        // propõe; qualquer falha cai no caminho determinístico abaixo.
        void requestAssistantAi({
          mode: 'interpret', organizationId: context.organizationId,
          text, route: context.route,
          formationNames: formations.map((f) => f.name),
        }).then((ai) => {
          if (ai.source === 'nestai' && ai.intent && ai.intent !== 'unknown'
            && (ai.confidence || 0) >= 0.5) {
            logCase('resolved', { summary: 'nestai_interpret', actionExecuted: ai.intent });
            if (ai.intent === 'create.scale' || ai.intent === 'create.fixed_formation') {
              setCreateMode('scale'); setCreateInitialText(text); setStep('create');
            } else if (ai.intent === 'create.song') {
              setCreateMode('song'); setCreateInitialText(text); setStep('create');
            } else if (ai.intent === 'suggest.songs') {
              setBeta7Mode('sunday'); setStep('beta7');
            } else if (ai.intent === 'presence.next_scale') {
              setStep('presence');
            } else if (ai.intent === 'team.invite_guide') {
              setCompleteMode('inviteSmart'); setCreateInitialText(text); setStep('complete');
            } else if (ai.intent === 'human_handoff') {
              setStep('human');
            } else {
              setMessage(ai.clarifyingQuestion || t('smartAssistant.unsupported'));
              setStep('message');
            }
            return;
          }
          signal({ kind: 'not_understood', text });
          logCase('not_understood', { summary: text });
          setMessage(ai.clarifyingQuestion || t('smartAssistant.unsupported'));
          setStep('message');
        });
        return;
      }
      signal({ kind: 'not_understood', text });
      logCase('not_understood', { summary: text });
      setMessage(t('smartAssistant.unsupported'));
      setStep('message');
      return;
    }
    const request = parseVocalRequest(text)
      || (problem === 'vocal_missing' && text.trim()
        ? parseVocalRequest(`coloca ${text.trim()} como vocal`)
        : null);
    setPlan(undefined);
    setDiagnosis(undefined);
    setPerson(undefined);
    setFormationId(undefined);
    if (!request) {
      if (text.trim()) { signal({ kind: 'not_understood', text }); logCase('not_understood', { summary: text }); }
      setMessage(t('smartAssistant.missingPerson'));
      setStep('message');
      return;
    }
    const found = findPersonCandidates(request, users, instruments, context.organizationId);
    setCandidates(found);
    if (found.length === 0) {
      setDiagnosis(diagnoseVocalProblem({ context, instruments, formations }));
      setMessage(t('smartAssistant.notFound'));
      setStep('message');
      return;
    }
    if (found.length > 1) {
      setStep('disambiguate');
      return;
    }
    const selected = users.find((user) => user.uid === found[0].uid);
    if (selected) continueWithPerson(selected);
  };

  const chooseScope = (scope: AssistantScope) => {
    if (!diagnosis) return;
    if (scope === 'guide_only') {
      setStep('guide');
      record('guided', scope);
      return;
    }
    const nextPlan = buildActionPlan({ context, diagnosis, scope });
    if (!nextPlan || nextPlan.changes.length === 0) {
      setMessage(t('smartAssistant.diagnosisReady'));
      setStep('message');
      return;
    }
    setPlan(nextPlan);
    setStep('preview');
  };

  const confirm = async () => {
    if (!plan || !person || busy) return;
    setBusy(true);
    const result = await executeActionPlan({
      context,
      plan,
      confirmationToken: plan.confirmationToken,
      person,
      formation,
      actions,
    });
    setBusy(false);
    if (result.ok && result.verified) {
      onAfterAction?.();
      setStep('done');
      record('resolved', plan.scope);
    } else {
      setMessage(t('smartAssistant.failed'));
      setStep('message');
      record('failed', plan.scope);
    }
  };

  const confirmPresence = async () => {
    if (!nextPresenceScale || !expandedActions?.respondOwn || busy) return;
    setBusy(true);
    try {
      await expandedActions.respondOwn(nextPresenceScale.id, presenceStatus);
      onAfterAction?.();
      setMessage(t('smartAssistant.presenceDone'));
      setStep('message');
      appendLearningRecordLocally(buildLearningRecord({
        organizationId: context.organizationId, diagnosisCode: 'presence_own_response', outcome: 'resolved',
      }));
    } catch {
      setMessage(t('smartAssistant.failed'));
      setStep('message');
    } finally { setBusy(false); }
  };

  const chooseSongKey = (targetKey: string) => {
    if (!selectedSong) return;
    const result = buildSongTranspositionPlan({
      context: {
        organizationId: context.organizationId,
        actorUid: context.actorUid,
        permissions: {
          manageSongs: context.canManageSongs,
          manageChords: context.canManageChords,
          manageScales: context.canManageScales,
        },
      },
      song: selectedSong,
      targetKey,
    });
    if (result.ok === false) {
      setMessage(result.errorCode === 'chord_key_review_required'
        ? t('smartAssistant.songKeyMismatch', {
          detected: result.diagnosis.keyConsistency?.detectedKey || '?',
          key: result.diagnosis.effectiveKey || '?',
        })
        : t('smartAssistant.failed'));
      setStep('message');
      return;
    }
    setSongPlan(result.plan);
    setStep('songPreview');
  };

  const confirmSong = async () => {
    if (!songPlan || !selectedSong || !expandedActions?.updateSong || !expandedActions?.listSongs || busy) return;
    setBusy(true);
    const result = await executeSongTranspositionPlan({
      context: {
        organizationId: context.organizationId,
        actorUid: context.actorUid,
        permissions: {
          manageSongs: context.canManageSongs,
          manageChords: context.canManageChords,
          manageScales: context.canManageScales,
        },
      },
      plan: songPlan,
      confirmationToken: songPlan.confirmationToken,
      song: selectedSong,
      actions: { updateSong: expandedActions.updateSong, listSongs: expandedActions.listSongs, getSong: expandedActions.getSong },
    });
    setBusy(false);
    setMessage(result.ok ? t('smartAssistant.songSaved') : t('smartAssistant.failed'));
    setStep('message');
    if (result.ok) onAfterAction?.();
  };

  const eligibleEventScales = useMemo(() => {
    if (!person || !diagnosis?.vocalInstrument) return [];
    return scales.filter((scale) => assessEventOnlyAssignmentEligibility({
      context: {
        organizationId: context.organizationId,
        actorUid: context.actorUid,
        permissions: { manageScales: context.canManageScales },
      },
      scale,
      bandScales,
      userId: person.uid,
      instrumentId: diagnosis.vocalInstrument!.id,
    }).eligible);
  }, [person, diagnosis, scales, bandScales, context]);

  const chooseEventScale = (scale: Scale) => {
    if (!person || !diagnosis?.vocalInstrument) return;
    const result = buildEventOnlyAssignmentPlan({
      context: {
        organizationId: context.organizationId,
        actorUid: context.actorUid,
        permissions: { manageScales: context.canManageScales },
      },
      scale,
      bandScales,
      userId: person.uid,
      instrumentId: diagnosis.vocalInstrument.id,
    });
    if (result.ok === false) {
      setMessage(t('smartAssistant.eventOnlyUnavailable'));
      setStep('message');
      return;
    }
    setEventPlan(result.plan);
    setStep('eventPreview');
  };

  const confirmEventOnly = async () => {
    if (!eventPlan || !expandedActions?.updateBandScaleAssignments || !expandedActions?.listBandScales || busy) return;
    const scale = scales.find((item) => item.id === eventPlan.scaleId);
    if (!scale) return;
    setBusy(true);
    const result = await executeEventOnlyAssignmentPlan({
      context: {
        organizationId: context.organizationId,
        actorUid: context.actorUid,
        permissions: { manageScales: context.canManageScales },
      },
      plan: eventPlan,
      confirmationToken: eventPlan.confirmationToken,
      scale,
      bandScales,
      actions: {
        updateBandScaleAssignments: expandedActions.updateBandScaleAssignments,
        listBandScales: expandedActions.listBandScales,
      },
    });
    setBusy(false);
    if (result.ok) {
      onAfterAction?.();
      setStep('done');
    } else {
      setMessage(t('smartAssistant.failed'));
      setStep('message');
    }
  };

  const diagnosisMessage = () => {
    if (!diagnosis) return '';
    if (diagnosis.code === 'permission_missing') return t('smartAssistant.diagnosisPermission');
    if (diagnosis.code === 'no_fixed_formation') return t('smartAssistant.diagnosisNoFormation');
    return t('smartAssistant.diagnosisMissing');
  };

  const choiceButton = (
    title: string,
    hint: string,
    onClick: () => void,
    key?: string,
  ) => (
    <button
      key={key || title}
      type="button"
      onClick={onClick}
      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-indigo-500/50 dark:border-white/10 dark:bg-white/[0.04]"
    >
      <span className="block text-sm font-bold text-slate-900 dark:text-white">{title}</span>
      {hint ? <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{hint}</span> : null}
    </button>
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          if (!fabExpanded) { setFabExpanded(true); return; }
          setOpen(true);
        }}
        onMouseEnter={() => setFabExpanded(true)}
        onMouseLeave={() => setFabExpanded(false)}
        className={`fixed bottom-[104px] right-4 z-[95] flex h-11 min-h-[44px] items-center justify-center gap-2 overflow-hidden rounded-full border border-cyan-300/30 bg-[#0a1218]/85 text-[13px] font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-all duration-300 hover:border-cyan-300/50 md:bottom-6 ${fabExpanded ? 'w-auto px-4' : 'w-11 px-0'}`}
        aria-label={`${t('smartAssistant.open')} — ${t('smartAssistant.help')}`}
        aria-expanded={fabExpanded}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden className="flex-none">
          <defs>
            <linearGradient id="assistant-fab-gradient" x1="2" y1="3" x2="22" y2="21" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#e879f9" />
              <stop offset="45%" stopColor="#8b5cf6" />
              <stop offset="75%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#22d3ee" />
            </linearGradient>
          </defs>
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" stroke="url(#assistant-fab-gradient)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <text x="12" y="15.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#22d3ee">?</text>
        </svg>
        <span className={`whitespace-nowrap transition-all duration-300 ${fabExpanded ? 'max-w-[120px] opacity-100' : 'max-w-0 opacity-0'}`}>
          {t('smartAssistant.open')}
        </span>
      </button>
    );
  }

  return (
    <section
      aria-label={t('smartAssistant.title')}
      className="fixed inset-x-3 bottom-20 z-[96] mx-auto max-h-[78vh] w-auto max-w-md overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-5 text-slate-950 shadow-2xl dark:border-white/10 dark:bg-[#17171b] dark:text-white md:inset-x-auto md:bottom-6 md:right-6 md:w-[420px]"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black !text-[#0f172a] dark:!text-white">
            {t('smartAssistant.title')}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t('smartAssistant.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (selectedProblem && !['ask', 'done', 'human'].includes(step)) {
              signal({ kind: 'abandoned', problem: selectedProblem });
            }
            setOpen(false);
          }}
          className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
          aria-label={t('smartAssistant.close')}
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <div className="mt-5 space-y-3">
        {step === 'ask' && (
          <>
            <div className="rounded-[20px] border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
              <label className="sr-only" htmlFor="smart-assistant-request">
                {t('smartAssistant.promptLabel')}
              </label>
              <textarea
                id="smart-assistant-request"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onPaste={(event) => {
                  const image = Array.from(event.clipboardData.files as FileList).find((file) => file.type.startsWith('image/'));
                  if (image) {
                    event.preventDefault();
                    attachScreenshot(image);
                    return;
                  }
                  const pasted = event.clipboardData.getData('text');
                  if (pasted) {
                    event.preventDefault();
                    applyPastedText(pasted);
                  }
                }}
                placeholder={t('smartAssistant.promptPlaceholder')}
                rows={3}
                className="w-full resize-none bg-transparent px-1 py-1 text-base text-slate-950 outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400"
              />
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleVoice}
                  aria-pressed={voiceState === 'listening'}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 dark:border-white/15 dark:text-slate-100"
                >
                  {voiceState === 'listening' ? <Square className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4 text-cyan-500" aria-hidden />}
                  {voiceState === 'listening' ? t('smartAssistant.voiceStop') : t('smartAssistant.voiceStart')}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 dark:border-white/15 dark:text-slate-100"
                >
                  <ImagePlus className="h-4 w-4 text-cyan-500" aria-hidden />
                  {t('smartAssistant.attachPrint')}
                </button>
                <button
                  type="button"
                  onClick={() => void pasteFromClipboard()}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 dark:border-white/15 dark:text-slate-100"
                >
                  <ClipboardPaste className="h-4 w-4 text-cyan-500" aria-hidden />
                  {t('smartAssistant.pasteButton')}
                </button>
                <button
                  type="button"
                  onClick={prepareStart}
                  disabled={!selectedProblem && !text.trim() && !screenshot}
                  aria-label={t('smartAssistant.send')}
                  className="ml-auto flex h-11 w-11 flex-none items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 via-indigo-500 to-cyan-500 text-white shadow-lg transition disabled:opacity-40"
                >
                  <ArrowUp className="h-5 w-5" aria-hidden />
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              aria-label={t('smartAssistant.attachPrint')}
              onChange={(event) => attachScreenshot(event.target.files?.[0])}
            />
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.voicePrivacy')}</p>
            {screenshot && (
              <div className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
                <img src={screenshot.url} alt={t('smartAssistant.printAttached')} className="max-h-32 w-full rounded-xl object-contain" />
                <p className="mt-2 text-xs font-bold">{t('smartAssistant.printAttached')} · {screenshot.meta.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.printPrivacy')}</p>
                <button type="button" onClick={removeScreenshot} className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-black dark:border-white/10">
                  <Trash2 className="h-4 w-4" aria-hidden /> {t('smartAssistant.removePrint')}
                </button>
              </div>
            )}
            {(() => {
              const intent = text.trim() ? detectPastedSongIntent(text, songs) : null;
              if (!intent) return null;
              const existing = intent.existing[0];
              return (
                <div className="rounded-2xl border border-cyan-400/40 bg-cyan-500/[0.06] p-3">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('smartAssistant.pastedChordAsk')}
                  </p>
                  {existing && (
                    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {t('smartAssistant.pastedChordExisting', { title: existing.title })}
                    </p>
                  )}
                  <div className="mt-2 grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      className="w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3 text-sm font-black text-white"
                      onClick={() => {
                        setSelectedProblem('create_song');
                        setCreateMode('song');
                        setCreateInitialText(text);
                        setFeedbackGiven(undefined);
                        logCase('case_started', { problemId: 'create_song', entryChannel: 'paste', summary: 'create_song' });
                        setStep('create');
                      }}
                    >
                      {existing
                        ? t('smartAssistant.pastedChordCreateOrUpdate')
                        : t('smartAssistant.pastedChordCreate')}
                    </button>
                    <button
                      type="button"
                      className="w-full rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-bold dark:border-white/10"
                      onClick={() => setText('')}
                    >
                      {t('smartAssistant.pastedChordDismiss')}
                    </button>
                  </div>
                </div>
              );
            })()}
            {inputNotice && (
              <p role="status" aria-live="polite" className="rounded-2xl bg-indigo-50 p-3 text-sm leading-relaxed text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-100">
                {inputNotice}
              </p>
            )}
            <div className="rounded-[20px] border border-cyan-400/25 bg-gradient-to-br from-fuchsia-500/[0.07] via-indigo-500/[0.07] to-cyan-500/[0.07] p-3">
              <p className="text-sm font-black text-slate-900 dark:text-white">{t('smartAssistant.createDoorTitle')}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.createDoorHint')}</p>
              <div className="mt-3 grid grid-cols-1 gap-2" role="group" aria-label={t('smartAssistant.createDoorTitle')}>
                {([
                  { mode: 'scale' as CreateMode, problem: 'create_scale_event' as AssistantProblemId, title: t('smartAssistant.createScaleShortcut'), hint: t('smartAssistant.createScaleShortcutHint'), Icon: CalendarPlus },
                  { mode: 'song' as CreateMode, problem: 'create_song' as AssistantProblemId, title: t('smartAssistant.createSongShortcut'), hint: t('smartAssistant.createSongShortcutHint'), Icon: Music2 },
                  { mode: 'suggest' as CreateMode, problem: 'suggest_songs' as AssistantProblemId, title: t('smartAssistant.suggestSongsShortcut'), hint: t('smartAssistant.suggestSongsShortcutHint'), Icon: Sparkles },
                  { mode: 'guide' as CreateMode, problem: 'create_scale_event' as AssistantProblemId, title: t('smartAssistant.createLostShortcut'), hint: t('smartAssistant.createLostHint'), Icon: HelpCircle },
                ]).map(({ mode, problem, title, hint, Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setSelectedProblem(problem);
                      setCreateMode(mode);
                      setCreateInitialText(text);
                      setFeedbackGiven(undefined);
                      logCase('case_started', { problemId: problem, entryChannel: 'problem_phrase', summary: problem });
                      setStep('create');
                    }}
                    className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-slate-200 bg-white/70 px-4 py-2.5 text-left transition hover:border-cyan-400/60 dark:border-white/10 dark:bg-white/[0.04]"
                  >
                    <Icon className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                    <span>
                      <span className="block text-sm font-bold text-slate-900 dark:text-white">{title}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-[20px] border border-white/10 bg-white/[0.03] p-3">
              <p className="text-sm font-black text-slate-900 dark:text-white">{t('smartAssistant.completeTitle')}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.completeHint')}</p>
              <div className="mt-3 grid grid-cols-1 gap-2">
                {([
                  { mode: 'medley' as CompleteMode, title: t('smartAssistant.completeMedleyShortcut'), hint: t('smartAssistant.completeMedleyShortcutHint') },
                  { mode: 'live' as CompleteMode, title: t('smartAssistant.completeLiveShortcut'), hint: t('smartAssistant.completeLiveShortcutHint') },
                  { mode: 'rehearsal' as CompleteMode, title: t('smartAssistant.completeRehearsalShortcut'), hint: t('smartAssistant.completeRehearsalShortcutHint') },
                  { mode: 'inviteSmart' as CompleteMode, title: t('smartAssistant.completeInviteShortcut'), hint: t('smartAssistant.completeInviteShortcutHint') },
                ]).map(({ mode, title, hint }) => (
                  <button key={mode} type="button" onClick={() => {
                    setCompleteMode(mode); setCreateInitialText(text); setFeedbackGiven(undefined);
                    logCase('case_started', { problemId: mode === 'inviteSmart' ? 'invite' : 'create_scale_event', entryChannel: 'problem_phrase', summary: mode });
                    setStep('complete');
                  }} className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-slate-200 bg-white/70 px-4 py-2.5 text-left transition hover:border-cyan-400/60 dark:border-white/10 dark:bg-white/[0.04]">
                    <Sparkles className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                    <span><span className="block text-sm font-bold text-slate-900 dark:text-white">{title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{hint}</span></span>
                  </button>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {([
                  { mode: 'sunday' as Beta7Mode, title: t('smartAssistant.beta7SundayShortcut'), hint: t('smartAssistant.beta7SundayShortcutHint') },
                  { mode: 'team' as Beta7Mode, title: t('smartAssistant.beta7TeamShortcut'), hint: t('smartAssistant.beta7TeamShortcutHint') },
                  { mode: 'report' as Beta7Mode, title: t('smartAssistant.beta7ReportShortcut'), hint: t('smartAssistant.beta7ReportShortcutHint') },
                  { mode: 'onboarding' as Beta7Mode, title: t('smartAssistant.beta7OnboardingShortcut'), hint: t('smartAssistant.beta7OnboardingShortcutHint') },
                ]).map(({ mode, title, hint }) => (
                  <button key={mode} type="button" onClick={() => {
                    setBeta7Mode(mode); setCreateInitialText(text); setFeedbackGiven(undefined);
                    logCase('case_started', { problemId: 'create_scale_event', entryChannel: 'problem_phrase', summary: `beta7_${mode}` });
                    setStep('beta7');
                  }} className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-cyan-400/30 bg-gradient-to-r from-fuchsia-500/[0.06] via-indigo-500/[0.06] to-cyan-500/[0.06] px-4 py-2.5 text-left transition hover:border-cyan-400/60">
                    <Sparkles className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                    <span><span className="block text-sm font-bold text-slate-900 dark:text-white">{title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{hint}</span></span>
                  </button>
                ))}
              </div>
              {alerts.length > 0 && (
                <button type="button" onClick={() => setStep('alerts')}
                  className="mt-3 w-full rounded-2xl border border-dashed border-cyan-400/50 bg-cyan-400/[0.06] px-4 py-3 text-left">
                  <span className="block text-sm font-bold">{t('smartAssistant.completeProactiveTitle')} · {alerts.length}</span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.completeProactiveHint')}</span>
                </button>
              )}
            </div>
            <p className="pt-1 text-xs font-bold text-slate-500 dark:text-slate-400">{t('smartAssistant.easyTitle')}</p>
            <div className="grid grid-cols-1 gap-2" role="group" aria-label={t('smartAssistant.easyTitle')}>
              {rankProblemsByUsage(
                problemOptionsForRoute(context.route)
                  .filter((problem) => ['vocal_missing', 'songs', 'presence', 'invite', 'alerts'].includes(problem)),
                usageSignals,
              )
                .map((problem) => {
                  const label = problemLabel(problem);
                  const selected = selectedProblem === problem;
                  const Icon = problem === 'vocal_missing' ? UserSearch
                    : problem === 'songs' ? Music2
                    : problem === 'presence' ? UserCheck
                    : problem === 'invite' ? UserPlus
                    : CalendarSearch;
                  return (
                    <button
                      key={problem}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => { if (!selected) signal({ kind: 'tap', problem }); setSelectedProblem(selected ? undefined : problem); }}
                      className={`flex min-h-[56px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${selected
                        ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/20 dark:bg-indigo-500/15'
                        : 'border-slate-200 bg-slate-50 hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.04]'}`}
                    >
                      <Icon className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                      <span>
                        <span className="block text-sm font-bold text-slate-900 dark:text-white">{label.title}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{label.hint}</span>
                      </span>
                    </button>
                  );
                })}
              <button
                type="button"
                onClick={() => { setDiscoverStage(0); setStep('discover'); }}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-dashed border-cyan-400/50 bg-cyan-400/[0.06] px-4 py-3 text-left transition hover:border-cyan-300/70"
              >
                <HelpCircle className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                <span>
                  <span className="block text-sm font-bold text-slate-900 dark:text-white">{t('smartAssistant.lostTitle')}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.lostHint')}</span>
                </span>
              </button>
            </div>
            <button
              type="button"
              aria-expanded={showMoreHelps}
              onClick={() => setShowMoreHelps((current) => !current)}
              className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <Sparkles className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
              <span>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">{t('smartAssistant.moreHelps')}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.moreHelpsHint')}</span>
              </span>
            </button>
            {canViewMetrics && (
            <button
              type="button"
              onClick={() => { void openMetrics(); }}
              className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <Gauge className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
              <span>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">{t('smartAssistant.metricsTitle')}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.metricsHint')}</span>
              </span>
            </button>
            )}
            {showMoreHelps && HELP_GROUPS.map((group) => (
              <div key={group} className="space-y-2">
                <p className="pt-1 text-xs font-black uppercase tracking-wide text-cyan-600 dark:text-cyan-300">
                  {t(`smartAssistant.group_${group}`)}
                </p>
                {rankProblemsByUsage(
                  HELP_TOPICS.filter((topic) => topic.group === group).map((topic) => topic.id),
                  usageSignals,
                ).map((problem) => {
                  const label = problemLabel(problem);
                  const Icon = problem === 'create_scale' ? CalendarPlus
                    : problem === 'permissions_roles' ? ShieldCheck
                    : problem === 'import_chart' ? Upload
                    : problem === 'duplicate_song' ? Copy
                    : problem === 'login_access' ? KeyRound
                    : problem === 'notifications' ? Bell
                    : problem === 'offline' ? WifiOff
                    : problem === 'stage_tools' ? Gauge
                    : Radio;
                  return (
                    <button
                      key={problem}
                      type="button"
                      onClick={() => {
                        signal({ kind: 'tap', problem });
                        logCase('case_started', { problemId: problem, entryChannel: 'problem_phrase', summary: label.title });
                        setSelectedProblem(problem);
                        setFeedbackGiven(undefined);
                        setStep('guideTopic');
                      }}
                      className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <Icon className="h-5 w-5 flex-none text-cyan-500" aria-hidden />
                      <span>
                        <span className="block text-sm font-bold text-slate-900 dark:text-white">{label.title}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{label.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {selectedProblem && (
              <button type="button" onClick={() => setSelectedProblem(undefined)} className="text-left text-xs font-bold text-indigo-600 dark:text-indigo-300">
                {t('smartAssistant.clearSelection')}
              </button>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => { setSelectedProblem('plan'); setStep('plan'); }} className="rounded-full border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
                {t('smartAssistant.topicPlan')}
              </button>
              {canViewMetrics && (
              <button type="button" onClick={() => { setSelectedProblem('learning'); openLearning(); }} className="rounded-full border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
                {t('smartAssistant.topicLearning')}
              </button>
              )}
            </div>
            <button
              type="button"
              onClick={prepareStart}
              disabled={!selectedProblem && !text.trim() && !screenshot}
              className="w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-40"
            >
              {t('smartAssistant.start')}
            </button>
          </>
        )}

        {step === 'create' && (
          <>
            <CreateStudioPanel
              key={`${createMode}-${createInitialText}`}
              mode={createMode}
              initialText={createInitialText}
              organizationId={context.organizationId}
              canManageScales={context.canManageScales}
              canManageMembers={context.canManageMembers}
              canManageSongs={!!context.canManageSongs}
              users={users}
              instruments={instruments}
              formations={formations}
              scales={scales}
              bandScales={bandScales}
              songs={songs}
              eventTypes={eventTypes}
              locations={locations}
              responsesByScaleId={responsesByScaleId}
              actions={createActions}
              onLog={(problemId, actionExecuted) => logCase(
                actionExecuted ? 'resolved' : 'case_started',
                { problemId, summary: problemId, actionExecuted },
              )}
              onBack={() => setStep('ask')}
              onAfterAction={onAfterAction}
              onOpenAiImport={onOpenAiImport}
              aiImportAllowed={aiImportAllowed}
            />
            {feedbackBlock}
          </>
        )}

        {step === 'complete' && (
          <>
            <CompleteStudioPanel
              key={`${completeMode}-${createInitialText}`}
              mode={completeMode}
              initialText={createInitialText}
              organizationId={context.organizationId}
              canManageScales={context.canManageScales}
              canManageMembers={context.canManageMembers}
              users={users}
              instruments={instruments}
              roles={roles}
              scales={scales}
              songs={songs}
              actions={completeActions}
              onLog={(problemId, actionExecuted) => logCase(
                actionExecuted ? 'resolved' : 'case_started',
                { problemId, summary: completeMode, actionExecuted },
              )}
              onBack={() => setStep('ask')}
              onAfterAction={onAfterAction}
              onNavigate={onNavigate}
            />
            {feedbackBlock}
          </>
        )}

        {step === 'beta7' && (
          <>
            <Beta7StudioPanel
              key={beta7Mode}
              mode={beta7Mode}
              organizationId={context.organizationId}
              organizationName={organizationName}
              canManageScales={context.canManageScales}
              canManageMembers={context.canManageMembers}
              canManageSongs={!!context.canManageSongs}
              users={users}
              instruments={instruments}
              formations={formations}
              scales={scales}
              bandScales={bandScales}
              songs={songs}
              eventTypes={eventTypes}
              locations={locations}
              responsesByScaleId={responsesByScaleId}
              actions={createActions}
              onLog={(problemId, actionExecuted) => logCase(
                actionExecuted ? 'resolved' : 'case_started',
                { problemId, summary: `beta7_${beta7Mode}`, actionExecuted },
              )}
              onAfterAction={onAfterAction}
            />
            {feedbackBlock}
          </>
        )}

        {step === 'guideTopic' && selectedProblem && helpTopicById(selectedProblem) && (
          <>
            <p className="text-sm font-black text-slate-950 dark:text-white">
              {problemLabel(selectedProblem).title}
            </p>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {Array.from({ length: helpTopicById(selectedProblem)!.steps }, (_, index) => (
                <li key={index}>{t(`smartAssistant.help_${selectedProblem}_step${index + 1}`)}</li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => onNavigate(helpTopicById(selectedProblem)!.route)}
              className="w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3.5 text-sm font-black text-white"
            >
              {t('smartAssistant.helpOpen')}
            </button>
            {feedbackBlock}
            <button type="button" onClick={() => setStep('ask')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.back')}</button>
          </>
        )}

        {step === 'discover' && (
          <>
            <p className="text-sm font-black text-slate-950 dark:text-white">{t('smartAssistant.discoverTitle')}</p>
            {discoverStage === 0 && (
              <>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{t('smartAssistant.discoverQ1')}</p>
                {choiceButton(t('smartAssistant.discoverPersonMissing'), '', () => { setSelectedProblem('vocal_missing'); setStep('ask'); })}
                {choiceButton(t('smartAssistant.discoverPresence'), '', () => { setSelectedProblem('presence'); setStep('presence'); })}
                {choiceButton(t('smartAssistant.discoverNotThis'), '', () => setDiscoverStage(1))}
              </>
            )}
            {discoverStage === 1 && (
              <>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{t('smartAssistant.discoverQ2')}</p>
                {choiceButton(t('smartAssistant.discoverSong'), '', () => { setSelectedProblem('songs'); setStep('songs'); })}
                {choiceButton(t('smartAssistant.discoverNotThis'), '', () => setDiscoverStage(2))}
              </>
            )}
            {discoverStage === 2 && (
              <>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{t('smartAssistant.discoverQ3')}</p>
                {choiceButton(t('smartAssistant.discoverInvite'), '', () => { setSelectedProblem('invite'); setStep('invite'); })}
                {choiceButton(t('smartAssistant.discoverNotThis'), '', () => setDiscoverStage(3))}
              </>
            )}
            {discoverStage === 3 && (
              <>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{t('smartAssistant.discoverQ4')}</p>
                {choiceButton(t('smartAssistant.discoverCheckScale'), '', () => { setSelectedProblem('alerts'); setStep('alerts'); })}
                {choiceButton(t('smartAssistant.discoverStillLost'), '', prepareHuman)}
              </>
            )}
            <button type="button" onClick={() => setStep('ask')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.back')}</button>
          </>
        )}

        {step === 'understood' && inputSummary && (
          <>
            <p className="text-sm font-black text-slate-950 dark:text-white">{t('smartAssistant.understoodTitle')}</p>
            <div className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
              <p><strong>{t('smartAssistant.summaryProblem')}:</strong> {inputSummary.selectedProblem ? problemLabel(inputSummary.selectedProblem).title : '—'}</p>
              <p><strong>{t('smartAssistant.summaryText')}:</strong> {inputSummary.maskedPreview || t('smartAssistant.summaryNoText')}</p>
              {inputSummary.pastedKind !== 'empty' && (
                <p>{t(`smartAssistant.${inputSummary.pastedKind === 'error_message' ? 'inputKindError' : inputSummary.pastedKind === 'link' ? 'inputKindLink' : inputSummary.pastedKind === 'email_or_phone' ? 'inputKindContact' : inputSummary.pastedKind === 'chord_chart' ? 'inputKindChord' : inputSummary.pastedKind === 'lyrics_or_long_text' ? 'inputKindLong' : inputSummary.pastedKind === 'person_name' ? 'inputKindName' : 'inputKindGeneral'}`)}</p>
              )}
              {inputSummary.usedVoice && <p>{t('smartAssistant.summaryVoice')}</p>}
              {inputSummary.hasScreenshot && <p>{t('smartAssistant.summaryPrint')}</p>}
            </div>
            {inputSummary.missing.length > 0 ? (
              <>
                <p role="status" className="text-sm leading-relaxed text-amber-700 dark:text-amber-300">
                  {t(`smartAssistant.${inputSummary.missing[0] === 'problem' ? 'missingProblem' : inputSummary.missing[0] === 'person_name' ? 'missingPerson' : inputSummary.missing[0] === 'song_name' ? 'missingSong' : 'missingDescription'}`)}
                </p>
                <button type="button" onClick={() => setStep('ask')} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white">
                  {t('smartAssistant.understoodEdit')}
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={start} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white">
                  {t('smartAssistant.understoodContinue')}
                </button>
                <button type="button" onClick={() => setStep('ask')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
                  {t('smartAssistant.understoodEdit')}
                </button>
              </>
            )}
          </>
        )}

        {step === 'presence' && (
          !nextPresenceScale || !presenceSummary ? (
            <>
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{t('smartAssistant.presenceEmpty')}</p>
              <button type="button" onClick={() => setStep('ask')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.back')}</button>
            </>
          ) : (
            <>
              <p className="text-sm font-black text-slate-950 dark:text-white">{t('smartAssistant.presenceTitle')}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">{nextPresenceScale.date} {nextPresenceScale.time || ''}</p>
              <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
                {t('smartAssistant.presenceCounts', presenceSummary.counts)}
              </p>
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {[...presenceSummary.affectedRoles.declined, ...presenceSummary.affectedRoles.maybe, ...presenceSummary.affectedRoles.pending].length
                  ? t('smartAssistant.presenceImpact', { functions: Array.from(new Set([...presenceSummary.affectedRoles.declined, ...presenceSummary.affectedRoles.maybe, ...presenceSummary.affectedRoles.pending].map((role) => role.functionName))).join(', ') })
                  : t('smartAssistant.presenceNoImpact')}
              </p>
              {context.canManageScales && <p className="text-xs text-slate-500 dark:text-slate-400">{t('smartAssistant.presenceLeaderOnly')}</p>}
              {presenceSummary.actor.isAssigned && (
                <>
                  <p className="text-sm font-bold">{t('smartAssistant.presenceOwn', { status: t(`smartAssistant.status${presenceSummary.actor.status === 'accepted' ? 'Accepted' : presenceSummary.actor.status === 'maybe' ? 'Maybe' : presenceSummary.actor.status === 'declined' ? 'Declined' : 'Pending'}`) })}</p>
                  {choiceButton(t('smartAssistant.presenceConfirm'), '', () => { setPresenceStatus('accepted'); setStep('presencePreview'); })}
                  {choiceButton(t('smartAssistant.presenceMaybe'), '', () => { setPresenceStatus('maybe'); setStep('presencePreview'); })}
                  {choiceButton(t('smartAssistant.presenceDecline'), '', () => { setPresenceStatus('declined'); setStep('presencePreview'); })}
                </>
              )}
              <button type="button" onClick={() => onNavigate(`/scales/${nextPresenceScale.id}`)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.openScale')}</button>
            </>
          )
        )}

        {step === 'presencePreview' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.previewTitle')}</p>
            <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
              {t('smartAssistant.presencePreview', { status: t(`smartAssistant.status${presenceStatus === 'accepted' ? 'Accepted' : presenceStatus === 'maybe' ? 'Maybe' : 'Declined'}`) })}
            </p>
            <button type="button" onClick={confirmPresence} disabled={busy || !expandedActions?.respondOwn} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-50">{busy ? t('smartAssistant.doing') : t('smartAssistant.confirm')}</button>
            <button type="button" onClick={() => setStep('presence')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.cancel')}</button>
          </>
        )}

        {step === 'songs' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.songTitle')}</p>
            <label className="block text-sm font-bold" htmlFor="smart-assistant-song">{t('smartAssistant.songSearchLabel')}</label>
            <input id="smart-assistant-song" value={songQuery} onChange={(event) => setSongQuery(event.target.value)} placeholder={t('smartAssistant.songSearchPlaceholder')} className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-950 outline-none placeholder:text-slate-500 focus:border-indigo-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-slate-400" />
            {songQuery.trim() && songResults.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{t('smartAssistant.songNotFound')}</p>}
            {songResults.map(({ song }) => choiceButton(song.title, `${song.artist} · ${song.key || ''}`, () => { setSelectedSong(song); setStep('songDetail'); }, song.id))}
            <button type="button" onClick={() => onNavigate('/songs')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.openSongs')}</button>
          </>
        )}

        {step === 'songDetail' && selectedSong && (() => {
          const diagnosisSong = diagnoseOrganizationSong({ organizationId: context.organizationId, song: selectedSong });
          return (
            <>
              <p className="text-sm font-black">{selectedSong.title}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">{selectedSong.artist}</p>
              <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
                {t('smartAssistant.songDiagnosis', {
                  key: diagnosisSong.effectiveKey || '?',
                  chords: diagnosisSong.hasChords ? t('smartAssistant.songHas') : t('smartAssistant.songMissing'),
                  lyrics: diagnosisSong.hasLyrics ? t('smartAssistant.songHas') : t('smartAssistant.songMissing'),
                })}
              </p>
              {diagnosisSong.issues.includes('key_chords_mismatch') && (
                <p className="text-sm leading-relaxed text-amber-700 dark:text-amber-300">
                  {t('smartAssistant.songKeyMismatch', { detected: diagnosisSong.keyConsistency?.detectedKey || '?', key: diagnosisSong.effectiveKey || '?' })}
                </p>
              )}
              <p className="text-sm font-bold">{t('smartAssistant.songTarget')}</p>
              <div className="grid grid-cols-4 gap-2">
                {['C','D','E','F','G','A','B','Bb'].map((key) => (
                  <button key={key} type="button" onClick={() => chooseSongKey(key)} className="rounded-xl border border-slate-200 px-2 py-2.5 text-sm font-black dark:border-white/10">{key}</button>
                ))}
              </div>
              <button type="button" onClick={() => onNavigate('/chords')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.openChords')}</button>
            </>
          );
        })()}

        {step === 'songPreview' && songPlan && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.songPreview', { key: songPlan.targetKey })}</p>
            <p className="text-sm leading-relaxed">{t('smartAssistant.songSavePreview', { key: songPlan.targetKey })}</p>
            <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed dark:bg-white/[0.04]">{String(songPlan.patch.chords || '').slice(0, 900)}</pre>
            <button type="button" onClick={confirmSong} disabled={busy} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-50">{busy ? t('smartAssistant.doing') : t('smartAssistant.songSave')}</button>
            <button type="button" onClick={() => setStep('songDetail')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.cancel')}</button>
          </>
        )}

        {step === 'invite' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.inviteTitle')}</p>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
              <li>{t('smartAssistant.inviteStep1')}</li>
              <li>{t('smartAssistant.inviteStep2')}</li>
              <li>{t('smartAssistant.inviteStep3')}</li>
            </ol>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t('smartAssistant.invitePendingHonest')}</p>
            <p className="text-xs text-slate-500">{t('smartAssistant.guideHighlight')}</p>
            <button type="button" onClick={() => navigateWithHighlight('/users', [t('users.invite_user', 'Convidar integrante')])} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white">{t('smartAssistant.openUsers')}</button>
          </>
        )}

        {step === 'alerts' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.alertsTitle')}</p>
            {!alertsEnabled || alerts.length === 0 ? (
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t('smartAssistant.alertsEmpty')}</p>
            ) : alerts.map((alert) => (
              <div key={alert.id} className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                <p className="text-sm font-bold">{t(`smartAssistant.${alert.kind === 'scale_without_songs' ? 'alertNoSongs' : alert.kind === 'scale_without_formation' ? 'alertNoFormation' : alert.kind === 'scale_without_vocal' ? 'alertNoVocal' : alert.kind === 'presence_pending' ? 'alertPresencePending' : alert.kind === 'presence_declined' ? 'alertPresenceDeclined' : alert.kind === 'draft_unpublished' ? 'alertDraftUnpublished' : alert.kind === 'missing_essential' ? 'alertMissingEssential' : alert.kind === 'repeated_song' ? 'alertRepeatedSong' : 'alertConflict'}`)}</p>
                <p className="mt-1 text-xs text-slate-500">{t('smartAssistant.alertDetail', { date: alert.scaleDate })}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => onNavigate(`/scales/${alert.scaleId}`)} className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white">{t('smartAssistant.openScale')}</button>
                  <button type="button" onClick={() => {
                    const next = Array.from(new Set([...dismissedAlerts, alert.id]));
                    setDismissedAlerts(next);
                    try { window.localStorage.setItem(`smart-assistant-dismissed:${context.organizationId}`, JSON.stringify(next)); } catch { /* local */ }
                  }} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-white/10">{t('smartAssistant.dismiss')}</button>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => {
              const next = !alertsEnabled;
              setAlertsEnabled(next);
              try { window.localStorage.setItem(`smart-assistant-alerts:${context.organizationId}`, next ? 'on' : 'off'); } catch { /* local */ }
            }} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
              {alertsEnabled ? t('smartAssistant.alertsOff') : t('smartAssistant.alertsOn')}
            </button>
          </>
        )}

        {step === 'plan' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.planTitle')}</p>
            <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
              {t('smartAssistant.planStatus', { plan: planInfo?.plan || '?', status: planInfo?.status || '?' })}
            </p>
            <p className="text-sm leading-relaxed">{planInfo?.trialEndsAt ? t('smartAssistant.planTrial', { date: planInfo.trialEndsAt }) : t('smartAssistant.planNoTrial')}</p>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t('smartAssistant.planOfficial')}</p>
            <button type="button" onClick={() => onNavigate('/plans')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.openPlans')}</button>
            <button type="button" onClick={() => onNavigate('/plan-usage')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.openPlanUsage')}</button>
          </>
        )}

        {step === 'learning' && canViewMetrics && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.learningTitle')}</p>
            {learningRecords.length === 0 ? (
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t('smartAssistant.learningEmpty')}</p>
            ) : (
              <>
                <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
                  {t('smartAssistant.learningSummary', { total: learningSummary.total, pending: learningSummary.pendingApproval, failed: learningSummary.failures })}
                </p>
                {learningSummary.repeatedDiagnostics.length > 0 && (
                  <p className="text-sm">{t('smartAssistant.learningRepeated', { items: learningSummary.repeatedDiagnostics.map((item) => `${item.diagnosisCode} (${item.count})`).join(', ') })}</p>
                )}
                {learningRecords.filter((record) => record.status === 'pending_human_approval').slice(-8).map((record) => (
                  <div key={record.createdAt} className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                    <p className="text-sm font-bold">{record.diagnosisCode}</p>
                    <p className="text-xs text-slate-500">{record.outcome} · {record.createdAt}</p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => setLearningRecords(updateLearningRecordLocally(context.organizationId, record.createdAt, 'approved_local'))} className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white">{t('smartAssistant.learningApprove')}</button>
                      <button type="button" onClick={() => setLearningRecords(updateLearningRecordLocally(context.organizationId, record.createdAt, 'rejected_local'))} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-white/10">{t('smartAssistant.learningReject')}</button>
                    </div>
                  </div>
                ))}
              </>
            )}
            <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/[0.05] p-4">
              <p className="text-sm font-black">{t('smartAssistant.learningKnowledgeTitle')}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('smartAssistant.learningKnowledgeHint')}</p>
              <label className="mt-3 block text-xs font-bold">{t('smartAssistant.learningKnowledgeTrigger')}
                <input value={knowledgeTrigger} onChange={(e) => setKnowledgeTrigger(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-white/10 dark:bg-white/[0.06]" />
              </label>
              <label className="mt-3 block text-xs font-bold">{t('smartAssistant.learningKnowledgeAnswer')}
                <textarea value={knowledgeAnswer} onChange={(e) => setKnowledgeAnswer(e.target.value)} rows={3}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-white/10 dark:bg-white/[0.06]" />
              </label>
              <button type="button" disabled={!knowledgeTrigger.trim() || !knowledgeAnswer.trim()}
                className="mt-3 w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-600 px-4 py-3 text-sm font-black text-white disabled:opacity-40"
                onClick={() => {
                  const item = knowledgeFromLearning({
                    organizationId: context.organizationId,
                    diagnosisCode: knowledgeTrigger,
                    trigger: knowledgeTrigger,
                    answer: knowledgeAnswer,
                    approved: true,
                  });
                  if (item) {
                    saveApprovedKnowledgeLocally(item);
                    setKnowledgeDone(true);
                    logCase('resolved', { summary: 'approved_knowledge', actionExecuted: 'knowledge_approved' });
                  }
                }}>
                {t('smartAssistant.learningKnowledgeApprove')}
              </button>
              {knowledgeDone && <p role="status" className="mt-2 text-sm font-bold text-emerald-600 dark:text-emerald-300">{t('smartAssistant.learningKnowledgeDone')}</p>}
            </div>
            <p className="text-xs leading-relaxed text-slate-500">{t('smartAssistant.learningNote')}</p>
          </>
        )}

        {step === 'eventScale' && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.scopeEventOnly')}</p>
            {eligibleEventScales.length === 0 ? (
              <p className="text-sm leading-relaxed">{t('smartAssistant.eventOnlyUnavailable')}</p>
            ) : eligibleEventScales.map((scale) => choiceButton(
              `${scale.date} ${scale.time || ''}`,
              t('smartAssistant.scopeEventOnlyHint'),
              () => chooseEventScale(scale),
              scale.id,
            ))}
            <button type="button" onClick={() => setStep('scope')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.back')}</button>
          </>
        )}

        {step === 'eventPreview' && eventPlan && person && (
          <>
            <p className="text-sm font-black">{t('smartAssistant.previewTitle')}</p>
            <p className="rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed dark:bg-white/[0.04]">
              {t('smartAssistant.previewEventOnly', { name: person.displayName || '' })}
            </p>
            <button type="button" onClick={confirmEventOnly} disabled={busy} className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-50">{busy ? t('smartAssistant.doing') : t('smartAssistant.confirm')}</button>
            <button type="button" onClick={() => setStep('scope')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">{t('smartAssistant.cancel')}</button>
          </>
        )}

        {step === 'disambiguate' && (
          <>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {t('smartAssistant.whichPerson')}
            </p>
            {candidates.map((candidate) => choiceButton(
              candidate.displayName,
              candidate.hint,
              () => {
                const selected = users.find((user) => user.uid === candidate.uid);
                if (selected) continueWithPerson(selected);
              },
              candidate.uid,
            ))}
          </>
        )}

        {step === 'formation' && person && (
          <>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {diagnosisMessage()}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {t('smartAssistant.chooseFormation')}
            </p>
            {formations.map((item) => choiceButton(
              item.name,
              `${item.assignments.length}`,
              () => {
                setFormationId(item.id);
                continueWithPerson(person, item.id);
              },
              item.id,
            ))}
          </>
        )}

        {step === 'scope' && (
          <>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {diagnosisMessage()}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {t('smartAssistant.chooseScope')}
            </p>
            {context.canManageMembers && context.canManageScales && choiceButton(t('smartAssistant.scopeAll'), t('smartAssistant.scopeAllHint'), () => chooseScope('specialty_and_fixed_formation'))}
            {context.canManageScales && choiceButton(t('smartAssistant.scopeFormation'), t('smartAssistant.scopeFormationHint'), () => chooseScope('fixed_formation_only'))}
            {context.canManageMembers && choiceButton(t('smartAssistant.scopeSpecialty'), t('smartAssistant.scopeSpecialtyHint'), () => chooseScope('specialty_only'))}
            {eligibleEventScales.length > 0 && choiceButton(t('smartAssistant.scopeEventOnly'), t('smartAssistant.scopeEventOnlyHint'), () => setStep('eventScale'))}
            {choiceButton(t('smartAssistant.scopeGuide'), t('smartAssistant.scopeGuideHint'), () => chooseScope('guide_only'))}
          </>
        )}

        {step === 'preview' && plan && (
          <>
            <p className="text-sm font-black text-slate-950 dark:text-white">
              {t('smartAssistant.previewTitle')}
            </p>
            <ul className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-white/[0.04] dark:text-slate-200">
              {plan.changes.includes('mark_vocal_specialty') && (
                <li>{t('smartAssistant.previewSpecialty', { name: plan.personName })}</li>
              )}
              {plan.changes.includes('add_to_fixed_formation') && (
                <li>{t('smartAssistant.previewFormation', {
                  name: plan.personName,
                  formation: plan.formationName || '',
                })}</li>
              )}
              <li>{t('smartAssistant.previewNoPublish')}</li>
            </ul>
            <button
              type="button"
              onClick={confirm}
              disabled={busy}
              className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white disabled:opacity-50"
            >
              {busy ? t('smartAssistant.doing') : t('smartAssistant.confirm')}
            </button>
            <button
              type="button"
              onClick={() => { setStep('scope'); record('cancelled', plan.scope); }}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
            >
              {t('smartAssistant.cancel')}
            </button>
          </>
        )}

        {step === 'guide' && (
          <>
            <p className="text-sm font-black text-slate-950 dark:text-white">
              {t('smartAssistant.guideTitle')}
            </p>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              <li>{t('smartAssistant.guideStep1', { name: person?.displayName || '' })}</li>
              <li>{t('smartAssistant.guideStep2', { formation: formation?.name || '' })}</li>
              <li>{t('smartAssistant.guideStep3')}</li>
            </ol>
            <div className="grid grid-cols-1 gap-2">
              <button type="button" onClick={() => navigateWithHighlight('/users', [person?.displayName || '', t('users.invite_user', 'Convidar integrante')])} className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
                {t('smartAssistant.openUsers')}
              </button>
              <button type="button" onClick={() => onNavigate('/band-scales')} className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
                {t('smartAssistant.openFormations')}
              </button>
              <button type="button" onClick={() => onNavigate('/scales')} className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
                {t('smartAssistant.openScales')}
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div className="flex gap-3 rounded-2xl bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p>{t('smartAssistant.done')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/scales')}
              className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-black text-white"
            >
              {t('smartAssistant.reviewScale')}
            </button>
            {feedbackBlock}
          </>
        )}

        {step === 'message' && (
          <>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{message}</p>
            {diagnosis?.code === 'person_not_found_active_member' && (
              <>
                <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  {t('smartAssistant.guideInvite')}
                </p>
                <button type="button" onClick={() => onNavigate('/users')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10">
                  {t('smartAssistant.openUsers')}
                </button>
              </>
            )}
            {feedbackBlock}
            <button
              type="button"
              onClick={() => setStep('ask')}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10"
            >
              {t('smartAssistant.back')}
            </button>
          </>
        )}

        {step === 'metrics' && canViewMetrics && (
          <>
            <div className="flex gap-2">
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setMetricsDays(days)}
                  className={`min-h-[44px] flex-1 rounded-xl px-3 py-2.5 text-sm font-black ${metricsDays === days ? 'bg-gradient-to-r from-fuchsia-600 via-indigo-600 to-cyan-500 text-white' : 'border border-slate-300 dark:border-white/15'}`}
                >
                  {t(days === 7 ? 'smartAssistant.metricsPeriod7' : 'smartAssistant.metricsPeriod30')}
                </button>
              ))}
            </div>
            {metricsEvents === null ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t('smartAssistant.metricsLoading')}</p>
            ) : metricsError ? (
              <p className="text-sm leading-relaxed text-amber-600 dark:text-amber-300">{t('smartAssistant.metricsError')}</p>
            ) : (() => {
              const metrics = aggregateAssistantMetrics(metricsEvents, {
                sinceMs: Date.now() - metricsDays * 86400000,
              });
              const cards: Array<[string, string]> = [
                [t('smartAssistant.metricsCases'), String(metrics.totalCases)],
                [t('smartAssistant.metricsResolved'), String(metrics.resolved)],
                [t('smartAssistant.metricsUnresolved'), String(metrics.unresolved)],
                [t('smartAssistant.metricsWhatsApp'), String(metrics.whatsapp)],
                [t('smartAssistant.metricsRate'), `${Math.round(metrics.resolutionRate * 100)}%`],
                [t('smartAssistant.metricsFeedback'), `👍 ${metrics.feedbackPositive} · 👎 ${metrics.feedbackNegative}`],
                [t('smartAssistant.metricsNotUnderstood'), String(metrics.notUnderstood)],
                [t('smartAssistant.metricsErrors'), String(metrics.errors)],
              ];
              return (
                <>
                  {metrics.totalCases === 0 && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{t('smartAssistant.metricsEmpty')}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {cards.map(([label, value]) => (
                      <div key={label} className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">{label}</p>
                        <p className="mt-1 text-xl font-black text-slate-900 dark:text-white">{value}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-sm font-bold">
                    {t('smartAssistant.metricsLearningQueue', {
                      count: learningRecords.filter((item) => item.outcome === 'failed').length,
                    })}
                  </p>
                  {metrics.topProblems.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-sm font-black text-cyan-600 dark:text-cyan-300">{t('smartAssistant.metricsTopProblems')}</p>
                      {metrics.topProblems.map((item) => (
                        <p key={item.problemId} className="flex justify-between text-sm">
                          <span>{item.problemId === 'unknown' ? '—' : problemLabel(item.problemId as AssistantProblemId).title}</span>
                          <strong>{item.count}</strong>
                        </p>
                      ))}
                    </div>
                  )}
                  {metrics.topNotUnderstood.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-sm font-black text-cyan-600 dark:text-cyan-300">{t('smartAssistant.metricsTopNotUnderstood')}</p>
                      {metrics.topNotUnderstood.map((item) => (
                        <p key={item.summary} className="flex justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate">{item.summary}</span>
                          <strong>{item.count}</strong>
                        </p>
                      ))}
                    </div>
                  )}
                  {metrics.byOrganization.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-sm font-black text-cyan-600 dark:text-cyan-300">{t('smartAssistant.metricsByOrg')}</p>
                      {metrics.byOrganization.map((item) => (
                        <p key={item.organizationName} className="flex justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate">{item.organizationName}</span>
                          <strong>{item.cases} · ✅ {item.resolved} · 💬 {item.whatsapp}</strong>
                        </p>
                      ))}
                    </div>
                  )}
                  <p className="rounded-2xl border border-cyan-400/30 bg-cyan-500/[0.05] p-3 text-sm">
                    <b>{t('smartAssistant.metricsQuota')}:</b> {t('smartAssistant.metricsQuotaOff')}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => downloadMetrics('csv')} className="min-h-[44px] flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-black dark:border-white/15">
                      {t('smartAssistant.metricsExportCsv')}
                    </button>
                    <button type="button" onClick={() => downloadMetrics('json')} className="min-h-[44px] flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-black dark:border-white/15">
                      {t('smartAssistant.metricsExportJson')}
                    </button>
                  </div>
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => setStep('ask')}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10"
            >
              {t('smartAssistant.back')}
            </button>
          </>
        )}

        {step === 'human' && packet && (
          <>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {t('smartAssistant.humanPrepared')}
            </p>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-white/[0.04] dark:text-slate-200">
              {whatsAppMessage}
            </pre>
            <a
              href={buildWhatsAppHandoffUrl(whatsAppMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3.5 text-sm font-black text-white"
            >
              <MessageCircle className="h-5 w-5" aria-hidden />
              {t('smartAssistant.humanOpenWhatsApp')}
            </a>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(whatsAppMessage);
                setCopied(true);
              }}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-white/10"
            >
              {copied ? t('smartAssistant.humanCopiedMessage') : t('smartAssistant.humanCopyMessage')}
            </button>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {t('smartAssistant.humanFallback')}
            </p>
          </>
        )}

        <div className="sticky -bottom-5 z-10 -mx-1 space-y-3 bg-white px-1 pb-1 pt-3 dark:bg-[#17171b]">
          {step !== 'ask' && (
            <button
              type="button"
              onClick={resetAssistant}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
            >
              {t('smartAssistant.startOver')}
            </button>
          )}

          <button
            type="button"
            onClick={prepareHuman}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-black text-slate-800 transition hover:border-cyan-400/50 dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-100"
          >
            <LifeBuoy className="h-4 w-4" aria-hidden />
            {t('smartAssistant.human')}
          </button>
        </div>
      </div>
    </section>
  );
};

const SmartAssistant: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, userProfile, permissions, effectiveOrganizationId, effectiveOrganizationName, entitlements, subscription, isGlobalAdmin, organization } = useAuth();
  const { t } = useTranslation();
  const { allUsers, roles, instruments, fixedBandScales, scales, bandScales, songs, eventTypes, locations, refreshData } = useMusic();
  const api = useOptionalApi();
  const responsesEnabled = useFeatureFlag('musicscale.scaleResponsesV1');
  const { openAiSongImport } = useModals();
  const aiImportAllowed = useMusicScaleFeature('aiImport');
  const { limits } = useLimits();
  const [responsesByScaleId, setResponsesByScaleId] = useState<Record<string, EventAssignmentResponse[]>>({});

  const nextScale = useMemo(() => scales
    .filter((scale) => scale.status === 'published' && (scale.eventAssignments?.length || 0) > 0)
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))[0], [scales]);

  useEffect(() => {
    if (!responsesEnabled || !user || !nextScale) {
      setResponsesByScaleId({});
      return;
    }
    const responsesRef = collection(db, 'scales', nextScale.id, 'responses');
    const responsesQuery = permissions?.manageScales
      ? query(responsesRef, where('active', '==', true))
      : query(responsesRef, where('userId', '==', user.uid));
    return onSnapshot(responsesQuery, (snapshot) => {
      setResponsesByScaleId({
        [nextScale.id]: snapshot.docs.map((item) => item.data() as EventAssignmentResponse),
      });
    }, () => setResponsesByScaleId({}));
  }, [responsesEnabled, user?.uid, nextScale?.id, permissions?.manageScales]);

  if (!isSmartAssistantEnabled({ isAuthenticated: !!user, hasOrganization: !!effectiveOrganizationId }) || !user || !effectiveOrganizationId || !api) return null;

  const actions: AssistantActions = {
    updateUserSpecialties: async (uid, specialtyIds) => {
      await api.users.update(uid, { specialtyIds });
    },
    updateFixedFormationAssignments: async (formationId, assignments) => {
      await api.fixedBandScales.update(formationId, { assignments });
    },
    listUsers: () => api.users.list(),
    listFixedFormations: () => api.fixedBandScales.list(),
  };

  return (
    <SmartAssistantShell
      context={{
        organizationId: effectiveOrganizationId,
        actorUid: user.uid,
        route: location.pathname,
        canManageMembers: !!permissions?.manageMembers,
        canManageScales: !!permissions?.manageScales,
        canManageSongs: !!permissions?.manageSongs,
        canManageChords: !!permissions?.manageChords,
        canManageOrganization: !!permissions?.manageOrganization,
      }}
      organizationName={effectiveOrganizationName}
      actorName={userProfile?.displayName || user.displayName || undefined}
      actorRoleLabel={t(isGlobalAdmin
        ? 'smartAssistant.roleGlobalAdmin'
        : permissions?.manageOrganization
          ? 'smartAssistant.roleAdmin'
          : permissions?.manageScales
            ? 'smartAssistant.roleLeader'
            : 'smartAssistant.roleMember')}
      users={allUsers}
      instruments={instruments}
      formations={fixedBandScales}
      actions={actions}
      scales={scales}
      bandScales={bandScales}
      songs={songs}
      responsesByScaleId={responsesByScaleId}
      planInfo={{
        plan: entitlements?.plan || subscription?.plan || '?',
        status: entitlements?.status || subscription?.status || '?',
        trialEndsAt: entitlements?.trialEndsAt || null,
      }}
      expandedActions={{
        respondOwn: responsesEnabled ? async (scaleId, status) => {
          await api.musicScaleResponses.respondOwn(
            scaleId,
            { status },
            window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
          );
        } : undefined,
        updateSong: async (songId, patch) => { await api.songs.update(songId, patch); },
        listSongs: () => api.songs.list(),
        getSong: (songId) => api.songs.getById(songId),
        updateBandScaleAssignments: async (bandScaleId, assignments) => {
          await api.bandScales.update(bandScaleId, { assignments });
        },
        listBandScales: () => api.bandScales.list(),
      }}
      eventTypes={eventTypes}
      locations={locations}
      createActions={{
        createFixedFormation: async (name, assignments) =>
          api.fixedBandScales.create({ name, assignments }),
        listFixedFormations: () => api.fixedBandScales.list(),
        createBandSnapshot: async (input) => {
          const snapshot = {
            date: input.date,
            time: input.time,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
            observations: '',
            eventTypeId: input.eventTypeId,
            locationId: input.locationId,
            eventNameId: input.eventNameId ?? null,
            musicScaleId: null,
            assignments: input.assignments,
          };
          const commandEnabled = (organization as { featureFlags?: Record<string, unknown>; features?: Record<string, unknown> } | null)
            ?.featureFlags?.['musicscale.bandScaleCommandApiV1'] === true
            || (organization as { features?: Record<string, unknown> } | null)
              ?.features?.['musicscale.bandScaleCommandApiV1'] === true;
          if (commandEnabled) {
            const result = await api.bandScaleCommands.create(
              snapshot, window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
            );
            return result.scaleId as string;
          }
          return api.bandScales.create(snapshot);
        },
        createScaleDraft: async (input) => api.scales.create({
          date: input.date,
          time: input.time,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
          eventTypeId: input.eventTypeId,
          locationId: input.locationId,
          eventNameId: input.eventNameId ?? null,
          observations: '',
          songIds: input.songIds,
          status: 'draft',
          bandScaleId: input.bandScaleId,
        }),
        linkScales: (scaleId, bandScaleId) => api.linkScales(scaleId, bandScaleId),
        getScale: (scaleId) => api.scales.getById(scaleId),
        getBandScale: (bandScaleId) => api.bandScales.getById(bandScaleId),
        updateUserSpecialties: async (uid, specialtyIds) => {
          await api.users.update(uid, { specialtyIds });
        },
        listUsers: () => api.users.list(),
        updateSong: async (songId, patch) => { await api.songs.update(songId, patch); },
        getSong: (songId) => api.songs.getById(songId),
        createSong: async (draft) => api.songs.create({
          title: draft.title,
          artist: draft.artist,
          key: draft.key,
          originalKey: draft.key || undefined,
          status: 'active',
          tagIds: [],
          lyrics: draft.lyrics,
          chords: draft.chords,
          chordsUrl: '',
          videoUrl: '',
          lastPlayed: null,
        }),
        publishScale: async (scaleId, bandScaleId) => {
          const scale = await api.scales.getById(scaleId);
          await api.musicScaleCommands.publish(scaleId, {
            scalePatch: {
              date: scale?.date,
              time: scale?.time ?? null,
              timeZone: scale?.timeZone,
              eventTypeId: scale?.eventTypeId,
              locationId: scale?.locationId,
              eventNameId: scale?.eventNameId ?? null,
              observations: scale?.observations || '',
              songIds: scale?.songIds || [],
              bandScaleId,
            },
          }, window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);
        },
      }}
      roles={roles}
      completeActions={{
        saveMedley: async (plan) => {
          if (!permissions?.manageSongs) throw new Error('MEDLEY_PERMISSION_DENIED');
          const currentSongs = await api.songs.list();
          if (currentSongs.some((song) => song.organizationId !== effectiveOrganizationId)) {
            throw new Error('MEDLEY_SCOPE_DENIED');
          }
          const existing = currentSongs.find((song) => isSongForMedley(song, plan.medley.id));
          if (!existing && currentSongs.length >= limits.maxSongs) {
            throw new Error('MEDLEY_REPERTOIRE_LIMIT');
          }
          const draft = buildMedleyRepertoireSong(
            plan.medley,
            `Medley ${plan.songs.map((song) => song.title).join(' + ')}`.slice(0, 160),
            currentSongs,
          );
          const saved = await upsertMedleyRepertoireSong({
            organizationId: effectiveOrganizationId,
            userId: user.uid,
            displayName: userProfile?.displayName,
            photoURL: userProfile?.photoURL,
            draft,
            existingId: existing?.id,
          });
          if (plan.scale && permissions?.manageScales) {
            const scale = await api.scales.getById(plan.scale.id);
            if (scale && (!scale.organizationId || scale.organizationId === effectiveOrganizationId)
              && !scale.songIds.includes(saved.id)) {
              await api.scales.update(scale.id, { songIds: [...scale.songIds, saved.id] });
            }
          }
        },
        startLive: async (scaleId, mode, songIds) => {
          if (!permissions?.manageScales) throw new Error('LIVE_PERMISSION_DENIED');
          await api.upsertLiveSession(scaleId, {
            mode,
            leaderId: user.uid,
            activeCue: null,
            activeSongId: songIds[0] || null,
            activeSection: null,
            activeMedley: null,
            songsOrder: songIds,
            lastUpdated: Date.now(),
          });
        },
        saveRehearsal: async (scaleId, rehearsalDate, rehearsalTime) => {
          const scale = await api.scales.getById(scaleId);
          if (!scale || (scale.organizationId && scale.organizationId !== effectiveOrganizationId)) {
            throw new Error('SCALE_SCOPE_DENIED');
          }
          await api.scales.update(scaleId, { rehearsalDate, rehearsalTime });
        },
        createInviteLink: async (plan) => {
          if (!permissions?.manageMembers) throw new Error('INVITE_PERMISSION_DENIED');
          const idToken = await user.getIdToken();
          const response = await fetch('/api/orgs/invite', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              organizationId: effectiveOrganizationId,
              mode: 'link',
              organizationRole: plan.organizationRole,
              ...(plan.musicScaleRoleId ? { roleId: plan.musicScaleRoleId } : {}),
            }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data?.success !== true || typeof data.inviteUrl !== 'string') {
            throw new Error(data?.reasonCode || data?.error || 'INVITE_CREATE_FAILED');
          }
          const url = new URL(data.inviteUrl);
          if (url.protocol !== 'https:' || url.hostname !== 'musicscale.millionsnest.com'
            || !url.pathname.startsWith('/join/') || !url.searchParams.get('token')) {
            throw new Error('INVALID_HUB_RESPONSE');
          }
          return url.toString();
        },
      }}
      onNavigate={(path) => navigate(path)}
      onAfterAction={() => { void refreshData(); }}
      canViewMetrics={canViewSmartAssistantMetrics({ isGlobalAdmin })}
      onOpenAiImport={openAiSongImport}
      aiImportAllowed={aiImportAllowed}
    />
  );
};

export default SmartAssistant;
