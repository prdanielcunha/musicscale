import { describe, expect, it } from 'vitest';
import { previousSaoPauloCalendarDate } from '../e2e/helpers/pastScaleFixtureDate';

describe('past scale fixture calendar date', () => {
  it('uses the previous calendar day in the Playwright timezone before local midnight', () => {
    expect(previousSaoPauloCalendarDate(new Date('2026-12-17T00:55:00Z'))).toBe('2026-12-15');
  });
  it('uses the previous local day after midnight', () => {
    expect(previousSaoPauloCalendarDate(new Date('2026-12-17T03:01:00Z'))).toBe('2026-12-16');
  });
  it('handles the year boundary', () => {
    expect(previousSaoPauloCalendarDate(new Date('2027-01-01T03:01:00Z'))).toBe('2026-12-31');
  });
});
