import {describe,it,expect} from 'vitest';
import {planProvenanceMigration} from '../../services/server/libraryProvenanceMigration.js';
import {sourceSnapshotDigest} from '../../utils/songDiscovery/sourceRevisionFingerprint.js';
const song={title:'Original test song',chords:'C F',revision:1,contribution:{organizationId:'org1',songId:'song2',userName:'Contributor',extra:'historical metadata'}};
const preference={organizationId:'org1',enabled:true,noticeVersion:'library-sharing-v1',revision:1,updatedBy:'owner'};
describe('historical provenance reconciliation',()=>{
  it('copies all legacy fields without asserting historical consent or rights',()=>{
    const plan=planProvenanceMigration('global1',song,null,preference,null);
    expect(plan).toMatchObject({classification:'eligible',currentConsent:'currently_enabled',rights:'review_required',
      patch:{organizationId:'org1',songId:'song2',userName:'Contributor',legacyContribution:song.contribution}});
    expect(plan.patch).not.toHaveProperty('rightsStatus');
    expect(song.contribution.extra).toBe('historical metadata');
  });
  it('never overwrites conflicting origin',()=>{
    expect(planProvenanceMigration('global1',song,{organizationId:'another'},null,null).classification).toBe('manual_review');
  });
  it('binds the token to the exact source and current policy',()=>{
    const first=planProvenanceMigration('global1',song,null,preference,null);
    const next=planProvenanceMigration('global1',song,null,{...preference,enabled:false},null);
    expect(next.planToken).not.toBe(first.planToken);
    expect(next.currentConsent).toBe('not_verified');
    expect(planProvenanceMigration('global1',{...song,chords:'D G'},null,preference,null).planToken).not.toBe(first.planToken);
  });
  it('does not fabricate missing origin or treat stale grants as verified',()=>{
    expect(planProvenanceMigration('global1',{title:'Test'},null,null,null).classification).toBe('unknown_origin');
    const grant={status:'authorized',scope:'global_publication',validUntil:null,publishedDigest:sourceSnapshotDigest(song)};
    expect(planProvenanceMigration('global1',{...song,rightsStatus:'authorized'},null,null,grant).rights).toBe('verified_record');
    expect(planProvenanceMigration('global1',{...song,chords:'D G',rightsStatus:'authorized'},null,null,grant).rights).toBe('review_required');
  });
});

import {legacyOccurrenceDigest} from '../../services/server/libraryLegacyCandidateReconciliation.js';
describe('legacy candidate reconciliation',()=>{
  const source={organizationId:'org1',title:'Test original',artist:'Test artist',lyrics:'Example'};
  const occurrence={source:{organizationId:'org1',songId:'s1'},snapshot:{title:source.title,artist:source.artist,lyrics:source.lyrics}};
  it('records only exact current sources',()=>{
    expect(legacyOccurrenceDigest(occurrence,source)).toBe(sourceSnapshotDigest(source));
    expect(()=>legacyOccurrenceDigest(occurrence,{...source,lyrics:'New'})).toThrow('SOURCE_REVISION_CHANGED');
    expect(()=>legacyOccurrenceDigest(occurrence,{...source,organizationId:'other'})).toThrow('SOURCE_UNAVAILABLE');
  });
});
