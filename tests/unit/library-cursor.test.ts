import { expect, it } from 'vitest';
import { libraryCursor } from '../../utils/libraryCursor';

it('advances past archived windows and terminates on empty snapshots', () => {
  const docs = Array.from({ length: 40 }, (_, id) => ({ id }));
  expect(libraryCursor(docs, [], 30, 40)).toEqual({ lastVisible: docs[39], hasMore: true });
  expect(libraryCursor([], [], 30, 40)).toEqual({ lastVisible: null, hasMore: false });
  expect(() => libraryCursor(docs, docs, 0, 40)).toThrow();
});

it('resumes at the last consumed song when the final window has extra active rows', () => {
  const docs = Array.from({ length: 39 }, (_, id) => ({ id }));
  expect(libraryCursor(docs, docs.slice(4), 30, 40)).toEqual({ lastVisible: docs[33], hasMore: true });
});
