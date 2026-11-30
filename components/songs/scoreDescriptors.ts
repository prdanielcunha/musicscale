/** Merge a storage snapshot with locally acknowledged descriptors without losing either.
 * Identity includes name because the backend may associate the same file bytes with multiple names.
 * Later descriptors win, including normalized MIME metadata.
 */
export function mergeScoreDescriptors<T extends {id:string;name:string}>(stored: readonly T[], current: readonly T[]): T[] {
  const merged = new Map<string,T>();
  for (const item of [...stored,...current]) merged.set(JSON.stringify([item.id,item.name]), item);
  return [...merged.values()];
}
