import { maskSensitiveText } from './easyInput';

/**
 * "Falar com uma pessoa": abre o WhatsApp da própria pessoa na conversa com o
 * número oficial do MusicScale/MillionsNest cadastrado no Connect, com a
 * mensagem pronta para ela conferir, editar e apertar enviar.
 *
 * Nada é enviado pelo aplicativo: quem inicia a conversa é a pessoa, no
 * aparelho dela. Por isso não há custo de template nem de API — a resposta da
 * equipe entra na janela de 24h do Connect.
 */

/** Número oficial (Connect), confirmado por Daniel em 26/12/2026. */
export const MUSICSCALE_WHATSAPP_NUMBER = '5543999907071';

export interface WhatsAppHandoffContext {
  organizationName?: string;
  actorName?: string;
  actorRoleLabel?: string;
  /** Problema contado pela pessoa ou frase que ela tocou. */
  problemSummary?: string;
  /** Fluxo percorrido no assistente e diagnóstico/sugestão, se houve. */
  attemptedSummary?: string;
  /** Rótulos localizados; o padrão é pt-BR. */
  labels?: {
    greeting: string;
    church: string;
    iAm: string;
    whatHappened: string;
    alreadyTried: string;
    closing: string;
  };
}

const DEFAULT_LABELS = {
  greeting: 'Olá! Preciso de ajuda no MusicScale.',
  church: 'Igreja',
  iAm: 'Sou',
  whatHappened: 'O que aconteceu',
  alreadyTried: 'Já tentei pelo assistente',
  closing: 'Pode me ajudar?',
};

const clean = (value?: string, limit = 400): string =>
  maskSensitiveText((value || '').replace(/\s+/g, ' ').trim()).slice(0, limit);

/**
 * Monta a mensagem inteligente. Sem contexto, vai simples; com contexto,
 * carrega igreja, nome/papel, o problema e o que o assistente já tentou.
 * E-mail e telefone de terceiros são mascarados; nome de terceiro só entra
 * se a própria pessoa escreveu no relato dela.
 */
export function buildWhatsAppHandoffMessage(params: WhatsAppHandoffContext): string {
  const labels = { ...DEFAULT_LABELS, ...(params.labels || {}) };
  const lines = [labels.greeting];

  const identity: string[] = [];
  const organization = clean(params.organizationName, 120);
  const actor = clean(params.actorName, 80);
  const role = clean(params.actorRoleLabel, 60);
  if (organization) identity.push(`${labels.church}: ${organization}`);
  if (actor) identity.push(`${labels.iAm}: ${actor}${role ? ` (${role})` : ''}`);
  if (identity.length) lines.push(identity.join(' · '));

  const problem = clean(params.problemSummary);
  const attempted = clean(params.attemptedSummary);
  if (problem) lines.push(`${labels.whatHappened}: ${problem}`);
  if (attempted) lines.push(`${labels.alreadyTried}: ${attempted}`);
  if (problem || attempted) lines.push(labels.closing);

  return lines.join('\n');
}

export function buildWhatsAppHandoffUrl(message: string): string {
  return `https://wa.me/${MUSICSCALE_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}
