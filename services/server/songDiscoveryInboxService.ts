import { organizationAllowsLibrarySharing } from '../../utils/songDiscovery/librarySharingPolicy.js';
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

        const inboxId = `${organizationId}_${songId}`;
        const ref = this.db.collection('songDiscoveryInbox').doc(inboxId);

        let isNew = false;
        let finalStatus = 'pending';
        let permitted=false;
        let eligible=false;

        await this.db.runTransaction(async (t) => {
            permitted=await organizationAllowsLibrarySharing(this.db,organizationId,t);
            if(!permitted)return;
            const source=await t.get(this.db.collection('songs').doc(songId));
            const live=source.exists?source.data() as any:null;
            eligible=!!live&&live.organizationId===organizationId&&typeof live.title==='string'&&!!live.title.trim()&&
              !live.deleted&&!live.archived&&!live.isDraft&&!live.originGlobalSongId&&live.sourceType!=='medley';
            if(!eligible)return;
            const normalizedTitle=normalizeBaseText(live.title);
            const artist=typeof live.artist==='string'&&live.artist.trim()?live.artist:'Desconhecido';
            const sourceCreatedAt=live.createdAt||Date.now(),sourceUpdatedAt=live.updatedAt||Date.now();
            const doc = await t.get(ref);
            if (doc.exists) {
                const existing = doc.data() as SongDiscoveryInboxRecord;
                if(existing.sourceOrganizationId!==organizationId||existing.sourceSongId!==songId){eligible=false;return;}
                let newStatus = existing.status;
                if (existing.status === 'ignored' || existing.status === 'failed') {
                    newStatus = 'pending';
                }

                finalStatus = newStatus;

                t.update(ref, {
                    title: live.title,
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
                    title: live.title,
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

        if(!permitted)return {outcome:'ignored',reason:'SHARING_NOT_AUTHORIZED'};
        if(!eligible)return {outcome:'ignored',reason:'SOURCE_NOT_ELIGIBLE'};
        if (finalStatus !== 'pending' && !isNew) {
            return { outcome: 'already_queued', reason: `Already in status ${finalStatus}` };
        }

        return { outcome: 'queued', isNew };
    }
}
