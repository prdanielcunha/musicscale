import { describe, expect, it } from 'vitest';
import { favoriteStorageKey, parseFavoriteIds } from '../../hooks/useSongFavorites';
describe('personal favorites', () => {
  it('isolates user and organization and disables support mode', () => {
    expect(favoriteStorageKey('a','one')).not.toBe(favoriteStorageKey('b','one'));
    expect(favoriteStorageKey('a','one')).not.toBe(favoriteStorageKey('a','two'));
    expect(favoriteStorageKey('a','one',true)).toBeNull();
    expect(favoriteStorageKey(undefined,'one')).toBeNull();
  });
  it('deduplicates valid identifiers and rejects corrupt data', () => {
    expect([...parseFavoriteIds('["a","a","b",null,4,""]')]).toEqual(['a','b']);
    expect([...parseFavoriteIds('broken')]).toEqual([]);
  });
});
