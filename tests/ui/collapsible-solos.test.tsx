import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { parseChordsAndLyrics, buildSongSectionNavigatorItems, TechnicalPassage } from '../../components/songs/ChordsRenderer';

const tab = 'E|--0--2--4--|\nB|--0--2--4--|';

describe('optional solo passages', () => {
  it('keeps intro accompaniment and vocals while grouping multipart tablature', () => {
    const parsed = parseChordsAndLyrics(`[Intro]\nE A9 C#m7\nParte 1 de 2\nE\n${tab}\n\nParte 2 de 2\n${tab}\n[Primeira Parte]\nA9\nMe escutas quando clamo`);
    expect(parsed.filter(line => line.type === 'technical')).toHaveLength(1);
    expect(parsed.find(line => line.content === 'E A9 C#m7')?.type).toBe('chord');
    expect(parsed.find(line => line.content === 'Me escutas quando clamo')?.type).toBe('lyric');
    expect(buildSongSectionNavigatorItems(parsed).map(section => section.label)).toEqual(['Intro', 'Primeira Parte']);
  });
  it('collapses explicit solos, but retains instrumental accompaniment', () => {
    const parsed = parseChordsAndLyrics('[Solo]\nAm G F E\n[Instrumental]\nC G Am F\n[Refrão]\nC\nSanto');
    expect(parsed[0]).toEqual({ type: 'technical', content: '[Solo]\nAm G F E' });
    expect(buildSongSectionNavigatorItems(parsed).map(section => section.label)).toEqual(['Instrumental', 'Refrão']);
  });
  it('makes extracted legacy tabs accessible without orphan part labels', () => {
    const parsed = parseChordsAndLyrics('[Intro]\nE A9\nParte 1 de 2\nE\n[Primeira Parte]\nA9\nCantamos', [{ section: 'Intro', content: tab }]);
    expect(parsed.some(line => line.content === 'Parte 1 de 2')).toBe(false);
    expect(parsed.some(line => line.type === 'technical' && line.content.includes(tab))).toBe(true);
    expect(parsed.some(line => line.type === 'technical' && line.content.includes('Parte 1 de 2'))).toBe(true);
    expect(parsed.some(line => line.content === 'E A9')).toBe(true);
  });
  it('never removes numbered vocal sections because the song also has tabs', () => {
    const parsed = parseChordsAndLyrics('[Parte 1]\nC G\nCantamos juntos', [{ section: 'Solo', content: tab }]);
    expect(parsed[0]).toEqual({ type: 'section', content: '[Parte 1]' });
    expect(parsed.some(line => line.content === 'Cantamos juntos')).toBe(true);
  });
  it('collapses legacy duplicate chord helpers but retains the sung verse', () => {
    const parsed = parseChordsAndLyrics('[Primeira Parte]\nA9\n[Primeira Parte]\nE\nMe escutas', [{ section: 'Intro', content: tab }]);
    expect(buildSongSectionNavigatorItems(parsed).map(section => section.label)).toEqual(['Primeira Parte']);
    expect(parsed.some(line => line.type === 'technical' && line.content.includes('A9'))).toBe(true);
    expect(parsed.some(line => line.content === 'Me escutas')).toBe(true);
  });
  it('starts closed and supports opening and closing via the native control', () => {
    const { container } = render(<TechnicalPassage content={tab} color="#60a5fa" />);
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    fireEvent.click(screen.getByText('technicalParts.view_tab'));
    expect(details.open).toBe(true);
    fireEvent.click(screen.getByText('technicalParts.hide_tab'));
    expect(details.open).toBe(false);
  });
  it('keeps the inline progression and multipart accompaniment outside collapsed tablature', () => {
    const content = `[Solo 1] C7M  G/B  Am7\n\nParte 1 de 3\n  C7M\n${tab}\nParte 2 de 3\n  G/B\n${tab}\nParte 3 de 3\n  Am7`;
    const { container } = render(<TechnicalPassage content={content} color="#60a5fa" />);
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.previousElementSibling).toHaveTextContent('C7M G/B Am7');
    expect(details.previousElementSibling).toHaveTextContent('Parte 3 de 3');
    expect(details.previousElementSibling).not.toHaveTextContent('E|--0');
    fireEvent.click(details.querySelector('summary')!);
    expect(details.previousElementSibling).toBeVisible();
    expect(details.previousElementSibling).toHaveTextContent('C7M G/B Am7');
    const technical = details.querySelector('pre')?.textContent;
    expect(technical).toContain(tab);
    expect(technical).toContain('Parte 2 de 3');
    expect(technical).not.toContain('C7M');
    expect(technical).not.toContain('G/B');
    expect(technical).not.toContain('Am7');
    fireEvent.click(details.querySelector('summary')!);
    expect(details.open).toBe(false);
    expect(details.previousElementSibling).toHaveTextContent('Am7');
  });

  it('renders a chord-only solo directly without an empty tablature control', () => {
    const { container } = render(<TechnicalPassage content={'[Solo] Am G F E'} color="#60a5fa" />);
    expect(container.querySelector('details')).toBeNull();
    expect(container).toHaveTextContent('Am G F E');
  });

  it('opens tablature by preference and preserves leading columns', () => {
    const content = `  ${tab}  `;
    const { container } = render(<TechnicalPassage content={content} color="#60a5fa" showByDefault />);
    expect(container.querySelector('details')?.open).toBe(true);
    expect(container.querySelector('pre')?.textContent).toBe(content);
  });
});

