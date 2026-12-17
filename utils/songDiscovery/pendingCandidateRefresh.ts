import { createHash } from 'node:crypto';
import { extractSongIdentity } from './identityGenerator.js';
import { sourceSnapshotDigest } from './sourceRevisionFingerprint.js';
import type { SongSnapshot } from './types.js';

const str = (v:unknown) => typeof v==='string'?v:'';
const languages = new Set(['pt','en','es','other','unknown']);
export const pendingSourceQueueId = (organizationId:string,songId:string) =>
  createHash('sha256').update(JSON.stringify([organizationId,songId])).digest('hex');

/** Only approved musical fields. Do not copy private links, notes or owner metadata. */
export function makeRefreshedSnapshot(source:any):SongSnapshot {
  const title=str(source.title),artist=str(source.artist),lyrics=str(source.lyrics),chords=str(source.chords);
  if(!title.trim()||title.length>200||artist.length>200||lyrics.length>5000||chords.length>15000)throw new Error('INVALID_CONTENT');
  const sections=Array.isArray(source.sections)?source.sections:[];
  if(sections.length>50||sections.some((v:unknown)=>typeof v!=='string'||v.length>250))throw new Error('INVALID_CONTENT');
  return {title,artist,lyrics,chords,sections:sections.slice(),key:str(source.originalKey)||str(source.key),
    bpm:typeof source.bpm==='number'&&Number.isFinite(source.bpm)?source.bpm:null,
    rhythm:str(source.rhythm).slice(0,250),version:str(source.version).slice(0,250),
    language:languages.has(source.language)?source.language:'unknown',chordsUrl:'',videoUrl:''};
}
export function planPendingCandidateRefresh(candidate:any,occurrence:any,source:any,expectedDigest:string) {
  if(!candidate||candidate.status!=='pending_review'||candidate.occurrenceCount!==1||candidate.organizationCount!==1)
    throw new Error('SINGLETON_REVIEW_REQUIRED');
  if(!occurrence?.source?.organizationId||!occurrence?.source?.songId||
     occurrence.discovery?.sourceSnapshotDigest!==expectedDigest)throw new Error('REVISION_CHANGED');
  if(!source||source.organizationId!==occurrence.source.organizationId||source.originGlobalSongId||
     source.deleted||source.archived||source.isDraft||source.sourceType==='medley')throw new Error('SOURCE_UNAVAILABLE');
  const digest=sourceSnapshotDigest(source);
  if(digest===expectedDigest)throw new Error('NO_CHANGES');
  const snapshot=makeRefreshedSnapshot(source);
  const identity=JSON.parse(JSON.stringify(extractSongIdentity(snapshot)));
  if(!identity.normalizedTitle)throw new Error('INVALID_CONTENT');
  return {snapshot,identity,digest,queueId:pendingSourceQueueId(occurrence.source.organizationId,occurrence.source.songId)};
}
