import i18next from 'i18next';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ptJson from '../../locales/pt.json';
import enJson from '../../locales/en.json';
import esJson from '../../locales/es.json';

const locales: Record<string, Record<string, unknown>> = {
  pt: ptJson as Record<string, unknown>,
  en: enJson as Record<string, unknown>,
  es: esJson as Record<string, unknown>,
};

let currentLanguage = 'pt';
let currentMockSnapshot: unknown = null;

// Mocks for firebase/firestore
const mockUnsubscribe = vi.fn();
let currentSnapshotCallback: ((snapshot: unknown) => void) | null = null;
const mockOnSnapshot = vi.fn((_q: unknown, callback: (snapshot: unknown) => void) => {
  currentSnapshotCallback = callback;
  if (currentMockSnapshot) {
    callback(currentMockSnapshot);
  }
  return mockUnsubscribe;
});

const mockCollection = vi.fn((_dbInstance: unknown, path: string) => ({ type: 'collection', path }));
const mockQuery = vi.fn((colRef: unknown, ...wheres: unknown[]) => ({ type: 'query', colRef, wheres }));
const mockWhere = vi.fn((field: string, op: string, value: unknown) => ({ type: 'where', field, op, value }));
const mockDoc = vi.fn((_dbInstance: unknown, path: string, id: string) => ({ type: 'doc', path, id }));
const mockUpdateDoc = vi.fn().mockResolvedValue(undefined);
const mockDeleteDoc = vi.fn().mockResolvedValue(undefined);

vi.mock('firebase/firestore', () => ({
  collection: (...args: unknown[]) => (mockCollection as (...args: unknown[]) => unknown)(...args),
  query: (...args: unknown[]) => (mockQuery as (...args: unknown[]) => unknown)(...args),
  where: (...args: unknown[]) => (mockWhere as (...args: unknown[]) => unknown)(...args),
  onSnapshot: (...args: unknown[]) => (mockOnSnapshot as (...args: unknown[]) => unknown)(...args),
  doc: (...args: unknown[]) => (mockDoc as (...args: unknown[]) => unknown)(...args),
  updateDoc: (...args: unknown[]) => (mockUpdateDoc as (...args: unknown[]) => unknown)(...args),
  deleteDoc: (...args: unknown[]) => (mockDeleteDoc as (...args: unknown[]) => unknown)(...args),
  orderBy: vi.fn(),
}));

// Mock services/firebase
vi.mock('../../services/firebase', () => ({
  db: { mockDb: true },
  auth: { mockAuth: true },
}));

// Keep the provider synthetic, but resolve plural categories with the production engine.
const translations = i18next.createInstance();
void translations.init({
  initAsync: false,
  fallbackLng: false,
  resources: Object.fromEntries(Object.entries(locales).map(([lng, translation]) => [lng, { translation }])),
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: translations.getFixedT(currentLanguage),
    i18n: {
      language: currentLanguage,
      changeLanguage: vi.fn((lng: string) => {
        currentLanguage = lng;
        return Promise.resolve();
      }),
    },
  }),
}));

interface AuthContextValue {
  user: { uid: string } | null;
  organization: { id: string } | null;
}

// Mock AuthContext
let currentAuthValue: AuthContextValue = {
  user: { uid: 'u1' },
  organization: { id: 'org-1' },
};
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => currentAuthValue,
}));

// Mock ToastContext
const mockToast = vi.fn();
vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({
    toast: mockToast,
  }),
}));

interface MusicContextValue {
  populatedScales: Array<{ id: string; date: string; time: string; eventName: string }>;
  populatedBandScales: Array<{ id: string; musicScaleId?: string }>;
}

// Mock MusicDataContext
let currentMusicValue: MusicContextValue = {
  populatedScales: [
    { id: 'scale-123', date: '2026-08-10', time: '19:00', eventName: 'Culto de Domingo' }
  ],
  populatedBandScales: [],
};
vi.mock('../../contexts/MusicDataContext', () => ({
  useMusic: () => currentMusicValue,
}));

