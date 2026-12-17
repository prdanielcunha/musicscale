import { prepareCheckpoint } from "../utils/restoreCheckpoint";
import { validateBackup, planLocalRestore, applyRestore, createRestoreRun, type RestoreRun, type RestoreWrite } from "../utils/backupRestore";
import { APP_VERSION } from "../lib/appRelease";
import { logger } from "../lib/logger";
import type { Song } from "../types";
import { buildSongContentReplacementPatch } from "../utils/songReplacement";

import {
  collection,
  getDocs,
  writeBatch,
  doc,
  query,
  where,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import { getUserProfileData } from "./firestoreService";
import { auth } from "./firebase";
import { createOrgQuery } from "../lib/firestore-utils";

import type { BackupData } from "../utils/backupScope";
export type { BackupData } from "../utils/backupScope";

const downloadJSON = (data: object, filename: string) => {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export function downloadSongContentBackup(song: Song) {
  const exportDate = new Date().toISOString();
  const backup: BackupData = {
    metadata: {
      version: "1.2",
      exportDate,
      appVersion: APP_VERSION,
      totalCollections: 1,
      organizationId: song.organizationId,
      isGlobal: false,
    },
    collections: {
      songs: [{ id: song.id, organizationId: song.organizationId, ...buildSongContentReplacementPatch(song) }],
    },
  };
  downloadJSON(backup, `musicscale-song-${song.id}-${exportDate.slice(0, 10)}.json`);
}

interface BackupScope {
  uid: string | undefined;
  organizationId: string | null;
  active: boolean;
}

function activeOrganization(scope: BackupScope) {
  if (!scope.active || !scope.organizationId || !scope.uid || scope.uid !== auth.currentUser?.uid) {
    throw new Error("INVALID_DESTINATION");
  }
  return scope.organizationId;
}

export interface ExportOptions {
  scope: BackupScope;
  collectionsToBackup: string[];
  isGlobal: boolean;
}

export const createFullBackup = async (
  options: ExportOptions,
): Promise<void> => {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Usuário não autenticado.");

  const orgId = activeOrganization(options.scope);

  try {
    const backupData: any = {
      metadata: {
        version: "1.2",
        exportDate: new Date().toISOString(),
        appVersion: APP_VERSION,
        totalCollections: options.collectionsToBackup.length,
        organizationId: options.isGlobal ? null : orgId,
        isGlobal: options.isGlobal,
      },
      collections: {},
    };

    if (
      options.collectionsToBackup.some(
        (c) => c === "songs" || c === "lyrics" || c === "chords",
      )
    ) {
      let q = createOrgQuery("songs", orgId);
      const snap = await getDocs(q);
      const songsDocs = snap.docs.map((document) => ({
        ...document.data(),
        id: document.id,
      }));

      if (options.collectionsToBackup.includes("songs")) {
        backupData.collections["songs"] = songsDocs.map((docData: any) => {
          const { lyrics, chords, chordsUrl, organizationId, ...rest } =
            docData;
          if (!options.isGlobal) rest.organizationId = organizationId;
          return rest;
        });
      }
      if (options.collectionsToBackup.includes("lyrics")) {
        backupData.collections["lyrics"] = songsDocs
          .map((doc: any) => ({
            id: doc.id,
            title: doc.title || "",
            artist: doc.artist || "",
            lyrics: doc.lyrics || "",
          }))
          .filter((doc) => doc.lyrics);
      }
      if (options.collectionsToBackup.includes("chords")) {
        backupData.collections["chords"] = songsDocs
          .map((doc: any) => ({
            id: doc.id,
            title: doc.title || "",
            artist: doc.artist || "",
            chords: doc.chords || "",
            chordsUrl: doc.chordsUrl || "",
          }))
          .filter((doc) => doc.chords || doc.chordsUrl);
      }
    }

    const otherCollections = options.collectionsToBackup.filter(
      (c) => c !== "songs" && c !== "lyrics" && c !== "chords",
    );

    for (const colName of otherCollections) {
      // Only filter by orgId if we're not a sysadmin or something,
      // but we only support org-based data here. So we only export current org's data.
      // Even if it's a global export, we only export the CURRENT org's data but WITHOUT the orgId in the file.
      let q = createOrgQuery(colName, orgId);

      const snap = await getDocs(q);
      backupData.collections[colName] = snap.docs.map((document) => {
        const docData = { ...document.data(), id: document.id };
        if (options.isGlobal) {
          delete (docData as any).organizationId; // Remove bind
        }
        return docData;
      });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const prefix = options.isGlobal ? "global" : orgId;
    activeOrganization(options.scope);
    downloadJSON(backupData, `music-scale-backup-${prefix}-${timestamp}.json`);
  } catch (error) {
    logger.error("Error creating backup:", error);
    throw new Error(
      "Falha ao gerar o arquivo de backup. Verifique sua conexão e permissões.",
    );
  }
};

export const parseBackupFile = async (file: File): Promise<BackupData> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const jsonStr = e.target?.result as string;
        const data: BackupData = JSON.parse(jsonStr);

        if (!data.metadata || !data.collections) {
          throw new Error(
            "Arquivo inválido. Estrutura de backup não reconhecida.",
          );
        }
        validateBackup(data);
        resolve(data);
      } catch (err) {
        reject(new Error("Erro ao ler o arquivo como JSON."));
      }
    };
    reader.onerror = () => reject(new Error("Erro ao ler o arquivo."));
    reader.readAsText(file);
  });
};

