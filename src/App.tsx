import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { BroadcastHeader } from './components/BroadcastHeader';
import { ToastBanner, type ToastItem } from './components/ToastBanner';
import { cloneDefaultState } from './data/defaultState';
import {
  acknowledgeSaleAndProceed,
  autoCompleteRemainingSquad,
  completeSpin,
  dismissAutoAssignedBatch,
  enterAuction,
  executeForceBuyCoinFlip,
  finalizeBidSale,
  pauseAuction,
  placeBid,
  quickDrawPlayer,
  releasePlayerFromTeam,
  removePlayerFromPool,
  resumeAuction,
  setGlobalBidIncrement,
  skipActivePlayer,
  startSpin,
} from './engine/auctionEngine';
import { LoadingSkeletonGrid, StatusNotice } from './components/ui/BroadcastPrimitives';
import {
  fetchLeagueSnapshot,
  fetchLiveAuctionApi,
  leagueSnapshotToGameAnalyticsState,
  subscribeLeagueRealtime,
} from './services/leagueApi';
import type { LeagueSnapshot } from './types/league';
import { playAuctionCompleteCue } from './utils/sound';
import type {
  ActionResult,
  AuctionState,
  GlobalBidIncrement,
  ScreenRoute,
  SoundSettings,
  TeamId,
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
  const [history, setHistory] = useState<HistoryState>(() => {
    const base = cloneDefaultState();
    const soundSettings = loadSoundPrefs(base.soundSettings);
    return {
      past: [],
      present: {
        ...base,
        soundMuted: soundSettings.muted,
        soundSettings,
      },
      future: [],
    };
  });
  const [route, setRoute] = useState<ScreenRoute>(() => readRouteFromHash());
  const [resetOpen, setResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [leagueSnapshot, setLeagueSnapshot] = useState<LeagueSnapshot | null>(null);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>('tour_spl_s1');
  const [centralPlayerId, setCentralPlayerId] = useState<string | null>(null);
  const [centralTeamId, setCentralTeamId] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [analyticsSubTab, setAnalyticsSubTab] = useState<'combat' | 'finance' | 'series'>('combat');

  const backendConnected = Boolean(leagueSnapshot?.backendConnected);
  const state = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const prevStatusRef = useRef(state.status);
  const soundRef = useRef<SoundSettings>(state.soundSettings);
  soundRef.current = state.soundSettings;
  const selectedTournamentRef = useRef(selectedTournamentId);
  selectedTournamentRef.current = selectedTournamentId;

  const applyServerLiveSession = useCallback(
    (
      session: { version: number; canUndo?: boolean; canRedo?: boolean; state: AuctionState },
      resetHistoryStack = false
    ) => {
      const clientSound = soundRef.current;
      const hydrated: AuctionState = {
        ...session.state,
        soundMuted: clientSound.muted,
        soundSettings: clientSound,
      };
      setHistory((h) =>
        resetHistoryStack
          ? { past: [], present: hydrated, future: [] }
          : { ...h, present: hydrated }
      );
    },
    []
  );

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

  // Persist ONLY client sound UI preferences locally (business data lives in SQLite)
  useEffect(() => {
    saveSoundPrefs(state.soundSettings);
  }, [state.soundSettings]);

  const refreshLeagueState = useCallback(
    async (targetTour?: string) => {
      try {
        setSyncError(null);
        const snap = await fetchLeagueSnapshot();
        setLeagueSnapshot(snap);
        const nextTourId = snap.tournaments.some(
          (t) => t.id === (targetTour ?? selectedTournamentRef.current)
        )
          ? (targetTour ?? selectedTournamentRef.current)
          : snap.activeTournamentId;
        setSelectedTournamentId(nextTourId);

        if (snap.backendConnected) {
          try {
            const live = await fetchLiveAuctionApi(nextTourId);
            if (live?.session) {
              applyServerLiveSession(live.session, true);
            }
          } catch {
            // ignore if tournament has no live session yet
          }
        }
      } catch (err: any) {
        setSyncError(err?.message ?? 'Unable to sync live league snapshot.');
      } finally {
        setInitialLoading(false);
      }
    },
    [applyServerLiveSession]
  );

  // Initial load & Real-Time SSE subscription for SQLite league backend
  useEffect(() => {
    void refreshLeagueState();

    const unsubscribe = subscribeLeagueRealtime((msg) => {
      void refreshLeagueState();
      notify('info', `Live Update: ${msg}`);
    });

    return () => {
      unsubscribe();
    };
  }, [notify, refreshLeagueState]);

  // Reload SQLite live auction session when switching tournament season
  useEffect(() => {
    if (!backendConnected) return;
    let active = true;
    fetchLiveAuctionApi(selectedTournamentId)
      .then((res) => {
        if (active && res?.session) {
          applyServerLiveSession(res.session, true);
        }
      })
      .catch(() => {
        // ignore if tournament has no live session yet
      });
    return () => {
      active = false;
    };
  }, [selectedTournamentId, backendConnected, applyServerLiveSession]);

  // Play auction completion sound cue once when transitioning into COMPLETED
  useEffect(() => {
    if (prevStatusRef.current !== 'COMPLETED' && state.status === 'COMPLETED') {
      playAuctionCompleteCue(state.soundSettings);
    }
    prevStatusRef.current = state.status;
  }, [state.status, state.soundSettings]);

  useEffect(() => {
    const onHashChange = () => {
      setCentralPlayerId(null);
      setCentralTeamId(null);
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const commitState = useCallback((updater: (prev: AuctionState) => AuctionState) => {
    setHistory((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      return {
        past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
        present: next,
        future: [],
      };
    });
  }, []);

  const runAction = useCallback(
    (
      actionFn: (current: AuctionState) => ActionResult,
      options?: {
        recordHistory?: boolean;
        showSuccessToast?: string;
      }
    ): ActionResult => {
      let capturedResult: ActionResult = { ok: false, state };
      const recordHistory = options?.recordHistory ?? true;

      setHistory((h) => {
        const res = actionFn(h.present);
        capturedResult = res;
        if (!res.ok || res.state === h.present) {
          return h;
        }
        if (!recordHistory) {
          return { ...h, present: res.state };
        }
        return {
          past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
          present: res.state,
          future: [],
        };
      });

      if (!capturedResult.ok && capturedResult.error) {
        notify('error', capturedResult.error);
      } else if (capturedResult.ok && options?.showSuccessToast) {
        notify('success', options.showSuccessToast);
      }
      return capturedResult;
    },
    [notify, state]
  );

  const replacePresent = useCallback((updater: (prev: AuctionState) => AuctionState) => {
    setHistory((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      return { ...h, present: next };
    });
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present, ...h.future.slice(0, MAX_HISTORY - 1)],
      };
    });
    notify('info', 'Reverted most recent action.');
  }, [notify]);

  const handleRedo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      return {
        past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
        present: next,
        future: h.future.slice(1),
      };
    });
    notify('info', 'Redid action.');
  }, [notify]);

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
    commitState((prev) => ({
      ...cloneDefaultState(),
      soundMuted: prev.soundMuted,
      soundSettings: prev.soundSettings,
    }));
    setResetOpen(false);
    notify('success', 'Interactive arena reset to official SheraaAss Premier League baseline.');
  };

  const handleUpdatePlayer = (
    playerId: string,
    updates: { name?: string; avatar?: string }
  ) => {
    commitState((prev) => {
      const canRename =
        prev.players.every((p) => p.status === 'AVAILABLE') && prev.status !== 'COMPLETED';
      return {
        ...prev,
        players: prev.players.map((p) => {
          if (p.id !== playerId) return p;
          const nextName =
            updates.name && canRename && p.status === 'AVAILABLE' ? updates.name : p.name;
          const nextAvatar = updates.avatar !== undefined ? updates.avatar : p.avatar;
          return { ...p, name: nextName, avatar: nextAvatar };
        }),
      };
    });
    notify('success', 'Player preview updated in Arena.');
  };

  const handleStartSpin = () =>
    runAction((curr) => startSpin(curr), { recordHistory: false });

  const handleCompleteSpin = (playerId: string) =>
    runAction((curr) => completeSpin(curr, playerId), { recordHistory: true });

  const handleEnterAuction = () =>
    runAction((curr) => enterAuction(curr), { recordHistory: true });

  const handleQuickDraw = () =>
    runAction((curr) => quickDrawPlayer(curr), { recordHistory: true });

  const handleSelectIncrement = (increment: GlobalBidIncrement) =>
    runAction((curr) => setGlobalBidIncrement(curr, increment), { recordHistory: false });

  const handlePlaceBid = (teamId: TeamId, incrementOverride?: GlobalBidIncrement) =>
    runAction((curr) => placeBid(curr, teamId, incrementOverride), { recordHistory: true });

  const handleFinalizeSale = () =>
    runAction((curr) => finalizeBidSale(curr), { recordHistory: true });

  const handleExecuteForceBuy = (winnerId?: TeamId) =>
    runAction((curr) => executeForceBuyCoinFlip(curr, winnerId), { recordHistory: true });

  const handleAcknowledgeSale = () =>
    runAction((curr) => acknowledgeSaleAndProceed(curr), { recordHistory: true });

  const handleAutoCompleteSquad = () =>
    runAction((curr) => autoCompleteRemainingSquad(curr), { recordHistory: true });

  const handlePauseAuction = () =>
    runAction((curr) => pauseAuction(curr), {
      recordHistory: false,
      showSuccessToast: 'Auction paused.',
    });

  const handleResumeAuction = () =>
    runAction((curr) => resumeAuction(curr), {
      recordHistory: false,
      showSuccessToast: 'Auction resumed.',
    });

  const handleSkipActivePlayer = () =>
    runAction((curr) => skipActivePlayer(curr), {
      recordHistory: true,
      showSuccessToast: 'Active player skipped and returned to wheel pool.',
    });

  const handleDismissAutoBatch = () => {
    replacePresent((curr) => dismissAutoAssignedBatch(curr));
  };

  const handleReleasePlayer = (playerId: string) =>
    runAction((curr) => releasePlayerFromTeam(curr, playerId), {
      recordHistory: true,
      showSuccessToast: 'Player released and team purse refunded.',
    });

  const handleRemovePlayerFromPool = (playerId: string) =>
    runAction((curr) => removePlayerFromPool(curr, playerId), {
      recordHistory: true,
      showSuccessToast: 'Player removed from pool.',
    });

  const derivedGameAnalytics = leagueSnapshot
    ? leagueSnapshotToGameAnalyticsState(leagueSnapshot, selectedTournamentId)
    : null;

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
                <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  SQLite Live Sync
                </span>
              </div>
            </div>
          </div>
        )}

      {syncError && leagueSnapshot && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4 lg:px-6">
          <StatusNotice
            variant="error"
            compact
            title="Live League Sync Interrupted"
            description={syncError}
            action={
              <button
                type="button"
                onClick={() => void refreshLeagueState()}
                className="rounded-sm border border-outline-strong bg-surface-card px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-on-surface hover:border-primary"
              >
                Retry Sync
              </button>
            }
          />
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
          {initialLoading && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <LoadingSkeletonGrid count={4} />
            </div>
          )}

          {!initialLoading && !leagueSnapshot && (
            <div className="mx-auto w-full max-w-4xl px-4 py-10 lg:px-6">
              <StatusNotice
                variant="error"
                title="Database Connection Unavailable"
                description={
                  syncError ||
                  'Could not load authoritative tournament data from /api/league/snapshot. Ensure the Express/SQLite server is running (npm start or npm run server).'
                }
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setInitialLoading(true);
                      void refreshLeagueState();
                    }}
                    className="rounded-sm bg-primary px-4 py-1.5 font-mono text-xs font-bold uppercase text-on-primary"
                  >
                    Retry Connection
                  </button>
                }
              />
            </div>
          )}

          {!initialLoading && leagueSnapshot && route === 'home' && (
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

          {!initialLoading && leagueSnapshot && route === 'tournaments' && (
            <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
              <TournamentsAndHistoryView
                snapshot={leagueSnapshot}
                selectedTournamentId={selectedTournamentId}
                onSelectTournament={(tid) => setSelectedTournamentId(tid)}
                onNavigateToSection={(tab) => navigate(tab as ScreenRoute)}
              />
            </div>
          )}

          {!initialLoading && leagueSnapshot && route === 'auctions' && (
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

          {!initialLoading && leagueSnapshot && route === 'matches' && (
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

          {!initialLoading && leagueSnapshot && route === 'players' && (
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

          {!initialLoading && leagueSnapshot && route === 'market' && (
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

          {!initialLoading && leagueSnapshot && route === 'analytics' && (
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
                    Series &amp; In-Game Results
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

          {!initialLoading && leagueSnapshot && route === 'rankings' && (
            <PlayerRankings
              state={state}
              onNavigate={navigate}
              onUpdatePlayer={handleUpdatePlayer}
              onRemovePlayerFromPool={handleRemovePlayerFromPool}
            />
          )}

          {!initialLoading && leagueSnapshot && route === 'selection' && (
            <RandomSelection
              state={state}
              onNavigate={navigate}
              onStartSpin={handleStartSpin}
              onCompleteSpin={handleCompleteSpin}
              onEnterAuction={handleEnterAuction}
              onAutoCompleteSquad={handleAutoCompleteSquad}
              onToggleSound={handleToggleSound}
            />
          )}

          {!initialLoading && leagueSnapshot && route === 'arena' && (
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
          )}

          {!initialLoading && leagueSnapshot && route === 'rosters' && (
            <TeamRosters
              state={state}
              onNavigate={navigate}
              onReleasePlayer={handleReleasePlayer}
            />
          )}

          {!initialLoading && leagueSnapshot && route === 'game-analytics' && derivedGameAnalytics && (
            <GameAnalyticsPage state={derivedGameAnalytics} />
          )}

          {!initialLoading && leagueSnapshot && route === 'results' && (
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
