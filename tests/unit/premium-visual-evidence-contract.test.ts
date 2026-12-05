import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Visual evidence follow-up', () => {
  it('reserves mobile heading width and avoids overlap with global save feedback', () => {
    const dashboard = read('pages/DashboardPage.tsx');
    expect(dashboard).toContain('flex flex-col items-stretch gap-3 sm:flex-row');
    const app = read('PrivateApp.tsx');
    expect(app.indexOf('<SyncConfidenceLayer />')).toBeGreaterThan(app.indexOf('<Header onMenuClick={openMobileSidebar} />'));
    expect(app.indexOf('<SyncConfidenceLayer />')).toBeLessThan(app.indexOf('<main'));
    const sync = read('components/common/SyncConfidenceLayer.tsx');
    expect(sync).toContain('role="status"');
    expect(sync).not.toContain('fixed top-6');
    expect(sync).toContain('useState<TransientStatus | null>(null)');
    expect(sync).toContain('persistent ?? notice');
    expect(sync).toContain('clearTimer');
    expect(read('components/layout/Header.tsx')).toContain('case "/notifications": return t("nav.notifications"');
  });
});
