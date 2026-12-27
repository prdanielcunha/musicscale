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

import { CompleteStudioPanel } from '../../components/assistant/CompleteStudioPanel';
import type { Scale, Song } from '../../types';

const songs: Song[] = ['Santo Santo', 'Grandes Coisas'].map((title, index) => ({
  id: `s${index + 1}`, organizationId: 'org-1', title, artist: '', key: 'G',
  selectedKey: 'G', bpm: 72, status: 'active', tagIds: [],
  lyrics: `${title}\nSanto é o Senhor`,
  chords: '[Verso]\nG D\nSanto é o Senhor\nEm C\nDeus todo-poderoso',
  chordsUrl: '', videoUrl: '', createdAt: '2026-01-01T00:00:00Z',
  lastPlayed: null, originGlobalSongId: index ? 'global-1' : undefined,
  createdBy: { uid: 'leader', displayName: 'Líder' } as Song['createdBy'],
}));
const scales: Scale[] = [{
  id: 'scale-1', organizationId: 'org-1', date: '2099-12-27', time: '18:00',
  status: 'published', observations: '', songIds: ['s1', 's2'],
  eventTypeId: 'culto', locationId: 'igreja',
  createdBy: { uid: 'leader', displayName: 'Líder' } as Scale['createdBy'],
  createdAt: '2026-01-01T00:00:00Z',
}];

afterEach(() => cleanup());

describe('assistente completo (UI)', () => {
  it('medley mostra prévia e só salva após confirmação', async () => {
    const saveMedley = vi.fn(async () => undefined);
    render(<CompleteStudioPanel mode="medley" organizationId="org-1"
      canManageScales canManageMembers users={[]} instruments={[]}
      scales={scales} songs={songs} actions={{ saveMedley }}
      onLog={vi.fn()} onBack={vi.fn()} onNavigate={vi.fn()} />);
    expect(screen.getByText('Medley inteligente')).toBeTruthy();
    expect(screen.getByText('Biblioteca Viva')).toBeTruthy();
    expect(saveMedley).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar assim' }));
    await waitFor(() => expect(saveMedley).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/medley salvo/)).toBeTruthy();
  });
  it('convite prepara prévia e link sem enviar escondido', async () => {
    const createInviteLink = vi.fn(async () => 'https://musicscale.millionsnest.com/join/org-1?token=x');
    render(<CompleteStudioPanel mode="inviteSmart" organizationId="org-1"
      canManageScales canManageMembers users={[]}
      instruments={[{ id: 'vocal', key: 'voice.vocal', name: 'Vocal', category: 'Voz' }]}
      scales={scales} songs={songs} actions={{ createInviteLink }}
      onLog={vi.fn()} onBack={vi.fn()} onNavigate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Convite inteligente'), {
      target: { value: 'convida a Ana Souza ana@email.com como vocal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Entendi assim/ }));
    expect(await screen.findByText(/não envia e-mail nem WhatsApp/)).toBeTruthy();
    expect(createInviteLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Criar link de convite' }));
    await waitFor(() => expect(createInviteLink).toHaveBeenCalledTimes(1));
  });
});
