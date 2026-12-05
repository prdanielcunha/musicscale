import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Entry and administration fine polish', () => {
  it('connects password reset to the existing service with generic feedback', () => {
    const source = read('pages/LoginPage.tsx');
    expect(source).toContain('onClick={() => void handlePasswordReset()}');
    expect(source).toContain('sendResetEmail(address)');
    expect(source).toContain('err?.code === "auth/user-not-found" ? "sent" : "error"');
    expect(source).toContain('autoComplete={isRegister ? "new-password" : "current-password"}');
    for (const locale of ['pt', 'en', 'es']) expect(JSON.parse(read('locales/' + locale + '.json')).auth.resetFeedback.sent).toBeTruthy();
  });
  it('labels onboarding fields and preserves the create handler', () => {
    const source = read('pages/TenantOnboarding.tsx');
    expect(source).toContain('htmlFor="tenant-org-name"');
    expect(source).toContain('aria-invalid={slugAvailable === false}');
    expect(source).toContain('onClick={handleCreateOrg}');
  });
  it('preserves existing administration and billing handlers', () => {
    expect(read('pages/DatabasePage.tsx')).toContain('aria-pressed={isSelected}');
    expect(read('pages/PlansPage.tsx')).toContain('onClick={handleRedirectToBilling}');
    expect(read('pages/BackupPage.tsx')).toContain('onClick={selectAllExport}');
  });
});
