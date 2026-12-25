import type { BandMember, BandScale, Scale, Song } from '../../types';
import {
  analyzeChordDocumentKeyCandidates,
  isValidKey,
  normalizeKey,
  resolveChordContentSourceKey,
  validateChordContentKeyConsistency,
  type ChordContentKeyConsistencyResult,
} from '../../utils/chordEngine';
import { buildPerformanceSongKeyPatch } from '../../utils/performanceSongKey';
import { getEffectiveKey } from '../../utils/scaleSongSettings';

/**
 * Fatia pura do assistente inteligente: repertório e “só neste culto”.
 *
 * Limites desta fatia (rascunho local, custo zero):
 * - nenhum WhatsApp, nenhuma IA paga e nenhum serviço novo;
 * - o assistente continua desligado por padrão: este módulo não se ativa,
 *   não lê Firestore e não grava nada sozinho — quem chama decide a rota,
 *   busca os dados já escopados pela organização e injeta os callbacks;
 * - nenhuma gravação sem o token exato do plano que foi mostrado na prévia;
 * - permissões são as já existentes da pessoa (manageSongs/manageChords
 *   para repertório, manageScales para o evento); o assistente nunca é
 *   superusuário e os serviços reais devem revalidar organização e RBAC;
 * - textos de UI ficam fora daqui (só códigos estáveis), para a camada de
 *   apresentação traduzir via i18n sem duplicar regra de negócio.
 */

export interface SongAndEventAssistantContext {
  organizationId: string;
  actorUid: string;
  permissions: {
    /** Espelha AppPermissions.manageSongs (canManageRepertoire). */
    manageSongs?: boolean;
    /** Espelha AppPermissions.manageChords (canManageChords). */
    manageChords?: boolean;
    /** Espelha AppPermissions.manageScales (canManageScales). */
    manageScales?: boolean;
  };
}

const hasSongWritePermission = (context: SongAndEventAssistantContext): boolean =>
  !!(context.permissions.manageSongs || context.permissions.manageChords);

const hasScaleWritePermission = (context: SongAndEventAssistantContext): boolean =>
  !!context.permissions.manageScales;

/** Hash estável e pequeno só para amarrar o token ao conteúdo do plano. */
const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
};

const fingerprint = (value: unknown): string => {
  const text = stableStringify(value);
  let hashA = 0x811c9dc5;
  let hashB = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 0x01000193) >>> 0;
    hashB = Math.imul(hashB ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return `${hashA.toString(16).padStart(8, '0')}${hashB.toString(16).padStart(8, '0')}`;
};

/* ------------------------------------------------------------------ */
/* Busca e diagnóstico de música no repertório da organização          */
/* ------------------------------------------------------------------ */

/** Normaliza acentos/caixa/espaços para busca determinística, sem IA. */
export function normalizeAssistantSearchText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export interface SongSearchCandidate {
  song: Song;
  matchedOn: Array<'title' | 'artist'>;
  score: number;
}

/**
 * Busca somente no repertório da organização ativa. Música de outra
 * organização nunca entra no resultado, mesmo com título idêntico.
 * Todos os termos da consulta precisam aparecer em título e/ou artista.
 */
export function searchOrganizationSongs(params: {
  organizationId: string;
  query: string;
  songs: Song[];
  limit?: number;
}): SongSearchCandidate[] {
  const query = normalizeAssistantSearchText(params.query);
  if (!params.organizationId || !query) return [];
  const terms = query.split(' ');
  const limit = Math.max(1, Math.min(params.limit ?? 10, 50));

  return params.songs
    .filter((song) => song.organizationId === params.organizationId)
    .map((song): SongSearchCandidate | null => {
      const title = normalizeAssistantSearchText(song.title || '');
      const artist = normalizeAssistantSearchText(song.artist || '');
      const haystack = `${title} ${artist}`.trim();
      if (!terms.every((term) => haystack.includes(term))) return null;

      const matchedOn: SongSearchCandidate['matchedOn'] = [];
      if (terms.some((term) => title.includes(term))) matchedOn.push('title');
      if (terms.some((term) => artist.includes(term))) matchedOn.push('artist');

      let score = 0;
      if (title === query) score += 100;
      else if (title.startsWith(query)) score += 60;
      else if (title.includes(query)) score += 40;
      if (artist === query) score += 30;
      else if (artist.includes(query)) score += 15;
      score += terms.filter((term) => title.includes(term)).length * 5;
      score += terms.filter((term) => artist.includes(term)).length * 2;
      return { song, matchedOn, score };
    })
    .filter((candidate): candidate is SongSearchCandidate => candidate !== null)
    .sort((a, b) => b.score - a.score
      || normalizeAssistantSearchText(a.song.title).localeCompare(normalizeAssistantSearchText(b.song.title))
      || a.song.id.localeCompare(b.song.id))
    .slice(0, limit);
}

