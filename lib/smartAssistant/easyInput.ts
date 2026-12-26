/**
 * Entrada fácil do assistente: selecionar, falar, colar e anexar print.
 *
 * Tudo aqui é local e determinístico: nenhum áudio, imagem ou texto sai do
 * aparelho nesta fatia, nenhum serviço pago é chamado e nenhuma ação é
 * executada só porque a pessoa colou ou falou alguma coisa.
 */

export type AssistantProblemId =
  | 'vocal_missing'
  | 'presence'
  | 'songs'
  | 'invite'
  | 'alerts'
  | 'plan'
  | 'learning'
  | 'create_scale'
  | 'permissions_roles'
  | 'import_chart'
  | 'duplicate_song'
  | 'login_access'
  | 'notifications'
  | 'offline'
  | 'stage_tools'
  | 'live_direction'
  | 'create_scale_event'
  | 'create_fixed_formation'
  | 'create_song'
  | 'suggest_songs'
  | 'other';

export type PastedContentKind =
  | 'empty'
  | 'error_message'
  | 'link'
  | 'email_or_phone'
  | 'chord_chart'
  | 'lyrics_or_long_text'
  | 'person_name'
  | 'general_text';

export interface PastedContentAnalysis {
  kind: PastedContentKind;
  /** Texto limpo e limitado, ainda editável pela pessoa. */
  cleanedText: string;
  /** Versão segura para resumo/pacote humano, com e-mail e telefone mascarados. */
  maskedPreview: string;
  suggestedProblem?: AssistantProblemId;
  truncated: boolean;
}

export interface ScreenshotAttachmentMeta {
  name: string;
  type: string;
  size: number;
  /** O print fica só no aparelho nesta fatia; nada é enviado. */
  localOnly: true;
  delivery: 'not_sent_adapter_disabled';
}

export type ScreenshotValidation =
  | { ok: true; meta: ScreenshotAttachmentMeta }
  | { ok: false; errorCode: 'unsupported_type' | 'too_large' | 'empty_file' };

export interface CombinedInputSummary {
  selectedProblem?: AssistantProblemId;
  hasText: boolean;
  hasScreenshot: boolean;
  usedVoice: boolean;
  pastedKind: PastedContentKind;
  maskedPreview: string;
  /** O que ainda falta perguntar antes de diagnosticar. */
  missing: Array<'problem' | 'person_name' | 'song_name' | 'description'>;
}

export const MAX_PASTED_TEXT_LENGTH = 4000;
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_SCREENSHOT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const ALL_PROBLEMS: AssistantProblemId[] = [
  'vocal_missing',
  'presence',
  'songs',
  'invite',
  'alerts',
  'plan',
  'learning',
  'create_scale',
  'permissions_roles',
  'import_chart',
  'duplicate_song',
  'login_access',
  'notifications',
  'offline',
  'stage_tools',
  'live_direction',
  'create_scale_event',
  'create_fixed_formation',
  'create_song',
  'suggest_songs',
  'other',
];

/**
 * Ordena o seletor pelo contexto da tela atual. A pessoa nunca é obrigada a
 * escrever: tocar numa opção já é um começo válido.
 */
export function problemOptionsForRoute(route: string): AssistantProblemId[] {
  const path = route.toLowerCase();
  const first: AssistantProblemId[] = [];
  if (path.startsWith('/scales') || path.startsWith('/band-scales') || path.startsWith('/band')) {
    first.push('vocal_missing', 'presence', 'alerts');
  } else if (path.startsWith('/songs') || path.startsWith('/chords') || path.startsWith('/lyrics') || path.startsWith('/library')) {
    first.push('songs');
  } else if (path.startsWith('/users') || path.startsWith('/roles') || path.startsWith('/join') || path.startsWith('/invite')) {
    first.push('invite', 'vocal_missing');
  } else if (path.startsWith('/plans') || path.startsWith('/plan-usage')) {
    first.push('plan');
  } else if (path === '/' || path.startsWith('/dashboard')) {
    first.push('alerts', 'presence', 'vocal_missing');
  }
  return [...first, ...ALL_PROBLEMS.filter((item) => !first.includes(item))];
}

export function maskSensitiveText(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (email) => {
      const [local, domain] = email.split('@');
      return `${local.slice(0, 2)}•••@${domain}`;
    })
    .replace(/(?:\+?\d[\s().-]?){10,15}\d/g, (phone) => {
      const digits = phone.replace(/\D/g, '');
      return digits.length >= 10 ? `•••${digits.slice(-4)}` : phone;
    });
}

const looksLikeChordChart = (text: string): boolean => {
  const chord = /\b[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G](?:#|b)?)?\b/g;
  const bracketChords = text.match(/\[[A-G][^\]]*\]/g)?.length || 0;
  const lines = text.split('\n').filter((line) => line.trim());
  const chordLines = lines.filter((line) => (line.match(chord)?.length || 0) >= 2).length;
  return bracketChords >= 2 || chordLines >= 2;
};

