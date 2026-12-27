import { createHash } from 'node:crypto';
import { ensureMusicIdentity, normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { sourceSnapshotDigest } from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';

export type IdentityDiagnostic = 'ready' | 'missing_identity' | 'missing_revision' | 'manual_review';
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !/[\/\x00-\x1f\x7f]/.test(v) && v !== '.' && v !== '..';

/** Classify, never assign or rewrite identities. Malformed existing data is not silently repaired. */
export function diagnoseIdentity(data: any): IdentityDiagnostic {
  if (!data || typeof data.title !== 'string' || !data.title.trim()) return 'manual_review';
  if (data.revision !== undefined && data.revision !== null && data.revision !== normalizePublishedRevision(data.revision)) return 'manual_review';
  const identity = data.musicIdentity;
  if (identity === undefined || identity === null) return 'missing_identity';
  if (identity.schemaVersion !== 1 || !id(identity.workId) || !id(identity.versionId) ||
      !['provisional','verified'].includes(identity.resolution) ||
      (identity.lyricsId !== null && !id(identity.lyricsId)) ||
      (identity.arrangementId !== null && !id(identity.arrangementId)) ||
      (typeof data.lyrics === 'string' && data.lyrics.trim() && !identity.lyricsId) ||
      (typeof data.chords === 'string' && data.chords.trim() && !identity.arrangementId)) return 'manual_review';
  return data.revision === normalizePublishedRevision(data.revision) ? 'ready' : 'missing_revision';
}

/** Only missing metadata is eligible. A bad existing identity/revision is never repaired automatically. */
export function planIdentityMigration(songId: string, data: any) {
  const classification = diagnoseIdentity(data);
  if (!id(songId) || songId.length > 480 || !['missing_identity','missing_revision'].includes(classification)) return null;
  const patch: Record<string, unknown> = {};
  if (classification === 'missing_identity') patch.musicIdentity = ensureMusicIdentity(songId,data);
  if (data.revision === null || data.revision === undefined) patch.revision = 1;
  const current = data.musicIdentity;
  const currentIdentity = current ? [current.schemaVersion,current.workId,current.lyricsId,current.versionId,current.arrangementId,current.resolution] : null;
  const planToken = createHash('sha256').update(JSON.stringify([1,songId,classification,
    sourceSnapshotDigest(data),data.revision ?? null,currentIdentity,data.status ?? null])).digest('hex');
  return {classification,patch,planToken};
}
const token = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

export function registerLibraryIdentityMigrationDiagnostic(app: any, db: any, admin: any, requireRole: any) {
  app.get('/api/curation/identity-migration/dry-run', requireRole, async (req: any, res: any) => {
    res.setHeader('Cache-Control','private, no-store');
    if (!VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({error:'FORBIDDEN'});
    if (!db) return res.status(503).json({error:'DB_UNAVAILABLE'});
    if (req.query.after !== undefined && !id(req.query.after)) return res.status(400).json({error:'INVALID_CURSOR'});
    try {
      const limit = Math.max(1, Math.min(100, Math.floor(Number(req.query.limit) || 50)));
      let query = db.collection('globalSongs').orderBy(admin.firestore.FieldPath.documentId()).limit(limit+1);
      if (req.query.after) query = query.startAfter(req.query.after);
      const result = await query.get();
      const docs = result.docs.slice(0,limit);
      const counts = {ready:0, missing_identity:0, missing_revision:0, manual_review:0};
      const rows = docs.map((doc: any) => {
        const data = doc.data();
        const plan = planIdentityMigration(doc.id,data);
        const raw = diagnoseIdentity(data);
        const classification = ['missing_identity','missing_revision'].includes(raw) && !plan ? 'manual_review' : raw;
        counts[classification]++;
        return {id:doc.id, classification, ...(plan ? {planToken:plan.planToken} : {})};
      });
      return res.json({dryRun:true, processed:docs.length, counts, rows, hasMore:result.docs.length > limit,
        nextCursor:docs.length ? docs[docs.length-1].id : null});
    } catch { return res.status(500).json({error:'MIGRATION_DIAGNOSTIC_FAILED'}); }
  });

  // Deliberately disabled until staging certification, backup and reviewed dry run.
  app.post('/api/curation/identity-migration/apply',requireRole,async(req:any,res:any)=>{
    res.setHeader('Cache-Control','private, no-store');
    const actorUid=req.ecosystemContext?.uid;
    if (!id(actorUid) || !VALID_ECOSYSTEM_ROLES.includes(req.ecosystemContext?.systemRole)) return res.status(403).json({error:'FORBIDDEN'});
    if (!db) return res.status(503).json({error:'DB_UNAVAILABLE'});
    if (process.env.MUSICSCALE_LIBRARY_IDENTITY_MIGRATION_ENABLED !== 'true') return res.status(503).json({error:'MIGRATION_DISABLED'});
    const rows=req.body?.rows;
    const backupRef=req.body?.backupRef;
    if(typeof backupRef!=='string'||!backupRef.trim()||backupRef!==process.env.MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF)
      return res.status(503).json({error:'VERIFIED_BACKUP_REQUIRED'});
    if (!Array.isArray(rows) || !rows.length || rows.length>25 ||
        rows.some(row=>!row || !id(row.id) || !token(row.planToken)) ||
        new Set(rows.map(row=>row.id)).size!==rows.length) return res.status(400).json({error:'INVALID_MIGRATION_PLAN'});
    try {
      const result=await db.runTransaction(async(tx:any)=>{
        const refs=rows.map(row=>db.collection('globalSongs').doc(row.id));
        const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
        const prepared=refs.map((ref,index)=>{
          const data=snaps[index].exists?snaps[index].data():null;
          if (diagnoseIdentity(data)==='ready') return {ref,plan:null};
          const plan=planIdentityMigration(ref.id,data);
          if (!plan || plan.planToken!==rows[index].planToken) throw new Error('MIGRATION_PLAN_CHANGED');
          return {ref,plan};
        });
        for (const {ref,plan} of prepared) {
          if (!plan) continue;
          // No title, artist, lyrics, status, organization or existing identity is changed.
          tx.update(ref,plan.patch);
          tx.set(db.collection('globalCurationAudit').doc(),{action:'initialize_global_song_identity',
            songId:ref.id,actorUid,fields:Object.keys(plan.patch),migrationVersion:1,backupRef,
            timestamp:admin.firestore.FieldValue.serverTimestamp()});
        }
        return prepared.map(({ref,plan})=>({id:ref.id,status:plan?'initialized':'already_ready'}));
      });
      return res.json({success:true,results:result});
    } catch (err:any) {
      if (err?.message==='MIGRATION_PLAN_CHANGED') return res.status(409).json({error:err.message});
      return res.status(500).json({error:'MIGRATION_FAILED'});
    }
  });
}
