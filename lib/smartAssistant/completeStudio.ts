import type {
  BandMember, Instrument, Role, Scale, ScaleMedley, Song, UserProfile,
} from '../../types';
import { matchPersonByName, normalizeText, roleOptionForKey } from './createStudio';
import { compileStudioMedley, newStudioSongBlocks } from '../../utils/medleyStudioV2';
import type { PopulatedSong } from '../../types';

/**
 * Beta.6 — frentes completas do assistente, determinísticas e custo zero.
 * Nada aqui grava: funções puras montam prévia/plano; a UI só executa após
 * confirmação explícita, dentro das permissões que a pessoa já tem.
 */

export type CompleteAlertKind =
  | 'draft_unpublished' | 'missing_essential' | 'repeated_song';
export interface CompleteAlert {
  id: string; kind: CompleteAlertKind; scaleId: string; scaleDate: string;
  daysUntil: number; severity: 'low' | 'medium'; detail: string;
}
const dayMs = 86400000;
const daysUntil = (date: string, now: number) => {
  const target = Date.parse(`${date}T12:00:00Z`);
  return Number.isFinite(target) ? Math.round((target - now) / dayMs) : null;
};
export function buildCompleteProactiveAlerts(params: {
  scales: readonly Scale[]; songs: readonly Song[]; organizationId: string;
  now?: number; dismissedIds?: readonly string[];
}): CompleteAlert[] {
  const now = params.now ?? Date.now();
  const dismissed = new Set(params.dismissedIds || []);
  const scoped = params.scales.filter((s) => !s.organizationId || s.organizationId === params.organizationId);
  const alerts: CompleteAlert[] = [];
  const push = (a: CompleteAlert) => { if (!dismissed.has(a.id)) alerts.push(a); };
  for (const scale of scoped) {
    const d = daysUntil(scale.date, now);
    if (d === null || d < 0 || d > 7 || scale.status === 'cancelled' || scale.status === 'completed') continue;
    if (scale.status === 'draft' && d <= 3) push({
      id: `smart-assistant:draft_unpublished:${scale.id}`, kind: 'draft_unpublished',
      scaleId: scale.id, scaleDate: scale.date, daysUntil: d,
      severity: d <= 1 ? 'medium' : 'low', detail: scale.date,
    });
    const assignments = (scale.eventAssignments || []).filter((a) => a.active !== false);
    if (assignments.length) {
      const hasVocal = assignments.some((a) => a.functionCategory === 'vocal');
      const hasInstrument = assignments.some((a) => a.functionCategory === 'musical_instrument');
      if (!hasVocal || !hasInstrument) push({
        id: `smart-assistant:missing_essential:${scale.id}`, kind: 'missing_essential',
        scaleId: scale.id, scaleDate: scale.date, daysUntil: d,
        severity: d <= 2 ? 'medium' : 'low',
        detail: !hasVocal && !hasInstrument ? 'vocal+instrument' : !hasVocal ? 'vocal' : 'instrument',
      });
    }
  }
  const recent = scoped.filter((s) => {
    const d = daysUntil(s.date, now); return d !== null && d >= -30 && d <= 7;
  });
  const counts = new Map<string, { count: number; upcoming?: Scale }>();
  for (const scale of recent) for (const id of new Set(scale.songIds || [])) {
    const cur = counts.get(id) || { count: 0 };
    cur.count += 1;
    const d = daysUntil(scale.date, now);
    if (d !== null && d >= 0 && (!cur.upcoming || scale.date < cur.upcoming.date)) cur.upcoming = scale;
    counts.set(id, cur);
  }
  for (const [songId, info] of counts) {
    if (info.count < 4 || !info.upcoming) continue;
    const song = params.songs.find((s) => s.id === songId);
    push({
      id: `smart-assistant:repeated_song:${songId}:${info.upcoming.id}`,
      kind: 'repeated_song', scaleId: info.upcoming.id, scaleDate: info.upcoming.date,
      daysUntil: daysUntil(info.upcoming.date, now) || 0, severity: 'low',
      detail: `${song?.title || songId} · ${info.count}`,
    });
  }
  return alerts.sort((a, b) => a.daysUntil - b.daysUntil || a.kind.localeCompare(b.kind)).slice(0, 8);
}

export const nextScaleForAssistant = (scales: readonly Scale[], organizationId: string, publishedOnly = false) =>
  [...scales].filter((s) => (!s.organizationId || s.organizationId === organizationId)
    && s.status !== 'cancelled' && s.status !== 'completed'
    && (!publishedOnly || s.status === 'published')
    && (daysUntil(s.date, Date.now()) ?? -1) >= 0)
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))[0];

