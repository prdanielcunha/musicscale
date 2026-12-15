// Loaded by Vite in the browser, only from the emulator restoration tests.
import { disableNetwork, waitForPendingWrites } from 'firebase/firestore';
import { db } from '../../../services/firebase';

export async function pauseEmulator() {
  if (import.meta.env.VITE_E2E_MODE !== 'true' ||
      db.app.options.projectId !== 'demo-musicscale') {
    throw new Error('Local demo Firestore required');
  }
  // Close long polls before WebKit tears down the document. Keep the same
  // tab and checkpoint. Reload starts a new client with networking enabled.
  await waitForPendingWrites(db);
  await disableNetwork(db);
}
