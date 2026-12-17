import { createHash } from 'node:crypto';
import { normalizeLyrics } from '../../utils/songDiscovery/lyricsNormalization.js';
import { normalizeTitle } from '../../utils/songDiscovery/titleNormalization.js';
import { normalizeArtist } from '../../utils/songDiscovery/artistNormalization.js';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const str=(v:unknown)=>typeof v==='string'?v:'';
export const RIGHTS_BLOCK_COLLECTION='globalLibraryRightsBlocks';

/** Matching evidence, not an ownership determination. Metadata matches require manual clearance.
 * Use SHA-256 rather than the non-cryptographic discovery fingerprint.
 * Examine both separately stored lyrics and lyrics extracted from chord charts.
 */
export function rightsRestrictionKeys(song:any):string[] {
  const title=normalizeTitle(str(song.title)).normalizedTitle;
  const artists=normalizeArtist(str(song.artist)).slice().sort();
  const keys=new Set<string>();
  if(title&&artists.length)keys.add('metadata_'+hash(JSON.stringify([title,artists])));
  for(const field of ['lyrics','chords']) {
    const lyrics=normalizeLyrics(str(song[field]));
    if(lyrics&&lyrics.split(/\s+/).length>=12)keys.add('lyrics_'+hash(lyrics));
  }
  return [...keys];
}

export async function assertNoRightsRestriction(db:any,tx:any,song:any):Promise<void> {
  const keys=rightsRestrictionKeys(song);
  const results=await Promise.all(keys.map(key=>tx.get(db.collection(RIGHTS_BLOCK_COLLECTION).doc(key))));
  if(results.some(doc=>doc.exists))throw new Error('RIGHTS_RESTRICTION_REVIEW_REQUIRED');
}

export function isRightsRestricted(song:any):boolean {
  return song?.rightsStatus==='restricted'||song?.rightsStatus==='removed'||
    (typeof song?.rightsValidUntil==='number'&&song.rightsValidUntil<=Date.now());
}