const keyDistance = (a?: string, b?: string) => {
  const roots = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const norm = (k?: string) => (k || '').replace('Db', 'C#').replace('Eb', 'D#')
    .replace('Gb', 'F#').replace('Ab', 'G#').replace('Bb', 'A#').replace(/m$/, '');
  const ia = roots.indexOf(norm(a)); const ib = roots.indexOf(norm(b));
  if (ia < 0 || ib < 0) return 6;
  const d = Math.abs(ia - ib); return Math.min(d, 12 - d);
};
export interface MedleyPlan {
  scale?: Scale; songs: Song[]; medley: ScaleMedley; reason: string;
  confirmationToken: string;
}
export function buildMedleyPlan(params: {
  scales: readonly Scale[]; songs: readonly Song[]; organizationId: string;
}): MedleyPlan | null {
  const scale = nextScaleForAssistant(params.scales, params.organizationId);
  const byId = new Map(params.songs.filter((s) => s.status !== 'inactive').map((s) => [s.id, s]));
  let pool = (scale?.songIds || []).map((id) => byId.get(id)).filter(Boolean) as Song[];
  if (pool.length < 2) pool = [...byId.values()].filter((s) => s.chords || s.lyrics).slice(0, 12);
  if (pool.length < 2) return null;
  const anchor = pool[0];
  const rest = pool.slice(1).sort((a, b) =>
    keyDistance(anchor.selectedKey || anchor.key, a.selectedKey || a.key)
    - keyDistance(anchor.selectedKey || anchor.key, b.selectedKey || b.key)
    || Math.abs((anchor.bpm || 72) - (a.bpm || 72)) - Math.abs((anchor.bpm || 72) - (b.bpm || 72)));
  const chosen = [anchor, ...rest.slice(0, 3)];
  let medley: ScaleMedley;
  try {
    const populated = chosen.map((song) => ({ ...song, tags: [] })) as PopulatedSong[];
    const blocks = populated.flatMap((song, index) =>
      newStudioSongBlocks(song, 30, () => `assistant-${index}-${song.id}`));
    medley = compileStudioMedley(blocks.slice(0, 30), populated);
    medley = { ...medley, id: `assistant-medley-${chosen.map((song) => song.id).join('-')}`.slice(0, 120) };
  } catch {
    return null;
  }
  return {
    scale, songs: chosen, medley,
    reason: 'tons próximos e andamento parecido, a partir das músicas reais da igreja',
    confirmationToken: `medley:${medley.id}`,
  };
}

export interface LivePlan { scale: Scale; songs: Song[]; cues: string[]; confirmationToken: string }
export function buildLivePlan(params: {
  scales: readonly Scale[]; songs: readonly Song[]; organizationId: string;
}): LivePlan | null {
  const scale = nextScaleForAssistant(params.scales, params.organizationId, true)
    || nextScaleForAssistant(params.scales, params.organizationId);
  if (!scale) return null;
  const byId = new Map(params.songs.map((s) => [s.id, s]));
  const songs = (scale.songIds || []).map((id) => byId.get(id)).filter(Boolean) as Song[];
  if (!songs.length) return null;
  return {
    scale, songs,
    cues: songs.map((s, i) => i === 0 ? `Começar com ${s.title}` : `Transição para ${s.title} (${s.selectedKey || s.key || 'tom da equipe'})`),
    confirmationToken: `live:${scale.id}:${songs.map((s) => s.id).join(',')}`,
  };
}

export interface RehearsalPlan {
  scale: Scale; songs: Song[]; rehearsalDate: string; rehearsalTime: string;
  checklist: string[]; confirmationToken: string;
}
export function buildRehearsalPlan(params: {
  scales: readonly Scale[]; songs: readonly Song[]; organizationId: string;
}): RehearsalPlan | null {
  const live = buildLivePlan(params); if (!live) return null;
  const event = new Date(`${live.scale.date}T${live.scale.time || '18:00'}:00`);
  const rehearsal = new Date(event.getTime() - 2 * 60 * 60000);
  const rehearsalDate = live.scale.rehearsalDate || rehearsal.toISOString().slice(0, 10);
  const rehearsalTime = live.scale.rehearsalTime
    || `${String(rehearsal.getHours()).padStart(2, '0')}:${String(rehearsal.getMinutes()).padStart(2, '0')}`;
  return {
    scale: live.scale, songs: live.songs, rehearsalDate, rehearsalTime,
    checklist: [
      'Passar as transições na ordem da escala',
      'Conferir tom e andamento de cada música',
      'Confirmar quem começa e quem encerra',
      'Testar retorno, pads e metrônomo',
    ],
    confirmationToken: `rehearsal:${live.scale.id}:${rehearsalDate}:${rehearsalTime}`,
  };
}