// Mock AddToCalendarButton
vi.mock('../../components/common/AddToCalendarButton', () => ({
  default: () => <div data-testid="add-to-calendar">Add to Calendar</div>,
}));

interface DetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  notification: { title: string } | null;
  scale: { id: string } | null;
}

// Mock ScaleNotificationDetailModal to inspect props easily
vi.mock('../../components/scales/ScaleNotificationDetailModal', () => ({
  default: ({ isOpen, onClose, notification, scale }: DetailModalProps) => (
    isOpen ? (
      <div data-testid="scale-notification-detail-modal">
        <span data-testid="detail-modal-notif-title">{notification?.title}</span>
        <span data-testid="detail-modal-scale-id">{scale?.id}</span>
        <button data-testid="detail-modal-close" onClick={onClose}>Fechar</button>
      </div>
    ) : null
  ),
}));

// Import Context & Components to test
import { NotificationProvider, useNotifications } from '../../contexts/NotificationContext';
import NotificationsPage from '../../pages/NotificationsPage';

// Helper component to access notification context directly in tests
const TestContextConsumer: React.FC = () => {
  const context = useNotifications();
  return (
    <div data-testid="context-consumer">
      <span data-testid="context-unread-count">{context.unreadCount}</span>
      <button data-testid="btn-mark-read" onClick={() => { context.markAsRead('notif-1').catch(() => {}); }}>Read</button>
      <button data-testid="btn-mark-unread" onClick={() => { context.markAsUnread('notif-1').catch(() => {}); }}>Unread</button>
      <button data-testid="btn-archive" onClick={() => { context.archiveNotification('notif-1').catch(() => {}); }}>Archive</button>
      <button data-testid="btn-delete" onClick={() => { context.deleteNotification('notif-1').catch(() => {}); }}>Delete</button>
    </div>
  );
};

interface DocSnapshotData {
  id: string;
  data: () => {
    recipientId: string;
    type: string;
    title: string;
    message: string;
    isRead: boolean;
    isArchived: boolean;
    metadata?: { musicScaleId?: string };
    createdAt?: { toMillis: () => number; toDate: () => Date };
  };
}

interface MockSnapshot {
  docChanges: () => unknown[];
  forEach: (cb: (doc: DocSnapshotData) => void) => void;
}

