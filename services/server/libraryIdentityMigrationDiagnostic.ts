import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
import { VALID_ECOSYSTEM_ROLES } from './ecosystemAuth.js';

export type IdentityDiagnostic = 'ready' | 'missing_identity' | 'missing_revision' | 'manual_review';
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !/[\/\x00-\x1f\x7f]/.test(v) && v !== '.' && v !== '..';

/** Classify, never assign or rewrite identities. Malformed existing data is not silently repaired. */
export function diagnoseIdentity(data: any): IdentityDiagnostic {
  if (!data || typeof data.title !== 'string' || !data.title.trim()) return 'manual_review';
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
        const classification = diagnoseIdentity(doc.data());
        counts[classification]++;
        return {id:doc.id, classification};
      });
      return res.json({dryRun:true, processed:docs.length, counts, rows, hasMore:result.docs.length > limit,
        nextCursor:docs.length ? docs[docs.length-1].id : null});
    } catch { return res.status(500).json({error:'MIGRATION_DIAGNOSTIC_FAILED'}); }
  });
}
