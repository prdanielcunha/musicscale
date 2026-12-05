import React, { useState, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useApi } from '../../contexts/ApiContext';
import { useToast } from '../../contexts/ToastContext';
import { db } from '../../services/firebase';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { EventAssignment, EventAssignmentResponse } from '../../types';
import Button from '../common/Button';
import Spinner from '../common/Spinner';
import Modal from '../common/Modal';
import { useFeatureFlag } from '../../hooks/useFeatureFlag';
import { CheckCircle2, HelpCircle, XCircle, RefreshCw } from 'lucide-react';
import { isMusicScaleResponseDeadlinePassed } from '../../utils/responseDeadline';

interface AssignmentResponseActionsProps {
  musicScaleId: string;
  assignments: EventAssignment[]; // Only the assignments for the current user
  eventStart?: Date; // Used to enforce the T-5 minute response cutoff
  compact?: boolean;
}

const AssignmentResponseActions: React.FC<AssignmentResponseActionsProps> = ({
  musicScaleId,
  assignments,
  eventStart,
  compact = false
}) => {
  const { user, effectiveOrganizationId } = useAuth();
  const api = useApi();
  const { toast } = useToast();
  const { t, i18n } = useTranslation();

  const [responses, setResponses] = useState<EventAssignmentResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [submittingStatus, setSubmittingStatus] = useState<string | null>(null);

  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');

  const [isChanging, setIsChanging] = useState(false);
  const isEnabled = useFeatureFlag('musicscale.scaleResponsesV1');

  // Real-time listener for this user's responses on the current scale.
  useEffect(() => {
    if (!user || !isEnabled) {
       setResponses([]);
       setLoading(false);
       return;
    }

    setLoading(true);
    const responsesRef = collection(db, 'scales', musicScaleId, 'responses');
    const q = query(responsesRef, where('userId', '==', user.uid));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched: EventAssignmentResponse[] = [];
      snapshot.forEach(doc => {
        fetched.push(doc.data() as EventAssignmentResponse);
      });

      // Response history is intentionally retained for audit. The UI must only
      // derive its current state from active responses, and in the unlikely case
      // of duplicate active records it must prefer the highest response revision.
      const currentResponses = fetched
        .filter(response => response.active !== false)
        .sort((a, b) => (b.responseRevision || 0) - (a.responseRevision || 0));

      const incomingHighestRevision = fetched.reduce(
        (highest, response) => Math.max(highest, response.responseRevision || 0),
        0
      );

      // A successful command response may reach the UI before a delayed/cached
      // Firestore snapshot. Never let an older snapshot put the member back into
      // "pending" after the server already acknowledged a newer revision.
      setResponses(current => {
        const localHighestRevision = current.reduce(
          (highest, response) => Math.max(highest, response.responseRevision || 0),
          0
        );

        return localHighestRevision > incomingHighestRevision
          ? current
          : currentResponses;
      });
      setLoading(false);
    }, (error) => {
      console.error("Error listening to responses:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [musicScaleId, user?.uid, isEnabled]);

  const currentResponse = responses[0] || null;
  const currentStatus = currentResponse?.status || 'pending';

  // Effect to reset isChanging when status updates from server
  useEffect(() => {
     setIsChanging(false);
  }, [currentStatus]);

  if (!isEnabled) return null;
  if (loading) return <div className="flex justify-center p-4"><Spinner className="w-5 h-5 text-slate-500" /></div>;

  // Since user responds once for all their assignments in this scale, they should all have the same status
  const currentReason = currentResponse?.reason || '';

  const hasResponseDeadlinePassed = isMusicScaleResponseDeadlinePassed(eventStart);

  const handleRespond = async (status: 'accepted' | 'maybe' | 'declined', reason: string | null = null) => {
    if (submittingStatus || hasResponseDeadlinePassed || !api) return;

    setSubmittingStatus(status);
    const idempotencyKey = crypto.randomUUID();

    try {
      const result = await api.musicScaleResponses.respondOwn(
        musicScaleId,
        { status, reason },
        idempotencyKey
      );

      // The command response is authoritative: the transaction has committed.
      // Reflect that acknowledged revision immediately instead of forcing the
      // member to wait for a Firestore listener round-trip (or reload the page).
      const acknowledgedAt = new Date().toISOString();
      const acknowledgedStatus = (result?.status || status) as EventAssignmentResponse['status'];
      const acknowledgedReason = result?.reason ?? reason ?? null;
      const acknowledgedRevision = typeof result?.responseRevision === 'number'
        ? result.responseRevision
        : null;
      const updatedAssignmentIds = new Set<string>(
        Array.isArray(result?.updatedAssignmentIds) && result.updatedAssignmentIds.length > 0
          ? result.updatedAssignmentIds
          : assignments.map(assignment => assignment.eventAssignmentId)
      );

      setResponses(current => {
        const currentByAssignmentId = new Map<string, EventAssignmentResponse>(
          current.map(response => [response.eventAssignmentId, response] as const)
        );

        const acknowledgedResponses = assignments
          .filter(assignment => updatedAssignmentIds.has(assignment.eventAssignmentId))
          .map((assignment): EventAssignmentResponse => {
            const previous = currentByAssignmentId.get(assignment.eventAssignmentId);
            const responseRevision = acknowledgedRevision
              ?? ((previous?.responseRevision || 0) + 1);

            return {
              organizationId: previous?.organizationId || effectiveOrganizationId || '',
              musicScaleId,
              eventAssignmentId: assignment.eventAssignmentId,
              userId: user?.uid || assignment.userId,
              functionId: assignment.functionId,
              functionName: assignment.functionName,
              status: acknowledgedStatus,
              reason: acknowledgedReason,
              respondedAt: acknowledgedAt,
              respondedBy: user?.uid || assignment.userId,
              active: true,
              assignmentRevision: assignment.assignmentRevision || previous?.assignmentRevision || 1,
              respondedAgainstRevision: assignment.assignmentRevision || previous?.assignmentRevision || 1,
              responseRevision,
              createdAt: previous?.createdAt || acknowledgedAt,
              updatedAt: acknowledgedAt,
              override: previous?.override || null,
            };
          });

        const acknowledgedIds = new Set(
          acknowledgedResponses.map(response => response.eventAssignmentId)
        );

        return [
          ...acknowledgedResponses,
          ...current.filter(response => !acknowledgedIds.has(response.eventAssignmentId)),
        ].sort((a, b) => (b.responseRevision || 0) - (a.responseRevision || 0));
      });

      // Toast message
      if (status === 'accepted') {
        toast({ title: t('responses.acceptedSuccess', 'Presença confirmada') });
      } else if (status === 'maybe') {
        toast({ title: t('responses.maybeSuccess', 'Resposta atualizada') });
      } else if (status === 'declined') {
        toast({ title: t('responses.declinedSuccess', 'Indisponibilidade informada ao líder') });
      }

      if (status === 'declined') {
        setIsDeclineModalOpen(false);
      }
    } catch (error: any) {
      let description = error.messageKey
        ? t(error.messageKey, error.message)
        : t('scaleResponses.errors.generic', 'Não foi possível registrar sua resposta. Tente novamente.');

      if (error.correlationId) {
         description += `\n\n${t('common.code', 'Código:')} ${error.correlationId}`;
      }

      toast({
        title: t('common.error', 'Erro'),
        description,
        type: "error"
      });
    } finally {
      setSubmittingStatus(null);
    }
  };

  const functionNames = Array.from(new Set(assignments.map(a => a.functionName).filter(Boolean))) as string[];
  const formatter = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' });
  const functionText = functionNames.length > 0
    ? formatter.format(functionNames)
    : t('responses.yourFunction', 'sua função');

  const renderButtons = (showOnlyChange = false) => {
    if (hasResponseDeadlinePassed) {
      return (
        <p className="text-xs text-slate-500 mt-3 bg-slate-900/50 p-3 rounded-lg border border-slate-800/50">
          {t('responses.responseDeadlineWarning', 'As confirmações encerram 5 minutos antes do evento.')}
        </p>
      );
    }

    if (showOnlyChange) {
      return (
        <button
           type="button" onClick={() => setIsChanging(true)}
           disabled={submittingStatus !== null}
           data-testid="change-response"
           className="inline-flex items-center justify-center gap-2 min-h-11 px-4 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 bg-white/5 hover:bg-white/10 text-white rounded-xl border border-white/10 mt-1"
        >
           <RefreshCw className="w-4 h-4 text-slate-400" />
           {t('responses.changeResponse', 'Alterar resposta')}
        </button>
      );
    }

    return (
      <div className="flex flex-col gap-2 mt-3">
        <button
          type="button" aria-pressed={currentStatus === 'accepted'} aria-busy={submittingStatus === 'accepted'}
          onClick={() => handleRespond('accepted')}
          disabled={submittingStatus !== null}
          data-testid="response-accepted"
          className={`flex items-center justify-center gap-2 h-[46px] px-4 text-sm font-semibold rounded-xl transition-all duration-300 ease-out ${
            currentStatus === 'accepted'
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
              : 'bg-slate-50 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          {submittingStatus === 'accepted' ? <Spinner className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{t('responses.actionConfirm', 'Confirmo')}</span>
        </button>

        <button
          type="button" aria-pressed={currentStatus === 'maybe'} aria-busy={submittingStatus === 'maybe'}
          onClick={() => handleRespond('maybe')}
          disabled={submittingStatus !== null}
          data-testid="response-maybe"
          className={`flex items-center justify-center gap-2 h-[46px] px-4 text-sm font-semibold rounded-xl transition-all duration-300 ease-out ${
            currentStatus === 'maybe'
              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
              : 'bg-slate-50 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          {submittingStatus === 'maybe' ? <Spinner className="w-4 h-4" /> : <HelpCircle className="w-4 h-4" />}
          <span>{t('responses.actionMaybe', 'Ainda não sei')}</span>
        </button>

        <button
          type="button" aria-pressed={currentStatus === 'declined'} aria-busy={submittingStatus === 'declined'}
          onClick={() => setIsDeclineModalOpen(true)}
          disabled={submittingStatus !== null}
          data-testid="response-declined"
          className={`flex items-center justify-center gap-2 h-[46px] px-4 text-sm font-semibold rounded-xl transition-all duration-300 ease-out ${
            currentStatus === 'declined'
              ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
              : 'bg-slate-50 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          {submittingStatus === 'declined' ? <Spinner className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
          <span>{t('responses.actionDecline', 'Não poderei')}</span>
        </button>
      </div>
    );
  };

  const renderChangeButtons = () => {
      if (hasResponseDeadlinePassed) {
        return (
          <p className="text-xs text-slate-500 mt-4 bg-slate-900/50 p-3 rounded-lg border border-slate-800/50">
            {t('responses.responseDeadlineWarning', 'As confirmações encerram 5 minutos antes do evento.')}
          </p>
        );
      }

      if (isChanging) {
          return renderButtons();
      }

      return (
          <div className="flex flex-col gap-2 pt-2 mt-2">
            {currentStatus === 'declined' && (
               <button
                 onClick={() => handleRespond('accepted')}
                 disabled={submittingStatus !== null}
                 className="inline-flex items-center justify-center gap-2 min-h-11 px-4 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-xl"
               >
                 {submittingStatus === 'accepted' ? <Spinner className="w-4 h-4" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                 {t('responses.nowICan', 'Agora posso participar')}
               </button>
            )}
            <button
               onClick={() => setIsChanging(true)}
               disabled={submittingStatus !== null}
               data-testid="change-response"
               className="inline-flex items-center justify-center gap-2 min-h-11 px-4 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 bg-slate-50 dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 rounded-xl"
            >
               <RefreshCw className="w-4 h-4 text-slate-400" />
               {t('responses.changeResponse', 'Alterar resposta')}
            </button>
          </div>
      );
  }

  return (
    <div className={`relative transition-all duration-300 ${
      currentStatus === 'accepted'
        ? 'text-emerald-500'
        : currentStatus === 'declined'
          ? 'text-red-500'
          : currentStatus === 'maybe'
            ? 'text-amber-500'
            : 'text-slate-300'
    } pt-1`}>

      {currentStatus === 'pending' && (
        <div className="flex flex-col">
          <div className="flex items-center gap-3">
             <div>
                <h4 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">{t('responses.titlePending', 'Sua presença')}</h4>
             </div>
          </div>
          {renderButtons()}
        </div>
      )}

      {currentStatus === 'accepted' && (
        <div className="flex flex-col">
          <div className="flex items-center gap-3">
             <div className="w-6 h-6 rounded-full bg-emerald-500/10 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-500">
                <CheckCircle2 className="w-3.5 h-3.5" />
             </div>
             <div>
                <h4 className="font-medium text-slate-800 dark:text-slate-200">{t('responses.titleAccepted', 'Presença confirmada')}</h4>
             </div>
          </div>
          {renderChangeButtons()}
        </div>
      )}

      {currentStatus === 'maybe' && (
        <div className="flex flex-col">
          <div className="flex items-center gap-3">
             <div className="w-6 h-6 rounded-full bg-amber-500/10 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-500">
                <HelpCircle className="w-3.5 h-3.5" />
             </div>
             <div>
                <h4 className="font-medium text-slate-800 dark:text-slate-200">{t('responses.titleMaybe', 'Ainda não confirmada')}</h4>
             </div>
          </div>
          {renderChangeButtons()}
        </div>
      )}

      {currentStatus === 'declined' && (
        <div className="flex flex-col">
          <div className="flex items-center gap-3">
             <div className="w-6 h-6 rounded-full bg-red-500/10 flex items-center justify-center shrink-0 text-red-600 dark:text-red-500">
                <XCircle className="w-3.5 h-3.5" />
             </div>
             <div>
                <h4 className="font-medium text-slate-900 dark:text-white">{t('responses.titleDeclined', 'Você informou que não poderá participar')}</h4>
             </div>
          </div>
          {renderChangeButtons()}
        </div>
      )}

      <Modal
        isOpen={isDeclineModalOpen}
        onClose={() => {
            setIsDeclineModalOpen(false);
            setDeclineReason('');
        }}
        title={t('responses.declineModalTitle', 'Você não poderá participar?')}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            {t('responses.declineModalDesc', 'Você pode informar um motivo para ajudar o líder a reorganizar a equipe. O preenchimento é opcional.')}
          </p>
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-400">
              {t('responses.optionalReason', 'Motivo opcional')}
            </label>
            <textarea
              data-testid="response-reason"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value.substring(0, 300))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-3 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              rows={3}
              maxLength={300}
            />
            <div className="flex justify-end text-xs text-slate-500">
              {declineReason.length}/300
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-6">
            <Button variant="outline" onClick={() => setIsDeclineModalOpen(false)}>
              {t('common.back', 'Voltar')}
            </Button>
            <Button
               variant="destructive"
               data-testid="submit-response"
               disabled={submittingStatus !== null}
               onClick={() => handleRespond('declined', declineReason)}
            >
              {submittingStatus === 'declined' && <Spinner className="w-4 h-4 mr-2" />}
              {t('responses.confirmDecline', 'Confirmar indisponibilidade')}
            </Button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default AssignmentResponseActions;