import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pt from '../../locales/pt.json';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const path = key.split('.');
      let value: unknown = pt as Record<string, unknown>;
      for (const part of path) {
        value = (value as Record<string, unknown>)?.[part];
      }
      let text = typeof value === 'string' ? value : key;
      for (const [name, replacement] of Object.entries(options || {})) {
        text = text.replace(`{{${name}}}`, String(replacement));
      }
      return text;
    },
  }),
}));

import { CreateStudioPanel, type CreateStudioActions } from '../../components/assistant/CreateStudioPanel';
import type { FixedBandScale, Instrument, Song, UserProfile } from '../../types';

const instruments: Instrument[] = [
  { id: 'org__voice.vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' },
  { id: 'org__instrument.drums', key: 'instrument.drums', name: 'Bateria', category: 'Instrumento' },
];
const users: UserProfile[] = [
  {
    uid: 'maria', displayName: 'Maria Silva', email: 'maria@example.com',
    photoURL: null, organizationId: 'org-1', roleId: 'musician',
    specialtyIds: ['org__voice.vocal'],
  },
  {
    uid: 'joao', displayName: 'João Pedro', email: 'joao@example.com',
    photoURL: null, organizationId: 'org-1', roleId: 'musician',
    specialtyIds: ['org__instrument.drums'],
  },
];
const formations: FixedBandScale[] = [{
  id: 'fix-1', name: 'Equipe Domingo',
  assignments: [
    { userId: 'maria', instrumentId: 'org__voice.vocal' },
    { userId: 'joao', instrumentId: 'org__instrument.drums' },
  ],
  createdBy: { uid: 'leader', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00.000Z',
}];
const songs: Song[] = [{
  id: 'song-1', organizationId: 'org-1', title: 'Santo Santo', artist: '',
  key: 'G', status: 'active', tagIds: [], lyrics: '', chords: '',
  chordsUrl: '', videoUrl: '', createdAt: '2025-01-01T00:00:00.000Z',
  lastPlayed: null,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
}];

const makeActions = (): CreateStudioActions => ({
  createFixedFormation: vi.fn(async () => 'fix-new'),
  listFixedFormations: vi.fn(async () => formations),
  createBandSnapshot: vi.fn(async () => 'band-1'),
  createScaleDraft: vi.fn(async () => 'scale-1'),
  linkScales: vi.fn(async () => undefined),
  getScale: vi.fn(async () => ({
    id: 'scale-1', date: '2026-12-27', status: 'draft' as const,
    observations: '', songIds: ['song-1'], eventTypeId: 'culto',
    locationId: 'igreja', bandScaleId: 'band-1',
    createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
    createdAt: '2026-01-01T00:00:00.000Z',
  })),
  getBandScale: vi.fn(async () => ({
    id: 'band-1', assignments: formations[0].assignments,
    createdBy: formations[0].createdBy, createdAt: formations[0].createdAt,
  })),
  createSong: vi.fn(async () => 'song-new'),
  publishScale: vi.fn(async () => undefined),
});

const renderPanel = (actions = makeActions()) => render(
  <CreateStudioPanel
    mode="scale"
    organizationId="org-1"
    canManageScales
    canManageMembers
    canManageSongs
    users={users}
    instruments={instruments}
    formations={formations}
    scales={[]}
    bandScales={[]}
    songs={songs}
    eventTypes={[{ id: 'culto', name: 'Culto de Domingo' }]}
    locations={[{ id: 'igreja', name: 'Igreja Central' }]}
    actions={actions}
    onLog={vi.fn()}
    onBack={vi.fn()}
  />,
);

afterEach(() => cleanup());

describe('assistente de criação (UI)', () => {
  it('pedir → entendi assim → fixa encontrada → prévia → salvar rascunho', async () => {
    const actions = makeActions();
    renderPanel(actions);
    fireEvent.change(screen.getByLabelText('Criar uma escala'), {
      target: { value: 'monta a escala de domingo com a Maria no vocal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Entendi assim/ }));
    expect(await screen.findByText('Achei nas escalas fixas')).toBeTruthy();
    expect(screen.getByText(/Equipe Domingo/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta formação' }));
    expect(await screen.findByText('Qual culto é esse?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Escolher as músicas' }));
    fireEvent.click(await screen.findByRole('button', { name: /Santo Santo/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confira antes de salvar/ }));
    expect(await screen.findByText(/salvar como rascunho/)).toBeTruthy();
    // Nada gravou antes da confirmação da prévia.
    expect(actions.createScaleDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar assim' }));
    await waitFor(() => expect(actions.createScaleDraft).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Pronto, salvei como rascunho/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Publicar e avisar a equipe/ })).toBeTruthy();
    expect(actions.publishScale).not.toHaveBeenCalled();
  });

  it('pessoa fora da fixa vê os três caminhos', async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText('Criar uma escala'), {
      target: { value: 'monta a escala com o João no vocal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Entendi assim/ }));
    expect(await screen.findByText(/ainda não está em nenhuma escala fixa/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /aproveitando a equipe de domingo/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /do zero/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Só este culto/ })).toBeTruthy();
  });

  it('adicionar música oferece IA existente (Pro) e atualizar sem sobrescrever', async () => {
    const actions = makeActions();
    actions.updateSong = vi.fn(async () => undefined);
    actions.getSong = vi.fn(async () => songs[0]);
    const onOpenAiImport = vi.fn();
    render(
      <CreateStudioPanel
        mode="song"
        initialText={'Santo Santo\nG              D\nSanto, santo, santo é o Senhor\nEm             C\nDeus todo-poderoso\nG              D\nQue era, é e há de vir'}
        organizationId="org-1"
        canManageScales
        canManageMembers
        canManageSongs
        users={users}
        instruments={instruments}
        formations={formations}
        scales={[]}
        bandScales={[]}
        songs={songs}
        eventTypes={[{ id: 'culto', name: 'Culto de Domingo' }]}
        locations={[{ id: 'igreja', name: 'Igreja Central' }]}
        actions={actions}
        onLog={vi.fn()}
        onBack={vi.fn()}
        onOpenAiImport={onOpenAiImport}
        aiImportAllowed={false}
      />,
    );
    const aiButton = screen.getByRole('button', { name: /Cola aqui a cifra\/letra que eu organizo/ });
    expect(aiButton.textContent).toContain('Pro');
    fireEvent.click(aiButton);
    expect(onOpenAiImport).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Organizar/ }));
    expect(await screen.findByText(/Já existe “Santo Santo” no repertório/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Atualizar “Santo Santo” com essa cifra/ }));
    expect(actions.updateSong).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar atualização' }));
    await waitFor(() => expect(actions.updateSong).toHaveBeenCalledTimes(1));
    expect(actions.createSong).not.toHaveBeenCalled();
  });
});
