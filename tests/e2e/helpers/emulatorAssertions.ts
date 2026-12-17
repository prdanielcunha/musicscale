import admin from 'firebase-admin';
import { buildGlobalSongSearchFields, normalizeSearchText } from '../../../utils/searchEngine';

function getDb() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is missing! This is dangerous as it might connect to production.');
  }
  if (process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('GCLOUD_PROJECT must be demo-musicscale');
  }
  if (admin.apps.length === 0) {
    admin.initializeApp({
      projectId: process.env.GCLOUD_PROJECT
    });
  }
  return admin.firestore();
}

export interface ScaleData {
  id: string;
  organizationId: string;
  title: string;
  date: string;
  time: string;
  status: string;
  songIds: string[];
  publishRevision?: number;
  eventAssignments?: any[];
}

export interface ScaleResponseData {
  id: string;
  userId: string;
  status: string;
  reason?: string;
  active: boolean;
  assignmentRevision?: number;
  responseRevision?: number;
  respondedAgainstRevision?: number;
}

export interface NotificationData {
  id: string;
  recipientId: string;
  organizationId: string;
  type: string;
  title: string;
  message: string;
  link: string;
  isRead: boolean;
  isArchived: boolean;
  publishRevision?: number;
  sourceEventId?: string;
  metadata?: {
    musicScaleId?: string;
    publishRevision?: number;
  };
}

export interface ResponseHistoryData {
  id: string;
  organizationId: string;
  musicScaleId: string;
  userId: string;
  eventAssignmentIds: string[];
  newStatus: string;
  reasonProvided: boolean;
  correlationId: string;
  createdAt: any;
}

export async function getScaleSnapshot(scaleId: string): Promise<ScaleData | null> {
  const db = getDb();
  const doc = await db.collection('scales').doc(scaleId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() } as ScaleData;
}

export async function getScaleResponses(scaleId: string): Promise<ScaleResponseData[]> {
  const db = getDb();
  const snap = await db.collection('scales').doc(scaleId).collection('responses').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })) as ScaleResponseData[];
}

export async function getScaleResponseHistory(scaleId: string): Promise<ResponseHistoryData[]> {
  const db = getDb();
  const snap = await db.collection('scales').doc(scaleId).collection('responseHistory').orderBy('createdAt', 'asc').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })) as ResponseHistoryData[];
}

export async function getOrganizationNotifications(orgId: string): Promise<NotificationData[]> {
  const db = getDb();
  const snap = await db.collection('organizations').doc(orgId).collection('notifications').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })) as NotificationData[];
}

export async function getBandScaleSnapshot(bandScaleId: string): Promise<any> {
  const db = getDb();
  const doc = await db.collection('bandScales').doc(bandScaleId).get();
  return doc.exists ? doc.data() : null;
}

export async function upsertFixedBandScale(
  fixedBandScaleId: string,
  assignments: Array<{ userId: string; instrumentId: string }>,
): Promise<void> {
  const db = getDb();
  await db.collection('fixedBandScales').doc(fixedBandScaleId).set(
    {
      organizationId: 'org_a',
      name: 'Banda Principal',
      assignments,
      createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
      createdAt: admin.firestore.Timestamp.now().toDate().toISOString(),
      updatedAt: admin.firestore.Timestamp.now().toDate().toISOString(),
    },
    { merge: true },
  );
}

export async function countNotificationsForScale(orgId: string, scaleId: string): Promise<number> {
  const notifications = await getOrganizationNotifications(orgId);
  return notifications.filter(n => n.metadata?.musicScaleId === scaleId || n.sourceEventId === scaleId).length;
}

export async function findNotification(
  orgId: string,
  criteria: { sourceEventId?: string; recipientId?: string; publishRevision?: number }
): Promise<NotificationData | null> {
  const notifications = await getOrganizationNotifications(orgId);
  const found = notifications.find(n => {
    if (criteria.sourceEventId && n.sourceEventId !== criteria.sourceEventId && n.metadata?.musicScaleId !== criteria.sourceEventId) return false;
    if (criteria.recipientId && n.recipientId !== criteria.recipientId) return false;
    if (criteria.publishRevision !== undefined && n.publishRevision !== criteria.publishRevision && n.metadata?.publishRevision !== criteria.publishRevision) return false;
    return true;
  });
  return found || null;
}

export async function countActiveResponses(scaleId: string): Promise<number> {
  const responses = await getScaleResponses(scaleId);
  return responses.filter(r => r.active === true).length;
}

export async function countActiveAssignments(bandScaleId: string): Promise<number> {
  const snap = await getBandScaleSnapshot(bandScaleId);
  if (!snap || !snap.assignments) return 0;
  return snap.assignments.length;
}

/** A scoped, fully indexed fixture, never written outside the E2E emulator. */
export async function seedVisualLibrarySong(projectName: string): Promise<() => Promise<void>> {
  const db = getDb();
  const ref = db.collection('globalSongs').doc(`visual_library_${projectName}`);
  const song = {
    title: 'Canção de Ensaio E2E',
    artist: 'Banda Sintética E2E',
    key: 'D',
    bpm: 96,
    lyrics: 'Uma nova canção para o ensaio',
    chords: 'D  G  Bm  A',
    hasChords: true,
    hasLyrics: true,
    isComplete: true,
    language: 'pt',
    status: 'active',
    importCount: 12,
    createdAt: new Date().toISOString(),
    createdBy: 'e2e-visual-fixture',
  };
  await ref.set({
    ...song,
    normalizedTitle: normalizeSearchText(song.title),
    normalizedArtist: normalizeSearchText(song.artist),
    ...buildGlobalSongSearchFields(song),
  });
  return async () => { await ref.delete(); };
}

/** Scoped fixed formation for operational QA; never touch real customer records. */
export async function seedVisualFixedFormation(projectName: string) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
    throw new Error('Visual fixtures require a local Firestore emulator.');
  }
  const id = `visual_fixed_formation_${projectName}`;
  const db = getDb();
  const ref = db.collection('fixedBandScales').doc(id);
  await ref.set({
    organizationId: 'org_a',
    name: 'Formação de Ensaio E2E',
    assignments: [{ userId: 'user_leader_a', instrumentId: 'instrument_guitar' }],
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return { id, cleanup: async () => { await ref.delete(); } };
}

/** Past schedule scoped to a single browser project; emulator only. */
export async function seedPastScaleForResponsiveClone(projectName: string) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
    throw new Error('Responsive scale fixtures require a local Firestore emulator.');
  }
  const db = getDb();
  const original = await db.collection('scales').doc(`scale_full_cycle_${projectName}`).get();
  if (!original.exists) throw new Error('Missing canonical E2E schedule fixture.');
  const source = original.data()!;
  const id = `scale_responsive_clone_${projectName}`;
  const ref = db.collection('scales').doc(id);
  const date = new Date();
  // Leave a full timezone buffer between the runner and browser local dates.
  // UTC runners just after midnight can otherwise seed the browser's TODAY.
  date.setUTCDate(date.getUTCDate() - 3);
  const pastDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  await ref.set({
    ...source,
    id,
    date: pastDate,
    status: 'draft',
    publishRevision: 0,
    eventAssignments: [],
    bandScaleId: null,
    createdBy: { uid: 'user_leader_a', displayName: 'ResponsavelComNomeMuitoComprido E2E', photoURL: null },
  });
  return { id, cleanup: async () => { await ref.delete(); } };
}
