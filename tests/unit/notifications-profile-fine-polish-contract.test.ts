import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
describe('Notification and profile fine polish', () => {
  it('reserves space for mobile notification text and preserves actions', () => {
    const source = read('pages/NotificationsPage.tsx');
    expect(source).toContain('grid-cols-[auto_minmax(0,1fr)]');
    expect(source).toContain('col-start-2 flex min-w-0 flex-wrap');
    expect(source).toContain('handleNotificationClick(notification)');
    expect(read('components/layout/NotificationBell.tsx')).toContain('h-11 w-11 shrink-0');
  });
  it('labels and manages focus in the scale notification detail', () => {
    const source = read('components/scales/ScaleNotificationDetailModal.tsx');
    expect(source).toContain('aria-modal="true" aria-labelledby={titleId}');
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('previous?.isConnected');
    expect(source).toContain('env(safe-area-inset-bottom)');
  });
  it('exposes profile photo, language and specialty controls without changing data handlers', () => {
    const source = read('pages/ProfilePage.tsx');
    expect(source).toContain('onClick={() => fileInputRef.current?.click()}');
    expect(source).toContain('aria-pressed={isSelected}');
    expect(source).toContain('aria-pressed={i18n.language.split("-")[0] === locale.code}');
    expect(source).toContain('handleUpdateMemberRole(member.uid, e.target.value)');
  });
});
