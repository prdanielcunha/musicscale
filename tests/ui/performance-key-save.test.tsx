import React from 'react';
import { act, render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const fixture = vi.hoisted(() => ({
  save: vi.fn(), refresh: vi.fn(), toast: vi.fn(), permissions: {} as any, profile: { uid: 'u1' },
  song: { id: 's1', organizationId: 'org1', title: 'Test chart', artist: 'Artist', key: 'G', selectedKey: 'G', originalKey: 'G', chords: '[Intro] G D Em C\nA tua presença\nE eu te amo', tags: [] },
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'u1' }, userProfile: fixture.profile, effectiveOrganizationId: 'org1', permissions: fixture.permissions }) }));
vi.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'dark' }) }));
vi.mock('../../contexts/MusicDataContext', () => ({ useMusic: () => ({ songs: [fixture.song], scales: [{ id: 'scale1', songSettings: {} }], refreshData: fixture.refresh }) }));
vi.mock('../../contexts/ApiContext', () => ({ useApi: () => ({ savePerformanceSongKey: fixture.save }) }));
vi.mock('../../contexts/ModalContext', () => ({ useModals: () => ({ openPersistedChordKeyRepair: vi.fn() }) }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ toast: fixture.toast }) }));
vi.mock('../../hooks/useLiveWorshipSession', () => ({ useLiveWorshipSession: () => ({ liveSession: null, isLeader: false, changeKeyOverride: vi.fn() }) }));
vi.mock('../../hooks/useLiveDirectionFollow', () => ({ useLiveDirectionFollow: () => ({ isFollowingDirection: false }) }));
vi.mock('../../services/offline/database', () => ({ savePerformanceState: vi.fn(), getPerformanceState: vi.fn().mockResolvedValue(null) }));
vi.mock('../../components/scales/AiContextualSuggestions', () => ({ AiContextualSuggestions: () => null }));
vi.mock('../../components/songs/LiveWorshipDirector', () => ({ LiveWorshipDirector: () => null }));
vi.mock('../../components/songs/ScaleSongNavigation', () => ({ ScaleSongNavigation: () => null, ScaleSongNavigationMobile: () => null }));
vi.mock('../../components/common/Metronome', () => ({ default: () => null }));
vi.mock('../../components/songs/StagePadPlayer', () => ({ default: () => null }));
vi.mock('../../services/chordRepairClient', () => ({ requestChordRepair: vi.fn() }));
vi.mock('../../components/songs/SongMaterials', () => ({
  default: ({ close, song }: { close: () => void; song: { scores?: { name: string }[] } }) => (
    <div role="dialog" aria-label="materials.title">
      {song.scores?.map(score => <span key={score.name}>{score.name}</span>)}
      <button onClick={close}>Close materials</button>
    </div>
  ),
}));
import ChordsViewerModal from '../../components/songs/ChordsViewerModal';
import LyricsViewerModal from '../../components/songs/LyricsViewerModal';
import { renderAlignedChartRows } from '../../components/songs/ChordsRenderer';
function mount(onShowLyrics?: () => void) {
  return render(<ChordsViewerModal onShowLyrics={onShowLyrics} isOpen onClose={vi.fn()} song={fixture.song as any} onSave={vi.fn()} isSubmitting={false} scaleContext={{ scaleId: 'scale1', currentIndex: 0, songs: [fixture.song as any] }} onNavigate={vi.fn()} />);
}
beforeEach(() => {
  vi.clearAllMocks();
  fixture.song.key = 'G'; fixture.song.selectedKey = 'G';
  fixture.permissions = { manageSongs: true, manageScales: true };
  fixture.save.mockResolvedValue(undefined); fixture.refresh.mockResolvedValue(undefined);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);
describe('save a changed performance key', () => {
  for (const scrolling of [false, true]) {
    it.each([3000, 3200, 3500])(`transposes once after %i ms with autoscroll ${scrolling}`, async delay => {
      vi.useFakeTimers();
      try {
        mount();
        if (scrolling) fireEvent.click(screen.getByLabelText('stageDock.play'));
        await act(async () => { await vi.advanceTimersByTimeAsync(delay); });
        if (!scrolling && delay >= 3200) {
          expect(screen.queryByLabelText('technicalParts.transpose_up')).not.toBeInTheDocument();
          fireEvent.click(screen.getByTestId('chord-reader-scroll'));
        }
        const up = screen.getByLabelText('technicalParts.transpose_up');
        fireEvent.pointerDown(up, { pointerType: 'touch' });
        fireEvent.pointerUp(up, { pointerType: 'touch' });
        fireEvent.click(up);
        expect(screen.getByTestId('chords-viewer-transposed-key')).toHaveTextContent('G♯');
        expect(fixture.save).not.toHaveBeenCalled();
      } finally {
        cleanup();
        vi.useRealTimers();
      }
    });
  }

  it('renders the pinned chart without saving the outdated source back to repertoire', async () => {
    const snapshot = {...fixture.song, chords: 'G D Em C\nStable session text'};
    render(<ChordsViewerModal pinContent isOpen onClose={vi.fn()} song={snapshot as any}
      onSave={vi.fn()} isSubmitting={false} scaleContext={{scaleId: 'scale1', currentIndex: 0, songs: [snapshot as any]}} onNavigate={vi.fn()} />);
    expect(screen.getByText('Stable session text')).toBeInTheDocument();
    expect(screen.queryByText('A tua presença')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveInRepertoire'));
    await waitFor(() => expect(fixture.save).toHaveBeenCalledWith(expect.objectContaining({expectedChords: fixture.song.chords, scope: 'repertoire'})));
    expect(screen.getByText('Stable session text')).toBeInTheDocument();
  });

  it('shows the order in the dock and jumps to the chosen song', () => {
    const onNavigate = vi.fn();
    const songs = [fixture.song, { ...fixture.song, id: 's2', title: 'Second chart' }];
    render(<ChordsViewerModal isOpen onClose={vi.fn()} song={fixture.song as any}
      onSave={vi.fn()} isSubmitting={false}
      scaleContext={{ scaleId: 'scale1', currentIndex: 0, songs: songs as any }}
      onNavigate={onNavigate} />);
    const footer = screen.getByTestId('chord-reader-footer');
    const order = screen.getByRole('button', { name: 'stageDock.order' });
    expect(footer).toContainElement(order);
    expect(footer).toContainElement(screen.getByRole('button', { name: 'stageDock.play' }));
    fireEvent.click(order);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Second chart/ }));
    expect(onNavigate).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('shows adjacent song titles with truncation and navigates both ways', () => {
    const onNavigate = vi.fn();
    const songs = [{ ...fixture.song, id: 's0', title: 'Previous very long song title' }, fixture.song, { ...fixture.song, id: 's2', title: 'Next very long song title' }];
    render(<ChordsViewerModal isOpen onClose={vi.fn()} song={fixture.song as any} onSave={vi.fn()} isSubmitting={false} scaleContext={{ scaleId: 'scale1', currentIndex: 1, songs: songs as any }} onNavigate={onNavigate} />);
    const previous = screen.getByTestId('performance-previous-song');
    const next = screen.getByTestId('performance-next-song');
    expect(previous).toHaveTextContent(songs[0].title);
    expect(next).toHaveTextContent(songs[2].title);
    expect(within(next).getByText(songs[2].title)).toHaveClass('truncate');
    fireEvent.click(previous);
    fireEvent.click(next);
    expect(onNavigate.mock.calls).toEqual([['previous'], ['next']]);
  });
  it('returns from Pad to tools and closes the metronome and tools', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Pad de palco' }));
    const pad = screen.getByTestId('performance-pad-panel');
    fireEvent.click(within(pad).getByRole('button', { name: 'readerDesign.backToTools' }));
    expect(screen.getByRole('dialog', { name: 'readerDesign.tools' })).toBeInTheDocument();
    expect(pad).toHaveStyle({ display: 'none' });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Pad de palco' }));
    expect(pad).not.toHaveStyle({ display: 'none' });
    fireEvent.click(within(pad).getByRole('button', { name: 'readerDesign.backToTools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir metrônomo de palco' }));
    const metronome = screen.getByTestId('performance-metronome-panel');
    fireEvent.click(within(metronome).getByRole('button', { name: 'common.close' }));
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'readerDesign.tools' })).getByRole('button', { name: 'common.close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('opens and cancels the accessible chart editor', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    fireEvent.click(screen.getByText('premiumV2.performance.edit'));
    expect(screen.getByRole('textbox', { name: 'readerDesign.chartText' })).toHaveValue(fixture.song.chords);
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(screen.queryByRole('textbox', { name: 'readerDesign.chartText' })).not.toBeInTheDocument();
  });
  it('keeps format switching and pending save outside the scrolling chart', () => {
    const switchToLyrics = vi.fn();
    mount(switchToLyrics);
    const controls = screen.getByTestId('chord-reader-top-controls');
    const scroll = screen.getByTestId('chord-reader-scroll');
    expect(scroll).not.toContainElement(controls);
    expect(controls).toContainElement(screen.getByRole('button', { name: 'rehearsalClip.lyrics' }));
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    scroll.scrollTop = 500;
    fireEvent.scroll(scroll);
    expect(screen.getByTestId('chord-reader-footer')).toContainElement(screen.getByTestId('performance-save-actions'));
    expect(screen.getByText('premiumV2.performance.saveKey')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('premiumV2.performance.dismissKeySave'));
    expect(screen.queryByText('premiumV2.performance.saveKey')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'rehearsalClip.lyrics' }));
    expect(switchToLyrics).toHaveBeenCalledOnce();
  });

  it('exposes the score from the chord toolbar and closes tools when opening materials', () => {
    const song = { ...fixture.song, scores: [{ id: 'p1', name: 'Teclado.pdf' }] };
    render(<ChordsViewerModal isOpen onClose={vi.fn()} song={song as any} onSave={vi.fn()} isSubmitting={false} onNavigate={vi.fn()} />);
    const shortcut = screen.getByTestId('chord-reader-top-controls').querySelector('button[aria-haspopup="dialog"]')!;
    fireEvent.click(shortcut);
    expect(screen.getByRole('dialog', { name: 'materials.title' })).toHaveTextContent('Teclado.pdf');
    fireEvent.click(screen.getByText('Close materials'));
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'materials.title' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'materials.title' })).toBeInTheDocument();
  });

  it('exposes localized reading settings with labeled controls and a close action', () => {
    localStorage.removeItem('lyrics-viewer-settings');
    render(<LyricsViewerModal isOpen onClose={vi.fn()} song={fixture.song as any} />);
    const settings = screen.getByRole('button', { name: 'premiumV2.lyricsReader.settings' });
    expect(settings).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(settings);
    const panel = screen.getByRole('region', { name: 'premiumV2.lyricsReader.settings' });
    expect(within(panel).getByRole('button', { name: 'readerDesign.smallerText' })).toBeEnabled();
    expect(within(panel).getByRole('button', { name: 'premiumV2.lyricsReader.center' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(panel).getByRole('button', { name: 'premiumV2.lyricsReader.center' }));
    expect(within(panel).getByRole('button', { name: 'premiumV2.lyricsReader.center' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByRole('slider', { name: 'premiumV2.lyricsReader.scrollSpeed' })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'common.close' }));
    expect(settings).toHaveAttribute('aria-expanded', 'false');
    localStorage.removeItem('lyrics-viewer-settings');
  });

  it('keeps the format switch outside the scrolling lyrics too', () => {
    const switchToChords = vi.fn();
    render(<LyricsViewerModal isOpen onClose={vi.fn()} song={fixture.song as any} onShowChords={switchToChords} />);
    const controls = screen.getByTestId('lyrics-reader-top-controls');
    const scroll = screen.getByTestId('lyrics-reader-scroll');
    expect(scroll).not.toContainElement(controls);
    scroll.scrollTop = 500;
    fireEvent.scroll(scroll);
    fireEvent.click(screen.getByRole('button', { name: 'rehearsalClip.chords' }));
    expect(switchToChords).toHaveBeenCalledOnce();
  });

  it('keeps the pending save button stationary through pointer-down with the dock receded', async () => {
    mount();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    fireEvent.click(screen.getByTestId('chord-reader-scroll'));
    expect(screen.queryByTestId('chord-reader-top-controls')).not.toBeInTheDocument();
    const saveButton = screen.getByText('premiumV2.performance.saveKey');
    fireEvent.pointerDown(saveButton, { pointerType: 'touch' });
    expect(screen.queryByTestId('chord-reader-top-controls')).not.toBeInTheDocument();
    fireEvent.pointerUp(saveButton, { pointerType: 'touch' });
    fireEvent.click(saveButton);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('premiumV2.performance.saveInScale'));
    await waitFor(() => expect(fixture.save).toHaveBeenCalledWith(expect.objectContaining({ scope: 'scale', targetKey: 'G#' })));
  });
  it('keeps chord and lyric rows in a shared responsive coordinate system', () => {
    const { container } = render(<div>{renderAlignedChartRows([
      { type: 'chord', content: 'C                          G#m11' },
      { type: 'lyric', content: 'Synthetic lyrics for a long row' },
      { type: 'section', content: '[Solo]' },
      { type: 'chord', content: 'C G Am F' },
    ], (line, index) => <div key={index}>{line.content}</div>)}</div>);
    const groups = container.querySelectorAll('[data-aligned-chart-row]');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent('G#m11');
    expect(groups[0]).toHaveTextContent('Synthetic lyrics');
    expect(groups[0].firstElementChild).toHaveStyle({ whiteSpace: 'pre' });
    expect(groups[1]).toHaveTextContent('C G Am F');
    expect(groups[1]).not.toHaveTextContent('[Solo]');
  });
  it('appears only after transposing; offers both scopes and persists only the chosen scope', async () => {
    mount();
    expect(screen.queryByText('premiumV2.performance.saveKey')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    expect(screen.getByTestId('chords-viewer-transposed-key')).toHaveTextContent('G♯');
    expect(screen.getByTestId('chords-viewer-transposed-key').querySelector('[data-musical-note]')).toHaveAttribute('data-musical-note', 'G#');
    expect(screen.getByText('A tua presença')).toBeInTheDocument();
    expect(screen.getByText('E eu te amo')).toBeInTheDocument();
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('premiumV2.performance.saveInRepertoire')).toBeInTheDocument();
    fireEvent.click(screen.getByText('premiumV2.performance.saveInScale'));
    await waitFor(() => expect(fixture.save).toHaveBeenCalledWith(expect.objectContaining({ scope: 'scale', targetKey: 'G#', songId: 's1', scaleId: 'scale1' })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('dismisses the corner prompt without saving or undoing the performance key', () => {
    mount();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    const actions = screen.getByTestId('performance-save-actions');
    expect(actions).toHaveClass('justify-end');
    expect(screen.getByTestId('chord-reader-footer')).toContainElement(actions);
    expect(screen.getByTestId('chord-reader-footer')).toHaveClass('shrink-0');
    fireEvent.click(screen.getByLabelText('premiumV2.performance.dismissKeySave'));
    expect(screen.queryByText('premiumV2.performance.saveKey')).not.toBeInTheDocument();
    expect(screen.getByTestId('chords-viewer-transposed-key')).toHaveTextContent('G♯');
    expect(screen.getByTestId('chords-viewer-transposed-key').querySelector('[data-musical-note]')).toHaveAttribute('data-musical-note', 'G#');
    expect(fixture.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    expect(screen.getByText('premiumV2.performance.saveKey')).toBeInTheDocument();
    expect(screen.getByTestId('chords-viewer-transposed-key')).toHaveTextContent('A');
  });
  it('can save again after returning to the original key', async () => {
    mount();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveInScale'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_down'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveInScale'));
    await waitFor(() => expect(fixture.save).toHaveBeenLastCalledWith(expect.objectContaining({ targetKey: 'G', expectedKey: 'G#' })));
  });
  it('keeps legacy charts readable when the stored key label is unknown', () => {
    fixture.song.key = 'unknown'; fixture.song.selectedKey = 'unknown';
    mount();
    expect(screen.getByText('A tua presença')).toBeInTheDocument();
    expect(screen.getByText('E eu te amo')).toBeInTheDocument();
  });
  it('does not offer a previous song’s backup after navigating to another song', async () => {
    const props = { isOpen: true, onClose: vi.fn(), onSave: vi.fn().mockResolvedValue(undefined), isSubmitting: false, scaleContext: { scaleId: 'scale1', currentIndex: 0, songs: [fixture.song as any] }, onNavigate: vi.fn() };
    const view = render(<ChordsViewerModal {...props} song={fixture.song as any} />);
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    fireEvent.click(screen.getByText('premiumV2.performance.edit'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveChart'));
    await waitFor(() => expect(screen.queryByText('premiumV2.performance.saveChart')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    expect(screen.getByText('premiumV2.performance.restoreOriginal')).toBeInTheDocument();
    view.rerender(<ChordsViewerModal {...props} song={{ ...fixture.song, id: 's2' } as any} />);
    fireEvent.click(screen.getByRole('button', { name: 'readerDesign.tools' }));
    expect(screen.getByText('premiumV2.performance.textSize')).toBeInTheDocument();
    expect(screen.queryByText('premiumV2.performance.restoreOriginal')).not.toBeInTheDocument();
  });
  it('keeps the dialog and unsaved change after denied/failed persistence', async () => {
    fixture.save.mockRejectedValue(new Error('permission-denied'));
    mount();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveInRepertoire'));
    await waitFor(() => expect(fixture.toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' })));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(fixture.refresh).not.toHaveBeenCalled();
  });
  it('offers scale-only saving for a scale editor who cannot edit repertoire', () => {
    fixture.permissions = { manageScales: true };
    mount();
    fireEvent.click(screen.getByLabelText('technicalParts.transpose_up'));
    fireEvent.click(screen.getByText('premiumV2.performance.saveKey'));
    expect(screen.getByText('premiumV2.performance.saveInScale')).toBeInTheDocument();
    expect(screen.queryByText('premiumV2.performance.saveInRepertoire')).not.toBeInTheDocument();
  });
});
