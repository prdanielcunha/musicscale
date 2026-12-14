export const backupCollections: readonly string[] = [
  'songs',
  'chords',
  'lyrics',
  'users',
  'roles',
  'scales',
  'bandScales',
  'fixedBandScales',
  'suggestions',
  'eventTypes',
  'locations',
  'eventNames',
  'tags',
  'instruments',
];

export interface BackupData {
  metadata: {
    version: string;
    exportDate: string;
    appVersion: string;
    totalCollections: number;
    organizationId?: string | null; // Allow null for global backups
    isGlobal?: boolean;
  };
  collections: {
    [key: string]: any[];
  };
}
