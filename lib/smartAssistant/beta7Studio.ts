import type {
  BandMember, BandScale, FixedBandScale, Scale, Song, UserProfile,
} from '../../types';
import {
  buildCreateScalePlan, mostUsedSundayFormation, normalizeText,
  type CreateScalePlan,
} from './createStudio';

/**
 * Beta.7 — domingo pronto, saúde da equipe, relatório/memória e onboarding.
 * Funções puras: montam prévia a partir dos dados que a pessoa já pode ver
 * na própria igreja. Nada aqui grava, publica ou envia mensagem; a UI só
 * executa após confirmação explícita, e publicar continua separado.
 */

const dayMs = 86400000;
const parseDate = (date: string) => Date.parse(`${date}T12:00:00Z`);
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const scopedScales = (scales: readonly Scale[], organizationId: string) =>
  scales.filter((s) => !s.organizationId || s.organizationId === organizationId)
    .filter((s) => s.status !== 'cancelled');

export function nextSundayDate(now = new Date()): string {
  const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
  const delta = (7 - base.getUTCDay()) % 7 || 7;
  return isoDate(base.getTime() + delta * dayMs);
}

export interface SundaySongPick { song: Song; reason: 'known_rested' | 'known' | 'fresh'; recentUses: number }
export interface SundayReadyPlan {
  date: string; time: string;
  formation?: FixedBandScale; formationUseCount: number;
  assignments: BandMember[];
  /** Escala já existente nesta data E horário (bloqueia criar outra por cima). */
  existingScale?: Scale;
  /** Outras escalas no mesmo dia em horário diferente (ex.: manhã × noite). */
  sameDayScales: Scale[];
  presence: { accepted: number; maybe: number; declined: number; pending: number };
  songs: SundaySongPick[];
  rehearsal: { date: string; time: string; checklist: string[] };
  /** Plano de rascunho (nunca publica). null quando falta base p/ gravar. */
  draftPlan: CreateScalePlan | null;
  missing: Array<'formation' | 'songs' | 'event_type' | 'location'>;
}

/** Músicas do histórico sem repetir demais: conhecidas, descansadas, tom junto.
 * variant > 0 = "nova sugestão": gira dentro das melhores descansadas, de
 * forma determinística (sem IA paga), mantendo qualidade e evitando repetir
 * exatamente a seleção anterior quando há repertório para isso. */