export interface RestoreOptions {
  scope: BackupScope;
  confirmPlan: (counts: { local: number; global: number; skipped: number; applied?: number }) => boolean;
  runRef?: { current: RestoreRun | null };
  backupData: BackupData;
  collectionsToRestore: string[];
  bindToCurrentOrganization: boolean;
  importToLocalOrganization?: boolean;
  saveToGlobalLibrary?: boolean;
  globalSongStatus?: "active" | "draft";
  onProgress: (msg: string, progress: number) => void;
  songResolutions?: Record<string, string>;
}

export interface SongImportAnalysis {
  exactMatches: {
    backupId: string;
    matchedDbId: string;
    title: string;
    artist: string;
  }[];
  unmatched: { backupId: string; title: string; artist: string }[];
  existingSongs: { id: string; title: string; artist: string }[];
}

export const analyzeSongsForImport = async (
  backupData: BackupData,
  collectionsToRestore: string[],
  scope: BackupScope,
): Promise<SongImportAnalysis> => {
  const currentOrgId = activeOrganization(scope);
  const existingSongsSnap = await getDocs(
    createOrgQuery("songs", currentOrgId),
  );
  activeOrganization(scope);
  const existingSongs = existingSongsSnap.docs.map((document) => {
    const d = document.data();
    return { id: document.id, title: d.title || "", artist: d.artist || "" };
  });

  const normalizeString = (str: string | undefined | null) => {
    return str
      ? str
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .trim()
      : "";
  };

  const existingSongsMap = new Map<string, string>();
  existingSongs.forEach((song) => {
    const key = `${normalizeString(song.title)}|${normalizeString(song.artist)}`;
    if (key !== "|") existingSongsMap.set(key, song.id);
  });

  const exactMatches: any[] = [];
  const unmatched: any[] = [];
  const musicItemsMap = new Map<
    string,
    { backupId: string; title: string; artist: string }
  >();

  for (const colName of ["songs", "lyrics", "chords"]) {
    if (!collectionsToRestore.includes(colName)) continue;
    const items = backupData.collections[colName];
    if (!Array.isArray(items)) continue;
    items.forEach((item) => {
      if (!musicItemsMap.has(item.id)) {
        musicItemsMap.set(item.id, {
          backupId: item.id,
          title: item.title || "",
          artist: item.artist || "",
        });
      }
    });
  }

  musicItemsMap.forEach((item) => {
    const key = `${normalizeString(item.title)}|${normalizeString(item.artist)}`;
    if (existingSongsMap.has(key)) {
      exactMatches.push({
        backupId: item.backupId,
        matchedDbId: existingSongsMap.get(key)!,
        title: item.title,
        artist: item.artist,
      });
    } else {
      unmatched.push(item);
    }
  });

  return { exactMatches, unmatched, existingSongs };
};

