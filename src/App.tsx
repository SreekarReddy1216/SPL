import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BroadcastHeader } from './components/BroadcastHeader';
import { ToastBanner, type ToastItem } from './components/ToastBanner';
import { cloneDefaultState } from './data/defaultState';
import { LoadingSkeletonGrid, StatusNotice } from './components/ui/BroadcastPrimitives';
import {
  STATIC_DEMO_WRITE_ERROR,
  getStaticLeagueSnapshot,
  getStaticLiveAuctionSession,
  leagueSnapshotToGameAnalyticsState,
} from './services/leagueApi';
import type { LeagueSnapshot } from './types/league';
import type {
  ActionResult,
  AuctionState,
  ScreenRoute,
  SoundSettings,
} from './types/auction';

const LeagueTournamentViews = lazy(() =>
  import('./components/league/LeagueTournamentViews').then((m) => ({
    default: m.LeagueTournamentViews,
  }))
);
const TournamentsAndHistoryView = lazy(() =>
  import('./components/league/TournamentsAndHistoryView').then((m) => ({
    default: m.TournamentsAndHistoryView,
  }))
);
const AuctionsAndRostersView = lazy(() =>
  import('./components/league/AuctionsAndRostersView').then((m) => ({
    default: m.AuctionsAndRostersView,
  }))
);
const MarketAndValuationView = lazy(() =>
  import('./components/league/MarketAndValuationView').then((m) => ({
    default: m.MarketAndValuationView,
  }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const GameAnalyticsPage = lazy(() =>
  import('./pages/GameAnalyticsPage').then((m) => ({ default: m.GameAnalyticsPage }))
);
const LiveAuctionArena = lazy(() =>
  import('./pages/LiveAuctionArena').then((m) => ({ default: m.LiveAuctionArena }))
);
const PlayerRankings = lazy(() =>
  import('./pages/PlayerRankings').then((m) => ({ default: m.PlayerRankings }))
);
const RandomSelection = lazy(() =>
  import('./pages/RandomSelection').then((m) => ({ default: m.RandomSelection }))
);
const TeamRosters = lazy(() =>
  import('./pages/TeamRosters').then((m) => ({ default: m.TeamRosters }))
);
const FinalResults = lazy(() =>
  import('./pages/FinalResults').then((m) => ({ default: m.FinalResults }))
);
const CentralPlayerModal = lazy(() =>
  import('./components/league/CentralPlayerModal').then((m) => ({
    default: m.CentralPlayerModal,
  }))
);
const CentralTeamModal = lazy(() =>
  import('./components/league/CentralTeamModal').then((m) => ({
    default: m.CentralTeamModal,
  }))
);
const ResetDialog = lazy(() =>
  import('./components/ResetDialog').then((m) => ({ default: m.ResetDialog }))
);

const SOUND_PREFS_STORAGE_KEY = 'sapl_sound_prefs_v1';

function loadSoundPrefs(fallback: SoundSettings): SoundSettings {
  try {
    const raw = window.localStorage.getItem(SOUND_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      ...fallback,
      ...parsed,
      cues: { ...fallback.cues, ...(parsed.cues ?? {}) },
    };
  } catch {
    return fallback;
  }
}

function saveSoundPrefs(prefs: SoundSettings): void {
  try {
    window.localStorage.setItem(SOUND_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore browser preference storage failure
  }
}

const VALID_ROUTES: ScreenRoute[] = [
  'home',
  'tournaments',
  'auctions',
  'matches',
  'players',
  'market',
  'analytics',
  'rankings',
  'selection',
  'arena',
  'rosters',
  'game-analytics',
  'results',
];
const MAX_HISTORY = 50;

interface HistoryState {
  past: AuctionState[];
  present: AuctionState;
  future: AuctionState[];
}

function readRouteFromHash(): ScreenRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  return VALID_ROUTES.includes(hash as ScreenRoute) ? (hash as ScreenRoute) : 'home';
}

export default function App() {
  const [leagueSnapshot] = useState<LeagueSnapshot>(() => getStaticLeagueSnapshot());
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>(
    () => getStaticLeagueSnapshot().activeTournamentId || 'tour_spl_s1'
  );
  const [history, setHistory] = useState<HistoryState>(() => {
    const fallback = cloneDefaultState();
    const soundSettings = loadSoundPrefs(fallback.soundSettings);
    const liveSession = getStaticLiveAuctionSession('tour_spl_s1');
    const presentState = liveSession ? liveSession.state : fallback;
    return {
      past: [],
      present: {
        ...presentState,
        soundMuted: soundSettings.muted,
        soundSettings,
      },
      future: [],
    };
  });
  const [route, setRoute] = useState<ScreenRoute>(() => readRouteFromHash());
  const [resetOpen, setResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [centralPlayerId, setCentralPlayerId] = useState<string | null>(null);
  const [centralTeamId, setCentralTeamId] = useState<string | null>(null);
  const [analyticsSubTab, setAnalyticsSubTab] = useState<'combat' | 'finance' | 'series'>('combat');

  const state = history.present;
  const canUndo = false;
  const canRedo = false;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastItem['type'], message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast]
  );

  // Persist ONLY client sound UI preferences locally
  useEffect(() => {
    saveSoundPrefs(state.soundSettings);
  }, [state.soundSettings]);

  useEffect(() => {
    const onHashChange = () => {
      setCentralPlayerId(null);
      setCentralTeamId(null);
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const replacePresent = useCallback((updater: (prev: AuctionState) => AuctionState) => {
    setHistory((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      return { ...h, present: next };
    });
  }, []);

  const notifyStaticReadOnly = useCallback((): ActionResult => {
    notify('info', STATIC_DEMO_WRITE_ERROR);
    return { ok: false, state, error: STATIC_DEMO_WRITE_ERROR };
  }, [notify, state]);

  const handleUndo = useCallback(() => {
    void notifyStaticReadOnly();
  }, [notifyStaticReadOnly]);

  const handleRedo = useCallback(() => {
    void notifyStaticReadOnly();
  }, [notifyStaticReadOnly]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const navigate = useCallback((nextRoute: ScreenRoute) => {
    setCentralPlayerId(null);
    setCentralTeamId(null);
    setRoute(nextRoute);
    const targetHash = `#${nextRoute}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleToggleSound = () => {
    replacePresent((prev) => {
      const nextMuted = !prev.soundSettings.muted;
      return {
        ...prev,
        soundMuted: nextMuted,
        soundSettings: { ...prev.soundSettings, muted: nextMuted },
      };
    });
  };

  const handleUpdateSoundSettings = (nextSound: SoundSettings) => {
    replacePresent((prev) => ({
      ...prev,
      soundMuted: nextSound.muted,
      soundSettings: nextSound,
    }));
  };

  const handleToggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen();
      } else {
        void document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen restrictions
    }
  };

  const handleConfirmReset = () => {
    setResetOpen(false);
    void notifyStaticReadOnly();
  };

  const handleUpdatePlayer = () => {
    void notifyStaticReadOnly();
  };

  const handleStartSpin = () => notifyStaticReadOnly();
  const handleCompleteSpin = () => notifyStaticReadOnly();
  const handleEnterAuction = () => notifyStaticReadOnly();
  const handleQuickDraw = () => notifyStaticReadOnly();
  const handleSelectIncrement = () => notifyStaticReadOnly();
  const handlePlaceBid = () => notifyStaticReadOnly();
  const handleFinalizeSale = () => notifyStaticReadOnly();
  const handleExecuteForceBuy = () => notifyStaticReadOnly();
  const handleAcknowledgeSale = () => notifyStaticReadOnly();
  const handleAutoCompleteSquad = () => notifyStaticReadOnly();
  const handlePauseAuction = () => notifyStaticReadOnly();
  const handleResumeAuction = () => notifyStaticReadOnly();
  const handleSkipActivePlayer = () => notifyStaticReadOnly();
  const handleDismissAutoBatch = () => {
    void notifyStaticReadOnly();
  };
  const handleReleasePlayer = () => notifyStaticReadOnly();
  const handleRemovePlayerFromPool = () => notifyStaticReadOnly();

  const derivedGameAnalytics = leagueSnapshotToGameAnalyticsState(
    leagueSnapshot,
    selectedTournamentId
  );

  const staticArenaBanner = (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 lg:px-6">
      <StatusNotice
        variant="info"
        compact
        title="Unavailable in Static Demo — Persistent Write Mode Disabled"
        description="Live captain bidding, wheel spins, resets, and persistent database writes require the full-stack SQLite server. Viewing verified Season 1 auction history (₹145 Cr) and final squads."
      />
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <BroadcastHeader
        currentRoute={route}
        onNavigate={navigate}
        state={state}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleSound={handleToggleSound}
        onUpdateSoundSettings={handleUpdateSoundSettings}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenReset={() => setResetOpen(true)}
      />

      {/* League Context & Sync Ticker */}
      {leagueSnapshot &&
        ['home', 'tournaments', 'auctions', 'matches', 'players', 'market', 'analytics'].includes(
          route
        ) && (
          <div className="border-b border-outline bg-surface px-4 py-2 lg:px-6">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-on-surface-muted">
                  SEASON
                </span>
                <select
                  value={selectedTournamentId}
                  onChange={(e) => setSelectedTournamentId(e.target.value)}
                  aria-label="Select Tournament Season"
                  className="broadcast-input min-w-0 max-w-full flex-1 truncate px-2.5 py-1 font-mono text-[11px] font-bold sm:w-auto sm:flex-initial"
                >
                  {leagueSnapshot.tournaments.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.season} — {t.name.slice(0, 42)} ({t.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1.5 rounded-sm border border-gold/40 bg-gold-container/25 px-2 py-0.5 uppercase tracking-wider text-gold">
                  <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                  Static Snapshot • Read-Only Archive
                </span>
              </div>
            </div>
          </div>
        )}

      <div key={route} className="flex-1 flex flex-col animate-route-enter">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <LoadingSkeletonGrid count={4} />
            </div>
          }
        >
          {route === 'home' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <LeagueTournamentViews
                section="home"
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onSelectTeam={(tid) => setCentralTeamId(tid)}
                onNavigateTab={(tab) => navigate(tab as ScreenRoute)}
              />
            </div>
          )}

          {route === 'tournaments' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <TournamentsAndHistoryView
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectTournament={(tid) => setSelectedTournamentId(tid)}
                onNavigateToSection={(tab) => navigate(tab as ScreenRoute)}
              />
            </div>
          )}

          {route === 'auctions' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <AuctionsAndRostersView
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onSelectTeam={(tid) => setCentralTeamId(tid)}
                onOpenInteractiveArena={() => navigate('arena')}
              />
            </div>
          )}

          {route === 'matches' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <LeagueTournamentViews
                section="matches"
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onNavigateTab={(tab) => navigate(tab as ScreenRoute)}
              />
            </div>
          )}

          {route === 'players' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <LeagueTournamentViews
                section="players"
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onNavigateTab={(tab) => navigate(tab as ScreenRoute)}
              />
            </div>
          )}

          {route === 'market' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <MarketAndValuationView
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onSelectTeam={(tid) => setCentralTeamId(tid)}
                onNotify={notify}
              />
            </div>
          )}

          {route === 'analytics' && (
            <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 lg:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-3">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-muted">
                    BROADCAST ANALYTICS HUB
                  </div>
                  <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-on-surface sm:text-[30px]">
                    COMBAT TELEMETRY &amp; AUCTION FINANCE
                  </h2>
                </div>

                <div className="inline-flex flex-wrap rounded-sm border border-outline-strong bg-surface-secondary p-0.5 font-mono text-[11px] font-bold uppercase">
                  <button
                    type="button"
                    onClick={() => setAnalyticsSubTab('combat')}
                    className={`rounded-sm px-3 py-1 transition-colors ${analyticsSubTab === 'combat'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                  >
                    Team &amp; Combat
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalyticsSubTab('finance')}
                    className={`rounded-sm px-3 py-1 transition-colors ${analyticsSubTab === 'finance'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                  >
                    Auction Finance
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalyticsSubTab('series')}
                    className={`rounded-sm px-3 py-1 transition-colors ${analyticsSubTab === 'series'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                  >
                    Bo9 Deep Dive
                  </button>
                </div>
              </div>

              {analyticsSubTab === 'combat' && (
                <LeagueTournamentViews
                  section="analytics"
                  snapshot={leagueSnapshot}
                  selectedTournamentId={selectedTournamentId}
                  onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                  onSelectTeam={(tid) => setCentralTeamId(tid)}
                  onNavigateTab={(tab) => navigate(tab as ScreenRoute)}
                />
              )}
              {analyticsSubTab === 'finance' && (
                <AnalyticsPage state={state} onNavigate={navigate} onNotify={notify} />
              )}
              {analyticsSubTab === 'series' && derivedGameAnalytics && (
                <GameAnalyticsPage state={derivedGameAnalytics} />
              )}
            </div>
          )}

          {route === 'rankings' && (
            <>
              {staticArenaBanner}
              <PlayerRankings
                state={state}
                onNavigate={navigate}
                onUpdatePlayer={handleUpdatePlayer}
                onRemovePlayerFromPool={handleRemovePlayerFromPool}
              />
            </>
          )}

          {route === 'selection' && (
            <>
              {staticArenaBanner}
              <RandomSelection
                state={state}
                onNavigate={navigate}
                onStartSpin={handleStartSpin}
                onCompleteSpin={handleCompleteSpin}
                onEnterAuction={handleEnterAuction}
                onAutoCompleteSquad={handleAutoCompleteSquad}
                onToggleSound={handleToggleSound}
              />
            </>
          )}

          {route === 'arena' && (
            <>
              {staticArenaBanner}
              <LiveAuctionArena
                state={state}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onOpenReset={() => setResetOpen(true)}
                onNavigate={navigate}
                onSelectIncrement={handleSelectIncrement}
                onPlaceBid={handlePlaceBid}
                onFinalizeSale={handleFinalizeSale}
                onExecuteForceBuy={handleExecuteForceBuy}
                onAcknowledgeSale={handleAcknowledgeSale}
                onAutoCompleteSquad={handleAutoCompleteSquad}
                onDismissAutoBatch={handleDismissAutoBatch}
                onPauseAuction={handlePauseAuction}
                onResumeAuction={handleResumeAuction}
                onSkipActivePlayer={handleSkipActivePlayer}
                onQuickDraw={handleQuickDraw}
                onReleasePlayer={handleReleasePlayer}
              />
            </>
          )}

          {route === 'rosters' && (
            <>
              {staticArenaBanner}
              <TeamRosters
                state={state}
                onNavigate={navigate}
                onReleasePlayer={handleReleasePlayer}
              />
            </>
          )}

          {route === 'game-analytics' && (
            <GameAnalyticsPage state={derivedGameAnalytics} />
          )}

          {route === 'results' && (
            <FinalResults state={state} onNotify={notify} />
          )}
        </Suspense>
      </div>

      {leagueSnapshot && (centralPlayerId !== null || centralTeamId !== null) && (
        <Suspense fallback={null}>
          {centralPlayerId !== null && (
            <CentralPlayerModal
              snapshot={leagueSnapshot}
              playerId={centralPlayerId}
              onClose={() => setCentralPlayerId(null)}
            />
          )}

          {centralTeamId !== null && (
            <CentralTeamModal
              snapshot={leagueSnapshot}
              tournamentId={selectedTournamentId}
              teamId={centralTeamId}
              onClose={() => setCentralTeamId(null)}
              onSelectPlayer={(pid) => setCentralPlayerId(pid)}
            />
          )}
        </Suspense>
      )}

      {resetOpen && (
        <Suspense fallback={null}>
          <ResetDialog
            open={resetOpen}
            onCancel={() => setResetOpen(false)}
            onConfirm={handleConfirmReset}
          />
        </Suspense>
      )}

      <ToastBanner toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