export interface InvitePlan {
  name: string; email: string; roleKey: string; roleName: string;
  musicScaleRoleId?: string; organizationRole: 'member' | 'viewer';
  confirmationToken: string;
}
export function parseInviteRequest(text: string, instruments: Instrument[], roles: Role[] = []): InvitePlan | null {
  const email = text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0]?.toLowerCase() || '';
  const roleKey = ['voice.vocal', 'instrument.drums', 'instrument.keyboard', 'instrument.guitar',
    'instrument.acoustic', 'instrument.bass', 'role.minister'].find((key) => {
    const option = roleOptionForKey(instruments, key);
    return option && normalizeText(text).includes(normalizeText(option.name));
  }) || (/vocal|cantor|cantora/.test(normalizeText(text)) ? 'voice.vocal'
    : /bateria|baterista/.test(normalizeText(text)) ? 'instrument.drums'
      : /teclado|tecladista/.test(normalizeText(text)) ? 'instrument.keyboard'
        : /guitarra|guitarrista/.test(normalizeText(text)) ? 'instrument.guitar'
          : /violao|violonista/.test(normalizeText(text)) ? 'instrument.acoustic'
            : /baixo|baixista/.test(normalizeText(text)) ? 'instrument.bass' : 'voice.vocal');
  const option = roleOptionForKey(instruments, roleKey);
  const cleaned = text.replace(email, ' ')
    .replace(/convida|convidar|convite|integrante|novo|nova|para|pra|como|vocal|cantor|cantora|bateria|baterista|teclado|tecladista|guitarra|guitarrista|violao|violonista|baixo|baixista/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const name = cleaned.split(/\s+/).slice(0, 3).join(' ');
  const matchingRole = roles.find((role) => option
    && normalizeText(role.name).includes(normalizeText(option.name)));
  return {
    name, email, roleKey, roleName: option?.name || 'Vocal',
    musicScaleRoleId: matchingRole?.id,
    organizationRole: 'member',
    confirmationToken: `invite:${email || name}:${roleKey}`,
  };
}

export type Correction =
  | { kind: 'swap_person'; fromName: string; toName: string }
  | { kind: 'remove_person'; name: string }
  | { kind: 'add_person'; name: string; roleKey?: string }
  | { kind: 'change_time'; time: string }
  | { kind: 'unknown' };
