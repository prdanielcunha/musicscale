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

const mkSong = (id: string, title: string, key: string): Song => ({
  id, organizationId: 'org-1', title, artist: '', key, selectedKey: key,
  bpm: 72, status: 'active', tagIds: [], lyrics: title, chords: `[${key}] ${title}`,
  chordsUrl: '', videoUrl: '', createdAt: '2026-01-01T00:00:00Z', lastPlayed: null,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
});
const songs = [
  mkSong('s1', 'A Boa Parte', 'E'), mkSong('s2', 'Grande É o Senhor', 'A'),
  mkSong('s3', 'Santo Pra Sempre', 'F'), mkSong('s4', 'A Bênção', 'Bb'),
  mkSong('s5', 'Oceanos', 'D'), mkSong('s6', 'Teu Amor Não Falha', 'G'),
  mkSong('s7', 'Vem Espírito Santo', 'C'), mkSong('s8', 'Agnus Dei', 'Eb'),
];
const mkUser = (uid: string, name: string, specialtyIds: string[]): UserProfile => ({
  uid, displayName: name, email: `${uid}@x.com`, photoURL: null,
  organizationId: 'org-1', roleId: 'musician', specialtyIds,
});
const users = [
  mkUser('lucas', 'Lucas', ['violao']), mkUser('rafael', 'Rafael', ['violao']),
  mkUser('matheus', 'Matheus', ['bateria']), mkUser('luciana', 'Luciana', ['vocal']),
  mkUser('ana', 'Ana', ['vocal']), mkUser('maria', 'Maria', ['teclado']),
];
const formations: FixedBandScale[] = [{
  id: 'fixa-1', name: 'Equipe Domingo',
  assignments: [
    { userId: 'lucas', instrumentId: 'violao' },
    { userId: 'matheus', instrumentId: 'bateria' },
    { userId: 'luciana', instrumentId: 'vocal' },
  ],
  createdBy: { uid: 'leader', displayName: 'Líder' } as FixedBandScale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
}];
// Histórico real da igreja: domingo 18:30 e quarta 20:00 (nada genérico).
const mkScale = (id: string, date: string, time: string): Scale => ({
  id, organizationId: 'org-1', date, time,
  status: 'published', observations: '', songIds: ['s1', 's2'],
  eventTypeId: 'culto', locationId: 'igreja', bandScaleId: 'band-1',
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
});
const scales: Scale[] = [
  mkScale('scale-1', '2026-12-20', '18:30'),
  mkScale('scale-2', '2026-12-13', '18:30'),
  mkScale('scale-3', '2026-12-23', '20:00'),
  mkScale('scale-4', '2026-12-16', '20:00'),
];
const props = {
  organizationId: 'org-1', canManageScales: true, canManageMembers: true,
  canManageSongs: true, users,
  instruments: [
    { id: 'violao', name: 'Violão', category: 'Cordas' as const },
    { id: 'bateria', name: 'Bateria', category: 'Percussão' as const },
    { id: 'vocal', name: 'Vocal', category: 'Voz' as const },
    { id: 'teclado', name: 'Teclado', category: 'Teclas' as const },
  ],
  formations, scales,
  bandScales: [{
    id: 'band-1', organizationId: 'org-1',
    assignments: formations[0].assignments,
    createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
    createdAt: '2026-01-01T00:00:00Z',
  }],
  songs,
  eventTypes: [{ id: 'culto', name: 'Culto' } as never],
  locations: [{ id: 'igreja', name: 'Igreja' } as never],
  onLog: vi.fn(),
};
const actions = () => ({
  createFixedFormation: vi.fn(async () => 'fixa-new'),
  listFixedFormations: vi.fn(async () => formations),
  createBandSnapshot: vi.fn(async () => 'band-new'),
  createScaleDraft: vi.fn(async () => 'scale-new'),
  linkScales: vi.fn(async () => undefined),
  getScale: vi.fn(async () => ({ ...scales[0], id: 'scale-new', status: 'draft' as const })),
  getBandScale: vi.fn(async () => ({ ...props.bandScales[0], id: 'band-new' })),
  createSong: vi.fn(async () => 'song-new'),
  publishScale: vi.fn(async () => undefined),
});

afterEach(() => cleanup());

