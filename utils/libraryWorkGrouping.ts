import type { GlobalSong } from '../types';

/** No inferred relation from a title, artist, language or content fingerprint. */
export function verifiedWorkId(song:Pick<GlobalSong,'musicIdentity'>):string|null {
  const identity=song.musicIdentity;
  return identity?.schemaVersion===1 && identity.resolution==='verified' &&
    typeof identity.workId==='string' && identity.workId.length>0 && identity.workId.length<=512 &&
    !/[\/\x00-\x1f\x7f]/.test(identity.workId) ? identity.workId : null;
}

export function isLibrarySongAvailable(song:GlobalSong,now=Date.now()):boolean {
  return song.status==='active' && song.rightsStatus!=='restricted' && song.rightsStatus!=='removed' &&
    !(typeof song.rightsValidUntil==='number' && song.rightsValidUntil<=now);
}

export function groupLibraryResults<T extends {song:GlobalSong}>(results:readonly T[]) {
  const groups=new Map<string,T[]>();
  for(const result of results){
    const work=verifiedWorkId(result.song);
    const groupKey=work?'work:'+work:'song:'+result.song.id;
    const group=groups.get(groupKey);
    if(group)group.push(result);else groups.set(groupKey,[result]);
  }
  // Group order follows the highest ranked member; member order stays unchanged.
  // Every record remains independently selectable/importable.
  return [...groups.values()].flatMap(group=>group.map((result,index)=>({
    ...result,groupStart:index===0 && group.length>1,groupSize:group.length
  })));
}

export function selectRelatedVersions(songs:readonly GlobalSong[],workId:string,excludeId:string,now=Date.now()):GlobalSong[]{
  const seen=new Set<string>([excludeId]);
  return songs.filter(song=>{
    if(seen.has(song.id)||verifiedWorkId(song)!==workId||!isLibrarySongAvailable(song,now))return false;
    seen.add(song.id);return true;
  });
}
