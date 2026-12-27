import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pt from '../../locales/pt.json';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'pt-BR' },
    t: (key: string, options?: Record<string, unknown>) => {
      let value: unknown = pt as Record<string, unknown>;
      for (const part of key.split('.')) value = (value as Record<string, unknown>)?.[part];
      let text = typeof value === 'string' ? value : key;
      for (const [name, replacement] of Object.entries(options || {})) {
        text = text.replace(`{{${name}}}`, String(replacement));
      }
      return text;
    },
  }),
}));

import { Beta7StudioPanel } from '../../components/assistant/Beta7StudioPanel';
import type { FixedBandScale, Scale, Song, UserProfile } from '../../types';

const songs: Song[] = ['Santo Santo', 'Grandes Coisas', 'Teu Amor'].map((title, index) => ({
  id: `s${index + 1}`, organizationId: 'org-1', title, artist: '', key: 'G',
  selectedKey: 'G', bpm: 72, status: 'active', tagIds: [], lyrics: title,
  chords: `[G] ${title}`, chordsUrl: '', videoUrl: '',
  createdAt: '2026-01-01T00:00:00Z', lastPlayed: null,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
}));
const users: UserProfile[] = [{
  uid: 'maria', displayName: 'Maria Silva', email: 'm@x.com', photoURL: null,
  organizationId: 'org-1', roleId: 'musician', specialtyIds: ['vocal'],
}];
const formations: FixedBandScale[] = [{
  id: 'fixa-1', name: 'Equipe Domingo',
  assignments: [{ userId: 'maria', instrumentId: 'vocal' }],
  createdBy: { uid: 'leader', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
}];
const scales: Scale[] = [{
  id: 'scale-1', organizationId: 'org-1', date: '2026-12-20', time: '18:00',
  status: 'published', observations: '', songIds: ['s1'],
  eventTypeId: 'culto', locationId: 'igreja', bandScaleId: 'band-1',
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
}];
const props = {
  organizationId: 'org-1', canManageScales: true, canManageMembers: true,
  canManageSongs: true, users,
  instruments: [{ id: 'vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' as const }],
  formations, scales,
  bandScales: [{
    id: 'band-1', organizationId: 'org-1',
    assignments: [{ userId: 'maria', instrumentId: 'vocal' }],
    createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
    createdAt: '2026-01-01T00:00:00Z',
  }],
  songs,
  eventTypes: [{ id: 'culto', name: 'Culto' } as never],
  locations: [{ id: 'igreja', name: 'Igreja' } as never],
  onLog: vi.fn(),
};

afterEach(() => cleanup());

describe('assistente beta.7 (UI)', () => {
  it('domingo pronto mostra prévia e só salva rascunho após aprovar; publicar é separado', async () => {
    const createBandSnapshot = vi.fn(async () => 'band-new');
    const createScaleDraft = vi.fn(async () => 'scale-new');
    const publishScale = vi.fn(async () => undefined);
    render(<Beta7StudioPanel {...props} mode="sunday" actions={{
      createFixedFormation: vi.fn(async () => 'fixa-new'),
      listFixedFormations: vi.fn(async () => formations),
      createBandSnapshot, createScaleDraft,
      linkScales: vi.fn(async () => undefined),
      getScale: vi.fn(async () => ({
        ...scales[0], id: 'scale-new', status: 'draft' as const, bandScaleId: 'band-new',
      })),
      getBandScale: vi.fn(async () => ({
        ...props.bandScales[0], id: 'band-new',
      })),
      createSong: vi.fn(async () => 'song-new'),
      publishScale,
    }} />);
    expect(screen.getByText('Domingo pronto em 1 minuto')).toBeTruthy();
    expect(screen.getByText(/Equipe Domingo/)).toBeTruthy();
    expect(createScaleDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar e salvar rascunho' }));
    await waitFor(() => expect(createScaleDraft).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Rascunho salvo/)).toBeTruthy();
    expect(publishScale).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Publicar agora' })).toBeTruthy();
  });
  it('relatório mostra memória da igreja e compartilhar', () => {
    render(<Beta7StudioPanel {...props} mode="report" organizationName="Igreja Central" />);
    expect(screen.getByText(/Relatório do ministro/)).toBeTruthy();
    expect(screen.getByText('Memória da igreja')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar relatório/ })).toBeTruthy();
  });
  it('onboarding cria junto com confirmação por gravação', async () => {
    const createFixedFormation = vi.fn(async () => 'fixa-new');
    render(<Beta7StudioPanel {...props} mode="onboarding"
      formations={[]} scales={[]} songs={[]} actions={{
        createFixedFormation,
        listFixedFormations: vi.fn(async () => []),
        createBandSnapshot: vi.fn(async () => 'band-new'),
        createScaleDraft: vi.fn(async () => 'scale-new'),
        linkScales: vi.fn(async () => undefined),
        getScale: vi.fn(async () => null),
        getBandScale: vi.fn(async () => null),
        createSong: vi.fn(async () => 'song-new'),
        publishScale: vi.fn(async () => undefined),
      }} />);
    expect(screen.getByText('Vamos criar junto')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Maria Silva/));
    expect(createFixedFormation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar formação assim' }));
    await waitFor(() => expect(createFixedFormation).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Formação salva.')).toBeTruthy();
  });
});
