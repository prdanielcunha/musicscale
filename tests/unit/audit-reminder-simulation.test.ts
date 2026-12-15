import { expect, it } from 'vitest';
import type { EventAssignmentResponseStatus } from '../../types';
import { isMusicScaleResponseDeadlinePassed } from '../../utils/responseDeadline';

// P03 is a single synthetic call-up, with no channel adapter or production flag.
const start = new Date('2026-12-14T20:00:00Z');
const review = start.getTime() - 3600000;
const assignments = ['confirmed', 'declined', 'double', 'double', 'late', 'muted', 'maybe'];
const optedIn = new Set(['confirmed', 'declined', 'double', 'late', 'maybe']);
const initial: EventAssignmentResponseStatus[] = [
  'accepted', 'declined', 'pending', 'pending', 'pending', 'pending', 'maybe',
];

function preview(responses: EventAssignmentResponseStatus[], authorized: boolean, now: number) {
  if (!authorized || isMusicScaleResponseDeadlinePassed(start, now)) return [];
  return [...new Set(assignments.filter((id, i) => optedIn.has(id) && responses[i] === 'pending'))];
}

it('P03 groups assignments and checks the current response again before a simulated decision', () => {
  expect(preview(initial, true, review)).toEqual(['double', 'late']);
  const updated = initial.slice();
  updated[4] = 'accepted';
  expect(preview(updated, true, review + 1000)).toEqual(['double']);
  expect(preview(updated, false, review + 1000)).toEqual([]);
  expect(preview(updated, true, start.getTime())).toEqual([]);
});
