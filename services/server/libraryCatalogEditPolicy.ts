import { normalizePublishedRevision } from '../../utils/songDiscovery/musicIdentity.js';
const LANGUAGES = new Set(['pt','en','es','other','unknown']);
const FRESHNESS = new Set(['default','new','old']);
const TEXT_LIMITS: Record<string, number> = {title:250,artist:250,key:30,lyrics:24000,chords:24000,chordsUrl:2000,videoUrl:2000};

export function parseCatalogEdit(input: any) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('INVALID_FIELDS');
  const { expectedRevision, rights, ...body } = input;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new Error('INVALID_REVISION');
  if (!Object.keys(body).length) throw new Error('INVALID_FIELDS');
  for (const [field,value] of Object.entries(body)) {
    if (Object.hasOwn(TEXT_LIMITS,field)) {
      if (typeof value !== 'string' || value.length > TEXT_LIMITS[field]) throw new Error('INVALID_FIELD_'+field);
      if (field.endsWith('Url') && value && !/^https?:\/\/[^\s]+$/i.test(value)) throw new Error('INVALID_FIELD_'+field);
    } else if (field === 'bpm') {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 20 || value > 350)) throw new Error('INVALID_BPM');
    } else if (field === 'language') {
      if (typeof value !== 'string' || !LANGUAGES.has(value)) throw new Error('INVALID_LANGUAGE');
    } else if (field === 'freshnessStatus') {
      if (typeof value !== 'string' || !FRESHNESS.has(value)) throw new Error('INVALID_FRESHNESS');
    } else throw new Error('INVALID_FIELDS');
  }
  return {expectedRevision: expectedRevision as number, body, ...(rights!==undefined?{rights}:{})};
}

export function assertCatalogEditable(prior: any, expectedRevision: number) {
  if (!prior || prior.status !== 'active' || ['restricted','removed'].includes(prior.rightsStatus) ||
      (typeof prior.rightsValidUntil === 'number' && prior.rightsValidUntil <= Date.now())) throw new Error('SONG_NOT_EDITABLE');
  if (normalizePublishedRevision(prior.revision) !== expectedRevision) throw new Error('GLOBAL_REVISION_CHANGED');
}
export function parseCatalogMetadata(input: any) {
  const {ids, language, freshnessStatus} = input || {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 25 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))) throw new Error('INVALID_SELECTION');
  if ((language === undefined) === (freshnessStatus === undefined)) throw new Error('INVALID_FIELDS');
  if (language !== undefined && !LANGUAGES.has(language)) throw new Error('INVALID_LANGUAGE');
  if (freshnessStatus !== undefined && !FRESHNESS.has(freshnessStatus)) throw new Error('INVALID_FRESHNESS');
  return {ids: ids as string[], language, freshnessStatus};
}
