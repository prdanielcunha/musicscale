import {scoreIdentity} from '../../utils/scoreMetadata';

/** Merge a storage snapshot with locally acknowledged descriptors without losing either.
 * Identity includes metadata because identical bytes may represent distinct named parts.
 * Later descriptors win, including normalized MIME metadata.
 */
export function mergeScoreDescriptors<T extends Parameters<typeof scoreIdentity>[0]>(stored: readonly T[], current: readonly T[]): T[] {
  const merged = new Map<string,T>();
  for (const item of [...stored,...current]) merged.set(scoreIdentity(item), item);
  return [...merged.values()];
}
