import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { curationTranslations } from '../../locales/curation';
describe('Revision queue UI contract', () => {
  it('adds the updated songs view without routing proposals through new-song approval', () => {
    const page = readFileSync('pages/CurationPage.tsx','utf8');
    const queue = readFileSync('components/curation/LibraryRevisionQueue.tsx','utf8');
    expect(page).toContain("filter === 'updated' ? <LibraryRevisionQueue />");
    expect(queue).toContain('/api/curation/revision-proposals');
    expect(queue).not.toContain('/api/curation/approve');
    expect(queue).toContain('publicationEnabled');
    expect(queue).toContain('reviewDigest: preview.reviewDigest');
    for (const locale of Object.values(curationTranslations)) {
      expect(locale.filters.updated).toBeTruthy();
      expect(locale.revisions.status.awaiting_authorization).toBeTruthy();
      expect(locale.revisions.errors.RIGHTS_REVIEW_REQUIRED).toBeTruthy();
    }
  });
});