export function parseConversationCorrection(text: string): Correction {
  const normalized = normalizeText(text);
  const time = normalized.match(/\b([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)\b/);
  const swap = text.match(/(?:troca|trocar|substitui|substituir)\s+(?:a\s+|o\s+)?(.+?)\s+(?:pela|pelo|por)\s+(?:a\s+|o\s+)?(.+)$/i);
  if (swap) return { kind: 'swap_person', fromName: swap[1].trim(), toName: swap[2].trim() };
  const remove = text.match(/(?:remove|remover|tira|tirar|retira|retirar)\s+(?:a\s+|o\s+)?(.+)$/i);
  if (remove) return { kind: 'remove_person', name: remove[1].trim() };
  const add = text.match(/(?:adiciona|adicionar|coloca|colocar|inclui|incluir)\s+(?:a\s+|o\s+)?(.+?)(?:\s+no\s+|\s+na\s+|\s+como\s+)(.+)$/i);
  if (add) return { kind: 'add_person', name: add[1].trim(), roleKey: normalizeText(add[2]) };
  if (time && /(hora|horario|muda|troca|altera)/.test(normalized)) {
    return { kind: 'change_time', time: `${time[1].padStart(2, '0')}:${time[2] || time[3] || '00'}` };
  }
  return { kind: 'unknown' };
}
export function applyAssignmentCorrection(params: {
  assignments: BandMember[]; correction: Correction; users: UserProfile[];
  instruments: Instrument[]; organizationId: string;
}): { assignments: BandMember[]; applied: boolean; notice: string } {
  const { correction } = params;
  if (correction.kind === 'swap_person') {
    const from = matchPersonByName(correction.fromName, params.users, params.organizationId).person;
    const to = matchPersonByName(correction.toName, params.users, params.organizationId).person;
    if (!from || !to) return { assignments: params.assignments, applied: false, notice: 'person_not_found' };
    let changed = false;
    const next = params.assignments.map((item) => {
      if (item.userId !== from.uid) return item;
      changed = true; return { ...item, userId: to.uid };
    }).filter((item, index, all) => all.findIndex((x) =>
      x.userId === item.userId && x.instrumentId === item.instrumentId) === index);
    return { assignments: next, applied: changed, notice: changed ? 'swapped' : 'person_not_in_plan' };
  }
  if (correction.kind === 'remove_person') {
    const person = matchPersonByName(correction.name, params.users, params.organizationId).person;
    if (!person) return { assignments: params.assignments, applied: false, notice: 'person_not_found' };
    const next = params.assignments.filter((item) => item.userId !== person.uid);
    return { assignments: next, applied: next.length !== params.assignments.length, notice: 'removed' };
  }
  if (correction.kind === 'add_person') {
    const person = matchPersonByName(correction.name, params.users, params.organizationId).person;
    const option = correction.roleKey
      ? roleOptionForKey(params.instruments, correction.roleKey)
        || ['voice.vocal', 'instrument.drums', 'instrument.keyboard', 'instrument.guitar',
          'instrument.acoustic', 'instrument.bass'].map((key) => roleOptionForKey(params.instruments, key))
          .find((item) => item && normalizeText(item.name) === correction.roleKey)
      : roleOptionForKey(params.instruments, 'voice.vocal');
    if (!person || !option) return { assignments: params.assignments, applied: false, notice: 'person_or_role_not_found' };
    if (params.assignments.some((item) => item.userId === person.uid && item.instrumentId === option.id)) {
      return { assignments: params.assignments, applied: false, notice: 'already_in_plan' };
    }
    return {
      assignments: [...params.assignments, { userId: person.uid, instrumentId: option.id }],
      applied: true, notice: 'added',
    };
  }
  return { assignments: params.assignments, applied: false, notice: 'not_assignment_correction' };
}

export interface ApprovedKnowledge {
  id: string; organizationId: string; trigger: string; answer: string;
  status: 'approved'; approvedAt: string; source: 'learning_queue' | 'resolved_case';
}
export function knowledgeFromLearning(params: {
  organizationId: string; diagnosisCode: string; trigger: string; answer: string;
  approved: boolean; now?: string;
}): ApprovedKnowledge | null {
  if (!params.approved || !params.trigger.trim() || !params.answer.trim()) return null;
  return {
    id: `${params.organizationId}:${normalizeText(params.diagnosisCode).replace(/\W+/g, '-')}`,
    organizationId: params.organizationId,
    trigger: params.trigger.trim().slice(0, 160),
    answer: params.answer.trim().slice(0, 600),
    status: 'approved', approvedAt: params.now || new Date().toISOString(),
    source: 'learning_queue',
  };
}
export function matchApprovedKnowledge(text: string, items: readonly ApprovedKnowledge[], organizationId: string) {
  const normalized = normalizeText(text);
  return items.find((item) => item.organizationId === organizationId
    && item.status === 'approved'
    && normalized.includes(normalizeText(item.trigger)));
}
export const readApprovedKnowledgeLocally = (organizationId: string): ApprovedKnowledge[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`smart-assistant-knowledge:${organizationId}`) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item?.organizationId === organizationId && item?.status === 'approved') : [];
  } catch { return []; }
};
export const saveApprovedKnowledgeLocally = (item: ApprovedKnowledge): ApprovedKnowledge[] => {
  const current = readApprovedKnowledgeLocally(item.organizationId)
    .filter((existing) => existing.id !== item.id);
  const next = [...current, item].slice(-100);
  try { window.localStorage.setItem(`smart-assistant-knowledge:${item.organizationId}`, JSON.stringify(next)); } catch { /* local */ }
  return next;
};

export interface QuotaState { used: number; cap: number; percent: number; warning: boolean; exhausted: boolean }
export function quotaState(used: number, cap: number): QuotaState {
  const safeCap = Math.max(0, cap); const safeUsed = Math.max(0, used);
  const percent = safeCap ? Math.min(100, Math.round((safeUsed / safeCap) * 100)) : 100;
  return { used: safeUsed, cap: safeCap, percent, warning: percent >= 80 && percent < 100, exhausted: safeCap === 0 || safeUsed >= safeCap };
}
export function speakShort(text: string, lang = 'pt-BR'): boolean {
  try {
    if (!('speechSynthesis' in window) || !text.trim()) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.trim().slice(0, 240));
    utterance.lang = lang; utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch { return false; }
}
