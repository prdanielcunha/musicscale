/** Preserve unconsumed active results, but advance through fully archived windows. */
export function libraryCursor<T>(docs: readonly T[], active: readonly T[], pageSize: number, fetchLimit: number) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || fetchLimit < pageSize) {
    throw new RangeError('Invalid library window');
  }
  return {
    lastVisible: active.length >= pageSize ? active[pageSize - 1] : docs[docs.length - 1] ?? null,
    hasMore: active.length > pageSize || docs.length === fetchLimit,
  };
}
