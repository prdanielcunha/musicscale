import { logger } from './lib/logger';

import React, { useEffect, useState, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MusicDataProvider } from './contexts/MusicDataContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ApiProvider } from './contexts/ApiContext';
import { ModalProvider } from './contexts/ModalContext';
import { SuggestionProvider } from './contexts/SuggestionContext';
import { NotificationProvider } from './contexts/NotificationContext';
import Sidebar from './components/layout/Sidebar';
import MobileSidebarDrawer, { MobileSidebarDrawerHandle } from './components/layout/MobileSidebarDrawer';
import Header from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import Spinner from './components/common/Spinner';
import RouteWorkspaceSkeleton from './components/common/RouteWorkspaceSkeleton';
import ProtectedRoute from './components/auth/ProtectedRoute';
import GlobalCurationProtectedRoute from './components/auth/GlobalCurationProtectedRoute';
import FinOpsDiagnosticsProtectedRoute from './components/auth/FinOpsDiagnosticsProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';

// Early load Start and Login flows
import StartGateway from './pages/StartGateway';

// Lazy Load Admin/App routes
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const SongsPage = lazy(() => import('./pages/SongsPage'));
const ScalesPage = lazy(() => import('./pages/ScalesPage'));
const DatabasePage = lazy(() => import('./pages/DatabasePage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const PlansPage = lazy(() => import('./pages/PlansPage'));
const PlanUsagePage = lazy(() => import('./pages/PlanUsagePage'));
const ChordsPage = lazy(() => import('./pages/ChordsPage'));
const StageToolsPage = lazy(() => import('./pages/StageToolsPage'));
const NestTunerPage = lazy(() => import('./pages/NestTunerPage'));
const LyricsPage = lazy(() => import('./pages/LyricsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const CurationPage = lazy(() => import('./pages/CurationPage'));
const RolesPage = lazy(() => import('./pages/RolesPage'));
const BandPage = lazy(() => import('./pages/BandPage'));
const BandScalesPage = lazy(() => import('./pages/BandScalesPage'));
const SuggestionsPage = lazy(() => import('./pages/SuggestionsPage'));
const BackupPage = lazy(() => import('./pages/BackupPage'));
const TenantOnboarding = lazy(() => import('./pages/TenantOnboarding'));
const JoinPage = lazy(() => import('./pages/JoinPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const UpdatesPage = lazy(() => import('./pages/UpdatesPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const DebugSessionPage = lazy(() => import('./pages/DebugSessionPage'));
const FinOpsDiagnosticsPage = lazy(() => import('./pages/FinOpsDiagnosticsPage'));
const SmartAssistant = lazy(() => import('./components/assistant/SmartAssistant'));

import { PerformanceRecovery } from './components/common/PerformanceRecovery';
import { SyncConfidenceLayer } from './components/common/SyncConfidenceLayer';
import { WelcomeAutoPresenter } from './components/bootstrap/WelcomeAutoPresenter';
import { useEcosystemTelemetry } from './hooks/useEcosystemTelemetry';
import { useEcosystem } from './contexts/EcosystemContext';
import { MissingSubscriptionScreen } from './components/premium/MissingSubscriptionScreen';
import { RepairNeededScreen } from './components/premium/RepairNeededScreen';
import { getSubscriptionBlockReason } from './utils/subscriptionValidator';
import { resolveSubscriptionAccess } from './utils/subscriptionAccessResolver';
import { canAccessSmartAssistantFromEnv } from './lib/smartAssistant/access';

const AppLayout: React.FC = () => {
    const { t } = useTranslation();
    const { user, userProfile, userRole, organization, subscription, isAdmin, isOwner, isGlobalAdmin, isCurationAdmin, entitlements, isSupportMode, effectiveOrganizationId, effectiveOrganizationName, loading: isAuthLoading, supportTargetType, isSubscriptionLoaded, isEntitlementsLoaded } = useAuth();
    const { isDegraded, publishEvent } = useEcosystem();
    const [isSidebarCollapsed, setSidebarCollapsed] = React.useState(true);
    const [isMobileViewport, setIsMobileViewport] = React.useState(() =>
        typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
    );
    const [isTabletViewport, setIsTabletViewport] = React.useState(() =>
        typeof window !== 'undefined' && window.matchMedia('(min-width: 768px) and (max-width: 1180px)').matches
    );
    const mobileSidebarRef = React.useRef<MobileSidebarDrawerHandle>(null);
    const scrollChromeRef = React.useRef<HTMLDivElement>(null);
    const location = useLocation();

    useEffect(() => {
        const mobileQuery = window.matchMedia('(max-width: 767px)');
        const tabletQuery = window.matchMedia('(min-width: 768px) and (max-width: 1180px)');
        const syncViewport = () => {
            setIsMobileViewport(mobileQuery.matches);
            setIsTabletViewport(tabletQuery.matches);
        };

        syncViewport();
        mobileQuery.addEventListener('change', syncViewport);
        tabletQuery.addEventListener('change', syncViewport);
        return () => {
            mobileQuery.removeEventListener('change', syncViewport);
            tabletQuery.removeEventListener('change', syncViewport);
        };
    }, []);

    const isAllowedRouteDuringSuspension = location.pathname === '/plans' || location.pathname === '/profile' || location.pathname.startsWith('/debug') || (isCurationAdmin && (location.pathname === '/curation' || location.pathname.startsWith('/curation/')));
    const contextValidation = React.useMemo(() => ({
        entitlements,
        organization,
        subscription
    }), [entitlements, organization, subscription]);

    const { valid: isSubscriptionValid, reason: blockReason, banner: subscriptionBanner } = getSubscriptionBlockReason(contextValidation);

    const resolution = resolveSubscriptionAccess(isAuthLoading, isSubscriptionLoaded, isEntitlementsLoaded, contextValidation, isGlobalAdmin);
    const isSuspended = resolution.loaded && !resolution.valid && organization;

    // The phone scrollport extends behind the header without moving its initial
    // content position. Measure real chrome (including notices and safe area).
    React.useLayoutEffect(() => {
        const chrome = scrollChromeRef.current;
        const shell = chrome?.parentElement;
        if (!chrome || !shell) return;
        const measure = () => shell.style.setProperty('--ms-scroll-chrome-height', `${chrome.offsetHeight}px`);
        measure();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
        observer?.observe(chrome);
        window.addEventListener('resize', measure);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
            shell.style.removeProperty('--ms-scroll-chrome-height');
        };
    }, [location.pathname, isSuspended, isAllowedRouteDuringSuspension]);

    useEffect(() => {
        if (!isAuthLoading && organization) {
            logger.info(`[MusicScale] Subscription Access Resolution`, {
                organizationId: organization.id,
                isSubscriptionLoaded,
                isEntitlementsLoaded,
                status: resolution.status,
                technicalError: resolution.technicalError,
                valid: resolution.valid,
                reason: resolution.reason
            });
        }
    }, [isAuthLoading, organization, isSubscriptionLoaded, isEntitlementsLoaded, resolution.status, resolution.technicalError, resolution.valid, resolution.reason]);

    // Publish telemetry to Ecosystem OS
    useEcosystemTelemetry();

    // Handle crash telemetry
    useEffect(() => {
        const handleError = (e: ErrorEvent) => {
            publishEvent({
                type: 'error',
                payload: { type: 'global_error', message: e.message },
                timestamp: Date.now()
            });
        };
        window.addEventListener('error', handleError);
        return () => window.removeEventListener('error', handleError);
    }, [publishEvent]);

    const handleSidebarToggle = React.useCallback(() => {
        setSidebarCollapsed(prev => !prev);
    }, []);

    const openMobileSidebar = React.useCallback(() => {
        mobileSidebarRef.current?.open();
    }, []);

    logger.debug("[AppLayout] Banner Status:", {
        subscriptionStatus: subscription?.status,
        isAdmin,
        isOwner,
        userId: user?.uid,
        userRole: userProfile?.role,
        ownerId: organization?.ownerUserId || (organization as any)?.owner_user_id
    });

    if (isSuspended && !isAllowedRouteDuringSuspension) {
        return (
            <div className="flex h-screen w-screen bg-[#0a0a0b] justify-center items-center">
                <MissingSubscriptionScreen resolution={resolution} />
            </div>
        );
    }

    const deviceLayout = isMobileViewport ? 'mobile' : isTabletViewport ? 'tablet' : 'desktop';
    const isNestTunerRoute = location.pathname === '/stage-tools/tuner';

    return (
        <div
            data-device-layout={deviceLayout}
            data-testid="app-ambient-canvas"
            className="ms-app-shell flex h-[100dvh] font-sans overflow-hidden relative"
        >
            <PerformanceRecovery />

            {/* Native Safari samples real edge elements; PWA uses the canvas directly. */}
            <div className="ms-browser-top-edge" aria-hidden="true" />
            <div className="ms-browser-bottom-edge" aria-hidden="true" />

            {isMobileViewport ? (
                <MobileSidebarDrawer ref={mobileSidebarRef} />
            ) : (
                <div className={`ms-sidebar-shell relative z-[90] h-full py-4 pl-4 ${isTabletViewport ? 'pr-1' : ''}`}>
                    <Sidebar
                        isCollapsed={isTabletViewport ? true : isSidebarCollapsed}
                        onToggle={isTabletViewport ? undefined : handleSidebarToggle}
                    />
                </div>
            )}

            {/* Main Content */}
            <div className="ms-main-shell relative flex-1 flex flex-col overflow-hidden z-10 transition-all duration-300 md:pb-0">

                {subscriptionBanner && (
                    <div className="bg-[#11111a]/98 md:bg-indigo-500/10 border-b border-indigo-500/20 px-4 py-2.5 flex items-center justify-between gap-3 w-full shrink-0 shadow-sm md:backdrop-blur-md">
                        <span className="text-indigo-300 text-xs font-medium truncate flex-1 flex items-center gap-2 md:text-indigo-700 md:dark:text-indigo-300">
                           <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                           </svg>
                           {subscriptionBanner}
                        </span>
                        <a href="https://millionsnest.com/dashboard/billing" target="_blank" rel="noopener noreferrer" className="shrink-0 text-[10px] sm:text-xs font-bold uppercase tracking-wider text-indigo-400 md:text-indigo-600 md:dark:text-indigo-400 hover:text-indigo-300 md:hover:text-indigo-700 md:dark:hover:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1 rounded transition-colors whitespace-nowrap">
                            {t('premiumV2.shell.managePlan')}
                        </a>
                    </div>
                )}

                <div ref={scrollChromeRef} className="ms-scroll-chrome relative z-[70] shrink-0">
                    {!isNestTunerRoute && <Header onMenuClick={openMobileSidebar} />}
                    <SyncConfidenceLayer />
                </div>

                <main
                    className={`ms-route-scroll flex-1 overflow-y-auto overflow-x-hidden relative isolate scroll-smooth touch-manipulation ${
                        isNestTunerRoute
                            ? 'p-0 pb-[calc(104px+env(safe-area-inset-bottom))] md:p-0 md:pb-4'
                            : 'ms-scroll-under-chrome p-4 pb-[calc(140px+env(safe-area-inset-bottom))] md:pb-8 md:p-8'
                    }`}
                >
                    <div className={isNestTunerRoute ? 'ms-route-workspace w-full min-w-0' : 'ms-route-workspace max-w-7xl mx-auto space-y-8'}>
                       <Suspense fallback={<RouteWorkspaceSkeleton pathname={location.pathname} />}>
                           <Routes>
                                <Route path="/" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <DashboardPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/dashboard" element={<Navigate to="/" replace />} />
                                <Route path="/songs" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <SongsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/band" element={
                                    <ProtectedRoute requiredPermission="musicscale.members.manage">
                                        <BandPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/scales" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <ScalesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/scales/:scaleId" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <ScalesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/band-scales" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <BandScalesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/band-scales/:scaleId" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <BandScalesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/chords" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <ChordsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/lyrics" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <LyricsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/stage-tools" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <StageToolsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/stage-tools/tuner" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <NestTunerPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/database" element={
                                    <ProtectedRoute requiredPermission="manageOrganization">
                                        <DatabasePage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/profile" element={<ProfilePage />} />
                                <Route path="/plans" element={
                                    <ProtectedRoute requiredPermission="manageOrganization">
                                        <PlansPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/plan-usage" element={
                                    <ProtectedRoute requiredPermission="manageOrganization">
                                        <PlanUsagePage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/library" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <LibraryPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/curation/:candidateId" element={
                                    <GlobalCurationProtectedRoute>
                                        <CurationPage />
                                    </GlobalCurationProtectedRoute>
                                } />
                                <Route path="/curation" element={
                                    <GlobalCurationProtectedRoute>
                                        <CurationPage />
                                    </GlobalCurationProtectedRoute>
                                } />
                                <Route path="/updates" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <UpdatesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/notifications" element={
                                    <ProtectedRoute requiredPermission="musicscale.performance.use">
                                        <NotificationsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/suggestions" element={
                                    <ProtectedRoute requiredPermission="musicscale.songs.edit">
                                        <SuggestionsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/users" element={
                                    <ProtectedRoute requiredPermission="manageMembers">
                                        <UsersPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/roles" element={
                                    <ProtectedRoute requiredPermission="manageMembers">
                                        <RolesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/backup" element={
                                    <ProtectedRoute requiredPermission="manageOrganization">
                                        <BackupPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/debug/session" element={
                                    <ProtectedRoute requiredPermission="manageOrganization">
                                        <DebugSessionPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/admin/finops-diagnostics" element={
                                    <FinOpsDiagnosticsProtectedRoute>
                                        <FinOpsDiagnosticsPage />
                                    </FinOpsDiagnosticsProtectedRoute>
                                } />
                                <Route path="*" element={<Navigate to="/" replace />} />
                            </Routes>
                        </Suspense>
                    </div>
                </main>
                <BottomNav />
                {canAccessSmartAssistantFromEnv({ isAuthenticated: !!user, hasOrganization: !!effectiveOrganizationId }) && (
                    <Suspense fallback={null}><SmartAssistant /></Suspense>
                )}
            </div>
        </div>
    );
};

function Gatekeeper({ children }: { children: React.ReactNode }) {
    const { t } = useTranslation();
    const { user, userProfile, loading, organization, subscription, needsRepair } = useAuth();
    const [bootstrapTimedOut, setBootstrapTimedOut] = useState(false);
    const isBootstrapping = loading || !!(user && !userProfile);

    useEffect(() => {
        if (!isBootstrapping) {
            setBootstrapTimedOut(false);
            return;
        }

        const timer = window.setTimeout(() => {
            setBootstrapTimedOut(true);
            logger.warn('[Gatekeeper] Bootstrap exceeded 15s; keeping fail-closed recovery screen instead of crashing.');
        }, 15000);

        return () => window.clearTimeout(timer);
    }, [isBootstrapping]);

    if (bootstrapTimedOut && isBootstrapping) {
        return (
            <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[#070709] px-6 py-10 text-center">
                <div className="w-full max-w-md rounded-[28px] border border-white/[0.08] bg-[#111113] p-7 sm:p-9 shadow-[0_24px_80px_rgba(0,0,0,0.4)]">
                    <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-300">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M20 6v5h-5" />
                            <path d="M4 18v-5h5" />
                            <path d="M18.5 9A7 7 0 0 0 6 6.5L4 9" />
                            <path d="M5.5 15A7 7 0 0 0 18 17.5l2-2.5" />
                        </svg>
                    </div>
                    <h1 className="mb-2 text-2xl font-black tracking-tight text-white">
                        {t('premiumV2.loading.slowTitle')}
                    </h1>
                    <p className="mb-6 text-sm leading-relaxed text-white/55 sm:text-base">
                        {t('premiumV2.loading.slowBody')}
                    </p>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="w-full rounded-2xl bg-white px-5 py-3.5 text-sm font-black text-black transition hover:bg-white/90 active:scale-[0.99]"
                    >
                        {t('premiumV2.loading.retry')}
                    </button>
                </div>
            </div>
        );
    }

    if (isBootstrapping) {
        return (
            <div className="flex bg-[#0a0a0b] dark:bg-[#050505] h-[100dvh] w-[100dvw] justify-center items-center flex-col relative overflow-hidden isolate">
                {/* Immersive ambient noise for splash */}
                <div
                    className="fixed inset-0 z-0 pointer-events-none opacity-[0.03] mix-blend-screen hidden md:block"
                    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }}
                ></div>
                {/* Pulsing deep light */}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 bg-indigo-500/10 active:scale-110 blur-[100px] rounded-full animate-pulse z-0 hidden md:block"></div>

                <div className="relative z-10 flex flex-col items-center gap-6">
                   <Spinner size="lg" />
                   <p className="text-white/40 font-mono text-[11px] uppercase tracking-[0.3em] font-medium animate-pulse">
                      {t('premiumV2.loading.bootstrap')}
                   </p>
                </div>
            </div>
        );
    }

    if (needsRepair) {
        return <RepairNeededScreen />;
    }

    const hasProduct = userProfile?.products?.includes('musicscale') || (userProfile as any)?.isNew || !!userProfile?.apps?.musicscale;

    logger.debug("[Gatekeeper] Status:", {
      appName: "MusicScale",
      uid: user?.uid,
      products: userProfile?.products,
      hasProduct,
      hasOrg: !!organization,
      subscriptionStatus: subscription?.status
    });

    if (!user || !organization) {
        logger.debug("Gatekeeper negou acesso, roteando para /start...", {
           reason: !user ? 'No user' : 'No organization',
           user: !!user,
           hasOrg: !!organization
        });
        return <Navigate to="/start" replace />;
    }

    return <>{children}</>;
}

const AppContent: React.FC = () => {
    return (
        <Routes>
            <Route path="/join" element={<JoinPage />} />
            <Route path="/join/:organizationId" element={<JoinPage />} />
            <Route path="/invite" element={<JoinPage />} />
            <Route path="/start" element={<StartGateway />} />
            <Route path="/*" element={
                <Gatekeeper>
                    <MusicDataProvider>
                        <SuggestionProvider>
                            <ModalProvider>
                                <WelcomeAutoPresenter />
                                <AppLayout />
                            </ModalProvider>
                        </SuggestionProvider>
                    </MusicDataProvider>
                </Gatekeeper>
            } />
        </Routes>
    );
};

import { ToastProvider } from './contexts/ToastContext';
import { OfflineProvider } from './contexts/OfflineContext';
import { EcosystemProvider } from './contexts/EcosystemContext';

const PrivateAppProviders: React.FC = () => (
    <EcosystemProvider>
        <ThemeProvider>
            <AuthProvider>
                <ToastProvider>
                    <OfflineProvider>
                        <ApiProvider>
                            <NotificationProvider>
                                <ErrorBoundary>
                                    <AppContent />
                                </ErrorBoundary>
                            </NotificationProvider>
                        </ApiProvider>
                    </OfflineProvider>
                </ToastProvider>
            </AuthProvider>
        </ThemeProvider>
    </EcosystemProvider>
);

export default PrivateAppProviders;
