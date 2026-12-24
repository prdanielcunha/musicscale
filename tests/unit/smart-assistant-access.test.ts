import { describe, expect, it } from 'vitest';
import { canAccessSmartAssistant } from '../../lib/smartAssistant/access';

describe('smart assistant production gate', () => {
  it('allows only global platform administrators in production', () => {
    expect(canAccessSmartAssistant({ isGlobalAdmin: true })).toBe(true);
    expect(canAccessSmartAssistant({ isGlobalAdmin: false })).toBe(false);
    expect(canAccessSmartAssistant({})).toBe(false);
  });

  it('never lets the build flag open production by itself', () => {
    expect(canAccessSmartAssistant({ e2eEnabled: true })).toBe(false);
    expect(canAccessSmartAssistant({ isGlobalAdmin: false, e2eEnabled: true })).toBe(false);
  });

  it('keeps fictional E2E access available only in E2E mode', () => {
    expect(canAccessSmartAssistant({ e2eMode: true, e2eEnabled: true })).toBe(true);
    expect(canAccessSmartAssistant({ e2eMode: true, e2eEnabled: false })).toBe(false);
    expect(canAccessSmartAssistant({ e2eMode: false, e2eEnabled: true })).toBe(false);
  });
});
