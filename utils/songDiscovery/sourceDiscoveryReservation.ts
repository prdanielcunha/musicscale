import { createHash } from 'node:crypto';

// One reservation per tenant-owned source, shared across Functions and Cloud Run.
// No musical content or user identity is copied into this server-only record.
export const SOURCE_DISCOVERY_RESERVATIONS = 'globalLibraryDiscoverySources';
export function sourceDiscoveryReservationId(organizationId: string, songId: string): string {
  return createHash('sha256').update(JSON.stringify([organizationId, songId])).digest('hex');
}
export function sourceDiscoveryReservation(organizationId: string, songId: string, candidateId: string, occurrenceId: string) {
  return { organizationId, songId, candidateId, occurrenceId, schemaVersion: 1, createdAt: Date.now() };
}
export function validSourceDiscoveryReservation(data: any, organizationId: string, songId: string): boolean {
  const validId = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 512 && !v.includes('/') && v !== '.' && v !== '..';
  return data?.organizationId === organizationId && data?.songId === songId && data.schemaVersion === 1 &&
    validId(data.candidateId) && validId(data.occurrenceId);
}
