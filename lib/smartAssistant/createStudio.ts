import type {
  BandMember,
  BandScale,
  FixedBandScale,
  Instrument,
  Scale,
  Song,
  UserProfile,
} from '../../types';
import {
  composeSpecialtyCatalog,
  type SpecialtyOption,
} from '../../utils/specialtyCatalog';

/**
 * Assistente de criação (beta.5) — lógica pura e determinística, custo zero.
 *
 * Regra central de Daniel: ao pedir pessoa + função, pesquisar PRIMEIRO as
 * escalas fixas. Se a pessoa já está numa fixa naquela função, mostrar a
 * formação completa e oferecer usá-la. Se não está, perguntar o caminho
 * (fixa nova aproveitando a formação de domingo mais usada / fixa do zero /
 * só este culto) — nunca assumir.
 *
 * Segurança: nada grava sem prévia + confirmação (token do plano), publicar
 * nunca é efeito colateral (confirmação separada explícita), nenhuma escrita
 * fora da organização ativa e só dentro das permissões que a pessoa já tem.
 * Sem IA paga: NestAI continua adaptador nomeado e desligado (adapters.ts).
 */

export const normalizeText = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Aliases PT (e EN/ES básicos) de função → chave canônica da especialidade. */
export const ROLE_ALIASES: Array<{ key: string; phrases: string[] }> = [
  { key: 'voice.backing', phrases: ['backing vocal', 'back vocal', 'backing', 'segunda voz', 'bv'] },
  { key: 'role.minister', phrases: ['ministro de louvor', 'ministra de louvor', 'ministro', 'ministra', 'lider de louvor'] },
  { key: 'role.leader', phrases: ['lider'] },
  { key: 'voice.vocal', phrases: ['vocal', 'cantor', 'cantora', 'cantar', 'voz'] },
  { key: 'voice.soprano', phrases: ['soprano'] },
  { key: 'voice.alto', phrases: ['contralto'] },
  { key: 'voice.tenor', phrases: ['tenor'] },
  { key: 'instrument.drums', phrases: ['bateria', 'baterista', 'drums'] },
  { key: 'instrument.keyboard', phrases: ['teclado', 'tecladista', 'keys'] },
  { key: 'instrument.piano', phrases: ['piano', 'pianista'] },
  { key: 'instrument.guitar', phrases: ['guitarra', 'guitarrista'] },
  { key: 'instrument.acoustic', phrases: ['violao', 'violonista'] },
  { key: 'instrument.bass', phrases: ['contrabaixo', 'baixo', 'baixista'] },
  { key: 'instrument.percussion', phrases: ['percussao', 'percussionista'] },
  { key: 'instrument.player', phrases: ['instrumentista'] },
];

export interface RoleMention {
  key: string;
  phrase: string;
  index: number;
}

export function findRoleMentions(text: string): RoleMention[] {
  const normalized = ` ${normalizeText(text)} `;
  const mentions: RoleMention[] = [];
  const claimed: Array<[number, number]> = [];
  const sorted = ROLE_ALIASES.flatMap((role) =>
    role.phrases.map((phrase) => ({ key: role.key, phrase })))
    .sort((a, b) => b.phrase.length - a.phrase.length);
  for (const { key, phrase } of sorted) {
    const pattern = new RegExp(`(?<![a-z])${phrase.replace(/ /g, '\\s+')}(?![a-z])`, 'g');
    for (const match of normalized.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (claimed.some(([a, b]) => start < b && end > a)) continue;
      claimed.push([start, end]);
      mentions.push({ key, phrase, index: start });
    }
  }
  return mentions.sort((a, b) => a.index - b.index);
}

export function roleOptionForKey(
  instruments: Instrument[],
  key: string,
): SpecialtyOption | undefined {
  return composeSpecialtyCatalog(instruments).find((option) => option.key === key);
}

export function personHasSpecialty(
  person: UserProfile,
  option: SpecialtyOption,
): boolean {
  return (person.specialtyIds || []).some((id) => option.aliasIds.includes(id));
}

export interface ParsedAssignmentRequest {
  personName: string;
  roleKey: string;
}

