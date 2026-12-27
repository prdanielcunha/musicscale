import { backupCollections, type BackupData } from './backupScope';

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

export interface RestoreWrite {
  collection: string;
  id: string;
  fields: Record<string, unknown>;
  audit?: { id: string; fields: Record<string, unknown> };
}

export function planLocalRestore(data: BackupData, selected: string[], org: string,
  resolutions: Record<string, string>, existing: Set<string>, allocate: (index: number) => string) {
  validateBackup(data);
  check(new Set(selected).size === selected.length);
  const destinations = new Map<string, string>();
  const used = new Set<string>();
  const writes: RestoreWrite[] = [];
  for (const name of music.filter(key => selected.includes(key))) {
    for (const { id } of data.collections[name] ?? []) {
      if (destinations.has(id)) continue;
      const choice = Object.hasOwn(resolutions, id) ? resolutions[id] : undefined;
      validId(id);
      check(choice);
      const target = choice === 'CREATE_NEW' ? allocate(destinations.size) : choice;
      validId(target);
      check(!used.has(target) && (choice === 'CREATE_NEW' ? !existing.has(target) && target !== id : existing.has(target)));
      destinations.set(id, target);
      used.add(target);
    }
  }
  function resolve(id: string) {
    validId(id);
    check(destinations.has(id) || existing.has(id));
    return destinations.get(id) ?? id;
  }
  // Write songs before their references, regardless of selection order.
  for (const name of [...music.filter(k => selected.includes(k)), ...selected.filter(k => !music.includes(k))]) {
    check(backupCollections.includes(name));
    for (const { id, ...fields } of data.collections[name] ?? []) {
      if (name === 'users') check(data.metadata.organizationId === org && fields.organizationId === org);
      if (name === 'scales') {
        if (fields.songIds != null) fields.songIds = fields.songIds.map(resolve);
        if (fields.songSettings != null) {
          check(typeof fields.songSettings === 'object' && !Array.isArray(fields.songSettings));
          fields.songSettings = Object.fromEntries(Object.entries(fields.songSettings).map(([key, settings]) => [resolve(key), settings]));
        }
        if (fields.medleys != null) fields.medleys = fields.medleys.map((m: any) => ({
          ...m, anchorSongId: resolve(m.anchorSongId),
          steps: m.steps.map((step: any) => ({ ...step, songId: resolve(step.songId) })),
        }));
      }
      // A restored local copy is not a new authoritative library import.
      // Existing target linkage is preserved by omitting these fields from the patch.
      if (music.includes(name)) {
        for (const key of ['originGlobalSongId','originGlobalRevision','originGlobalSnapshotDigest']) delete fields[key];
      }
      const patch = name === 'lyrics' ? { lyrics: fields.lyrics }
        : name === 'chords' ? { chords: fields.chords ?? '', chordsUrl: fields.chordsUrl ?? '' } : fields;
      if (name === 'lyrics' || name === 'chords') {
        for (const key of ['title', 'artist']) if (fields[key] != null) patch[key] = fields[key];
      }
      writes.push({
        collection: music.includes(name) ? 'songs' : name,
        id: destinations.get(id) && music.includes(name) ? resolve(id) : id,
        fields: { ...patch, organizationId: org },
      });
    }
  }
  return writes;
}

export function createRestoreRun(scope: string, writes: RestoreWrite[], checkpoint?: (count: number) => Promise<void>) {
  return { id: crypto.randomUUID(), scope, writes, checkpoint, applied: 0, failed: 0, skipped: 0, running: false };
}
export type RestoreRun = ReturnType<typeof createRestoreRun>;

export async function applyRestore(run: RestoreRun, commit: (batch: RestoreWrite[]) => Promise<void>) {
  check(!run.running);
  run.running = true;
  try {
    while (run.applied < run.writes.length) {
      const chunk = run.writes.slice(run.applied, run.applied + 100);
      run.failed = 0;
      try {
        await commit(chunk);
      } catch (error) {
        run.failed = chunk.length;
        throw error;
      }
      run.applied += chunk.length;
      await run.checkpoint?.(run.applied);
    }
  } finally {
    run.running = false;
  }
}