export type SongDiagnosisIssueCode =
  | 'organization_mismatch'
  | 'missing_chords'
  | 'missing_lyrics'
  | 'missing_key'
  | 'invalid_key'
  | 'key_chords_mismatch'
  | 'chord_key_review_required';

export interface SongDiagnosis {
  songId: string;
  organizationId: string;
  /** Tom exibido/efetivo hoje (selectedKey → key → originalKey). */
  effectiveKey: string;
  /** Tom do conteúdo da cifra usado como origem segura de transposição. */
  chordSourceKey: string;
  hasChords: boolean;
  hasLyrics: boolean;
  issues: SongDiagnosisIssueCode[];
  /** Resultado bruto do chordEngine quando há cifra e tom válido. */
  keyConsistency?: ChordContentKeyConsistencyResult;
  /** true somente sem nenhum problema diagnosticado. */
  healthy: boolean;
}

/**
 * Diagnóstico honesto e somente leitura. Divergência tom×acordes só é
 * afirmada quando o chordEngine classifica MISMATCH forte; INDETERMINATE
 * (harmonia cromática, poucos acordes) não vira acusação falsa.
 */
export function diagnoseOrganizationSong(params: {
  organizationId: string;
  song: Song;
}): SongDiagnosis {
  const { organizationId, song } = params;
  const issues: SongDiagnosisIssueCode[] = [];
  if (!organizationId || song.organizationId !== organizationId) {
    issues.push('organization_mismatch');
  }

  const chords = song.chords || '';
  const chordTokenCount = analyzeChordDocumentKeyCandidates(chords)
    .candidates[0]?.evidence.totalChordTokens ?? 0;
  const hasChords = chords.trim().length > 0 && chordTokenCount > 0;
  if (!hasChords) issues.push('missing_chords');

  const hasLyrics = !!(song.lyrics || '').trim();
  if (!hasLyrics) issues.push('missing_lyrics');

  const effectiveKey = normalizeKey(getEffectiveKey(song) || '');
  const source = resolveChordContentSourceKey(song.metadata);
  const chordSourceKey = normalizeKey(source?.key || effectiveKey);

  if (!effectiveKey && !chordSourceKey) issues.push('missing_key');
  else if (!isValidKey(chordSourceKey)) issues.push('invalid_key');

  let keyConsistency: ChordContentKeyConsistencyResult | undefined;
  if (hasChords && isValidKey(chordSourceKey)) {
    keyConsistency = validateChordContentKeyConsistency(chords, chordSourceKey);
    if (keyConsistency.status === 'MISMATCH') issues.push('key_chords_mismatch');
    // shapeKey sem confirmação de normalização (capo) exige revisão humana
    // antes de qualquer gravação, como já impõe buildPerformanceSongKeyPatch.
    if (source?.source === 'shapeKey') issues.push('chord_key_review_required');
  }

  return {
    songId: song.id,
    organizationId: song.organizationId,
    effectiveKey,
    chordSourceKey,
    hasChords,
    hasLyrics,
    issues,
    keyConsistency,
    healthy: issues.length === 0,
  };
}

/* ------------------------------------------------------------------ */
/* Prévia e plano de transposição no repertório                        */
/* ------------------------------------------------------------------ */

export type SongTranspositionErrorCode =
  | 'organization_mismatch'
  | 'permission_missing'
  | 'missing_source_key'
  | 'invalid_source_key'
  | 'invalid_target_key'
  | 'chord_key_review_required'
  | 'invalid_transposition'
  | 'confirmation_required'
  | 'stale_plan'
  | 'verification_failed'
  | 'action_failed';

