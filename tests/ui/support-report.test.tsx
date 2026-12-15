import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import DebugSessionPage from '../../pages/DebugSessionPage';
import { operationFromEvent, operations } from '../../utils/operationTelemetry';
import { APP_VERSION } from '../../lib/appRelease';

const actor = vi.hoisted(() => ({ uid: 'synthetic-user' }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({
  user: actor, userProfile: { displayName: 'Synthetic example' }, organization: { id: 'synthetic-org' },
}) }));
vi.mock('../../utils/subscriptionValidator', () => ({ getSubscriptionBlockReason: () => ({ valid: true }) }));
vi.mock('../../services/emotionTelemetry', () => ({ emotionTracker: { summary: () => ({
  toast_success: 2, empty_state_action: 0, empty_state_viewed: 1, extra: 'not for sharing',
}) } }));

it('limits server logging to exact operation codes', () => {
  for (const context of operations) {
    expect(operationFromEvent({ sessionId: 'ignored', event: { type: 'operation', context } })).toBe(context);
  }
  for (const context of ['free text', 'toast_success\n', 42, ['toast_success'], {}, null]) {
    expect(operationFromEvent({ event: { type: 'operation', context } })).toBeUndefined();
  }
  expect(operationFromEvent({ event: { type: 'legacy', context: 'toast_success' } })).toBeUndefined();
  expect(operationFromEvent(null)).toBeUndefined();
});

it('renders only aggregate counters and resets private details on account switch', () => {
  const { container, rerender } = render(<DebugSessionPage />);
  expect(JSON.parse(container.querySelector('pre')!.textContent!)).toEqual({
    version: APP_VERSION, toast_success: 2, empty_state_action: 0, empty_state_viewed: 1,
  });
  expect(container.textContent).not.toMatch(/synthetic|not for sharing/i);
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  expect(container.textContent).toContain('Synthetic example');
  actor.uid = 'second';
  rerender(<DebugSessionPage />);
  expect(container.textContent).not.toMatch(/synthetic|not for sharing/i);
});
