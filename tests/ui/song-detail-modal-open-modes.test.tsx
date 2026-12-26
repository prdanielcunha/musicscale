import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useMusic } from '../../contexts/MusicDataContext';
import SongDetailModal from '../../components/songs/SongDetailModal';

// Mock contexts and hooks
vi.mock('../../contexts/MusicDataContext', () => ({
  useMusic: vi.fn(() => ({
    songs: [],
    populatedScales: [],
  })),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: vi.fn(() => ({
    userProfile: { uid: 'user123', organizationId: 'org123' },
    user: { uid: 'user123' }, effectiveOrganizationId: 'org123',
  })),
}));

vi.mock('../../contexts/ModalContext', () => ({
  useModals: vi.fn(() => ({
    openScaleDetail: vi.fn(),
    saveChord: vi.fn(),
    isSubmitting: false,
    openFeedback: vi.fn(),
  })),
}));

vi.mock('../../contexts/ApiContext', () => ({
  useApi: vi.fn(() => ({})),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: vi.fn(() => ({
    feedbackToast: vi.fn(),
  })),
}));

vi.mock('../../hooks/useCapability', () => ({
  useCapability: vi.fn(() => ({
    hasCapability: vi.fn(() => true),
  })),
}));

// Mock Metronome to keep it simple
vi.mock('../../components/common/Metronome', () => ({
  default: () => <div data-testid="mock-metronome">Metronome</div>,
}));

// Mock ChordsViewerModal, LyricsViewerModal, WebViewerModal
vi.mock('../../components/songs/ChordsViewerModal', () => ({
  default: ({ isOpen, onClose, song, pinContent }: any) => isOpen ? (
    <div data-testid="mock-chords-viewer" data-pinned={pinContent}>
      <span data-testid="reader-chart">{song?.chords}</span>
      Chords Viewer
      <button onClick={onClose} data-testid="close-chords-btn">Close Chords</button>
    </div>
  ) : null,
}));

vi.mock('../../components/songs/LyricsViewerModal', () => ({
  default: ({ isOpen, onClose }: any) => isOpen ? (
    <div data-testid="mock-lyrics-viewer">
      Lyrics Viewer
      <button onClick={onClose} data-testid="close-lyrics-btn">Close Lyrics</button>
    </div>
  ) : null,
}));

vi.mock('../../components/common/WebViewerModal', () => ({
  default: ({ isOpen, onClose }: any) => isOpen ? (
    <div data-testid="mock-web-viewer">
      Web Viewer
      <button onClick={onClose} data-testid="close-web-btn">Close Web</button>
    </div>
  ) : null,
}));

const mockSong = {
  id: 'song123',
  organizationId: 'org123',
  title: 'Minha Música',
  artist: 'Meu Artista',
  key: 'C',
  bpm: 120,
  lyrics: 'Minha letra de teste',
  chords: 'C G Am F',
  chordsUrl: 'https://cifras.com/minha-musica',
  tags: [],
};

