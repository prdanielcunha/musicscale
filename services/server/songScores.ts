import express from 'express';
import { createHash } from 'node:crypto';
import { admin } from '../firebaseAdmin.js';
import config from '../../firebase-applet-config.json';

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
function fileFor(org: string, song: string, id: string) {
  return admin.storage().bucket(config.storageBucket).file(`musicscale-private/scores/${org}/${song}/${id}.pdf`);
}
function containsScore(field: any, id: string, name?: string) {
  return field?.arrayValue?.values?.some((entry: any) =>
    entry.mapValue?.fields?.id?.stringValue === id &&
    (name === undefined || entry.mapValue.fields.name?.stringValue === name));
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.headers.authorization?.startsWith('Bearer ')) return res.sendStatus(401);
  next();
});

router.post(route, express.raw({type: 'application/pdf', limit: 10 * 1024 * 1024}), async (req, res) => {
  const { song } = req.params;
  const name = req.query.name;
  if (!validId.test(song) || typeof name !== 'string' || !name.trim() || name.length > 140 ||
      !Buffer.isBuffer(req.body) || req.body.subarray(0,5).toString() !== '%PDF-') return res.sendStatus(400);
  const authorization = req.headers.authorization!;
  try {
    const result = await songAsUser(song, authorization);
    if (!result.fields) return res.sendStatus(result.status);
    const org = result.fields.organizationId?.stringValue;
    if (!org || !validId.test(org)) return res.sendStatus(400);
    const id = createHash('sha256').update(req.body).digest('hex');
    const score = {mapValue:{fields:{id:{stringValue:id},name:{stringValue:name}}}};
    const commit = (fieldTransforms: object[]) => fetch(api + ':commit', {
      method:'POST', headers:{authorization, 'content-type':'application/json'},
      body: JSON.stringify({writes:[{transform:{document: database + '/documents/songs/' + song, fieldTransforms},
        currentDocument:{exists:true}}]})
    });
    // Verify write permission before storing any bytes. A retry reuses the
    // same reservation and object; only the ready list is shown to musicians.
    const reservation = await commit([{fieldPath:'pendingScores',appendMissingElements:{values:[score]}}]);
    if (!reservation.ok) return res.sendStatus(reservation.status);
    await fileFor(org, song, id).save(req.body, {resumable:false, metadata:{contentType:'application/pdf',cacheControl:'private, no-store'}});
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
    if (!org || !validId.test(org) || !containsScore(result.fields.scores,id)) return res.sendStatus(404);
    const [bytes] = await fileFor(org,song,id).download();
    return res.type('application/pdf').set('X-Content-Type-Options','nosniff').send(bytes);
  } catch { return res.sendStatus(503); }
});
export default router;
