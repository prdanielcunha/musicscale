import { Blob } from "node:buffer";
import {describe,it,expect,vi} from 'vitest';
import {createHash,webcrypto} from 'node:crypto';
vi.mock('../../services/offline/database',()=>({offlineDB:{}}));
import {verifyScoreBytes,isOfflineScoreCurrent,SCORE_OFFLINE_TTL_MS} from '../../services/offline/scoreStorage';
const data='%PDF-1.4 test';
const id=createHash('sha256').update(data).digest('hex');
const scope={userId:'user1',organizationId:'org1',songId:'song1'};
const bytes=new Blob([data],{type:'application/pdf'});
describe('offline score integrity and tenant scope',()=>{
  it('accepts only the exact downloaded PDF bytes and MIME-aware text hash',async()=>{
    vi.stubGlobal('crypto',webcrypto);
    try{
      expect(await verifyScoreBytes(bytes,id)).toBe(true);
      expect(await verifyScoreBytes(new Blob([data+'!'],{type:'application/pdf'}),id)).toBe(false);
      const text=new Blob(['A B'],{type:'text/plain'});
      const textId=createHash('sha256').update('text/plain\0').update('A B').digest('hex');
      expect(await verifyScoreBytes(text,textId)).toBe(true);
      expect(await verifyScoreBytes(text,id)).toBe(false);
    }finally{vi.unstubAllGlobals();}
  });
  it('rejects different user, organization, song, expired and corrupted cache rows',()=>{
    const now=1000000000;
    const row={...scope,id:'local',scoreId:id,mime:bytes.type,bytes,size:bytes.size,verifiedAt:now};
    expect(isOfflineScoreCurrent(row,scope,id,now)).toBe(true);
    expect(isOfflineScoreCurrent(row,{...scope,userId:'user2'},id,now)).toBe(false);
    expect(isOfflineScoreCurrent(row,{...scope,organizationId:'org2'},id,now)).toBe(false);
    expect(isOfflineScoreCurrent(row,{...scope,songId:'song2'},id,now)).toBe(false);
    expect(isOfflineScoreCurrent(row,scope,id,now+SCORE_OFFLINE_TTL_MS+1)).toBe(false);
    expect(isOfflineScoreCurrent({...row,size:0},scope,id,now)).toBe(false);
  });
});