describe('SongDetailModal Open Modes', () => {
  const mockOnClose = vi.fn();
  const mockOnEdit = vi.fn();
  const mockOnDelete = vi.fn();
  const mockOnCreateScale = vi.fn();
  const mockOnNavigate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useMusic).mockReturnValue({ songs: [], populatedScales: [] } as any);
  });

  it('deve abrir no modo de detalhes por padrão (openMode não especificado)', () => {
    render(
      <SongDetailModal
        song={mockSong as any}
        onClose={mockOnClose}
        onEdit={mockOnEdit}
        onDelete={mockOnDelete}
        onCreateScale={mockOnCreateScale}
        scaleContext={null}
        onNavigate={mockOnNavigate}
      />
    );

    expect(screen.getAllByText('Minha Música')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Meu Artista')[0]).toBeInTheDocument();
    expect(screen.queryByTestId('mock-chords-viewer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-lyrics-viewer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-web-viewer')).not.toBeInTheDocument();
  });

  it('deve abrir o visualizador de cifras diretamente quando openMode === "chords"', () => {
    render(
      <SongDetailModal
        song={mockSong as any}
        onClose={mockOnClose}
        onEdit={mockOnEdit}
        onDelete={mockOnDelete}
        onCreateScale={mockOnCreateScale}
        scaleContext={null}
        onNavigate={mockOnNavigate}
        openMode="chords"
      />
    );

    expect(screen.getByTestId('mock-chords-viewer')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-lyrics-viewer')).not.toBeInTheDocument();
  });

  it('deve abrir o visualizador de letras diretamente quando openMode === "lyrics"', () => {
    render(
      <SongDetailModal
        song={mockSong as any}
        onClose={mockOnClose}
        onEdit={mockOnEdit}
        onDelete={mockOnDelete}
        onCreateScale={mockOnCreateScale}
        scaleContext={null}
        onNavigate={mockOnNavigate}
        openMode="lyrics"
      />
    );

    expect(screen.getByTestId('mock-lyrics-viewer')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-chords-viewer')).not.toBeInTheDocument();
  });

  it('deve abrir o visualizador de cifraclube/web diretamente se openMode === "chords" mas apenas chordsUrl existir', () => {
    const songWithUrlOnly = {
      ...mockSong,
      chords: '',
    };

    render(
      <SongDetailModal
        song={songWithUrlOnly as any}
        onClose={mockOnClose}
        onEdit={mockOnEdit}
        onDelete={mockOnDelete}
        onCreateScale={mockOnCreateScale}
        scaleContext={null}
        onNavigate={mockOnNavigate}
        openMode="chords"
      />
    );

    expect(screen.getByTestId('mock-web-viewer')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-chords-viewer')).not.toBeInTheDocument();
  });
  it('keeps the whole scale session stable through live updates and next/previous navigation', () => {
    const first = {...mockSong, chords: 'C G\nOriginal one'};
    const second = {...mockSong, id: 'song456', chords: 'C F\nOriginal two'};
    const props = {onClose: mockOnClose, onEdit: mockOnEdit, onDelete: mockOnDelete,
      onCreateScale: mockOnCreateScale, onNavigate: mockOnNavigate, openMode: 'chords' as const};
    const context = {scaleId: 'scale1', currentIndex: 0, songs: [first, second]} as any;
    const view = render(<SongDetailModal {...props} song={first as any} scaleContext={context} />);
    expect(screen.getByTestId('mock-chords-viewer')).toHaveAttribute('data-pinned', 'true');
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Original one');
    const changed = [{...first, chords: 'C G\nUpdated one'}, {...second, chords: 'C F\nUpdated two'}];
    vi.mocked(useMusic).mockReturnValue({songs: changed, populatedScales: []} as any);
    view.rerender(<SongDetailModal {...props} song={changed[0] as any} scaleContext={{...context, songs: changed}} />);
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Original one');
    view.rerender(<SongDetailModal {...props} song={changed[1] as any} scaleContext={{...context, currentIndex: 1, songs: changed}} />);
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Original two');
    view.rerender(<SongDetailModal {...props} song={changed[0] as any} scaleContext={{...context, songs: changed}} />);
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Original one');
    view.rerender(<SongDetailModal {...props} song={changed[0] as any} scaleContext={{...context, scaleId: 'scale2', songs: changed}} />);
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Updated one');
  });

  it('pins a standalone performance reader as well as scale readers', () => {
    const initial = {...mockSong, chords: 'C G\nSession content'};
    const props = {onClose: mockOnClose, onEdit: mockOnEdit, onDelete: mockOnDelete,
      onCreateScale: mockOnCreateScale, onNavigate: mockOnNavigate, openMode: 'performance' as const};
    const view = render(<SongDetailModal {...props} song={initial as any} scaleContext={null} />);
    expect(screen.getByTestId('mock-chords-viewer')).toHaveAttribute('data-pinned', 'true');
    const updated = {...initial, chords: 'C G\nNew content'};
    vi.mocked(useMusic).mockReturnValue({songs: [updated], populatedScales: []} as any);
    view.rerender(<SongDetailModal {...props} song={updated as any} scaleContext={null} />);
    expect(screen.getByTestId('reader-chart')).toHaveTextContent('Session content');
  });

});
