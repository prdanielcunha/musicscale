import { describe, expect, it, vi, afterEach } from 'vitest';
import { buildRevisionCorrection, projectRevisionRow, registerLibraryRevisionReview } from '../../services/server/libraryRevisionReview';
import { sourceRevisionFingerprint } from '../../utils/songDiscovery/sourceRevisionFingerprint';

const id = 'a'.repeat(64);
const source = { organizationId: 'orgA', originGlobalSongId: 'g1', title: 'Canto', artist: 'Autor',
  lyrics: 'Corrigida', chords: '[C]Canto [G]meu', language: 'pt', bandNotes: 'PRIVATE', metadata: { chordContentKey: 'C' } };
const target = { title: 'Canto', artist: 'Autor', lyrics: 'Original', chords: source.chords, language: 'pt', status: 'active', key: 'C', revision: 2 };
function setup() {
  const handlers = new Map<string, any>();
  const app = { get: (p: string, _middleware: any, h: any) => handlers.set('GET '+p, h), post: (p: string, _middleware: any, h: any) => handlers.set('POST '+p, h) };
  const docs = new Map<string, any>([
    ['globalLibrarySharingPreferences/orgA',{organizationId:'orgA',enabled:true,noticeVersion:'library-sharing-v1',updatedBy:'owner',revision:1}],
    ['songs/s1', { ...source }], ['globalSongs/g1', { ...target }],
    ['globalLibraryRevisionProposals/'+id, { organizationId: 'orgA', songId: 's1', targetGlobalSongId: 'g1', kind: 'published_song_update',
      baseGlobalRevision: 2, proposalRevision: 1, status: 'awaiting_authorization', sourceFingerprint: sourceRevisionFingerprint(source), changedFields: ['lyrics'] }]
  ]);
  let counter = 0;
  const ref = (path: string): any => ({ path, id: path.split('/').pop(), collection: (name: string) => ({ doc: (v: string) => ref(path+'/'+name+'/'+v) }) });
  const db = { collection: (name: string) => ({ doc: (v?: string) => ref(name+'/'+(v || 'audit'+ ++counter)) }),
    runTransaction: async (fn: any) => fn({
      get: async (r: any) => ({ exists: docs.has(r.path), data: () => docs.get(r.path) }),
      update: (r: any, patch: any) => docs.set(r.path, { ...docs.get(r.path), ...patch }),
      set: (r: any, data: any) => docs.set(r.path, data),
      create: (r: any, data: any) => { if (docs.has(r.path)) throw new Error('exists'); docs.set(r.path, data); }
    }) };
  registerLibraryRevisionReview(app, db, { firestore: { FieldValue: { serverTimestamp: () => 'stamp' } } }, () => {});
  async function call(action: string, body: any = {}, role = 'ceo', method = 'POST', query: any = {}) {
    const response: any = { statusCode: 200, payload: null, setHeader: vi.fn(), status(code: number) { this.statusCode = code; return this; }, json(payload: any) { this.payload = payload; return this; } };
    await handlers.get(method+' /api/curation/revision-proposals/:id/'+action)(
      { params: { id }, body, query, ecosystemContext: { uid: 'curator1', systemRole: role, hasCurationAccess: role !== 'local_admin' } }, response);
    return response;
  }
  return { docs, call };
}
afterEach(() => vi.unstubAllEnvs());
describe('Library revision review', () => {
  it('projects metadata only; ignores raw private content and evidence', () => {
    const row = projectRevisionRow(id, { organizationId: 'orgA', songId: 's1', changedFields: ['lyrics','bandNotes'], rights: { evidenceRef: 'secret' }, lyrics: 'private' }, target);
    expect(row.changedFields).toEqual(['lyrics']);
    expect(row.title).toBe('Canto');
    expect(JSON.stringify(row)).not.toMatch(/secret|private|bandNotes/);
  });
  it('preserves identity and requires verified chart key; refuses related versions', () => {
    expect(buildRevisionCorrection(target, source).patch).toEqual({ lyrics: 'Corrigida' });
    expect(() => buildRevisionCorrection(target, { ...source, language: 'es' })).toThrow('RELATED_VERSION_REQUIRED');
    expect(() => buildRevisionCorrection(target, { ...source, chords: 'C F', metadata: {} })).toThrow('CHART_KEY_UNVERIFIED');
    expect(buildRevisionCorrection(target, { ...source, chords: 'C F' }).patch).toMatchObject({ chords: 'C F', key: 'C' });
  });
  it('fails closed without legal activation, and rejects unauthorized actors', async () => {
    vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED', 'false');
    const { call } = setup();
    expect((await call('authorize', { proposalRevision: 1 })).statusCode).toBe(503);
    expect((await call('reject', { proposalRevision: 1 }, 'local_admin')).statusCode).toBe(403);
    expect((await call('reject', { proposalRevision: 1 }, 'ecosystem_support')).statusCode).toBe(403);
  });
  it('requires evidence, exact preview and current source before publishing; preserves local content', async () => {
    vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED', 'true');
    const { call, docs } = setup();
    const grant = { proposalRevision: 1, basis: 'license', evidenceRef: 'license-123', validUntil: null };
    expect((await call('preview', {}, 'ceo', 'GET', { revision: 1 })).statusCode).toBe(409);
    expect((await call('authorize', grant)).statusCode).toBe(200);
    const preview = await call('preview', {}, 'ceo', 'GET', { revision: 1 });
    expect(preview.statusCode).toBe(200);
    expect(preview.payload.after.lyrics).toBe('Corrigida');
    expect(JSON.stringify(preview.payload)).not.toContain('PRIVATE');
    const approve = { proposalRevision: 1, reviewDigest: preview.payload.reviewDigest, targetDigest: preview.payload.targetDigest };
    docs.set('songs/s1', { ...source, lyrics: 'Mais recente' });
    expect((await call('approve', approve)).statusCode).toBe(409);
    expect(docs.get('globalSongs/g1').revision).toBe(2);
    docs.set('songs/s1', { ...source });
    expect((await call('approve', approve)).statusCode).toBe(200);
    expect(docs.get('globalSongs/g1')).toMatchObject({ lyrics: 'Corrigida', revision: 3 });
    expect(docs.get('globalSongs/g1/revisions/2').snapshot.lyrics).toBe('Original');
    expect(docs.get('songs/s1')).toEqual(source);
    expect((await call('approve', approve)).statusCode).toBe(409);
  });
  it('reconciles a newer published revision without reusing rights or publishing content', async () => {
    vi.stubEnv('MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED', 'true');
    const { call, docs } = setup();
    expect((await call('authorize', { proposalRevision: 1, basis: 'license', evidenceRef: 'license-123', validUntil: null })).statusCode).toBe(200);
    docs.set('globalSongs/g1', { ...target, lyrics: 'New baseline', revision: 3 });
    expect((await call('preview', {}, 'ceo', 'GET', { revision: 1 })).statusCode).toBe(409);
    expect((await call('reconcile', { proposalRevision: 1 })).statusCode).toBe(200);
    expect(docs.get('globalLibraryRevisionProposals/'+id)).toMatchObject({ proposalRevision: 2, baseGlobalRevision: 3, status: 'awaiting_authorization', rights: null });
    expect((await call('preview', {}, 'ceo', 'GET', { revision: 2 })).statusCode).toBe(409);
    expect(docs.get('globalSongs/g1').lyrics).toBe('New baseline');
  });
  it('rejects a proposal without deleting local or global content', async () => {
    const { call, docs } = setup();
    expect((await call('reject', { proposalRevision: 1 })).statusCode).toBe(200);
    expect(docs.get('globalLibraryRevisionProposals/'+id).status).toBe('rejected');
    expect(docs.get('globalSongs/g1')).toEqual(target);
    expect(docs.get('songs/s1')).toEqual(source);
  });
});
