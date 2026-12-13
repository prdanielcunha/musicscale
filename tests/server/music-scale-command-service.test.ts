import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MusicScaleCommandService, ValidationError, PublishCommandError } from '../../services/server/scale/musicScaleCommandService.js';
import { insertLiveScaleSong, LIVE_INSERT_PERMISSION } from '../../services/server/scale/liveScaleInsertCommand.js';
import { accessLiveInsertPolicy, LIVE_INSERT_POLICIES, LIVE_INSERT_RECEIPTS, LIVE_INSERT_AUDIT } from '../../services/server/scale/liveScaleInsertPolicy.js';
import { medleySourceRevision } from '../../utils/medleyModel.js';

interface DocumentState {
  data: Record<string, unknown>;
  version: number;
}

interface TestDocumentRef {
  id: string;
  path: string;
  collection?: (subPath: string) => CollectionMockResult;
  get?: () => Promise<TestDocumentSnapshot>;
  _isQuery?: boolean;
}

interface TestQueryRef {
  _isQuery: boolean;
  get: () => Promise<TestQuerySnapshot>;
}

interface TestDocumentSnapshot {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
  id: string;
  ref?: TestDocumentRef;
}

interface TestQuerySnapshot {
  docs: TestDocumentSnapshot[];
  empty?: boolean;
}

interface TestPayloadPatch {
  date?: string;
  time?: string;
  eventTypeId?: string;
  locationId?: string;
  bandScaleId?: string | null;
  songIds?: string[];
  [key: string]: unknown;
}

interface CollectionMockResult {
  path: string;
  id: string;
  doc: (id?: string) => TestDocumentRef;
  get: () => Promise<TestQuerySnapshot>;
  where: (field: string, op: string, value: unknown) => TestQueryRef;
}

interface TestTransaction {
  reads: Set<string>;
  readVersions: Map<string, number>;
  writes: Array<{ type: 'set' | 'update' | 'delete', path: string, data?: Record<string, unknown> }>;
  get(ref: TestDocumentRef | TestQueryRef | CollectionMockResult): Promise<TestDocumentSnapshot | TestQuerySnapshot>;
  set(ref: TestDocumentRef, data: Record<string, unknown>): this;
  update(ref: TestDocumentRef, data: Record<string, unknown>): this;
  delete(ref: TestDocumentRef): this;
  commit(): void;
}

interface TestFirestore {
  runTransaction<T>(callback: (transaction: TestTransaction) => Promise<T>): Promise<T>;
  collection(path: string): CollectionMockResult;
}

function isQueryOrCollection(ref: TestDocumentRef | TestQueryRef | CollectionMockResult): ref is TestQueryRef | CollectionMockResult {
  return !!ref && (('_isQuery' in ref && ref._isQuery === true) || 'where' in ref);
}

declare global {
  var dbState: Map<string, DocumentState>;
  var txStats: {
    callbackExecutions: number;
    commitAttempts: number;
    successfulCommits: number;
    conflicts: number;
  };
  var mockDbCommandService: TestFirestore;
  var setConflictPath: (path: string | null) => void;
  var getConflictPath: () => string | null;
  var resetMocks: () => void;
  var TestTransactionEmulatorClass: new (state: Map<string, DocumentState>) => TestTransaction;
}

