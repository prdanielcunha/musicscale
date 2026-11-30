import {offlineDB,type OfflineScoreRow} from './database';
export const SCORE_OFFLINE_TTL_MS=7*24*60*60*1000;
const LIMIT=64*1024*1024;
const MIME=new Set(['application/pdf','image/png','image/jpeg','image/webp','text/plain']);
export type ScoreScope={userId:string;organizationId:string;songId:string};
const scoped=(s:ScoreScope)=>!!s.userId&&!!s.organizationId&&!!s.songId;
const key=(s:ScoreScope,id:string)=>JSON.stringify([s.userId,s.organizationId,s.songId,id]);
export async function verifyScoreBytes(blob:Blob,id:string):Promise<boolean>{
  if(!/^[a-f0-9]{64}$/.test(id)||!MIME.has(blob.type)||!blob.size||blob.size>(blob.type==='text/plain'?256*1024:10*1024*1024))return false;
  if(!globalThis.crypto?.subtle)return false;
  const prefix=blob.type==='application/pdf'?new Uint8Array():new TextEncoder().encode(blob.type+'\0');
  const bytes=new Uint8Array(prefix.length+blob.size);
  bytes.set(prefix);bytes.set(new Uint8Array(await blob.arrayBuffer()),prefix.length);
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===id;
}
export function isOfflineScoreCurrent(row:OfflineScoreRow,s:ScoreScope,id:string,now=Date.now()):boolean{
  return row.userId===s.userId&&row.organizationId===s.organizationId&&row.songId===s.songId&&row.scoreId===id&&
    row.verifiedAt<=now&&now-row.verifiedAt<=SCORE_OFFLINE_TTL_MS&&row.size===row.bytes.size&&row.mime===row.bytes.type;
}
export async function saveOfflineScore(s:ScoreScope,id:string,bytes:Blob):Promise<void>{
  if(!scoped(s)||!(await verifyScoreBytes(bytes,id)))throw Error('SCORE_OFFLINE_INTEGRITY');
  const row:OfflineScoreRow={...s,id:key(s,id),scoreId:id,mime:bytes.type,bytes,size:bytes.size,verifiedAt:Date.now()};
  await offlineDB.transaction('rw',offlineDB.offlineScores,async()=>{
    const existing=await offlineDB.offlineScores.where('[userId+organizationId]').equals([s.userId,s.organizationId]).toArray();
    const expired=existing.filter(r=>Date.now()-r.verifiedAt>SCORE_OFFLINE_TTL_MS);
    await offlineDB.offlineScores.bulkDelete(expired.map(r=>r.id));
    const total=existing.filter(r=>r.id!==row.id&&!expired.includes(r)).reduce((sum,r)=>sum+r.size,0);
    if(total+row.size>LIMIT)throw Error('SCORE_OFFLINE_QUOTA');
    await offlineDB.offlineScores.put(row);
  });
  if(!(await readOfflineScore(s,id)))throw Error('SCORE_OFFLINE_VERIFY');
}
export async function readOfflineScore(s:ScoreScope,id:string):Promise<Blob|null>{
  if(!scoped(s))return null;
  const row=await offlineDB.offlineScores.get(key(s,id));
  if(!row||!isOfflineScoreCurrent(row,s,id)||!(await verifyScoreBytes(row.bytes,id)))return null;
  return row.bytes;
}
export async function listOfflineScoreIds(s:ScoreScope):Promise<string[]>{
  if(!scoped(s))return [];
  const rows=await offlineDB.offlineScores.where('[userId+organizationId+songId]').equals([s.userId,s.organizationId,s.songId]).toArray();
  const verified=await Promise.all(rows.map(async row=>isOfflineScoreCurrent(row,s,row.scoreId)&&await verifyScoreBytes(row.bytes,row.scoreId)?row.scoreId:null));
  return verified.filter((id):id is string=>id!==null);
}
export async function removeOfflineScore(s:ScoreScope,id:string):Promise<void>{
  if(scoped(s))await offlineDB.offlineScores.delete(key(s,id));
}
