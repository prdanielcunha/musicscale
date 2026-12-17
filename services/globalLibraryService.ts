import { isLibrarySongAvailable, selectRelatedVersions, verifiedWorkId } from '../utils/libraryWorkGrouping';
import { libraryCursor } from '../utils/libraryCursor';
import { collection, doc, query, getDocs, getDocsFromServer, getDoc, setDoc, addDoc, updateDoc, where, limit, startAfter, orderBy, DocumentData, QueryDocumentSnapshot, serverTimestamp, increment, getCountFromServer } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import type { GlobalSong, SongSubmission, Song, FreshnessMetadata } from '../types';
import { 
  buildSearchIndex, 
  searchSongs, 
  normalizeSearchText, 
  normalizeMusicalKey,
  buildGlobalSongSearchFields,
  GLOBAL_SEARCH_VERSION,
  isValidMusicalKeyQuery,
  buildTrigrams
} from '../utils/searchEngine';

const GLOBAL_SONGS_COLLECTION = 'globalSongs';
const SUBMISSIONS_COLLECTION = 'songSubmissions';

export const incrementGlobalSongImportCount = async (songId: string) => {
  const docRef = doc(db, GLOBAL_SONGS_COLLECTION, songId);
  await updateDoc(docRef, { importCount: increment(1) });
};

export const updateGlobalSongStatus = async (songId: string, status: 'active' | 'draft', systemRole: string) => {
  if (systemRole !== 'ceo' && systemRole !== 'admin' && systemRole !== 'global_admin') throw new Error('Permission denied');
  const docRef = doc(db, GLOBAL_SONGS_COLLECTION, songId);
  await updateDoc(docRef, { status, lastModifiedAt: serverTimestamp() });
};

export const deleteGlobalSong = async (songId: string, systemRole: string, isMillionsnestAdmin?: boolean) => {
  if (systemRole !== 'ceo' && systemRole !== 'admin' && systemRole !== 'global_admin' && !isMillionsnestAdmin) throw new Error('Permission denied');
  // Archive through the audited server path; never hard-delete the catalog ID.
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('AUTH_REQUIRED');
  const response = await fetch('/api/curation/global-songs/bulk-archive', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [songId] })
  });
  const result = await response.json();
  if (!response.ok || !result.results?.some((r: any) => r.id === songId && ['archived','already_inactive'].includes(r.status))) throw new Error('ARCHIVE_FAILED');
};

async function catalogWrite(path: string, method: 'PATCH' | 'POST', body: Record<string, unknown>) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('AUTH_REQUIRED');
  const response = await fetch(path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok || result.success !== true) throw new Error(result.error || 'GLOBAL_SONG_UPDATE_FAILED');
  return result;
}

export const updateGlobalSong = async (songId: string, payload: Partial<GlobalSongPayload>, systemRole: string, isMillionsnestAdmin?: boolean, expectedRevision = 1) => {
  if (systemRole !== 'ceo' && systemRole !== 'admin' && systemRole !== 'global_admin' && !isMillionsnestAdmin) throw new Error('Permission denied');
  // Never spread a local Song object (private fields, owner IDs, metadata)
  // into the globally readable catalog.
  const body: Record<string, unknown> = { expectedRevision };
  for (const field of ['title','artist','key','bpm','lyrics','chords','language','chordsUrl','videoUrl'] as const) {
    if (payload[field] !== undefined) body[field] = payload[field];
  }
  if (payload.freshness?.status) body.freshnessStatus = payload.freshness.status;
  await catalogWrite('/api/curation/global-songs/' + encodeURIComponent(songId), 'PATCH', body);
};

export function mergeGlobalSearchCandidates(candidatesList: GlobalSong[], searchTerm: string): GlobalSong[] {
  const seenIds = new Set<string>();
  const uniqueCandidates: GlobalSong[] = [];
  for (const song of candidatesList) {
    if (song && song.id && !seenIds.has(song.id)) {
      seenIds.add(song.id);
      uniqueCandidates.push(song);
    }
  }

  // manual status filter to ensure only active songs are returned
  const activeCandidates = uniqueCandidates.filter(s => s.status === 'active').filter(s => isLibrarySongAvailable(s));

  const searchDocs = buildSearchIndex(activeCandidates);
  const rankedMatches = searchSongs(searchDocs, searchTerm);

  return rankedMatches.map(m => m.document.song);
}

