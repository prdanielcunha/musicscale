import { describe, expect, it } from 'vitest';
import {
  canAccessSmartAssistant,
  canViewSmartAssistantMetrics,
} from '../../lib/smartAssistant/access';

describe('smart assistant access (beta.4: liberado para todos os logados)', () => {
  it('allows any authenticated user with an effective organization, in any role', () => {
    expect(canAccessSmartAssistant({ isAuthenticated: true, hasOrganization: true })).toBe(true);
    expect(canAccessSmartAssistant({ isAuthenticated: true, hasOrganization: true, isGlobalAdmin: false })).toBe(true);
    expect(canAccessSmartAssistant({ isAuthenticated: true, hasOrganization: true, isGlobalAdmin: true })).toBe(true);
  });

  it('keeps signed-out visitors and users without organization out', () => {
    expect(canAccessSmartAssistant({})).toBe(false);
    expect(canAccessSmartAssistant({ isAuthenticated: false, hasOrganization: true })).toBe(false);
    expect(canAccessSmartAssistant({ isAuthenticated: true, hasOrganization: false })).toBe(false);
    expect(canAccessSmartAssistant({ hasOrganization: true })).toBe(false);
    expect(canAccessSmartAssistant({ isAuthenticated: true })).toBe(false);
  });

  it('never lets the build flag open production by itself', () => {
    expect(canAccessSmartAssistant({ e2eEnabled: true })).toBe(false);
    expect(canAccessSmartAssistant({ isAuthenticated: false, e2eEnabled: true })).toBe(false);
  });

  it('keeps fictional E2E access available only in E2E mode', () => {
    expect(canAccessSmartAssistant({ e2eMode: true, e2eEnabled: true })).toBe(true);
    expect(canAccessSmartAssistant({ e2eMode: true, e2eEnabled: false })).toBe(false);
    expect(canAccessSmartAssistant({ e2eMode: false, e2eEnabled: true })).toBe(false);
  });

  it('restricts metrics, case reading, learning queue and export to global admin/CEO only', () => {
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: true })).toBe(true);
    expect(canViewSmartAssistantMetrics({ isGlobalAdmin: false })).toBe(false);
    expect(canViewSmartAssistantMetrics({})).toBe(false);
    expect(canViewSmartAssistantMetrics({ isAuthenticated: true, hasOrganization: true })).toBe(false);
    expect(canViewSmartAssistantMetrics({ e2eMode: true, e2eEnabled: true })).toBe(false);
    expect(canViewSmartAssistantMetrics({ e2eEnabled: true })).toBe(false);
  });
});
