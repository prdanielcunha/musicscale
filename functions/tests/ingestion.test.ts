import assert from 'node:assert/strict';
import { SOURCE_DISCOVERY_RESERVATIONS, sourceDiscoveryReservationId, sourceDiscoveryReservation } from '../../utils/songDiscovery/sourceDiscoveryReservation.js';
import { ingestNewLocalSong } from '../src/globalSongIngestion.js';

class FakeDb {
  docs = new Map<string, any>(Array.from('ABCDEFGHIJKLM',c=>['globalLibrarySharingPreferences/org'+c,{organizationId:'org'+c,enabled:true,revision:1,updatedBy:'owner',noticeVersion:'library-sharing-v1'}]));
  collection(path: string) { return new FakeCollection(this, path); }
  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    return fn({
      get: async (ref: any) => ref.get(),
      set: (ref: any, data: any) => this.docs.set(ref.path, { ...this.docs.get(ref.path), ...data }),
      update: (ref: any, data: any) => {
        const previous = this.docs.get(ref.path) || {};
        this.docs.set(ref.path, { ...previous, ...data });
      }
    });
  }
}
class FakeCollection {
  constructor(private db: FakeDb, private path: string) {}
  doc(id = 'test_' + this.db.docs.size) { return new FakeRef(this.db, this.path + '/' + id); }
  where(field: string, operator: string, value: unknown) {
    assert.equal(operator, '==');
    return new FakeQuery(this.db, this.path, [{ field, value }]);
  }
}
class FakeQuery {
  private max = 10000;
  constructor(private db: FakeDb, private path: string,
    private fields: Array<{field: string; value: unknown}>) {}
  limit(count: number) { this.max = count; return this; }
  async get() {
    const docs = [...this.db.docs.entries()].filter(([path, data]) => {
      if (!path.startsWith(this.path + '/') ||
          path.slice(this.path.length + 1).includes('/')) return false;
      return this.fields.every(({field, value}) => {
        const v = field.split('.').reduce((obj: any, key: string) => obj?.[key], data);
        return v === value;
      });
    }).slice(0, this.max).map(([path, data]) => ({
      id: path.split('/').pop(), data: () => data
    }));
    return { docs };
  }
}
class FakeRef {
  id: string;
  constructor(private db: FakeDb, public path: string) {
    this.id = path.split('/').pop()!;
  }
  collection(name: string) { return new FakeCollection(this.db, this.path + '/' + name); }
  async get() { return {
    id: this.id,
    exists: this.db.docs.has(this.path),
    data: () => this.db.docs.get(this.path) || null
  }; }
}
const words = 'A luz da manhã renova nossa esperança e a voz da comunidade se levanta em harmonia para celebrar o novo dia com amor e paz';
const otherWords = 'Na caminhada da vida seguimos juntos em fé e coragem unidos pelas melodias que aquecem o coração e fazem nascer um novo canto';
const entries = (db: FakeDb, path: string) =>
  [...db.docs.entries()].filter(([p]) => p.startsWith(path + '/') &&
    !p.slice(path.length + 1).includes('/'));

