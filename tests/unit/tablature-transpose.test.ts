import {describe,it,expect} from 'vitest';
import {transposeAsciiTab} from '../../utils/tablatureTranspose';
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
  it('does not guess bend notation or move a connected technique to another string',()=>{
    const bend='e|--7b9--|';
    expect(transposeAsciiTab(bend,1).status).toBe('unsupported');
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