export type SongTranspositionPreview =
  | {
      ok: true;
      diagnosis: SongDiagnosis;
      sourceKey: string;
      targetKey: string;
      /** Patch exato que seria gravado no repertório após confirmação. */
      patch: Partial<Song>;
      /** Cópia para prévia; a música original nunca é mutada. */
      previewSong: Song;
    }
  | {
      ok: false;
      diagnosis: SongDiagnosis;
      errorCode: SongTranspositionErrorCode;
    };

/**
 * Prévia sem gravar. Reusa buildPerformanceSongKeyPatch (a mesma rota
 * segura do repertório): se ela exigir revisão — divergência forte
 * tom×acordes ou shapeKey/capo não confirmado — devolvemos o erro
 * honesto em vez de inventar uma transposição “mais ou menos”.
 */
export function previewSongTransposition(params: {
  organizationId: string;
  song: Song;
  targetKey: string;
}): SongTranspositionPreview {
  const diagnosis = diagnoseOrganizationSong(params);
  if (diagnosis.issues.includes('organization_mismatch')) {
    return { ok: false, diagnosis, errorCode: 'organization_mismatch' };
  }

  const targetKey = normalizeKey((params.targetKey || '').trim());
  if (!targetKey || !isValidKey(targetKey)) {
    return { ok: false, diagnosis, errorCode: 'invalid_target_key' };
  }
  if (!diagnosis.chordSourceKey) {
    return { ok: false, diagnosis, errorCode: 'missing_source_key' };
  }
  if (!isValidKey(diagnosis.chordSourceKey)) {
    return { ok: false, diagnosis, errorCode: 'invalid_source_key' };
  }

  try {
    const patch = buildPerformanceSongKeyPatch(params.song, targetKey);
    const safePatch: Partial<Song> = {
      ...patch,
      metadata: patch.metadata ? { ...patch.metadata } : patch.metadata,
    };
    return {
      ok: true,
      diagnosis,
      sourceKey: diagnosis.chordSourceKey,
      targetKey,
      patch: safePatch,
      previewSong: { ...params.song, ...safePatch },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'CHORD_KEY_REVIEW_REQUIRED') {
      return { ok: false, diagnosis, errorCode: 'chord_key_review_required' };
    }
    if (message === 'INVALID_CHORD_KEY') {
      return { ok: false, diagnosis, errorCode: 'invalid_source_key' };
    }
    return { ok: false, diagnosis, errorCode: 'invalid_transposition' };
  }
}

export interface SongTranspositionPlan {
  kind: 'song_repertoire_transposition';
  organizationId: string;
  songId: string;
  songTitle: string;
  songArtist: string;
  sourceKey: string;
  targetKey: string;
  patch: Partial<Song>;
  changes: Array<'set_repertoire_key' | 'transpose_repertoire_chords'>;
  /** Repertório aceita manageSongs OU manageChords, como a UI atual. */
  requiredPermission: 'manageSongs_or_manageChords';
  confirmationToken: string;
}

export type SongTranspositionPlanResult =
  | { ok: true; plan: SongTranspositionPlan; diagnosis: SongDiagnosis }
  | { ok: false; errorCode: SongTranspositionErrorCode; diagnosis: SongDiagnosis };

const songPlanToken = (plan: Omit<SongTranspositionPlan, 'confirmationToken'>): string =>
  `song-transposition:v1:${fingerprint(plan)}`;

