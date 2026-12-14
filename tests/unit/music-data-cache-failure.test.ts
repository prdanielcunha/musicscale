import { expect, it, vi } from 'vitest';
import { musicDataStorage, readMusicDataCache, writeMusicDataCache } from '../../lib/musicDataCache';

it('distinguishes exhausted quota from unavailable storage and keeps the last valid entry', () => {
  const storage = window.localStorage;
  expect(writeMusicDataCache(storage, 'u', 'o', { songs: [1] })).toBe('saved');
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('quota', 'QuotaExceededError');
  });
  try {
    expect(writeMusicDataCache(storage, 'u', 'o', { songs: [2] })).toBe('quota');
    expect(readMusicDataCache(storage, 'u', 'o').data).toEqual({ songs: [1] });
    expect(writeMusicDataCache(null, 'u', 'o', {})).toBe('unavailable');
  } finally {
    set.mockRestore();
  }
});

it('treats an inaccessible storage property as a cache miss', () => {
  const get = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  try {
    expect(readMusicDataCache(musicDataStorage(), 'u', 'o').status).toBe('miss');
  } finally {
    get.mockRestore();
  }
});
