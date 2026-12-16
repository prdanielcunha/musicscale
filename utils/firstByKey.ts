/** Index a single authorized snapshot, preserving Array.find's first-match semantics. */
export function firstByKey<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T> {
  const result = new Map<K, T>();
  for (const item of items) {
    const key = keyOf(item);
    if (!result.has(key)) result.set(key, item);
  }
  return result;
}
