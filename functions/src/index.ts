import { queueLocalSongRevision } from './localSongRevisionQueue.js';
import { initializeApp, getApps } from 'firebase-admin/app';

if (getApps().length === 0) {
  initializeApp();
}

import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import { getFirestore } from 'firebase-admin/firestore';
import { ingestNewLocalSong } from './globalSongIngestion.js';
import { processLocalSongWritten } from './processor.js'; 
import { processGlobalSongContentMetricsWritten } from './globalSongMetricsProcessor.js';

export * from './notifications.js';

export const onLocalSongWritten = onDocumentWritten(
  {
    document: 'songs/{songId}',
    retry: true,        
    memory: '256MiB',
    maxInstances: 10,
    concurrency: 1      
  },
  async (event) => {
    const change = event.data;
    if (!change) {
      logger.info('No data associated with the event', { eventId: event.id });
      return;
    }

    const songId = event.params.songId;
    const songData = change.after.exists ? change.after.data() : null;
    
    const previous = change.before.exists ? change.before.data() : null;
    const organizationId = songData?.organizationId || previous?.organizationId;

    if (!organizationId) {
      logger.info('Ignored: Song has no organizationId context', { songId });
      return;
    }
    
    try {
      if (previous) {
        const revisionOutcome = await queueLocalSongRevision(songId, organizationId, previous, songData ?? null);
        logger.info('Local revision evaluated', { songId, organizationId, revisionOutcome });
      }
      if (!songData) return;
      await processLocalSongWritten(change.after, songId, organizationId);
      // Server-side processing is mandatory for songs created in ANY organization.
      // Never rely on the browser remaining online after the local save.
      if (!change.before.exists && songData.sourceType !== 'medley') {
        const result = await ingestNewLocalSong(songId, organizationId, songData, getFirestore());
        logger.info('Global library creation processed', { songId, organizationId, result });
      }
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : "Unknown error";
      logger.error('Error processing song write', {
        error: errMsg,
        songId,
        organizationId
      });
      throw error; 
    }
  }
);

export const onGlobalSongWritten = onDocumentWritten(
  {
    document: 'globalSongs/{songId}',
    retry: true,
    memory: '256MiB',
    maxInstances: 10,
    concurrency: 1
  },
  async (event) => {
    const change = event.data;
    if (!change) return;

    await processGlobalSongContentMetricsWritten(
      change.after.exists ? change.after : undefined
    );
  }
);
