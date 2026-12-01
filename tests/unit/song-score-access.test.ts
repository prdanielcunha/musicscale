import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {createHash} from 'node:crypto';
import type {Router} from 'express';

const {download, save, file} = vi.hoisted(() => {
  const download = vi.fn(), save = vi.fn();
  return {download, save, file: vi.fn(() => ({download,save}))};
});
vi.mock('../../services/firebaseAdmin.js', () => ({adminDb:{},admin:{storage: () => ({bucket: () => ({file})})}}));
import router, {validScoreBytes} from '../../services/server/songScores';
vi.mock('../../services/server/hubTrialWorkspaceGuard.js',()=>({canUseHubTrialMusicWorkspace:vi.fn(async()=>({ok:true}))}));
import {canUseHubTrialMusicWorkspace} from '../../services/server/hubTrialWorkspaceGuard.js';
const fetchMock = vi.fn();
function handler(method: string) {
  const layer = (router as Router).stack.find((l:any) => l.route?.methods[method]);
  return layer!.route!.stack.at(-1)!.handle as Function;
}
const pdf = Buffer.from('%PDF-test');
const id = createHash('sha256').update(pdf).digest('hex');
const req = {params:{song:'song-1', id},query:{name:'Teclado'},headers:{authorization:'Bearer test','content-type':'application/pdf'},body:pdf};
function response() {
  return {sendStatus:vi.fn(),json:vi.fn(),type:vi.fn().mockReturnThis(),set:vi.fn().mockReturnThis(),send:vi.fn()};
}
const readable = () => Response.json({fields:{organizationId:{stringValue:'org-1'}}});
beforeEach(() => {vi.clearAllMocks(); fetchMock.mockReset(); vi.mocked(canUseHubTrialMusicWorkspace).mockResolvedValue({ok:true}); vi.stubGlobal('fetch',fetchMock);});
afterEach(() => vi.unstubAllGlobals());
describe('score storage and repertoire authorization', () => {
  it('does not read a private object when the song read is denied',async () => {
    fetchMock.mockResolvedValue(new Response(null,{status:403}));
    const res = response(); await handler('get')(req,res);
    expect(res.sendStatus).toHaveBeenCalledWith(403); expect(file).not.toHaveBeenCalled();
  });
  it('requires a published descriptor even when the musician may read the song',async () => {
    fetchMock.mockResolvedValue(readable());
    const res = response(); await handler('get')(req,res);
    expect(res.sendStatus).toHaveBeenCalledWith(404); expect(file).not.toHaveBeenCalled();
  });
  it('checks edit permission before storing the PDF',async () => {
    fetchMock.mockResolvedValueOnce(readable()).mockResolvedValueOnce(new Response(null,{status:403}));
    const res = response(); await handler('post')(req,res);
    expect(res.sendStatus).toHaveBeenCalledWith(403); expect(save).not.toHaveBeenCalled();
  });
  it('publishes only after storing bytes, preserving other song fields',async () => {
    fetchMock.mockResolvedValueOnce(readable()).mockResolvedValue(new Response(null,{status:200}));
    const res = response(); await handler('post')(req,res);
    expect(file).toHaveBeenCalledWith('musicscale-private/scores/org-1/song-1/'+id+'.pdf');
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[2]);
    const writes = JSON.parse(fetchMock.mock.calls[2][1].body).writes;
    expect(writes[0].transform.fieldTransforms.map((f:any) => f.fieldPath)).toEqual(['scores','pendingScores']);
    expect(res.json).toHaveBeenCalledWith({id});
  });
});

