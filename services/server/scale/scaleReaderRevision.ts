import { createHash } from 'node:crypto';
import type { Scale, Song } from '../../../types.js';
import { assertNoRightsRestriction, isRightsRestricted } from '../libraryRightsGuard.js';
import { applyScaleSongSettings,getEffectiveKey } from '../../../utils/scaleSongSettings.js';

export const SCALE_READER_REVISIONS='scaleReaderRevisions';
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
const validRevision=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
const text=(v:unknown)=>typeof v==='string'?v:'';
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):
  value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,v])=>[key,canonical(v)])):value;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
export const scaleReaderPinningEnabled=()=>process.env.MUSICSCALE_SCALE_READER_PINNING_ENABLED==='true';

function projectTabs(input:Song['tabs']){
  return Array.isArray(input)?input.map(tab=>({
    section:text(tab?.section),content:text(tab?.content),referenceKey:text(tab?.referenceKey),
    ...(tab?.setup?{setup:{
      ...(Array.isArray(tab.setup.tuning)?{tuning:tab.setup.tuning.filter(k=>typeof k==='string')}:{}),
      ...(Number.isFinite(tab.setup.capo)?{capo:tab.setup.capo}:{}),
      ...(Number.isFinite(tab.setup.maxFret)?{maxFret:tab.setup.maxFret}:{})
    }}:{})
  })):[];
}

/** Only material read by the performer is immutable. Private notes, scores,
 * memberships, tags, usage and other repertoire metadata remain on the song. */
export function buildScaleReaderContent(song:Song){
  const meta=song.metadata||{};
  return {
    title:text(song.title),artist:text(song.artist),lyrics:text(song.lyrics),chords:text(song.chords),
    chordsUrl:text(song.chordsUrl),videoUrl:text(song.videoUrl),key:text(song.key),
    selectedKey:text(song.selectedKey),originalKey:text(song.originalKey),
    bpm:typeof song.bpm==='number'&&Number.isFinite(song.bpm)?song.bpm:null,
    sections:Array.isArray(song.sections)?song.sections.filter(s=>typeof s==='string'):[],
    tabs:projectTabs(song.tabs),
    metadata:{
      ...(typeof meta.chordContentKey==='string'?{chordContentKey:meta.chordContentKey}:{}),
      ...(typeof meta.shapeKey==='string'?{shapeKey:meta.shapeKey}:{}),
      ...(typeof meta.normalizedToConcertKey==='boolean'?{normalizedToConcertKey:meta.normalizedToConcertKey}:{})
    }
  };
}
export type ScaleReaderContent=ReturnType<typeof buildScaleReaderContent>;
function revisionRecord(organizationId:string,song:Song){
  if(!validId(song.id)||song.organizationId!==organizationId)throw Error('READER_PIN_SCOPE_MISMATCH');
  const content=buildScaleReaderContent(song);
  const originGlobalSongId=validId(song.originGlobalSongId)?song.originGlobalSongId:null;
  // A malformed provenance field cannot be treated as an authorized private copy.
  if(song.originGlobalSongId&&!originGlobalSongId)throw Error('READER_PIN_INVALID_ORIGIN');
  const record={schemaVersion:1,organizationId,songId:song.id,originGlobalSongId,content};
  const bytes=Buffer.byteLength(JSON.stringify(record),'utf8');
  if(bytes>650000)throw Error('READER_PIN_TOO_LARGE');
  const id=hash(record);
  return {id,record,bytes};
}
function verifiedRecord(record:any,organizationId:string,songId:string,id:string){
  return record?.schemaVersion===1&&record.organizationId===organizationId&&record.songId===songId&&
    (record.originGlobalSongId===null||validId(record.originGlobalSongId))&&record.content&&
    hash({schemaVersion:1,organizationId,songId,originGlobalSongId:record.originGlobalSongId,
      content:record.content})===id;
}