// -----------------------------------------------------------------------------
// Hoisted Unified Mock Factory
// -----------------------------------------------------------------------------
vi.mock('firebase-admin', () => {
  const dbState = new Map<string, { data: Record<string, unknown>; version: number }>();
  let autoIdCounter = 0;
  let conflictPathToInjectOnce: string | null = null;

  class TestTransactionEmulator implements TestTransaction {
    reads = new Set<string>();
    readVersions = new Map<string, number>();
    writes: { type: 'set' | 'update' | 'delete', path: string, data?: Record<string, unknown> }[] = [];
    
    constructor(private state: Map<string, { data: Record<string, unknown>; version: number }>) {}

    async get(ref: TestDocumentRef | TestQueryRef | CollectionMockResult): Promise<TestDocumentSnapshot | TestQuerySnapshot> {
      if (this.writes.length > 0) {
        throw new Error("READ_AFTER_WRITE");
      }
      if (isQueryOrCollection(ref)) {
        return ref.get();
      }
      const path = ref.path || ref.id;
      if (!path) throw new Error("Invalid ref");
      this.reads.add(path);
      const docState = this.state.get(path);
      const version = docState ? docState.version : 0;
      this.readVersions.set(path, version);
      if (docState !== undefined) {
        return { exists: true, data: () => docState.data, id: ref.id || path.split('/').pop() || '', ref };
      }
      return { exists: false, data: () => undefined, id: ref.id || path.split('/').pop() || '', ref };
    }

    set(ref: TestDocumentRef, data: Record<string, unknown>) {
      const path = ref.path || ref.id;
      if (!path) throw new Error("Invalid ref");
      this.writes.push({ type: 'set', path, data });
      return this;
    }

    update(ref: TestDocumentRef, data: Record<string, unknown>) {
      const path = ref.path || ref.id;
      if (!path) throw new Error("Invalid ref");
      this.writes.push({ type: 'update', path, data });
      return this;
    }

    delete(ref: TestDocumentRef) {
      const path = ref.path || ref.id;
      if (!path) throw new Error("Invalid ref");
      this.writes.push({ type: 'delete', path });
      return this;
    }

    commit() {
      for (const write of this.writes) {
        if (write.type === 'set') {
          this.state.set(write.path, { data: write.data!, version: (this.readVersions.get(write.path) || 0) + 1 });
        } else if (write.type === 'update') {
          const existing = this.state.get(write.path);
          const existingData = existing ? existing.data : {};
          const existingVersion = existing ? existing.version : 0;
          this.state.set(write.path, { data: { ...existingData, ...write.data! }, version: existingVersion + 1 });
        } else if (write.type === 'delete') {
          this.state.delete(write.path);
        }
      }
    }
  }

  const collectionMock = (basePath: string): CollectionMockResult => ({
    path: basePath,
    id: basePath.split("/").pop() || '',
    doc: (id?: string) => {
      autoIdCounter++;
      const docPath = id ? `${basePath}/${id}` : `${basePath}/auto-id-${autoIdCounter}`;
      const docId = id || docPath.split('/').pop() || '';
      return { 
        id: docId, 
        path: docPath, 
        collection: (subPath: string) => collectionMock(`${docPath}/${subPath}`),
        get: async () => {
          const state = dbState.get(docPath);
          return { exists: !!state, data: () => state?.data, id: docId };
        }
      };
    },
    get: async () => {
      const docs: TestDocumentSnapshot[] = [];
      dbState.forEach((val, key) => {
        if (key.startsWith(basePath)) {
          docs.push({ 
            exists: true, 
            id: key.split('/').pop() || '', 
            data: () => val.data, 
            ref: { id: key.split('/').pop() || '', path: key } 
          });
        }
      });
      return { docs };
    },
    where: (field: string, op: string, value: unknown): TestQueryRef => ({
      _isQuery: true,
      get: async () => {
        const docs: TestDocumentSnapshot[] = [];
        dbState.forEach((val, key) => {
          let match = true;
          if (field === 'status' && val.data.status !== value) {
            match = false;
          }
          if (field === 'organizationId' && val.data.organizationId !== value) {
            match = false;
          }
          if (field === 'active' && val.data.active !== value) {
            match = false;
          }
          if (key.startsWith(basePath) && match) {
            docs.push({ 
              exists: true, 
              id: key.split('/').pop() || '', 
              data: () => val.data,
              ref: { id: key.split('/').pop() || '', path: key }
            });
          }
        });
        return { docs, empty: docs.length === 0 };
      }
    })
  });

  const txStats = {
    callbackExecutions: 0,
    commitAttempts: 0,
    successfulCommits: 0,
    conflicts: 0
  };

  const mockDb: TestFirestore = {
    runTransaction: async <T>(callback: (transaction: TestTransaction) => Promise<T>): Promise<T> => {
      let attempts = 0;
      while (attempts < 5) {
        attempts++;
        txStats.callbackExecutions++;
        const t = new TestTransactionEmulator(dbState);
        
        const result = await callback(t);
        
        txStats.commitAttempts++;

        if (conflictPathToInjectOnce && attempts === 1) {
          const path = conflictPathToInjectOnce;
          conflictPathToInjectOnce = null;
          
          const existing = dbState.get(path);
          if (existing) {
            dbState.set(path, { ...existing, version: existing.version + 1 });
          } else {
            dbState.set(path, { data: {}, version: 1 });
          }
        }

        let conflict = false;
        for (const [path, readVersion] of Array.from(t.readVersions.entries())) {
           const currentState = dbState.get(path);
           const currentVersion = currentState ? currentState.version : 0;
           if (readVersion !== currentVersion) {
              conflict = true;
              break;
           }
        }
        if (conflict) {
           txStats.conflicts++;
           continue;
        }
        
        t.commit();
        txStats.successfulCommits++;
        return result;
      }
      throw new Error("Max retries exceeded");
    },
    collection: (path: string) => collectionMock(path),
  };

  const mockFirestore = () => mockDb;
  mockFirestore.FieldValue = {
    serverTimestamp: () => 'server-timestamp'
  };

  const mockAdmin = {
    apps: { length: 1 },
    firestore: mockFirestore,
    auth: () => ({}),
    credential: {
      cert: () => ({})
    },
    initializeApp: () => {}
  };

  globalThis.dbState = dbState;
  globalThis.txStats = txStats;
  globalThis.mockDbCommandService = mockDb;
  globalThis.setConflictPath = (path: string | null) => { conflictPathToInjectOnce = path; };
  globalThis.getConflictPath = () => conflictPathToInjectOnce;
  globalThis.resetMocks = () => {
    autoIdCounter = 0;
    conflictPathToInjectOnce = null;
  };
  globalThis.TestTransactionEmulatorClass = TestTransactionEmulator;

  return {
    default: mockAdmin,
    ...mockAdmin
  };
});

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => globalThis.mockDbCommandService,
  FieldValue: {
    serverTimestamp: () => 'server-timestamp'
  }
}));

// Expose type-safe bindings for the test cases
const dbState = globalThis.dbState;
export const txStats = globalThis.txStats;
const mockDb = globalThis.mockDbCommandService;
const TestTransactionEmulator = globalThis.TestTransactionEmulatorClass;

export function injectConflictBeforeCommitOnce(path: string): void {
  globalThis.setConflictPath(path);
}