it('accepts only supported signatures and safe UTF-8 text',()=>{
  expect(validScoreBytes(Buffer.from([137,80,78,71,13,10,26,10]),'image/png')).toBe(true);
  expect(validScoreBytes(Buffer.from('RIFF0000WEBP'),'image/webp')).toBe(true);
  expect(validScoreBytes(Buffer.from([255,216,255,224]),'image/jpeg')).toBe(true);
  expect(validScoreBytes(Buffer.from('<svg/>'),'image/png')).toBe(false);
  expect(validScoreBytes(Buffer.from('Intro\nA  B'),'text/plain')).toBe(true);
  expect(validScoreBytes(Buffer.from([255,0]),'text/plain')).toBe(false);
  expect(validScoreBytes(Buffer.alloc(256*1024+1,65),'text/plain')).toBe(false);
});
it('denies expired Hub trial before reserving or storing an upload',async()=>{
  fetchMock.mockResolvedValueOnce(readable());
  vi.mocked(canUseHubTrialMusicWorkspace).mockResolvedValueOnce({ok:false,error:'HUB_TRIAL_EXPIRED'});
  const res=response(); await handler('post')(req,res);
  expect(res.sendStatus).toHaveBeenCalledWith(403); expect(save).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('publishes a UTF-8 text descriptor with a private text object',async()=>{
  const body=Buffer.from('Intro\nA  B');
  const textId=createHash('sha256').update('text/plain\0').update(body).digest('hex');
  fetchMock.mockResolvedValueOnce(readable()).mockResolvedValue(new Response(null,{status:200}));
  const res=response(); await handler('post')({...req,body,headers:{...req.headers,'content-type':'text/plain'}},res);
  expect(file).toHaveBeenCalledWith('musicscale-private/scores/org-1/song-1/'+textId+'.txt');
  expect(res.json).toHaveBeenCalledWith({id:textId});
  const writes=JSON.parse(fetchMock.mock.calls[2][1].body).writes;
  expect(writes[0].transform.fieldTransforms[0].appendMissingElements.values[0].mapValue.fields.mime.stringValue).toBe('text/plain');
});

it('serves published text as plain text with nosniff and no public URL',async()=>{
  const body=Buffer.from('Intro\nA B');
  const textId=createHash('sha256').update('text/plain\0').update(body).digest('hex');
  fetchMock.mockResolvedValueOnce(Response.json({fields:{organizationId:{stringValue:'org-1'},scores:{arrayValue:{values:[{mapValue:{fields:{id:{stringValue:textId},name:{stringValue:'chart.txt'},mime:{stringValue:'text/plain'}}}}]}}}}));
  download.mockResolvedValueOnce([body]);
  const res=response(); await handler('get')({...req,params:{song:'song-1',id:textId}},res);
  expect(file).toHaveBeenCalledWith('musicscale-private/scores/org-1/song-1/'+textId+'.txt');
  expect(res.type).toHaveBeenCalledWith('text/plain');
  expect(res.set).toHaveBeenCalledWith('X-Content-Type-Options','nosniff');
  expect(res.send).toHaveBeenCalledWith(body);
});

it('validates score metadata before storage and preserves legacy PDF object identity',async()=>{
  fetchMock.mockResolvedValueOnce(readable()).mockResolvedValue(new Response(null,{status:200}));
  const res=response();
  await handler('post')({...req,query:{name:'Partitura',instrument:'keys',writtenKey:'Bb',capo:'0'}},res);
  expect(res.json).toHaveBeenCalledWith({id});
  const fields=JSON.parse(fetchMock.mock.calls[2][1].body).writes[0].transform.fieldTransforms[0].appendMissingElements.values[0].mapValue.fields;
  expect(fields.instrument.stringValue).toBe('keys');
  expect(fields.writtenKey.stringValue).toBe('Bb');
  expect(fields.capo.integerValue).toBe('0');
});
it('rejects invalid or duplicate metadata without touching storage',async()=>{
  for(const query of [{name:'Partitura',instrument:['keys','bass']},{name:'Partitura',writtenKey:'invalid'},{name:'Partitura',capo:'13'}]){
    const res=response();await handler('post')({...req,query},res);expect(res.sendStatus).toHaveBeenCalledWith(400);
  }
  expect(fetchMock).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
});
