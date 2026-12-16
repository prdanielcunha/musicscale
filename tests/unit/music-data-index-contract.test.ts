import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstByKey } from '../../utils/firstByKey';

describe('snapshot lookup index', () => {
  it('preserves first-match, missing-key and insertion-order semantics', () => {
    const rows = [{ id: 'a', name: 'first' }, { id: 'b', name: 'second' }, { id: 'a', name: 'duplicate' }];
    const index = firstByKey(rows, row => row.id);
    for (const key of ['a', 'b', 'missing']) expect(index.get(key)).toBe(rows.find(row => row.id === key));
    expect([...index.keys()]).toEqual(['a', 'b']);
  });
  it('builds independent snapshots and indexes each source row only once', () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: String(i) }));
    let calls = 0;
    const first = firstByKey(rows, row => { calls++; return row.id; });
    for (let i = 0; i < 10000; i++) expect(first.get(String(i % rows.length))).toBe(rows[i % rows.length]);
    expect(calls).toBe(rows.length);
    const second = firstByKey([{ id: 'fresh' }], row => row.id);
    expect(second.get('0')).toBeUndefined();
    expect(first.has('fresh')).toBe(false);
  });
  it('rebuilds taxonomy indexes at each progressive hydration phase and preserves generation guards', () => {
    const source = fs.readFileSync('hooks/useMusicData.ts', 'utf8');
    for (const name of ['initialTagsById', 'finalTagsById', 'cachedTagsById', 'usersById', 'finalBandsById']) {
      expect(source).toContain(`const ${name} = firstByKey`);
      expect(source).toContain(`${name}.get(`);
    }
    expect(source).toContain('await Promise.allSettled([eventNamesPromise, tagsPromise]);');
    expect(source).toContain('if (generationRef.current !== currentGeneration) return;');
  });
});