export const restoreBackup = async (options: RestoreOptions): Promise<void> => {
  validateBackup(options.backupData);
  // Fail before planning, checkpointing or writing anything to the destination.
  if (options.saveToGlobalLibrary) throw new Error('GLOBAL_RESTORE_REQUIRES_CURATION');
  const {
    backupData,
    collectionsToRestore,
    bindToCurrentOrganization,
    onProgress,
  } = options;
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Usuário não autenticado.");

  const currentOrgId = activeOrganization(options.scope);
  const profile = options.saveToGlobalLibrary ? await getUserProfileData(currentUser.uid) : null;
  if (options.saveToGlobalLibrary && !profile) throw new Error("INVALID_DESTINATION");
  const isEcosystemAdmin =
    profile?.systemRole === "admin" ||
    profile?.systemRole === "ceo" ||
    profile?.systemRole === "global_admin" ||
    currentUser.email === "pastordanielpcunha@gmail.com" ||
    currentUser.email === "danielcunhapastor@gmail.com";
  const local = options.importToLocalOrganization !== false;
  if ((!local && !options.saveToGlobalLibrary) || (options.saveToGlobalLibrary && !isEcosystemAdmin)) {
    throw new Error("INVALID_DESTINATION");
  }
  const scope = JSON.stringify([currentUser.uid, currentOrgId, backupData.metadata.exportDate,
    collectionsToRestore, local, bindToCurrentOrganization, options.saveToGlobalLibrary, options.globalSongStatus]);
  const checkpoint = await prepareCheckpoint(scope, backupData);
  let run = options.runRef?.current;
  if (!run) {
    let writes: RestoreWrite[] = [];
    const skipped = 0;
    if (local) {
      if (!bindToCurrentOrganization && backupData.metadata.organizationId !== currentOrgId) {
        throw new Error("INVALID_DESTINATION");
      }
      const existing = new Set<string>();
      if (collectionsToRestore.some(name => ["songs", "lyrics", "chords", "scales"].includes(name))) {
        const snapshot = await getDocs(createOrgQuery("songs", currentOrgId));
        snapshot.docs.forEach(item => existing.add(item.id));
      }
      writes = planLocalRestore(backupData, collectionsToRestore, currentOrgId,
        options.songResolutions ?? {}, existing, index => `${checkpoint.id}_s${index}`);
      if (writes.slice(0, checkpoint.applied).some(w => w.collection === "songs" && !existing.has(w.id))) {
        throw new Error("RESTORE_CONFLICT");
      }
    }
    const localCount = writes.length;
    if (!writes.length) throw new Error("EMPTY_BACKUP");
    const save = await checkpoint.verify(writes);
    activeOrganization(options.scope);
    const resume = checkpoint.resuming ? { applied: checkpoint.applied } : {};
    if (!options.confirmPlan({ local: localCount, global: writes.length - localCount, skipped, ...resume })) {
      throw new Error("RESTORE_CANCELLED");
    }
    run = createRestoreRun(checkpoint.key, writes, save);
    run.id = checkpoint.id;
    run.applied = checkpoint.applied;
    await save(run.applied);
    run.skipped = skipped;
    if (options.runRef) options.runRef.current = run;
  }
  if (run.scope !== checkpoint.key) throw new Error("INVALID_DESTINATION");
  if (run.writes.some(write=>write.collection==='globalSongs')) throw new Error('GLOBAL_RESTORE_REQUIRES_CURATION');
  const progress = run;
  await applyRestore(run, async chunk => {
    activeOrganization(options.scope);
    onProgress(progress.id, 100 * progress.applied / progress.writes.length);
    const batch = writeBatch(db);
    for (const write of chunk) {
      const ref = doc(db, write.collection, write.id);
      if (write.audit) {
        batch.set(ref, write.fields);
        batch.set(doc(db, "audit_logs", write.audit.id), write.audit.fields);
      } else {
        batch.set(ref, write.fields, { merge: true });
      }
    }
    await batch.commit();
  });
  onProgress(progress.id, 100);
};
