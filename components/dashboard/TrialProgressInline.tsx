import React from 'react';
import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { entitlementsService } from '../../services/entitlementsService';
import type { MusicScaleEntitlements } from '../../services/entitlementsConstants';

/** The server-issued effective deadline (including extensions) is the only
 * source used here. UI time is informational, never an authorization gate. */
export function remainingTrialDays(endsAt: string | null | undefined, now = Date.now()): number | null {
  if (!endsAt || !Number.isFinite(now)) return null;
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end) || end <= now) return null;
  return Math.ceil((end - now) / 86_400_000);
}

export function trialJourneyStage(days: number): 'prepare' | 'team' | 'decide' {
  return days > 5 ? 'prepare' : days > 2 ? 'team' : 'decide';
}

const guidance = {
  pt: {
    prepare: 'Comece pelo próximo culto: escolha as músicas e monte sua primeira escala.',
    team: 'Convide a equipe, confirme as presenças e experimente as ferramentas musicais.',
    decide: 'Quer continuar com o MusicScale? Conheça os planos antes de terminar a avaliação.',
    action: 'Conhecer planos', noCharge: 'Sem cobrança automática.'
  },
  en: {
    prepare: 'Start with your next service: choose songs and build your first roster.',
    team: 'Invite your team, track confirmations and try the musical tools.',
    decide: 'Want to keep using MusicScale? Explore plans before your trial ends.',
    action: 'Explore plans', noCharge: 'No automatic charge.'
  },
  es: {
    prepare: 'Empieza por tu próximo culto: elige canciones y crea tu primera escala.',
    team: 'Invita al equipo, revisa las confirmaciones y prueba las herramientas musicales.',
    decide: '¿Quieres seguir usando MusicScale? Conoce los planes antes de terminar la prueba.',
    action: 'Conocer planes', noCharge: 'Sin cobro automático.'
  }
} as const;

interface TrialProgressInlineProps {
  entitlement: MusicScaleEntitlements | null;
  isBillingManager: boolean;
}

export function TrialProgressInline({ entitlement, isBillingManager }: TrialProgressInlineProps) {
  const { t, i18n } = useTranslation();
  // Visual rollout is independent of the underlying entitlement/grant flags.
  if (import.meta.env.VITE_NEW_TRIAL_UI_PRESENTATION !== 'true' || !isBillingManager ||
      entitlement?.entitlementSource !== 'hub_internal_trial' ||
      entitlement.status !== 'trialing') return null;

  const days = remainingTrialDays(entitlement.trialEndsAt);
  if (days === null) return null;

  const language = i18n.resolvedLanguage || i18n.language || 'pt-BR';
  const locale = language.startsWith('pt') ? 'pt-BR'
    : language.startsWith('es') ? 'es-ES' : 'en-US';
  const stage = trialJourneyStage(days);
  const copy = guidance[locale === 'pt-BR' ? 'pt' : locale === 'es-ES' ? 'es' : 'en'];
  const endDate = new Intl.DateTimeFormat(locale, {day:'numeric',month:'short'})
    .format(new Date(entitlement.trialEndsAt!));

  return (
    <aside
      data-testid="ms-trial-progress-inline"
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-[#4f8cff]/20 bg-[#121218] px-4 py-3 text-[#f7f7fa]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4f8cff]/10 text-[#3ed5dd]">
          <CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold">{t('dashboardTrial.active')}</p>
          <p className="text-[11px] text-[#a6a6b2]">
            {t('dashboardTrial.daysRemaining', { count: days })}
          </p>
        </div>
      </div>
      <time dateTime={entitlement.trialEndsAt!} className="text-[11px] font-medium text-[#a6a6b2]">
        {t('dashboardTrial.effectiveUntil', {date:endDate})}
      </time>
      <div className="w-full border-t border-white/10 pt-3" data-testid="ms-trial-journey-stage">
        <p className="text-xs leading-relaxed text-[#d5d5de]">{copy[stage]}</p>
        {stage === 'decide' && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button"
              onClick={() => window.location.assign(entitlementsService.getMillionsNestBaseUrl() + '/dashboard/billing')}
              className="min-h-11 rounded-xl bg-[#4f8cff]/15 px-4 py-2 text-xs font-semibold text-[#b4d0ff] hover:bg-[#4f8cff]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4f8cff]">
              {copy.action}
            </button>
            <span className="text-[11px] text-[#a6a6b2]">{copy.noCharge}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