export function buildSongTranspositionPlan(params: {
  context: SongAndEventAssistantContext;
  song: Song;
  targetKey: string;
}): SongTranspositionPlanResult {
  const preview = previewSongTransposition({
    organizationId: params.context.organizationId,
    song: params.song,
    targetKey: params.targetKey,
  });
  if (preview.ok === false) return { ok: false, errorCode: preview.errorCode, diagnosis: preview.diagnosis };
  if (!hasSongWritePermission(params.context)) {
    return { ok: false, errorCode: 'permission_missing', diagnosis: preview.diagnosis };
  }

  const changes: SongTranspositionPlan['changes'] = ['set_repertoire_key'];
  if (typeof preview.patch.chords === 'string') changes.push('transpose_repertoire_chords');

  const base: Omit<SongTranspositionPlan, 'confirmationToken'> = {
    kind: 'song_repertoire_transposition',
    organizationId: params.context.organizationId,
    songId: params.song.id,
    songTitle: params.song.title,
    songArtist: params.song.artist,
    sourceKey: preview.sourceKey,
    targetKey: preview.targetKey,
    patch: preview.patch,
    changes,
    requiredPermission: 'manageSongs_or_manageChords',
  };
  return {
    ok: true,
    diagnosis: preview.diagnosis,
    plan: { ...base, confirmationToken: songPlanToken(base) },
  };
}

export interface SongTranspositionActions {
  /** Callback real do repertório; deve revalidar organização/RBAC. */
  updateSong: (songId: string, patch: Partial<Song>) => Promise<void>;
  listSongs: () => Promise<Song[]>;
  /** Leitura direta preferida: evita listar todo o repertório só para conferir. */
  getSong?: (songId: string) => Promise<Song | null>;
}

export interface SongTranspositionExecutionResult {
  ok: boolean;
  verified: boolean;
  /** true se o callback de gravação chegou a ser chamado. */
  writeAttempted: boolean;
  errorCode?: SongTranspositionErrorCode;
}

/**
 * Executa somente com o token exato e somente se a música atual ainda
 * gera o mesmo plano (nada de gravar prévia velha sobre dado novo).
 * Depois grava via callback e verifica relendo o repertório.
 */
export async function executeSongTranspositionPlan(params: {
  context: SongAndEventAssistantContext;
  plan: SongTranspositionPlan;
  confirmationToken: string;
  /** Música relida no momento da confirmação, não a cópia da prévia. */
  song: Song;
  actions: SongTranspositionActions;
}): Promise<SongTranspositionExecutionResult> {
  const { context, plan, song, actions } = params;
  if (params.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'confirmation_required' };
  }
  if (plan.organizationId !== context.organizationId || song.id !== plan.songId) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'stale_plan' };
  }

  const fresh = buildSongTranspositionPlan({ context, song, targetKey: plan.targetKey });
  if (fresh.ok === false) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: fresh.errorCode };
  }
  if (fresh.plan.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'stale_plan' };
  }

  try {
    await actions.updateSong(plan.songId, {
      ...plan.patch,
      metadata: plan.patch.metadata ? { ...plan.patch.metadata } : plan.patch.metadata,
    });
  } catch {
    return { ok: false, verified: false, writeAttempted: true, errorCode: 'action_failed' };
  }

  // A gravação já foi confirmada pelo callback; a releitura pode enxergar
  // um snapshot ainda antigo em repertórios grandes. Conferimos direto no
  // documento (quando disponível) com poucas tentativas curtas, sem gravar
  // de novo e sem aceitar dado de outra organização.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const saved = actions.getSong
        ? await actions.getSong(plan.songId)
        : (await actions.listSongs()).find(
          (item) => item.id === plan.songId && item.organizationId === plan.organizationId,
        );
      const verified = !!saved
        && saved.organizationId === plan.organizationId
        && normalizeKey(saved.key || '') === plan.targetKey
        && normalizeKey(saved.selectedKey || '') === plan.targetKey
        && (typeof plan.patch.chords !== 'string' || saved.chords === plan.patch.chords)
        && (!plan.patch.metadata?.chordContentKey
          || saved.metadata?.chordContentKey === plan.patch.metadata.chordContentKey);
      if (verified) return { ok: true, verified: true, writeAttempted: true };
    } catch {
      // Tenta reler; se persistir, cai em verification_failed abaixo.
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return { ok: false, verified: false, writeAttempted: true, errorCode: 'verification_failed' };
}

/* ------------------------------------------------------------------ */
/* Escopo “só neste culto” (BandScale do evento, nunca a fixa)         */
/* ------------------------------------------------------------------ */

