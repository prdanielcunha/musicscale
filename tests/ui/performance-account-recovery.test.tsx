import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PerformanceRecovery } from '../../components/common/PerformanceRecovery';

const ctx = vi.hoisted(() => ({
  auth: { user: { uid: 'first' }, effectiveOrganizationId: 'org', isSupportMode: false },
  openSongDetail: vi.fn(), read: vi.fn(), clear: vi.fn(),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ctx.auth }));
vi.mock('../../contexts/ModalContext', () => ({ useModals: () => ctx }));
vi.mock('../../contexts/MusicDataContext', () => ({
  useMusic: () => ({ songs: [{ id: 'song', organizationId: 'org' }], populatedScales: [] }),
}));
vi.mock('../../services/offline/database', () => ({
  getPerformanceState: ctx.read, clearPerformanceState: ctx.clear,
}));

it('ignores a late read after an account change and only reopens a current standalone song', async () => {
  const state = { userId: 'first', organizationId: 'org', songId: 'song', timestamp: Date.now() };
  let complete!: (value: typeof state) => void;
  ctx.read.mockReturnValueOnce(new Promise(resolve => { complete = resolve; })).mockResolvedValue(state);
  const view = render(<PerformanceRecovery />);
  ctx.auth.user = { uid: 'second' };
  view.rerender(<PerformanceRecovery />);
  await act(async () => complete(state));
  expect(ctx.read).toHaveBeenCalledTimes(2);
  expect(ctx.openSongDetail).not.toHaveBeenCalled();
  ctx.auth.user = { uid: 'first' };
  ctx.read.mockResolvedValueOnce({ ...state, scaleId: 'missing' });
  await act(async () => view.rerender(<PerformanceRecovery />));
  expect(ctx.openSongDetail).not.toHaveBeenCalled();
  ctx.auth.isSupportMode = true;
  view.rerender(<PerformanceRecovery />);
  expect(ctx.read).toHaveBeenCalledTimes(3);
  ctx.auth.isSupportMode = false;
  view.rerender(<PerformanceRecovery />);
  await waitFor(() => expect(ctx.openSongDetail).toHaveBeenCalledTimes(1));
  expect(ctx.clear).not.toHaveBeenCalled();
  view.unmount();
});
