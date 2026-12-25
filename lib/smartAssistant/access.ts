export interface SmartAssistantAccessInput {
  /** Papel global canônico já resolvido pelo AuthContext. */
  isGlobalAdmin?: boolean;
  /** Somente o ambiente E2E local pode usar a flag de teste. */
  e2eMode?: boolean;
  /** Flag histórica do rascunho; nunca abre produção sozinha. */
  e2eEnabled?: boolean;
}

/**
 * Gate inicial de produção do assistente.
 *
 * Fora do E2E local, somente administrador global da plataforma vê o
 * assistente. Líderes, administradores de organização e usuários comuns
 * continuam sem acesso nesta etapa. A flag de build só é honrada junto do
 * modo E2E, para que uma variável definida por engano em produção não abra
 * o recurso para todos.
 */
export function canAccessSmartAssistant(input: SmartAssistantAccessInput): boolean {
  if (input.isGlobalAdmin === true) return true;
  return input.e2eMode === true && input.e2eEnabled === true;
}

export function canAccessSmartAssistantFromEnv(isGlobalAdmin?: boolean): boolean {
  return canAccessSmartAssistant({
    isGlobalAdmin,
    e2eMode: import.meta.env.VITE_E2E_MODE === 'true',
    e2eEnabled: import.meta.env.VITE_SMART_ASSISTANT_ENABLED === 'true',
  });
}
