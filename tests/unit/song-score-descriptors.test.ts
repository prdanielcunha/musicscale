import { describe, it, expect } from 'vitest';
import type { ScoreDescriptor } from '../../types';
import { mergeScoreDescriptors } from '../../components/songs/scoreDescriptors';

describe('song material descriptor reconciliation', () => {
  it('preserves an acknowledged upload when an older initial snapshot arrives afterward', () => {
    const existing = {id:'existing',name:'Keyboard.pdf'};
    const uploaded = {id:'new',name:'Guitar.pdf'};
    expect(mergeScoreDescriptors([existing],[uploaded])).toEqual([existing,uploaded]);
    expect(mergeScoreDescriptors([],[uploaded])).toEqual([uploaded]);
  });
  it('deduplicates the same descriptor, retaining newer metadata and distinct filenames', () => {
    const before = {id:'same',name:'A.pdf',mime:undefined};
    const after = {id:'same',name:'A.pdf',mime:'application/pdf'};
    const alias = {id:'same',name:'B.pdf',mime:'application/pdf'};
    expect(mergeScoreDescriptors([before],[after,alias])).toEqual([after,alias]);
  });
});

it('keeps distinct arrangements even when file bytes and names match',()=>{
  const a:ScoreDescriptor={id:'same',name:'Partitura.pdf',instrument:'keys',writtenKey:'G'};
  const b:ScoreDescriptor={...a,instrument:'guitar',writtenKey:'A'};
  expect(mergeScoreDescriptors([a],[b])).toEqual([a,b]);
});