export function pickSundaySongs(params: {
  scales: readonly Scale[]; songs: readonly Song[]; organizationId: string;
  date: string; count?: number; variant?: number; excludeIds?: string[];
}): SundaySongPick[] {
  const target = params.date ? parseDate(params.date) : Number.POSITIVE_INFINITY;
  const recent = new Map<string, number>();
  const total = new Map<string, number>();
  const lastUsed = new Map<string, number>();
  for (const scale of scopedScales(params.scales, params.organizationId)) {
    const when = parseDate(scale.date);
    if (!Number.isFinite(when) || when >= target) continue;
    for (const id of new Set(scale.songIds || [])) {
      total.set(id, (total.get(id) || 0) + 1);
      if (target - when <= 21 * dayMs) recent.set(id, (recent.get(id) || 0) + 1);
      if (when > (lastUsed.get(id) || 0)) lastUsed.set(id, when);
    }
  }
  const excluded = new Set(params.excludeIds || []);
  const pool = params.songs.filter((s) => s.status !== 'inactive'
    && !excluded.has(s.id)
    && (!s.organizationId || s.organizationId === params.organizationId));
  const scored = pool.map((song) => {
    const recentUses = recent.get(song.id) || 0;
    const uses = total.get(song.id) || 0;
    const restedDays = lastUsed.has(song.id)
      ? Math.round((target - (lastUsed.get(song.id) as number)) / dayMs) : 999;
    // Conhecida e descansada primeiro; repetida nas últimas 3 semanas cai.
    const score = Math.min(uses, 6) * 2 + Math.min(restedDays, 60) / 10 - recentUses * 9;
    return {
      song, recentUses, score,
      reason: (uses === 0 ? 'fresh' : recentUses === 0 ? 'known_rested' : 'known') as SundaySongPick['reason'],
    };
  }).sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title));
  const variant = Math.max(0, Math.floor(params.variant || 0));
  if (variant > 0 && scored.length > 1) {
    // Gira só entre as melhores (janela curta): outra seleção, mesma qualidade.
    const windowSize = Math.min(scored.length, (params.count ?? 5) + 4);
    const offset = (variant * 2) % windowSize || 1;
    const head = scored.slice(0, windowSize);
    scored.splice(0, windowSize, ...head.slice(offset), ...head.slice(0, offset));
  }
  const chosen: SundaySongPick[] = [];
  const usedKeys = new Set<string>();
  for (const item of scored) {
    if (chosen.length >= (params.count ?? 5)) break;
    const key = (item.song.selectedKey || item.song.key || '').toUpperCase();
    // Evita sequência no mesmo tom quando há alternativa descansada.
    if (key && usedKeys.has(key) && chosen.length < scored.length - 1
      && scored.some((s) => !chosen.includes(s) && s.recentUses === 0
        && (s.song.selectedKey || s.song.key || '').toUpperCase() !== key)) continue;
    chosen.push({ song: item.song, reason: item.reason, recentUses: item.recentUses });
    if (key) usedKeys.add(key);
  }
  for (const item of scored) {
    if (chosen.length >= (params.count ?? 5)) break;
    if (!chosen.some((c) => c.song.id === item.song.id)) {
      chosen.push({ song: item.song, reason: item.reason, recentUses: item.recentUses });
    }
  }
  return chosen;
}

export interface PresenceSummary {
  accepted: number; maybe: number; declined: number; pending: number;
}

/** Presença só de quem está na formação atual: quem saiu não conta, quem
 * entrou sem resposta conta como aguardando. Nunca mostra contagem velha. */
export function presenceForAssignments(
  assignments: readonly BandMember[],
  responses: ReadonlyArray<{ userId: string; status: string }> = [],
): PresenceSummary {
  const people = new Set(assignments.map((a) => a.userId));
  const answered = new Map<string, string>();
  for (const response of responses) {
    if (people.has(response.userId)) answered.set(response.userId, response.status);
  }
  const count = (status: string) =>
    [...answered.values()].filter((s) => s === status).length;
  return {
    accepted: count('accepted'), maybe: count('maybe'), declined: count('declined'),
    pending: Math.max(0, people.size - answered.size),
  };
}

/** Ensaio coerente com qualquer dia/horário de culto (não só domingo à noite):
 * véspera; culto de manhã ensaia na véspera às 17h, culto à noite uma hora
 * antes do horário do culto na véspera (entre 17h e 19h30). */
export function rehearsalForCult(date: string, time: string): { date: string; time: string } {
  if (!date || !time) return { date: '', time: '' };
  const rehearsalDate = isoDate(parseDate(date) - dayMs);
  const [hour = 18, minute = 0] = time.split(':').map(Number);
  if (hour < 12) return { date: rehearsalDate, time: '17:00' };
  const minutes = Math.min(19 * 60 + 30, Math.max(17 * 60, hour * 60 + minute - 60));
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return { date: rehearsalDate, time: `${hh}:${mm}` };
}

export interface CultSlotSuggestion {
  weekday: number; time: string; date: string; count: number; lastDate: string;
}

/**
 * Atalhos de culto SÓ do histórico real da igreja (correção de Daniel,
 * 01/01/2027): dia da semana + horário que as escalas já criadas usam,
 * mais frequentes/recentes primeiro, com a próxima ocorrência livre.
 * Nenhum horário genérico embutido: igreja sem histórico não recebe
 * atalho nenhum — só a escolha manual de data/hora.
 */
