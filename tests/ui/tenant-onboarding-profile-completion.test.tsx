import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import pt from '../../locales/pt.json';

const { entry } = vi.hoisted(() => ({ entry: { withoutOrganization: false } }));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'user-1', getIdToken: vi.fn() },
    userProfile: { uid: 'user-1', roleId: 'owner' },
    organization: entry.withoutOrganization ? null : {
      id: 'org-bootstrap',
      name: 'My Workspace',
      slug: 'org-bootstrap',
      city: null,
      state: null,
      onboardingState: 'pending_profile',
    },
    subscription: entry.withoutOrganization ? null : { status: 'trialing', plan: 'pro' },
    refreshAuthData: vi.fn(),
    isSupportMode: false,
  }),
}));

vi.mock('react-i18next', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-i18next')>(),
  useTranslation: () => ({
    i18n: { language: 'pt' },
    t: (key: string) => pt.tenantEntry[key.split('.')[1] as keyof typeof pt.tenantEntry] ?? key,
  }),
}));

vi.mock('../../services/firestoreService', () => ({
  seedDefaultRolesForOrg: vi.fn(),
  seedDefaultInstrumentsForOrg: vi.fn(),
  seedDefaultTagsForOrg: vi.fn(),
  seedDefaultEventTypesForOrg: vi.fn(),
  seedDefaultLocationsForOrg: vi.fn(),
}));

import TenantOnboarding from '../../pages/TenantOnboarding';

describe('TenantOnboarding bootstrap profile completion', () => {
  it('does not treat the placeholder Hub slug as completed onboarding', async () => {
    render(<MemoryRouter><TenantOnboarding /></MemoryRouter>);

    expect(screen.getByText('Complete seu Cadastro')).toBeInTheDocument();
    expect(screen.getByText('Informe os dados da sua igreja para preparar o MusicScale.')).toBeInTheDocument();

    await waitFor(() => {
      const nameInput = screen.getByPlaceholderText('Ex: Igreja Central / Banda Viva') as HTMLInputElement;
      expect(nameInput.value).toBe('');
    });

    expect(screen.queryByText('Voltar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar Configuração' })).toBeDisabled();
  });

  it('offers a free trial and a team access request to users without an organization', () => {
    entry.withoutOrganization = true;
    try {
      render(<MemoryRouter><TenantOnboarding /></MemoryRouter>);

      expect(screen.getByRole('button', { name: 'Começar 7 dias grátis' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Solicitar vínculo' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Comprar Assinatura' })).not.toBeInTheDocument();
    } finally {
      entry.withoutOrganization = false;
    }
  });
});