describe('MusicScaleCommandService (Backend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbState.clear(); 
    Object.assign(txStats, { callbackExecutions: 0, commitAttempts: 0, successfulCommits: 0, conflicts: 0 });
    ((globalThis as Record<string, unknown>).resetMocks as () => void)();
  });

  const validScalePatch: TestPayloadPatch = {
    date: '2026-12-01',
    time: '19:00',
    eventTypeId: 'type-1',
    locationId: 'loc-1'
  };

  const getPayload = (patch: TestPayloadPatch = validScalePatch) => ({
    scalePatch: patch
  });

  const setupBasicScale = (orgId = 'org-1', scaleId = 'scale-1') => {
    dbState.set(`scales/${scaleId}`, {
      data: {
        organizationId: orgId,
        date: '2026-12-01',
        time: '19:00',
        eventTypeId: 'type-1',
        locationId: 'loc-1',
        songIds: ['song-1'],
        publishRevision: 1,
        version: 1,
        status: 'draft'
      },
      version: 1
    });
  };

  it('1. fails with READ_AFTER_WRITE if a read is attempted after write', async () => {
    setupBasicScale();
    const t = new TestTransactionEmulator(dbState);
    t.update({ path: 'scales/scale-1', id: 'scale-1' }, { status: 'published' });
    await expect(t.get({ path: 'scales/scale-1', id: 'scale-1' })).rejects.toThrow("READ_AFTER_WRITE");
  });

  it('2. Publicação normal', async () => {
    setupBasicScale();
    const result = await MusicScaleCommandService.publishMusicScale({ 
      musicScaleId: 'scale-1', 
      orgId: 'org-1', 
      payload: getPayload(), 
      idempotencyKey: 'req-1', 
      authUid: 'u1', 
      correlationId: 'test' 
    });
    expect(txStats.successfulCommits).toBe(1);
    expect(result.fromCache).toBe(false);
    
    const scale = dbState.get('scales/scale-1')?.data;
    expect(scale?.status).toBe('published');
    expect(scale?.publishRevision).toBe(2);
  });

  it('publishes an A → B → A medley atomically and rejects a foreign source', async () => {
    setupBasicScale();
    const a = { organizationId: 'org-1', chords: 'Am     F\nLetra', lyrics: '', tabs: [] };
    const b = { organizationId: 'org-1', chords: 'G      C\nOutra', lyrics: '', tabs: [] };
    dbState.set('songs/song-1', { data: a, version: 1 });
    dbState.set('songs/song-2', { data: b, version: 1 });
    const excerpt = (songId: string, source: typeof a, id: string) => ({
      id, songId, sourceRevision: medleySourceRevision(source), startLine: 0, endLine: 1,
      title: songId, repetitions: 1, snapshot: source.chords,
    });
    const medleys = [{ id: 'medley-1', anchorSongId: 'song-1', revision: 1,
      steps: [excerpt('song-1', a, 'step-1'), excerpt('song-2', b, 'step-2'), excerpt('song-1', a, 'step-3')] }];
    const payload = { scalePatch: { ...validScalePatch, songIds: ['song-1', 'song-2'], medleys } };
    await MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload,
      idempotencyKey: 'medley-publish', authUid: 'u1', correlationId: 'medley' });
    expect(dbState.get('scales/scale-1')?.data.medleys).toEqual(medleys);
    expect(dbState.get('scales/scale-1')?.data.status).toBe('published');

    setupBasicScale();
    dbState.set('songs/song-2', { data: { ...b, organizationId: 'org-2' }, version: 2 });
    await expect(MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload,
      idempotencyKey: 'foreign-medley', authUid: 'u1', correlationId: 'foreign' })).rejects.toThrow(ValidationError);
    expect(dbState.get('scales/scale-1')?.data.status).toBe('draft');
  });

  it('3. Três cliques simultâneos', async () => {
    setupBasicScale();
    
    // Configurar cardinalidade completa
    dbState.set('bandScales/band-1', {
      data: {
        organizationId: 'org-1',
        id: 'band-1',
        assignments: [
          { assignmentId: 'assign-1', userId: 'user-escalado', instrumentId: 'instrument-1', active: true }
        ]
      },
      version: 1
    });

    dbState.set('instruments/instrument-1', {
      data: { organizationId: 'org-1', name: 'Guitar', category: 'musical_instrument' },
      version: 1
    });
    dbState.set('organizations/org-1/members/user-escalado', {
      data: { status: 'active', name: 'User Escalado', userId: 'user-escalado' },
      version: 1
    });
    dbState.set('organizations/org-1/members/u1', {
      data: { status: 'active', name: 'Publisher', userId: 'u1' },
      version: 1
    });
    dbState.set('organizations/org-1', {
      data: { ownerUid: 'u1' },
      version: 1
    });

    const payload = getPayload({ ...validScalePatch, bandScaleId: 'band-1' });

    // Barreiras determinísticas de concorrência
    let reachedCommitCount = 0;
    let barrierResolve: (() => void) | null = null;
    const barrierPromise = new Promise<void>((resolve) => {
      barrierResolve = resolve;
    });

    const originalRunTransaction = mockDb.runTransaction;
    
    mockDb.runTransaction = async <T>(callback: (transaction: TestTransaction) => Promise<T>): Promise<T> => {
      let attempts = 0;
      while (attempts < 5) {
        attempts++;
        txStats.callbackExecutions++;
        const t = new TestTransactionEmulator(dbState);
        
        const result = await callback(t);
        
        if (attempts === 1) {
          reachedCommitCount++;
          if (reachedCommitCount < 3) {
            await barrierPromise;
          } else {
            if (barrierResolve) {
              barrierResolve();
            }
          }
        }
        
        txStats.commitAttempts++;
        let conflict = false;
        for (const [path, readVersion] of Array.from(t.readVersions.entries())) {
           const currentState = dbState.get(path);
           const currentVersion = currentState ? currentState.version : 0;
           if (readVersion !== currentVersion) {
              conflict = true;
              break;
           }
        }
        
        if (conflict) {
           txStats.conflicts++;
           continue;
        }
        
        t.commit();
        txStats.successfulCommits++;
        return result;
      }
      throw new Error("Max retries exceeded");
    };

    try {
      const promises = [
        MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload, idempotencyKey: 'req-3', authUid: 'u1', correlationId: 'test-correlation-cliques' }),
        MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload, idempotencyKey: 'req-3', authUid: 'u1', correlationId: 'test-correlation-cliques' }),
        MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload, idempotencyKey: 'req-3', authUid: 'u1', correlationId: 'test-correlation-cliques' })
      ];
      
      const results = await Promise.all(promises);
      
      const fromCacheTrue = results.filter(r => r.fromCache === true).length;
      const fromCacheFalse = results.filter(r => r.fromCache === false).length;
      
      expect(fromCacheFalse).toBe(1);
      expect(fromCacheTrue).toBe(2);
      
      const scaleState = dbState.get('scales/scale-1');
      expect(scaleState?.data.publishRevision).toBe(2); // único incremento da revisão
      expect(scaleState?.version).toBe(2); // única gravação de alteração de escala de música

      // Comprovação de cardinalidade exata (sem duplicações)
      let responseCount = 0;
      let notifCount = 0;
      let receiptCount = 0;
      dbState.forEach((val, key) => {
        if (key.includes('/responses/')) responseCount++;
        if (key.includes('/notifications/')) notifCount++;
        if (key.includes('/_commandReceipts/')) receiptCount++;
      });

      expect(responseCount).toBe(1); // 1 response
      expect(notifCount).toBe(1); // 1 notificação
      expect(receiptCount).toBe(1); // 1 receipt

      const scale = scaleState?.data;
      const eventAssignments = scale?.eventAssignments;
      expect(Array.isArray(eventAssignments) ? eventAssignments.length : 0).toBe(1); // 1 eventAssignment

      const bandState = dbState.get('bandScales/band-1')?.data;
      expect(bandState?.musicScaleId).toBe('scale-1'); // 1 vínculo da banda

      expect(txStats.conflicts).toBe(2); // 2 conflitos otimistas
      expect(txStats.callbackExecutions).toBe(5); // 3 iniciais + 2 retries
    } finally {
      mockDb.runTransaction = originalRunTransaction;
    }
  });

  it('4. Conflito otimista real && 5. Retry após conflito', async () => {
    setupBasicScale();
    const payload = getPayload();
    
    injectConflictBeforeCommitOnce('scales/scale-1');
    
    await MusicScaleCommandService.publishMusicScale({ 
      musicScaleId: 'scale-1', 
      orgId: 'org-1', 
      payload, 
      idempotencyKey: 'req-5', 
      authUid: 'u1', 
      correlationId: 'test' 
    });
    
    expect(txStats.conflicts).toBe(1);
    expect(txStats.callbackExecutions).toBe(2);
    expect(txStats.successfulCommits).toBe(1);

    const scale = dbState.get('scales/scale-1')?.data;
    expect(scale?.status).toBe('published');
    expect(scale?.publishRevision).toBe(2);

    let receiptCount = 0;
    let responseCount = 0;
    let notifCount = 0;
    dbState.forEach((val, key) => {
      if (key.includes('/_commandReceipts/')) receiptCount++;
      if (key.includes('/responses/')) responseCount++;
      if (key.includes('/notifications/')) notifCount++;
    });
    expect(receiptCount).toBe(1);
    expect(responseCount).toBe(0); // sem banda, logo sem responses individuais (apenas notificações de broadcast)
    expect(notifCount).toBe(0); // u1 é o publicador, então não há notificação para si próprio
  });

  it('6. Transação abortada sem writes', async () => {
    setupBasicScale();
    dbState.set('scales/scale-1', {
       data: { 
         status: 'draft', 
         version: 1, 
         organizationId: 'org-1',
         date: '2026-12-01',
         time: '19:00',
         eventTypeId: 'type-1',
         locationId: 'loc-1',
         songIds: [],
         publishRevision: 1
       }, 
       version: 1
    });

    dbState.set('bandScales/band-1', {
      data: { organizationId: 'org-1', id: 'band-1', musicScaleId: null, assignments: [] },
      version: 1
    });

    const originalScaleJson = JSON.stringify(dbState.get('scales/scale-1'));
    const originalBandJson = JSON.stringify(dbState.get('bandScales/band-1'));
    
    await expect(
      MusicScaleCommandService.publishMusicScale({ 
        musicScaleId: 'scale-1', 
        orgId: 'org-1', 
        payload: getPayload({}), 
        idempotencyKey: 'req-6', 
        authUid: 'u1', 
        correlationId: 'test-correlation' 
      })
    ).rejects.toThrow("Estado final inválido: songIds não pode estar vazio.");
       
    expect(txStats.successfulCommits).toBe(0); // Zero commits com writes
    
    let receiptCount = 0;
    let responseCount = 0;
    let notifCount = 0;
    dbState.forEach((val, key) => {
      if (key.includes('/_commandReceipts/')) receiptCount++;
      if (key.includes('/responses/')) responseCount++;
      if (key.includes('/notifications/')) notifCount++;
    });
    expect(receiptCount).toBe(0); // zero receipts
    expect(responseCount).toBe(0); // zero responses
    expect(notifCount).toBe(0); // zero notificações

    // Estado original e banda original perfeitamente idênticos
    expect(JSON.stringify(dbState.get('scales/scale-1'))).toBe(originalScaleJson);
    expect(JSON.stringify(dbState.get('bandScales/band-1'))).toBe(originalBandJson);
  });

  it('7. Um único receipt', async () => {
     setupBasicScale();
     await MusicScaleCommandService.publishMusicScale({ 
       musicScaleId: 'scale-1', 
       orgId: 'org-1', 
       payload: getPayload(), 
       idempotencyKey: 'req-7', 
       authUid: 'u1', 
       correlationId: 'test' 
     });
     
     let receipts = 0;
     dbState.forEach((v, k) => {
        if (k.includes('_commandReceipts')) receipts++;
     });
     expect(receipts).toBe(1);
  });

  it('8. Conflito por payload diferente', async () => {
     setupBasicScale();
     
     await MusicScaleCommandService.publishMusicScale({ 
       musicScaleId: 'scale-1', 
       orgId: 'org-1', 
       payload: getPayload({ ...validScalePatch, date: '2026-12-01' }), 
       idempotencyKey: 'req-8', 
       authUid: 'u1', 
       correlationId: 'test' 
     });

     const commitsBeforeConflict = txStats.successfulCommits;
     
     await expect(
       MusicScaleCommandService.publishMusicScale({ 
         musicScaleId: 'scale-1', 
         orgId: 'org-1', 
         payload: getPayload({ ...validScalePatch, date: '2026-12-02' }), 
         idempotencyKey: 'req-8', 
         authUid: 'u1', 
         correlationId: 'test' 
       })
     ).rejects.toThrowError(
       expect.objectContaining({
         code: 'IDEMPOTENCY_CONFLICT'
       })
     );

     expect(txStats.successfulCommits).toBe(commitsBeforeConflict); // Zero writes adicionais
     
     let receipts = 0;
     dbState.forEach((v, k) => {
        if (k.includes('_commandReceipts')) receipts++;
     });
     expect(receipts).toBe(1); // Receipt original preservado
  });

  it('9. Conflito por entidade diferente', async () => {
     setupBasicScale();
     setupBasicScale('org-1', 'scale-2');
     
     await MusicScaleCommandService.publishMusicScale({ 
       musicScaleId: 'scale-1', 
       orgId: 'org-1', 
       payload: getPayload(), 
       idempotencyKey: 'req-9', 
       authUid: 'u1', 
       correlationId: 'test' 
     });

     const commitsBeforeConflict = txStats.successfulCommits;
     
     await expect(
       MusicScaleCommandService.publishMusicScale({ 
         musicScaleId: 'scale-2', 
         orgId: 'org-1', 
         payload: getPayload(), 
         idempotencyKey: 'req-9', 
         authUid: 'u1', 
         correlationId: 'test-correlation' 
       })
     ).rejects.toThrowError(
       expect.objectContaining({
         code: 'IDEMPOTENCY_CONFLICT'
       })
     );

     expect(txStats.successfulCommits).toBe(commitsBeforeConflict); // Zero writes adicionais
  });

  it('10. durationMinutes inválido', async () => {
     setupBasicScale();
     const testCases = [0, -1, 30.5, NaN, Infinity];
     
     for (const val of testCases) {
        await expect(
          MusicScaleCommandService.publishMusicScale({ 
            musicScaleId: 'scale-1', 
            orgId: 'org-1', 
            payload: getPayload({ ...validScalePatch, durationMinutes: val }), 
            idempotencyKey: `req-10-${val}`, 
            authUid: 'u1', 
            correlationId: 'test' 
          })
        ).rejects.toThrow();
     }
  });

  it('11. String "30" rejeitada', async () => {
     setupBasicScale();
     await expect(
       MusicScaleCommandService.publishMusicScale({ 
         musicScaleId: 'scale-1', 
         orgId: 'org-1', 
         payload: getPayload({ ...validScalePatch, durationMinutes: "30" }), 
         idempotencyKey: 'req-11', 
         authUid: 'u1', 
         correlationId: 'test' 
       })
     ).rejects.toThrow();
  });

  it('12. Data impossível', async () => {
     setupBasicScale();
     await expect(
       MusicScaleCommandService.publishMusicScale({ 
         musicScaleId: 'scale-1', 
         orgId: 'org-1', 
         payload: getPayload({ ...validScalePatch, date: "2026-02-30" }), 
         idempotencyKey: 'req-12', 
         authUid: 'u1', 
         correlationId: 'test' 
       })
     ).rejects.toThrow();
  });

  it('13. Horário impossível', async () => {
     setupBasicScale();
     await expect(
       MusicScaleCommandService.publishMusicScale({ 
         musicScaleId: 'scale-1', 
         orgId: 'org-1', 
         payload: getPayload({ ...validScalePatch, time: "25:00" }), 
         idempotencyKey: 'req-13', 
         authUid: 'u1', 
         correlationId: 'test' 
       })
     ).rejects.toThrow();
  });

  it('14. Banda omitida', async () => {
    setupBasicScale();
    const scaleData = dbState.get('scales/scale-1')?.data;
    dbState.set('scales/scale-1', {
      data: { ...scaleData!, bandScaleId: 'band-1' },
      version: 1
    });
    dbState.set('bandScales/band-1', {
      data: { organizationId: 'org-1', id: 'band-1', musicScaleId: 'scale-1', assignments: [] },
      version: 1
    });

    await MusicScaleCommandService.publishMusicScale({
      musicScaleId: 'scale-1',
      orgId: 'org-1',
      payload: getPayload(), // sem alterar bandScaleId (mantendo o existente)
      idempotencyKey: 'req-14',
      authUid: 'u1',
      correlationId: 'test'
    });

    const scale = dbState.get('scales/scale-1')?.data;
    const band = dbState.get('bandScales/band-1')?.data;
    expect(scale?.bandScaleId).toBe('band-1');
    expect(band?.musicScaleId).toBe('scale-1');
  });

  it('15. Banda removida com null', async () => {
    setupBasicScale();
    const scaleData = dbState.get('scales/scale-1')?.data;
    dbState.set('scales/scale-1', {
      data: { ...scaleData!, bandScaleId: 'band-1' },
      version: 1
    });
    dbState.set('bandScales/band-1', {
      data: { organizationId: 'org-1', id: 'band-1', musicScaleId: 'scale-1', assignments: [] },
      version: 1
    });

    await MusicScaleCommandService.publishMusicScale({
      musicScaleId: 'scale-1',
      orgId: 'org-1',
      payload: getPayload({ ...validScalePatch, bandScaleId: null }),
      idempotencyKey: 'req-15',
      authUid: 'u1',
      correlationId: 'test'
    });

    const scale = dbState.get('scales/scale-1')?.data;
    const band = dbState.get('bandScales/band-1')?.data;
    expect(scale?.bandScaleId).toBeNull();
    expect(band?.musicScaleId).toBeNull();
  });

  it('16. Troca de banda', async () => {
    setupBasicScale();
    const scaleData = dbState.get('scales/scale-1')?.data;
    dbState.set('scales/scale-1', {
      data: { ...scaleData!, bandScaleId: 'band-1' },
      version: 1
    });
    dbState.set('bandScales/band-1', {
      data: { organizationId: 'org-1', id: 'band-1', musicScaleId: 'scale-1', assignments: [] },
      version: 1
    });
    dbState.set('bandScales/band-2', {
      data: { organizationId: 'org-1', id: 'band-2', assignments: [] },
      version: 1
    });

    await MusicScaleCommandService.publishMusicScale({
      musicScaleId: 'scale-1',
      orgId: 'org-1',
      payload: getPayload({ ...validScalePatch, bandScaleId: 'band-2' }),
      idempotencyKey: 'req-16',
      authUid: 'u1',
      correlationId: 'test'
    });

    const scale = dbState.get('scales/scale-1')?.data;
    const band1 = dbState.get('bandScales/band-1')?.data;
    const band2 = dbState.get('bandScales/band-2')?.data;

    expect(scale?.bandScaleId).toBe('band-2');
    expect(band1?.musicScaleId).toBeNull();
    expect(band2?.musicScaleId).toBe('scale-1');
  });

  it('17. Assignment revision', async () => {
    setupBasicScale();

    dbState.set('bandScales/band-1', {
      data: {
        organizationId: 'org-1',
        id: 'band-1',
        assignments: [
          { assignmentId: 'assign-1', userId: 'user-escalado', instrumentId: 'instrument-1', active: true }
        ]
      },
      version: 1
    });

    dbState.set('instruments/instrument-1', {
      data: { organizationId: 'org-1', name: 'Guitar', category: 'musical_instrument' },
      version: 1
    });
    dbState.set('organizations/org-1/members/user-escalado', {
      data: { status: 'active', name: 'User Escalado', userId: 'user-escalado' },
      version: 1
    });
    dbState.set('organizations/org-1/members/u1', {
      data: { status: 'active', name: 'Publisher', userId: 'u1' },
      version: 1
    });
    dbState.set('organizations/org-1', {
      data: { ownerUid: 'u1' },
      version: 1
    });

    await MusicScaleCommandService.publishMusicScale({
      musicScaleId: 'scale-1',
      orgId: 'org-1',
      payload: getPayload({ ...validScalePatch, bandScaleId: 'band-1' }),
      idempotencyKey: 'req-17',
      authUid: 'u1',
      correlationId: 'test-assign-revision'
    });

    const scale = dbState.get('scales/scale-1')?.data;
    expect(scale?.publishRevision).toBe(2);

    const eventAssignments = scale?.eventAssignments;
    expect(Array.isArray(eventAssignments) ? eventAssignments.length : 0).toBe(1);
    const eventAssignment = Array.isArray(eventAssignments) ? (eventAssignments[0] as Record<string, unknown>) : null;

    let responses: Record<string, unknown>[] = [];
    dbState.forEach((val, key) => {
      if (key.startsWith('scales/scale-1/responses/')) {
        responses.push(val.data);
      }
    });
    expect(responses.length).toBe(1);
    const scaleResponse = responses[0];

    expect(eventAssignment?.assignmentRevision).toBe(2);
    expect(scaleResponse.assignmentRevision).toBe(2);
    expect(scaleResponse.respondedAgainstRevision).toBeNull();
    expect(scaleResponse.status).toBe('pending');

    let notifications: Record<string, unknown>[] = [];
    dbState.forEach((val, key) => {
      if (key.startsWith('organizations/org-1/notifications/')) {
        notifications.push(val.data);
      }
    });
    expect(notifications.length).toBe(1);
  });

  it('18. Tenant Scope Mismatch', async () => {
    setupBasicScale('org-1', 'scale-1');
    
    const originalState = JSON.stringify(dbState.get('scales/scale-1'));
    const originalDbSize = dbState.size;

    await expect(
      MusicScaleCommandService.publishMusicScale({
        musicScaleId: 'scale-1',
        orgId: 'org-2',
        payload: getPayload(),
        idempotencyKey: 'req-18',
        authUid: 'u1',
        correlationId: 'test-correlation'
      })
    ).rejects.toThrowError(
      expect.objectContaining({
        code: 'TENANT_SCOPE_MISMATCH'
      })
    );

    expect(JSON.stringify(dbState.get('scales/scale-1'))).toBe(originalState);
    expect(dbState.size).toBe(originalDbSize);

    let receiptCount = 0;
    dbState.forEach((val, key) => {
      if (key.includes('_commandReceipts')) receiptCount++;
    });
    expect(receiptCount).toBe(0);
  });

  it('19. Estado final inválido herdado', async () => {
    setupBasicScale();
    const originalScale = dbState.get('scales/scale-1')?.data;
    dbState.set('scales/scale-1', {
      data: { ...originalScale!, durationMinutes: -10 },
      version: 1
    });

    const originalStateJson = JSON.stringify(dbState.get('scales/scale-1'));
    const originalDbSize = dbState.size;

    await expect(
      MusicScaleCommandService.publishMusicScale({
        musicScaleId: 'scale-1',
        orgId: 'org-1',
        payload: getPayload({}),
        idempotencyKey: 'req-19',
        authUid: 'u1',
        correlationId: 'test-invalid-inherited'
      })
    ).rejects.toThrow("Estado final inválido: durationMinutes inválido.");

    expect(txStats.successfulCommits).toBe(0);

    let receiptCount = 0;
    dbState.forEach((val, key) => {
      if (key.includes('_commandReceipts')) receiptCount++;
    });
    expect(receiptCount).toBe(0);

    expect(JSON.stringify(dbState.get('scales/scale-1'))).toBe(originalStateJson);
    expect(dbState.size).toBe(originalDbSize);
  });

  it('20. save atualiza draft preservando dados e status', async () => {
    setupBasicScale();
    const before = dbState.get('scales/scale-1')!.data;
    dbState.set('scales/scale-1', { data: { ...before, observations: 'before', durationMinutes: 45, songSettings: { 'song-1': { key: 'D', bpm: 96 } } }, version: 1 });
    const result = await MusicScaleCommandService.saveMusicScale({
      musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'after' }),
      idempotencyKey: 'save-1', authUid: 'leader-1', correlationId: 'save-correlation'
    });
    const saved = dbState.get('scales/scale-1')!.data;
    expect(result.status).toBe('draft');
    expect(saved).toMatchObject({ observations: 'after', status: 'draft', organizationId: 'org-1', songIds: ['song-1'], durationMinutes: 45, songSettings: { 'song-1': { key: 'D', bpm: 96 } } });
  });

  it('21. save de published não faz downgrade', async () => {
    setupBasicScale();
    const before = dbState.get('scales/scale-1')!.data;
    dbState.set('scales/scale-1', { data: { ...before, status: 'published' }, version: 1 });
    await MusicScaleCommandService.saveMusicScale({
      musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'edited' }),
      idempotencyKey: 'save-2', authUid: 'leader-1', correlationId: 'save-correlation'
    });
    expect(dbState.get('scales/scale-1')!.data).toMatchObject({ observations: 'edited', status: 'published' });
  });

  it('22. save rejeita cross-tenant e preserva organizationId', async () => {
    setupBasicScale('org-other');
    await expect(MusicScaleCommandService.saveMusicScale({
      musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'attack', organizationId: 'org-1' }),
      idempotencyKey: 'save-3', authUid: 'leader-1', correlationId: 'save-correlation'
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(dbState.get('scales/scale-1')!.data.organizationId).toBe('org-other');
  });

  it('23. save vinculado atualiza escala e vínculo atomicamente', async () => {
    setupBasicScale();
    dbState.set('bandScales/band-1', { data: { organizationId: 'org-1', musicScaleId: null }, version: 1 });
    await MusicScaleCommandService.saveMusicScale({
      musicScaleId: 'scale-1', orgId: 'org-1', payload: { scalePatch: { observations: 'linked' }, bandScaleId: 'band-1' },
      idempotencyKey: 'save-4', authUid: 'leader-1', correlationId: 'save-correlation'
    });
    expect(dbState.get('scales/scale-1')!.data).toMatchObject({ observations: 'linked', bandScaleId: 'band-1' });
    expect(dbState.get('bandScales/band-1')!.data.musicScaleId).toBe('scale-1');
  });

  it('24. save replay usa namespace próprio e detecta payload divergente', async () => {
    setupBasicScale();
    const params = { musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'same' }), idempotencyKey: 'shared-save-key', authUid: 'u1', correlationId: 'save' };
    expect((await MusicScaleCommandService.saveMusicScale(params)).fromCache).toBe(false);
    expect((await MusicScaleCommandService.saveMusicScale(params)).fromCache).toBe(true);
    await expect(MusicScaleCommandService.saveMusicScale({ ...params, payload: getPayload({ observations: 'different' }) }))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('25. save e publish com a mesma caller key usam receipts independentes', async () => {
    setupBasicScale();
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload(), idempotencyKey: 'cross-command', authUid: 'u1', correlationId: 'save' });
    await MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload(), idempotencyKey: 'cross-command', authUid: 'u1', correlationId: 'publish' });
    expect(Array.from(dbState.keys()).filter(key => key.includes('/_commandReceipts/'))).toHaveLength(2);
  });

  it('26. receipt de publish nunca é interpretado como save', async () => {
    setupBasicScale();
    await MusicScaleCommandService.publishMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload(), idempotencyKey: 'publish-first', authUid: 'u1', correlationId: 'publish' });
    const result = await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'after publish' }), idempotencyKey: 'publish-first', authUid: 'u1', correlationId: 'save' });
    expect(result.fromCache).toBe(false);
    expect(Array.from(dbState.keys()).filter(key => key.includes('/_commandReceipts/'))).toHaveLength(2);
  });

  it('27. rejeita previous BandScale cross-tenant sem qualquer write', async () => {
    setupBasicScale();
    const scale = dbState.get('scales/scale-1')!.data;
    dbState.set('scales/scale-1', { data: { ...scale, bandScaleId: 'band-corrupt' }, version: 1 });
    dbState.set('bandScales/band-corrupt', { data: { organizationId: 'org-b', musicScaleId: 'scale-1' }, version: 1 });
    const scaleBefore = JSON.stringify(dbState.get('scales/scale-1'));
    const bandBefore = JSON.stringify(dbState.get('bandScales/band-corrupt'));
    await expect(MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: { scalePatch: {}, bandScaleId: null }, idempotencyKey: 'corrupt-previous', authUid: 'u1', correlationId: 'save' }))
      .rejects.toMatchObject({ code: 'TENANT_SCOPE_MISMATCH' });
    expect(JSON.stringify(dbState.get('scales/scale-1'))).toBe(scaleBefore);
    expect(JSON.stringify(dbState.get('bandScales/band-corrupt'))).toBe(bandBefore);
    expect(Array.from(dbState.keys()).some(key => key.includes('/_commandReceipts/'))).toBe(false);
  });

  it('28. não sobrescreve next BandScale vinculada a outra MusicScale', async () => {
    setupBasicScale();
    dbState.set('bandScales/band-1', { data: { organizationId: 'org-1', musicScaleId: 'scale-other' }, version: 1 });
    const scaleBefore = JSON.stringify(dbState.get('scales/scale-1'));
    await expect(MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: { scalePatch: {}, bandScaleId: 'band-1' }, idempotencyKey: 'already-linked', authUid: 'u1', correlationId: 'save' }))
      .rejects.toMatchObject({ code: 'BAND_SCALE_ALREADY_LINKED' });
    expect(JSON.stringify(dbState.get('scales/scale-1'))).toBe(scaleBefore);
    expect(dbState.get('bandScales/band-1')!.data.musicScaleId).toBe('scale-other');
  });

  it('29. preserva metadata canônica lastModified*', async () => {
    setupBasicScale();
    dbState.set('users/u1', { data: { displayName: 'Canonical User', photoURL: 'https://example.test/photo.png' }, version: 1 });
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'metadata' }), idempotencyKey: 'metadata', authUid: 'u1', correlationId: 'save' });
    const saved = dbState.get('scales/scale-1')!.data;
    expect(saved.lastModifiedAt).toBeDefined();
    expect(saved.lastModifiedBy).toEqual({ uid: 'u1', displayName: 'Canonical User', photoURL: 'https://example.test/photo.png' });
  });

  it('30. lastScheduledAt é monotônico e tenant-bound', async () => {
    setupBasicScale();
    dbState.set('songs/song-1', { data: { organizationId: 'org-1', lastScheduledAt: '2026-01-01' }, version: 1 });
    dbState.set('songs/song-cross', { data: { organizationId: 'org-b', lastScheduledAt: '2025-01-01' }, version: 1 });
    const scale = dbState.get('scales/scale-1')!.data;
    dbState.set('scales/scale-1', { data: { ...scale, songIds: ['song-1', 'song-1', 'song-cross'] }, version: 1 });
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ date: '2026-12-01' }), idempotencyKey: 'schedule-newer', authUid: 'u1', correlationId: 'save' });
    expect(dbState.get('songs/song-1')!.data.lastScheduledAt).toBe('2026-12-01');
    expect(dbState.get('songs/song-cross')!.data.lastScheduledAt).toBe('2025-01-01');
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ date: '2025-12-01' }), idempotencyKey: 'schedule-older', authUid: 'u1', correlationId: 'save' });
    expect(dbState.get('songs/song-1')!.data.lastScheduledAt).toBe('2026-12-01');
  });

  it('starts song maintenance concurrently, with at most five transactions in flight', async () => {
    const originalRunTransaction = mockDbCommandService.runTransaction.bind(mockDbCommandService);
    let active = 0;
    let peak = 0;
    const releases: Array<() => void> = [];
    mockDbCommandService.runTransaction = async callback => {
      active++;
      peak = Math.max(peak, active);
      await new Promise<void>(resolve => releases.push(resolve));
      try { return await originalRunTransaction(callback); }
      finally { active--; }
    };
    try {
      const service = MusicScaleCommandService as unknown as {
        updateSongsLastScheduledAt(db: TestFirestore, orgId: string, songIds: string[], date: string): Promise<void>;
      };
      let completed = false;
      const pending = service.updateSongsLastScheduledAt(mockDbCommandService, 'org-1',
        Array.from({ length: 7 }, (_, i) => `latency-song-${i}`), '2026-10-20').then(() => { completed = true; });
      expect(active).toBe(5);
      expect(completed).toBe(false);
      releases.splice(0).forEach(release => release());
      await vi.waitFor(() => expect(releases).toHaveLength(2));
      expect(peak).toBe(5);
      expect(completed).toBe(false);
      releases.splice(0).forEach(release => release());
      await pending;
      expect(completed).toBe(true);
      expect(active).toBe(0);
    } finally {
      releases.forEach(release => release());
      mockDbCommandService.runTransaction = originalRunTransaction;
    }
  });

  it('31. falha best-effort de lastScheduledAt não desfaz save confirmado', async () => {
    setupBasicScale();
    dbState.set('songs/song-1', { data: { organizationId: 'org-1' }, version: 1 });
    const originalRunTransaction = mockDbCommandService.runTransaction.bind(mockDbCommandService);
    let calls = 0;
    mockDbCommandService.runTransaction = async callback => {
      calls++;
      if (calls > 1) throw new Error('SIDE_EFFECT_FAILURE');
      return originalRunTransaction(callback);
    };
    try {
      const result = await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: getPayload({ observations: 'saved despite side effect' }), idempotencyKey: 'side-effect-failure', authUid: 'u1', correlationId: 'save' });
      expect(result.fromCache).toBe(false);
      expect(dbState.get('scales/scale-1')!.data.observations).toBe('saved despite side effect');
    } finally {
      mockDbCommandService.runTransaction = originalRunTransaction;
    }
  });

  it('32. relink e unlink mantêm backlinks consistentes', async () => {
    setupBasicScale();
    const scale = dbState.get('scales/scale-1')!.data;
    dbState.set('scales/scale-1', { data: { ...scale, bandScaleId: 'band-old' }, version: 1 });
    dbState.set('bandScales/band-old', { data: { organizationId: 'org-1', musicScaleId: 'scale-1' }, version: 1 });
    dbState.set('bandScales/band-new', { data: { organizationId: 'org-1', musicScaleId: null }, version: 1 });
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: { scalePatch: {}, bandScaleId: 'band-new' }, idempotencyKey: 'relink', authUid: 'u1', correlationId: 'save' });
    expect(dbState.get('bandScales/band-old')!.data.musicScaleId).toBeNull();
    expect(dbState.get('bandScales/band-new')!.data.musicScaleId).toBe('scale-1');
    await MusicScaleCommandService.saveMusicScale({ musicScaleId: 'scale-1', orgId: 'org-1', payload: { scalePatch: {}, bandScaleId: null }, idempotencyKey: 'unlink', authUid: 'u1', correlationId: 'save' });
    expect(dbState.get('scales/scale-1')!.data.bandScaleId).toBeNull();
    expect(dbState.get('bandScales/band-new')!.data.musicScaleId).toBeNull();
  });

});

