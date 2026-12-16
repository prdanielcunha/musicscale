import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Role picker localization and search accessibility', () => {
  const source = fs.readFileSync('pages/UsersPage.tsx', 'utf8');
  const modal = source.slice(source.indexOf('const AddUsersToRoleModal:'), source.indexOf('interface UserManagementViewProps'));
  const keys = ['title', 'empty', 'no_role', 'invite', 'add'];
  it('uses translated labels and an accessible search input', () => {
    for (const key of keys) expect(modal).toContain('t("users.role_picker.' + key + '"');
    expect(modal).toContain('aria-label={t("users.members_search")}');
    expect(modal).toContain('placeholder={t("users.members_search")}');
    expect(modal).toContain('t("common.cancel")');
    expect(modal).not.toContain('Nenhum outro usuário encontrado.');
  });
  it('keeps long translated footer actions wrapped and at least 44px high', () => {
    expect(modal).toContain('flex flex-wrap justify-between items-center gap-3');
    expect(modal).toContain('flex flex-wrap items-center justify-end gap-2 ml-auto');
    expect(modal.match(/size="sm" className="min-h-11"/g)).toHaveLength(2);
  });
  it.each(['pt', 'en', 'es'])('provides all picker strings in %s', lang => {
    const locale = JSON.parse(fs.readFileSync('locales/' + lang + '.json', 'utf8'));
    const labels = locale.users.role_picker;
    expect(Object.keys(labels).sort()).toEqual([...keys].sort());
    for (const key of keys) expect(labels[key].trim()).not.toBe('');
    expect(labels.title).toContain('{{role}}');
    expect(labels.add).toContain('{{count}}');
    expect(locale.users.members_search.trim()).not.toBe('');
  });
});