export function suggestCultSlots(params: {
  organizationId: string; scales: readonly Scale[]; now?: Date; limit?: number;
}): CultSlotSuggestion[] {
  const now = params.now || new Date();
  const scoped = scopedScales(params.scales, params.organizationId)
    .filter((scale) => scale.date && scale.time);
  const patterns = new Map<string, { weekday: number; time: string; count: number; lastDate: string }>();
  for (const scale of scoped) {
    const weekday = new Date(`${scale.date}T12:00:00Z`).getUTCDay();
    if (Number.isNaN(weekday)) continue;
    const key = `${weekday}|${scale.time}`;
    const cur = patterns.get(key) || { weekday, time: scale.time as string, count: 0, lastDate: '' };
    cur.count += 1;
    if (scale.date > cur.lastDate) cur.lastDate = scale.date;
    patterns.set(key, cur);
  }
  return [...patterns.values()]
    .sort((a, b) => b.count - a.count || a.weekday - b.weekday
      || b.lastDate.localeCompare(a.lastDate))
    .slice(0, params.limit ?? 4)
    .map((pattern) => ({
      ...pattern,
      date: nextWeekdayDate(pattern.weekday, pattern.time, now),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || b.count - a.count);
}

/** Padrão real de ensaio da igreja: quantos dias antes do culto e a que
 * horas os ensaios já criados acontecem. Sem ensaio no histórico, null. */
export function rehearsalPattern(params: {
  organizationId: string; scales: readonly Scale[];
}): { daysBefore: number; time: string; count: number } | null {
  const patterns = new Map<string, { daysBefore: number; time: string; count: number; lastDate: string }>();
  for (const scale of scopedScales(params.scales, params.organizationId)) {
    if (!scale.date || !scale.rehearsalDate || !scale.rehearsalTime) continue;
    const daysBefore = Math.round((parseDate(scale.date) - parseDate(scale.rehearsalDate)) / dayMs);
    if (!Number.isFinite(daysBefore) || daysBefore < 0 || daysBefore > 7) continue;
    const key = `${daysBefore}|${scale.rehearsalTime}`;
    const cur = patterns.get(key)
      || { daysBefore, time: scale.rehearsalTime, count: 0, lastDate: '' };
    cur.count += 1;
    if (scale.date > cur.lastDate) cur.lastDate = scale.date;
    patterns.set(key, cur);
  }
  const best = [...patterns.values()]
    .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate))[0];
  return best ? { daysBefore: best.daysBefore, time: best.time, count: best.count } : null;
}

/** Ensaio sugerido: padrão real da igreja quando existe; senão, regra
 * simples e discreta a partir da data/horário escolhidos pela pessoa. */
export function suggestedRehearsal(params: {
  organizationId: string; scales: readonly Scale[]; date: string; time: string;
}): { date: string; time: string } {
  if (!params.date || !params.time) return { date: '', time: '' };
  const pattern = rehearsalPattern(params);
  if (pattern) {
    return {
      date: isoDate(parseDate(params.date) - pattern.daysBefore * dayMs),
      time: pattern.time,
    };
  }
  return rehearsalForCult(params.date, params.time);
}

/** Próxima ocorrência de um dia da semana (0=domingo … 6=sábado), hoje conta
 * só se ainda não passou do horário; senão, semana que vem. */
export function nextWeekdayDate(weekday: number, time = '23:59', now = new Date()): string {
  const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
  let delta = (weekday - base.getUTCDay() + 7) % 7;
  const [hour = 23, minute = 59] = time.split(':').map(Number);
  if (delta === 0 && (now.getHours() > hour
    || (now.getHours() === hour && now.getMinutes() >= minute))) delta = 7;
  return isoDate(base.getTime() + delta * dayMs);
}

const assignmentKey = (a: BandMember) => `${a.userId}:${a.instrumentId}`;
export const assignmentsSignature = (assignments: readonly BandMember[]) =>
  assignments.map(assignmentKey).sort().join('|');

/**
 * "Nova sugestão" de integrantes: outra formação fixa real da igreja ou, se
 * só houver uma, rodízio determinístico entre quem tem a especialidade da
 * função (menos chamado primeiro, girando a cada variant). Só usa gente real
 * que a pessoa já pode ver; preserva funções repetidas (2 violões, vocais).
 */
