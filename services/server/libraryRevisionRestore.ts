import { createHash } from 'node:crypto';
import { ensureMusicIdentity, normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { extractSongIdentity } from '../../utils/songDiscovery/identityGenerator.js';
import { buildGlobalSongSearchFields } from '../../utils/searchEngine.js';
import { isValidKey, areKeysEnharmonicallyEquivalent } from '../../utils/chordEngine.js';
import { globalRevisionSnapshot, globalRevisionIntegrityDigest, prepareGlobalRevisionHistory } from './libraryRevisionHistory.js';
import { assertNoRightsRestriction, isRightsRestricted } from './libraryRightsGuard.js';

const roles = new Set(['ceo','admin','global_admin','ecosystem_owner','founder']);
const bases = new Set(['license','public_domain','owned_work','rights_holder_permission']);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const id = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const enabled = () => process.env.MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED === 'true';

class RestoreError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
function fail(status:number, code:string): never { throw new RestoreError(status,code); }
function actor(req:any):string {
  const a=req.ecosystemContext;
  if (!a?.hasCurationAccess || !a.uid || typeof a.uid !== 'string' || !roles.has(a.systemRole)) fail(403,'FORBIDDEN');
  return a.uid;
}
async function loadTarget(db:any, tx:any, songId:string, expectedRevision:number) {
  const ref=db.collection('globalSongs').doc(songId);
  const snap=await tx.get(ref);
  const current=snap.exists?snap.data():null;
  if (!current || current.status !== 'active' || isRightsRestricted(current)) fail(409,'SONG_NOT_EDITABLE');
  if (normalizePublishedRevision(current.revision)!==expectedRevision) fail(409,'GLOBAL_REVISION_CHANGED');
  return {ref,current};
}
function restoreInput(body:any) {
  const {expectedRevision,restoreRevision,basis,evidenceRef,confirmedRights}=body||{};
  if(!positive(expectedRevision)||!positive(restoreRevision)||restoreRevision>=expectedRevision||
     !bases.has(basis)||typeof evidenceRef!=='string'||!/^[\w.:-]{3,200}$/.test(evidenceRef)||
     confirmedRights!==true) fail(400,'INVALID_RIGHTS_EVIDENCE');
  return {expectedRevision,restoreRevision,basis,evidenceRef};
}

function buildRestoredSnapshot(current:any, record:any) {
  if (!record?.snapshot || !digest(record.digest) || sourceSnapshotDigest(record.snapshot)!==record.digest)
    fail(409,'HISTORY_CONFLICT');
  if(record.schemaVersion===2 && (!digest(record.integrityDigest) ||
     globalRevisionIntegrityDigest(record.snapshot)!==record.integrityDigest)) fail(409,'HISTORY_CONFLICT');
  const next=globalRevisionSnapshot(record.snapshot);
  if(!next.title.trim() || next.title.length>250 || next.artist.length>250 || next.lyrics.length>24000 ||
     next.chords.length>24000 || next.sections.length>50 || next.sections.some(s=>s.length>250) ||
     [next.language,next.version,next.rhythm,next.key,next.originalKey].some(s=>s.length>250) ||
     [next.videoUrl,next.chordsUrl].some(s=>s.length>2000 || (s && !/^https?:\/\/[^\s]+$/i.test(s))) ||
     (next.bpm!==null&&(next.bpm<20||next.bpm>350))) fail(409,'INVALID_CONTENT');
  // Legacy snapshots never proved the written chart key. A text-only rollback
  // may retain the unchanged current chart; changed chart/key requires v2 evidence.
  const previous=globalRevisionSnapshot(current);
  const sameChart=next.chords===previous.chords && next.key===previous.key && next.originalKey===previous.originalKey;
  if(record.schemaVersion!==2) next.chordContentKey=sameChart?previous.chordContentKey:null;
  if(next.chords.trim() && !sameChart &&
     (!next.chordContentKey || !isValidKey(next.key) || !isValidKey(next.originalKey) ||
      !areKeysEnharmonicallyEquivalent(next.chordContentKey,next.key) ||
      !areKeysEnharmonicallyEquivalent(next.chordContentKey,next.originalKey))) fail(409,'CHART_KEY_UNVERIFIED');
  if(!next.chords.trim()) next.chordContentKey=null;
  if(globalRevisionIntegrityDigest(next)===globalRevisionIntegrityDigest(previous)) fail(409,'NO_CHANGES');
  return next;
}

async function readPlan(db:any,tx:any,songId:string,input:ReturnType<typeof restoreInput>,actorUid:string) {
  const {ref,current}=await loadTarget(db,tx,songId,input.expectedRevision);
  const snap=await tx.get(ref.collection('revisions').doc(String(input.restoreRevision)));
  if(!snap.exists) fail(404,'HISTORY_NOT_FOUND');
  const record=snap.data();
  if(record?.revision!==input.restoreRevision) fail(409,'HISTORY_CONFLICT');
  const next=buildRestoredSnapshot(current,record);
  await assertNoRightsRestriction(db,tx,current);
  await assertNoRightsRestriction(db,tx,next);
  const identityFor=(item:ReturnType<typeof globalRevisionSnapshot>)=>extractSongIdentity({
    title:item.title,artist:item.artist,lyrics:item.lyrics,chords:item.chords,key:item.key,chordsUrl:item.chordsUrl,videoUrl:item.videoUrl});
  const identity=identityFor(next);
  const oldIdentity=identityFor(globalRevisionSnapshot(current));
  const uniqueHash=(item:typeof identity)=>hash(item.normalizedTitle+'|'+item.normalizedArtists.join('|'));
  const uniqueRef=db.collection('globalSongUniqueKeys').doc(uniqueHash(identity));
  const oldUniqueRef=db.collection('globalSongUniqueKeys').doc(uniqueHash(oldIdentity));
  const changesUnique=oldUniqueRef.id!==uniqueRef.id;
  const oldUniqueSnap=changesUnique?await tx.get(oldUniqueRef):null;
  if(changesUnique) {
    const uniqueSnap=await tx.get(uniqueRef);
    if(uniqueSnap.exists && uniqueSnap.data().globalSongId!==songId) fail(409,'DUPLICATE_GLOBAL_SONG');
    const candidates=await tx.get(db.collection('globalSongs').where('normalizedTitle','==',identity.normalizedTitle));
    for(const other of candidates.docs) {
      if(other.id===songId||other.data().status!=='active') continue;
      const artists=other.data().normalizedArtists||(other.data().normalizedArtist?[other.data().normalizedArtist]:[]);
      if(artists.some((name:string)=>identity.normalizedArtists.includes(name))) fail(409,'DUPLICATE_GLOBAL_SONG');
    }
  }
  const token=hash(JSON.stringify([2,songId,actorUid,input,globalRevisionIntegrityDigest(globalRevisionSnapshot(current)),
    globalRevisionIntegrityDigest(next),ensureMusicIdentity(songId,current)]));
  return {ref,current,next,identity,token,uniqueRef,oldUniqueRef,oldUniqueSnap,changesUnique};
}

/** Only global curators can list historical revision numbers or restore. The
 * previous content is published as a new version, not a mutable rollback. */
export function registerLibraryRevisionRestore(app:any,db:any,admin:any,requireRole:any) {
  const route=(handler:(req:any,res:any)=>Promise<any>)=>async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      actor(req);
      if(!db)fail(503,'DB_UNAVAILABLE');
      if(!id(req.params.id))fail(400,'INVALID_ID');
      return await handler(req,res);
    }catch(err:any){
      if(err instanceof RestoreError)return res.status(err.status).json({error:err.code});
      if(['RIGHTS_RESTRICTION_REVIEW_REQUIRED','HISTORY_CONFLICT'].includes(err?.message))return res.status(409).json({error:err.message});
      console.error('[LibraryRevisionRestore] operation failed');
      return res.status(500).json({error:'REVISION_RESTORE_FAILED'});
    }
  };
  app.get('/api/curation/global-songs/:id/revisions',requireRole,route(async(req,res)=>{
    const expected=Number(req.query.expectedRevision);
    const before=req.query.before===undefined?expected:Number(req.query.before);
    if(!positive(expected)||!positive(before)||before>expected)fail(400,'INVALID_REVISION');
    const result=await db.runTransaction(async(tx:any)=>{
      const {ref}=await loadTarget(db,tx,req.params.id,expected);
      const numbers=Array.from({length:Math.min(20,before-1)},(_,i)=>before-1-i);
      const snaps=await Promise.all(numbers.map(n=>tx.get(ref.collection('revisions').doc(String(n)))));
      const revisions=numbers.filter((n,i)=>snaps[i].exists&&snaps[i].data()?.revision===n);
      return {revisions,publicationEnabled:enabled(),nextBefore:before>21?before-20:null};
    });
    return res.json(result);
  }));
  const operation=(publish:boolean)=>route(async(req,res)=>{
    if(!enabled())fail(503,'RIGHTS_POLICY_NOT_ACTIVE');
    const actorUid=actor(req),songId=req.params.id,input=restoreInput(req.body);
    if(publish&&!digest(req.body?.token))fail(400,'INVALID_REVISION');
    const result=await db.runTransaction(async(tx:any)=>{
      const plan=await readPlan(db,tx,songId,input,actorUid);
      if(!publish)return {token:plan.token,before:globalRevisionSnapshot(plan.current),after:plan.next};
      if(plan.token!==req.body.token)fail(409,'GLOBAL_REVISION_CHANGED');
      const revision=input.expectedRevision+1;
      const stamp=admin.firestore.FieldValue.serverTimestamp();
      const writeHistory=await prepareGlobalRevisionHistory(tx,plan.ref,plan.current,stamp);
      const grantRef=db.collection('globalLibraryRightsGrants').doc(songId).collection('revisions').doc(String(revision));
      const grantSnap=await tx.get(grantRef);
      if(grantSnap.exists)fail(409,'HISTORY_CONFLICT');
      const {identity,next}=plan;
      writeHistory();
      tx.update(plan.ref,{...next,...buildGlobalSongSearchFields(next),
        normalizedTitle:identity.normalizedTitle,normalizedArtist:identity.normalizedArtists[0]||'',
        normalizedArtists:identity.normalizedArtists,normalizedLyrics:identity.normalizedLyrics,
        lyricsFingerprint:identity.lyricsFingerprint,contentFingerprint:identity.contentFingerprint,
        openingLyrics:identity.openingLyrics,chorusLyrics:identity.chorusLyrics,
        openingFingerprint:identity.openingFingerprint,chorusFingerprint:identity.chorusFingerprint,
        musicIdentity:ensureMusicIdentity(songId,{...plan.current,...next}),revision,
        rightsStatus:'authorized',rightsValidUntil:null,rightsGrantRevision:revision,updatedAt:stamp,updatedBy:actorUid});
      if(plan.changesUnique)tx.set(plan.uniqueRef,{globalSongId:songId,updatedBy:actorUid,updatedAt:stamp},{merge:true});
      if(plan.oldUniqueSnap?.exists&&plan.oldUniqueSnap.data()?.globalSongId===songId)tx.delete(plan.oldUniqueRef);
      tx.create(grantRef,{globalSongId:songId,revision,scope:'global_publication',status:'authorized',
        basis:input.basis,evidenceRef:input.evidenceRef,actorUid,validUntil:null,restoredFromRevision:input.restoreRevision,
        publishedDigest:sourceSnapshotDigest(next),integrityDigest:globalRevisionIntegrityDigest(next),createdAt:stamp});
      tx.set(db.collection('globalCurationAudit').doc(),{action:'restore_global_song_revision',globalSongId:songId,
        actorUid,previousRevision:input.expectedRevision,restoredFromRevision:input.restoreRevision,revision,
        basis:input.basis,timestamp:stamp});
      return {success:true,revision};
    });
    return res.json(result);
  });
  app.post('/api/curation/global-songs/:id/restore-preview',requireRole,operation(false));
  app.post('/api/curation/global-songs/:id/restore',requireRole,operation(true));
}
