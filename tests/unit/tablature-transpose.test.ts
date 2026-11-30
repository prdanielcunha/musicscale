import {describe,it,expect} from 'vitest';
import {transposeAsciiTab,mergeTabDescriptors,parseTabTuning} from '../../utils/tablatureTranspose';
const guitar=(top:string,second:string,low='-----')=>['e|'+top+'|','B|'+second+'|','G|-----|','D|-----|','A|-----|','E|'+low+'|'].join('\n');
describe('ASCII tablature transposition',()=>{
  it('shifts frets in both directions and preserves saved input',()=>{
    const input='e|--3--4--5--|\nB|-----------|';
    expect(transposeAsciiTab(input,1).content).toBe('e|--4--5--6--|\nB|-----------|');
    expect(transposeAsciiTab(input,-2).content).toBe('e|--1--2--3--|\nB|-----------|');
  });
  it('moves an open high E down to the fourth fret on B',()=>{
    const input=guitar('--0--','-----');
    const result=transposeAsciiTab(input,-1);
    expect(result.status).toBe('transposed');expect(result.relocated).toBe(true);
    expect(result.content).toBe(guitar('-----','--4--'));
  });
  it('rejects a note below the lowest available pitch',()=>{
    const input=guitar('-----','-----','--0--');
    expect(transposeAsciiTab(input,-1)).toEqual({status:'unplayable',content:input,relocated:false});
  });
  it('keeps simultaneous notes and expands aligned columns at 9 -> 10',()=>{
    const result=transposeAsciiTab('e|--9--|\nB|--2--|',1);
    expect(result.content).toBe('e|--10--|\nB|--3---|');
  });
  it('keeps same-string hammer-ons and slides when both notes fit',()=>{
    expect(transposeAsciiTab('e|--3h5/7--|',1).content).toBe('e|--4h6/8--|');
  });
  it('shifts numeric bend targets while preserving the bend interval and rejects ambiguous bends',()=>{
    const bend='e|--7b9r7--|';
    expect(transposeAsciiTab(bend,1).content).toBe('e|--8b10r8--|');
    expect(transposeAsciiTab('e|--7b(1/2)--|',1).status).toBe('unsupported');
    expect(transposeAsciiTab('e|--0h2--|',-1).status).toBe('unsupported');
  });
  it('does not infer an alternative tuning from incomplete rows',()=>{
    const input='e|--0--|\nB|-----|';
    expect(transposeAsciiTab(input,-1)).toEqual({status:'unsupported',content:input,relocated:false});
  });
  it('retains original when one of several blocks is not convertible',()=>{
    const input='e|--3--|\n\nE|--0--|';
    expect(transposeAsciiTab(input,-1).content).toBe(input);
  });
  it('supports a fully labeled standard bass',()=>{
    const input='G|--0--|\nD|-----|\nA|-----|\nE|-----|';
    expect(transposeAsciiTab(input,-1).content).toBe('G|-----|\nD|--4--|\nA|-----|\nE|-----|');
  });
});

it('does not treat a newly stretched open-string chord as automatically playable',()=>{
  const input='e|--0---|\nB|--12--|';
  expect(transposeAsciiTab(input,1)).toEqual({status:'unsupported',content:input,relocated:false});
});

it('relocates with explicit alternate tuning, including numbered strings',()=>{
  const input=['1|--0--|','2|-----|','3|-----|','4|-----|'].join('\n');
  const result=transposeAsciiTab(input,-1,{tuning:['G3','D3','A2','D2']});
  expect(result.content).toBe(['1|-----|','2|--4--|','3|-----|','4|-----|'].join('\n'));
});
it('respects physical fret count minus capo',()=>{
  const input='e|--19--|';
  expect(transposeAsciiTab(input,1,{capo:3,maxFret:22}).status).toBe('unsupported');
  expect(transposeAsciiTab(input,-1,{capo:3,maxFret:22}).content).toBe('e|--18--|');
});
it('does not relocate using a contradictory custom tuning',()=>{
  const input=guitar('--0--','-----');
  expect(transposeAsciiTab(input,-1,{tuning:['D4','B3','G3','D3','A2','E2']}).status).toBe('unsupported');
});
it('supports standard seven string guitar',()=>{
  const input=guitar('--0--','-----')+'\nB|-----|';
  expect(transposeAsciiTab(input,-1).content).toBe(guitar('-----','--4--')+'\nB|-----|');
});

it('preserves tabs with different reference keys and setups',()=>{
  const original={section:'Intro',content:'e|--3--|',referenceKey:'G',setup:{capo:0,maxFret:22}};
  const shifted={...original,referenceKey:'A',setup:{capo:2,maxFret:22}};
  expect(mergeTabDescriptors([original],shifted)).toEqual([original,shifted]);
  expect(mergeTabDescriptors([original],original)).toEqual([original]);
});
it('validates explicit tuning notes with octaves',()=>{
  expect(parseTabTuning('e4 B3 G3 D3 A2 D2')).toEqual(['E4','B3','G3','D3','A2','D2']);
  expect(parseTabTuning('E B G D A E')).toBeUndefined();
});
it('supports an eight string instrument and refuses ambiguous natural harmonics',()=>{
  const input=guitar('--0--','-----')+'\nB|-----|\nF#|-----|';
  expect(transposeAsciiTab(input,-1).content).toBe(guitar('-----','--4--')+'\nB|-----|\nF#|-----|');
  const harmonic='e|--<12>--|';
  expect(transposeAsciiTab(harmonic,1)).toEqual({status:'unsupported',content:harmonic,relocated:false});
});
