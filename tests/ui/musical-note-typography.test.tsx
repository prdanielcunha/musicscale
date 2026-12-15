import React from 'react';
import {render} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import {MusicalNote,MusicalChordLine,formatMusicalNote} from '../../components/common/MusicalNote';
describe('musical note display',()=>{
  it('renders authentic accidentals without changing the raw value',()=>{
    const {container}=render(<MusicalNote value="Ab"/>);
    expect(container.querySelector('[data-musical-note="Ab"]')?.textContent).toBe('A♭');
    expect(formatMusicalNote('C#m7')).toBe('C♯m7');
    expect(formatMusicalNote('Ab/Eb')).toBe('A♭/E♭');
    expect(formatMusicalNote('Fm')).toBe('Fm');
  });
  it('switches visual notation without changing the raw chord or alignment',()=> {
    const value='Bb   C#m7   F#/A#   E♭/G';
    const {container,rerender}=render(<MusicalChordLine value={value} preserveRow notation="ascii"/>);
    expect(container.textContent).toBe('Bb   C#m7   F#/A#   Eb/G');
    expect(container.firstElementChild?.getAttribute('aria-label')).toBe(value);
    expect(container.querySelectorAll('[data-chord-token]')).toHaveLength(4);
    rerender(<MusicalChordLine value={value} preserveRow notation="musical"/>);
    expect(container.textContent).toBe('B♭   C♯m7   F♯/A♯   E♭/G');
    expect(container.firstElementChild?.getAttribute('aria-label')).toBe(value);
    rerender(<MusicalNote value="Bb" notation="ascii"/>);
    expect(container.querySelector('[data-musical-note="Bb"]')?.textContent).toBe('Bb');
  });
  it('does not change arbitrary text or placeholders',()=>{
    expect(formatMusicalNote('Intro')).toBe('Intro');
    expect(formatMusicalNote('-')).toBe('-');
  });
  it('preserves spaces and one monospace cell per accidental',()=>{
    const line='  Ab   C#m7 | Fm';
    const {container}=render(<MusicalChordLine value={line}/>);
    expect(container.textContent).toBe('  A♭   C♯m7 | Fm');
    expect(container.querySelectorAll('[class*="w-[1ch]"]')).toHaveLength(2);
    expect(container.firstElementChild?.getAttribute('aria-label')).toBe(line);
    const chords = [...container.querySelectorAll('[data-chord-token]')];
    expect(chords.map(chord => chord.getAttribute('data-chord-token'))).toEqual(['Ab', 'C#m7', 'Fm']);
    expect(chords.every(chord => chord.classList.contains('whitespace-nowrap') && chord.classList.contains('inline-block'))).toBe(true);
  });
});
