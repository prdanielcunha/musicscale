import { auth } from './firebase';

const operations = ['toast_success', 'empty_state_viewed', 'empty_state_action'] as const;
type Operation = typeof operations[number];

class OperationTelemetry {
  private recent: Operation[] = [];
  private pending = new Set<Operation>();
  private owner: typeof auth.currentUser = null;

  private resetIfChanged() {
    if (this.owner === auth.currentUser) return;
    this.owner = auth.currentUser;
    this.recent = [];
    this.pending = new Set();
  }

  summary() {
    this.resetIfChanged();
    return Object.fromEntries(operations.map(key => [key, this.recent.filter(value => value === key).length]));
  }

  track(operation: Operation) {
    this.resetIfChanged();
    const user = this.owner;
    if (!user || !operations.includes(operation)) return;
    this.recent = [...this.recent.slice(-49), operation];
    const pending = this.pending;
    if (pending.has(operation)) return;
    pending.add(operation);
    window.setTimeout(async () => {
      try {
        if (auth.currentUser !== user || pending !== this.pending) return;
        const token = await user.getIdToken();
        if (auth.currentUser !== user || pending !== this.pending) return;
        await fetch('/api/telemetry/emotion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ event: { type: 'operation', context: operation } }),
        });
      } catch {
        // Diagnostics must never interrupt the reader.
      } finally {
        pending.delete(operation);
      }
    }, 2000);
  }
}

export const emotionTracker = new OperationTelemetry();
