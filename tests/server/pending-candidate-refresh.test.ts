import {describe,expect,it} from 'vitest';
import {planPendingCandidateRefresh,makeRefreshedSnapshot,pendingSourceQueueId} from '../../utils/songDiscovery/pendingCandidateRefresh';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint';
const base={organizationId:'org1',title:'Canto',artist:'Autor',lyrics:'Original',chords:'C G',key:'C',bandNotes:'private',videoUrl:'https://example.com/private'};
const prior=sourceSnapshotDigest(base);
const occurrence={source:{organizationId:'org1',songId:'s1'},discovery:{sourceSnapshotDigest:prior}};
const candidate={status:'pending_review',occurrenceCount:1,organizationCount:1};
describe('Pending candidate refresh',()=>{
 it('replaces shareable fields only and binds exact source revision',()=>{
  const next={...base,title:'Canto novo',lyrics:'Corrigida'};
  const plan=planPendingCandidateRefresh(candidate,occurrence,next,prior);
  expect(plan.snapshot.title).toBe('Canto novo');
  expect(plan.snapshot.lyrics).toBe('Corrigida');
  expect(plan.digest).toBe(sourceSnapshotDigest(next));
  expect(plan.queueId).toBe(pendingSourceQueueId('org1','s1'));
  expect(JSON.stringify(plan.snapshot)).not.toContain('private');
 });
 it('refuses groups, stale requests, foreign source, unchanged or invalid content',()=>{
  expect(()=>planPendingCandidateRefresh({...candidate,occurrenceCount:2},occurrence,base,prior)).toThrow('SINGLETON_REVIEW_REQUIRED');
  expect(()=>planPendingCandidateRefresh(candidate,occurrence,base,'wrong')).toThrow('REVISION_CHANGED');
  expect(()=>planPendingCandidateRefresh(candidate,occurrence,{...base,organizationId:'other'},prior)).toThrow('SOURCE_UNAVAILABLE');
  expect(()=>planPendingCandidateRefresh(candidate,occurrence,base,prior)).toThrow('NO_CHANGES');
  expect(()=>makeRefreshedSnapshot({...base,lyrics:'x'.repeat(5001)})).toThrow('INVALID_CONTENT');
 });
});
