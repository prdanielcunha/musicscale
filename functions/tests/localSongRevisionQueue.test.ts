import assert from 'node:assert/strict';
import { queueLocalSongRevision, revisionProposalId } from '../src/localSongRevisionQueue.js';

class FakeDb {
  docs = new Map<string, any>([['globalLibrarySharingPreferences/orgA',{organizationId:'orgA',enabled:true,revision:1,updatedBy:'owner',noticeVersion:'library-sharing-v1'}]]);
  collection(name: string) {
    return { doc: (id: string) => ({ id, path: name + '/' + id }) };
  }
  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    return fn({
      get: async (ref: any) => ({ exists: this.docs.has(ref.path), data: () => this.docs.get(ref.path) }),
      set: (ref: any, data: any) => this.docs.set(ref.path, data),
      update: (ref: any, data: any) => this.docs.set(ref.path, { ...this.docs.get(ref.path), ...data }),
    });
  }
}
async function main() {
  const db = new FakeDb();
  const base = { organizationId: 'orgA', title: 'Canto', artist: 'Autor', lyrics: 'Original',
    chords: '[C]Uma [G/B]canção', language: 'pt', originGlobalSongId: 'g1' };
  db.docs.set('songs/s1', base);
  db.docs.set('globalSongs/g1', { ...base, status: 'active', revision: 4 });
  const path = 'globalLibraryRevisionProposals/' + revisionProposalId('orgA', 's1');
  const capture = (before: any, after: any) => queueLocalSongRevision('s1', 'orgA', before, after, db);
  const privateOnly = { ...base, selectedKey: 'D', bandNotes: 'PRIVATE', bpm: 80 };
  db.docs.set('songs/s1', privateOnly);
  assert.equal(await capture(base, privateOnly), 'unchanged');
  assert.equal(db.docs.has(path), false);
  const transposed = { ...base, chords: '[D]Uma [A/C#]canção', key: 'D' };
  db.docs.set('songs/s1', transposed);
  assert.equal(await capture(base, transposed), 'unchanged');

  const changed = { ...base, lyrics: 'Alteração primeira', bandNotes: 'PRIVATE' };
  db.docs.set('songs/s1', changed);
  db.docs.set('globalLibrarySharingPreferences/orgA',{...db.docs.get('globalLibrarySharingPreferences/orgA'),enabled:false});
  assert.equal(await capture(base,changed),'ineligible');
  assert.equal(db.docs.has(path),false);
  db.docs.set('globalLibrarySharingPreferences/orgA',{...db.docs.get('globalLibrarySharingPreferences/orgA'),enabled:true});
  assert.equal(await capture(base, changed), 'queued');
  const first = db.docs.get(path);
  assert.equal(first.kind, 'published_song_update');
  assert.equal(first.status, 'awaiting_authorization');
  assert.equal(first.baseGlobalRevision, 4);
  assert.equal(first.proposalRevision, 1);
  assert.deepEqual(first.changedFields, ['lyrics']);
  assert.equal(JSON.stringify(first).includes('Alteração primeira'), false);
  assert.equal(JSON.stringify(first).includes('PRIVATE'), false);
  assert.equal(await capture(base, changed), 'already_queued');
  assert.deepEqual(db.docs.get(path), first);

  const newer = { ...changed, chords: '[C]Uma [F]canção' };
  // A newer edit can arrive before its earlier event. Compare to the full
  // published baseline rather than trusting event-only changed fields.
  const outOfOrderDb = new FakeDb();
  outOfOrderDb.docs.set('songs/s1', newer);
  outOfOrderDb.docs.set('globalSongs/g1', { ...base, status: 'active', revision: 4 });
  assert.equal(await queueLocalSongRevision('s1', 'orgA', changed, newer, outOfOrderDb), 'queued');
  assert.deepEqual(outOfOrderDb.docs.get(path).changedFields, ['chords', 'lyrics']);
  assert.equal(await queueLocalSongRevision('s1', 'orgA', base, changed, outOfOrderDb), 'stale_event');

  const transposedEditDb = new FakeDb();
  transposedEditDb.docs.set('songs/s1', { ...changed, chords: transposed.chords, key: 'D' });
  transposedEditDb.docs.set('globalSongs/g1', { ...base, status: 'active', revision: 4 });
  assert.equal(await queueLocalSongRevision('s1', 'orgA', base, changed, transposedEditDb), 'queued');
  assert.deepEqual(transposedEditDb.docs.get(path).changedFields, ['lyrics']);

  db.docs.set('songs/s1', newer);
  assert.equal(await capture(changed, newer), 'queued');
  assert.equal(db.docs.get(path).proposalRevision, 2);
  assert.deepEqual(db.docs.get(path).changedFields, ['chords', 'lyrics']);
  assert.equal(await capture(base, changed), 'stale_event');
  assert.equal(db.docs.get(path).proposalRevision, 2);
  assert.equal(await queueLocalSongRevision('s1', 'orgB', changed, newer, db), 'ineligible');

  db.docs.set('songs/s1', base);
  assert.equal(await capture(newer, base), 'queued');
  assert.equal(db.docs.get(path).status, 'no_changes');
  assert.deepEqual(db.docs.get(path).changedFields, []);
  assert.equal(db.docs.get('globalSongs/g1').lyrics, 'Original');

  const unlinked = { ...base, originGlobalSongId: undefined };
  const edited = { ...unlinked, lyrics: 'Rascunho alterado' };
  db.docs.set('songs/s1', edited);
  assert.equal(await capture(unlinked, edited), 'queued');
  assert.equal(db.docs.get(path).kind, 'pending_candidate_edit');
  assert.equal(db.docs.get(path).targetGlobalSongId, null);
  assert.equal([...db.docs.keys()].filter(k => k.startsWith('globalLibraryRevisionProposals/')).length, 1);
  db.docs.delete('songs/s1');
  assert.equal(await capture(edited, null), 'withdrawn');
  assert.equal(db.docs.get(path).status, 'withdrawn');
  assert.equal(await capture(edited, null), 'unchanged');
  console.log('Local song revision queue tests passed');
}
main().catch(error => { console.error(error); process.exit(1); });
