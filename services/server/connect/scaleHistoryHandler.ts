import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore, type DocumentData } from 'firebase-admin/firestore';
import type { Request, Response } from 'express';
import { resolveOrganizationAuthorization } from '../organizationAuthorization.js';
import { validateBandScaleAssignedUsers } from '../bandScale/assignmentMembershipValidator.js';
import { buildEffectiveAccessContext, hasMusicScaleCapability, normalizeOrganizationRole } from '../../../utils/rbac.js';
import { normalizeCloneBandAssignments } from '../../../utils/scaleClone.js';
import { normalizeScaleSongSettings } from '../../../utils/scaleSongSettings.js';
import type { ScaleMedley } from '../../../types.js';

const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isCalendarDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const dateMs = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(dateMs) && new Date(dateMs).toISOString().slice(0, 10) === date;
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value);
}

function timeZoneFor(scale: DocumentData): string {
  const candidate = scale.timeZone || 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('en', { timeZone: candidate }).format();
    return candidate;
  } catch {
    return 'America/Sao_Paulo';
  }
}

function todayFor(scale: DocumentData, now: number): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timeZoneFor(scale), year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const at = (type: string) => parts.find(part => part.type === type)?.value;
  return `${at('year')}-${at('month')}-${at('day')}`;
}

function isPastScale(data: DocumentData | undefined, org: string, now: number): data is DocumentData {
  return Boolean(data && data.organizationId === org && isCalendarDate(data.date)
    && data.date < todayFor(data, now) && !['draft', 'cancelled', 'canceled', 'archived'].includes(data.status));
}

type ScaleChoice = { id: string; date: string; time: string; event: string; location: string; songCount: number; hasBand: boolean; revision: string };

