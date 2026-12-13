import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '../../types';
import { LiveRepertoireSearchDialog } from '../../components/songs/LiveRepertoireSearchDialog';
import { premiumV2Translations } from '../../locales/premiumV2';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, string | number>) => {
    const path = key.split('.').pop() as keyof typeof premiumV2Translations.pt.liveSearch;
    const value = key.startsWith('premiumV2.liveSearch.') ? premiumV2Translations.pt.liveSearch[path] : key;
    return Object.entries(options || {}).reduce((text, [name, replacement]) => text.replace('{{' + name + '}}', String(replacement)), value);
  } }),
}));

afterEach(cleanup);
function song(id: string, title: string, extra: Partial<Song> = {}): Song {
  return { id, title, organizationId: 'org_a', artist: 'Banda', key: 'C',
    status: 'active', tagIds: [], lyrics: 'Cantamos no ensaio', chords: 'C G',
    chordsUrl: '', videoUrl: '', createdAt: '2026-12-01T00:00:00Z', lastPlayed: null,
    createdBy: { uid: 'test', displayName: 'Test', photoURL: null }, ...extra };
}

describe('Live repertoire search dialog', () => {
  it('selects the exact occurrence rather than replacing scale order', () => {
    const a = song('a', 'Canção da escala');
    const onSelect = vi.fn();
    render(<LiveRepertoireSearchDialog isOpen organizationId="org_a" library={[a]}
      scaleSongs={[a, { ...a, selectedKey: 'D' }]} currentIndex={0} onClose={vi.fn()} onSelect={onSelect} />);
    expect(screen.getByRole('dialog', { name: 'Buscar música' })).toBeVisible();
    const second = screen.getByRole('button', { name: 'Abrir Canção da escala, posição 2' });
    fireEvent.click(second);
    expect(onSelect).toHaveBeenCalledWith({ kind: 'scale', index: 1 });
  });
  it('searches local songs outside the scale and rejects another organization', async () => {
    const local = song('local', 'Esperança local');
    const other = song('other', 'Esperança externa', { organizationId: 'org_b' });
    const onSelect = vi.fn(), onClose = vi.fn();
    const props = { isOpen: true, library: [local, other], scaleSongs: [], currentIndex: 0, onSelect, onClose };
    const view = render(<LiveRepertoireSearchDialog {...props} organizationId="org_a" />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'esperanca' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir Esperança local do repertório' })).toBeEnabled());
    expect(screen.queryByText('Esperança externa')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Esperança local do repertório' }));
    expect(onSelect).toHaveBeenCalledWith({ kind: 'repertoire', song: local });
    view.rerender(<LiveRepertoireSearchDialog {...props} organizationId="org_b" />);
    expect(screen.queryByText('Esperança local')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
  it('opens temporary local lyrics without changing the scale and returns to search', async () => {
    const local = song('local', 'Esperança local');
    const onSelect = vi.fn(), onClose = vi.fn();
    render(<LiveRepertoireSearchDialog isOpen organizationId="org_a" library={[local]}
      scaleSongs={[]} currentIndex={0} onSelect={onSelect} onClose={onClose} previewOutsideScale preferredFormat="lyrics" />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'esperanca' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir Esperança local do repertório' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Esperança local do repertório' }));
    expect(screen.getByTestId('live-repertoire-preview')).toBeVisible();
    expect(screen.getByText('Cantamos no ensaio')).toBeVisible();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar à busca' }));
    expect(screen.getByRole('searchbox')).toHaveValue('esperanca');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps one idempotency key for a retry and only confirms a server-confirmed insertion', async () => {
    const local = song('local', 'Esperança local');
    const original = song('old', 'Canção da escala');
    const onSaveInsertion = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ changed: true, reconciled: true });
    render(<LiveRepertoireSearchDialog isOpen organizationId="org_a" library={[local, original]}
      scaleSongs={[original]} currentIndex={0} onSelect={vi.fn()} onClose={vi.fn()} previewOutsideScale
      onSaveInsertion={onSaveInsertion} canInsertNext />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'esperanca' } });
    const open = await screen.findByRole('button', { name: 'Abrir Esperança local do repertório' });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar como próxima' }));
    await screen.findByText('Não foi possível confirmar a gravação. Tente novamente com a mesma ação.');
    expect(screen.queryByText('Música incluída na escala.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar como próxima' }));
    await screen.findByText('Música incluída na escala.');
    expect(onSaveInsertion).toHaveBeenCalledTimes(2);
    expect(onSaveInsertion.mock.calls[0][2]).toBe(onSaveInsertion.mock.calls[1][2]);
  });

  it('adjusts a temporary chart without saving or mutating the repertoire', async () => {
    const local = song('local', 'Esperança local', { chords: '[Verso]\nC G Am F\nCantamos no ensaio' });
    const original = JSON.stringify(local);
    const onSaveInsertion = vi.fn(), onSelect = vi.fn();
    render(<LiveRepertoireSearchDialog isOpen organizationId="org_a" library={[local]}
      scaleSongs={[]} currentIndex={0} onSelect={onSelect} onClose={vi.fn()} previewOutsideScale onSaveInsertion={onSaveInsertion} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'esperanca' } });
    const open = await screen.findByRole('button', { name: 'Abrir Esperança local do repertório' });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    expect(screen.getByTestId('live-preview-key')).toHaveTextContent('C');
    fireEvent.click(screen.getByRole('button', { name: 'Subir um semitom temporário' }));
    expect(screen.getByTestId('live-preview-key').querySelector('[data-musical-note]')).toHaveAttribute('data-musical-note', expect.stringMatching(/^(C#|Db)$/));
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar texto temporário' }));
    expect(screen.getByTestId('live-preview-scroll').querySelector('[style*="font-size: 22px"]')).not.toBeNull();
    expect(JSON.stringify(local)).toBe(original);
    expect(onSaveInsertion).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar à busca' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir Esperança local do repertório' }));
    expect(screen.getByTestId('live-preview-key').querySelector('[data-musical-note]')).toHaveAttribute('data-musical-note', 'C');
  });

  it('has complete translated labels in all three languages', () => {
    const keys = Object.keys(premiumV2Translations.pt.liveSearch);
    for (const language of ['pt', 'en', 'es'] as const) {
      const copy = premiumV2Translations[language].liveSearch;
      expect(Object.keys(copy)).toEqual(keys);
      expect(Object.values(copy).every(value => value.trim().length > 0)).toBe(true);
    }
  });
});
