import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { BroadcastHeader } from './components/BroadcastHeader';
import { ResetDialog } from './components/ResetDialog';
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
  validateConfiguration,
} from './engine/auctionEngine';
import { AdminSetup } from './pages/AdminSetup';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { FinalResults } from './pages/FinalResults';
import { GameAnalyticsPage } from './pages/GameAnalyticsPage';
import { LiveAuctionArena } from './pages/LiveAuctionArena';
import { AuctionsAndRostersView } from './components/league/AuctionsAndRostersView';
import { CentralPlayerModal } from './components/league/CentralPlayerModal';
import { CentralTeamModal } from './components/league/CentralTeamModal';
import { LeagueAdminConsole } from './components/league/LeagueAdminConsole';
import { LeagueTournamentViews } from './components/league/LeagueTournamentViews';
import { MarketAndValuationView } from './components/league/MarketAndValuationView';
import { TournamentsAndHistoryView } from './components/league/TournamentsAndHistoryView';
import { LoadingSkeletonGrid, StatusNotice } from './components/ui/BroadcastPrimitives';
import {
  buildStaticFallbackSnapshot,
  dispatchLiveAuctionActionApi,
  fetchCurrentUser,
  fetchLeagueSnapshot,
  fetchLiveAuctionApi,
  leagueSnapshotToGameAnalyticsState,
  subscribeLeagueRealtime,
  updateMatchApi,
  uploadMediaApi,
  type LiveAuctionActionClientPayload,
} from './services/leagueApi';
import type { AuthUser, LeagueSnapshot } from './types/league';
import { createInitialGameAnalyticsState } from './data/gameAnalyticsSeed';
import type { GameAnalyticsState } from './types/gameAnalytics';
import { PlayerRankings } from './pages/PlayerRankings';
import { RandomSelection } from './pages/RandomSelection';
import { TeamRosters } from './pages/TeamRosters';
import { playAuctionCompleteCue } from './utils/sound';
import type {
  ActionResult,
  AuctionState,
  GlobalBidIncrement,
  ScreenRoute,
  SoundSettings,
  TeamId,
} from './types/auction';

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
  'admin',
  'setup',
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
  const [offlineGameAnalytics, setOfflineGameAnalytics] = useState<GameAnalyticsState>(() =>
    createInitialGameAnalyticsState()
  );
  const [leagueSnapshot, setLeagueSnapshot] = useState<LeagueSnapshot>(() =>
    buildStaticFallbackSnapshot()
  );
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>('tour_spl_s1');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [centralPlayerId, setCentralPlayerId] = useState<string | null>(null);
  const [centralTeamId, setCentralTeamId] = useState<string | null>(null);
  const [serverCanUndo, setServerCanUndo] = useState(false);
  const [serverCanRedo, setServerCanRedo] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [analyticsSubTab, setAnalyticsSubTab] = useState<'combat' | 'finance' | 'series'>('combat');

  const state = history.present;
  const canUndo = leagueSnapshot.backendConnected
    ? serverCanUndo || history.past.length > 0
    : history.past.length > 0;
  const canRedo = leagueSnapshot.backendConnected
    ? serverCanRedo || history.future.length > 0
    : history.future.length > 0;
  const prevStatusRef = useRef(state.status);
  const liveVersionRef = useRef<number>(1);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const soundRef = useRef<SoundSettings>(state.soundSettings);
  soundRef.current = state.soundSettings;
  const selectedTournamentRef = useRef(selectedTournamentId);
  selectedTournamentRef.current = selectedTournamentId;
  const backendConnectedRef = useRef(leagueSnapshot.backendConnected);
  backendConnectedRef.current = leagueSnapshot.backendConnected;
  const authUserRef = useRef(authUser);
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

  const enqueueBackendActions = useCallback(
    (payloads: LiveAuctionActionClientPayload[], tournamentId?: string) => {
      const targetTourId = tournamentId ?? selectedTournamentRef.current;
      if (!backendConnectedRef.current || payloads.length === 0) return;

      syncChainRef.current = syncChainRef.current
        .then(async () => {
          for (const rawPayload of payloads) {
            const payload = {
              ...rawPayload,
              expectedVersion: liveVersionRef.current,
            } as LiveAuctionActionClientPayload;
            const res = await dispatchLiveAuctionActionApi(targetTourId, payload);
            liveVersionRef.current = res.session.version;
            setLeagueSnapshot(res.snapshot);
            applyServerLiveSession(res.session);
          }
        })
        .catch(async (err: any) => {
          if (err?.status === 409 && err?.payload?.session) {
            applyServerLiveSession(err.payload.session, true);
            const snap = await fetchLeagueSnapshot();
            setLeagueSnapshot(snap);
            const id = `toast-conflict-${Date.now()}`;
            setToasts((prev) => [
              ...prev.slice(-3),
              {
                id,
                type: 'error',
                message: 'Concurrent auction update detected — synced latest SQLite state.',
              },
            ]);
            return;
          }
          // Resync cleanly with backend truth if an action was rejected
          try {
            const [live, snap] = await Promise.all([
              fetchLiveAuctionApi(targetTourId),
              fetchLeagueSnapshot(),
            ]);
            setLeagueSnapshot(snap);
            applyServerLiveSession(live.session, true);
          } catch {
            // ignore resync error when backend unreachable
          }
          const id = `toast-sync-err-${Date.now()}`;
          setToasts((prev) => [
            ...prev.slice(-3),
            {
              id,
              type: 'error',
              message: err?.message || 'Auction action rejected by SQLite backend.',
            },
          ]);
        });
    },
    [applyServerLiveSession]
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
    let active = true;
    void refreshLeagueState();
    fetchCurrentUser().then((user) => {
      if (active) setAuthUser(user);
    });

    const unsubscribe = subscribeLeagueRealtime((msg) => {
      void refreshLeagueState();
      notify('info', `Live Update: ${msg}`);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [notify, refreshLeagueState]);

  // Reload SQLite live auction session when switching tournament season
  useEffect(() => {
    if (!leagueSnapshot.backendConnected) return;
    let active = true;
    fetchLiveAuctionApi(selectedTournamentId)
      .then((res) => {
        if (active && res?.session) {
          applyServerLiveSession(res.session, true);
        }
      })
      .catch(() => {
        // ignore if tournament has no live session
      });
    return () => {
      active = false;
    };
  }, [selectedTournamentId, leagueSnapshot.backendConnected, applyServerLiveSession]);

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
      return 'Admin sign-in in #admin required to modify SQLite auction state.';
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
  }, [notify, ensureAdminIfConnected, enqueueBackendActions]);

  const handleRedo = useCallback(() => {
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
  }, [notify, ensureAdminIfConnected, enqueueBackendActions]);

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
      adminPin: prev.adminPin,
    }));
    setResetOpen(false);
    notify('success', 'Auction reset to official SheraaAss Premier League defaults.');
  };

  const handleUpdateTournamentInfo = (title: string, tagline: string) => {
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
    commitState((prev) => ({
      ...prev,
      tournamentTitle: title,
      tournamentTagline: tagline,
      config: {
        ...prev.config,
        leagueName: title,
        tagline,
      },
    }));
    enqueueBackendActions([{ type: 'UPDATE_BRANDING', title, tagline }]);
    notify('success', 'Tournament branding updated.');
  };

  const handleUpdateTeamInfo = (
    teamId: TeamId,
    name: string,
    captain: string,
    captainAvatar?: string
  ) => {
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
    commitState((prev) => ({
      ...prev,
      teams: {
        ...prev.teams,
        [teamId]: {
          ...prev.teams[teamId],
          name,
          captain,
          ...(captainAvatar !== undefined ? { captainAvatar } : {}),
        },
      },
    }));
    if (backendConnectedRef.current) {
      if (captainAvatar && captainAvatar.startsWith('data:image/')) {
        uploadMediaApi(captainAvatar, `${teamId}_captain`)
          .then((u) => {
            enqueueBackendActions([
              { type: 'UPDATE_TEAM_INFO', teamId, name, captain, captainAvatar: u.url },
            ]);
          })
          .catch((e: any) => notify('error', e?.message || 'Failed to store captain photo in SQLite.'));
      } else {
        enqueueBackendActions([
          { type: 'UPDATE_TEAM_INFO', teamId, name, captain, captainAvatar },
        ]);
      }
    }
    notify('success', `${name} profile updated.`);
  };

  const handleUpdatePlayer = (
    playerId: string,
    updates: { name?: string; avatar?: string }
  ) => {
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return;
    }
    commitState((prev) => {
      const canRename =
        (prev.players.every((p) => p.status === 'AVAILABLE') && prev.status !== 'COMPLETED') ||
        prev.adminEditUnlocked;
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
          .catch((e: any) => notify('error', e?.message || 'Failed to upload player photo to SQLite.'));
      } else {
        enqueueBackendActions([
          { type: 'UPDATE_PLAYER', playerId, updates },
        ]);
      }
    }
    notify('success', 'Player profile saved.');
  };

  const handleSaveSetup = (nextState: AuctionState): { ok: boolean; error?: string } => {
    const authErr = ensureAdminIfConnected();
    if (authErr) {
      notify('error', authErr);
      return { ok: false, error: authErr };
    }
    const check = validateConfiguration(nextState.config, nextState.teams, nextState.players);
    if (!check.valid) {
      return { ok: false, error: check.errors[0] };
    }
    commitState(() => nextState);
    if (backendConnectedRef.current) {
      const syncSetupAsync = async () => {
        const capAlpha =
          nextState.teams.alpha.captainAvatar?.startsWith('data:image/')
            ? (await uploadMediaApi(nextState.teams.alpha.captainAvatar, 'captain_alpha')).url
            : nextState.teams.alpha.captainAvatar;
        const capBravo =
          nextState.teams.bravo.captainAvatar?.startsWith('data:image/')
            ? (await uploadMediaApi(nextState.teams.bravo.captainAvatar, 'captain_bravo')).url
            : nextState.teams.bravo.captainAvatar;
        const uploadedPlayers = await Promise.all(
          nextState.players.map(async (p) => {
            const avatar = p.avatar?.startsWith('data:image/')
              ? (await uploadMediaApi(p.avatar, `${p.id}_setup`)).url
              : p.avatar;
            return {
              id: p.id,
              name: p.name,
              tier: p.tier,
              basePrice: p.basePrice,
              photo: avatar,
            };
          })
        );
        enqueueBackendActions([
          {
            type: 'SAVE_SETUP',
            nextState: {
              ...nextState,
              teams: {
                alpha: { ...nextState.teams.alpha, captainAvatar: capAlpha },
                bravo: { ...nextState.teams.bravo, captainAvatar: capBravo },
              },
              players: uploadedPlayers.map((up, i) => ({
                ...nextState.players[i],
                avatar: up.photo || nextState.players[i].avatar,
              })),
            },
          },
        ]);
      };
      syncSetupAsync().catch((e: any) =>
        notify('error', e?.message || 'Failed to save setup configuration to SQLite.')
      );
    }
    return { ok: true };
  };

  const handleToggleAdminUnlock = (unlocked: boolean) => {
    replacePresent((prev) => ({ ...prev, adminEditUnlocked: unlocked }));
    notify(
      unlocked ? 'info' : 'success',
      unlocked
        ? 'Admin Edit Mode unlocked (authorized admin controls active).'
        : 'Admin Edit Mode locked.'
    );
  };

  const handleUpdateAdminPin = (pin: string) => {
    replacePresent((prev) => ({ ...prev, adminPin: pin }));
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
      showSuccessToast: 'Auction paused by Admin.',
      serverActions: () => [{ type: 'PAUSE' }],
    });

  const handleResumeAuction = () =>
    runAction((curr) => resumeAuction(curr), {
      recordHistory: false,
      showSuccessToast: 'Auction resumed.',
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
      showSuccessToast: 'Player released and team purse refunded.',
      serverActions: () => [{ type: 'RELEASE_PLAYER', playerId }],
    });

  const handleRemovePlayerFromPool = (playerId: string) =>
    runAction((curr) => removePlayerFromPool(curr, playerId), {
      recordHistory: true,
      showSuccessToast: 'Player removed from pool.',
      serverActions: () => [{ type: 'REMOVE_PLAYER', playerId }],
    });

  const derivedGameAnalytics = leagueSnapshot.backendConnected
    ? leagueSnapshotToGameAnalyticsState(leagueSnapshot, selectedTournamentId)
    : offlineGameAnalytics;

  const handleUpdateGameAnalytics = (next: GameAnalyticsState) => {
    if (!leagueSnapshot.backendConnected) {
      setOfflineGameAnalytics(next);
      return;
    }
    if (authUser?.role !== 'ADMIN') {
      notify('error', 'Admin sign-in in #admin required to modify match telemetry.');
      return;
    }
    // Sync changed matches to SQLite backend
    const changed = next.matches.filter((m) => {
      const prevM = derivedGameAnalytics.matches.find((pm) => pm.id === m.id);
      return !prevM || JSON.stringify(prevM) !== JSON.stringify(m);
    });
    if (changed.length === 0) {
      notify('info', 'No match telemetry changes detected.');
      return;
    }
    Promise.all(
      changed.map(async (m) => {
        const uploadedScreens = await Promise.all(
          (m.screenshots ?? []).map(async (src) =>
            src.startsWith('data:image/')
              ? (await uploadMediaApi(src, `match_${m.matchNumber}_shot`)).url
              : src
          )
        );
        return updateMatchApi(m.id, {
          status: m.status,
          published: m.published,
          scheduledAt: m.date || m.scheduledDayLabel,
          winnerTeamId: m.winnerId,
          mvpPlayerIds: m.mvpPlayerIds,
          notes: m.notes,
          screenshots: uploadedScreens,
          performances: m.playerStats.map((ps) => {
            const pl = next.players.find((x) => x.id === ps.playerId);
            return {
              playerId: ps.playerId,
              teamId: pl?.teamId ?? 'ace',
              eliminations: ps.eliminations,
              damageDealt: ps.damageDealt,
              damageTaken: ps.damageTaken,
              timesEliminated: ps.timesEliminated,
              assists: ps.assists,
              survivalTimeSeconds: ps.survivalTimeSeconds,
              placementContribution: ps.placementContribution,
            };
          }),
        });
      })
    )
      .then((results) => {
        const last = results[results.length - 1];
        if (last?.snapshot) {
          setLeagueSnapshot(last.snapshot);
        }
        notify('success', 'Match scorecard & performances committed to SQLite.');
      })
      .catch((err: any) => {
        notify('error', err?.message || 'Failed to save match telemetry to SQLite.');
      });
  };

  return (
    <MotionConfig reducedMotion="user">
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
        {['home', 'tournaments', 'auctions', 'matches', 'players', 'market', 'analytics'].includes(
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
                <span
                  className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 uppercase tracking-wider ${
                    leagueSnapshot.backendConnected
                      ? 'border-success/35 bg-success/10 text-emerald-300'
                      : 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      leagueSnapshot.backendConnected ? 'bg-success' : 'bg-amber-400'
                    }`}
                  />
                  {leagueSnapshot.backendConnected ? 'SQLite Live Sync' : 'Read-Only Preview'}
                </span>

                <button
                  type="button"
                  onClick={() => navigate('game-analytics')}
                  className="rounded-sm border border-outline bg-surface-card px-2.5 py-0.5 font-bold uppercase tracking-wider text-on-surface-muted transition-colors hover:border-outline-strong hover:text-on-surface"
                >
                  Series Scorecards
                </button>
              </div>
            </div>
          </div>
        )}

        {syncError && (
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

        <AnimatePresence mode="wait">
          <motion.div
            key={route}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col"
          >
            {initialLoading && ['home', 'tournaments', 'auctions', 'matches', 'players', 'market', 'analytics'].includes(route) && (
              <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
                <LoadingSkeletonGrid count={4} />
              </div>
            )}

            {!initialLoading && route === 'home' && (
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

            {!initialLoading && route === 'tournaments' && (
              <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-6">
                <TournamentsAndHistoryView
                  snapshot={leagueSnapshot}
                  selectedTournamentId={selectedTournamentId}
                  onSelectTournament={(tid) => setSelectedTournamentId(tid)}
                  onNavigateToSection={(tab) => navigate(tab as ScreenRoute)}
                />
              </div>
            )}

            {!initialLoading && route === 'auctions' && (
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

            {!initialLoading && route === 'matches' && (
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

            {!initialLoading && route === 'players' && (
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

            {!initialLoading && route === 'market' && (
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

            {!initialLoading && route === 'analytics' && (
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
                      className={`rounded-sm px-3 py-1 transition-colors ${
                        analyticsSubTab === 'combat'
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                    >
                      Team &amp; Combat
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsSubTab('finance')}
                      className={`rounded-sm px-3 py-1 transition-colors ${
                        analyticsSubTab === 'finance'
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                    >
                      Auction Finance
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsSubTab('series')}
                      className={`rounded-sm px-3 py-1 transition-colors ${
                        analyticsSubTab === 'series'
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
                    onNavigateTab={(tab) => navigate(tab as ScreenRoute)}
                  />
                )}
                {analyticsSubTab === 'finance' && (
                  <AnalyticsPage state={state} onNavigate={navigate} onNotify={notify} />
                )}
                {analyticsSubTab === 'series' && (
                  <GameAnalyticsPage
                    state={derivedGameAnalytics}
                    onUpdateState={handleUpdateGameAnalytics}
                    onResetAll={() => {
                      if (leagueSnapshot.backendConnected) {
                        notify('info', 'Season 1 official database records cannot be overwritten locally.');
                        return;
                      }
                      setOfflineGameAnalytics(createInitialGameAnalyticsState());
                      notify('info', 'Restored official Team Ace vs INTREPID Match 1–2 seed data.');
                    }}
                    onNotify={notify}
                  />
                )}
              </div>
            )}

            {route === 'admin' && (
              <div className="mx-auto w-full max-w-7xl px-gutter-md lg:px-gutter-lg py-6">
                <LeagueAdminConsole
                  snapshot={leagueSnapshot}
                  selectedTournamentId={selectedTournamentId}
                  onSelectTournament={(tid) => setSelectedTournamentId(tid)}
                  authUser={authUser}
                  onAuthChange={setAuthUser}
                  onSnapshotUpdate={(next) => setLeagueSnapshot(next)}
                  onOpenInteractiveArena={() => navigate('arena')}
                  onNotify={notify}
                />
              </div>
            )}

            {route === 'setup' && (
              <AdminSetup
                state={state}
                canUndo={canUndo}
                onSaveSetup={handleSaveSetup}
                onToggleAdminUnlock={handleToggleAdminUnlock}
                onUpdateAdminPin={handleUpdateAdminPin}
                onPauseAuction={handlePauseAuction}
                onResumeAuction={handleResumeAuction}
                onSkipActivePlayer={handleSkipActivePlayer}
                onUndo={handleUndo}
                onUpdateSoundSettings={handleUpdateSoundSettings}
                onNavigate={navigate}
                onResetToOfficial={() => setResetOpen(true)}
                onNotify={notify}
              />
            )}

            {route === 'rankings' && (
              <PlayerRankings
                state={state}
                onNavigate={navigate}
                onUpdatePlayer={handleUpdatePlayer}
                onRemovePlayerFromPool={handleRemovePlayerFromPool}
              />
            )}

            {route === 'selection' && (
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

            {route === 'arena' && (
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

            {route === 'rosters' && (
              <TeamRosters
                state={state}
                onNavigate={navigate}
                onReleasePlayer={handleReleasePlayer}
              />
            )}

            {route === 'game-analytics' && (
              <GameAnalyticsPage
                state={derivedGameAnalytics}
                onUpdateState={handleUpdateGameAnalytics}
                onResetAll={() => {
                  if (leagueSnapshot.backendConnected) {
                    notify('info', 'Season 1 official database records cannot be overwritten locally.');
                    return;
                  }
                  setOfflineGameAnalytics(createInitialGameAnalyticsState());
                  notify('info', 'Restored official Team Ace vs INTREPID Match 1–2 seed data.');
                }}
                onNotify={notify}
              />
            )}

            {route === 'results' && <FinalResults state={state} onNotify={notify} />}
          </motion.div>
        </AnimatePresence>

        <CentralPlayerModal
          snapshot={leagueSnapshot}
          playerId={centralPlayerId}
          onClose={() => setCentralPlayerId(null)}
        />

        <CentralTeamModal
          snapshot={leagueSnapshot}
          tournamentId={selectedTournamentId}
          teamId={centralTeamId}
          onClose={() => setCentralTeamId(null)}
          onSelectPlayer={(pid) => setCentralPlayerId(pid)}
        />

        <ResetDialog
          open={resetOpen}
          onCancel={() => setResetOpen(false)}
          onConfirm={handleConfirmReset}
        />

        <ToastBanner toasts={toasts} onDismiss={dismissToast} />
      </div>
    </MotionConfig>
  );
}