export interface ParsedCreateScaleRequest {
  assignments: ParsedAssignmentRequest[];
  /** Data ISO YYYY-MM-DD quando a pessoa indicou (domingo, amanhã, 28/12…). */
  date?: string;
  time?: string;
  wantsScale: boolean;
  rawText: string;
}

const STOP_WORDS = new Set([
  'cria', 'criar', 'crie', 'monta', 'montar', 'monte', 'escala', 'culto',
  'domingo', 'sabado', 'quero', 'coloca', 'coloque', 'adiciona', 'adicione',
  'poe', 'por', 'com', 'para', 'pra', 'pro', 'na', 'no', 'de', 'da', 'do',
  'a', 'o', 'e', 'como', 'uma', 'um', 'nova', 'novo', 'fixa', 'equipe',
  'banda', 'louvor', 'hoje', 'amanha', 'semana', 'que', 'vem', 'me', 'ajuda',
  'preciso', 'faz', 'fazer', 'gera', 'gerar',
]);

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

export function parseCreateDate(text: string, now = new Date()): string | undefined {
  const normalized = normalizeText(text);
  const explicit = normalized.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (explicit) {
    const day = Number(explicit[1]);
    const month = Number(explicit[2]);
    let year = explicit[3] ? Number(explicit[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (!explicit[3] && candidate.getTime() < Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) {
      candidate.setUTCFullYear(year + 1);
    }
    if (candidate.getUTCDate() === day && candidate.getUTCMonth() === month - 1) {
      return isoDate(candidate);
    }
  }
  const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const addDays = (days: number) => {
    const next = new Date(base);
    next.setUTCDate(next.getUTCDate() + days);
    return isoDate(next);
  };
  if (/\bhoje\b/.test(normalized)) return addDays(0);
  if (/\bamanha\b/.test(normalized)) return addDays(1);
  const weekdays: Array<[RegExp, number]> = [
    [/\bdomingo\b/, 0], [/\bsegunda\b/, 1], [/\bterca\b/, 2],
    [/\bquarta\b/, 3], [/\bquinta\b/, 4], [/\bsexta\b/, 5], [/\bsabado\b/, 6],
  ];
  for (const [pattern, weekday] of weekdays) {
    if (pattern.test(normalized)) {
      let delta = (weekday - base.getUTCDay() + 7) % 7;
      if (delta === 0) delta = 7; // "domingo" falando no domingo = o próximo
      return addDays(delta);
    }
  }
  return undefined;
}

export function parseCreateTime(text: string): string | undefined {
  const match = normalizeText(text).match(/\b([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)\b/);
  if (!match) return undefined;
  const hour = match[1].padStart(2, '0');
  const minute = match[2] || match[3] || '00';
  return `${hour}:${minute}`;
}

/**
 * Extrai pessoa+função de frases como "monta a escala de domingo com a Maria
 * no vocal e o João na bateria" ou "coloca o Pedro no teclado". O nome é o
 * trecho de palavras imediatamente antes da função (sem palavras de comando).
 */
export function parseCreateScaleRequest(
  rawText: string,
  now = new Date(),
): ParsedCreateScaleRequest {
  const text = rawText.trim();
  const normalized = normalizeText(text);
  const wantsScale = /(escala|culto|fixa|equipe|banda|monta|cria|domingo|sabado)/.test(normalized);
  const mentions = findRoleMentions(text);
  const assignments: ParsedAssignmentRequest[] = [];
  // Trabalha sobre o texto normalizado com espaços preservados por palavra.
  const words = normalized.split(/\s+/).filter(Boolean);
  const roleWordIndexes = new Map<number, RoleMention>();
  let cursor = 0;
  const wordStarts: number[] = [];
  for (const word of words) {
    const at = normalized.indexOf(word, cursor);
    wordStarts.push(at);
    cursor = at + word.length;
  }
  for (const mention of mentions) {
    const wordIndex = wordStarts.findIndex((start, i) =>
      mention.index >= start && mention.index < start + words[i].length + 1);
    if (wordIndex >= 0 && !roleWordIndexes.has(wordIndex)) {
      roleWordIndexes.set(wordIndex, mention);
    }
  }
  const originalWords = text.split(/\s+/).filter(Boolean);
  for (const [wordIndex, mention] of [...roleWordIndexes.entries()].sort((a, b) => a[0] - b[0])) {
    const nameWords: string[] = [];
    for (let i = wordIndex - 1; i >= 0 && nameWords.length < 3; i -= 1) {
      const word = words[i].replace(/[^a-z]/g, '');
      if (!word || STOP_WORDS.has(word)) {
        if (nameWords.length) break;
        continue;
      }
      if (roleWordIndexes.has(i)) break;
      nameWords.unshift(originalWords[i]?.replace(/[,.;]/g, '') || word);
    }
    const personName = nameWords.join(' ').trim();
    if (personName && !assignments.some((item) =>
      normalizeText(item.personName) === normalizeText(personName)
      && item.roleKey === mention.key)) {
      assignments.push({ personName, roleKey: mention.key });
    }
  }
  return {
    assignments,
    date: parseCreateDate(text, now),
    time: parseCreateTime(text),
    wantsScale,
    rawText: text,
  };
}

export interface PersonMatch {
  person?: UserProfile;
  candidates: UserProfile[];
}

export function matchPersonByName(
  name: string,
  users: UserProfile[],
  organizationId: string,
): PersonMatch {
  const wanted = normalizeText(name);
  const wantedParts = wanted.split(/\s+/).filter(Boolean);
  const pool = users.filter((user) =>
    !user.organizationId || user.organizationId === organizationId);
  const exact = pool.filter((user) => normalizeText(user.displayName || '') === wanted);
  if (exact.length === 1) return { person: exact[0], candidates: exact };
  if (exact.length > 1) return { candidates: exact };
  const prefix = pool.filter((user) => {
    const full = normalizeText(user.displayName || '');
    return full.startsWith(`${wanted} `)
      || (wantedParts.length > 1 && wantedParts.every((part) => full.split(/\s+/).includes(part)));
  });
  if (prefix.length === 1) return { person: prefix[0], candidates: prefix };
  if (prefix.length > 1) return { candidates: prefix };
  const firstName = pool.filter((user) =>
    normalizeText(user.displayName || '').split(/\s+/)[0] === wantedParts[0]);
  if (firstName.length === 1) return { person: firstName[0], candidates: firstName };
  return { candidates: firstName };
}

export const assignmentSignature = (assignments: BandMember[] = []): string =>
  assignments
    .filter((item) => item.userId && item.instrumentId)
    .map((item) => `${item.userId}:${item.instrumentId}`)
    .sort()
    .join('|');

export interface FormationMatch {
  formation: FixedBandScale;
  /** Última data em que essa formação foi usada num culto (se houver). */
  lastUsedDate?: string;
  useCount: number;
}

/** Uso real: cultos cuja banda do evento tem a mesma assinatura da fixa. */
export function formationUsage(
  formation: FixedBandScale,
  scales: Scale[],
  bandScales: BandScale[],
): { lastUsedDate?: string; useCount: number; sundayCount: number } {
  const signature = assignmentSignature(formation.assignments);
  if (!signature) return { useCount: 0, sundayCount: 0 };
  const bandById = new Map(bandScales.map((band) => [band.id, band]));
  let useCount = 0;
  let sundayCount = 0;
  let lastUsedDate: string | undefined;
  for (const scale of scales) {
    const band = scale.bandScaleId ? bandById.get(scale.bandScaleId) : undefined;
    if (!band || assignmentSignature(band.assignments) !== signature) continue;
    useCount += 1;
    if (scale.date && new Date(`${scale.date}T12:00:00Z`).getUTCDay() === 0) sundayCount += 1;
    if (scale.date && (!lastUsedDate || scale.date > lastUsedDate)) lastUsedDate = scale.date;
  }
  return { lastUsedDate, useCount, sundayCount };
}

/**
 * REGRA CENTRAL: fixas onde a pessoa JÁ está na função pedida (com aliasIds),
 * ordenadas por uso recente.
 */
export function findFixedFormationsForPersonRole(params: {
  personUid: string;
  role: SpecialtyOption;
  formations: FixedBandScale[];
  scales: Scale[];
  bandScales: BandScale[];
}): FormationMatch[] {
  return params.formations
    .filter((formation) => formation.assignments.some((assignment) =>
      assignment.userId === params.personUid
      && params.role.aliasIds.includes(assignment.instrumentId)))
    .map((formation) => {
      const usage = formationUsage(formation, params.scales, params.bandScales);
      return { formation, lastUsedDate: usage.lastUsedDate, useCount: usage.useCount };
    })
    .sort((a, b) =>
      (b.lastUsedDate || '').localeCompare(a.lastUsedDate || '')
      || b.useCount - a.useCount
      || (b.formation.lastModifiedAt || b.formation.createdAt || '')
        .localeCompare(a.formation.lastModifiedAt || a.formation.createdAt || ''));
}

/** Formação mais usada no domingo (heurística proposta, nunca assumida). */
export function mostUsedSundayFormation(params: {
  formations: FixedBandScale[];
  scales: Scale[];
  bandScales: BandScale[];
}): FormationMatch | undefined {
  const ranked = params.formations
    .filter((formation) => formation.assignments.length > 0)
    .map((formation) => {
      const usage = formationUsage(formation, params.scales, params.bandScales);
      return { formation, ...usage };
    })
    .sort((a, b) =>
      b.sundayCount - a.sundayCount
      || b.useCount - a.useCount
      || (b.lastUsedDate || '').localeCompare(a.lastUsedDate || ''));
  const top = ranked[0];
  return top
    ? { formation: top.formation, lastUsedDate: top.lastUsedDate, useCount: top.useCount }
    : undefined;
}

export interface FormationProposal {
  assignments: BandMember[];
  /** Quem já ocupava a função na base (para perguntar trocar × adicionar). */
  occupants: BandMember[];
}

export function proposeFormationFromBase(params: {
  base: FixedBandScale;
  personUid: string;
  role: SpecialtyOption;
  mode: 'add' | 'swap';
}): FormationProposal {
  const occupants = params.base.assignments.filter((assignment) =>
    params.role.aliasIds.includes(assignment.instrumentId)
    && assignment.userId !== params.personUid);
  const kept = params.base.assignments.filter((assignment) =>
    assignment.userId !== params.personUid
    && !(params.mode === 'swap' && params.role.aliasIds.includes(assignment.instrumentId)));
  return {
    occupants,
    assignments: [...kept, { userId: params.personUid, instrumentId: params.role.id }],
  };
}

export function suggestFormationName(params: {
  personName: string;
  roleName: string;
  existingNames: string[];
}): string {
  const firstName = params.personName.trim().split(/\s+/)[0] || params.personName;
  const base = `Equipe ${firstName} — ${params.roleName}`;
  const taken = new Set(params.existingNames.map((name) => normalizeText(name)));
  if (!taken.has(normalizeText(base))) return base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base} ${suffix}`;
    if (!taken.has(normalizeText(candidate))) return candidate;
  }
  return `${base} ${Date.now()}`;
}

export interface ConflictWarning {
  kind: 'already_scheduled_same_day' | 'declined_same_day';
  scaleDate: string;
}

export function findPersonConflicts(params: {
  personUid: string;
  date?: string;
  scales: Scale[];
  bandScales: BandScale[];
  responsesByScaleId?: Record<string, Array<{ userId: string; status: string }>>;
}): ConflictWarning[] {
  if (!params.date) return [];
  const warnings: ConflictWarning[] = [];
  const bandById = new Map(params.bandScales.map((band) => [band.id, band]));
  for (const scale of params.scales) {
    if (scale.date !== params.date || scale.status === 'cancelled') continue;
    const band = scale.bandScaleId ? bandById.get(scale.bandScaleId) : undefined;
    const inBand = band?.assignments.some((a) => a.userId === params.personUid)
      || scale.eventAssignments?.some((a) => a.userId === params.personUid);
    if (inBand) warnings.push({ kind: 'already_scheduled_same_day', scaleDate: scale.date });
    const declined = (params.responsesByScaleId?.[scale.id] || [])
      .some((r) => r.userId === params.personUid && r.status === 'declined');
    if (declined) warnings.push({ kind: 'declined_same_day', scaleDate: scale.date });
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* Dicas de músicas pelo histórico real (nunca inventa tema/energia)   */
/* ------------------------------------------------------------------ */

export type SongTipKind = 'most_used' | 'forgotten' | 'fresh' | 'overused_swap';

export interface SongTip {
  kind: SongTipKind;
  song: Song;
  useCount: number;
  lastUsedDate?: string;
  weeksSinceUse?: number;
  /** Para repetição excessiva: troca sugerida no mesmo tom. */
  swapSong?: Song;
}

export function buildSongTips(params: {
  songs: Song[];
  scales: Scale[];
  now?: Date;
  limitPerKind?: number;
}): SongTip[] {
  const now = params.now || new Date();
  const limit = params.limitPerKind || 4;
  const active = params.songs.filter((song) => song.status !== 'inactive');
  const usage = new Map<string, { count: number; last?: string; recentCount: number }>();
  const sortedScales = [...params.scales]
    .filter((scale) => scale.date && scale.status !== 'cancelled')
    .sort((a, b) => b.date.localeCompare(a.date));
  const recentScales = sortedScales.slice(0, 6);
  for (const scale of sortedScales) {
    for (const songId of new Set(scale.songIds || [])) {
      const entry = usage.get(songId) || { count: 0, recentCount: 0 };
      entry.count += 1;
      if (!entry.last || scale.date > entry.last) entry.last = scale.date;
      if (recentScales.includes(scale)) entry.recentCount += 1;
      usage.set(songId, entry);
    }
  }
  const weeksSince = (date?: string): number | undefined => {
    if (!date) return undefined;
    const diff = now.getTime() - new Date(`${date}T12:00:00Z`).getTime();
    return Math.max(0, Math.floor(diff / (7 * 24 * 60 * 60 * 1000)));
  };
  const tips: SongTip[] = [];
  const byUse = [...active]
    .map((song) => ({ song, ...(usage.get(song.id) || { count: 0, recentCount: 0 }) }))
    .sort((a, b) => b.count - a.count);

  for (const item of byUse.filter((entry) => entry.count >= 2).slice(0, limit)) {
    tips.push({ kind: 'most_used', song: item.song, useCount: item.count, lastUsedDate: item.last });
  }
  const forgotten = byUse
    .filter((entry) => entry.count >= 1 && (weeksSince(entry.last) ?? 0) >= 6)
    .sort((a, b) => (weeksSince(b.last) || 0) - (weeksSince(a.last) || 0))
    .slice(0, limit);
  for (const item of forgotten) {
    tips.push({
      kind: 'forgotten', song: item.song, useCount: item.count,
      lastUsedDate: item.last, weeksSinceUse: weeksSince(item.last),
    });
  }
  const fresh = [...active]
    .filter((song) => {
      const created = song.createdAt ? new Date(song.createdAt).getTime() : 0;
      const ageDays = (now.getTime() - created) / (24 * 60 * 60 * 1000);
      return created > 0 && ageDays <= 45 && (usage.get(song.id)?.count || 0) <= 1;
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
  for (const song of fresh) {
    tips.push({ kind: 'fresh', song, useCount: usage.get(song.id)?.count || 0 });
  }
  const overused = byUse.filter((entry) => entry.recentCount >= 4).slice(0, limit);
  for (const item of overused) {
    const key = normalizeText(item.song.selectedKey || item.song.key || '');
    const swap = byUse.find((entry) =>
      entry.song.id !== item.song.id
      && key
      && normalizeText(entry.song.selectedKey || entry.song.key || '') === key
      && entry.recentCount === 0);
    tips.push({
      kind: 'overused_swap', song: item.song, useCount: item.count,
      lastUsedDate: item.last, swapSong: swap?.song,
    });
  }
  return tips;
}

export function songsByKeyOrTag(params: {
  songs: Song[];
  key?: string;
  tagId?: string;
}): Song[] {
  return params.songs.filter((song) => {
    if (song.status === 'inactive') return false;
    if (params.key && normalizeText(song.selectedKey || song.key || '') !== normalizeText(params.key)) return false;
    if (params.tagId && !(song.tagIds || []).includes(params.tagId)) return false;
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Adicionar música / letra / cifra                                    */
/* ------------------------------------------------------------------ */

export interface SongDraft {
  title: string;
  artist: string;
  key: string;
  chords: string;
  lyrics: string;
}

const KEY_PATTERN = /^[A-G](?:#|b)?(?:m|maj|min)?$/;

export function organizeChordText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

const looksLikeChordLine = (line: string): boolean => {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  const chordTokens = tokens.filter((token) =>
    /^[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G](?:#|b)?)?$/.test(token)
    || /^\[[A-G][^\]]*\]$/.test(token));
  return chordTokens.length >= Math.max(1, Math.ceil(tokens.length / 2));
};

/**
 * Organiza o que a pessoa colou/ditou: "Título: X / Tom: G / cifra…".
 * Sem título explícito, a primeira linha curta vira título. Nada é inventado:
 * tom só entra se a pessoa escreveu ou se já é o tom que a equipe usa.
 */
export function parseSongDraft(rawText: string, teamKeyForTitle?: string): SongDraft {
  const text = organizeChordText(rawText);
  const lines = text.split('\n');
  let title = '';
  let artist = '';
  let key = '';
  const body: string[] = [];
  for (const line of lines) {
    const titleMatch = line.match(/^\s*(?:t[ií]tulo|musica|música|title|cancion|canción)\s*[:\-]\s*(.+)$/i);
    const artistMatch = line.match(/^\s*(?:artista|autor|artist)\s*[:\-]\s*(.+)$/i);
    const keyMatch = line.match(/^\s*(?:tom|key|tono)\s*[:\-]?\s*([A-G](?:#|b)?m?)\b/i);
    if (titleMatch && !title) { title = titleMatch[1].trim(); continue; }
    if (artistMatch && !artist) { artist = artistMatch[1].trim(); continue; }
    if (keyMatch && !key && KEY_PATTERN.test(keyMatch[1])) { key = keyMatch[1]; continue; }
    body.push(line);
  }
  const firstContent = body.findIndex((line) => line.trim());
  if (!title && firstContent >= 0) {
    const candidate = body[firstContent].trim();
    if (candidate.length <= 80 && !looksLikeChordLine(candidate)) {
      title = candidate.replace(/\s*[-–]\s*(.+)$/, (whole, rest: string) => {
        if (!artist && rest.length <= 60) artist = rest.trim();
        return '';
      }).trim();
      body.splice(firstContent, 1);
    }
  }
  const content = organizeChordText(body.join('\n'));
  const hasChords = content.split('\n').some((line) => looksLikeChordLine(line))
    || (content.match(/\[[A-G][^\]]*\]/g)?.length || 0) >= 2;
  return {
    title,
    artist,
    key: key || teamKeyForTitle || '',
    chords: hasChords ? content : '',
    lyrics: hasChords ? '' : content,
  };
}

/**
 * Reconhece texto colado que parece cifra/letra de música (intenção de criar
 * música), sem processar nada: só decide se vale perguntar para a pessoa.
 */
export function looksLikeChordSheet(rawText: string): boolean {
  const text = organizeChordText(rawText || '');
  if (text.length < 60) return false;
  const lines = text.split('\n').filter((line) => line.trim());
  if (lines.length < 4) return false;
  const chordLines = lines.filter((line) => looksLikeChordLine(line)).length;
  const bracketChords = text.match(/\[[A-G][^\]]*\]/g)?.length || 0;
  const sectionMarks = lines.filter((line) =>
    /^\s*(\[)?(intro|verso|refr[aã]o|coro|ponte|bridge|chorus|verse|pr[eé][- ]?refr[aã]o)\b/i.test(line)).length;
  return chordLines >= 2 || bracketChords >= 4 || (chordLines >= 1 && sectionMarks >= 1);
}

export interface PastedSongIntent {
  draft: SongDraft;
  /** Músicas já existentes com o mesmo título/artista (oferecer atualizar). */
  existing: Song[];
}

/** Intenção de música a partir de texto colado, com contexto do repertório. */
export function detectPastedSongIntent(rawText: string, songs: Song[]): PastedSongIntent | null {
  if (!looksLikeChordSheet(rawText)) return null;
  const draft = parseSongDraft(rawText);
  const withTeamKey = draft.key ? draft : { ...draft, key: teamKeyForTitle(draft.title, songs) || '' };
  return { draft: withTeamKey, existing: findDuplicateSongs(withTeamKey, songs) };
}

export function findDuplicateSongs(draft: SongDraft, songs: Song[]): Song[] {
  const wantedTitle = normalizeText(draft.title);
  if (!wantedTitle) return [];
  return songs.filter((song) => {
    if (normalizeText(song.title) !== wantedTitle) return false;
    if (!draft.artist || !song.artist) return true;
    return normalizeText(song.artist) === normalizeText(draft.artist);
  });
}

/** Tom que a equipe já usa para uma música de mesmo título (se existir). */
export function teamKeyForTitle(title: string, songs: Song[]): string | undefined {
  const match = songs.find((song) => normalizeText(song.title) === normalizeText(title));
  return match?.selectedKey || match?.key || undefined;
}

/* ------------------------------------------------------------------ */
/* Plano de criação + execução segura                                  */
/* ------------------------------------------------------------------ */

export type CreateFormationSource =
  | { kind: 'existing_fixed'; formationId: string; formationName: string }
  | { kind: 'new_fixed'; formationName: string }
  | { kind: 'event_only' };

export interface CreateScalePlan {
  organizationId: string;
  source: CreateFormationSource;
  assignments: BandMember[];
  /** null = salvar só a formação fixa, sem culto (ex.: faltou música). */
  event: {
    date: string;
    time?: string;
    eventTypeId: string;
    locationId: string;
    eventNameId?: string | null;
    songIds: string[];
  } | null;
  /** Marcar especialidade de quem ainda não tem (só com permissão). */
  markSpecialtyFor: Array<{ userId: string; instrumentId: string }>;
  confirmationToken: string;
}

export function buildCreateScalePlan(
  plan: Omit<CreateScalePlan, 'confirmationToken'>,
): CreateScalePlan {
  const token = [
    plan.organizationId,
    plan.source.kind,
    plan.source.kind === 'existing_fixed' ? plan.source.formationId : '',
    plan.source.kind === 'new_fixed' ? plan.source.formationName : '',
    assignmentSignature(plan.assignments),
    plan.event ? `${plan.event.date}|${plan.event.time || ''}|${plan.event.eventTypeId}|${plan.event.locationId}|${plan.event.songIds.join(',')}` : 'no-event',
    plan.markSpecialtyFor.map((item) => `${item.userId}:${item.instrumentId}`).sort().join('|'),
  ].join('::');
  return { ...plan, confirmationToken: token };
}

export interface CreateScaleActions {
  createFixedFormation: (name: string, assignments: BandMember[]) => Promise<string>;
  listFixedFormations: () => Promise<FixedBandScale[]>;
  createBandSnapshot: (input: {
    assignments: BandMember[];
    date?: string;
    time?: string;
    eventTypeId?: string;
    locationId?: string;
    eventNameId?: string | null;
  }) => Promise<string>;
  createScaleDraft: (input: {
    date: string;
    time?: string;
    eventTypeId: string;
    locationId: string;
    eventNameId?: string | null;
    songIds: string[];
    bandScaleId: string;
  }) => Promise<string>;
  linkScales: (scaleId: string, bandScaleId: string) => Promise<void>;
  getScale: (scaleId: string) => Promise<Scale | null>;
  getBandScale: (bandScaleId: string) => Promise<BandScale | null>;
  updateUserSpecialties?: (uid: string, specialtyIds: string[]) => Promise<void>;
  listUsers?: () => Promise<UserProfile[]>;
}

export interface CreateScaleResult {
  ok: boolean;
  verified: boolean;
  fixedFormationId?: string;
  bandScaleId?: string;
  scaleId?: string;
  errorCode?: string;
}

/**
 * Executa o plano confirmado: fixa nova (se escolhida) → snapshot da banda do
 * culto → rascunho da escala → vínculo → relê e verifica. Publicar NUNCA
 * acontece aqui. `alreadyCreated` torna a repetição idempotente no cliente.
 */
export async function executeCreateScalePlan(params: {
  plan: CreateScalePlan;
  confirmationToken: string;
  organizationId: string;
  canManageScales: boolean;
  canManageMembers: boolean;
  users: UserProfile[];
  actions: CreateScaleActions;
  alreadyCreated?: { fixedFormationId?: string; bandScaleId?: string; scaleId?: string };
}): Promise<CreateScaleResult> {
  const { plan, actions } = params;
  if (params.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, errorCode: 'confirmation_required' };
  }
  if (plan.organizationId !== params.organizationId) {
    return { ok: false, verified: false, errorCode: 'organization_mismatch' };
  }
  if (!params.canManageScales) {
    return { ok: false, verified: false, errorCode: 'permission_missing' };
  }
  if (plan.assignments.length === 0) {
    return { ok: false, verified: false, errorCode: 'empty_formation' };
  }
  if (plan.event && plan.event.songIds.length === 0) {
    return { ok: false, verified: false, errorCode: 'needs_song' };
  }
  if (!plan.event && plan.source.kind !== 'new_fixed') {
    return { ok: false, verified: false, errorCode: 'needs_song' };
  }
  const created = { ...(params.alreadyCreated || {}) };
  try {
    if (plan.markSpecialtyFor.length && params.canManageMembers
      && actions.updateUserSpecialties) {
      for (const item of plan.markSpecialtyFor) {
        const person = params.users.find((user) => user.uid === item.userId);
        if (!person) continue;
        const next = Array.from(new Set([...(person.specialtyIds || []), item.instrumentId]));
        await actions.updateUserSpecialties(item.userId, next);
      }
    }
    if (plan.source.kind === 'new_fixed' && !created.fixedFormationId) {
      const existing = await actions.listFixedFormations();
      const sameName = existing.find((formation) =>
        normalizeText(formation.name) === normalizeText(plan.source.kind === 'new_fixed' ? plan.source.formationName : ''));
      created.fixedFormationId = sameName
        ? sameName.id
        : await actions.createFixedFormation(plan.source.formationName, plan.assignments);
    }
    if (plan.event) {
      if (!created.bandScaleId) {
        created.bandScaleId = await actions.createBandSnapshot({
          assignments: plan.assignments,
          date: plan.event.date,
          time: plan.event.time,
          eventTypeId: plan.event.eventTypeId,
          locationId: plan.event.locationId,
          eventNameId: plan.event.eventNameId ?? null,
        });
      }
      if (!created.scaleId) {
        created.scaleId = await actions.createScaleDraft({
          date: plan.event.date,
          time: plan.event.time,
          eventTypeId: plan.event.eventTypeId,
          locationId: plan.event.locationId,
          eventNameId: plan.event.eventNameId ?? null,
          songIds: plan.event.songIds,
          bandScaleId: created.bandScaleId,
        });
        await actions.linkScales(created.scaleId, created.bandScaleId);
      }
    }
    // Verificação relendo o que foi gravado.
    let verified = true;
    if (created.fixedFormationId) {
      const formations = await actions.listFixedFormations();
      verified = verified && formations.some((formation) =>
        formation.id === created.fixedFormationId
        && assignmentSignature(formation.assignments) === assignmentSignature(plan.assignments));
    }
    if (created.scaleId && created.bandScaleId) {
      const [scale, band] = await Promise.all([
        actions.getScale(created.scaleId),
        actions.getBandScale(created.bandScaleId),
      ]);
      verified = verified && !!scale && scale.status !== 'published'
        && scale.bandScaleId === created.bandScaleId
        && !!band && assignmentSignature(band.assignments) === assignmentSignature(plan.assignments);
    }
    return { ok: verified, verified, ...created, errorCode: verified ? undefined : 'verification_failed' };
  } catch {
    return { ok: false, verified: false, ...created, errorCode: 'action_failed' };
  }
}

/** Publicar é confirmação separada e explícita — nunca efeito colateral. */
export async function executePublishCreatedScale(params: {
  scaleId: string;
  bandScaleId: string;
  explicitPublishConfirmation: boolean;
  publish: (scaleId: string, bandScaleId: string) => Promise<void>;
  getScale: (scaleId: string) => Promise<Scale | null>;
}): Promise<{ ok: boolean; verified: boolean; errorCode?: string }> {
  if (!params.explicitPublishConfirmation) {
    return { ok: false, verified: false, errorCode: 'confirmation_required' };
  }
  try {
    await params.publish(params.scaleId, params.bandScaleId);
    const scale = await params.getScale(params.scaleId);
    const verified = scale?.status === 'published';
    return { ok: verified, verified, errorCode: verified ? undefined : 'verification_failed' };
  } catch {
    return { ok: false, verified: false, errorCode: 'action_failed' };
  }
}