export function analyzePastedText(raw: string): PastedContentAnalysis {
  const withoutControls = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const collapsed = withoutControls.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  const truncated = collapsed.length > MAX_PASTED_TEXT_LENGTH;
  const cleanedText = truncated ? collapsed.slice(0, MAX_PASTED_TEXT_LENGTH).trimEnd() : collapsed;
  const normalized = normalize(cleanedText);

  let kind: PastedContentKind = 'general_text';
  if (!cleanedText) kind = 'empty';
  else if (/(erro|error|falhou|failed|exception|nao foi possivel|permission|permissao negada)/.test(normalized)) kind = 'error_message';
  else if (/https?:\/\/\S+/i.test(cleanedText) && cleanedText.length < 500) kind = 'link';
  else if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(cleanedText)
    || /(?:\+?\d[\s().-]?){10,15}\d/.test(cleanedText)) kind = 'email_or_phone';
  else if (looksLikeChordChart(cleanedText)) kind = 'chord_chart';
  else if (cleanedText.length > 500 || cleanedText.split('\n').length >= 8) kind = 'lyrics_or_long_text';
  else if (/^[A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ]+){0,3}$/.test(cleanedText)) kind = 'person_name';

  let suggestedProblem: AssistantProblemId | undefined;
  if (/(me sugere|sugere|sugestao|sugestoes).*(musica|culto|domingo)/.test(normalized)) suggestedProblem = 'suggest_songs';
  else if (/(criar|montar|monta|nova|gerar).*(escala|culto|equipe|fixa)/.test(normalized)) suggestedProblem = 'create_scale_event';
  else if (kind === 'chord_chart' && /(adicionar|adiciona|nova|cadastrar|colocar|titulo)/.test(normalized)) suggestedProblem = 'create_song';
  else if (/(vocal|cantar|cantora|cantor|nao aparece)/.test(normalized)) suggestedProblem = 'vocal_missing';
  else if (/(presenca|confirmou|confirmar|respondeu|nao podera)/.test(normalized)) suggestedProblem = 'presence';
  else if (kind === 'chord_chart' || /(musica|repertorio|cifra|tom|transpor|letra)/.test(normalized)) suggestedProblem = 'songs';
  else if (/(convite|convidar|primeiros passos|comecar|join|invite)/.test(normalized)) suggestedProblem = 'invite';
  else if (/(plano|trial|teste gratis|assinatura|pagamento|venceu)/.test(normalized)) suggestedProblem = 'plan';
  else if (/(nao consigo entrar|login|senha|acesso a conta|entrar na conta)/.test(normalized)) suggestedProblem = 'login_access';
  else if (/(publicar escala|proxima escala)/.test(normalized)) suggestedProblem = 'create_scale';
  else if (/(importar|colar cifra|colar a cifra)/.test(normalized)) suggestedProblem = 'import_chart';
  else if (/(duplicada|duplicado|mesma musica duas)/.test(normalized)) suggestedProblem = 'duplicate_song';
  else if (/(notificacao|notificacoes|nao recebo aviso)/.test(normalized)) suggestedProblem = 'notifications';
  else if (/(offline|sem internet|nao abre o app)/.test(normalized)) suggestedProblem = 'offline';
  else if (/(metronomo|pad|afinador|nesttuner)/.test(normalized)) suggestedProblem = 'stage_tools';
  else if (/(direcao ao vivo|dirigir o culto|setlist vivo)/.test(normalized)) suggestedProblem = 'live_direction';
  else if (/(permissao|permissoes|papel|papeis|cargo)/.test(normalized)) suggestedProblem = 'permissions_roles';

  return {
    kind,
    cleanedText,
    maskedPreview: maskSensitiveText(cleanedText).slice(0, 500),
    suggestedProblem,
    truncated,
  };
}

export function validateScreenshot(file: {
  name: string;
  type: string;
  size: number;
}): ScreenshotValidation {
  if (!file.size) return { ok: false, errorCode: 'empty_file' };
  if (!(ACCEPTED_SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, errorCode: 'unsupported_type' };
  }
  if (file.size > MAX_SCREENSHOT_BYTES) return { ok: false, errorCode: 'too_large' };
  const safeName = file.name.replace(/[^\w.() -]+/g, '_').slice(0, 120) || 'print.png';
  return {
    ok: true,
    meta: {
      name: safeName,
      type: file.type,
      size: file.size,
      localOnly: true,
      delivery: 'not_sent_adapter_disabled',
    },
  };
}

export function summarizeCombinedInput(params: {
  selectedProblem?: AssistantProblemId;
  text: string;
  hasScreenshot: boolean;
  usedVoice: boolean;
}): CombinedInputSummary {
  const analysis = analyzePastedText(params.text);
  const selectedProblem = params.selectedProblem || analysis.suggestedProblem;
  const missing: CombinedInputSummary['missing'] = [];

  if (!selectedProblem) missing.push('problem');
  if (selectedProblem === 'vocal_missing' && analysis.kind === 'empty') missing.push('person_name');
  if (selectedProblem === 'songs' && analysis.kind === 'empty') missing.push('song_name');
  if (selectedProblem === 'other' && analysis.kind === 'empty' && !params.hasScreenshot) {
    missing.push('description');
  }

  return {
    selectedProblem,
    hasText: analysis.kind !== 'empty',
    hasScreenshot: params.hasScreenshot,
    usedVoice: params.usedVoice,
    pastedKind: analysis.kind,
    maskedPreview: analysis.maskedPreview,
    missing,
  };
}