export const getGlobalSongs = async (
  searchTerm: string = '',
  lastVisible?: QueryDocumentSnapshot<DocumentData>,
  pageSize: number = 20
) => {
  const collRef = collection(db, GLOBAL_SONGS_COLLECTION);
  let q;

  if (searchTerm.trim()) {
    const normalizedTerm = normalizeSearchText(searchTerm);
    const queryTokens = normalizedTerm ? normalizedTerm.split(" ").filter(t => t.length > 0) : [];
    const meaningfulContentTokens = Array.from(new Set(queryTokens.filter(token => token.length >= 2))).slice(0, 10);
    const queryTrigrams = buildTrigrams(searchTerm);
    const isKey = isValidMusicalKeyQuery(searchTerm);
    const normalizedKey = isKey ? normalizeMusicalKey(searchTerm) : "";

    const fetchQueries = async (queriesToRun: any[]): Promise<GlobalSong[]> => {
      if (queriesToRun.length === 0) return [];
      const snapshots = await Promise.all(queriesToRun.map(searchQuery => getDocs(searchQuery)));
      const fetched: GlobalSong[] = [];
      for (const snap of snapshots) {
        snap.docs.forEach(docSnap => {
          fetched.push({ id: docSnap.id, ...(docSnap.data() as any) } as GlobalSong);
        });
      }
      return fetched;
    };

    const primaryQueries: any[] = [];

    // Stage 1: musical key and title. These are the highest-priority matches.
    if (isKey && normalizedKey) {
      primaryQueries.push(query(
        collRef,
        where('searchKeyTokens', 'array-contains', normalizedKey),
        limit(200)
      ));
    }

    if (queryTokens.length > 0) {
      primaryQueries.push(query(
        collRef,
        where('searchTitlePrefixes', 'array-contains-any', queryTokens.slice(0, 10)),
        limit(200)
      ));
    }

    if (queryTrigrams.length > 0) {
      primaryQueries.push(query(
        collRef,
        where('searchTitleGrams', 'array-contains-any', queryTrigrams.slice(0, 10)),
        limit(200)
      ));
    }

    // Legacy title-prefix fallback remains until all historical documents have converged.
    if (normalizedTerm) {
      primaryQueries.push(query(
        collRef,
        where('normalizedTitle', '>=', normalizedTerm),
        where('normalizedTitle', '<=', normalizedTerm + '\uf8ff'),
        limit(200)
      ));
    }

    let allFetched = await fetchQueries(primaryQueries);
    let songs = mergeGlobalSearchCandidates(allFetched, searchTerm);
    if (songs.length >= pageSize) {
      return { songs: songs.slice(0, pageSize), lastVisible: null, hasMore: false };
    }

    // Stage 2: artist/band. Do not pay for content queries when title/artist already fill the page.
    const artistQueries: any[] = [];
    if (queryTokens.length > 0) {
      artistQueries.push(query(
        collRef,
        where('searchArtistPrefixes', 'array-contains-any', queryTokens.slice(0, 10)),
        limit(200)
      ));
    }
    if (queryTrigrams.length > 0) {
      artistQueries.push(query(
        collRef,
        where('searchArtistGrams', 'array-contains-any', queryTrigrams.slice(0, 10)),
        limit(200)
      ));
    }

    allFetched = allFetched.concat(await fetchQueries(artistQueries));
    songs = mergeGlobalSearchCandidates(allFetched, searchTerm);
    if (songs.length >= pageSize) {
      return { songs: songs.slice(0, pageSize), lastVisible: null, hasMore: false };
    }

    // Stage 3: full searchable song content plus the legacy token family for aliases/version
    // and pre-v3 compatibility. Two-character words are intentionally preserved (e.g. "fé", "eu", "tu").
    const contentQueries: any[] = [];
    if (meaningfulContentTokens.length > 0) {
      contentQueries.push(query(
        collRef,
        where('searchContentTokens', 'array-contains-any', meaningfulContentTokens),
        limit(200)
      ));
    }
    if (queryTokens.length > 0) {
      contentQueries.push(query(
        collRef,
        where('searchTokens', 'array-contains-any', queryTokens.slice(0, 10)),
        limit(200)
      ));
    }

    allFetched = allFetched.concat(await fetchQueries(contentQueries));
    songs = mergeGlobalSearchCandidates(allFetched, searchTerm);

    return {
      songs: songs.slice(0, pageSize),
      lastVisible: null,
      hasMore: false
    };
  }

  const fetchLimit = pageSize + 10;
  q = query(
    collRef,
    orderBy('importCount', 'desc'),
    limit(fetchLimit)
  );

  if (lastVisible) {
    q = query(q, startAfter(lastVisible));
  }

  const snapshot = await getDocs(q);
  // Manual status filtering avoids a composite index, but the cursor must still
  // make forward progress through archived rows. When the page already contains
  // pageSize active songs we cursor from the last returned active song (so no
  // active rows are skipped). Otherwise we cursor from the last fetched document
  // so archived rows cannot trap pagination on the same window.
  const activeDocs = snapshot.docs.filter(docSnap => (docSnap.data() as any).status === 'active').filter(docSnap => isLibrarySongAvailable({ ...(docSnap.data() as DocumentData), id: docSnap.id } as GlobalSong));
  const selectedDocs = activeDocs.slice(0, pageSize);
  const songs = selectedDocs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as any) }) as GlobalSong);

  return { songs, ...libraryCursor(snapshot.docs, activeDocs, pageSize, fetchLimit) };
};

