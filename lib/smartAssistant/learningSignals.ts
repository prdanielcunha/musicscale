import { maskSensitiveText, type AssistantProblemId } from './easyInput';

/**
 * Aprendizado seguro em camadas, custo zero e só no aparelho.
 *
 * O assistente melhora a ORDEM das opções e dos exemplos a partir de sinais
 * de uso, mas nunca muda o conteúdo de uma resposta sozinho: resposta nova
 * continua exigindo aprovação humana na fila de aprendizado existente.
 * Nenhum sinal sai do aparelho e nenhum texto guarda dado pessoal sem máscara.
 */

export interface ProblemSignal {
  taps: number;
  resolved: number;
  unresolved: number;
  abandoned: number;
}

export interface AssistantUsageSignals {
  problems: Partial<Record<AssistantProblemId, ProblemSignal>>;
  /** Exemplos mascarados do que o assistente não entendeu (máx. 5). */
  notUnderstoodExamples: string[];
  notUnderstoodCount: number;
}

export const emptyUsageSignals = (): AssistantUsageSignals => ({
  problems: {},
  notUnderstoodExamples: [],
  notUnderstoodCount: 0,
});

const signalFor = (signals: AssistantUsageSignals, problem: AssistantProblemId): ProblemSignal => {
  const current = signals.problems[problem] || { taps: 0, resolved: 0, unresolved: 0, abandoned: 0 };
  signals.problems[problem] = current;
  return current;
};

export type UsageSignalEvent =
  | { kind: 'tap'; problem: AssistantProblemId }
  | { kind: 'feedback'; problem: AssistantProblemId; resolved: boolean }
  | { kind: 'abandoned'; problem: AssistantProblemId }
  | { kind: 'not_understood'; text: string };

/** Função pura: devolve sinais novos sem mutar os anteriores. */
export function applyUsageSignal(
  signals: AssistantUsageSignals,
  event: UsageSignalEvent,
): AssistantUsageSignals {
  const next: AssistantUsageSignals = {
    problems: { ...signals.problems },
    notUnderstoodExamples: [...signals.notUnderstoodExamples],
    notUnderstoodCount: signals.notUnderstoodCount,
  };
  if (event.kind === 'not_understood') {
    next.notUnderstoodCount += 1;
    const example = maskSensitiveText(event.text.replace(/\s+/g, ' ').trim()).slice(0, 160);
    if (example && !next.notUnderstoodExamples.includes(example)) {
      next.notUnderstoodExamples = [...next.notUnderstoodExamples, example].slice(-5);
    }
    return next;
  }
  const current = { ...signalFor(next, event.problem) };
  if (event.kind === 'tap') current.taps += 1;
  if (event.kind === 'abandoned') current.abandoned += 1;
  if (event.kind === 'feedback') {
    if (event.resolved) current.resolved += 1;
    else current.unresolved += 1;
  }
  next.problems[event.problem] = current;
  return next;
}

/**
 * Pontuação só de ordenação: o que resolve sobe, o que não resolve ou é
 * abandonado desce. Empate mantém a ordem original (contexto da tela).
 */
export function problemSignalScore(signals: AssistantUsageSignals, problem: AssistantProblemId): number {
  const signal = signals.problems[problem];
  if (!signal) return 0;
  return signal.taps + signal.resolved * 3 - signal.unresolved * 3 - signal.abandoned;
}

export function rankProblemsByUsage(
  problems: AssistantProblemId[],
  signals: AssistantUsageSignals,
): AssistantProblemId[] {
  return problems
    .map((problem, index) => ({ problem, index, score: problemSignalScore(signals, problem) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.problem);
}

const storageKey = (organizationId: string) => `smart-assistant-signals:${organizationId}`;

export function readUsageSignalsLocally(organizationId: string): AssistantUsageSignals {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(organizationId)) || 'null');
    if (!parsed || typeof parsed !== 'object') return emptyUsageSignals();
    return {
      problems: parsed.problems && typeof parsed.problems === 'object' ? parsed.problems : {},
      notUnderstoodExamples: Array.isArray(parsed.notUnderstoodExamples)
        ? parsed.notUnderstoodExamples.filter((item: unknown) => typeof item === 'string').slice(-5)
        : [],
      notUnderstoodCount: Number(parsed.notUnderstoodCount) || 0,
    };
  } catch {
    return emptyUsageSignals();
  }
}

/** Registra o sinal no aparelho e devolve o estado novo. Nunca quebra o atendimento. */
export function recordUsageSignalLocally(
  organizationId: string,
  event: UsageSignalEvent,
): AssistantUsageSignals {
  const next = applyUsageSignal(readUsageSignalsLocally(organizationId), event);
  try {
    window.localStorage.setItem(storageKey(organizationId), JSON.stringify(next));
  } catch {
    // Sinal local é opcional.
  }
  return next;
}
