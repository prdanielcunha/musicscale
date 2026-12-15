import React, { useEffect, useRef, useState } from 'react';
import { isPerformanceRecoveryStateForContext } from '../../utils/performanceRecovery';
import { getPerformanceState, clearPerformanceState } from '../../services/offline/database';
import { useAuth } from '../../contexts/AuthContext';
import { useMusic } from '../../contexts/MusicDataContext';
import { useModals } from '../../contexts/ModalContext';

export const PerformanceRecovery: React.FC = () => {
    const { loading: authLoading, user, effectiveOrganizationId, isSupportMode } = useAuth();
    const { populatedScales, songs, loading: musicLoading } = useMusic();
    const { openSongDetail } = useModals();
    
    const [recoveryState, setRecoveryState] = useState<any>(null);
    const hasRecovered = useRef(false);

    useEffect(() => {
        setRecoveryState(null);
        hasRecovered.current = false;
        if (!user?.uid || !effectiveOrganizationId || isSupportMode) return;
        let isMounted = true;
        const fetchState = async () => {
            try {
                const state = await getPerformanceState();
                if (!isMounted) return;

                if (!state?.songId || state.userId !== user.uid || state.organizationId !== effectiveOrganizationId) {
                    return;
                }

                if (Date.now() - state.timestamp > 2 * 60 * 60 * 1000) {
                    await clearPerformanceState();
                    return;
                }

                setRecoveryState(state);
            } catch (e) {
                console.error("Failed to fetch performance state:", e);
            }
        };

        fetchState();

        return () => {
            isMounted = false;
        };
    }, [user?.uid, effectiveOrganizationId, isSupportMode]);

    useEffect(() => {
        if (!recoveryState || authLoading || musicLoading || hasRecovered.current) {
            return;
        }

        if (!user?.uid || !effectiveOrganizationId || isSupportMode ||
            !isPerformanceRecoveryStateForContext(recoveryState, {
                userId: user.uid, organizationId: effectiveOrganizationId,
                songId: recoveryState.songId, scaleId: recoveryState.scaleId,
            })) return;

        const executeRecovery = async () => {
            try {
                const songToRecover = songs.find(s => s.id === recoveryState.songId);
                if (!songToRecover || songToRecover.organizationId !== effectiveOrganizationId) {
                    return;
                }

                let scaleContext = null;
                if (recoveryState.scaleId && populatedScales) {
                    const scale = populatedScales.find(s => s.id === recoveryState.scaleId && 'organizationId' in s && s.organizationId === effectiveOrganizationId);
                    if (scale) {
                        const index = scale.songs.findIndex(s => s.id === songToRecover.id);
                        if (index !== -1) {
                            scaleContext = {
                                scaleId: scale.id,
                                songs: scale.songs,
                                currentIndex: index
                            };
                        }
                    }
                }

                if (recoveryState.scaleId && !scaleContext) return;
                hasRecovered.current = true;
                openSongDetail(songToRecover, false, scaleContext, true);

                const timerId = setTimeout(() => {
                    window.dispatchEvent(new Event('musicscale:restored'));
                }, 500);
                
                return () => clearTimeout(timerId);
            } catch (e) {
                console.error("Failed to execute performance recovery:", e);
            }
        };

        const cleanup = executeRecovery();
        return () => {
            cleanup.then(fn => fn && fn());
        };
    }, [recoveryState, authLoading, musicLoading, songs, populatedScales, openSongDetail, user?.uid, effectiveOrganizationId, isSupportMode]);

    return null;
};
