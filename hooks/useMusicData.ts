import { standardRoleId } from '../utils/standardRoleId';
import { firstByKey } from '../utils/firstByKey';
import { resolveMemberMusicRoleId } from '../utils/memberMusicRole';
import { markStartupMetric, markStartupFailure, recordStartupGauge } from '../lib/startupTelemetry';
import { logger } from '../lib/logger';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Song, Scale, EventType, Location, PopulatedScale, EventName, Tag, PopulatedSong, Role, Instrument, BandScale, PopulatedBandScale, UserProfile, FixedBandScale } from '../types';
import { projectScaleReaderSong, sanitizeCachedReaderSong, type ReaderRevisionResponse } from '../utils/scaleReaderRevisionProjection';
import { useAuth } from '../contexts/AuthContext';
import { useApi } from '../contexts/ApiContext';

import { scaleRetentionService } from '../services/offline/ScaleRetentionService';
import { musicDataStorage, readMusicDataCache, writeMusicDataCache, removeMusicDataCache } from '../lib/musicDataCache';

export type UsersStatus = 'idle' | 'loading' | 'ready' | 'error';

// Share only concurrent work in this JS context. Firestore remains authoritative.
const provisioning = new Map<string, Promise<Role>>();
const roleKeys = ['owner', 'admin', 'leader', 'musician', 'visitor'] as const;