export function alternativeFormation(params: {
  organizationId: string; formations: FixedBandScale[]; scales: Scale[];
  bandScales: BandScale[]; users: UserProfile[];
  current: readonly BandMember[]; variant: number;
}): BandMember[] {
  const variant = Math.max(1, Math.floor(params.variant || 1));
  const ranked = params.formations.filter((f) => f.assignments.length > 0);
  if (ranked.length > 1) {
    const currentSig = assignmentsSignature(params.current);
    const others = ranked.filter((f) => assignmentsSignature(f.assignments) !== currentSig);
    if (others.length) return others[(variant - 1) % others.length].assignments;
  }
  const base = params.current.length ? params.current
    : (ranked[0]?.assignments || []);
  if (!base.length) return [];
  const bandById = new Map(params.bandScales.map((b) => [b.id, b]));
  const calls = new Map<string, number>();
  for (const scale of scopedScales(params.scales, params.organizationId)) {
    const band = scale.bandScaleId ? bandById.get(scale.bandScaleId) : undefined;
    const members = band?.assignments?.length ? band.assignments
      : (scale.eventAssignments || []).filter((a) => a.active !== false)
        .map((a) => ({ userId: a.userId, instrumentId: a.functionId }));
    for (const uid of new Set(members.map((m) => m.userId))) {
      calls.set(uid, (calls.get(uid) || 0) + 1);
    }
  }
  const orgUsers = params.users.filter((u) =>
    !u.organizationId || u.organizationId === params.organizationId);
  const taken = new Set<string>();
  const result: BandMember[] = [];
  for (const slot of base) {
    const candidates = orgUsers
      .filter((u) => (u.specialtyIds || []).includes(slot.instrumentId) && !taken.has(u.uid))
      .sort((a, b) => (calls.get(a.uid) || 0) - (calls.get(b.uid) || 0)
        || (a.displayName || '').localeCompare(b.displayName || ''));
    if (!candidates.length) {
      if (!taken.has(slot.userId)) {
        result.push({ ...slot }); taken.add(slot.userId);
      }
      continue;
    }
    const pick = candidates[variant % candidates.length];
    result.push({ userId: pick.uid, instrumentId: slot.instrumentId });
    taken.add(pick.uid);
  }
  return result;
}

/**
 * Rascunho a partir da prévia EDITADA (integrantes/músicas/data ajustados na
 * mão). Nada grava aqui; publicar continua ação separada. Se já existe escala
 * na data+horário, draftPlan é null para não duplicar silenciosamente.
 */
export function buildEditedSundayDraft(params: {
  organizationId: string; date: string; time: string;
  assignments: BandMember[]; songIds: string[];
  eventTypeId?: string; locationId?: string;
  existingScale?: Scale;
  responses?: Array<{ userId: string; status: string }>;
  /** Formação fixa de origem, só quando a edição não mudou a formação. */
  sourceFormation?: { id: string; name: string };
  /** Escalas da igreja p/ ensaio nascer do padrão real, quando houver. */
  historyScales?: readonly Scale[];
}): {
  draftPlan: CreateScalePlan | null;
  missing: SundayReadyPlan['missing'];
  presence: PresenceSummary;
  rehearsal: { date: string; time: string; checklist: string[] };
} {
  const missing: SundayReadyPlan['missing'] = [];
  if (!params.assignments.length) missing.push('formation');
  if (!params.songIds.length) missing.push('songs');
  if (!params.eventTypeId) missing.push('event_type');
  if (!params.locationId) missing.push('location');
  const rehearsal = suggestedRehearsal({
    organizationId: params.organizationId, scales: params.historyScales || [],
    date: params.date, time: params.time,
  });
  const draftPlan = !params.existingScale && !missing.length && params.date && params.time
    ? buildCreateScalePlan({
      organizationId: params.organizationId,
      source: params.sourceFormation
        ? {
          kind: 'existing_fixed', formationId: params.sourceFormation.id,
          formationName: params.sourceFormation.name,
        }
        : { kind: 'event_only' },
      assignments: params.assignments,
      event: {
        date: params.date, time: params.time,
        eventTypeId: params.eventTypeId as string,
        locationId: params.locationId as string,
        songIds: params.songIds,
      },
      markSpecialtyFor: [],
    })
    : null;
  return {
    draftPlan, missing,
    presence: presenceForAssignments(params.assignments, params.responses || []),
    rehearsal: {
      ...rehearsal,
      checklist: [
        'Passar as transições na ordem do culto',
        'Conferir tom e andamento de cada música',
        'Confirmar quem começa e quem encerra',
        'Testar retorno, pads e metrônomo',
      ],
    },
  };
}

