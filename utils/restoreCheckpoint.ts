import type { RestoreWrite } from './backupRestore';

// A tab keeps only a random operation ID, counters and fingerprints. Rebuild
// the actual writes from a newly selected file and fresh authorized reads.
const prefix = 'musicscale:restore:1:';
const lifetime = 24 * 60 * 60 * 1000;

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function prepareCheckpoint(scope: string, data: unknown) {
  const key = prefix + await digest([scope, data]);
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(key);
  } catch {
    // Storage can be disabled by browser policy. Keep in-memory retry.
  }
  const conflict = () => { throw new Error('RESTORE_CONFLICT'); };
  let id = crypto.randomUUID();
  let applied = 0;
  let expected: string | undefined;
  if (raw !== null) {
    try {
      const saved = JSON.parse(raw);
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(saved.id) ||
          !Number.isSafeInteger(saved.applied) || saved.applied < 0 || saved.applied % 100 ||
          !Number.isFinite(saved.expires) || typeof saved.plan !== 'string' ||
          saved.check !== await digest([key, saved.id, saved.applied, saved.plan, saved.expires])) conflict();
      if (saved.expires <= Date.now()) {
        sessionStorage.removeItem(key);
      } else {
        ({ id, applied, plan: expected } = saved);
      }
    } catch {
      conflict();
    }
  }
  return {
    id, key, applied, resuming: expected !== undefined,
    async verify(writes: RestoreWrite[]) {
      const plan = await digest(writes.map(w => [w.collection, w.id]));
      if (expected !== undefined && (plan !== expected || applied >= writes.length)) conflict();
      return async (count: number) => {
        try {
          if (count === writes.length) {
            sessionStorage.removeItem(key);
            return;
          }
          const expires = Date.now() + lifetime;
          const check = await digest([key, id, count, plan, expires]);
          sessionStorage.setItem(key, JSON.stringify({ id, applied: count, expires, plan, check }));
        } catch {
          // Losing a progress update must never turn a successful commit into a failure.
        }
      };
    },
  };
}
