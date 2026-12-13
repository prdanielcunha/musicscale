import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import LibraryPage from '../../pages/LibraryPage';
import * as libraryService from '../../services/globalLibraryService';
vi.mock('../../services/globalLibraryService', async () => ({
  ...await vi.importActual<typeof import('../../services/globalLibraryService')>('../../services/globalLibraryService'),
  getGlobalSongs: vi.fn(),
  getGlobalLibraryMetrics: vi.fn(),
}));
import * as AuthContext from '../../contexts/AuthContext';
import * as MusicDataContext from '../../contexts/MusicDataContext';
import * as CapabilityHook from '../../hooks/useCapability';
import * as ApiContext from '../../contexts/ApiContext';
import * as StarterPackHook from '../../hooks/useStarterPackAllowance';
import * as ToastContext from '../../contexts/ToastContext';
import * as ModalContext from '../../contexts/ModalContext';
vi.mock('../../contexts/ModalContext', () => ({
  useModals: () => ({ openSongForm: vi.fn(), openAiSongImport: vi.fn() })
}));


vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ toast: vi.fn(), showToast: vi.fn(), hideToast: vi.fn() }),
  ToastProvider: ({ children }: any) => <div>{children}</div>
}));


vi.mock('../../hooks/useStarterPackAllowance', () => ({
  useStarterPackAllowance: () => ({ allowance: null, loading: false, error: null, refreshAllowance: vi.fn(), starterPack: [] })
}));


vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultLabel: string) => typeof defaultLabel === "string" ? defaultLabel : key,
  }),
}));

const mockSetSearchParams = vi.fn();
let searchParamsMock = new URLSearchParams();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useSearchParams: () => [searchParamsMock, mockSetSearchParams]
  };
});

afterEach(() => { cleanup(); });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  searchParamsMock = new URLSearchParams();
  vi.mocked(libraryService.getGlobalSongs).mockResolvedValue({ songs: [], lastVisible: undefined, hasMore: false } as Awaited<ReturnType<typeof libraryService.getGlobalSongs>>);
  vi.mocked(libraryService.getGlobalLibraryMetrics).mockResolvedValue({ total: 0, completa: 0, cifra: 0, letra: 0 });
  
  vi.spyOn(AuthContext, 'useAuth').mockReturnValue({ organization: { id: 'org_1' } } as any);
  vi.spyOn(AuthContext, 'useFeatures').mockReturnValue({ canAccessGlobalLibrary: () => true } as any);
  vi.spyOn(MusicDataContext, 'useMusic').mockReturnValue({ localSongs: [] } as any);
  vi.spyOn(CapabilityHook, 'useCapability').mockReturnValue({ hasCapability: () => true });
  
  // mock window.scrollTo
  window.scrollTo = vi.fn();

  vi.spyOn(ApiContext, 'useApi').mockReturnValue({} as any);
  vi.spyOn(StarterPackHook, 'useStarterPackAllowance').mockReturnValue({ allowance: null, loading: false, error: null, refreshAllowance: vi.fn(), starterPack: [] });

});

describe('LibraryPage intent=import', () => {
  it('1. /library normal não muda filtro', () => {
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    expect(mockSetSearchParams).not.toHaveBeenCalled();
  });

  it('2, 3, 4, 5. intent=import processa e limpa URL', async () => {
    searchParamsMock.set('intent', 'import');
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    
    await waitFor(() => {
      expect(mockSetSearchParams).toHaveBeenCalled();
    });
    
    // Check that it's called with new params not containing intent
    const callArgs = mockSetSearchParams.mock.calls[0];
    const newParams = callArgs[0] as URLSearchParams;
    expect(newParams.has('intent')).toBe(false);
    expect(callArgs[1]).toEqual({ replace: true });
    
    // Wait for the setTimeout focus
    await new Promise(r => setTimeout(r, 150));
    
    // Check search input focus
    const input = screen.getByPlaceholderText(/Buscar por música/i);
    expect(document.activeElement).toBe(input);
  });
  
  it('8. acesso negado não cria bypass', async () => {
    vi.spyOn(AuthContext, 'useFeatures').mockReturnValue({ canAccessGlobalLibrary: () => false } as any);
    searchParamsMock.set('intent', 'import');
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    
    await waitFor(() => {
      // It should not focus if access is denied
      expect(mockSetSearchParams).not.toHaveBeenCalled();
    });
  });
});

describe('LibraryPage async navigation', () => {
  it('retries the failed first page with the exact term and clears the error', async () => {
    const load = vi.mocked(libraryService.getGlobalSongs);
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    const input = screen.getByPlaceholderText(/Buscar por música/i);
    load.mockRejectedValueOnce(new Error('offline'));
    fireEvent.change(input, { target: { value: 'Cântico de ensaio' } });
    const retry = await screen.findByRole('button', { name: 'libraryWindow.retry' });
    expect(load).toHaveBeenLastCalledWith('Cântico de ensaio', undefined, 30);
    expect(input).toHaveValue('Cântico de ensaio');
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByText('libraryWindow.retry')).toBeNull());
    expect(load).toHaveBeenCalledTimes(3);
    expect(load.mock.calls[2]).toEqual(load.mock.calls[1]);
    expect(input).toHaveValue('Cântico de ensaio');
    expect(await screen.findByText('libraryWindow.limit')).toBeVisible();
  });

  it('settles a pending search and initial metrics after unmount without issuing another request', async () => {
    let finishSongs!: (value: Awaited<ReturnType<typeof libraryService.getGlobalSongs>>) => void;
    let finishMetrics!: (value: Awaited<ReturnType<typeof libraryService.getGlobalLibraryMetrics>>) => void;
    vi.mocked(libraryService.getGlobalSongs).mockImplementationOnce(() => new Promise(resolve => { finishSongs = resolve; }));
    vi.mocked(libraryService.getGlobalLibraryMetrics).mockImplementationOnce(() => new Promise(resolve => { finishMetrics = resolve; }));
    const view = render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    await waitFor(() => expect(libraryService.getGlobalSongs).toHaveBeenCalledTimes(1));
    expect(libraryService.getGlobalLibraryMetrics).toHaveBeenCalled();
    view.unmount();
    await act(async () => {
      finishSongs({ songs: [], lastVisible: undefined, hasMore: false } as Awaited<ReturnType<typeof libraryService.getGlobalSongs>>);
      finishMetrics({ total: 12, completa: 5, cifra: 6, letra: 7 });
    });
    expect(libraryService.getGlobalSongs).toHaveBeenCalledTimes(1);
  });
});