export function buildSundayReadyPlan(params: {
  organizationId: string; formations: FixedBandScale[]; scales: Scale[];
  bandScales: BandScale[]; songs: Song[]; users?: UserProfile[];
  eventTypeId?: string; locationId?: string;
  responses?: Array<{ userId: string; status: string }>;
  /** Data/horário escolhidos (qualquer dia); padrão: próximo domingo. */
  date?: string; time?: string;
  formationVariant?: number; songVariant?: number;
  now?: Date;
}): SundayReadyPlan {
  const scoped = scopedScales(params.scales, params.organizationId);
  // Sem data escolhida, a sugestão nasce do padrão real da igreja; sem
  // histórico, nada é sugerido (data/hora ficam para escolha manual).
  const suggested = !params.date
    ? suggestCultSlots({
      organizationId: params.organizationId, scales: params.scales,
      now: params.now, limit: 1,
    })[0]
    : undefined;
  const date = params.date || suggested?.date || '';
  const sameDay = scoped.filter((s) => s.date === date);
  const existingScale = params.time
    ? sameDay.find((s) => (s.time || '') === params.time)
    : sameDay[0];
  const sameDayScales = sameDay.filter((s) => s.id !== existingScale?.id);
  const match = mostUsedSundayFormation(params);
  const bandById = new Map(params.bandScales.map((b) => [b.id, b]));
  const existingBand = existingScale?.bandScaleId
    ? bandById.get(existingScale.bandScaleId) : undefined;
  const assignments = existingBand?.assignments?.length
    ? existingBand.assignments
    : (existingScale?.eventAssignments || []).filter((a) => a.active !== false)
      .map((a) => ({ userId: a.userId, instrumentId: a.functionId }));
  const baseAssignments = assignments.length ? assignments : (match?.formation.assignments || []);
  const formationVariant = Math.max(0, Math.floor(params.formationVariant || 0));
  const finalAssignments = !existingScale && formationVariant > 0
    ? alternativeFormation({
      organizationId: params.organizationId, formations: params.formations,
      scales: params.scales, bandScales: params.bandScales,
      users: params.users || [], current: baseAssignments, variant: formationVariant,
    })
    : baseAssignments;
  const weekday = date ? new Date(`${date}T12:00:00Z`).getUTCDay() : -1;
  const time = params.time || existingScale?.time || suggested?.time
    || [...scoped].filter((s) => new Date(`${s.date}T12:00:00Z`).getUTCDay() === weekday && s.time)
      .sort((a, b) => b.date.localeCompare(a.date))[0]?.time
    || '';
  const byId = new Map(params.songs.map((s) => [s.id, s]));
  const existingSongs = (existingScale?.songIds || [])
    .map((id) => byId.get(id)).filter(Boolean) as Song[];
  const songs = existingSongs.length && !params.songVariant
    ? existingSongs.map((song) => ({ song, reason: 'known' as const, recentUses: 0 }))
    : pickSundaySongs({ ...params, date, variant: params.songVariant });
  const presence = presenceForAssignments(finalAssignments, params.responses || []);
  const rehearsal = suggestedRehearsal({
    organizationId: params.organizationId, scales: params.scales, date, time,
  });
  const missing: SundayReadyPlan['missing'] = [];
  if (!finalAssignments.length) missing.push('formation');
  if (!songs.length) missing.push('songs');
  if (!params.eventTypeId && !existingScale?.eventTypeId) missing.push('event_type');
  if (!params.locationId && !existingScale?.locationId) missing.push('location');
  const draftPlan = !existingScale && !missing.length && date && time
    ? buildCreateScalePlan({
      organizationId: params.organizationId,
      source: match && finalAssignments === match.formation.assignments
        ? { kind: 'existing_fixed', formationId: match.formation.id, formationName: match.formation.name }
        : { kind: 'event_only' },
      assignments: finalAssignments,
      event: {
        date, time,
        eventTypeId: params.eventTypeId as string,
        locationId: params.locationId as string,
        songIds: songs.map((s) => s.song.id),
      },
      markSpecialtyFor: [],
    })
    : null;
  return {
    date, time, formation: match?.formation, formationUseCount: match?.useCount || 0,
    assignments: finalAssignments, existingScale, sameDayScales, presence, songs,
    rehearsal: {
      date: existingScale?.rehearsalDate || rehearsal.date,
      time: existingScale?.rehearsalTime || rehearsal.time,
      checklist: [
        'Passar as transições na ordem do culto',
        'Conferir tom e andamento de cada música',
        'Confirmar quem começa e quem encerra',
        'Testar retorno, pads e metrônomo',
      ],
    },
    draftPlan, missing,
  };
}