/** On-demand, bounded related-version lookup. No per-search fanout or inference.
 * Scan by workId only, so no composite index or catalog-wide scan is needed.
 * Cursor advances through all fetched records, even when a page is restricted.
 */
export async function getRelatedLibrarySongs(song:GlobalSong,after?:QueryDocumentSnapshot<DocumentData>){
  const workId=verifiedWorkId(song);
  if(!workId||!isLibrarySongAvailable(song))return {songs:[],lastVisible:undefined,hasMore:false};
  const pageSize=20;
  const collRef=collection(db,GLOBAL_SONGS_COLLECTION);
  const constraints=[where('musicIdentity.workId','==',workId),orderBy('__name__'),limit(pageSize+1)];
  const q=after?query(collRef,...constraints,startAfter(after)):query(collRef,...constraints);
  // A fresh online query is intentional; don't present a cached removed version.
  const snapshot=await getDocsFromServer(q);
  const docs=snapshot.docs.slice(0,pageSize);
  return {songs:selectRelatedVersions(docs.map(doc=>({...doc.data(),id:doc.id} as GlobalSong)),workId,song.id),
    lastVisible:docs[docs.length-1],hasMore:snapshot.docs.length>pageSize};
}

export const getGlobalLibraryMetrics = async () => {
  const collRef = collection(db, GLOBAL_SONGS_COLLECTION);

  const [totalSnapshot, completeSnapshot, chordsSnapshot, lyricsSnapshot] = await Promise.all([
    getCountFromServer(query(collRef, where('status', '==', 'active'))),
    getCountFromServer(query(collRef, where('status', '==', 'active'), where('isComplete', '==', true))),
    getCountFromServer(query(collRef, where('status', '==', 'active'), where('hasChords', '==', true))),
    getCountFromServer(query(collRef, where('status', '==', 'active'), where('hasLyrics', '==', true))),
  ]);

  return {
    total: totalSnapshot.data().count,
    completa: completeSnapshot.data().count,
    cifra: chordsSnapshot.data().count,
    letra: lyricsSnapshot.data().count,
  };
};

export const submitSong = async (submission: Omit<SongSubmission, 'id'>) => {
  const docRef = await addDoc(collection(db, SUBMISSIONS_COLLECTION), submission);
  return docRef.id;
};

export interface GlobalSongPayload {
  title: string;
  artist: string;
  key?: string;
  bpm?: number;
  lyrics?: string;
  chords?: string;
  chordsUrl?: string;
  videoUrl?: string;
  language?: 'pt' | 'en' | 'es' | 'other' | 'unknown';
  userId: string;
  userEmail: string;
  userName: string;
  systemRole: string;
  sourceOrganizationId: string;
  source: 'manual' | 'backup_import' | 'ai_import';
  sourceSongId?: string;
  freshness?: FreshnessMetadata;
}

export const checkGlobalDuplicates = async (title: string, artist: string, key?: string) => {
  const normalizedTitle = title.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const normalizedArtist = artist.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  let isDuplicate = false;
  let matches: any[] = [];

  try {
    const dupeQuery = query(
      collection(db, GLOBAL_SONGS_COLLECTION),
      where('normalizedTitle', '==', normalizedTitle)
    );
    const dupeSnap = await getDocs(dupeQuery);
    
    if (!dupeSnap.empty) {
       for(const doc of dupeSnap.docs){
           const data = doc.data();
           if (data.normalizedArtist !== normalizedArtist) continue;
           matches.push({ ...data, id: doc.id });
           if(!key || !data.key || key === data.key) {
               isDuplicate = true;
           }
       }
    }
  } catch(e) {
     console.error('Error checking for duplicate global song', e);
  }

  return { isDuplicate, matches };
};

