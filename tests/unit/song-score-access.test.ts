import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {createHash} from 'node:crypto';
import type {Router} from 'express';

const {download, save, file} = vi.hoisted(() => {
  const download = vi.fn(), save = vi.fn();
  return {download, save, file: vi.fn(() => ({download,save}))};
});
vi.mock('../../services/firebaseAdmin.js', () => ({admin:{storage: () => ({bucket: () => ({file})})}}));
import router from '../../services/server/songScores';
const fetchMock = vi.fn();
function handler(method: string) {
  const layer = (router as Router).stack.find((l:any) => l.route?.methods[method]);
  return layer!.route!.stack.at(-1)!.handle as Function;
}
const pdf = Buffer.from('%PDF-test');
const id = createHash('sha256').update(pdf).digest('hex');
const req = {params:{song:'song-1', id},query:{name:'Teclado'},headers:{authorization:'Bearer test'},body:pdf};
function response() {
  return {sendStatus:vi.fn(),json:vi.fn(),type:vi.fn().mockReturnThis(),set:vi.fn().mockReturnThis(),send:vi.fn()};
}
const readable = () => Response.json({fields:{organizationId:{stringValue:'org-1'}}});
beforeEach(() => {vi.clearAllMocks(); fetchMock.mockReset(); vi.stubGlobal('fetch',fetchMock);});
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
