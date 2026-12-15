import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
describe('Team and tuner fine polish', () => {
  it('exposes native member selection without double row activation', () => {
    const source = read('pages/UsersPage.tsx');
    expect(source).toContain('onChange={() => toggleUser(u.uid)}');
    expect(source).toContain('onClick={(event) => event.stopPropagation()}\n                      onChange={() => handleUserSelect(user.uid)}');
    expect(source).toContain('min-h-11 min-w-0 max-w-full');
  });
  it('announces invitation choices and labels the generated link', () => {
    const source = read('components/team/CanonicalHubInviteModal.tsx');
    expect(source).toContain('aria-pressed={inviteMode === "email"}');
    expect(source).toContain('aria-pressed={inviteMode === "link"}');
    expect(source).toContain('aria-pressed={selected}');
    expect(source).toContain('htmlFor="generated-team-invite-link"');
  });
  it('preserves tuner iframe permissions and announces loading', () => {
    const source = read('components/nesttuner/NestTunerEmbed.tsx');
    expect(source).toContain('allow="microphone; autoplay; fullscreen"');
    expect(source).toContain('role="status"');
    expect(source).toContain('motion-reduce:animate-none');
  });
});
