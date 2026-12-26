export interface SmartAssistantAccessInput {
  /** Usuário autenticado (sessão válida no app). */
  isAuthenticated?: boolean;
  /** Organização efetiva resolvida para o usuário. */
  hasOrganization?: boolean;
  /** Papel global canônico já resolvido pelo AuthContext. */
  isGlobalAdmin?: boolean;
  /** Somente o ambiente E2E local pode usar a flag de teste. */
  e2eMode?: boolean;
  /** Flag histórica do rascunho; nunca abre produção sozinha. */
  e2eEnabled?: boolean;
}

/**
 * Acesso ao assistente de ajuda (beta.4, decisão de Daniel em 26/12/2026).
 *
 * O botão e a ajuda são liberados para todo usuário autenticado com
 * organização efetiva, em qualquer papel. Visitante deslogado, ou sem
 * organização, continua sem assistente e sem dado de organização. A flag
 * de build só é honrada junto do modo E2E local.
 */
export function canAccessSmartAssistant(input: SmartAssistantAccessInput): boolean {
  if (input.isAuthenticated === true && input.hasOrganization === true) return true;
  return input.e2eMode === true && input.e2eEnabled === true;
}

/**
 * Métricas, banco de dúvidas (leitura), fila de aprendizado e exportação
 * são somente do administrador global/CEO. Nenhuma flag de build abre
 * isso: a leitura de `assistant_cases` também é travada nas Rules
 * (`allow read: if isSystemAdmin()`).
 */
export function canViewSmartAssistantMetrics(input: SmartAssistantAccessInput): boolean {
  return input.isGlobalAdmin === true;
}

export function canAccessSmartAssistantFromEnv(input: {
  isAuthenticated?: boolean;
  hasOrganization?: boolean;
}): boolean {
  return canAccessSmartAssistant({
    ...input,
    e2eMode: import.meta.env.VITE_E2E_MODE === 'true',
    e2eEnabled: import.meta.env.VITE_SMART_ASSISTANT_ENABLED === 'true',
  });
}
