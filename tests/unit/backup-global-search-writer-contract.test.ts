import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('Global backup publication boundary',()=>{
  it('refuses direct global restoration before checkpoint creation and rejects legacy plans',()=>{
    const source=readFileSync('services/backupService.ts','utf8');
    const restore=source.slice(source.indexOf('export const restoreBackup'));
    expect(restore.indexOf("if (options.saveToGlobalLibrary) throw new Error('GLOBAL_RESTORE_REQUIRES_CURATION')")).toBeGreaterThanOrEqual(0);
    expect(restore.indexOf("if (options.saveToGlobalLibrary) throw new Error('GLOBAL_RESTORE_REQUIRES_CURATION')")).toBeLessThan(restore.indexOf('await prepareCheckpoint'));
    expect(restore).toContain("run.writes.some(write=>write.collection==='globalSongs')");
    expect(restore).not.toContain('globalSongsToMake');
    expect(restore).toContain('planLocalRestore(');
    expect(restore).toContain('await applyRestore(');
  });
  it('disables the unsafe global destination without disabling local restore',()=>{
    const ui=readFileSync('pages/BackupPage.tsx','utf8');
    expect(ui).toContain('checked={saveToGlobalLibrary}\n                                disabled');
    expect(ui).toContain('useState(false);');
    expect(ui).toContain('backupScope.globalRestoreRequiresCuration');
  });
});