import {describe,it,expect} from 'vitest';
import {protectImportTabs,restoreProtectedTabs} from '../../utils/protectedImportTabs';
const readSection=(line:string)=>{const m=line.match(/^\[([^\]]+)\]$/);return m?{label:m[1]}:null;};
describe('protected source tablatures',()=>{
  it('excludes fret rows from AI text and preserves exact spaces and techniques',()=>{
    const solo='  e|--0h2--7b9--|  \nB|-------------|';
    const source=protectImportTabs('[Intro]\nG\n'+solo+'\n[Verse]\nWords',readSection);
    expect(source.text).not.toContain('0h2');
    expect(source.blocks[0].content).toBe(solo);
    expect(restoreProtectedTabs(source,'[Intro]\nG\n[Verse]\nWords',readSection)).toEqual([{section:'Intro',content:solo}]);
  });
  it('assigns two repeated sections by exact occurrence',()=>{
    const source=protectImportTabs('[Refrão]\nA\nE|--2--|\n[Refrão]\nB\nE|--4--|',readSection);
    expect(restoreProtectedTabs(source,'[Refrão]\nA\n[Refrão]\nB',readSection).map(tab=>tab.section)).toEqual(['Refrão 1','Refrão 2']);
  });
  it('never invents a section when AI changes the order or count',()=>{
    const source=protectImportTabs('[Intro]\nE|--2--|\n[Verse]\nA',readSection);
    expect(restoreProtectedTabs(source,'[Verse]\nA\n[Intro]',readSection)).toEqual([{section:'',content:'E|--2--|'}]);
  });
  it('preserves lyrics and ignores a chord-only measure',()=>{
    const source=protectImportTabs('[Intro]\nE | A | B |\nCante comigo\nParte 1',readSection);
    expect(source.blocks).toEqual([]);
    expect(source.text).toBe('[Intro]\nE | A | B |\nCante comigo\nParte 1');
  });
  it('keeps helper label and numbered strings',()=>{
    const source=protectImportTabs('[Intro]\nParte 1 de 2\n1|--0--|\n2|-----|',readSection);
    expect(source.blocks[0].content).toBe('Parte 1 de 2\n1|--0--|\n2|-----|');
  });
});