export const useMusicData = () => {
  const { user, effectiveOrganizationId, entitlements, permissions } = useAuth();
  const mayProvision = permissions?.manageOrganization === true;
  const isHubInternalTrial = !!effectiveOrganizationId &&
    entitlements?.organizationId === effectiveOrganizationId &&
    (entitlements.entitlementSource === 'hub_internal_trial' ||
      entitlements.entitlementSource === 'hub_trial_invalid');
  const api = useApi();
  const generationRef = useRef(0);
  const watchdogRef = useRef<NodeJS.Timeout | null>(null);
  
  const activeContextKeyRef = useRef<string | null>(null);
  const isOperationalRef = useRef<boolean>(false);

  const [songs, setSongs] = useState<PopulatedSong[]>([]);
  const [scales, setScales] = useState<Scale[]>([]);
  const [populatedScales, setPopulatedScales] = useState<PopulatedScale[]>([]);
  const [bandScales, setBandScales] = useState<BandScale[]>([]);
  const [populatedBandScales, setPopulatedBandScales] = useState<PopulatedBandScale[]>([]);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [eventNames, setEventNames] = useState<EventName[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [usersStatus, setUsersStatus] = useState<UsersStatus>('idle');
  const [fixedBandScales, setFixedBandScales] = useState<FixedBandScale[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clearData = useCallback(() => {
    setSongs([]);
    setScales([]);
    setPopulatedScales([]);
    setBandScales([]);
    setPopulatedBandScales([]);
    setEventTypes([]);
    setLocations([]);
    setEventNames([]);
    setTags([]);
    setRoles([]);
    setInstruments([]);
    setAllUsers([]);
    setFixedBandScales([]);
  }, []);

  const fetchData = useCallback(async () => {
    if (!api || !user || !effectiveOrganizationId) {
      logger.debug("[useMusicData] Missing api or orgId, skipping fetch");
      if (!user || !effectiveOrganizationId) {
        setUsersStatus('idle');
      }
      setLoading(false);
      return;
    }

    const currentGeneration = ++generationRef.current;
    const uid = user.uid;
    const orgId = effectiveOrganizationId;
    const currentContextKey = `${uid}:${orgId}`;
    
    const isContextChange = activeContextKeyRef.current !== currentContextKey;
    
    if (isContextChange) {
       activeContextKeyRef.current = currentContextKey;
       isOperationalRef.current = false;
       clearData();
       setUsersStatus('loading');
       setError(null);
    }
    
    const localStorage = musicDataStorage();
    try {
      localStorage?.removeItem(`musicDataCache_${orgId}`);
    } catch {
      // Legacy cleanup is optional when persistence is blocked.
    }

    // Read new cache
    if (isHubInternalTrial) removeMusicDataCache(localStorage, uid, orgId);
    const cacheResult = isHubInternalTrial
      ? { status: 'miss' as const, data: null, ageMs: 0 }
      : readMusicDataCache<any>(localStorage, uid, orgId);
    let hasUsableCache = false;
    let hasUsableUsersCache = false;

    recordStartupGauge('cache_hit', !!cacheResult.data ? 1 : 0, {
      cache_hit: !!cacheResult.data,
      cache_status: cacheResult.status
    });

    if (!!cacheResult.data && (cacheResult.status === 'fresh' || cacheResult.status === 'stale')) {
        recordStartupGauge('cache_age_ms', cacheResult.ageMs, { cache_age_ms: cacheResult.ageMs });
    }
    
    if (cacheResult.status === 'invalid') {
        markStartupFailure('cache_invalid');
    }

    if (cacheResult.status === 'fresh' || cacheResult.status === 'stale') {
      const data = cacheResult.data;
      if (data) {
        hasUsableCache = true;
        setSongs(data.songs || []);
        setScales(data.scales || []);
        setBandScales(data.bandScales || []);
        setEventTypes(data.eventTypes || []);
        setLocations(data.locations || []);
        setEventNames(data.eventNames || []);
        setTags(data.tags || []);
        // Older snapshots included role options that were never persisted.
        setRoles((data.roles as Role[] | undefined)?.filter(role => !role.id.startsWith('role_dummy_')) || []);
        setInstruments(data.instruments || []);
        if (Array.isArray(data.allUsers)) {
          hasUsableUsersCache = true;
          setAllUsers(data.allUsers);
          setUsersStatus('ready');
        }
        setFixedBandScales(data.fixedBandScales || []);
        setPopulatedScales((data.populatedScales || []).map((scale:PopulatedScale)=>({...scale,songs:scale.songs.map(song=>sanitizeCachedReaderSong(song))})));
        setPopulatedBandScales(data.populatedBandScales || []);
        
        isOperationalRef.current = true;
        setLoading(false);
        setError(null);
        logger.debug(`[useMusicData] Restored from safe cache (status: ${cacheResult.status})`);
        
        markStartupMetric('cached_shell_rendered_ms');
        markStartupMetric('first_operational_screen_ms');
      }
    }

    if (!isOperationalRef.current) {
      setLoading(true);
    }

    // Clear previous watchdog
    if (watchdogRef.current) clearTimeout(watchdogRef.current);

    // Give transient Firebase transport recovery a short bounded window before
    // showing the fail-closed recovery screen. Permission/auth failures are never retried.
    watchdogRef.current = setTimeout(() => {
      if (generationRef.current === currentGeneration && !hasUsableCache && !isOperationalRef.current) {
        setLoading(false);
        setError('O servidor demorou muito para responder (Timeout).');
        logger.warn('[useMusicData] Data fetch timeout reached.');
        markStartupFailure('critical_data_timeout');
      }
    }, 12000);

    const transientCodes = new Set([
      'unavailable',
      'deadline-exceeded',
      'aborted',
      'resource-exhausted',
      'internal',
      'cancelled',
    ]);

    const errorCode = (error: any) =>
      String(error?.code || '').toLowerCase().replace(/^firestore\//, '');

    const wrap = async (name: string, operation: () => Promise<any>) => {
      let lastError: any = null;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const res = await operation();
          if (!Array.isArray(res)) throw new Error('Result is not an array');
          return { name, data: res };
        } catch (error: any) {
          lastError = error;
          const code = errorCode(error);
          const shouldRetry = transientCodes.has(code) && attempt < 2;

          if (!shouldRetry) break;

          const delay = attempt === 0 ? 250 : 700;
          logger.warn(`[useMusicData] Transient ${name} read failed (${code}); retrying in ${delay}ms.`);
          await new Promise(resolve => window.setTimeout(resolve, delay));

          if (generationRef.current !== currentGeneration) {
            throw new Error(name);
          }
        }
      }

      const err = new Error(name);
      (err as any).cause = lastError;
      throw err;
    };

    const fetchServerCriticalBootstrap = async () => {
      let lastError: unknown = null;

      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (generationRef.current !== currentGeneration) {
          throw new Error('STALE_MUSIC_DATA_GENERATION');
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 6500);

        try {
          const token = await user.getIdToken(attempt > 0);
          const response = await fetch(
            `/api/v1/music-data/bootstrap?organizationId=${encodeURIComponent(orgId)}&includeTaxonomy=true`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                'X-Organization-Id': orgId,
                Accept: 'application/json',
                'Cache-Control': 'no-store',
              },
              signal: controller.signal,
            }
          );

          if (response.ok) {
            const payload = await response.json();
            const data = payload?.data;
            const isValidPayload =
              payload?.success === true &&
              payload?.organizationId === orgId &&
              data &&
              ['songs', 'scales', 'bandScales', 'fixedBandScales', 'eventTypes', 'locations']
                .every((key) => Array.isArray(data[key]));

            if (!isValidPayload) {
              throw new Error('INVALID_MUSIC_DATA_BOOTSTRAP');
            }

            markStartupMetric('critical_data_server_fallback_ms');
            return data as {
              songs: Song[];
              scales: Scale[];
              bandScales: BandScale[];
              fixedBandScales: FixedBandScale[];
              eventTypes: EventType[];
              locations: Location[];
              roles?: Role[];
              instruments?: Instrument[];
            };
          }

          lastError = new Error(`MUSIC_DATA_BOOTSTRAP_HTTP_${response.status}`);
          const retryable =
            response.status === 401 ||
            response.status === 429 ||
            response.status >= 500;
          if (!retryable || attempt === 1) break;
        } catch (error) {
          lastError = error;
          if (attempt === 1) break;
        } finally {
          window.clearTimeout(timeoutId);
        }

        await new Promise(resolve => window.setTimeout(resolve, 400));
      }

      throw lastError instanceof Error
        ? lastError
        : new Error('MUSIC_DATA_BOOTSTRAP_FAILED');
    };

    markStartupMetric('initial_data_started_ms');
    // Start all requests in parallel
    let latestEventNamesData: EventName[] = cacheResult.data?.eventNames || [];
    let latestTagsData: Tag[] = cacheResult.data?.tags || [];

    // Taxonomy enrichments start with the critical wave, but never gate the
    // first operational screen. Each request is created exactly once per
    // generation and only patches the already-derived objects it owns.
    const eventNamesPromise = wrap('eventNames', () => api.eventNames.list());
    const tagsPromise = wrap('tags', () => api.tags.list());

    void eventNamesPromise
      .then((result) => {
        if (generationRef.current !== currentGeneration) return;
        latestEventNamesData = result.data;
        const eventNamesById = firstByKey<EventName, string | undefined>(result.data, item => item.id);
        setEventNames(result.data);
        setPopulatedScales(current => current.map(scale => ({
          ...scale,
          eventName: eventNamesById.get(scale.eventNameId),
          bandScale: scale.bandScale ? {
            ...scale.bandScale,
            eventName: eventNamesById.get(scale.bandScale?.eventNameId),
          } : undefined,
        })));
        setPopulatedBandScales(current => current.map(scale => ({
          ...scale,
          eventName: eventNamesById.get(scale.eventNameId),
        })));
      })
      .catch(() => {
        if (generationRef.current !== currentGeneration) return;
        logger.warn('[useMusicData] Progressive enrichment failed for: eventNames');
        markStartupFailure('secondary_data_failed');
      });

    void tagsPromise
      .then((result) => {
        if (generationRef.current !== currentGeneration) return;
        latestTagsData = result.data;
        const tagsById = firstByKey<Tag, string>(result.data, tag => tag.id);
        const enrichSongTags = (song: PopulatedSong): PopulatedSong => ({
          ...song,
          tags: (song.tagIds || [])
            .map((id: string) => tagsById.get(id))
            .filter((tag: Tag | undefined): tag is Tag => !!tag),
        });
        setTags(result.data);
        setSongs(current => current.map(enrichSongTags));
        setPopulatedScales(current => current.map(scale => ({
          ...scale,
          songs: scale.songs.map(enrichSongTags),
        })));
      })
      .catch(() => {
        if (generationRef.current !== currentGeneration) return;
        logger.warn('[useMusicData] Progressive enrichment failed for: tags');
        markStartupFailure('secondary_data_failed');
      });

    const criticalPromises = [
      wrap('songs', () => api.songs.list()),
      wrap('scales', () => api.scales.list()),
      wrap('bandScales', () => api.bandScales.list()),
      wrap('fixedBandScales', () => api.fixedBandScales.list()),
      wrap('eventTypes', () => api.eventTypes.list()),
      wrap('locations', () => api.locations.list())
    ];

    // Exactly one users request per generation. It remains secondary but its
    // readiness is independent from unrelated secondary resources.
    const usersPromise = wrap('users', () => api.users.list());
    void usersPromise
      .then((result) => {
        if (generationRef.current !== currentGeneration) return;
        setAllUsers(result.data);
        setUsersStatus('ready');
      })
      .catch(() => {
        if (generationRef.current !== currentGeneration) return;
        if (!hasUsableUsersCache) {
          setUsersStatus('error');
        }
      });
    
    const secondaryPromises = [
      wrap('roles', () => api.roles.list()),
      wrap('instruments', () => api.instruments.list()),
      usersPromise
    ];

    const criticalBatch = Promise.allSettled(criticalPromises);
    const secondaryBatch = Promise.allSettled(secondaryPromises);

    try {
      // Critical wave
      const criticalResults = await criticalBatch;
      
      if (generationRef.current !== currentGeneration) return;

      const failedCritical = criticalResults.filter(r => r.status === 'rejected');
      let serverCriticalData: {
        songs: Song[];
        scales: Scale[];
        bandScales: BandScale[];
        fixedBandScales: FixedBandScale[];
        eventTypes: EventType[];
        locations: Location[];
      } | null = null;

      if (failedCritical.length > 0) {
          if (watchdogRef.current) clearTimeout(watchdogRef.current);
          const failedNames = failedCritical.map((r: any) => r.reason?.message || 'unknown');
          logger.warn(`[useMusicData] Direct Firestore critical batch failed for: ${failedNames.join(', ')}. Trying authenticated server recovery.`);

          try {
            serverCriticalData = await fetchServerCriticalBootstrap();
            if (generationRef.current !== currentGeneration) return;
            logger.warn('[useMusicData] Critical data recovered through authenticated server fallback.');
          } catch (fallbackError) {
            logger.warn('[useMusicData] Authenticated server recovery failed.', fallbackError);
            markStartupFailure('critical_data_failed');
            if (!hasUsableCache) {
              setLoading(false);
              setError('Falha ao carregar dados críticos.');
            }
            return; // fail closed: never replace an authorization failure with an empty dataset
          }
      }

      const getCriticalData = (name: 'songs' | 'scales' | 'bandScales' | 'fixedBandScales' | 'eventTypes' | 'locations') => {
         if (serverCriticalData) return serverCriticalData[name];
         const res = criticalResults.find((r: any) => r.status === 'fulfilled' && r.value.name === name) as PromiseFulfilledResult<any>;
         return res.value.data;
      };

      const songsData = getCriticalData('songs');
      const scalesData = getCriticalData('scales');
      // No extra request for legacy or unpinned scales. Pinned songs must never
      // silently fall back to a newer repertoire chart after a network error.
      const readerVersions = new Map<string, ReaderRevisionResponse | null>();
      const readerKey = (scaleId:string,songId:string)=>JSON.stringify([scaleId,songId]);
      const pinRequests=scalesData.flatMap((scale:Scale)=>scale.readerRevisionIds
        ? (scale.songIds||[]).filter(id=>Object.hasOwn(scale.readerRevisionIds!,id)).map(id=>({
            scaleId:scale.id,songId:id,revisionId:scale.readerRevisionIds![id]})) : []);
      const loadReaderPins=async()=>{
        if(!pinRequests.length)return;
        const chunks=Array.from({length:Math.ceil(pinRequests.length/16)},(_,i)=>pinRequests.slice(i*16,i*16+16));
        let token:string;
        try{token=await user.getIdToken();}catch{return;}
        for(let start=0;start<chunks.length;start+=4){
          if(generationRef.current!==currentGeneration)return;
          await Promise.all(chunks.slice(start,start+4).map(async items=>{
            const controller=new AbortController(),timeout=window.setTimeout(()=>controller.abort(),6500);
            try{
              const response=await fetch('/api/orgs/'+encodeURIComponent(orgId)+'/scale-reader-revisions',{
                method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
                cache:'no-store',body:JSON.stringify({items}),signal:controller.signal});
              if(!response.ok)return;
              const payload=await response.json();
              if(payload?.success!==true||payload.organizationId!==orgId||!Array.isArray(payload.revisions))return;
              for(const item of items){
                const resolved=payload.revisions.find((v:any)=>v.scaleId===item.scaleId&&v.songId===item.songId&&v.revisionId===item.revisionId);
                if(resolved)readerVersions.set(readerKey(item.scaleId,item.songId),resolved.version||null);
              }
            }catch{ /* Do not return a different revision when the server is unavailable. */ }
            finally{window.clearTimeout(timeout);}
          }));
        }
      };
      // Load in parallel with taxonomy and membership wave; don't hold the
      // first operational shell while historical chart bundles are fetched.
      const readerPinsReady=loadReaderPins();
      const projectReaderSong=(song:PopulatedSong,scale:Scale)=>{
        const key=readerKey(scale.id,song.id);
        const resolved=readerVersions.get(key);
        // Offline only: reuse an exact, unexpired cache lease. An explicit
        // null response (rights or integrity failure) never uses old content.
        if(!readerVersions.has(key)&&typeof navigator!=='undefined'&&navigator.onLine===false){
          const cached=cacheResult.data?.populatedScales?.find((item:PopulatedScale)=>item.id===scale.id)
            ?.songs?.find((item:PopulatedSong)=>item.id===song.id&&item.organizationId===orgId);
          if(cached&&cached.readerRevisionId&&cached.readerRevisionId===scale.readerRevisionIds?.[song.id]){
            const safe=sanitizeCachedReaderSong(cached);
            if(!safe.readerRevisionUnavailable)return projectScaleReaderSong(song,scale,{revisionId:safe.readerRevisionId!,
              content:safe,offlineAllowedUntil:safe.readerRevisionOfflineAllowedUntil});
          }
        }
        return projectScaleReaderSong(song,scale,resolved);
      };

      const bandScalesData = getCriticalData('bandScales');
      const fixedBandScalesData = getCriticalData('fixedBandScales');
      const eventTypesData = getCriticalData('eventTypes');
      const locationsData = getCriticalData('locations');
      const eventTypesById = firstByKey<EventType, string>(eventTypesData, item => item.id);
      const locationsById = firstByKey<Location, string>(locationsData, item => item.id);
      const initialTagsById = firstByKey<Tag, string>(latestTagsData, item => item.id);
      const initialEventNamesById = firstByKey<EventName, string | undefined>(latestEventNamesData, item => item.id);

      const populatedSongs = songsData.map((song: any): PopulatedSong => ({
        ...song,
        lastPlayed: song.lastPlayed || null,
        tags: (song.tagIds || []).map((id: string) => initialTagsById.get(id)).filter((t: any): t is Tag => !!t),
      }));

      let initialPopulatedBandScalesResult: PopulatedBandScale[] = [];
      let initialPopulatedScalesResult: PopulatedScale[] = [];

      if (!hasUsableCache) {
          // Build initial PopulatedBandScales without users/instruments
          initialPopulatedBandScalesResult = bandScalesData.map((bs: any): PopulatedBandScale | null => {
            const eventType = eventTypesById.get(bs.eventTypeId);
            const location = locationsById.get(bs.locationId);
            if (!eventType || !location) return null;
            
            return {
              ...bs,
              eventType,
              location,
              eventName: initialEventNamesById.get(bs.eventNameId),
              assignments: [], // Empty for now, will be filled in secondary wave
            };
          }).filter((ps: any): ps is PopulatedBandScale => !!ps);

          const initialBandsById = firstByKey<PopulatedBandScale, string | undefined>(initialPopulatedBandScalesResult, band => band.id);
          const initialSongsById = new Map<string, PopulatedSong>(populatedSongs.map((song: PopulatedSong) => [song.id, song]));
          initialPopulatedScalesResult = scalesData
            .map((scale: any): PopulatedScale | null => {
                const scaleSongs = (scale.songIds || []).map((id: string) => {
                  const s = initialSongsById.get(id);
                  if (!s) return null;
                  return projectReaderSong(s, scale);
                }).filter((s: any): s is PopulatedSong => !!s);
                const eventType = eventTypesById.get(scale.eventTypeId);
                const location = locationsById.get(scale.locationId);
                if (!eventType || !location) return null;
                
                return {
                    ...scale,
                    songs: scaleSongs,
                    eventType: eventType,
                    eventName: initialEventNamesById.get(scale.eventNameId),
                    location: location,
                    bandScale: initialBandsById.get(scale.bandScaleId)
                };
            })
            .filter((ps: any): ps is PopulatedScale => !!ps)
            .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
      }

      setSongs(populatedSongs);
      setScales(scalesData);
      setBandScales(bandScalesData);
      setFixedBandScales(fixedBandScalesData);
      setEventTypes(eventTypesData);
      setLocations(locationsData);
      
      if (!hasUsableCache) {
          setPopulatedScales(initialPopulatedScalesResult);
          setPopulatedBandScales(initialPopulatedBandScalesResult);
      }

      isOperationalRef.current = true;
      setLoading(false);
      setError(null); // Clear potential timeout error
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      markStartupMetric('first_operational_screen_ms');

      // Async background retention cleanup
      setTimeout(() => {
          scaleRetentionService.runRetentionCleanup(orgId).catch(e => {
             logger.warn('Initial retention cleanup encountered an error:', e);
          });
      }, 5000);

      // Secondary wave
      const secondaryResults = await secondaryBatch;

      if (generationRef.current !== currentGeneration) return;

      const failedSecondary = secondaryResults.filter(r => r.status === 'rejected');
      if (failedSecondary.length > 0) {
        // The member directory can succeed while browser Firestore taxonomy
        // reads fail. Recover the catalog through the same authenticated tenant.
        try {
          const recovered = await fetchServerCriticalBootstrap();
          if (generationRef.current !== currentGeneration) return;
          for (const [index, name] of ['roles', 'instruments'].entries()) {
            if (secondaryResults[index].status === 'rejected') {
              const data = recovered[name as 'roles' | 'instruments'];
              if (Array.isArray(data)) secondaryResults[index] = {
                status: 'fulfilled', value: { name, data }
              };
            }
          }
        } catch {
          // Keep the failed state visible; never turn a failed read into [].
        }
        if (secondaryResults.some(r => r.status === 'rejected')) {
          markStartupFailure('secondary_data_failed');
          return;
        }
      }

      const getSecondaryData = (name: string) => {
         const res = secondaryResults.find((r: any) => r.status === 'fulfilled' && r.value.name === name) as PromiseFulfilledResult<any>;
         return res.value.data;
      };

      const rolesData = getSecondaryData('roles');
      const instrumentsData = getSecondaryData('instruments');
      const allUsersData = getSecondaryData('users');

      const roleUserCounts = new Map<string, number>();
      allUsersData.forEach((u: any) => {
          if (u.roleId) {
              roleUserCounts.set(u.roleId, (roleUserCounts.get(u.roleId) || 0) + 1);
          }
      });

      const musicAppStandardRoles = ['Administrador', 'Líder', 'Ministro', 'Músico', 'Vocal', 'Visitante'];
      const otherAppsKeywords = ['mesa', 'cuidado', 'presença', 'presenca', 'primeiros passos'];

      const isMusicAppRole = (role: Role) => {
          const name = role.name.toLowerCase();
          const desc = (role.description || '').toLowerCase();
          const hasUsers = (roleUserCounts.get(role.id) || 0) > 0;
             
          if (musicAppStandardRoles.some(standard => role.name.includes(standard))) return true;
          if (hasUsers) return true;
          const isOtherApp = otherAppsKeywords.some(kw => name.includes(kw) || desc.includes(kw));
          if (isOtherApp) return false;
          return true;
      };

      const filteredRoles = rolesData.filter((role: any) => 
        role.organizationId === orgId && isMusicAppRole(role)
      );
      const uniqueRolesMap = new Map<string, Role>();
      filteredRoles.forEach((role: any) => {
          if (!uniqueRolesMap.has(role.id)) {
              uniqueRolesMap.set(role.id, role);
          }
      });

      const standardRoles: Omit<Role, 'id' | 'createdAt'>[] = [
        { organizationId: orgId, name: 'Dono', description: 'Acesso total.', permissions: { canManageUsers: true, canManageRoles: true, canManageRepertoire: true, canManageScales: true, canManageChords: true, canViewContent: true } },
        { organizationId: orgId, name: 'Administrador', description: 'Acesso total à plataforma e membros.', permissions: { canManageUsers: true, canManageRoles: true, canManageRepertoire: true, canManageScales: true, canManageChords: true, canViewContent: true } },
        { organizationId: orgId, name: 'Líder / Ministro', description: 'Pode gerenciar repertório e escalas.', permissions: { canManageUsers: false, canManageRoles: false, canManageRepertoire: true, canManageScales: true, canManageChords: true, canViewContent: true } },
        { organizationId: orgId, name: 'Músico / Vocal', description: 'Acesso ao repertório e escalas.', permissions: { canManageUsers: false, canManageRoles: false, canManageRepertoire: false, canManageScales: false, canManageChords: true, canViewContent: true } },
        { organizationId: orgId, name: 'Visitante', description: 'Apenas visualização do acervo.', permissions: { canManageUsers: false, canManageRoles: false, canManageRepertoire: false, canManageScales: false, canManageChords: false, canViewContent: true } },
      ];

      const missingStandardRoles = standardRoles.filter((dr, index) => {
          if (rolesData.some(role => role.id === standardRoleId(orgId, roleKeys[index]))) return false;
          let found = false;
          uniqueRolesMap.forEach(r => {
             const rName = r.name.toLowerCase();
             const dName = dr.name.toLowerCase();
             if (rName === dName || rName.includes('dono') && dName.includes('dono')) found = true;
             else if (rName.includes('admin') && dName.includes('admin')) found = true;
             else if ((rName.includes('líder') || rName.includes('ministro')) && dName.includes('líder')) found = true;
             else if ((rName.includes('músico') || rName.includes('vocal')) && dName.includes('músico')) found = true;
             else if (rName.includes('visitante') && dName.includes('visitante')) found = true;
          });
          return !found;
      });

      const allRolesArray = Array.from(uniqueRolesMap.values());
      setRoles(allRolesArray);
      
      const normalizedUsers = allUsersData.map((u: any) => ({
        ...u, roleId: resolveMemberMusicRoleId(u, allRolesArray)
      }));
      setAllUsers(normalizedUsers);
      setUsersStatus('ready');
      setInstruments(instrumentsData);

      // Keep the directory available while default roles are provisioned.
      // The member projection accepts only IDs returned by the repository.
      if (mayProvision && secondaryResults[0].status === 'fulfilled' && missingStandardRoles.length > 0) {
        void Promise.all(missingStandardRoles.map(async role => {
          try {
            const key = JSON.stringify([user.uid, orgId, roleKeys[standardRoles.indexOf(role)]]);
            let pending = provisioning.get(key);
            if (!pending) {
              pending = api.provisionDefaultRole(role, roleKeys[standardRoles.indexOf(role)]).finally(() => provisioning.delete(key));
              provisioning.set(key, pending);
            }
            return await pending ?? null;
          } catch {
            return null; // Members without role-management access can still use the directory.
          }
        })).then(createdRoles => {
          if (generationRef.current !== currentGeneration) return;
          const persistedRoles = createdRoles.filter(role => role !== null);
          if (persistedRoles.length === 0) return;
          const availableRoles = [...allRolesArray, ...persistedRoles];
          setRoles(availableRoles);
          setAllUsers(users => users.map(member => ({
            ...member,
            roleId: resolveMemberMusicRoleId(member, availableRoles),
          })));
        });
      }

      // Rebuild indexes after the secondary wave: progressive taxonomy may have changed.
      const finalTagsById = firstByKey<Tag, string>(latestTagsData, tag => tag.id);
      const finalEventNamesById = firstByKey<EventName, string | undefined>(latestEventNamesData, item => item.id);
      const usersById = firstByKey<UserProfile, string>(normalizedUsers, member => member.uid);
      const instrumentsById = firstByKey<Instrument, string>(instrumentsData, instrument => instrument.id);
      // Rebuild arrays with full data
      const secondaryPopulatedSongs = songsData.map((song: any): PopulatedSong => ({
        ...song,
        lastPlayed: song.lastPlayed || null,
        tags: (song.tagIds || []).map((id: string) => finalTagsById.get(id)).filter((tag: Tag | undefined): tag is Tag => !!tag),
      }));

      const finalPopulatedBandScalesResult = bandScalesData.map((bs: any): PopulatedBandScale | null => {
        const eventType = eventTypesById.get(bs.eventTypeId);
        const location = locationsById.get(bs.locationId);
        if (!eventType || !location) return null;
        
        const assignments = (bs.assignments || []).map((a: any) => {
            const user = usersById.get(a.userId);
            const instrument = instrumentsById.get(a.instrumentId);
            return (user && instrument) ? { user, instrument } : null;
        }).filter(Boolean) as { user: UserProfile, instrument: Instrument }[];

        return {
          ...bs,
          eventType,
          location,
          eventName: finalEventNamesById.get(bs.eventNameId),
          assignments,
        };
      }).filter((ps: any): ps is PopulatedBandScale => !!ps);

      await readerPinsReady;
      if(generationRef.current!==currentGeneration)return;
      const finalBandsById = firstByKey<PopulatedBandScale, string | undefined>(finalPopulatedBandScalesResult, band => band.id);
      const finalSongsById = new Map<string, PopulatedSong>(secondaryPopulatedSongs.map((song: PopulatedSong) => [song.id, song]));
      const finalPopulatedScalesResult = scalesData
        .map((scale: any): PopulatedScale | null => {
            const scaleSongs = (scale.songIds || []).map((id: string) => {
              const s = finalSongsById.get(id);
              if (!s) return null;
              return projectReaderSong(s, scale);
            }).filter((s: any): s is PopulatedSong => !!s);
            const eventType = eventTypesById.get(scale.eventTypeId);
            const location = locationsById.get(scale.locationId);
            if (!eventType || !location) return null;
            
            return {
                ...scale,
                songs: scaleSongs,
                eventType: eventType,
                eventName: finalEventNamesById.get(scale.eventNameId),
                location: location,
                bandScale: finalBandsById.get(scale.bandScaleId)
            };
        })
        .filter((ps: any): ps is PopulatedScale => !!ps)
        .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());

      setPopulatedBandScales(finalPopulatedBandScalesResult);
      setPopulatedScales(finalPopulatedScalesResult);

      markStartupMetric('initial_data_completed_ms');
      // Cache only after both progressive requests settle, so a successful
      // late enrichment is persisted and a failed refresh retains cached
      // taxonomy instead of fabricating empty replacement data.
      await Promise.allSettled([eventNamesPromise, tagsPromise]);
      if (generationRef.current !== currentGeneration) return;

      const cachedTagsById = firstByKey<Tag, string>(latestTagsData, tag => tag.id);
      const cachedEventNamesById = firstByKey<EventName, string | undefined>(latestEventNamesData, item => item.id);
      const cachedSongs = songsData.map((song: any): PopulatedSong => ({
        ...song,
        lastPlayed: song.lastPlayed || null,
        tags: (song.tagIds || []).map((id: string) => cachedTagsById.get(id)).filter((tag: Tag | undefined): tag is Tag => !!tag),
      }));
      const cachedPopulatedBandScales = finalPopulatedBandScalesResult.map(scale => ({
        ...scale,
        eventName: cachedEventNamesById.get(scale.eventNameId),
      }));
      const cachedBandsById = firstByKey<PopulatedBandScale, string | undefined>(cachedPopulatedBandScales, band => band.id);
      const cachedPopulatedScales = finalPopulatedScalesResult.map(scale => ({
        ...scale,
        eventName: cachedEventNamesById.get(scale.eventNameId),
        songs: scale.songs.map(song => ({
          ...sanitizeCachedReaderSong(song),
          tags: (song.tagIds || []).map(id => cachedTagsById.get(id)).filter((tag): tag is Tag => !!tag),
        })),
        bandScale: scale.bandScale
          ? cachedBandsById.get(scale.bandScale?.id)
          : undefined,
      }));
      // A no-card trial must not create reusable client-side music snapshots.
      if (!isHubInternalTrial) writeMusicDataCache(localStorage, uid, orgId, {
        songs: cachedSongs,
        scales: scalesData,
        bandScales: bandScalesData,
        eventTypes: eventTypesData,
        locations: locationsData,
        eventNames: latestEventNamesData,
        tags: latestTagsData,
        roles: allRolesArray,
        instruments: instrumentsData,
        allUsers: normalizedUsers,
        fixedBandScales: fixedBandScalesData,
        populatedScales: cachedPopulatedScales,
        populatedBandScales: cachedPopulatedBandScales,
      });

    } catch (err) {
      if (generationRef.current !== currentGeneration) return;
      if (!isOperationalRef.current) {
        setError('Failed to fetch data from Firestore.');
        setLoading(false);
      }
      logger.warn('Failed to fetch data from Firestore.', err);
    }
  }, [user, effectiveOrganizationId, api, clearData, isHubInternalTrial, mayProvision]);

  useEffect(() => {
    if (user && effectiveOrganizationId) {
      fetchData();
    } else {
      generationRef.current++;
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      activeContextKeyRef.current = null;
      isOperationalRef.current = false;
      clearData();
      setUsersStatus('idle');
      setLoading(false);
    }
    return () => {
       generationRef.current++; // invalidate current generation
       if (watchdogRef.current) clearTimeout(watchdogRef.current);
    }
  }, [user, effectiveOrganizationId, fetchData, clearData]);
  
  const refreshDataWithUser = useCallback(async () => {
    if (user && effectiveOrganizationId) {
        await fetchData();
    }
  }, [user, effectiveOrganizationId, fetchData]);

  return useMemo(() => ({
    songs,
    scales,
    populatedScales,
    bandScales,
    populatedBandScales,
    eventTypes,
    locations,
    eventNames,
    tags,
    roles,
    instruments,
    allUsers,
    usersStatus,
    fixedBandScales,
    loading,
    error,
    refreshData: refreshDataWithUser,
  }), [
    songs, scales, populatedScales, bandScales, populatedBandScales,
    eventTypes, locations, eventNames, tags, roles, instruments,
    allUsers, usersStatus, fixedBandScales, loading, error, refreshDataWithUser
  ]);
};