describe('domingo pronto editável (UI)', () => {
  it('remove/adiciona pessoa (função repetida) e música, reordena e presença acompanha', () => {
    render(<Beta7StudioPanel {...props} mode="sunday" actions={actions()} />);
    expect(screen.getByText('Lucas')).toBeTruthy();
    expect(screen.getByText(/ninguém respondeu ainda.*3 aguardando/)).toBeTruthy();

    // Remover pessoa pelo x.
    fireEvent.click(screen.getByRole('button', { name: 'Remover Matheus da sugestão' }));
    expect(screen.queryByText('Matheus')).toBeNull();
    expect(screen.getByText(/2 aguardando/)).toBeTruthy();

    // Adicionar segundo violão (mesma função, outra pessoa real).
    fireEvent.click(screen.getByRole('button', { name: /Adicionar pessoa/ }));
    fireEvent.change(screen.getByLabelText('Escolher pessoa'), { target: { value: 'rafael' } });
    fireEvent.change(screen.getByLabelText('Função'), { target: { value: 'violao' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(screen.getByRole('button', { name: 'Remover Rafael da sugestão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remover Lucas da sugestão' })).toBeTruthy();
    expect(screen.getByText(/3 aguardando/)).toBeTruthy();

    // Remover música, adicionar outra do repertório e reordenar.
    const firstTitle = screen.getAllByText(/^1\./)[0].textContent || '';
    const removeButtons = screen.getAllByRole('button', { name: /Remover .* da sugestão/ });
    fireEvent.click(removeButtons[removeButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar música/ }));
    const songSelect = screen.getByLabelText('Escolher do repertório') as HTMLSelectElement;
    expect(songSelect.options.length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(screen.getAllByText(/^1\./)[0].textContent).toBe(firstTitle);
    const secondBefore = screen.getAllByText(/^2\./)[0].textContent;
    fireEvent.click(screen.getAllByRole('button', { name: /^Descer/ })[0]);
    expect(screen.getAllByText(/^2\./)[0].textContent).not.toBe(secondBefore);
  });

  it('nova sugestão por bloco e completa; atalho do histórico muda ensaio e rascunho', async () => {
    const acts = actions();
    render(<Beta7StudioPanel {...props} mode="sunday" actions={acts} />);
    const songsBefore = screen.getAllByText(/^\d+\./).map((el) => el.textContent).join('|');
    fireEvent.click(screen.getByRole('button', { name: /Nova sugestão de músicas/ }));
    const songsAfter = screen.getAllByText(/^\d+\./).map((el) => el.textContent).join('|');
    expect(songsAfter).not.toBe(songsBefore);
    // Bloco de integrantes intacto ao trocar só músicas.
    expect(screen.getByText('Lucas')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Nova sugestão completa/ }));
    expect(screen.getByText('Integrantes')).toBeTruthy();

    // Atalhos só do histórico: quarta 20:00 existe; genéricos não.
    expect(screen.queryByRole('button', { name: /· 09:00/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /· 18:00/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /· 19:30/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /quarta-feira.*· 20:00/i }));
    expect(screen.getAllByText(/quarta-feira/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Ensaio sugerido/)).toBeTruthy();

    // Salvar grava rascunho editado; publicar continua separado.
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar e salvar rascunho' }));
    await waitFor(() => expect(acts.createScaleDraft).toHaveBeenCalledTimes(1));
    const draftInput = (acts.createScaleDraft.mock.calls as unknown[][])[0][0] as {
      date: string; time?: string; songIds: string[];
    };
    expect(draftInput.time).toBe('20:00');
    expect(new Date(`${draftInput.date}T12:00:00Z`).getUTCDay()).toBe(3);
    expect(draftInput.songIds.length).toBeGreaterThan(0);
    expect(acts.publishScale).not.toHaveBeenCalled();
  });

  it('avisa escala existente no horário e não oferece salvar por cima', () => {
    // Data do próximo domingo calculada como o painel faz.
    const now = new Date();
    const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
    const delta = (7 - base.getUTCDay()) % 7 || 7;
    const sundayDate = new Date(base.getTime() + delta * 86400000).toISOString().slice(0, 10);
    const existing: Scale = {
      ...scales[0], id: 'scale-existente', date: sundayDate, time: '18:30',
    };
    render(<Beta7StudioPanel {...props} mode="sunday"
      scales={[...scales, existing]} actions={actions()}
      responsesByScaleId={{ 'scale-existente': [{ userId: 'lucas', status: 'accepted' }] }} />);
    expect(screen.getByText(/Já existe uma escala/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aprovar e salvar rascunho' })).toBeNull();
    expect(screen.getByText(/1 confirmou/)).toBeTruthy();
  });
  it('sem histórico não sugere horário nenhum: só escolha manual', () => {
    render(<Beta7StudioPanel {...props} mode="sunday" scales={[]} actions={actions()} />);
    expect(screen.getByText(/Ainda não há cultos criados para sugerir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /· \d{2}:\d{2}/ })).toBeNull();
    expect((screen.getByLabelText('Data do culto') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Horário do culto') as HTMLInputElement).value).toBe('');
  });
});
