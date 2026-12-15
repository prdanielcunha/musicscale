import { provisionRole } from './defaultRole';
import type { StandardRole } from '../utils/standardRoleId';
import { BaseRepository, removeUndefinedValues } from '../lib/BaseRepository';
import { 
    Song, Scale, EventType, Location, EventName, Tag, Instrument, BandScale, FixedBandScale, UserProfile, Role, LiveWorshipSession, ChordSourceConfirmation, MedleyTemplate
} from '../types';
import { doc, writeBatch, serverTimestamp, addDoc, collection, runTransaction, FieldPath } from 'firebase/firestore';
import { db } from './firebase';
import { transposeChordDocument, normalizeKey, isValidKey, getSignedSemitones, areKeysEnharmonicallyEquivalent, analyzeChordDocumentKeyCandidates, validateTransposedPreview, validateChordContentKeyConsistency, toEpochMillis, resolveChordContentSourceKey, buildChordKeyCorrectionMetadata } from '../utils/chordEngine';
import { buildSongContentReplacementPatch } from '../utils/songReplacement';
import { buildPerformanceSongKeyPatch } from '../utils/performanceSongKey';
import { getEffectiveKey } from '../utils/scaleSongSettings';

export class MusicRepository {
    private readonly orgId: string;
    private readonly userProfile?: UserProfile | null;
    public songs: BaseRepository<Song>;
    public scales: BaseRepository<Scale>;
    public bandScales: BaseRepository<BandScale>;
    public fixedBandScales: BaseRepository<FixedBandScale>;
    public eventTypes: BaseRepository<EventType>;
    public locations: BaseRepository<Location>;
    public eventNames: BaseRepository<EventName>;
    public tags: BaseRepository<Tag>;
    public instruments: BaseRepository<Instrument>;
    public users: BaseRepository<UserProfile>;
    public roles: BaseRepository<Role>;
    public liveSessions: BaseRepository<LiveWorshipSession>;
    public medleyTemplates: BaseRepository<MedleyTemplate>;

    async provisionDefaultRole(role: Pick<Role, 'name' | 'description' | 'permissions'>, key: StandardRole) {
        if (!this.userProfile?.uid) throw new Error('Missing user');
        return provisionRole(this.orgId, this.userProfile.uid, key, role);
    }

