export interface ProtectedTab {section:string;content:string}
interface SourceBlock {sectionIndex:number;content:string}
export interface ProtectedImport {text:string;sections:string[];blocks:SourceBlock[]}
type SectionReader=(line:string)=>{label:string;remainder?:string}|null;
const fold=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
const isTabRow=(line:string)=>/^\s*(?:[A-Ga-g](?:#|b)?(?:[0-8])?|[1-8])\s*\|[-\s\d|xXhHpP/\\~vVbBrR<>()tT.+^]*$/.test(line)&&/[-\d]/.test(line.slice(line.indexOf('|')+1));
const numberedHelper=(line:string)=>/^\s*\[?(?:parte|part)\s+\d+(?:\s+(?:de|of)\s+\d+)?\]?\s*$/i.test(line);
export function protectImportTabs(source:string,readSection:SectionReader):ProtectedImport {
  const lines=source.replace(/\r\n?/g,'\n').split('\n');
  const sections:string[]=[];const blocks:SourceBlock[]=[];const out:string[]=[];
  let sectionIndex=-1;
  for(let i=0;i<lines.length;){
    const start=i;
    if(numberedHelper(lines[i])&&isTabRow(lines[i+1]||''))i++;
    if(isTabRow(lines[i])){
      while(i<lines.length&&isTabRow(lines[i]))i++;
      blocks.push({sectionIndex,content:lines.slice(start,i).join('\n')});
      out.push('');continue;
    }
    const section=readSection(lines[i]);
    if(section){sections.push(section.label);sectionIndex=sections.length-1;}
    out.push(lines[i]);i++;
  }
  return {text:out.join('\n'),sections,blocks};
}
// Attach only when the complete section sequence matches; otherwise keep unplaced.
export function restoreProtectedTabs(source:ProtectedImport,chart:string,readSection:SectionReader):ProtectedTab[]{
  const target=chart.replace(/\r\n?/g,'\n').split('\n').map(readSection).filter((s):s is NonNullable<typeof s>=>!!s).map(s=>s.label);
  const same=source.sections.length===target.length&&source.sections.every((s,i)=>fold(s)===fold(target[i]));
  return source.blocks.map(block=>{
    if(!same||block.sectionIndex<0)return {section:'',content:block.content};
    const label=target[block.sectionIndex], key=fold(label);
    const matches=target.filter(s=>fold(s)===key).length;
    const occurrence=target.slice(0,block.sectionIndex+1).filter(s=>fold(s)===key).length;
    const candidate=matches>1?label+' '+occurrence:label;
    if(matches>1&&target.some(s=>fold(s)===fold(candidate)))return {section:'',content:block.content};
    return {section:candidate,content:block.content};
  });
}
