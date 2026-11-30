import { describe, expect, it, vi } from 'vitest';
import { fetchOrgCollection } from '../../lib/firestore-utils';

vi.mock('../../services/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: vi.fn(async () => ({
    docs: [
      {
        id: 'persisted-role-123',
        data: () => ({
          id: 'role_dummy_musician',
          name: 'Músico / Vocal',
          organizationId: 'org-1',
        }),
      },
    ],
  })),
}));

describe('MusicScale role catalog', () => {
  it('uses the document ID for a role with a legacy embedded ID', async () => {
    await expect(fetchOrgCollection('roles', 'org-1')).resolves.toEqual([
      { id: 'persisted-role-123', name: 'Músico / Vocal', organizationId: 'org-1' },
    ]);
  });
});
