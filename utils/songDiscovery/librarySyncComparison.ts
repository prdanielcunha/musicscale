/** Conservative three-way comparison. No persistence or automatic merge. */
export const syncFields=['title','artist','lyrics','chords','chordsUrl','videoUrl'] as const;
export type SyncField=typeof syncFields[number];
export type SyncFieldState='unchanged'|'local_only'|'catalog_only'|'converged'|'conflict'|'chart_review';
type Content=Record<string,unknown>;
const text=(v:unknown)=>typeof v==='string'?v.replace(/\r\n?/g,'\n'):'';

export function compareLibraryRevisions(base:Content,local:Content,current:Content){
  return syncFields.map(field=>{
    const a=text(base[field]),b=text(local[field]),c=text(current[field]);
    let state:SyncFieldState='unchanged';
    if(b===c&&a!==b)state='converged';
    else if(a===c&&a!==b)state='local_only';
    else if(a===b&&a!==c)state='catalog_only';
    else if(a!==b&&a!==c&&b!==c)state='conflict';
    // Charts carry their own source key; never suggest a blind replacement.
    // A key change may also matter even if chord strings are identical.
    if(field==='chords'&&(state==='catalog_only'||state==='conflict'||
      text(base.key)!==text(current.key)||text(base.originalKey)!==text(current.originalKey)))state='chart_review';
    return {field,state};
  });
}