export type EventOnlyAssignmentErrorCode =
  | 'permission_missing'
  | 'organization_mismatch'
  | 'invalid_assignment'
  | 'scale_status_missing'
  | 'scale_published_requires_republish_flow'
  | 'scale_terminal'
  | 'band_scale_not_linked'
  | 'band_scale_not_found'
  | 'band_scale_linked_to_other_event'
  | 'already_assigned'
  | 'confirmation_required'
  | 'stale_plan'
  | 'verification_failed'
  | 'action_failed';

export interface EventOnlyAssignmentEligibility {
  eligible: boolean;
  reasons: EventOnlyAssignmentErrorCode[];
  bandScale?: BandScale;
}

/**
 * Elegibilidade do “só neste culto”.
 *
 * Por que published NÃO é seguro nesta fatia: ao publicar, a escala já
 * materializou eventAssignments (com revisão), presença/respostas e o
 * fluxo de aviso aos escalados a partir da banda daquele momento. Editar
 * direto o BandScale depois disso faria a banda divergir do que foi
 * publicado — a pessoa nova não entraria nas atribuições/respostas da
 * publicação e ninguém seria avisado pelo caminho certo. Mudança em
 * escala publicada precisa do fluxo de republicação/revisão existente,
 * não de um atalho do assistente. Por isso aqui só draft entra;
 * cancelled/completed são terminais e status ausente não é presumido.
 *
 * organizationId ausente em Scale/BandScale legados não é tratado como
 * divergência (os dados chegam escopados de quem chama), mas qualquer
 * organizationId presente e diferente da organização ativa recusa.
 */
export function assessEventOnlyAssignmentEligibility(params: {
  context: SongAndEventAssistantContext;
  scale: Scale;
  bandScales: BandScale[];
  userId: string;
  instrumentId: string;
}): EventOnlyAssignmentEligibility {
  const { context, scale, userId, instrumentId } = params;
  const reasons: EventOnlyAssignmentErrorCode[] = [];

  if (!hasScaleWritePermission(context)) reasons.push('permission_missing');
  if (!userId?.trim() || !instrumentId?.trim()) reasons.push('invalid_assignment');
  if (!context.organizationId
    || (scale.organizationId && scale.organizationId !== context.organizationId)) {
    reasons.push('organization_mismatch');
  }

  if (!scale.status) reasons.push('scale_status_missing');
  else if (scale.status === 'published') reasons.push('scale_published_requires_republish_flow');
  else if (scale.status === 'cancelled' || scale.status === 'completed') reasons.push('scale_terminal');

  let bandScale: BandScale | undefined;
  if (!scale.bandScaleId) {
    reasons.push('band_scale_not_linked');
  } else {
    bandScale = params.bandScales.find((item) => item.id === scale.bandScaleId);
    if (!bandScale) {
      reasons.push('band_scale_not_found');
    } else {
      if (bandScale.organizationId && bandScale.organizationId !== context.organizationId) {
        reasons.push('organization_mismatch');
      }
      if (bandScale.musicScaleId && bandScale.musicScaleId !== scale.id) {
        reasons.push('band_scale_linked_to_other_event');
      }
      if (bandScale.assignments.some(
        (assignment) => assignment.userId === userId && assignment.instrumentId === instrumentId,
      )) {
        reasons.push('already_assigned');
      }
    }
  }

  return {
    eligible: reasons.length === 0 && !!bandScale,
    reasons: Array.from(new Set(reasons)),
    bandScale,
  };
}

export interface EventOnlyAssignmentPlan {
  kind: 'event_only_assignment';
  scope: 'this_event_only';
  organizationId: string;
  scaleId: string;
  bandScaleId: string;
  userId: string;
  instrumentId: string;
  /** Atribuições exatas que seriam gravadas no BandScale do evento. */
  nextAssignments: BandMember[];
  requiredPermission: 'manageScales';
  confirmationToken: string;
}

export type EventOnlyAssignmentPlanResult =
  | { ok: true; plan: EventOnlyAssignmentPlan }
  | { ok: false; errorCode: EventOnlyAssignmentErrorCode; reasons: EventOnlyAssignmentErrorCode[] };

const eventPlanToken = (plan: Omit<EventOnlyAssignmentPlan, 'confirmationToken'>): string =>
  `event-only-assignment:v1:${fingerprint(plan)}`;

