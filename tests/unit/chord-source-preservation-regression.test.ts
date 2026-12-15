import { describe, expect, it } from 'vitest';
import { stripTablatureArtifacts } from '../../utils/chordEngine';
import { normalizeChordDocumentStructure } from '../../utils/chordDocumentNormalizer';

describe('chord source preservation regression', () => {
  it('preserves repeated verses and their independent chord rows', () => {
    const source = 'C        G\nSanto, santo\n\nAm       F\nSanto, santo';
    expect(normalizeChordDocumentStructure(source)).toBe(source);
  });

  it('preserves underscore prolongations and exact horizontal columns', () => {
    const source = 'C             G\nSe___nhor eu te amo';
    expect(normalizeChordDocumentStructure(source)).toBe(source);
  });

  it('retains vocal lines and harmony after an explicit tab header without a new section', () => {
    const source = '[Refrão]\nA B\nPrimeira linha cantada\n[Tab - Solo]\ne|--3-5--|\nB|-------|\n    C#m     A\nSegunda linha cantada\nB\nTerceira linha cantada';
    const result = stripTablatureArtifacts(source);
    expect(result).toBe('[Refrão]\nA B\nPrimeira linha cantada\n    C#m     A\nSegunda linha cantada\nB\nTerceira linha cantada');
  });

  it('retains accompaniment next to a numbered tablature helper', () => {
    expect(stripTablatureArtifacts('Parte 1 de 2\nC G Am F\ne|--3-5--|\nLinha cantada')).toBe('C G Am F\nLinha cantada');
  });

  it('retains ordinary headings beginning with Tab', () => {
    expect(stripTablatureArtifacts('[Tabernáculo]\nC G\nCantamos juntos')).toBe('[Tabernáculo]\nC G\nCantamos juntos');
  });

  it('repairs only proven corrupt rich-copy chord prefixes', () => {
    expect(normalizeChordDocumentStructure('&gt; C   G\nSenhor')).toBe('C   G\nSenhor');
  });
});
