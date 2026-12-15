export type StandardRole = 'owner' | 'admin' | 'leader' | 'musician' | 'member' | 'visitor';
export const standardRoleId = (org: string, key: StandardRole) => 'musicscale-' + key + '-' + org;
