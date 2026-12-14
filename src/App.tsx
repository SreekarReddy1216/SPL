import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { BroadcastHeader } from './components/BroadcastHeader';
import { ResetDialog } from './components/ResetDialog';
import { ToastBanner, type ToastItem } from './components/ToastBanner';
import {
  cloneDefaultState,
  loadAuctionState,
  saveAuctionState,
} from './data/defaultState';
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
import {
  createInitialGameAnalyticsState,
  loadGameAnalyticsState,
  saveGameAnalyticsState,
} from './data/gameAnalyticsSeed';
import type { GameAnalyticsState } from './types/gameAnalytics';
import { PlayerRankings } from './pages/PlayerRankings';
import { RandomSelection } from './pages/RandomSelection';
import { TeamRosters } from './pages/TeamRosters';
import { TournamentHome } from './pages/TournamentHome';
import { playAuctionCompleteCue } from './utils/sound';
import type {
  ActionResult,
  AuctionState,
  GlobalBidIncrement,
  ScreenRoute,
  SoundSettings,
  TeamId,
} from './types/auction';

const VALID_ROUTES: ScreenRoute[] = [
  'home',
  'setup',
  'rankings',
  'selection',
  'arena',
  'rosters',
  'analytics',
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
  const [history, setHistory] = useState<HistoryState>(() => ({
    past: [],
    present: loadAuctionState(),
    future: [],
  }));
  const [route, setRoute] = useState<ScreenRoute>(() => readRouteFromHash());
  const [resetOpen, setResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [gameAnalytics, setGameAnalytics] = useState<GameAnalyticsState>(() =>
    loadGameAnalyticsState()
  );

  const state = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const prevStatusRef = useRef(state.status);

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

  useEffect(() => {
    const saved = saveAuctionState(state);
    if (!saved.ok && saved.error) {
      notify('error', saved.error);
    }
  }, [state, notify]);

  useEffect(() => {
    saveGameAnalyticsState(gameAnalytics);
  }, [gameAnalytics]);

  // Play auction completion sound cue once when transitioning into COMPLETED
  useEffect(() => {
    if (prevStatusRef.current !== 'COMPLETED' && state.status === 'COMPLETED') {
      playAuctionCompleteCue(state.soundSettings);
    }
    prevStatusRef.current = state.status;
  }, [state.status, state.soundSettings]);

  useEffect(() => {
    const onHashChange = () => {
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
      options?: { recordHistory?: boolean; showSuccessToast?: string }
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
      adminPin: prev.adminPin,
    }));
    setResetOpen(false);
    notify('success', 'Auction reset to official SheraaAss Premier League defaults.');
  };

  const handleUpdateTournamentInfo = (title: string, tagline: string) => {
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
    notify('success', 'Tournament branding updated.');
  };

  const handleUpdateTeamInfo = (
    teamId: TeamId,
    name: string,
    captain: string,
    captainAvatar?: string
  ) => {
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
    notify('success', `${name} profile updated.`);
  };

  const handleUpdatePlayer = (
    playerId: string,
    updates: { name?: string; avatar?: string }
  ) => {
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
    notify('success', 'Player profile saved.');
  };

  const handleSaveSetup = (nextState: AuctionState): { ok: boolean; error?: string } => {
    const check = validateConfiguration(nextState.config, nextState.teams, nextState.players);
    if (!check.valid) {
      return { ok: false, error: check.errors[0] };
    }
    commitState(() => nextState);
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
      showSuccessToast: 'Auction paused by Admin.',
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

        <AnimatePresence mode="wait">
          <motion.div
            key={route}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col"
          >
            {route === 'home' && (
              <TournamentHome
                state={state}
                onNavigate={navigate}
                onUpdateTournamentInfo={handleUpdateTournamentInfo}
                onUpdateTeamInfo={handleUpdateTeamInfo}
              />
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

            {route === 'analytics' && (
              <AnalyticsPage state={state} onNavigate={navigate} onNotify={notify} />
            )}

            {route === 'game-analytics' && (
              <GameAnalyticsPage
                state={gameAnalytics}
                onUpdateState={setGameAnalytics}
                onResetAll={() => {
                  const seed = createInitialGameAnalyticsState();
                  setGameAnalytics(seed);
                  notify('info', 'Restored official Team Ace vs INTREPID Match 1–2 seed data.');
                }}
                onNotify={notify}
              />
            )}

            {route === 'results' && <FinalResults state={state} onNotify={notify} />}
          </motion.div>
        </AnimatePresence>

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
