import { useEffect, useRef, useState, type Key } from 'react';
import { ListMusic, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Button from '../common/Button';
import { accessLiveInsertionPolicy, LiveScaleInsertApiError } from '../../services/liveScaleInsertApi';

type State = { status: 'loading' | 'denied' | 'error' } | { status: 'ready'; enabled: boolean };
export default function LiveInsertPolicyPanel({ organizationId, actorUid }: {
  key?: Key;
  organizationId: string; actorUid: string;
}) {
  const { t } = useTranslation();
  const tr = (key: string) => t('premiumV2.liveInsertPolicy.' + key);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'saved' | 'saveError' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    operation.current = controller;
    setState({ status: 'loading' });
    setBusy(false);
    setMessage(null);
    void accessLiveInsertionPolicy({ organizationId, actorUid, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setState({ status: 'ready', enabled: result.allowAssignedMusicians });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ status: error instanceof LiveScaleInsertApiError && error.status === 403 ? 'denied' : 'error' });
    });
    return () => { operation.current?.abort(); controller.abort(); };
  }, [organizationId, actorUid, attempt]);

  const save = async (enabled: boolean) => {
    if (busy || state.status !== 'ready' || operation.current?.signal.aborted) return;
    const controller = new AbortController();
    operation.current?.abort();
    operation.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      const result = await accessLiveInsertionPolicy({ organizationId, actorUid, allowAssignedMusicians: enabled, signal: controller.signal });
      if (controller.signal.aborted) return;
      setState({ status: 'ready', enabled: result.allowAssignedMusicians });
      setMessage('saved');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof LiveScaleInsertApiError && error.status === 403) setState({ status: 'denied' });
      else setMessage('saveError');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  if (state.status === 'denied') return null;
  return (
    <section aria-label={tr('title')} className="rounded-[24px] border border-white/[0.08] bg-white/[0.035] p-4 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-violet-400/10 text-violet-200"><ListMusic size={21} aria-hidden="true" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{tr('title')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{tr('description')}</p>
          <div className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            <ShieldCheck size={16} className="shrink-0 text-violet-400" aria-hidden="true" />{tr('scope')}
          </div>
        </div>
      </div>
      <div className="mt-4 border-t border-white/10 pt-4">
        {state.status === 'loading' && <p role="status" className="text-sm text-slate-500">{tr('loading')}</p>}
        {state.status === 'error' && <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-amber-400">{tr('loadError')}</p>
          <Button type="button" variant="secondary" onClick={() => setAttempt(value => value + 1)}>{tr('retry')}</Button>
        </div>}
        {state.status === 'ready' && <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{tr(state.enabled ? 'enabled' : 'disabled')}</span>
            <Button type="button" variant={state.enabled ? 'secondary' : 'primary'} disabled={busy}
              onClick={() => void save(!state.enabled)}>{busy ? tr('saving') : tr(state.enabled ? 'disable' : 'enable')}</Button>
          </div>
          {message && <p role={message === 'saveError' ? 'alert' : 'status'} className="mt-2 text-xs text-slate-500 dark:text-slate-300">{tr(message)}</p>}
        </>}
      </div>
    </section>
  );
}