async function main() {
  const db = new FakeDb();
  db.docs.set('songs/private',{organizationId:'privateOrg',title:'Private song'});
  assert.equal(await ingestNewLocalSong('private','privateOrg',db.docs.get('songs/private'),db),'ignored');
  assert.equal(entries(db,'globalLibraryCandidates').length,0);
  db.docs.set('globalLibrarySharingPreferences/orgA',{...db.docs.get('globalLibrarySharingPreferences/orgA'),enabled:false});
  db.docs.set('songs/revoked',{organizationId:'orgA',title:'Revoked song'});
  assert.equal(await ingestNewLocalSong('revoked','orgA',db.docs.get('songs/revoked'),db),'ignored');
  db.docs.set('globalLibrarySharingPreferences/orgA',{...db.docs.get('globalLibrarySharingPreferences/orgA'),enabled:true});
  db.docs.set('songs/s1', { organizationId: 'orgA', title: 'Canção da Manhã',
    artist: 'Cantora Alfa', lyrics: words, createdBy: { uid: 'ordinary1' } });
  const a = await ingestNewLocalSong('s1', 'orgA', db.docs.get('songs/s1'), db);
  assert.equal(a, 'pending', 'unique song must await human review');
  assert.equal(entries(db, 'globalSongs').length, 0);
  assert.equal(entries(db, 'globalLibraryCandidates')[0][1].status, 'pending_review');
  assert.equal(entries(db, 'globalLibraryCandidates')[0][1].classification, 'likely_unique');
  assert.ok(!db.docs.get('songs/s1').originGlobalSongId, 'local song remains intact');
  assert.equal(await ingestNewLocalSong('s1', 'orgA', db.docs.get('songs/s1'), db), 'already_processed');

  db.docs.set('songs/s2', { organizationId: 'orgB', title: 'Canção da Manhã',
    artist: 'Cantora Alfa', lyrics: words, createdBy: { uid: 'ordinary2' } });
  assert.equal(await ingestNewLocalSong('s2', 'orgB', db.docs.get('songs/s2'), db), 'pending');
  assert.equal(entries(db, 'globalSongs').length, 0, 'no candidate may auto-publish');
  assert.ok(!db.docs.get('songs/s2').originGlobalSongId, 'pending duplicate preserves local song');
  assert.equal(await ingestNewLocalSong('s2', 'orgB', db.docs.get('songs/s2'), db),
    'already_processed', 'retries must be idempotent');

  db.docs.set('songs/s3', { organizationId: 'orgC', title: 'Outro Nome da Música',
    artist: 'Cantora Beta', lyrics: words });
  assert.equal(await ingestNewLocalSong('s3', 'orgC', db.docs.get('songs/s3'), db),
    'pending', 'same lyrics under different title needs review');

  db.docs.set('songs/s4', { organizationId: 'orgD', title: 'Canção da Manhã',
    artist: 'Cantora Gama', lyrics: otherWords });
  assert.equal(await ingestNewLocalSong('s4', 'orgD', db.docs.get('songs/s4'), db),
    'pending', 'same title with independent artist/lyrics still needs human review');
  assert.equal(entries(db, 'globalSongs').length, 0);

  db.docs.set('songs/s5', { organizationId: 'orgE', title: 'Canção Nova',
    artist: '', lyrics: '' });
  assert.equal(await ingestNewLocalSong('s5', 'orgE', db.docs.get('songs/s5'), db),
    'pending', 'incomplete metadata must never auto-publish');

  db.docs.set('songs/s6', { organizationId: 'orgF', title: 'Novo Canto', artist: 'Artista Delta', lyrics: otherWords, sourceType: 'ai', aiProcessed: true });
  assert.equal(await ingestNewLocalSong('s6', 'orgF', db.docs.get('songs/s6'), db), 'pending');
  assert.equal(entries(db, 'globalSongs').length, 0, 'AI content also requires human review');

  // A retry after a curator resolves the original candidate must not create
  // another occurrence under the alternate deterministic candidate ID.
  const reviewed = entries(db, 'globalLibraryCandidates')
    .find(([, data]) => data.title === 'Canção Nova');
  assert.ok(reviewed);
  db.docs.set(reviewed[0], { ...reviewed[1], status: 'rejected' });
  const beforeRetry = db.docs.size;
  assert.equal(await ingestNewLocalSong('s5', 'orgE', db.docs.get('songs/s5'), db),
    'already_processed', 'a resolved candidate must not create a second occurrence');
  assert.equal(db.docs.size, beforeRetry);

  // A delayed creation event must analyze the current song, not old lyrics.
  const delayed = { organizationId: 'orgG', title: 'Canto atrasado', artist: 'Autor G', lyrics: words };
  db.docs.set('songs/s7', { ...delayed, lyrics: otherWords });
  assert.equal(await ingestNewLocalSong('s7', 'orgG', delayed, db), 'pending');
  const liveCandidate = entries(db, 'globalLibraryCandidates').find(([, data]) => data.title === delayed.title);
  assert.equal(liveCandidate?.[1].snapshot.lyrics, otherWords);
  const liveOccurrence = entries(db, liveCandidate![0] + '/occurrences')[0][1];
  assert.match(liveOccurrence.discovery.sourceSnapshotDigest, /^[a-f0-9]{64}$/);
  // A refreshed candidate may keep its old document ID after its title changes.
  // A new song with the original fingerprint must not be grouped into it.
  const isolatedDb=new FakeDb();
  const original={organizationId:'orgH',title:'Canto original',artist:'Autor H',lyrics:words};
  isolatedDb.docs.set('songs/old',original);
  assert.equal(await ingestNewLocalSong('old','orgH',original,isolatedDb),'pending');
  const [oldPath,oldCandidate]=entries(isolatedDb,'globalLibraryCandidates')[0];
  isolatedDb.docs.set(oldPath,{...oldCandidate,isolatedRefreshedCandidate:true,normalizedTitle:'canto alterado',
    canonicalIdentity:{...oldCandidate.canonicalIdentity,normalizedTitle:'canto alterado',lyricsFingerprint:'different'}});
  const another={...original,organizationId:'orgI'};
  isolatedDb.docs.set('songs/new',another);
  assert.equal(await ingestNewLocalSong('new','orgI',another,isolatedDb),'pending');
  assert.equal(entries(isolatedDb,'globalLibraryCandidates').length,2);
  assert.equal(entries(isolatedDb,oldPath+'/occurrences').length,1);
  // Simulate a curator approving the original candidate after discovery queries
  // but immediately before the transaction starts. No resolved record may change.
  const concurrentDb = new FakeDb();
  const first = { organizationId: 'orgJ', title: 'Canto de teste', artist: 'Autor Teste', lyrics: words };
  concurrentDb.docs.set('songs/first', first);
  assert.equal(await ingestNewLocalSong('first', 'orgJ', first, concurrentDb), 'pending');
  const [resolvedPath, resolvedCandidate] = entries(concurrentDb, 'globalLibraryCandidates')[0];
  const next = { ...first, organizationId: 'orgK' };
  concurrentDb.docs.set('songs/next', next);
  const run = concurrentDb.runTransaction.bind(concurrentDb);
  let simulateReview = true;
  concurrentDb.runTransaction = async (fn) => {
    if (simulateReview) {
      simulateReview = false;
      concurrentDb.docs.set(resolvedPath, { ...resolvedCandidate, status: 'approved' });
    }
    return run(fn);
  };
  await assert.rejects(ingestNewLocalSong('next', 'orgK', next, concurrentDb), /SOURCE_REVISION_CHANGED_RETRY/);
  assert.equal(entries(concurrentDb, resolvedPath + '/occurrences').length, 1);
  assert.equal(concurrentDb.docs.get(resolvedPath).occurrenceCount, resolvedCandidate.occurrenceCount);
  assert.equal(await ingestNewLocalSong('next', 'orgK', next, concurrentDb), 'pending');
  assert.equal(entries(concurrentDb, 'globalLibraryCandidates').length, 2);
  assert.equal(entries(concurrentDb, resolvedPath + '/occurrences').length, 1);
  // Eligibility can change without changing the musical digest (archive, draft,
  // deletion or conversion to a medley). Recheck it inside the transaction.
  for (const patch of [{ archived: true }, { deleted: true }, { isDraft: true }, { sourceType: 'medley' }]) {
    const withdrawn = new FakeDb();
    const source = { organizationId: 'orgL', title: 'Canto privado', lyrics: words };
    withdrawn.docs.set('songs/withdrawn', source);
    const tx = withdrawn.runTransaction.bind(withdrawn);
    withdrawn.runTransaction = async (fn) => {
      withdrawn.docs.set('songs/withdrawn', { ...source, ...patch });
      return tx(fn);
    };
    assert.equal(await ingestNewLocalSong('withdrawn', 'orgL', source, withdrawn), 'ignored');
    assert.equal(entries(withdrawn, 'globalLibraryCandidates').length, 0);
  }
  // Cloud Run may reserve the source under a different candidate before the
  // Functions event arrives. The shared key prevents cross-pipeline duplication.
  const sharedDb = new FakeDb();
  const sharedSong = { organizationId: 'orgM', title: 'Canto compartilhado', lyrics: words };
  sharedDb.docs.set('songs/shared', sharedSong);
  const reservationPath = SOURCE_DISCOVERY_RESERVATIONS + '/' + sourceDiscoveryReservationId('orgM', 'shared');
  sharedDb.docs.set(reservationPath, sourceDiscoveryReservation('orgM', 'shared', 'different-candidate', 'existing-occurrence'));
  assert.equal(await ingestNewLocalSong('shared', 'orgM', sharedSong, sharedDb), 'already_processed');
  assert.equal(entries(sharedDb, 'globalLibraryCandidates').length, 0);
  assert.notEqual(sourceDiscoveryReservationId('a_b', 'c'), sourceDiscoveryReservationId('a', 'b_c'));
  console.log('Universal global song ingestion tests passed');
}
main().catch(error => { console.error(error); process.exit(1); });
