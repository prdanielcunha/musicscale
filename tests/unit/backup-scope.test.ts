import { expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { backupCollections } from '../../utils/backupScope';
import { APP_VERSION } from '../../lib/appRelease';
import { createFullBackup } from '../../services/backupService';

vi.mock('../../services/firebase', () => ({ auth: { currentUser: { uid: 'fake' } }, db: {} }));
vi.mock('../../services/firestoreService', () => ({ getUserProfileData: async () => ({ organizationId: 'org' }) }));
vi.mock('../../lib/firestore-utils', () => ({ createOrgQuery: (name: string) => name }));
vi.mock('firebase/firestore', () => ({
  getDocs: async (name: string) => ({ docs: [{ id: name, data: () => ({ id: 'stale', organizationId: 'org' }) }] }),
}));

it('exports only the selected collections with canonical IDs and versions', async () => {
  const download = vi.fn((_blob: Blob | MediaSource) => 'blob:fixture');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  class DownloadURL extends URL {
    static createObjectURL = download;
    static revokeObjectURL = vi.fn();
  }
  vi.stubGlobal('URL', DownloadURL);
  try {
    await createFullBackup({ scope: { uid: "fake", organizationId: "org", active: true }, collectionsToBackup: ['scales', 'bandScales'], isGlobal: false });
    const reader = new FileReader();
    const done = new Promise(resolve => { reader.onload = resolve; });
    reader.readAsText(download.mock.calls[0][0] as Blob);
    await done;
    const result = JSON.parse(String(reader.result));
    expect(result.metadata).toMatchObject({ appVersion: APP_VERSION, version: '1.2', totalCollections: 2 });
    expect(result.collections).toEqual({
      scales: [{ id: 'scales', organizationId: 'org' }],
      bandScales: [{ id: 'bandScales', organizationId: 'org' }],
    });
  } finally {
    click.mockRestore();
    vi.unstubAllGlobals();
  }
});

it.each(['pt', 'en', 'es'])('translates every option and count in %s', async lng => {
  const translation = (await import(`../../locales/${lng}.json`)).default;
  const i18n = i18next.createInstance();
  await i18n.init({ lng, resources: { [lng]: { translation } } });
  for (const key of [...backupCollections, 'scope', 'privacy']) expect(i18n.exists('backupScope.' + key)).toBe(true);
  for (const count of [0, 1, 2, 7]) {
    const suffix = new Intl.PluralRules(lng).select(count);
    expect(i18n.t('notifications.unreadCountMsg', { count })).toBe(translation.notifications['unreadCountMsg_' + suffix].replace('{{count}}', String(count)));
    expect(i18n.t('common.close')).toBe(translation.common.close);
    expect(i18n.t('notifications.scaleDetail.close')).toBe(translation.notifications.scaleDetail.close);
    expect(i18n.t('backupScope.selected', { count })).toBe(translation.backupScope['selected_' + suffix].replace('{{count}}', String(count)));
  }
});
