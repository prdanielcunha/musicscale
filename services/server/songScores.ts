import express from 'express';
import { createHash } from 'node:crypto';
import { admin, adminDb } from '../firebaseAdmin.js';
import { canUseHubTrialMusicWorkspace } from './hubTrialWorkspaceGuard.js';
import config from '../../firebase-applet-config.json';
import {parseScoreMetadata} from '../../utils/scoreMetadata.js';

const router = express.Router();
const route = '/:song/scores';
const validId = /^[A-Za-z0-9_-]{1,128}$/;
const database = 'projects/' + config.projectId + '/databases/' + config.firestoreDatabaseId;
const api = 'https://firestore.googleapis.com/v1/' + database + '/documents';

// Firestore evaluates the same tenant and editor rules used by the repertoire.
// The request never receives a public bucket URL or uses Admin to write a song.
async function songAsUser(song: string, authorization: string) {
  const response = await fetch(api + '/songs/' + song, {headers: {authorization}});
  if (!response.ok) return {status: response.status};
  return {status: 200, fields: (await response.json()).fields};
}
const scoreExtensions = {
  'application/pdf':'pdf', 'image/png':'png', 'image/jpeg':'jpg',
  'image/webp':'webp', 'text/plain':'txt',
} as const;
type ScoreMime = keyof typeof scoreExtensions;
function isScoreMime(value: unknown): value is ScoreMime {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(scoreExtensions, value);
}
export function validScoreBytes(bytes: Buffer, mime: ScoreMime): boolean {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) return false;
  if (mime === 'application/pdf') return bytes.subarray(0,5).toString() === '%PDF-';
  if (mime === 'image/png') return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === 'image/jpeg') return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === 'image/webp') return bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP';
  if (bytes.length > 256 * 1024) return false;
  try {
    const text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    return !!text.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text);
  } catch { return false; }
}
function fileFor(org: string, song: string, id: string, mime: ScoreMime) {
  return admin.storage().bucket(config.storageBucket).file(`musicscale-private/scores/${org}/${song}/${id}.${scoreExtensions[mime]}`);
}
function publishedMime(field: any, id: string): ScoreMime | undefined {
  const entry = field?.arrayValue?.values?.find((entry: any) => entry.mapValue?.fields?.id?.stringValue === id);
  if (!entry) return undefined;
  const mime = entry.mapValue.fields.mime?.stringValue ?? 'application/pdf';
  return isScoreMime(mime) ? mime : undefined;
}
async function workspaceStatus(org: string): Promise<number> {
  const decision = await canUseHubTrialMusicWorkspace({db:adminDb, organizationId:org});
  return decision.ok ? 200 : decision.error === 'HUB_TRIAL_EXPIRED' ? 403 : 503;
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.headers.authorization?.startsWith('Bearer ')) return res.sendStatus(401);
  next();
});

router.post(route, express.raw({type: Object.keys(scoreExtensions), limit: 10 * 1024 * 1024}), async (req, res) => {
  const { song } = req.params;
  const name = req.query.name;
  const metadata = parseScoreMetadata({instrument:req.query.instrument,writtenKey:req.query.writtenKey,capo:req.query.capo});
  const mime = req.headers['content-type']?.split(';')[0]?.trim();
  if (!validId.test(song) || typeof name !== 'string' || !name.trim() || name.length > 140 ||
      !metadata || !isScoreMime(mime) || !Buffer.isBuffer(req.body) || !validScoreBytes(req.body,mime)) return res.sendStatus(400);
  const authorization = req.headers.authorization!;
  try {
    const result = await songAsUser(song, authorization);
    if (!result.fields) return res.sendStatus(result.status);
    const org = result.fields.organizationId?.stringValue;
    if (!org || !validId.test(org)) return res.sendStatus(400);
    const access = await workspaceStatus(org);
    if (access !== 200) return res.sendStatus(access);
    const hash = createHash('sha256');
    if (mime !== 'application/pdf') hash.update(mime + '\0');
    const id = hash.update(req.body).digest('hex');
    // Keep the legacy PDF descriptor and path compatible.
    const score = {mapValue:{fields:{id:{stringValue:id},name:{stringValue:name},
      ...(mime === 'application/pdf' ? {} : {mime:{stringValue:mime}}),
      ...(metadata.instrument ? {instrument:{stringValue:metadata.instrument}} : {}),
      ...(metadata.writtenKey ? {writtenKey:{stringValue:metadata.writtenKey}} : {}),
      ...(metadata.capo !== undefined ? {capo:{integerValue:String(metadata.capo)}} : {})
    }}};
    const commit = (fieldTransforms: object[]) => fetch(api + ':commit', {
      method:'POST', headers:{authorization, 'content-type':'application/json'},
      body: JSON.stringify({writes:[{transform:{document: database + '/documents/songs/' + song, fieldTransforms},
        currentDocument:{exists:true}}]})
    });
    // Verify write permission before storing any bytes. A retry reuses the
    // same reservation and object; only the ready list is shown to musicians.
    const reservation = await commit([{fieldPath:'pendingScores',appendMissingElements:{values:[score]}}]);
    if (!reservation.ok) return res.sendStatus(reservation.status);
    await fileFor(org, song, id, mime).save(req.body, {resumable:false, metadata:{contentType:mime,cacheControl:'private, no-store'}});
    const published = await commit([
      {fieldPath:'scores',appendMissingElements:{values:[score]}},
      {fieldPath:'pendingScores',removeAllFromArray:{values:[score]}}
    ]);
    if (!published.ok) return res.sendStatus(published.status);
    return res.json({id});
  } catch { return res.sendStatus(503); }
});

router.get(route + '/:id', async (req, res) => {
  const {song,id} = req.params;
  if (typeof song !== 'string' || typeof id !== 'string' || !validId.test(song) || !/^[0-9a-f]{64}$/.test(id)) return res.sendStatus(400);
  try {
    const result = await songAsUser(song, req.headers.authorization!);
    if (!result.fields) return res.sendStatus(result.status);
    const org = result.fields.organizationId?.stringValue;
    const mime = publishedMime(result.fields.scores,id);
    if (!org || !validId.test(org) || !mime) return res.sendStatus(404);
    const access = await workspaceStatus(org);
    if (access !== 200) return res.sendStatus(access);
    const [bytes] = await fileFor(org,song,id,mime).download();
    if (!validScoreBytes(bytes,mime)) return res.sendStatus(503);
    return res.type(mime).set('X-Content-Type-Options','nosniff').send(bytes);
  } catch { return res.sendStatus(503); }
});
export default router;
