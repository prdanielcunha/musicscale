import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Dashboard fine polish', () => {
  it('uses native keyboard-accessible setlist rows while preserving event opening', () => {
    const focus = read('components/dashboard/HomeFocusCard.tsx');
    expect(focus).toContain('<button type="button" key={song.id || idx}');
    expect(focus).toContain('onClick={() => onOpenEvent(targetEvent)} title={song.title}');
    expect(focus).toContain('focus-visible:outline-indigo-400');
  });
  it('maintains 44px preparation and attention actions', () => {
    const preparation = read('components/dashboard/HomePreparationWeek.tsx');
    const attention = read('components/dashboard/HomeTeamAttention.tsx');
    expect(preparation).toContain('min-h-11 w-full rounded-[12px]');
    expect(preparation).toContain('min-h-11 w-full rounded-[11px]');
    expect(preparation).not.toContain('min-h-[38px]');
    expect(attention).toContain('min-h-11 rounded-full px-3 py-2 text-xs');
  });
  it('keeps upcoming event metadata readable and quick tools motion-aware', () => {
    expect(read('components/dashboard/HomeUpcomingEvents.tsx')).toContain('text-xs font-medium text-slate-300');
    expect(read('components/dashboard/MusicianQuickTools.tsx')).toContain('motion-safe:active:scale-[0.98] motion-reduce:transition-none');
  });
});
