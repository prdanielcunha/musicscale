import type { BackupData } from '../services/backupService';
import { backupCollections } from './backupScope';

const music = ['songs', 'lyrics', 'chords'];

function check(value: unknown): asserts value {
  if (!value) throw new Error('INVALID_BACKUP');
}

function validId(value: unknown): asserts value is string {
  check(typeof value === 'string' && value.trim() && !value.includes('/') &&
    !['.', '..', '__proto__', 'constructor', 'prototype', 'CREATE_NEW'].includes(value) &&
    !/^__.*__$/.test(value) && new TextEncoder().encode(value).length <= 1500);
}

export function validateBackup(data: BackupData) {
  const meta = data?.metadata;
  check(meta && ['1.0', '1.1', '1.2'].includes(meta.version));
  check(data.collections && typeof data.collections === 'object' && !Array.isArray(data.collections));
  if (meta.organizationId != null) validId(meta.organizationId);
  if (meta.isGlobal != null) check(typeof meta.isGlobal === 'boolean');
  for (const [name, rows] of Object.entries(data.collections)) {
    check(backupCollections.includes(name) && Array.isArray(rows));
    const ids = new Set<string>();
    for (const row of rows) {
      validId(row?.id);
      check(!ids.has(row.id));
      ids.add(row.id);
      if (row.organizationId != null) {
        validId(row.organizationId);
        check(!meta.organizationId || meta.organizationId === row.organizationId);
      }
      if (music.includes(name)) {
        for (const field of ['title', 'artist', 'lyrics', 'chords', 'chordsUrl']) {
          check(row[field] == null || typeof row[field] === 'string');
        }
        if (name === 'lyrics') check(typeof row.lyrics === 'string');
        if (name === 'chords') check(typeof row.chords === 'string' || typeof row.chordsUrl === 'string');
      }
    }
  }
}