/* ---------------- Saúde da equipe (sugestão, nunca cobrança) ---------------- */

export interface PersonLoad {
  user: UserProfile; calls60d: number; lastCalledDate?: string;
  kind: 'overloaded' | 'away' | 'never_called' | 'balanced';
}
export interface TeamHealth {
  people: PersonLoad[];
  overloaded: PersonLoad[]; away: PersonLoad[]; neverCalled: PersonLoad[];
  /** Rodízio justo: mesmas funções da fixa de domingo, gente menos chamada. */
  rotation: BandMember[]; rotationChanges: number;
  draftPlan: CreateScalePlan | null;
}

export function buildTeamHealth(params: {
  organizationId: string; users: UserProfile[]; formations: FixedBandScale[];
  scales: Scale[]; bandScales: BandScale[]; songs: Song[];
  eventTypeId?: string; locationId?: string; now?: Date;
}): TeamHealth {
  const now = params.now ?? new Date();
  const today = isoDate(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
  const bandById = new Map(params.bandScales.map((b) => [b.id, b]));
  const calls = new Map<string, { recent: number; last?: string; ever: number }>();
  for (const scale of scopedScales(params.scales, params.organizationId)) {
    if (scale.date > today) continue;
    const band = scale.bandScaleId ? bandById.get(scale.bandScaleId) : undefined;
    const members = band?.assignments?.length ? band.assignments
      : (scale.eventAssignments || []).filter((a) => a.active !== false)
        .map((a) => ({ userId: a.userId, instrumentId: a.functionId }));
    for (const userId of new Set(members.map((m) => m.userId))) {
      const cur = calls.get(userId) || { recent: 0, ever: 0 };
      cur.ever += 1;
      if (parseDate(today) - parseDate(scale.date) <= 60 * dayMs) cur.recent += 1;
      if (!cur.last || scale.date > cur.last) cur.last = scale.date;
      calls.set(userId, cur);
    }
  }
  const people: PersonLoad[] = params.users
    .filter((u) => !u.organizationId || u.organizationId === params.organizationId)
    .map((user) => {
      const info = calls.get(user.uid) || { recent: 0, ever: 0 };
      const kind: PersonLoad['kind'] = info.ever === 0 ? 'never_called'
        : info.recent >= 6 ? 'overloaded'
          : info.last && parseDate(today) - parseDate(info.last) > 45 * dayMs ? 'away'
            : 'balanced';
      return { user, calls60d: info.recent, lastCalledDate: info.last, kind };
    }).sort((a, b) => b.calls60d - a.calls60d
      || (a.user.displayName || '').localeCompare(b.user.displayName || ''));
  const loadOf = (uid: string) => calls.get(uid)?.recent || 0;
  const base = mostUsedSundayFormation(params)?.formation;
  const rotation: BandMember[] = [];
  const taken = new Set<string>();
  for (const slot of base?.assignments || []) {
    const candidates = params.users.filter((u) =>
      (u.specialtyIds || []).includes(slot.instrumentId) && !taken.has(u.uid))
      .sort((a, b) => loadOf(a.uid) - loadOf(b.uid)
        || (a.displayName || '').localeCompare(b.displayName || ''));
    const pick = candidates[0]
      || (!taken.has(slot.userId) ? params.users.find((u) => u.uid === slot.userId) : undefined);
    if (pick) { rotation.push({ userId: pick.uid, instrumentId: slot.instrumentId }); taken.add(pick.uid); }
  }
  const rotationChanges = rotation.filter((r, i) => base && r.userId !== base.assignments[i]?.userId).length;
  const sunday = buildSundayReadyPlan(params);
  const draftPlan = rotation.length && sunday.songs.length
    && params.eventTypeId && params.locationId && !sunday.existingScale
    ? buildCreateScalePlan({
      organizationId: params.organizationId, source: { kind: 'event_only' },
      assignments: rotation,
      event: {
        date: sunday.date, time: sunday.time,
        eventTypeId: params.eventTypeId, locationId: params.locationId,
        songIds: sunday.songs.map((s) => s.song.id),
      },
      markSpecialtyFor: [],
    })
    : null;
  return {
    people,
    overloaded: people.filter((p) => p.kind === 'overloaded'),
    away: people.filter((p) => p.kind === 'away'),
    neverCalled: people.filter((p) => p.kind === 'never_called'),
    rotation, rotationChanges, draftPlan,
  };
}

/* ------------- Relatório do ministro + memória da igreja ------------- */

export interface MinisterReport {
  monthLabel: string; celebrations: number; published: number; drafts: number;
  topSongs: Array<{ song: Song; uses: number }>;
  topPeople: Array<{ user: UserProfile; calls: number }>;
  customs: string[];
  shareText: string;
}

export function buildMinisterReport(params: {
  organizationId: string; organizationName?: string; users: UserProfile[];
  formations: FixedBandScale[]; scales: Scale[]; bandScales: BandScale[];
  songs: Song[]; approvedCustoms?: string[]; now?: Date;
}): MinisterReport {
  const now = params.now ?? new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthLabel = now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const scoped = scopedScales(params.scales, params.organizationId);
  const inMonth = scoped.filter((s) => s.date.startsWith(month));
  const songUses = new Map<string, number>();
  for (const scale of inMonth) {
    for (const id of new Set(scale.songIds || [])) songUses.set(id, (songUses.get(id) || 0) + 1);
  }
  const byId = new Map(params.songs.map((s) => [s.id, s]));
  const topSongs = [...songUses.entries()]
    .map(([id, uses]) => ({ song: byId.get(id) as Song, uses }))
    .filter((x) => x.song)
    .sort((a, b) => b.uses - a.uses || a.song.title.localeCompare(b.song.title)).slice(0, 5);
  const bandById = new Map(params.bandScales.map((b) => [b.id, b]));
  const personCalls = new Map<string, number>();
  for (const scale of inMonth) {
    const band = scale.bandScaleId ? bandById.get(scale.bandScaleId) : undefined;
    const members = band?.assignments?.length ? band.assignments.map((a) => a.userId)
      : (scale.eventAssignments || []).filter((a) => a.active !== false).map((a) => a.userId);
    for (const uid of new Set(members)) personCalls.set(uid, (personCalls.get(uid) || 0) + 1);
  }
  const userById = new Map(params.users.map((u) => [u.uid, u]));
  const topPeople = [...personCalls.entries()]
    .map(([uid, calls]) => ({ user: userById.get(uid) as UserProfile, calls }))
    .filter((x) => x.user)
    .sort((a, b) => b.calls - a.calls).slice(0, 5);
  const customs: string[] = [];
  const sundayFormation = mostUsedSundayFormation(params);
  if (sundayFormation) {
    customs.push(`Formação de domingo mais usada: ${sundayFormation.formation.name} (${sundayFormation.useCount} culto(s))`);
  }
  const sundayTimes = scoped.filter((s) => s.time
    && new Date(`${s.date}T12:00:00Z`).getUTCDay() === 0).map((s) => s.time as string);
  if (sundayTimes.length) {
    const counts = new Map<string, number>();
    sundayTimes.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
    const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    customs.push(`Horário costumeiro de domingo: ${usual[0]}`);
  }
  const withRehearsal = scoped.filter((s) => s.rehearsalDate).length;
  if (withRehearsal) customs.push(`Ensaio marcado em ${withRehearsal} escala(s) do histórico`);
  const keyCounts = new Map<string, number>();
  for (const { song, uses } of topSongs) {
    const key = song.selectedKey || song.key;
    if (key) keyCounts.set(key, (keyCounts.get(key) || 0) + uses);
  }
  const topKey = [...keyCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topKey) customs.push(`Tom mais cantado no mês: ${topKey[0]}`);
  for (const approved of params.approvedCustoms || []) {
    const clean = approved.trim().slice(0, 200);
    if (clean && !customs.some((c) => normalizeText(c) === normalizeText(clean))) {
      customs.push(`Aprovado pela equipe: ${clean}`);
    }
  }
  const lines = [
    `Relatório do ministro — ${params.organizationName || 'nossa igreja'} · ${monthLabel}`,
    `Cultos/escalas no mês: ${inMonth.length} (${inMonth.filter((s) => s.status === 'published').length} publicada(s))`,
    topSongs.length
      ? `Mais cantadas: ${topSongs.map((x) => `${x.song.title} (${x.uses}x, tom ${x.song.selectedKey || x.song.key || '—'})`).join('; ')}`
      : 'Mais cantadas: ainda sem histórico neste mês',
    topPeople.length
      ? `Quem mais serviu: ${topPeople.map((x) => `${x.user.displayName || 'Integrante'} (${x.calls}x)`).join('; ')}`
      : 'Quem mais serviu: ainda sem histórico neste mês',
    customs.length ? `Costumes da casa: ${customs.join(' · ')}` : '',
  ].filter(Boolean);
  return {
    monthLabel, celebrations: inMonth.length,
    published: inMonth.filter((s) => s.status === 'published').length,
    drafts: inMonth.filter((s) => s.status === 'draft').length,
    topSongs, topPeople, customs, shareText: lines.join('\n'),
  };
}

/* ---------------- Onboarding que cria junto ---------------- */

export interface OnboardingState {
  needsFormation: boolean; needsSongs: boolean; needsFirstScale: boolean;
  suggestedFormationName: string; starterSongTitles: string[];
}
export const STARTER_SONG_TITLES = [
  'Grandes Coisas', 'Teu Amor Não Falha', 'Vem Espírito Santo',
  'Santo Espírito', 'Agnus Dei', 'Oceanos',
];
export function onboardingState(params: {
  organizationId: string; formations: FixedBandScale[]; scales: Scale[]; songs: Song[];
}): OnboardingState {
  const scoped = scopedScales(params.scales, params.organizationId);
  const ownSongs = params.songs.filter((s) => s.status !== 'inactive'
    && (!s.organizationId || s.organizationId === params.organizationId));
  const existingTitles = new Set(ownSongs.map((s) => normalizeText(s.title)));
  return {
    needsFormation: params.formations.length === 0,
    needsSongs: ownSongs.length < 3,
    needsFirstScale: scoped.length === 0,
    suggestedFormationName: 'Equipe de domingo',
    starterSongTitles: STARTER_SONG_TITLES.filter((t) => !existingTitles.has(normalizeText(t))),
  };
}
