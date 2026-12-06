import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ConfirmationModal from '../../components/common/ConfirmationModal';
import { premiumV2Translations } from '../../locales/premiumV2';

afterEach(cleanup);
describe('Operational confirmation feedback', () => {
  it('provides an accessible dialog name and error feedback while allowing retry', () => {
    const onConfirm = vi.fn(), onClose = vi.fn();
    render(<ConfirmationModal isOpen title="Excluir formação?" message="Confira." errorMessage="Falha. Tente novamente." onConfirm={onConfirm} onClose={onClose} confirmText="Excluir" cancelText="Cancelar" />);
    expect(screen.getByRole('dialog', { name: 'Excluir formação?' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Falha. Tente novamente.');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not dismiss a pending destructive operation with Escape or backdrop', () => {
    const onClose = vi.fn();
    render(<ConfirmationModal isOpen isLoading title="Excluir?" message="Confira." onConfirm={vi.fn()} onClose={onClose} confirmText="Excluir" cancelText="Cancelar" />);
    const dialog = screen.getByRole('dialog', { name: 'Excluir?' });
    dialog.focus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.pointerDown(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  });

  it('ships complete localized error and confirmation labels', () => {
    for (const lang of ['pt', 'en', 'es'] as const) {
      const locale = premiumV2Translations[lang];
      expect(locale.library.subscriptionInactive).toBeTruthy();
      expect(locale.library.singleImportError).toBeTruthy();
      expect(locale.library.crossOrgImportSuccess).toBeTruthy();
      expect(locale.confirmation.confirm).toBeTruthy();
      expect(locale.confirmation.wait).toBeTruthy();
      expect(locale.confirmation.fixedScaleDeleteError).toBeTruthy();
    }
  });
});
