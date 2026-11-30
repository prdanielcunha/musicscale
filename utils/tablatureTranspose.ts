// ASCII tablature is a performance arrangement, not merely chord text.
// Work on a disposable view, never on the stored original.
export type TabTransposeResult =
  | {status:'unchanged'|'transposed'; content:string; relocated:boolean}
  | {status:'unsupported'|'unplayable'; content:string; relocated:false};
type Row={prefix:string; label:string; body:string};
type Note={row:number; col:number; len:number; fret:number};
const MAX_FRET=24;
const rowPattern=/^(\s*([A-Ga-g](?:#|b)?(?:[0-8])?)\s*\|)(.*)$/;
const rowOf=(line:string):Row|null=>{
  const m=line.match(rowPattern);
  return m?{prefix:m[1],label:m[2],body:m[3]}:null;
};
function standardTuning(rows:Row[]):number[]|undefined {
  // Only infer octave/string order from a complete conventional label set.
  const key=rows.map(row=>row.label.toUpperCase()).join(',');
  const tunings:Record<string,number[]>={
    'E,B,G,D,A,E':[64,59,55,50,45,40],
    'G,D,A,E':[43,38,33,28],
    'G,D,A,E,B':[43,38,33,28,23],
    'C,G,D,A,E,B':[48,43,38,33,28,23],
  };
  return tunings[key];
}
type Placed=Note & {targetRow:number; targetFret:number};
function transformBlock(rows:Row[],shift:number): {rows:string[];relocated:boolean}| 'unsupported'|'unplayable' {
  // Uncertain notation (bends with interval notation, harmonics, rhythmic
  // annotations, etc.) is never silently converted into a different technique.
  if(rows.some(r=>!/^[\d\s|xXhHpP/\\\-~vV]*$/.test(r.body))) return 'unsupported';
  const notes:Note[]=[];
  rows.forEach((r,row)=>{
    for(const m of r.body.matchAll(/\d+/g)) notes.push({row,col:m.index!,len:m[0].length,fret:Number(m[0])});
  });
  if(!notes.length) return {rows:rows.map(r=>r.prefix+r.body),relocated:false};
  if(notes.some(n=>n.fret>MAX_FRET||n.len>2)) return 'unsupported';
  const direct=notes.every(n=>n.fret+shift>=0&&n.fret+shift<=MAX_FRET);
  const tuning=standardTuning(rows);
  // Keep techniques on the same string. Revoicing a slide or hammer-on across
  // strings changes the technique, even when the destination pitch is correct.
  if(!direct && rows.some(r=>/[hHpP/\\~vVxX]/.test(r.body))) return 'unsupported';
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
    if(shiftedFrets.every(fret=>fret>=0&&fret<=MAX_FRET)&&spanOf(stopped)<=allowedStretch){
      best=event.map(n=>({...n,targetRow:n.row,targetFret:n.fret+shift}));
    }else{
      if(!tuning||rows.some(r=>/[hHpP/\\~vVxX]/.test(r.body))) return 'unsupported';
      const candidates=event.map(n=>tuning.map((open,row)=>({...n,targetRow:row,targetFret:tuning[n.row]+n.fret+shift-open})).filter(n=>
        n.targetFret>=0&&n.targetFret<=MAX_FRET &&
        // Do not overwrite a barline or another annotation on the target string.
        [...rows[n.targetRow].body.slice(col,col+span)].every(c=>/[\d\- ]/.test(c))));
      if(candidates.some(c=>!c.length))return 'unplayable';
      let bestCost=Infinity;
      const search=(index:number,chosen:Placed[],used:Set<number>)=>{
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
export function transposeAsciiTab(content:string,semitones:number):TabTransposeResult {
  if(!semitones)return {status:'unchanged',content,relocated:false};
  if(!Number.isInteger(semitones)||Math.abs(semitones)>48||content.length>64000)
    return {status:'unsupported',content,relocated:false};
  const lines=content.split('\n');let relocated=false;let found=false;
  for(let i=0;i<lines.length;){
    const row=rowOf(lines[i]);
    if(!row){i++;continue;}
    const start=i;const rows:Row[]=[];
    while(i<lines.length){
      const next=rowOf(lines[i]);if(!next)break;
      rows.push(next);i++;
    }
    if(rows.length>8)return {status:'unsupported',content,relocated:false};
    const result=transformBlock(rows,semitones);
    if(typeof result==='string')return {status:result,content,relocated:false};
    found=true;relocated ||= result.relocated;
    lines.splice(start,rows.length,...result.rows);
  }
  return found?{status:'transposed',content:lines.join('\n'),relocated}:{status:'unsupported',content,relocated:false};
}
