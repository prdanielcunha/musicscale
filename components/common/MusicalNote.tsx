import React from 'react';
import { isChordToken } from '../../utils/chordEngine';

export type MusicalNotation = 'musical' | 'ascii';

const glyph=(value:string)=>value==='#'||value==='♯'?'♯':'♭';
const notePattern=/^([A-Ga-g])([#b♯♭]{0,2})(.*)$/;
export function formatMusicalNote(value:string):string {
  const match=value.match(notePattern);
  if(!match||!isChordToken(value.replace(/♭/g,'b').replace(/♯/g,'#')))return value;
  return match[1]+match[2].split('').map(glyph).join('')+
    match[3].replace(/([#b♯♭])(?=\d|$)/g,(_,accidental)=>glyph(accidental));
}

function displayNote(value: string, notation: MusicalNotation): string {
  if (notation === 'musical') return formatMusicalNote(value);
  const canonical = value.replace(/♭/g, 'b').replace(/♯/g, '#');
  return isChordToken(canonical) ? canonical : value;
}

function accidental(value:string,index:number,mono:boolean) {
  return <span key={index} aria-hidden="true" className={mono?'inline-block w-[1ch] text-center':'inline-block'}
    style={mono?{fontSize:'1em',lineHeight:1}:undefined}>
    <span style={{display:'inline-block',fontSize:'0.76em',lineHeight:1,transform:'translateY(-0.14em)',fontFamily:'Arial, "Segoe UI Symbol", "Noto Music", sans-serif'}}>{glyph(value)}</span>
  </span>;
}
function visualNote(value:string,mono:boolean) {
  return Array.from(value).map((char,index)=>
    char==='♭'||char==='♯'?accidental(char,index,mono):char
  );
}
/** Presentation only: do not pass formatted glyphs into audio, storage or chord transposition. */
export function MusicalNote({value,className='',notation='musical'}:{value:string;className?:string;notation?:MusicalNotation}) {
  const formatted=displayNote(value,notation);
  return <span className={'inline-block whitespace-nowrap leading-none tracking-normal '+className} aria-label={formatted} data-musical-note={value}>
    <span aria-hidden="true">{notation === 'ascii' ? formatted : visualNote(formatted,false)}</span>
  </span>;
}
/** Keep the accidental cell the same width as the original ASCII character. */
export function MusicalChordLine({value, preserveRow = false, notation = 'musical'}:{value:string; preserveRow?:boolean; notation?:MusicalNotation}) {
  return <span className={preserveRow ? "whitespace-pre" : "whitespace-pre-wrap"} aria-label={value}>
    <span aria-hidden="true">{value.split(/(\s+|\|)/).map((token,index)=>
      isChordToken(token.replace(/♭/g,'b').replace(/♯/g,'#'))
        ? <span key={index} data-chord-token={token} className="inline-block whitespace-nowrap">{notation === 'ascii' ? displayNote(token,notation) : visualNote(formatMusicalNote(token),true)}</span>
        : <React.Fragment key={index}>{notation === 'ascii' ? token : visualNote(formatMusicalNote(token),true)}</React.Fragment>
    )}</span>
  </span>;
}