describe('NotificationContext & NotificationsPage UI Contract Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentLanguage = 'pt';
    currentMockSnapshot = null;
    currentAuthValue = {
      user: { uid: 'u1' },
      organization: { id: 'org-1' },
    };
    currentMusicValue = {
      populatedScales: [
        { id: 'scale-123', date: '2026-08-10', time: '19:00', eventName: 'Culto de Domingo' }
      ],
      populatedBandScales: [],
    };
    currentSnapshotCallback = null;
  });

  const renderContextAndPage = () => {
    return render(
      <MemoryRouter initialEntries={['/notifications']}>
        <NotificationProvider>
          <Routes>
            <Route path="/notifications" element={
              <>
                <TestContextConsumer />
                <NotificationsPage />
              </>
            } />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>
    );
  };

  it('1, 2, 3 & 5. Listener consulta exatamente organizations/{orgId}/notifications e filtra recipientId, isArchived false', () => {
    renderContextAndPage();

    expect(mockCollection).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-1/notifications');
    
    // Check filter criteria
    expect(mockWhere).toHaveBeenCalledWith('recipientId', '==', 'u1');
    expect(mockWhere).toHaveBeenCalledWith('isArchived', '==', false);
  });

  it('4, 17, 18 & 19. Troca de organização cancela o anterior, remove os dados imediatamente e não vaza notificações', async () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/notifications']}>
        <NotificationProvider>
          <TestContextConsumer />
        </NotificationProvider>
      </MemoryRouter>
    );

    // Initial listener unsubscribe should be prepared
    expect(mockOnSnapshot).toHaveBeenCalledTimes(1);

    // Feed initial mock notifications
    const mockSnapshot1: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        cb({
          id: 'notif-org1',
          data: () => ({ recipientId: 'u1', type: 'music_scale_published', title: 'Notif Org 1', message: 'Message', isRead: false, isArchived: false })
        });
      }
    };
    if (currentSnapshotCallback) {
      currentSnapshotCallback(mockSnapshot1);
    }

    await waitFor(() => expect(screen.getByTestId('context-unread-count')).toHaveTextContent('1'));

    // Change organization
    currentAuthValue = {
      user: { uid: 'u1' },
      organization: { id: 'org-2' },
    };

    // Rerender to trigger useEffect of context
    rerender(
      <MemoryRouter initialEntries={['/notifications']}>
        <NotificationProvider>
          <TestContextConsumer />
        </NotificationProvider>
      </MemoryRouter>
    );

    // Check that previous listener is unsubscribed
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);

    // State is cleared immediately (no leaks)
    await waitFor(() => expect(screen.getByTestId('context-unread-count')).toHaveTextContent('0'));

    // New listener created for org-2
    expect(mockCollection).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-2/notifications');
  });

  it.each([10, 500, 5000])('limits rendered cards while retaining old notices and bulk actions across %i records', async size => {
    const readTime = vi.fn((index: number) => 100000 + index);
    currentMockSnapshot = {
      docChanges: () => [],
      forEach: cb => {
        for (let index = 0; index < size; index++) {
          cb({ id: 'id-' + index, data: () => ({
            recipientId: 'u1', type: 'system', title: 'Notice ' + index, message: 'Sample',
            isRead: index % 2 === 1, isArchived: false,
            createdAt: { toMillis: () => readTime(index), toDate: () => new Date(100000 + index) },
          }) });
        }
      },
    } satisfies MockSnapshot;
    renderContextAndPage();
    expect(await screen.findByTestId('notification-card-id-' + (size - 1))).toBeVisible();
    expect(readTime).toHaveBeenCalledTimes(size);
    expect(screen.getAllByTestId(/^notification-card-/)).toHaveLength(Math.min(50, size));
    expect(screen.getByTestId('context-unread-count')).toHaveTextContent(String(size / 2));
    if (size > 50) {
      expect(screen.queryByTestId('notification-card-id-0')).toBeNull();
      const range = screen.getByRole('combobox', { name: 'Intervalo de notificações' });
      fireEvent.change(range, { target: { value: String(size / 50 - 1) } });
      expect(screen.getByTestId('notification-card-id-0')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Mais antigas' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: /Selecionar Todas/ }));
      expect(screen.getByRole('status')).toHaveTextContent(String(size));
      fireEvent.click(screen.getByRole('button', { name: 'Mais recentes' }));
      expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(51);
      fireEvent.click(screen.getByRole('toolbar').querySelector('button[aria-label="Marcar como lida"]')!);
      await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalledTimes(size), { timeout: 4000 });
      expect(new Set(mockDoc.mock.calls.map(call => call[2])).size).toBe(size);
    }
  }, 15000);

  it('6. unreadCount reflete exatamente documentos não lidos', async () => {
    renderContextAndPage();

    const mockSnapshot: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        cb({ id: 'notif-1', data: () => ({ recipientId: 'u1', type: 'music_scale_published', title: 'Notif 1', message: 'M', isRead: false, isArchived: false }) });
        cb({ id: 'notif-2', data: () => ({ recipientId: 'u1', type: 'music_scale_published', title: 'Notif 2', message: 'M', isRead: true, isArchived: false }) });
        cb({ id: 'notif-3', data: () => ({ recipientId: 'u1', type: 'music_scale_published', title: 'Notif 3', message: 'M', isRead: false, isArchived: false }) });
      }
    };
    if (currentSnapshotCallback) {
      currentSnapshotCallback(mockSnapshot);
    }

    await waitFor(() => expect(screen.getByTestId('context-unread-count')).toHaveTextContent('2'));
    expect(screen.getByText('Você tem 2 notificações não lidas')).toBeInTheDocument();
  });

  it('7. markAsRead grava no caminho canônico', async () => {
    renderContextAndPage();

    fireEvent.click(screen.getByTestId('btn-mark-read'));

    expect(mockDoc).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-1/notifications', 'notif-1');
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'doc', id: 'notif-1' }),
      expect.objectContaining({ isRead: true })
    );
  });

  it('8. markAsUnread grava no caminho canônico', async () => {
    renderContextAndPage();

    fireEvent.click(screen.getByTestId('btn-mark-unread'));

    expect(mockDoc).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-1/notifications', 'notif-1');
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'doc', id: 'notif-1' }),
      expect.objectContaining({ isRead: false, readAt: null })
    );
  });

  it('9. archiveNotification grava no caminho canônico', async () => {
    renderContextAndPage();

    fireEvent.click(screen.getByTestId('btn-archive'));

    expect(mockDoc).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-1/notifications', 'notif-1');
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'doc', id: 'notif-1' }),
      expect.objectContaining({ isArchived: true })
    );
  });

  it('10. deleteNotification exclui no caminho canônico', async () => {
    renderContextAndPage();

    fireEvent.click(screen.getByTestId('btn-delete'));

    expect(mockDoc).toHaveBeenCalledWith(expect.any(Object), 'organizations/org-1/notifications', 'notif-1');
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'doc', id: 'notif-1' }),
      { isArchived: true }
    );
    expect(mockDeleteDoc).not.toHaveBeenCalled();
  });

  it('deleteNotification preserves notification in state on Firestore error', async () => {
    mockUpdateDoc.mockRejectedValueOnce(new Error('Firestore update failed'));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderContextAndPage();

    fireEvent.click(screen.getByTestId('btn-delete'));

    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalled();
    });

    expect(mockDeleteDoc).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith('Error archiving notification', expect.any(Error));
    consoleErrorSpy.mockRestore();
  });

  it('11, 12, 13, 14 & 15. Tipos de notificações são renderizados e resolvem metadados corretos da escala', async () => {
    renderContextAndPage();

    // Trigger onSnapshot with various notification types
    const mockSnapshot: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        cb({
          id: 'n1',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_assignment',
            title: 'Você foi escalado!',
            message: 'Você está escalado como Violão',
            isRead: false,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774883200000, toDate: () => new Date(1774883200000) }
          })
        });
        cb({
          id: 'n2',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_changed',
            title: 'Escala Alterada',
            message: 'Sua escala foi alterada',
            isRead: true,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774883100000, toDate: () => new Date(1774883100000) }
          })
        });
        cb({
          id: 'n3',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_cancelled',
            title: 'Escala Cancelada',
            message: 'Você foi removido da escala',
            isRead: true,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774883000000, toDate: () => new Date(1774883000000) }
          })
        });
        cb({
          id: 'n4',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_published',
            title: 'Nova Escala Publicada',
            message: 'A escala de música foi publicada',
            isRead: true,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774882900000, toDate: () => new Date(1774882900000) }
          })
        });
      }
    };
    if (currentSnapshotCallback) {
      currentSnapshotCallback(mockSnapshot);
    }

    // Verify they are all rendered in the list
    expect(await screen.findByText('Você foi escalado!')).toBeInTheDocument();
    expect(await screen.findByText('Escala Alterada')).toBeInTheDocument();
    expect(await screen.findByText('Escala Cancelada')).toBeInTheDocument();
    expect(await screen.findByText('Nova Escala Publicada')).toBeInTheDocument();
  });

  it('16. Clique abre o detalhe correto', async () => {
    renderContextAndPage();

    const mockSnapshot: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        cb({
          id: 'n1',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_assignment',
            title: 'Você foi escalado!',
            message: 'Você está escalado como Violão',
            isRead: false,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774883200000, toDate: () => new Date(1774883200000) }
          })
        });
      }
    };
    if (currentSnapshotCallback) {
      currentSnapshotCallback(mockSnapshot);
    }

    const item = await screen.findByText('Você foi escalado!');
    fireEvent.click(item);

    // Check detail modal is open with correct props
    expect(await screen.findByTestId('scale-notification-detail-modal')).toBeInTheDocument();
    expect(screen.getByTestId('detail-modal-notif-title')).toHaveTextContent('Você foi escalado!');
    expect(screen.getByTestId('detail-modal-scale-id')).toHaveTextContent('scale-123');
  });

  it('20. Traduções e interpoladores PT, EN e ES não apresentam chaves brutas', async () => {
    const mockSnapshot: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        cb({
          id: 'n1',
          data: () => ({
            recipientId: 'u1',
            type: 'music_scale_published',
            title: 'Nova Escala',
            message: 'A escala de música foi publicada',
            isRead: false,
            isArchived: false,
            metadata: { musicScaleId: 'scale-123' },
            createdAt: { toMillis: () => 1774883200000, toDate: () => new Date(1774883200000) }
          })
        });
      }
    };

    currentMockSnapshot = mockSnapshot;

    // List of languages to cycle through
    const languages = ['pt', 'en', 'es'];

    for (const lang of languages) {
      // Set the current language
      currentLanguage = lang;

      // Render/Rerender component to reflect translation change
      const { rerender } = render(
        <MemoryRouter initialEntries={['/notifications']}>
          <NotificationProvider>
            <Routes>
              <Route path="/notifications" element={
                <>
                  <TestContextConsumer />
                  <NotificationsPage />
                </>
              } />
            </Routes>
          </NotificationProvider>
        </MemoryRouter>
      );

      // Fetch the unread count msg element or text using robust matcher
      const matches = screen.getAllByText((content) => {
        const lower = content.toLowerCase();
        return lower.includes('notific') || lower.includes('unread') || lower.includes('lida') || lower.includes('leída');
      });
      expect(matches.length).toBeGreaterThan(0);
      for (const match of matches) {
        expect(match.textContent).not.toContain('{{');
        expect(match.textContent).not.toContain('}}');
      }
    }
  });

  it('bulk delete archives every selected notification and removes them from the inbox', async () => {
    renderContextAndPage();

    const mockSnapshot: MockSnapshot = {
      docChanges: () => [],
      forEach: (cb) => {
        for (const id of ['bulk-1', 'bulk-2']) {
          cb({
            id,
            data: () => ({
              recipientId: 'u1',
              type: 'system',
              title: `Notification ${id}`,
              message: 'Bulk delete regression',
              isRead: false,
              isArchived: false,
              createdAt: { toMillis: () => 1774883200000, toDate: () => new Date(1774883200000) }
            })
          });
        }
      }
    };

    currentSnapshotCallback?.(mockSnapshot);
    expect(await screen.findByTestId('notification-card-bulk-1')).toBeInTheDocument();
    expect(screen.getByTestId('notification-card-bulk-2')).toBeInTheDocument();

    const toolbar = screen.getByRole('toolbar', { name: 'Ações de notificações' });
    const selectAllButton = toolbar.querySelector('button');
    expect(selectAllButton).not.toBeNull();
    fireEvent.click(selectAllButton as HTMLButtonElement);

    const deleteButton = toolbar.querySelector('button[aria-label="Excluir"]');
    expect(deleteButton).not.toBeNull();
    fireEvent.click(deleteButton as HTMLButtonElement);

    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalledTimes(2));
    for (const [, payload] of mockUpdateDoc.mock.calls) {
      expect(payload).toEqual({ isArchived: true });
    }
    await waitFor(() => expect(screen.queryByTestId('notification-card-bulk-1')).not.toBeInTheDocument());
    expect(screen.queryByTestId('notification-card-bulk-2')).not.toBeInTheDocument();
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
  });

});
