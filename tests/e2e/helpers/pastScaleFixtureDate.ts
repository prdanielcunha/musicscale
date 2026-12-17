/** Match the timezoneId in playwright.config.ts, not the CI host timezone. */
export function previousSaoPauloCalendarDate(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (name: string) => Number(parts.find(p => p.type === name)?.value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day') - 1))
    .toISOString().slice(0, 10);
}