    constructor(orgId: string, userProfile?: UserProfile | null) {
        this.orgId = orgId;
        this.userProfile = userProfile;
        this.songs = new class extends BaseRepository<Song> {
            async create(data: Omit<Song, 'id' | 'createdAt' | 'createdBy' | 'organizationId'>): Promise<string> {
                // Cloud Functions owns the mandatory global-ingestion pipeline.
                // No browser fire-and-forget call: closing the PWA cannot drop submissions.
                return super.create(data);
            }
        }('songs', orgId, userProfile);
        this.scales = new class extends BaseRepository<Scale> {
            async create(data: Omit<Scale, 'id' | 'createdAt' | 'createdBy' | 'organizationId'>): Promise<string> {
                if (!data.songIds || data.songIds.length === 0) {
                    throw new Error("Não é permitido criar ou atualizar uma escala de músicas sem nenhuma música selecionada.");
                }
                const id = await super.create(data);
                try {
                    if (data.songIds && data.songIds.length > 0 && data.date) {
                        const { updateSongsLastScheduledAtSafely } = await import('./musicBatchHelpers');
                        const res = await updateSongsLastScheduledAtSafely({
                            organizationId: this.orgId,
                            songIds: data.songIds,
                            scheduledDate: data.date
                        });
                        console.info(`[ScaleRepository] Create trigger updated lastScheduledAt:`, res);
                    }
                } catch (err) {
                    console.error("[ScaleRepository] Failed to update post-create lastScheduledAt:", err);
                }
                return id;
            }

            async update(id: string, data: Partial<Scale>): Promise<void> {
                if (data.songIds !== undefined && (!data.songIds || data.songIds.length === 0)) {
                    throw new Error("Não é permitido criar ou atualizar uma escala de músicas sem nenhuma música selecionada.");
                }
                await super.update(id, data);
                try {
                    const updatedScale = await this.getById(id);
                    if (updatedScale && updatedScale.songIds && updatedScale.songIds.length > 0 && updatedScale.date) {
                        const { updateSongsLastScheduledAtSafely } = await import('./musicBatchHelpers');
                        const res = await updateSongsLastScheduledAtSafely({
                            organizationId: this.orgId,
                            songIds: updatedScale.songIds,
                            scheduledDate: updatedScale.date
                        });
                        console.info(`[ScaleRepository] Update trigger updated lastScheduledAt:`, res);
                    }
                } catch (err) {
                    console.error("[ScaleRepository] Failed to update post-update lastScheduledAt:", err);
                }
            }
        }('scales', orgId, userProfile);
        this.bandScales = new class extends BaseRepository<BandScale> {
            async create(data: Omit<BandScale, 'id' | 'createdAt' | 'createdBy' | 'organizationId'>): Promise<string> {
                if (!data.assignments || data.assignments.filter(a => a.userId && a.instrumentId).length === 0) {
                    throw new Error("Não é permitido criar ou atualizar uma escala da banda sem nenhum integrante selecionado.");
                }
                return await super.create(data);
            }

            async update(id: string, data: Partial<BandScale>): Promise<void> {
                if (data.assignments !== undefined && (!data.assignments || data.assignments.filter(a => a.userId && a.instrumentId).length === 0)) {
                    throw new Error("Não é permitido criar ou atualizar uma escala da banda sem nenhum integrante selecionado.");
                }
                await super.update(id, data);
            }
        }('bandScales', orgId, userProfile);
        this.fixedBandScales = new BaseRepository<FixedBandScale>('fixedBandScales', orgId, userProfile);
        this.eventTypes = new BaseRepository<EventType>('eventTypes', orgId, userProfile);
        this.locations = new BaseRepository<Location>('locations', orgId, userProfile);
        this.eventNames = new BaseRepository<EventName>('eventNames', orgId, userProfile);
        this.tags = new BaseRepository<Tag>('tags', orgId, userProfile);
        this.instruments = new BaseRepository<Instrument>('instruments', orgId, userProfile);
        this.roles = new BaseRepository<Role>('roles', orgId, userProfile);
        this.liveSessions = new BaseRepository<LiveWorshipSession>('liveSessions', orgId, userProfile);
        this.medleyTemplates = new BaseRepository<MedleyTemplate>('medleyTemplates', orgId, userProfile);
        
        // Custom users repository to fetch from organization_members correctly handling multi-tenancy
        this.users = new class extends BaseRepository<UserProfile> {
            async list() {
                // Prefer the server-side canonical directory: it can enrich legacy memberships
                // with Firebase Auth identity without trusting legacy global role fields.
                const { collection, getDocs, doc, getDoc } = await import('firebase/firestore');
                const { db, auth } = await import('./firebase');
                
                if (!orgId) return [];

                try {
                    const token = await auth.currentUser?.getIdToken();
                    if (token) {
                        const response = await fetch(`/api/orgs/${encodeURIComponent(orgId)}/member-directory`, {
                            headers: {
                                Authorization: `Bearer ${token}`,
                                Accept: 'application/json',
                                'Cache-Control': 'no-store'
                            }
                        });
                        const payload = await response.json().catch(() => ({}));
                        if (response.ok && payload?.success === true && Array.isArray(payload.members)) {
                            return payload.members.map((member: any) => ({
                                ...member,
                                id: member.id || member.uid,
                                uid: member.uid || member.id,
                                email: member.email || '',
                                displayName: member.displayName || member.email || '',
                                photoURL: member.photoURL || '',
                                roleId: member.roleId || '',
                                organizationId: orgId,
                            })) as UserProfile[];
                        }
                    }
                } catch (error) {
                    // Keep a Firestore-only fallback for offline/dev compatibility.
                }

                const profilesMap = new Map<string, UserProfile>();

                // Construct purely tenant-isolated query
                const qMembers = collection(db, 'organizations', orgId, 'members');
                const snapMembers = await getDocs(qMembers).catch(() => null);

                if (snapMembers && !snapMembers.empty) {
                    const memberDocs = snapMembers.docs;
                    for (const mDoc of memberDocs) {
                        const memberData = mDoc.data();
                        const uid = mDoc.id; 
                        if (!uid) continue;
                        
                        const projectionSnap = await getDoc(doc(db, 'organizations', orgId, 'musicscale_members', uid)).catch(() => null);
                        const projectionData = projectionSnap?.exists() ? projectionSnap.data() : null;
                        const memberRole = projectionData?.musicscaleRole || projectionData?.ministryFunction || memberData.musicscaleRole || memberData.organizationRole || memberData.ministryFunction;
                        const memberRoleId = projectionData?.roleId || projectionData?.internalRoleId || memberData.roleId || memberData.internalRoleId;

                        profilesMap.set(uid, {
                            id: uid,
                            uid: uid,
                            email: memberData.email || '',
                            displayName: memberData.displayName || memberData.name || 'Usuário',
                            photoURL: memberData.photoURL || '',
                            role: memberRole,
                            roleId: memberRoleId,
                            organizationRole: memberData.organizationRole,
                            musicscaleRole: projectionData?.musicscaleRole || memberData.musicscaleRole,
                            ministryFunction: projectionData?.ministryFunction || memberData.ministryFunction,
                            systemRole: memberData.systemRole,
                            specialtyIds: projectionData?.specialtyIds || memberData.specialtyIds,
                            organizationId: orgId
                        } as any);
                    }

                    // Optional enrichment from user profile to guarantee we show latest global data if incomplete
                    // Execute in parallel chunks to avoid hanging
                    const uids = Array.from(profilesMap.keys());
                    const chunkSize = 10;
                    for (let i = 0; i < uids.length; i += chunkSize) {
                        const chunk = uids.slice(i, i + chunkSize);
                        await Promise.all(chunk.map(async (uid) => {
                            try {
                                const userDoc = await getDoc(doc(db, 'users', uid));
                                if (userDoc.exists()) {
                                    const udata = userDoc.data() as any;
                                    const existing = profilesMap.get(uid);
                                    if (existing) {
                                        profilesMap.set(uid, {
                                            ...udata, // Base user data
                                            ...existing, // Override with authoritative member data
                                            email: existing.email || udata.email,
                                            displayName: existing.displayName !== 'Usuário' ? existing.displayName : (udata.displayName || udata.name || 'Usuário'),
                                            photoURL: existing.photoURL || udata.photoURL,
                                            specialtyIds: existing.specialtyIds || udata.specialtyIds,
                                        });
                                    }
                                }
                            } catch(e) {}
                        }));
                    }
                }
                
                return Array.from(profilesMap.values());
            }

            async update(id: string, data: Partial<UserProfile>): Promise<void> {
                const { writeBatch, doc } = await import('firebase/firestore');
                const { db, auth } = await import('./firebase');
                const batch = writeBatch(db);
                const domainFields = ['roleId', 'musicscaleRole', 'ministryFunction', 'specialtyIds', 'displayName'] as const;
                const domainPatch: any = {};
                const globalPatch: any = { ...data };
                for (const field of domainFields) {
                    if (data[field] !== undefined) domainPatch[field] = data[field];
                    delete globalPatch[field];
                }
                // `role` is legacy MusicScale display metadata when roleId is edited; it is
                // never written to canonical membership by this repository.
                if (data.roleId !== undefined) delete globalPatch.role;

                if (Object.keys(domainPatch).length > 0) {
                    const token = await auth.currentUser?.getIdToken();
                    if (!token) throw new Error('UNAUTHORIZED');
                    const response = await fetch(`/api/orgs/${encodeURIComponent(orgId)}/musicscale-members/${encodeURIComponent(id)}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                        body: JSON.stringify(domainPatch)
                    });
                    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'MUSICSCALE_PROFILE_UPDATE_FAILED');
                }
                if (Object.keys(globalPatch).length > 0) batch.set(doc(db, 'users', id), globalPatch, { merge: true });
                if (Object.keys(globalPatch).length > 0) await batch.commit().catch(e => {
                     console.error("[MusicRepository] failed to update user role", e);
                     throw e;
                });
            }
        }('users', orgId, userProfile);
    }

    // Specialized business logic
    async submitToGlobal(user: UserProfile, songData: any, force?: boolean, isEcosystemAdminOverride?: boolean) {
        if (!this.orgId) throw new Error("Operação negada: ID da organização ausente no contexto atual.");
        
        if (user.systemRole === 'ceo' || user.systemRole === 'admin' || user.systemRole === 'global_admin' || isEcosystemAdminOverride) {
            const { saveToGlobalLibrary } = await import('./globalLibraryService');
            return await saveToGlobalLibrary({
                title: songData.title,
                artist: songData.artist,
                key: songData.key || '',
                bpm: Number(songData.bpm) || 0,
                lyrics: songData.lyrics || "",
                chords: songData.chords || "",
                chordsUrl: songData.chordsUrl || "",
                videoUrl: songData.videoUrl || "",
                language: songData.language || "unknown",
                userId: user.uid,
                userEmail: user.email,
                userName: user.displayName || 'Admin',
                systemRole: user.systemRole || 'user',
                sourceOrganizationId: this.orgId,
                source: 'manual',
                force: force,
                isMillionsnestAdmin: isEcosystemAdminOverride,
                freshness: songData.freshness
            });
        }

        return await addDoc(collection(db, 'songSubmissions'), {
            title: songData.title,
            artist: songData.artist,
            key: songData.key || 'C',
            bpm: songData.bpm !== undefined && songData.bpm !== null && songData.bpm !== "" ? Number(songData.bpm) : null,
            suggestedBpm: songData.suggestedBpm || null,
            bpmConfidence: songData.bpmConfidence || 'unknown',
            bpmSource: songData.bpmSource || 'not_detected',
            lyrics: songData.lyrics || "",
            chords: songData.chords || "",
            chordsUrl: songData.chordsUrl || "",
            videoUrl: songData.videoUrl || "",
            language: songData.language || "unknown",
            organizationId: this.orgId,
            submittedBy: user.uid,
            status: 'pending',
            createdAt: serverTimestamp(),
        });
    }

    async replaceSongContent(songId: string, candidate: Partial<Song>): Promise<void> {
        if (!songId) {
            throw new Error("ID da música é obrigatório para substituição.");
        }

        const existingSong = await this.songs.getById(songId);
        if (!existingSong || existingSong.organizationId !== this.orgId) {
            throw new Error("Operação negada: música não encontrada na organização atual.");
        }

        const replacementPatch = buildSongContentReplacementPatch(candidate);
        if (!replacementPatch.title?.trim()) {
            throw new Error("O título da música é obrigatório.");
        }

        await this.songs.update(songId, {
            ...replacementPatch,
            chordsLastModifiedAt: serverTimestamp() as any,
        });
    }

    async linkScales(musicScaleId: string, bandScaleId: string) {
        if (!musicScaleId || !bandScaleId) {
            console.error("linkScales failed: missing id", { musicScaleId, bandScaleId });
            return;
        }
        const batch = writeBatch(db);
        batch.update(doc(db, 'scales', musicScaleId), { bandScaleId });
        batch.update(doc(db, 'bandScales', bandScaleId), { musicScaleId });
        await batch.commit();
    }

    async unlinkScales(musicScaleId: string, bandScaleId: string) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'scales', musicScaleId), { bandScaleId: null });
        batch.update(doc(db, 'bandScales', bandScaleId), { musicScaleId: null });
        await batch.commit();
    }

    async upsertLiveSession(scaleId: string, data: Partial<LiveWorshipSession>) {
        const docRef = doc(db, 'liveSessions', scaleId);
        const batch = writeBatch(db);
        batch.set(docRef, removeUndefinedValues({
            ...data,
            id: scaleId,
            scaleId: scaleId,
            organizationId: this.orgId,
            lastUpdated: Date.now()
        }), { merge: true });
        await batch.commit();
    }

    async directMedleyStep(scaleId: string, medleyId: string, stepId: string, round: number, publishRevision: number, actorId: string) {
        if (!this.orgId || !actorId || !Number.isInteger(round) || round < 1) throw new Error('Invalid medley direction');
        const scaleRef = doc(db, 'scales', scaleId);
        const sessionRef = doc(db, 'liveSessions', scaleId);
        return runTransaction(db, async transaction => {
            const scale = (await transaction.get(scaleRef)).data() as Scale | undefined;
            const session = (await transaction.get(sessionRef)).data() as LiveWorshipSession | undefined;
            if (!scale || scale.organizationId !== this.orgId || scale.status !== 'published' ||
                scale.publishRevision !== publishRevision || !session || session.leaderId == null ||
                (session as LiveWorshipSession & { organizationId?: string }).organizationId !== this.orgId) {
                throw new Error('Published medley session is unavailable or changed');
            }
            const medley = scale.medleys?.find(item => item.id === medleyId);
            const step = medley?.steps.find(item => item.id === stepId);
            if (!step || round > step.repetitions) throw new Error('Invalid medley step');
            const sequence = (session.activeMedley?.sequence || 0) + 1;
            transaction.update(sessionRef, {
                activeMedley: { medleyId, stepId, round, publishRevision, sequence,
                    commandId: crypto.randomUUID(), timestamp: Date.now(), actorId },
                lastUpdated: Date.now(),
            });
            return sequence;
        });
    }

    async savePerformanceSongKey(input: {
        songId: string; targetKey: string; scope: 'scale' | 'repertoire';
        scaleId?: string; expectedChords: string; expectedKey: string;
    }): Promise<void> {
        if (!this.userProfile?.uid || !isValidKey(input.targetKey)) throw new Error('INVALID_CHORD_KEY');
        await runTransaction(db, async transaction => {
            const songRef = doc(db, 'songs', input.songId);
            const snapshot = await transaction.get(songRef);
            const song = snapshot.data() as Song | undefined;
            if (!song || song.organizationId !== this.orgId) throw new Error('CHORD_SCOPE_DENIED');
            if ((song.chords || '') !== input.expectedChords) throw new Error('CHORD_CONTENT_CHANGED');
            if (input.scope === 'scale') {
                if (!input.scaleId) throw new Error('CHORD_SCOPE_DENIED');
                const scaleRef = doc(db, 'scales', input.scaleId);
                const scaleSnapshot = await transaction.get(scaleRef);
                const scale = scaleSnapshot.data() as Scale | undefined;
                if (!scale || scale.organizationId !== this.orgId || !scale.songIds.includes(input.songId)) {
                    throw new Error('CHORD_SCOPE_DENIED');
                }
                if (getEffectiveKey(song, scale.songSettings?.[input.songId]) !== input.expectedKey) {
                    throw new Error('CHORD_CONTENT_CHANGED');
                }
                // FieldPath preserves every other song and this song's BPM;
                // Firestore Rules remain the authority for scale write permission.
                transaction.update(scaleRef,
                    new FieldPath('songSettings', input.songId, 'key'), normalizeKey(input.targetKey),
                    'lastModifiedAt', serverTimestamp());
            } else {
                if (getEffectiveKey(song) !== input.expectedKey) throw new Error('CHORD_CONTENT_CHANGED');
                transaction.update(songRef, removeUndefinedValues({
                    ...buildPerformanceSongKeyPatch(song, input.targetKey),
                    chordsLastModifiedAt: serverTimestamp(), lastModifiedAt: serverTimestamp(),
                }));
            }
        });
    }

    async updateSongChords(songId: string, chords: string) {
        const song = await this.songs.getById(songId);
        if (!song || song.organizationId !== this.orgId) {
            throw new Error("Operação negada: ID da organização ausente no contexto atual.");
        }
        await this.songs.update(songId, { 
            chords,
            chordsLastModifiedAt: serverTimestamp() as any 
        } as any);
    }

    async repairOrganizationSongChordKey({
        songId,
        organizationId,
        sourceChordKey,
        targetChordKey,
        expectedUpdatedAt,
        sourceConfirmation
    }: {
        songId: string;
        organizationId: string;
        sourceChordKey: string;
        targetChordKey: string;
        expectedUpdatedAt?: string | number | Date | null;
        sourceConfirmation: ChordSourceConfirmation;
    }) {
        // Validate active organization
        if (organizationId !== this.orgId) {
            throw new Error("Operação negada: ID da organização ausente no contexto atual.");
        }

        // Validate auth
        if (!this.userProfile || !this.userProfile.uid) {
            throw new Error("Usuário não autenticado");
        }

        const role = (this.userProfile.organizationRole || this.userProfile.role || '').toLowerCase();
        if (role && ['visitor', 'visitante', 'guest', 'convidado'].includes(role)) {
            throw new Error("Permissão negada: Usuário não possui permissão para editar músicas.");
        }

        // Validate keys
        if (!sourceChordKey || !targetChordKey) {
            throw new Error("Tons de origem e destino são obrigatórios.");
        }

        const normSource = normalizeKey(sourceChordKey);
        const normTarget = normalizeKey(targetChordKey);

        if (!isValidKey(normSource) || !isValidKey(normTarget)) {
            throw new Error("Tom inválido");
        }

        if (areKeysEnharmonicallyEquivalent(normSource, normTarget)) {
            throw new Error("Origem e destino não podem ser iguais");
        }

        if (!sourceConfirmation) {
            throw new Error("É necessário confirmar o tom de origem antes de aplicar.");
        }

        // Run as a Firestore transaction
        await runTransaction(db, async (transaction) => {
            const songDocRef = doc(db, 'songs', songId);
            const songDocSnapshot = await transaction.get(songDocRef);
            if (!songDocSnapshot.exists()) {
                throw new Error("Música não encontrada");
            }
            const song = songDocSnapshot.data() as Song;

            if (song.organizationId !== this.orgId) {
                throw new Error("Operação negada: ID da organização ausente no contexto atual.");
            }

            // Concurrency validation using exact epoch milliseconds
            if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
                const lastMod = song.lastModifiedAt || song.chordsLastModifiedAt || (song as any).updatedAt;
                const currentEpoch = toEpochMillis(lastMod);
                const expectedEpoch = toEpochMillis(expectedUpdatedAt);

                if (currentEpoch !== null && expectedEpoch !== null && currentEpoch !== expectedEpoch) {
                    throw new Error("Conflito de concorrência: A música foi modificada por outro usuário. Recarregue os dados e tente novamente.");
                }
            }

            // Check if chords are empty
            if (!song.chords || song.chords.trim() === '') {
                throw new Error("Conteúdo vazio");
            }

            // Prevent double correction
            if (song.metadata?.chordContentKey && areKeysEnharmonicallyEquivalent(song.metadata.chordContentKey, normTarget) &&
                validateChordContentKeyConsistency(song.chords, normTarget).status !== 'MISMATCH') {
                throw new Error("A cifra já está neste tom.");
            }

            // Analyze chords inside transaction
            const analysis = analyzeChordDocumentKeyCandidates(song.chords);
            const topCandidate = analysis.candidates[0];

            // Validate sourceConfirmation type against transaction data
            switch (sourceConfirmation.type) {
                case 'metadata': {
                    const songMetaKey = song.metadata?.chordContentKey ? normalizeKey(song.metadata.chordContentKey) : null;
                    if (!songMetaKey) {
                        throw new Error("Metadata de tom não encontrada no documento.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(songMetaKey, sourceConfirmation.metadataKey)) {
                        throw new Error("Metadata da música não corresponde à chave informada.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(normSource, sourceConfirmation.metadataKey)) {
                        throw new Error("Tom de origem não corresponde ao tom da metadata.");
                    }
                    break;
                }
                case 'detected': {
                    if (!topCandidate) {
                        throw new Error("Nenhum tom foi detectado na cifra.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(topCandidate.key, sourceConfirmation.detectedKey)) {
                        throw new Error("Tom detectado diverge do tom recalculado no servidor.");
                    }
                    if (topCandidate.confidence !== sourceConfirmation.detectionConfidence) {
                        throw new Error("Nível de confiança da detecção diverge do servidor.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(normSource, topCandidate.key)) {
                        throw new Error("Tom de origem não corresponde ao tom detectado.");
                    }
                    break;
                }
                case 'manual': {
                    if (!areKeysEnharmonicallyEquivalent(normSource, sourceConfirmation.selectedKey)) {
                        throw new Error("Tom de origem não corresponde ao tom selecionado manualmente.");
                    }
                    if (topCandidate && (topCandidate.confidence === 'high' || topCandidate.confidence === 'medium')) {
                        throw new Error("Confirmação manual não é permitida quando há tom detectado de confiança alta ou média. Use override se deseja alterar.");
                    }
                    break;
                }
                case 'override': {
                    if (!topCandidate || (topCandidate.confidence !== 'high' && topCandidate.confidence !== 'medium')) {
                        throw new Error("Override de tom requer um candidato detectado de alta ou média confiança.");
                    }
                    if (areKeysEnharmonicallyEquivalent(normSource, topCandidate.key)) {
                        throw new Error("Override não é necessário quando o tom de origem é idêntico ao tom detectado.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(topCandidate.key, sourceConfirmation.detectedKey)) {
                        throw new Error("Tom detectado informado no override diverge do tom recalculado no servidor.");
                    }
                    if (topCandidate.confidence !== sourceConfirmation.detectionConfidence) {
                        throw new Error("Nível de confiança do override diverge do servidor.");
                    }
                    if (!sourceConfirmation.acknowledgedConflict) {
                        throw new Error("Confirmação explícita do conflito (acknowledgedConflict) é obrigatória para override.");
                    }
                    if (!areKeysEnharmonicallyEquivalent(normSource, sourceConfirmation.selectedKey)) {
                        throw new Error("Tom de origem não corresponde ao tom selecionado no override.");
                    }
                    break;
                }
                default: {
                    throw new Error("Tipo de confirmação de origem inválido.");
                }
            }

            // Reject high/medium confidence divergence if not using override
            if (topCandidate && (topCandidate.confidence === 'high' || topCandidate.confidence === 'medium')) {
                if (!areKeysEnharmonicallyEquivalent(normSource, topCandidate.key) && sourceConfirmation.type !== 'override') {
                    throw new Error("Divergência de tom detectado com confiança alta ou média exige confirmação de override.");
                }
            }

            // Perform transposition
            const { chords: transposedChords, semitones } = transposeChordDocument(song.chords, normSource, normTarget);
            const { signedSemitones, normalizedSemitones } = getSignedSemitones(normSource, normTarget);

            // Validate transposed preview inside transaction
            const val = validateTransposedPreview(song.chords, transposedChords, normSource, normTarget);
            if (!val.valid) {
                throw new Error(val.error || "Falha na validação da prévia da transposição.");
            }

            const chordKeyCorrection = buildChordKeyCorrectionMetadata({
                previousContentKey: normSource,
                correctedContentKey: normTarget,
                sourceConfirmation,
                topCandidate,
                correctedBy: this.userProfile?.uid || 'unknown',
                correctedAt: new Date().toISOString()
            });

            // Update metadata preserving import provenance fields (declaredKey, shapeKey, capo, transpositionSemitones)
            const existingMetadata = song.metadata || {};
            const updatedMetadata = {
                ...existingMetadata,
                chordContentKey: normTarget,
                normalizedToConcertKey: true,
                chordKeyCorrection
            };

            // Commit within transaction
            transaction.update(songDocRef, {
                chords: transposedChords,
                metadata: updatedMetadata,
                chordsLastModifiedAt: serverTimestamp() as any,
                lastModifiedAt: serverTimestamp() as any
            });
        });

        // After transaction completes, re-read saved document from Firestore
        const canonicalSong = await this.songs.getById(songId);
        if (!canonicalSong) {
            throw new Error("Erro ao reler o documento da música após a gravação.");
        }
        if (canonicalSong.organizationId !== this.orgId) {
            throw new Error("Operação negada: ID da organização ausente no contexto atual.");
        }
        return canonicalSong;
    }


    public bandScaleCommands = {
        create: async (payload: any, idempotencyKey: string) => {
            const { auth } = await import('./firebase');
            const token = await auth.currentUser?.getIdToken();
            if (!token) throw new Error("Usuário não autenticado.");

            const res = await fetch('/api/v1/band-scales', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                    'Idempotency-Key': idempotencyKey,
                    'X-Organization-Id': this.orgId
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const err = new Error(errData.error || "Erro ao criar escala de banda.");
                (err as any).correlationId = errData.correlationId;
                (err as any).status = res.status;
                throw err;
            }

            return await res.json();
        },
        update: async (scaleId: string, expectedVersion: number, payload: any, idempotencyKey: string) => {
            const { auth } = await import('./firebase');
            const token = await auth.currentUser?.getIdToken();
            if (!token) throw new Error("Usuário não autenticado.");

            const res = await fetch(`/api/v1/band-scales/${scaleId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                    'Idempotency-Key': idempotencyKey,
                    'X-Organization-Id': this.orgId
                },
                body: JSON.stringify({ ...payload, expectedVersion })
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const err = new Error(errData.error || "Erro ao atualizar escala de banda.");
                (err as any).correlationId = errData.correlationId;
                (err as any).status = res.status;
                throw err;
            }

            return await res.json();
        }
    };

    public musicScaleCommands = {
        save: async (musicScaleId: string, payload: any, idempotencyKey: string) => {
            const { auth } = await import('./firebase');
            const token = await auth.currentUser?.getIdToken();
            if (!token) throw new Error("Usuário não autenticado.");
            const res = await fetch(`/api/v1/music-scales/${musicScaleId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                    'Idempotency-Key': idempotencyKey,
                    'X-Organization-Id': this.orgId
                },
                body: JSON.stringify(payload)
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const err = new Error(errData.error || "Erro ao salvar escala de música.");
                (err as any).correlationId = errData.correlationId;
                (err as any).status = res.status;
                (err as any).code = errData.code;
                throw err;
            }
            return await res.json();
        },
        publish: async (musicScaleId: string, payload: any, idempotencyKey: string) => {
            const { auth } = await import('./firebase');
            const token = await auth.currentUser?.getIdToken();
            if (!token) throw new Error("Usuário não autenticado.");

            const res = await fetch(`/api/v1/music-scales/${musicScaleId}/publish`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                    'Idempotency-Key': idempotencyKey,
                    'X-Organization-Id': this.orgId
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const err = new Error(errData.error || "Erro ao publicar escala de música.");
                (err as any).correlationId = errData.correlationId;
                (err as any).status = res.status;
                (err as any).code = errData.code;
                (err as any).stage = errData.stage;
                throw err;
            }

            return await res.json();
        }
    };

    public musicScaleResponses = {
        respondOwn: async (
            musicScaleId: string,
            payload: { status: 'accepted' | 'maybe' | 'declined'; reason?: string | null },
            idempotencyKey: string
        ): Promise<any> => {
            const { auth } = await import('./firebase');
            const token = await auth.currentUser?.getIdToken();
            if (!token) throw new Error("Usuário não autenticado");

            const res = await fetch(`/api/v1/music-scales/${musicScaleId}/my-response`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                    'Idempotency-Key': idempotencyKey,
                    'X-Organization-Id': this.orgId
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const err = new Error(errData.error || "Erro ao enviar resposta.");
                (err as any).correlationId = errData.correlationId;
                (err as any).status = res.status;
                (err as any).errorCode = errData.errorCode;
                (err as any).messageKey = errData.messageKey;
                throw err;
            }

            return await res.json();
        }
    };
}