export function createConnectScaleHistoryHandlers(deps: {
  db: Firestore;
  auth: Parameters<typeof resolveOrganizationAuthorization>[3];
  now?: () => number;
  resolveAuthorization?: typeof resolveOrganizationAuthorization;
}) {
  const { db, auth, now = Date.now, resolveAuthorization = resolveOrganizationAuthorization } = deps;
  function authorized(operation: (req: Request, res: Response, org: string, uid: string, canCopyBand: boolean) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'private, no-store');
      const bearer = req.get('x-connect-user-authorization') || req.get('authorization') || '';
      const org = req.get('x-organization-id');
      if (!/^Bearer\s+\S+$/i.test(bearer)) return res.status(401).json({ code: 'UNAUTHORIZED' });
      if (!validId(org)) return res.status(400).json({ code: 'INVALID_ORGANIZATION' });
      try {
        const { context, statusCode } = await resolveAuthorization(bearer, org, db, auth);
        if (!context) return res.status(statusCode === 503 ? 503 : statusCode === 401 ? 401 : 403).json({ code: 'ACCESS_DENIED' });
        const canonicalRole = normalizeOrganizationRole(context.isOwner ? 'owner' : context.organizationRole);
        const role = canonicalRole === 'member' && context.musicScaleLeadership ? 'leader' : canonicalRole;
        const [actorDoc, organizationDoc] = await db.getAll(db.collection('users').doc(context.uid), db.collection('organizations').doc(org));
        if (!actorDoc.exists || !organizationDoc.exists || actorDoc.data()?.disabled === true || organizationDoc.data()?.disabled === true
          || ['disabled', 'suspended', 'archived'].includes(String(organizationDoc.data()?.status || '').trim().toLowerCase())) {
          return res.status(403).json({ code: 'ACCESS_DENIED' });
        }
        const access = buildEffectiveAccessContext(context.uid, org, context.systemRole, role, context.isActive ? 'active' : 'inactive');
        if (!context.isActive || !['leader', 'owner', 'admin'].includes(role)
          || !hasMusicScaleCapability(access, 'scales.read') || !hasMusicScaleCapability(access, 'scales.create')) {
          return res.status(403).json({ code: 'ACCESS_DENIED' });
        }
        const canCopyBand = hasMusicScaleCapability(access, 'bandScales.create')
          && hasMusicScaleCapability(access, 'musicians.assignToScale');
        return await operation(req, res, org, context.uid, canCopyBand);
      } catch {
        return res.status(503).json({ code: 'SERVICE_UNAVAILABLE' });
      }
    };
  }

  const history = authorized(async (req, res, org) => {
    const date = req.query.date;
    if (date !== undefined && !isCalendarDate(date)) return res.status(400).json({ code: 'INVALID_DATE' });
    let query = db.collection('scales').where('organizationId', '==', org);
    if (date) query = query.where('date', '==', date);
    const snapshot = await query.select('organizationId', 'date', 'time', 'timeZone', 'status',
      'eventNameId', 'eventTypeId', 'locationId', 'songIds', 'bandScaleId').get();
    const nowMs = now();
    const rows = snapshot.docs.flatMap(doc => {
      const data = doc.data();
      if (!isPastScale(data, org, nowMs) || !validId(doc.id)) return [];
      return [{ doc, data }];
    }).sort((a, b) => `${b.data.date}T${b.data.time || ''}`.localeCompare(`${a.data.date}T${a.data.time || ''}`));
    const names = new Map<string, Promise<string>>();
    const label = (collection: string, id: unknown) => {
      if (!validId(id)) return Promise.resolve('');
      const key = `${collection}/${id}`;
      if (!names.has(key)) names.set(key, db.doc(key).get().then(doc => {
        const data = doc.data();
        return data?.organizationId === org && typeof data.name === 'string' ? data.name.slice(0, 100) : '';
      }));
      return names.get(key)!;
    };
    const choices: ScaleChoice[] = await Promise.all(rows.slice(0, 6).map(async ({ doc, data }) => ({
      id: doc.id, date: data.date, time: timePattern.test(data.time) ? data.time : '',
      event: await label('eventNames', data.eventNameId) || await label('eventTypes', data.eventTypeId),
      location: await label('locations', data.locationId),
      songCount: Array.isArray(data.songIds) ? data.songIds.length : 0,
      hasBand: validId(data.bandScaleId), revision: doc.updateTime!.toDate().toISOString() + ':' + doc.updateTime!.nanoseconds,
    })));
    return res.json({ organizationId: org, choices, more: rows.length > choices.length });
  });

  const clone = authorized(async (req, res, org, uid, canCopyBand) => {
    const { id, revision, date, time, copyBand, confirmationId } = req.body ?? {};
    if (!validId(id) || typeof revision !== 'string' || revision.length > 50 || !isCalendarDate(date)
      || typeof time !== 'string' || !timePattern.test(time) || typeof copyBand !== 'boolean'
      || typeof confirmationId !== 'string' || !/^[a-f0-9]{64}$/.test(confirmationId)) {
      return res.status(400).json({ code: 'INVALID_CLONE' });
    }
    if (copyBand && !canCopyBand) return res.status(403).json({ code: 'ACCESS_DENIED' });
    const key = createHash('sha256').update(JSON.stringify(['whatsapp-clone-v1', org, uid, confirmationId])).digest('hex');
    const fingerprint = createHash('sha256').update(JSON.stringify([id, revision, date, time, copyBand])).digest('hex');
    const receiptRef = db.doc(`organizations/${org}/_commandReceipts/wa-clone-${key}`);
    const draft = db.collection('scales').doc();
    const bandDraft = db.collection('bandScales').doc();
    const result = await db.runTransaction(async tx => {
      const receipt = (await tx.get(receiptRef)).data();
      if (receipt) return receipt.fingerprint === fingerprint
        ? { id: receipt.scaleId } : { code: 'CONFIRMATION_CONFLICT' };
      const sourceDoc = await tx.get(db.collection('scales').doc(id));
      const source = sourceDoc.data();
      const nowMs = now();
      if (!isPastScale(source, org, nowMs)) return { code: 'SOURCE_UNAVAILABLE' };
      if (sourceDoc.updateTime!.toDate().toISOString() + ':' + sourceDoc.updateTime!.nanoseconds !== revision) {
        return { code: 'SOURCE_CHANGED' };
      }
      if (date < todayFor(source, nowMs)) return { code: 'INVALID_DATE' };
      const songIds: string[] = Array.isArray(source.songIds) ? source.songIds : [];
      if (!songIds.length || songIds.some(id => !validId(id)) || !validId(source.eventTypeId) || !validId(source.locationId)
        || (source.eventNameId && !validId(source.eventNameId))) return { code: 'INCOMPLETE_SOURCE' };
      const taxonomy = [db.doc(`eventTypes/${source.eventTypeId}`), db.doc(`locations/${source.locationId}`)];
      if (source.eventNameId) taxonomy.push(db.doc(`eventNames/${source.eventNameId}`));
      const references = await tx.getAll(...taxonomy, ...[...new Set(songIds)].map(id => db.doc(`songs/${id}`)));
      if (references.some(doc => doc.data()?.organizationId !== org)) return { code: 'INCOMPLETE_SOURCE' };
      let bandFields: DocumentData | null = null;
      if (copyBand) {
        if (!validId(source.bandScaleId)) return { code: 'BAND_UNAVAILABLE' };
        const band = (await tx.get(db.collection('bandScales').doc(source.bandScaleId))).data();
        if (!band || band.organizationId !== org || (band.musicScaleId && band.musicScaleId !== id)) return { code: 'BAND_UNAVAILABLE' };
        let assignments;
        try {
          assignments = normalizeCloneBandAssignments(band.assignments);
        } catch {
          return { code: 'BAND_UNAVAILABLE' };
        }
        if (!assignments.length || assignments.some(item => !validId(item.instrumentId))) return { code: 'BAND_UNAVAILABLE' };
        await validateBandScaleAssignedUsers(db, assignments.map(item => item.userId), org, ref => tx.get(ref))
          .catch(error => {
            if (typeof error?.code === 'number') throw error;
            assignments = [];
          });
        if (!assignments.length) return { code: 'BAND_UNAVAILABLE' };
        const instruments = await tx.getAll(...[...new Set(assignments.map(item => item.instrumentId))].map(id => db.doc(`instruments/${id}`)));
        if (instruments.some(doc => doc.data()?.organizationId !== org)) return { code: 'BAND_UNAVAILABLE' };
        bandFields = { assignments, observations: band.observations || '', musicScaleId: draft.id, version: 1 };
      }
      const medleys: ScaleMedley[] = source.medleys || [];
      if (!Array.isArray(medleys) || medleys.some(medley => !Array.isArray(medley.steps)
        || medley.steps.some(step => !songIds.includes(step.songId)))) return { code: 'INCOMPLETE_SOURCE' };
      const actor = (await tx.get(db.collection('users').doc(uid))).data();
      const shared = {
        date, time, timeZone: timeZoneFor(source), organizationId: org, eventNameId: source.eventNameId || null,
        eventTypeId: source.eventTypeId, locationId: source.locationId, createdAt: FieldValue.serverTimestamp(),
        createdBy: { uid, displayName: actor?.displayName || null, photoURL: actor?.photoURL || null },
      };
      tx.create(draft, {
        ...shared, status: 'draft', bandScaleId: bandFields ? bandDraft.id : null, songIds,
        songSettings: normalizeScaleSongSettings(songIds, source.songSettings || {}),
        medleys: medleys.map(medley => ({ ...medley, id: randomUUID(), revision: 1,
          steps: medley.steps.map(step => ({ ...step, id: randomUUID() })) })),
        observations: source.observations || '',
        ...(Number.isFinite(source.durationMinutes) ? { durationMinutes: source.durationMinutes } : {}),
      });
      if (bandFields) tx.create(bandDraft, { ...shared, ...bandFields });
      tx.create(receiptRef, { fingerprint, scaleId: draft.id, actorUid: uid, sourceScaleId: id,
        command: 'connect.cloneScaleDraft', createdAt: shared.createdAt });
      return { id: draft.id };
    });
    if ('code' in result) return res.status(409).json(result);
    return res.json({ organizationId: org, id: result.id, status: 'draft' });
  });
  return { history, clone };
}