describe('live insertion command — canonical transaction boundary', () => {
  beforeEach(() => {
    dbState.clear();
    Object.assign(txStats, { callbackExecutions: 0, commitAttempts: 0, successfulCommits: 0, conflicts: 0 });
    globalThis.resetMocks();
    dbState.set('organizations/org-1', { data: { ownerUid: 'owner', status: 'active' }, version: 1 });
    dbState.set('users/musician', { data: { name: 'Músico' }, version: 1 });
    dbState.set('organizations/org-1/members/musician', { data: {
      status: 'active', organizationRole: 'member', permissions: { [LIVE_INSERT_PERMISSION]: true },
    }, version: 1 });
    dbState.set('scales/live-scale', { data: {
      organizationId: 'org-1', status: 'published', date: '2026-12-08',
      songIds: ['old'], publishRevision: 3, observations: 'preserve',
      songSettings: { old: { key: 'D' } },
      eventAssignments: [{ active: true, userId: 'musician', functionCategory: 'vocal' }],
    }, version: 1 });
    for (const id of ['new', 'extra']) dbState.set('songs/' + id, { data: {
      organizationId: 'org-1', status: 'active', lyrics: 'Letra', chords: 'C G',
    }, version: 1 });
  });
  const command = (payload: unknown = { songId: 'new', placement: 'end' }, idempotencyKey = 'req-1') =>
    insertLiveScaleSong({ authUid: 'musician', orgId: 'org-1', musicScaleId: 'live-scale', payload, idempotencyKey, correlationId: 'test' });
  it('allows an explicitly delegated assigned vocalist, preserves scale fields and records one audit', async () => {
    expect(await command()).toMatchObject({ changed: true, fromCache: false });
    expect(dbState.get('scales/live-scale')?.data).toMatchObject({
      songIds: ['old', 'new'], publishRevision: 3, observations: 'preserve', songSettings: { old: { key: 'D' } },
    });
    expect(dbState.get('songs/new')?.data.lastScheduledAt).toBe('2026-12-08');
    expect(await command()).toMatchObject({ changed: true, fromCache: true });
    expect([...dbState.keys()].filter(key => key.startsWith(LIVE_INSERT_AUDIT + '/'))).toHaveLength(1);
    await expect(command({ songId: 'extra', placement: 'end' })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });
  it('rejects replay after canonical permission revocation', async () => {
    await command();
    dbState.set('organizations/org-1/members/musician', { data: { status: 'inactive', organizationRole: 'member' }, version: 2 });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('rejects ordinary members without explicit permission or musical assignment', async () => {
    dbState.set('organizations/org-1/members/musician', { data: { status: 'active', organizationRole: 'member' }, version: 2 });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    dbState.set('organizations/org-1/members/musician', { data: { status: 'active', organizationRole: 'member', permissions: { [LIVE_INSERT_PERMISSION]: true } }, version: 3 });
    const current = dbState.get('scales/live-scale')!.data;
    dbState.set('scales/live-scale', { data: { ...current, eventAssignments: [] }, version: 2 });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(dbState.get('scales/live-scale')?.data.songIds).toEqual(['old']);
  });
  it('retries a conflict without duplicating writes, and preserves subsequent additions', async () => {
    injectConflictBeforeCommitOnce('scales/live-scale');
    await command();
    expect(txStats.conflicts).toBeGreaterThan(0);
    await command({ songId: 'extra', placement: 'end' }, 'req-2');
    expect(dbState.get('scales/live-scale')?.data.songIds).toEqual(['old', 'new', 'extra']);
    expect([...dbState.keys()].filter(key => key.startsWith(LIVE_INSERT_AUDIT + '/'))).toHaveLength(2);
  });
  it('allows canonical leadership to enable and revoke the organization-wide assigned-musician policy', async () => {
    dbState.set('users/owner', { data: { name: 'Owner' }, version: 1 });
    dbState.set('organizations/org-1/members/musician', { data: { status: 'active', organizationRole: 'member' }, version: 2 });
    const db = mockDb as unknown as FirebaseFirestore.Firestore;
    await expect(accessLiveInsertPolicy(db, { organizationId: 'org-1', uid: 'musician', allowAssignedMusicians: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await accessLiveInsertPolicy(db, { organizationId: 'org-1', uid: 'owner' })).toMatchObject({ allowAssignedMusicians: false });
    expect(await accessLiveInsertPolicy(db, { organizationId: 'org-1', uid: 'owner', allowAssignedMusicians: true })).toMatchObject({ allowAssignedMusicians: true });
    expect(dbState.get(LIVE_INSERT_POLICIES + '/org-1')?.data.allowAssignedMusicians).toBe(true);
    await command();
    expect([...dbState.keys()].filter(key => key.startsWith(LIVE_INSERT_RECEIPTS + '/'))).toHaveLength(1);
    expect([...dbState.keys()].filter(key => key.includes('/_commandReceipts/'))).toHaveLength(0);
    await accessLiveInsertPolicy(db, { organizationId: 'org-1', uid: 'owner', allowAssignedMusicians: false });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('does not accept a mutable role-catalog grant as canonical leadership', async () => {
    dbState.set('organizations/org-1/members/musician', { data: { status: 'active', organizationRole: 'member', roleId: 'legacy-leader' }, version: 2 });
    dbState.set('roles/legacy-leader', { data: { organizationId: 'org-1', name: 'Líder', permissions: { canManageScales: true } }, version: 1 });
    await expect(command()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

});