/**
 * Plano “só neste culto”: adiciona pessoa+instrumento somente ao
 * BandScale vinculado a esta Scale draft. Não toca FixedBandScale,
 * não marca especialidade e não altera cadastro — quem chama resolve
 * pessoa/instrumento dentro da organização antes de montar o plano.
 */
export function buildEventOnlyAssignmentPlan(params: {
  context: SongAndEventAssistantContext;
  scale: Scale;
  bandScales: BandScale[];
  userId: string;
  instrumentId: string;
}): EventOnlyAssignmentPlanResult {
  const eligibility = assessEventOnlyAssignmentEligibility(params);
  if (!eligibility.eligible || !eligibility.bandScale) {
    return {
      ok: false,
      errorCode: eligibility.reasons[0] ?? 'band_scale_not_found',
      reasons: eligibility.reasons,
    };
  }

  const base: Omit<EventOnlyAssignmentPlan, 'confirmationToken'> = {
    kind: 'event_only_assignment',
    scope: 'this_event_only',
    organizationId: params.context.organizationId,
    scaleId: params.scale.id,
    bandScaleId: eligibility.bandScale.id,
    userId: params.userId,
    instrumentId: params.instrumentId,
    nextAssignments: [
      ...eligibility.bandScale.assignments.map((assignment) => ({ ...assignment })),
      { userId: params.userId, instrumentId: params.instrumentId },
    ],
    requiredPermission: 'manageScales',
  };
  return { ok: true, plan: { ...base, confirmationToken: eventPlanToken(base) } };
}

export interface EventOnlyAssignmentActions {
  /** Callback real do BandScale do evento; deve revalidar organização/RBAC. */
  updateBandScaleAssignments: (bandScaleId: string, assignments: BandMember[]) => Promise<void>;
  listBandScales: () => Promise<BandScale[]>;
}

export interface EventOnlyAssignmentExecutionResult {
  ok: boolean;
  verified: boolean;
  writeAttempted: boolean;
  errorCode?: EventOnlyAssignmentErrorCode;
}

/**
 * Executa somente com token exato e com Scale/BandScale relidos ainda
 * elegíveis e gerando o mesmo plano (status, vínculo e atribuições
 * atuais conferidos de novo). Verifica relendo os BandScales.
 */
export async function executeEventOnlyAssignmentPlan(params: {
  context: SongAndEventAssistantContext;
  plan: EventOnlyAssignmentPlan;
  confirmationToken: string;
  /** Scale e BandScales relidos no momento da confirmação. */
  scale: Scale;
  bandScales: BandScale[];
  actions: EventOnlyAssignmentActions;
}): Promise<EventOnlyAssignmentExecutionResult> {
  const { context, plan, scale, bandScales, actions } = params;
  if (params.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'confirmation_required' };
  }
  if (plan.organizationId !== context.organizationId || scale.id !== plan.scaleId) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'stale_plan' };
  }

  const fresh = buildEventOnlyAssignmentPlan({
    context,
    scale,
    bandScales,
    userId: plan.userId,
    instrumentId: plan.instrumentId,
  });
  if (fresh.ok === false) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: fresh.errorCode };
  }
  if (fresh.plan.confirmationToken !== plan.confirmationToken) {
    return { ok: false, verified: false, writeAttempted: false, errorCode: 'stale_plan' };
  }

  try {
    await actions.updateBandScaleAssignments(
      plan.bandScaleId,
      plan.nextAssignments.map((assignment) => ({ ...assignment })),
    );
  } catch {
    return { ok: false, verified: false, writeAttempted: true, errorCode: 'action_failed' };
  }

  try {
    const savedBandScales = await actions.listBandScales();
    const saved = savedBandScales.find((item) => item.id === plan.bandScaleId);
    const verified = !!saved
      && (!saved.organizationId || saved.organizationId === plan.organizationId)
      && saved.assignments.some(
        (assignment) => assignment.userId === plan.userId
          && assignment.instrumentId === plan.instrumentId,
      );
    return {
      ok: verified,
      verified,
      writeAttempted: true,
      errorCode: verified ? undefined : 'verification_failed',
    };
  } catch {
    return { ok: false, verified: false, writeAttempted: true, errorCode: 'verification_failed' };
  }
}