export const saveToGlobalLibrary = async (payload: GlobalSongPayload & { isMillionsnestAdmin?: boolean, force?: boolean }) => {
  if (payload.systemRole !== 'ceo' && payload.systemRole !== 'admin' && payload.systemRole !== 'global_admin' && !payload.isMillionsnestAdmin) {
    throw new Error('Permission denied. Only ecosystem admins can save directly to the global library.');
  }

  const normalizedTitle = payload.title.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const normalizedArtist = payload.artist.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Deduplication check
  let isDuplicate = false;
  let existingId = null;

  try {
    const dupeQuery = query(
      collection(db, GLOBAL_SONGS_COLLECTION),
      where('normalizedTitle', '==', normalizedTitle)
    );
    const dupeSnap = await getDocs(dupeQuery);
    
    // Simplistic deduplication logic for now
    if (!dupeSnap.empty) {
       for(const doc of dupeSnap.docs){
           const data = doc.data();
           if (data.normalizedArtist !== normalizedArtist) continue;
           // Consider dupe if keys match or if no key
           if(!payload.key || !data.key || payload.key === data.key) {
               isDuplicate = true;
               existingId = doc.id;
               break;
           }
       }
    }
  } catch(e) {
     console.error('Error checking for duplicate global song', e);
  }

  if (isDuplicate && existingId && !payload.force) {
    // If it exists, we could theoretically merge or update, but for now we skip to avoid overwriting curated global content
    return { status: 'skipped', reason: 'duplicate', id: existingId };
  }

  const newGlobalSongRef = doc(collection(db, GLOBAL_SONGS_COLLECTION));
  
  const nowIso = new Date().toISOString();
  const globalSongData = {
    title: payload.title,
    normalizedTitle,
    artist: payload.artist,
    normalizedArtist,
    key: payload.key || '',
    bpm: payload.bpm || 0,
    lyrics: payload.lyrics || '',
    chords: payload.chords || '',
    chordsUrl: payload.chordsUrl || '',
    videoUrl: payload.videoUrl || '',
    language: payload.language || 'unknown',
    status: 'active',
    importCount: 0,
    createdBy: {
      uid: payload.userId,
      displayName: payload.userName,
      email: payload.userEmail
    },
    createdAt: serverTimestamp(),
    source: payload.source,
    sourceOrganizationId: payload.sourceOrganizationId,
    sourceSongId: payload.sourceSongId || '',
    lastModifiedBy: payload.userId,
    lastModifiedAt: serverTimestamp(),
    freshness: {
      status: payload.freshness?.status || 'default',
      source: 'manual',
      manualResetAt: nowIso
    }
  };

  const globalSongDataWithSearch = {
    ...globalSongData,
    ...buildGlobalSongSearchFields(globalSongData)
  };

  await setDoc(newGlobalSongRef, globalSongDataWithSearch);
  
  // Create audit log
  try {
    await addDoc(collection(db, 'audit_logs'), {
      action: 'global_song_created',
      userId: payload.userId,
      userEmail: payload.userEmail,
      systemRole: payload.systemRole,
      sourceOrganizationId: payload.sourceOrganizationId,
      source: payload.source,
      songTitle: payload.title,
      globalSongId: newGlobalSongRef.id,
      timestamp: serverTimestamp()
    });
  } catch(e) {
    console.error('Failed to write audit log', e);
  }

  return { status: 'created', id: newGlobalSongRef.id };
};


// ...outros métodos de admin serão implementados em Cloud Functions ou Admin Panel.

export const updateGlobalSongFreshnessInBatch = async (
  songIds: string[],
  status: 'default' | 'new' | 'old',
  systemRole: string,
  isMillionsnestAdmin?: boolean
) => {
  if (systemRole !== 'ceo' && systemRole !== 'admin' && systemRole !== 'global_admin' && !isMillionsnestAdmin) {
    throw new Error('Permission denied');
  }

  const chunkSize = 25;
  for (let i = 0; i < songIds.length; i += chunkSize) {
    await catalogWrite('/api/curation/global-songs/bulk-metadata','POST',{ids:songIds.slice(i,i+chunkSize),freshnessStatus:status});
  }
};

export const updateGlobalSongLanguageInBatch = async (
  songIds: string[],
  language: 'pt' | 'en' | 'es' | 'other' | 'unknown',
  systemRole: string,
  isMillionsnestAdmin?: boolean
) => {
  if (systemRole !== 'ceo' && systemRole !== 'admin' && systemRole !== 'global_admin' && !isMillionsnestAdmin) {
    throw new Error('Permission denied');
  }

  const chunkSize = 25;
  for (let i = 0; i < songIds.length; i += chunkSize) {
    await catalogWrite('/api/curation/global-songs/bulk-metadata','POST',{ids:songIds.slice(i,i+chunkSize),language});
  }
};
