import { normalizeBaseText } from '../../utils/songDiscovery/textNormalization.js';

interface SongDiscoveryDocumentSnapshot {
    exists: boolean;
    data(): unknown;
}

interface SongDiscoveryTransaction {
    get(ref: unknown): Promise<SongDiscoveryDocumentSnapshot>;
    update(ref: unknown, data: object): unknown;
    set(ref: unknown, data: object): unknown;
}

interface SongDiscoveryFirestore {
    collection(path: string): {
        doc(id: string): unknown;
    };
    runTransaction<T>(callback: (transaction: SongDiscoveryTransaction) => Promise<T>): Promise<T>;
}

export interface SongDiscoveryInboxRecord {
    inboxId: string; // deterministically orgId_songId
    sourceOrganizationId: string;
    sourceSongId: string;
    title: string;
    normalizedTitle: string;
    artist: string;
    sourceCreatedAt: number;
    sourceUpdatedAt: number;
    status: 'pending' | 'processing' | 'analyzed' | 'ignored' | 'failed';
    analysisResult?: any;
    candidateId?: string | null;
    matchedGlobalSongId?: string | null;
    attempts: number;
    lastErrorCode?: string | null;
    createdAt: number;
    updatedAt: number;
}

export class SongDiscoveryInboxService {
    private readonly db: SongDiscoveryFirestore;

    constructor(injectedDb: SongDiscoveryFirestore) {
        if (!injectedDb) {
            throw new Error('SongDiscoveryInboxService requires an injected Firestore instance');
        }
        this.db = injectedDb;
    }

    public async registerInboxRecord(
        songId: string,
        organizationId: string,
        songData: any
    ): Promise<{ outcome: 'queued' | 'already_queued' | 'ignored' | 'error'; reason?: string; isNew?: boolean }> {
        // Validate eligibility
        if (!songData) return { outcome: 'ignored', reason: 'No song data' };
        if (!songData.title || typeof songData.title !== 'string' || songData.title.trim().length === 0) {
            return { outcome: 'ignored', reason: 'Invalid or missing title' };
        }

        if (songData.deleted || songData.archived || songData.isDraft || songData.originGlobalSongId || songData.sourceType === 'medley') {
            return { outcome: 'ignored', reason: 'Not eligible (draft, deleted, archived, or already linked)' };
        }

        const normalizedTitle = normalizeBaseText(songData.title);

        // Artist might be missing from some old data
        const artist = songData.artist || 'Desconhecido';

        const inboxId = `${organizationId}_${songId}`;
        const ref = this.db.collection('songDiscoveryInbox').doc(inboxId);

        const sourceCreatedAt = songData.createdAt || Date.now();
        const sourceUpdatedAt = songData.updatedAt || Date.now();

        let isNew = false;
        let finalStatus = 'pending';

        await this.db.runTransaction(async (t) => {
            const doc = await t.get(ref);
            if (doc.exists) {
                const existing = doc.data() as SongDiscoveryInboxRecord;
                let newStatus = existing.status;
                if (existing.status === 'ignored' || existing.status === 'failed') {
                    newStatus = 'pending';
                }

                finalStatus = newStatus;

                t.update(ref, {
                    title: songData.title,
                    normalizedTitle,
                    artist,
                    sourceUpdatedAt,
                    status: newStatus,
                    updatedAt: Date.now()
                });
            } else {
                isNew = true;
                const record: SongDiscoveryInboxRecord = {
                    inboxId,
                    sourceOrganizationId: organizationId,
                    sourceSongId: songId,
                    title: songData.title,
                    normalizedTitle,
                    artist,
                    sourceCreatedAt,
                    sourceUpdatedAt,
                    status: 'pending',
                    attempts: 0,
                    createdAt: Date.now(),
                    updatedAt: Date.now()
                };
                t.set(ref, record);
            }
        });

        if (finalStatus !== 'pending' && !isNew) {
            return { outcome: 'already_queued', reason: `Already in status ${finalStatus}` };
        }

        return { outcome: 'queued', isNew };
    }
}
