import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, ShieldCheck, Unlock } from 'lucide-react';
import { BroadcastHeader } from './components/BroadcastHeader';
import { ToastBanner, type ToastItem } from './components/ToastBanner';
import { cloneDefaultState } from './data/defaultState';
import { buildAuctionLobbyProfiles } from './engine/auctionProfileEngine';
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
  dispatchLiveAuctionActionApi,
  fetchCurrentUser,
  fetchLeagueSnapshot,
  fetchLiveAuctionApi,
  leagueSnapshotToGameAnalyticsState,
  loginAdmin,
  logoutAdmin,
  subscribeLeagueRealtime,
  uploadMediaApi,
  type LiveAuctionActionClientPayload,
} from './services/leagueApi';
import type { AuthUser, LeagueSnapshot } from './types/league';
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
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>(() => 'tour_spl_s2');
  const [centralPlayerId, setCentralPlayerId] = useState<string | null>(null);
  const [centralTeamId, setCentralTeamId] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [analyticsSubTab, setAnalyticsSubTab] = useState<'combat' | 'finance' | 'series'>('combat');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authUsername, setAuthUsername] = useState('admin');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [serverCanUndo, setServerCanUndo] = useState(false);
  const [serverCanRedo, setServerCanRedo] = useState(false);

  const backendConnected = Boolean(leagueSnapshot?.backendConnected);
  const state = history.present;
  const canUndo = backendConnected ? serverCanUndo : history.past.length > 0;
  const canRedo = backendConnected ? serverCanRedo : history.future.length > 0;
  const prevStatusRef = useRef(state.status);
  const liveVersionRef = useRef<number>(1);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSyncCountRef = useRef<number>(0);
  const lastSelfTxAtRef = useRef<number>(0);
  const soundRef = useRef<SoundSettings>(state.soundSettings);
  soundRef.current = state.soundSettings;
  const selectedTournamentRef = useRef(selectedTournamentId);
  selectedTournamentRef.current = selectedTournamentId;
  const backendConnectedRef = useRef(backendConnected);
  backendConnectedRef.current = backendConnected;
  const authUserRef = useRef<AuthUser | null>(authUser);
  authUserRef.current = authUser;

  const applyServerLiveSession = useCallback(
    (
      session: { version: number; canUndo?: boolean; canRedo?: boolean; state: AuctionState },
      resetHistoryStack = false
    ) => {
      liveVersionRef.current = session.version;
      if (typeof session.canUndo === 'boolean') setServerCanUndo(session.canUndo);
      if (typeof session.canRedo === 'boolean') setServerCanRedo(session.canRedo);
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

  const enqueueBackendActions = useCallback(
    (payloads: LiveAuctionActionClientPayload[], tournamentId?: string) => {
      const targetTourId = tournamentId ?? selectedTournamentRef.current;
      if (!backendConnectedRef.current || payloads.length === 0) return;

      pendingSyncCountRef.current += 1;
      syncChainRef.current = syncChainRef.current
        .then(async () => {
          for (const rawPayload of payloads) {
            const payload = {
              ...rawPayload,
              expectedVersion: liveVersionRef.current,
            } as LiveAuctionActionClientPayload;
            const res = await dispatchLiveAuctionActionApi(targetTourId, payload);
            lastSelfTxAtRef.current = Date.now();
            liveVersionRef.current = res.session.version;
            setLeagueSnapshot(res.snapshot);
            applyServerLiveSession(res.session);
          }
        })
        .catch(async (err: any) => {
          if (err?.status === 401 || err?.status === 403) {
            setAuthUser(null);
            setAuthModalOpen(true);
          }
          if (err?.status === 409 && err?.payload?.session) {
            applyServerLiveSession(err.payload.session, true);
            const snap = await fetchLeagueSnapshot();
            setLeagueSnapshot(snap);
            notify('error', 'Concurrent auction update detected — synced latest SQLite state.');
            return;
          }
          try {
            const [live, snap] = await Promise.all([
              fetchLiveAuctionApi(targetTourId),
              fetchLeagueSnapshot(),
            ]);
            setLeagueSnapshot(snap);
            applyServerLiveSession(live.session, true);
          } catch {
            // ignore resync errors when backend unreachable
          }
          notify('error', err?.message || 'Auction action could not be saved to SQLite.');
        })
        .finally(() => {
          pendingSyncCountRef.current = Math.max(0, pendingSyncCountRef.current - 1);
        });
    },
    [applyServerLiveSession, notify]
  );

  // Persist ONLY client sound UI preferences locally (business data lives in SQLite)
  useEffect(() => {
    saveSoundPrefs(state.soundSettings);
  }, [state.soundSettings]);

  const refreshLeagueState = useCallback(
    async (targetTour?: string, fromRealtime = false) => {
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
              const isMidMutation = pendingSyncCountRef.current > 0;
              const isOlderVersion = fromRealtime && live.session.version < liveVersionRef.current;
              if (!isMidMutation && !isOlderVersion) {
                applyServerLiveSession(live.session, true);
              }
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
    let active = true;
    void refreshLeagueState();
    fetchCurrentUser().then((user) => {
      if (active) setAuthUser(user);
    });

    const unsubscribe = subscribeLeagueRealtime((msg) => {
      const recentlySavedSelf = Date.now() - lastSelfTxAtRef.current < 1500;
      void refreshLeagueState(undefined, true);
      if (!recentlySavedSelf) {
        notify('info', `Live Update: ${msg}`);
      }
    });

    return () => {
      active = false;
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

  const ensureAdminIfConnected = useCallback((): string | null => {
    if (backendConnectedRef.current && authUserRef.current?.role !== 'ADMIN') {
      setAuthError(null);
      setAuthModalOpen(true);
      return 'Operator sign-in required so live bids & auction sales save to SQLite.';
    }
    return null;
  }, []);

  const runAction = useCallback(
    (
      actionFn: (current: AuctionState) => ActionResult,
      options?: {
        recordHistory?: boolean;
        showSuccessToast?: string;
        serverActions?: (res: ActionResult) => LiveAuctionActionClientPayload[];
      }
    ): ActionResult => {
      if (state.status === 'COMPLETED') {
        const lockMsg =
          'Completed auction is finalized and locked as read-only. Finalized transactions cannot be modified.';
        notify('error', lockMsg);
        return { ok: false, state, error: lockMsg };
      }

      const authErr = ensureAdminIfConnected();
      if (authErr) {
        notify('error', authErr);
        return { ok: false, state, error: authErr };
      }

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
      } else if (capturedResult.ok) {
        if (options?.serverActions && backendConnectedRef.current) {
          enqueueBackendActions(options.serverActions(capturedResult));
        }
        if (options?.showSuccessToast) {
          notify('success', options.showSuccessToast);
        }
      }
      return capturedResult;
    },
    [notify, state, ensureAdminIfConnected, enqueueBackendActions]
  );

  const replacePresent = useCallback((updater: (prev: AuctionState) => AuctionState) => {
    setHistory((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      return { ...h, present: next };
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (state.status === 'COMPLETED') {
      notify('error', 'Completed auction is finalized and locked as read-only.');
      return;
    }
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
    if (backendConnectedRef.current) {
      enqueueBackendActions([{ type: 'UNDO' }]);
      notify('info', 'Reverting most recent SQLite auction action...');
      return;
    }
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
  }, [notify, state.status, ensureAdminIfConnected, enqueueBackendActions]);

  const handleRedo = useCallback(() => {
    if (state.status === 'COMPLETED') {
      notify('error', 'Completed auction is finalized and locked as read-only.');
      return;
    }
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
    if (backendConnectedRef.current) {
      enqueueBackendActions([{ type: 'REDO' }]);
      notify('info', 'Redoing SQLite auction action...');
      return;
    }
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
  }, [notify, state.status, ensureAdminIfConnected, enqueueBackendActions]);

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

  const navigate = useCallback(
    (nextRoute: ScreenRoute) => {
      setCentralPlayerId(null);
      setCentralTeamId(null);

      // Automatically focus active unlocked auction season (e.g. Season 2 LIVE auction) when entering auction screens
      if (
        leagueSnapshot &&
        ['auctions', 'selection', 'arena', 'rosters'].includes(nextRoute)
      ) {
        const currentAuc = leagueSnapshot.auctions.find(
          (a) => a.tournamentId === selectedTournamentId
        );
        const liveAuction = leagueSnapshot.auctions.find((a) => a.status === 'LIVE');
        if (liveAuction && currentAuc?.status === 'COMPLETED' && liveAuction.tournamentId !== selectedTournamentId) {
          setSelectedTournamentId(liveAuction.tournamentId);
        }
      }

      setRoute(nextRoute);
      const targetHash = `#${nextRoute}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [leagueSnapshot, selectedTournamentId]
  );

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
    if (state.status === 'COMPLETED') {
      setResetOpen(false);
      notify('error', 'Completed auction is finalized and locked as read-only.');
      return;
    }
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      setResetOpen(false);
      return;
    }
    if (backendConnectedRef.current) {
      enqueueBackendActions([{ type: 'RESET' }]);
      setResetOpen(false);
      notify('success', 'Auction session reset in SQLite database.');
      return;
    }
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
    if (state.status === 'COMPLETED') {
      notify('error', 'Completed auction is finalized and locked as read-only.');
      return;
    }
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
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
    if (backendConnectedRef.current) {
      if (updates.avatar && updates.avatar.startsWith('data:image/')) {
        uploadMediaApi(updates.avatar, `${playerId}_avatar`)
          .then((u) => {
            enqueueBackendActions([
              { type: 'UPDATE_PLAYER', playerId, updates: { name: updates.name, avatar: u.url } },
            ]);
          })
          .catch((e: any) =>
            notify('error', e?.message || 'Failed to store player photo in SQLite.')
          );
      } else {
        enqueueBackendActions([{ type: 'UPDATE_PLAYER', playerId, updates }]);
      }
    }
    notify('success', 'Player profile saved to SQLite.');
  };

  const handleStartSpin = () =>
    runAction((curr) => startSpin(curr), {
      recordHistory: false,
      serverActions: () => [{ type: 'START_SPIN' }],
    });

  const handleCompleteSpin = (playerId: string) =>
    runAction((curr) => completeSpin(curr, playerId), {
      recordHistory: true,
      serverActions: () => [{ type: 'COMPLETE_SPIN', playerId }],
    });

  const handleEnterAuction = () =>
    runAction((curr) => enterAuction(curr), {
      recordHistory: true,
      serverActions: () => [{ type: 'ENTER_AUCTION' }],
    });

  const handleQuickDraw = () =>
    runAction((curr) => quickDrawPlayer(curr), {
      recordHistory: true,
      serverActions: (res) =>
        res.state.activePlayerId
          ? [
              { type: 'START_SPIN' },
              { type: 'COMPLETE_SPIN', playerId: res.state.activePlayerId },
              { type: 'ENTER_AUCTION' },
            ]
          : [],
    });

  const handleSelectIncrement = (increment: GlobalBidIncrement) =>
    runAction((curr) => setGlobalBidIncrement(curr, increment), {
      recordHistory: false,
      serverActions: () => [{ type: 'SELECT_INCREMENT', increment }],
    });

  const handlePlaceBid = (teamId: TeamId, incrementOverride?: GlobalBidIncrement) =>
    runAction((curr) => placeBid(curr, teamId, incrementOverride), {
      recordHistory: true,
      serverActions: () => [{ type: 'PLACE_BID', teamId, incrementOverride }],
    });

  const handleFinalizeSale = () =>
    runAction((curr) => finalizeBidSale(curr), {
      recordHistory: true,
      serverActions: () => [{ type: 'FINALIZE_SALE' }],
    });

  const handleExecuteForceBuy = (winnerId?: TeamId) =>
    runAction((curr) => executeForceBuyCoinFlip(curr, winnerId), {
      recordHistory: true,
      serverActions: (res) => [
        {
          type: 'FORCE_BUY_COIN_FLIP',
          winnerId: winnerId ?? (res.state.lastSoldRecord?.teamId as TeamId | undefined),
        },
      ],
    });

  const handleAcknowledgeSale = () =>
    runAction((curr) => acknowledgeSaleAndProceed(curr), {
      recordHistory: true,
      serverActions: () => [{ type: 'ACK_SALE' }],
    });

  const handleAutoCompleteSquad = () =>
    runAction((curr) => autoCompleteRemainingSquad(curr), {
      recordHistory: true,
      serverActions: () => [{ type: 'AUTO_COMPLETE_SQUAD' }],
    });

  const handlePauseAuction = () =>
    runAction((curr) => pauseAuction(curr), {
      recordHistory: false,
      showSuccessToast: 'Auction paused and saved.',
      serverActions: () => [{ type: 'PAUSE' }],
    });

  const handleResumeAuction = () =>
    runAction((curr) => resumeAuction(curr), {
      recordHistory: false,
      showSuccessToast: 'Auction resumed and saved.',
      serverActions: () => [{ type: 'RESUME' }],
    });

  const handleSkipActivePlayer = () =>
    runAction((curr) => skipActivePlayer(curr), {
      recordHistory: true,
      showSuccessToast: 'Active player skipped and returned to wheel pool.',
      serverActions: () => [{ type: 'SKIP_PLAYER' }],
    });

  const handleDismissAutoBatch = () => {
    replacePresent((curr) => dismissAutoAssignedBatch(curr));
    if (backendConnectedRef.current && authUserRef.current?.role === 'ADMIN') {
      enqueueBackendActions([{ type: 'DISMISS_AUTO_BATCH' }]);
    }
  };

  const handleReleasePlayer = (playerId: string) =>
    runAction((curr) => releasePlayerFromTeam(curr, playerId), {
      recordHistory: true,
      showSuccessToast: 'Player released and team purse refunded in SQLite.',
      serverActions: () => [{ type: 'RELEASE_PLAYER', playerId }],
    });

  const handleRemovePlayerFromPool = (playerId: string) =>
    runAction((curr) => removePlayerFromPool(curr, playerId), {
      recordHistory: true,
      showSuccessToast: 'Player removed from pool in SQLite.',
      serverActions: () => [{ type: 'REMOVE_PLAYER', playerId }],
    });

  const handleOperatorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await loginAdmin(authUsername.trim(), authPassword);
      setAuthUser(res.user);
      setAuthPassword('');
      setAuthModalOpen(false);
      notify('success', `Auctioneer signed in (${res.user.displayName}) — SQLite saving active.`);
      void refreshLeagueState(selectedTournamentId);
    } catch (err: any) {
      setAuthError(err?.message || 'Invalid credentials.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOperatorLogout = async () => {
    await logoutAdmin();
    setAuthUser(null);
    notify('info', 'Auctioneer locked (Spectator read-only mode).');
  };

  const derivedGameAnalytics = leagueSnapshot
    ? leagueSnapshotToGameAnalyticsState(leagueSnapshot, selectedTournamentId)
    : null;
  const lobbyProfiles = useMemo(
    () =>
      leagueSnapshot
        ? buildAuctionLobbyProfiles(leagueSnapshot, selectedTournamentId)
        : [],
    [leagueSnapshot, selectedTournamentId]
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
        onOpenReset={() => {
          if (state.status === 'COMPLETED') {
            notify('error', 'Completed auction is finalized and locked as read-only.');
            return;
          }
          setResetOpen(true);
        }}
      />

      {/* League Context, Season Selector & Operator SQLite Save Status */}
      {leagueSnapshot &&
        [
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
          'results',
        ].includes(route) && (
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
                {(() => {
                  const liveTour = leagueSnapshot.tournaments.find((t) => t.status === 'LIVE');
                  const upcoming = leagueSnapshot.tournaments.find((t) => t.status === 'UPCOMING');
                  const completed = leagueSnapshot.tournaments.find((t) => t.status === 'COMPLETED');
                  const targetActive = liveTour ?? upcoming;
                  if (targetActive && selectedTournamentId !== targetActive.id) {
                    return (
                      <button
                        type="button"
                        onClick={() => setSelectedTournamentId(targetActive.id)}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-0.5 font-bold uppercase tracking-wider text-emerald-200 hover:bg-emerald-500/25"
                      >
                        {liveTour ? 'LIVE: Season 2 • Match Series →' : 'NEXT: Season 2 • UPCOMING →'}
                      </button>
                    );
                  }
                  if (targetActive && completed && selectedTournamentId === targetActive.id) {
                    return (
                      <button
                        type="button"
                        onClick={() => setSelectedTournamentId(completed.id)}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-gold/45 bg-gold/15 px-2.5 py-0.5 font-bold uppercase tracking-wider text-gold hover:bg-gold/25"
                      >
                        ← Back to Season 1 Champions
                      </button>
                    );
                  }
                  return null;
                })()}
                <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  SQLite Live Sync
                </span>
                {backendConnected &&
                  (authUser?.role === 'ADMIN' ? (
                    <button
                      type="button"
                      onClick={() => void handleOperatorLogout()}
                      title="Auctioneer authenticated — all bids & sales save to SQLite"
                      className="inline-flex items-center gap-1.5 rounded-sm border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-0.5 font-bold uppercase tracking-wider text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <Unlock className="h-3 w-3" />
                      Auctioneer Saving ({authUser.username})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 font-bold uppercase tracking-wider text-amber-200 hover:bg-amber-500/25"
                    >
                      <Lock className="h-3 w-3" />
                      Unlock Auctioneer to Save
                    </button>
                  ))}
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
                onSelectTournament={(tid) => setSelectedTournamentId(tid)}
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
                liveAuctionState={state}
                onSelectPlayer={(pid) => setCentralPlayerId(pid)}
                onSelectTeam={(tid) => setCentralTeamId(tid)}
                onOpenInteractiveArena={() => navigate('arena')}
                onOpenResults={() => navigate('results')}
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
              lobbyProfiles={lobbyProfiles}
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
              lobbyProfiles={lobbyProfiles}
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

      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-sm border border-outline-strong bg-surface-secondary p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="h-5 w-5" />
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em]">
                AUCTIONEER AUTHENTICATION
              </div>
            </div>
            <h3 className="mt-1 font-headline text-2xl font-bold uppercase text-on-surface">
              UNLOCK SQLITE SAVING
            </h3>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-on-surface-muted">
              Sign in as Tournament Operator / Admin so every wheel spin, bid, coin flip, and player sale commits persistently into SQLite.
            </p>
            <form onSubmit={handleOperatorLogin} className="mt-4 space-y-3">
              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-on-surface-muted">
                  Username
                </label>
                <input
                  type="text"
                  value={authUsername}
                  onChange={(e) => setAuthUsername(e.target.value)}
                  required
                  className="broadcast-input mt-1 w-full px-3 py-1.5 font-mono text-xs"
                  placeholder="admin"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-on-surface-muted">
                  Password
                </label>
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  required
                  autoFocus
                  className="broadcast-input mt-1 w-full px-3 py-1.5 font-mono text-xs"
                  placeholder="Enter admin password"
                />
              </div>
              {authError && (
                <div className="rounded-sm border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 font-mono text-[11px] text-red-300">
                  {authError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="rounded-sm border border-outline bg-surface px-3 py-1.5 font-mono text-xs font-bold uppercase text-on-surface-muted hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="rounded-sm bg-primary px-4 py-1.5 font-mono text-xs font-bold uppercase text-on-primary hover:opacity-90 disabled:opacity-50"
                >
                  {authBusy ? 'Signing In...' : 'Unlock & Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastBanner toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