export async function prepareScaleReaderRevisionPins(db:any,tx:any,organizationId:string,current:Scale,nextSongIds:string[],stamp:any,force=false){
  const prior=current.readerRevisionIds;
  if(!force&&!scaleReaderPinningEnabled()&&!prior)return null;
  if(current.organizationId!==organizationId||!validId(organizationId)||!Array.isArray(nextSongIds)||
     !nextSongIds.length||nextSongIds.length>200||nextSongIds.some(id=>!validId(id))||new Set(nextSongIds).size!==nextSongIds.length)
    throw Error('READER_PIN_INVALID_SETLIST');
  const retained=new Set(current.songIds||[]);
  const pins:Array<[string,string]>=[];
  const writes:Array<{ref:any;record:any}>=[];
  let bytes=0;
  for(const songId of nextSongIds){
    const existing=prior&&Object.hasOwn(prior,songId)?prior[songId]:undefined;
    if(existing&&retained.has(songId)){
      if(!validRevision(existing))throw Error('READER_PIN_INVALID_REVISION');
      const snap=await tx.get(db.collection(SCALE_READER_REVISIONS).doc(existing));
      if(!snap.exists||!verifiedRecord(snap.data(),organizationId,songId,existing))throw Error('READER_PIN_INTEGRITY_FAILURE');
      pins.push([songId,existing]);continue;
    }
    const snap=await tx.get(db.collection('songs').doc(songId));
    if(!snap.exists||snap.data()?.organizationId!==organizationId||snap.data()?.deleted||snap.data()?.archived)
      throw Error('READER_PIN_SONG_UNAVAILABLE');
    const version=revisionRecord(organizationId,{...snap.data(),id:songId} as Song);
    const ref=db.collection(SCALE_READER_REVISIONS).doc(version.id);
    const previous=await tx.get(ref);
    if(previous.exists&&!verifiedRecord(previous.data(),organizationId,songId,version.id))throw Error('READER_PIN_INTEGRITY_FAILURE');
    if(!previous.exists){
      bytes+=version.bytes;
      if(bytes>4000000)throw Error('READER_PIN_BUDGET_EXCEEDED');
      writes.push({ref,record:version.record});
    }
    pins.push([songId,version.id]);
  }
  return {readerRevisionIds:Object.fromEntries(pins),write:()=>writes.forEach(({ref,record})=>tx.create(ref,{...record,createdAt:stamp}))};
}

/** A historical snapshot is never a route around tenant access or a known
 * global rights restriction. A missing or invalid pin must not fall back to
 * another revision of the chart. */
export async function readScaleReaderRevision(db:any,tx:any,organizationId:string,scale:Scale,songId:string,expectedId:string){
  if(scale.organizationId!==organizationId||!validId(songId)||!validRevision(expectedId)||
     !Array.isArray(scale.songIds)||!scale.songIds.includes(songId)||
     !scale.readerRevisionIds||!Object.hasOwn(scale.readerRevisionIds,songId)||
     scale.readerRevisionIds[songId]!==expectedId)return null;
  const [version,local]=await Promise.all([tx.get(db.collection(SCALE_READER_REVISIONS).doc(expectedId)),
    tx.get(db.collection('songs').doc(songId))]);
  const record=version.exists?version.data():null;
  const song=local.exists?local.data():null;
  if(!verifiedRecord(record,organizationId,songId,expectedId)||!song||song.organizationId!==organizationId||
      song.deleted||song.archived)return null;
  const origins=[...new Set([record.originGlobalSongId,song.originGlobalSongId].filter(Boolean))];
  let offlineAllowedUntil=Number.MAX_SAFE_INTEGER; // private material uses existing tenant cache lifetime
  for(const origin of origins){
    if(!validId(origin))return null;
    const global=await tx.get(db.collection('globalSongs').doc(origin));
    if(!global.exists||isRightsRestricted(global.data()))return null;
    const published=global.data();
    // Only a currently authorized, unlimited grant may receive a bounded
    // offline lease. Known restrictions always invalidate the read.
    if(published.rightsStatus!=='authorized'||published.rightsValidUntil!==null)offlineAllowedUntil=0;
    else offlineAllowedUntil=Math.min(offlineAllowedUntil,Date.now()+24*60*60*1000);
  }
  if(origins.length){
    try{await assertNoRightsRestriction(db,tx,record.content);}
    catch(e){if(e instanceof Error&&e.message==='RIGHTS_RESTRICTION_REVIEW_REQUIRED')return null;throw e;}
  }
  return {revisionId:expectedId,content:record.content as ScaleReaderContent,offlineAllowedUntil};
}

/** Connect uses the same authority and revision selection as the app, after
 * its existing assignment/capability checks. A missing pin returns metadata
 * only rather than a potentially different chart. */
export async function resolveConnectReaderSongs<T extends {id:string}>(db:any,organizationId:string,scale:any,songs:T[]):Promise<T[]>{
  if(!scale.readerRevisionIds)return songs;
  return db.runTransaction(async(tx:any)=>Promise.all(songs.map(async song=>{
    const revisionId=Object.hasOwn(scale.readerRevisionIds,song.id)?scale.readerRevisionIds[song.id]:'';
    const version=await readScaleReaderRevision(db,tx,organizationId,scale,song.id,revisionId);
    if(!version)return {...song,chords:'',lyrics:'',metadata:{},readerRevisionUnavailable:true};
    const content=version.content;
    // Use the immutable source key to shift the chart; repertoire key/BPM
    // remain intentional local preferences, as in the app projection.
    const projected=applyScaleSongSettings({...song,...content} as unknown as Song,{
      key:getEffectiveKey(song as unknown as Song),bpm:(song as unknown as Song).bpm});
    return {...song,...projected};
  })));
}
