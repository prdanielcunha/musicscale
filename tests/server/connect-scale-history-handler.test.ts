import { describe, expect, it } from 'vitest';
import { createConnectScaleHistoryHandlers, isCalendarDate } from '../../services/server/connect/scaleHistoryHandler';

const now = Date.parse('2026-11-29T22:00:00Z');
const source = {
  organizationId: 'org1', date: '2026-11-15', time: '19:30', status: 'published',
  songIds: ['song1'], eventTypeId: 'service', locationId: 'church', observations: 'test',
};
const revision = '2026-11-15T22:30:00.000Z:0';

function setup(role = 'leader', profileLeadership = false) {
  const documents = new Map<string, Record<string, any>>([
    ['users/actor', { displayName: 'Test' }], ['organizations/org1', { status: 'active' }], ['scales/original', source],
    ['scales/foreign', { ...source, organizationId: 'org2' }], ['scales/current', { ...source, date: '2026-11-29' }],
    ['scales/draft', { ...source, status: 'draft' }], ['scales/cancelled', { ...source, status: 'cancelled' }],
    ['eventTypes/service', { organizationId: 'org1', name: 'Culto' }], ['locations/church', { organizationId: 'org1', name: 'Cambé' }],
    ['songs/song1', { organizationId: 'org1' }],
  ]);
  let counter = 0;
  let writes = 0;
  const snap = (path: string) => ({
    id: path.split('/').at(-1), exists: documents.has(path), data: () => documents.get(path),
    updateTime: { toDate: () => new Date('2026-11-15T22:30:00.000Z'), nanoseconds: 0 },
  });
  const ref = (path: string) => ({ path, id: path.split('/').at(-1), get: async () => snap(path),
    collection: (name: string) => ({ doc: (id: string) => ref(path + '/' + name + '/' + id) }) });
  const query = (collection: string, filters: [string, unknown][] = []) => ({
    doc: (id?: string) => ref(collection + '/' + (id || 'new' + ++counter)),
    where: (name: string, _op: string, value: unknown) => query(collection, [...filters, [name, value]]),
    select: () => query(collection, filters),
    get: async () => ({ docs: [...documents].filter(([path, data]) => path.startsWith(collection + '/')
      && filters.every(([key, value]) => data[key] === value)).map(([path]) => snap(path)) }),
  });
  const get = async (input: { path: string }) => snap(input.path);
  const getAll = async (...inputs: { path: string }[]) => Promise.all(inputs.map(get));
  const db = { collection: query, doc: ref, getAll,
    runTransaction: async (run: Function) => {
      const created: [string, Record<string, any>][] = [];
      const result = await run({ get, getAll, create: (input: { path: string }, value: Record<string, any>) => {
        created.push([input.path, value]);
      } });
      created.forEach(([path, value]) => { documents.set(path, value); writes++; });
      return result;
    },
  };
  const handlers = createConnectScaleHistoryHandlers({ auth: {}, db: db as any, now: () => now,
    resolveAuthorization: async () => ({ context: { uid: 'actor', organizationRole: role, isActive: true,
      systemRole: null, isOwner: false, capabilities: [], musicScaleLeadership: profileLeadership } }),
  });
  async function request(handler: typeof handlers.history, body?: object, query = {}, token = 'Bearer fake') {
    const out = { status: 200, payload: {} as any };
    const res = { setHeader() {}, status(code: number) { out.status = code; return this; }, json(value: object) { out.payload = value; } };
    await handler({ get: (name: string) => name === 'authorization' ? token : name === 'x-organization-id' ? 'org1' : undefined,
      query, body } as any, res as any);
    return out;
  }
  return { handlers, request, documents, writes: () => writes };
}

const clone = { id: 'original', revision, date: '2026-12-06', time: '19:30', copyBand: false, confirmationId: 'a'.repeat(64) };

describe('Connect scale history and clone', () => {
  it('validates the actual calendar date', () => {
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2028-02-29')).toBe(true);
  });

  it('lists only past eligible records in the exact organization for authorized leadership', async () => {
    const { handlers, request } = setup('member', true);
    const res = await request(handlers.history);
    expect(res.status).toBe(200);
    expect(res.payload.choices).toEqual([expect.objectContaining({ id: 'original', revision, event: 'Culto', location: 'Cambé' })]);
    expect((await request(handlers.history, undefined, {}, '')).status).toBe(401);
  });

  it('rejects members for both history and write', async () => {
    const { handlers, request, writes } = setup('member');
    expect((await request(handlers.history)).status).toBe(403);
    expect((await request(handlers.clone, clone)).status).toBe(403);
    expect(writes()).toBe(0);
  });

  it('rejects other tenants and stale source revisions and saves a new draft once', async () => {
    const { handlers, request, documents, writes } = setup();
    expect((await request(handlers.clone, { ...clone, id: 'foreign' })).payload.code).toBe('SOURCE_UNAVAILABLE');
    expect((await request(handlers.clone, { ...clone, revision: 'old' })).payload.code).toBe('SOURCE_CHANGED');
    expect((await request(handlers.clone, { ...clone, date: '2026-11-15' })).payload.code).toBe('INVALID_DATE');
    const first = await request(handlers.clone, clone);
    expect(first.payload).toMatchObject({ status: 'draft', organizationId: 'org1' });
    expect(documents.get('scales/' + first.payload.id)).toMatchObject({ status: 'draft', date: '2026-12-06', songIds: ['song1'], bandScaleId: null });
    expect((await request(handlers.clone, clone)).payload.id).toBe(first.payload.id);
    expect((await request(handlers.clone, { ...clone, time: '20:00' })).payload.code).toBe('CONFIRMATION_CONFLICT');
    expect(writes()).toBe(2);
    expect(documents.get('scales/original')?.status).toBe('published');
  });

  it('clones only active team assignments without old responses or publication state', async () => {
    const { handlers, request, documents, writes } = setup();
    documents.set('scales/original', { ...source, bandScaleId: 'band1' });
    documents.set('bandScales/band1', { organizationId: 'org1', musicScaleId: 'original',
      assignments: [{ userId: 'musician', instrumentId: 'bass', response: 'confirmed' }] });
    documents.set('users/musician', {});
    documents.set('organizations/org1/members/musician', { status: 'inactive' });
    documents.set('instruments/bass', { organizationId: 'org1' });
    expect((await request(handlers.clone, { ...clone, copyBand: true })).payload.code).toBe('BAND_UNAVAILABLE');
    expect(writes()).toBe(0);
    documents.set('organizations/org1/members/musician', { status: 'active' });
    const res = await request(handlers.clone, { ...clone, copyBand: true });
    const bandId = documents.get('scales/' + res.payload.id)?.bandScaleId;
    expect(documents.get('bandScales/' + bandId)).toMatchObject({
      musicScaleId: res.payload.id, assignments: [{ userId: 'musician', instrumentId: 'bass' }],
    });
    expect(documents.get('bandScales/' + bandId)?.assignments[0].response).toBeUndefined();
    expect(writes()).toBe(3);
  });
});
