// ASCII tablature is a performance arrangement, not merely chord text.
// Work on a disposable view, never on the stored original.
import type { TablatureSetup } from '../types';
export type TabTransposeResult =
  | {status:'unchanged'|'transposed'; content:string; relocated:boolean}
  | {status:'unsupported'|'unplayable'; content:string; relocated:false};
type Row={prefix:string; label:string; body:string};
type TabDescriptor={section:string;content:string;referenceKey?:string;setup?:TablatureSetup};
export function tabSetupKey(setup?:TablatureSetup):string {
  return JSON.stringify([setup?.tuning??null,setup?.capo??0,setup?.maxFret??MAX_FRET]);
}
export function mergeTabDescriptors<T extends TabDescriptor>(previous:readonly T[], next:T):T[] {
  const same=(tab:T)=>tab.section===next.section && tab.content===next.content &&
    tab.referenceKey===next.referenceKey && tabSetupKey(tab.setup)===tabSetupKey(next.setup);
  return [...previous.filter(tab=>!same(tab)),next];
}
type Note={row:number; col:number; len:number; fret:number};
const MAX_FRET=24;
const rowPattern=/^(\s*([A-Ga-g](?:#|b)?(?:[0-8])?|[1-8])\s*\|)(.*)$/;
const rowOf=(line:string):Row|null=>{
  const m=line.match(rowPattern);
  return m?{prefix:m[1],label:m[2],body:m[3]}:null;
};
const pitchClass:Record<string,number>={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
function parseNote(label:string):number|undefined {
  const match=label.match(/^([A-Ga-g])([#b]?)([0-8])$/);
  if(!match)return undefined;
  return (Number(match[3])+1)*12+pitchClass[match[1].toUpperCase()]+(match[2]==='#'?1:match[2]==='b'?-1:0);
}
export function parseTabTuning(input:string):string[]|undefined {
  const notes=input.trim().split(/[\s,;]+/);
  if(notes.length<4||notes.length>8||notes.some(n=>parseNote(n)===undefined))return undefined;
  return notes.map(n=>n[0].toUpperCase()+n.slice(1));
}
function labelMatches(label:string,midi:number,index:number):boolean {
  if(/^[1-8]$/.test(label))return Number(label)===index+1;
  const exact=parseNote(label);
  if(exact!==undefined)return exact===midi;
  const note=label.match(/^([A-Ga-g])([#b]?)$/);
  if(!note)return false;
  const pc=pitchClass[note[1].toUpperCase()]+(note[2]==='#'?1:note[2]==='b'?-1:0);
  return ((pc%12)+12)%12===midi%12;
}
export function hasAsciiTabRows(content:string):boolean {
  return content.split('\n').some(line=>{const row=rowOf(line);return !!row && /[-\d]/.test(row.body) && !/[a-z]{3,}/i.test(row.body);});
}
function standardTuning(rows:Row[]):number[]|undefined {
  // Only infer octave/string order from a complete conventional label set.
  const key=rows.map(row=>row.label.toUpperCase()).join(',');
  const tunings:Record<string,number[]>={
    'E,B,G,D,A,E':[64,59,55,50,45,40],
    'E,B,G,D,A,D':[64,59,55,50,45,38],
    'E,B,G,D,A,E,B':[64,59,55,50,45,40,35],
    'E,B,G,D,A,E,B,F#':[64,59,55,50,45,40,35,30],
    'G,D,A,E':[43,38,33,28],
    'G,D,A,E,B':[43,38,33,28,23],
    'C,G,D,A,E,B':[48,43,38,33,28,23],
  };
  const explicit=rows.map(row=>parseNote(row.label));
  if(explicit.every((n):n is number=>n!==undefined))return explicit;
  return tunings[key];
}
type Placed=Note & {targetRow:number; targetFret:number};
function transformBlock(rows:Row[],shift:number,setup:TablatureSetup,budget:{remaining:number}): {rows:string[];relocated:boolean}| 'unsupported'|'unplayable' {
  const capo=setup.capo??0;
  const fretLimit=(setup.maxFret??MAX_FRET)-capo;
  if(!Number.isInteger(capo)||capo<0||capo>12||!Number.isInteger(fretLimit)||fretLimit<0||fretLimit>36)return 'unsupported';
  const explicit=setup.tuning?.map(parseNote);
  if(explicit?.some(note=>note===undefined))return 'unsupported';
  let tuning=standardTuning(rows);
  if(explicit){
    // A complete custom setup overrides inference; never infer relocation
    // from an incomplete block or from a mismatched string order.
    tuning=undefined;
    if(explicit.length===rows.length){
      if(!rows.every((row,i)=>labelMatches(row.label,explicit[i]!,i)))return 'unsupported';
      tuning=explicit as number[];
    }
  }
  if(tuning)tuning=tuning.map(open=>open+capo);
  // Uncertain notation (bends with interval notation, harmonics, rhythmic
  // annotations, etc.) is never silently converted into a different technique.
  // Only numeric target bends, e.g. 7b9 or 7b9r7, are unambiguous.
  if(rows.some(r=>!/^[\d\s|xXhHpP/\\\-~vVbBrR]*$/.test(r.body) ||
    /[bBrR]/.test(r.body.replace(/\d+[bB]\d+(?:[rR]\d+)?/g,'')))) return 'unsupported';
  if(rows.some(r=>[...r.body.matchAll(/(\d+)[bB](\d+)(?:[rR](\d+))?/g)].some(match=>
    Number(match[1])+shift<=0 || Number(match[2])<=Number(match[1]) ||
    (match[3]!==undefined && Number(match[3])!==Number(match[1])))))return 'unsupported';
  const notes:Note[]=[];
  rows.forEach((r,row)=>{
    for(const m of r.body.matchAll(/\d+/g)) notes.push({row,col:m.index!,len:m[0].length,fret:Number(m[0])});
  });
  if(!notes.length) return {rows:rows.map(r=>r.prefix+r.body),relocated:false};
  if(notes.some(n=>n.fret>fretLimit||n.len>2)) return 'unsupported';
  const direct=notes.every(n=>n.fret+shift>=0&&n.fret+shift<=fretLimit);
  // Keep techniques on the same string. Revoicing a slide or hammer-on across
  // strings changes the technique, even when the destination pitch is correct.
  if(!direct && rows.some(r=>/[hHpP/\\~vVxXbBrR]/.test(r.body))) return 'unsupported';
  if(!direct && !tuning) return 'unsupported';
  if(!direct && rows.some(r=>r.body.length!==rows[0].body.length)) return 'unsupported';
  const byColumn=new Map<number,Note[]>();
  notes.forEach(n=>byColumn.set(n.col,[...(byColumn.get(n.col)||[]),n]));
  const placed:Placed[]=[];
  const width=Math.max(...rows.map(r=>r.body.length));
  const growth=Array<number>(width).fill(0);
  let previousEnd=0;
  for(const [col,event] of [...byColumn].sort((a,b)=>a[0]-b[0])){
    const span=Math.max(...event.map(n=>n.len));
    // Multi-digit notes that overlap different event columns are ambiguous.
    if(col<previousEnd) return 'unsupported';
    previousEnd=col+span;
    let best:Placed[]|undefined;
    const shiftedFrets=event.map(n=>n.fret+shift);
    const stopped=shiftedFrets.filter(n=>n>0);
    const originalStopped=event.map(n=>n.fret).filter(n=>n>0);
    const spanOf=(frets:number[])=>frets.length?Math.max(...frets)-Math.min(...frets):0;
    // Open strings can become stopped strings after a shift; do not assume
    // the resulting chord remains reachable just because its frets are valid.
    const allowedStretch=Math.max(5,spanOf(originalStopped));
    if(shiftedFrets.every(fret=>fret>=0&&fret<=fretLimit)&&spanOf(stopped)<=allowedStretch){
      best=event.map(n=>({...n,targetRow:n.row,targetFret:n.fret+shift}));
    }else{
      if(!tuning||rows.some(r=>/[hHpP/\\~vVxXbBrR]/.test(r.body))) return 'unsupported';
      const candidates=event.map(n=>tuning.map((open,row)=>({...n,targetRow:row,targetFret:tuning[n.row]+n.fret+shift-open})).filter(n=>
        n.targetFret>=0&&n.targetFret<=fretLimit &&
        // Do not overwrite a barline or another annotation on the target string.
        [...rows[n.targetRow].body.slice(col,col+span)].every(c=>/[\d\- ]/.test(c))));
      if(candidates.some(c=>!c.length))return 'unplayable';
      let bestCost=Infinity;
      const search=(index:number,chosen:Placed[],used:Set<number>)=>{
        if(--budget.remaining<0)return;
        if(index===candidates.length){
          const frets=chosen.map(n=>n.targetFret).filter(n=>n>0);
          const stretch=frets.length?Math.max(...frets)-Math.min(...frets):0;
          // A large simultaneous stretch is not a reliable playable voicing.
          if(stretch>allowedStretch)return;
          const cost=chosen.reduce((sum,n)=>sum+Math.abs(n.targetRow-n.row)*10+Math.abs(n.targetFret-(n.fret+shift)),0)+stretch*3;
          if(cost<bestCost){bestCost=cost;best=[...chosen];}
          return;
        }
        for(const n of candidates[index]){
          if(used.has(n.targetRow))continue;
          used.add(n.targetRow);chosen.push(n);search(index+1,chosen,used);chosen.pop();used.delete(n.targetRow);
        }
      };
      search(0,[],new Set());
      if(budget.remaining<0)return 'unsupported';
    }
    if(!best)return 'unplayable';
    for(const n of best)placed.push(n);
    // Expand each time column consistently across all strings when 9 -> 10.
    const newSpan=Math.max(span,...best.map(n=>String(n.targetFret).length));
    growth[col+span-1]=newSpan-span;
  }
  const offset:number[]=[];let extra=0;
  for(let i=0;i<width;i++){offset[i]=i+extra;extra+=growth[i];}
  const output=rows.map(r=>{
    const chars:string[]=[];
    for(let i=0;i<r.body.length;i++){chars.push(r.body[i]);for(let j=0;j<growth[i];j++)chars.push(r.body[i]===' '?' ':'-');}
    return chars;
  });
  for(const n of notes){
    for(let i=n.col;i<n.col+n.len;i++){
      output[n.row][offset[i]]='-';
      for(let j=1;j<=growth[i];j++)output[n.row][offset[i]+j]='-';
    }
  }
  for(const n of placed){
    const digits=String(n.targetFret);
    for(let i=0;i<digits.length;i++){
      const pos=offset[n.col]+i;
      if(pos>=output[n.targetRow].length||!/[ -]/.test(output[n.targetRow][pos]))return 'unsupported';
      output[n.targetRow][pos]=digits[i];
    }
  }
  return {rows:rows.map((r,i)=>r.prefix+output[i].join('')),relocated:placed.some(n=>n.row!==n.targetRow)};
}
export function transposeAsciiTab(content:string,semitones:number,setup:TablatureSetup={}):TabTransposeResult {
  if(!semitones)return {status:'unchanged',content,relocated:false};
  if(!Number.isInteger(semitones)||Math.abs(semitones)>48||content.length>64000)
    return {status:'unsupported',content,relocated:false};
  const lines=content.split('\n');let relocated=false;let found=false;
  const budget={remaining:50000};
  for(let i=0;i<lines.length;){
    const row=rowOf(lines[i]);
    if(!row){i++;continue;}
    const start=i;const rows:Row[]=[];
    while(i<lines.length){
      const next=rowOf(lines[i]);if(!next)break;
      rows.push(next);i++;
    }
    if(rows.length>8)return {status:'unsupported',content,relocated:false};
    const result=transformBlock(rows,semitones,setup,budget);
    if(typeof result==='string')return {status:result,content,relocated:false};
    found=true;relocated ||= result.relocated;
    lines.splice(start,rows.length,...result.rows);
  }
  return found?{status:'transposed',content:lines.join('\n'),relocated}:{status:'unsupported',content,relocated:false};
}