it('keeps identical solos at both assigned sections', () => {
  const content = 'e|--0-2-3--|';
  const parsed = parseChordsAndLyrics('[Intro]\nA\n[Refrão]\nTe louvo', [
    {section:'Intro',content}, {section:'Refrão',content}
  ]);
  expect(parsed.filter(line => line.type === 'technical' && line.content === content)).toHaveLength(2);
});

it('keeps an unplaced solo available when the existing song has no chart', () => {
  const content = 'e|--0-2-3--|';
  expect(parseChordsAndLyrics('', [{section:'',content}])).toContainEqual({type:'technical',content,unplaced:true});
});

it('preserves distinct explicit reference keys and original fret positions', () => {
  const content='E|--0--2--4--|';
  const parsed=parseChordsAndLyrics('[Intro]\nG\n[Refrão]\nCantamos',[
    {section:'Intro',content,referenceKey:'G'},
    {section:'Intro',content,referenceKey:'A'}
  ]);
  expect(parsed.filter(line=>line.type==='technical').map(line=>[line.content,line.referenceKey])).toEqual([[content,'G'],[content,'A']]);
});
it('shows reference and transposes the tab, with an original toggle', () => {
  const {container}=render(<TechnicalPassage content={tab} color="#60a5fa" showByDefault referenceKey="G" performanceKey="A" />);
  expect(screen.getByText('technicalParts.tab_reference')).toBeInTheDocument();
  expect(screen.getByText('technicalParts.tab_transposed')).toBeInTheDocument();
  expect(container.querySelector('pre')?.textContent).toBe('E|--2--4--6--|\nB|--2--4--6--|');
  fireEvent.click(screen.getByText('technicalParts.tab_show_original'));
  expect(container.querySelector('pre')?.textContent).toBe(tab);
});
it('does not warn for enharmonic equivalents and identifies unknown origins', () => {
  const {rerender}=render(<TechnicalPassage content={tab} color="#60a5fa" showByDefault referenceKey="Db" performanceKey="C#" />);
  expect(screen.queryByText('technicalParts.tab_key_mismatch')).not.toBeInTheDocument();
  rerender(<TechnicalPassage content={tab} color="#60a5fa" showByDefault performanceKey="A" />);
  expect(screen.getByText('technicalParts.tab_reference_unknown')).toBeInTheDocument();
});

it('keeps separate configurations in the same section and preserves the setup',()=>{
  const content='e|--3--|';
  const result=parseChordsAndLyrics('[Intro]\nG\n[Refrão]\nCantamos',[
    {section:'Intro',content,referenceKey:'G',setup:{capo:0,maxFret:22}},
    {section:'Intro',content,referenceKey:'G',setup:{capo:2,maxFret:22}}
  ]).filter(line=>line.type==='technical');
  expect(result.map(line=>line.setup?.capo)).toEqual([0,2]);
});
it('uses signed control changes for legacy tabs and returns to original without drift',()=>{
  const content='e|--3--4--|';
  const {container,rerender}=render(<TechnicalPassage content={content} color="#60a5fa" showByDefault transpose={1}/>);
  expect(container.querySelector('pre')?.textContent).toBe('e|--4--5--|');
  rerender(<TechnicalPassage content={content} color="#60a5fa" showByDefault transpose={-1}/>);
  expect(container.querySelector('pre')?.textContent).toBe('e|--2--3--|');
  rerender(<TechnicalPassage content={content} color="#60a5fa" showByDefault transpose={0}/>);
  expect(container.querySelector('pre')?.textContent).toBe(content);
});

it('keeps the accompaniment outside the collapsed tablature', () => {
  const { container } = render(<TechnicalPassage content={`[Solo] Am F\nC G\n${tab}`} color="#60a5fa" />);
  const details = container.querySelector('details')!;
  expect(details.open).toBe(false);
  const accompaniment = details.previousElementSibling!;
  expect(accompaniment.textContent).toContain('C G');
  expect(accompaniment.textContent).toContain('Am F');
});

it('shows chord-only solos without requiring a disclosure to view the base', () => {
  const { container } = render(<TechnicalPassage content={'[Solo]\nAm F'} color="#60a5fa" />);
  expect(container.textContent).toContain('Am F');
  expect(container.querySelector('details')).toBeNull();
});

 it('keeps annotations and original/transposed tabs without repeating harmonic rows', () => {
  const content = '[Solo] C G\nC G\n' + tab + '\nAnotação de execução';
  const {container} = render(<TechnicalPassage content={content} color="#60a5fa" showByDefault referenceKey="G" performanceKey="A" />);
  const base = screen.getByTestId('technical-accompaniment');
  expect(base).toBeVisible();
  expect(base).toHaveTextContent('C G');
  expect(container.querySelector('pre')?.textContent).toContain('Anotação de execução');
  expect(container.querySelector('pre')?.textContent).not.toContain('C G');
  fireEvent.click(screen.getByText('technicalParts.tab_show_original'));
  expect(container.querySelector('pre')?.textContent).toContain(tab);
  expect(base).toBeVisible();
});
