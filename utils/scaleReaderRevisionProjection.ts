import type { PopulatedSong, Scale } from '../types';
import { applyScaleSongSettings,getEffectiveKey } from './scaleSongSettings';

export type ReaderRevisionResponse={revisionId:string;content:Partial<PopulatedSong>;offlineAllowedUntil?:number};
export function unavailableReaderSong(song:PopulatedSong,revisionId=song.readerRevisionId):PopulatedSong {
  return {...song,lyrics:'',chords:'',chordsUrl:'',videoUrl:'',tabs:[],sections:[],readerRevisionId:revisionId,
    readerRevisionUnavailable:true,readerRevisionOfflineAllowedUntil:0};
}
/** The lease is deliberately checked at cache read and write. Never turn a
 * historical pinned chart into an unbounded offline copy. */
export function sanitizeCachedReaderSong(song:PopulatedSong,now=Date.now()):PopulatedSong {
  if(!song.readerRevisionId)return song;
  return song.readerRevisionUnavailable||!song.readerRevisionOfflineAllowedUntil||
    song.readerRevisionOfflineAllowedUntil<=now?unavailableReaderSong(song):song;
}
/** Preserve the song identity/settings while removing all reader material if
 * the exact server-owned version cannot currently be resolved. */
export function projectScaleReaderSong(song:PopulatedSong,scale:Pick<Scale,'readerRevisionIds'|'songSettings'>,version?:ReaderRevisionResponse|null){
  if(!scale.readerRevisionIds)return applyScaleSongSettings(song,scale.songSettings?.[song.id]);
  const revisionId=Object.hasOwn(scale.readerRevisionIds,song.id)?scale.readerRevisionIds[song.id]:undefined;
  if(!revisionId||!version||version.revisionId!==revisionId)
    return unavailableReaderSong(song,revisionId);
  const v=version.content;
  // The chart key belongs to the pinned material, not the current repertoire.
  // Local preferences (effective key / per-scale BPM) are applied afterwards.
  const metadata={...(song.metadata||{})};
  for(const key of ['chordContentKey','shapeKey','normalizedToConcertKey'])delete metadata[key];
  const pinned={...song,title:v.title??song.title,artist:v.artist??song.artist,lyrics:v.lyrics??'',chords:v.chords??'',
    chordsUrl:v.chordsUrl??'',videoUrl:v.videoUrl??'',tabs:v.tabs??[],sections:v.sections??[],
    key:v.key??'',selectedKey:v.selectedKey??'',originalKey:v.originalKey??'',bpm:v.bpm??null,
    metadata:{...metadata,...v.metadata},readerRevisionId:revisionId,readerRevisionUnavailable:false,
    readerRevisionOfflineAllowedUntil:version.offlineAllowedUntil??0};
  return applyScaleSongSettings(pinned,{key:scale.songSettings?.[song.id]?.key||getEffectiveKey(song),
    bpm:scale.songSettings?.[song.id]?.bpm??song.bpm});
}
