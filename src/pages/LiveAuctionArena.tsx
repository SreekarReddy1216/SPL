import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  GLOBAL_BID_INCREMENTS_INR,
  formatINR,
} from '../config/tournamentConfig';
import { getSeason2TierMeta } from '../engine/season2Economy';
import {
  computeFinancialSnapshot,
  computeTeamLiveBudgetIntelligence,
  evaluateForceBuy,
  getNextValidBid,
  getPurchaseMethodLabel,
  getSlotsPerTeam,
  isOneTeamFull,
  validateBid,
} from '../engine/auctionEngine';
import type { AuctionPlayerProfile } from '../engine/auctionProfileEngine';
import { CelebrationBurst } from '../components/CelebrationBurst';
import { PlayerIntroReveal } from '../components/PlayerIntroReveal';
import { ResilientImage } from '../components/ResilientImage';
import { AuctionAnalytics } from '../components/AuctionAnalytics';
import {
  playBidCue,
  playCoinFlipTickCue,
  playCoinLandedCue,
  playSoldCue,
} from '../utils/sound';
import type {
  ActionResult,
  AuctionState,
  GlobalBidIncrement,
  Player,
  ScreenRoute,
  TeamId,
} from '../types/auction';

interface LiveAuctionArenaProps {
  state: AuctionState;
  lobbyProfiles?: AuctionPlayerProfile[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenReset: () => void;
  onNavigate: (route: ScreenRoute) => void;
  onSelectIncrement: (increment: GlobalBidIncrement) => ActionResult;
  onPlaceBid: (teamId: TeamId, incrementOverride?: GlobalBidIncrement) => ActionResult;
  onFinalizeSale: () => ActionResult;
  onExecuteForceBuy: (winnerId?: TeamId) => ActionResult;
  onAcknowledgeSale: () => ActionResult;
  onAutoCompleteSquad: () => ActionResult;
  onDismissAutoBatch: () => void;
  onPauseAuction: () => ActionResult;
  onResumeAuction: () => ActionResult;
  onSkipActivePlayer: () => ActionResult;
  onQuickDraw: () => ActionResult;
  onReleasePlayer: (playerId: string) => ActionResult;
}

function getPurseBarColor(pctLeft: number): { bar: string; label: string; text: string } {
  if (pctLeft > 50) {
    return { bar: 'bg-success', label: 'Healthy', text: 'text-success' };
  }
  if (pctLeft > 25) {
    return { bar: 'bg-gold', label: 'Getting Low', text: 'text-gold' };
  }
  return { bar: 'bg-error', label: 'Critical', text: 'text-error' };
}

export function LiveAuctionArena({
  state,
  lobbyProfiles,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenReset,
  onNavigate,
  onSelectIncrement,
  onPlaceBid,
  onFinalizeSale,
  onExecuteForceBuy,
  onAcknowledgeSale,
  onAutoCompleteSquad,
  onDismissAutoBatch,
  onPauseAuction,
  onResumeAuction,
  onSkipActivePlayer,
  onQuickDraw,
  onReleasePlayer,
}: LiveAuctionArenaProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmHammerOpen, setConfirmHammerOpen] = useState(false);
  const [confirmForceBuyOpen, setConfirmForceBuyOpen] = useState(false);
  const [confirmSkipOpen, setConfirmSkipOpen] = useState(false);
  const [introModalPlayerId, setIntroModalPlayerId] = useState<string | null>(null);
  const [showLiveAnalytics, setShowLiveAnalytics] = useState(false);
  const [coinFlipAnim, setCoinFlipAnim] = useState<{
    playerName: string;
    playerAvatar: string;
    basePrice: number;
    forcePrice: number;
    winnerId: TeamId;
    winnerName: string;
    wasCoinFlip: boolean;
    reason: string;
    phase: 'flipping' | 'landed';
  } | null>(null);

  const flipTimersRef = useRef<number[]>([]);
  const actionLockRef = useRef(false);
  const prefersReducedMotion = useReducedMotion();

  const clearFlipTimers = () => {
    flipTimersRef.current.forEach((id) => window.clearTimeout(id));
    flipTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearFlipTimers();
      actionLockRef.current = false;
    };
  }, []);

  const fin = computeFinancialSnapshot(state);
  const totalPlayers = state.players.length;
  const slotsPerTeam = getSlotsPerTeam(state);
  const squadCap = slotsPerTeam + (state.config.captainSeparate ? 1 : 0);
  const soldCount = state.players.filter((p) => p.status === 'SOLD').length;
  const activePlayer = state.players.find((p) => p.id === state.activePlayerId) ?? null;
  const activeProfile = activePlayer
    ? lobbyProfiles?.find((p) => p.player.id === activePlayer.id) ?? null
    : null;
  const alpha = state.teams.alpha;
  const bravo = state.teams.bravo;
  const captainsConfigured =
    alpha.captain !== 'TBD' &&
    alpha.captain !== 'TO BE SELECTED' &&
    bravo.captain !== 'TBD' &&
    bravo.captain !== 'TO BE SELECTED';
  const fullCheck = isOneTeamFull(state);

  const isActiveBidding = state.status === 'ACTIVE_BIDDING' && activePlayer !== null;
  const isPlayerReveal = state.status === 'PLAYER_REVEAL' && activePlayer !== null;
  const isSaleModalOpen =
    (state.status === 'SOLD' || state.status === 'FORCE_SOLD') &&
    state.lastSoldRecord !== null;

  const nextBid = isActiveBidding ? getNextValidBid(state) : 0;
  const alphaValidation = isActiveBidding
    ? validateBid(state, 'alpha')
    : { ok: false, bidAmount: 0, incrementUsed: 0, error: undefined };
  const bravoValidation = isActiveBidding
    ? validateBid(state, 'bravo')
    : { ok: false, bidAmount: 0, incrementUsed: 0, error: undefined };

  const forceBuyEval =
    isActiveBidding && state.highestBidder === null
      ? evaluateForceBuy(state)
      : null;

  useEffect(() => {
    setConfirmHammerOpen(false);
    setConfirmForceBuyOpen(false);
    setConfirmSkipOpen(false);
    setFeedback(null);
    actionLockRef.current = false;
  }, [state.activePlayerId, state.status]);

  const handleQuickDrawWithIntro = () => {
    const res = onQuickDraw();
    if (res.ok && res.state.activePlayerId) {
      setIntroModalPlayerId(res.state.activePlayerId);
    }
  };

  const handleBid = (teamId: TeamId, incrementOverride?: GlobalBidIncrement) => {
    if (coinFlipAnim || actionLockRef.current) return;
    const res = onPlaceBid(teamId, incrementOverride);
    if (!res.ok && res.error) {
      setFeedback(res.error);
      return;
    }
    setFeedback(null);
    playBidCue(state.soundSettings);
  };

  const handleConfirmHammerSold = () => {
    if (actionLockRef.current || coinFlipAnim) return;
    actionLockRef.current = true;
    setConfirmHammerOpen(false);
    const res = onFinalizeSale();
    actionLockRef.current = false;
    if (!res.ok && res.error) {
      setFeedback(res.error);
      return;
    }
    setFeedback(null);
    playSoldCue(state.soundSettings, false);
  };

  const handleOpenForceBuyConfirm = () => {
    if (!isActiveBidding || state.highestBidder !== null || coinFlipAnim || actionLockRef.current) {
      return;
    }
    const evalCheck = evaluateForceBuy(state);
    if (!evalCheck.chosenTeam) {
      setFeedback(evalCheck.error || 'Neither team is eligible for Force Buy.');
      return;
    }
    setFeedback(null);
    setConfirmForceBuyOpen(true);
  };

  const handleExecuteForceBuyConfirmed = () => {
    if (!activePlayer || state.highestBidder !== null || coinFlipAnim || actionLockRef.current) {
      return;
    }
    // Validate eligibility and decide winner synchronously before animation
    const evalResult = evaluateForceBuy(state);
    if (!evalResult.chosenTeam) {
      setConfirmForceBuyOpen(false);
      setFeedback(evalResult.error || 'Force Buy validation failed.');
      return;
    }

    actionLockRef.current = true;
    setConfirmForceBuyOpen(false);
    setFeedback(null);

    const winnerId = evalResult.chosenTeam;
    const winnerName = state.teams[winnerId].name;

    if (!evalResult.wasCoinFlip) {
      // Only 1 team eligible: skip coin flip and explain why, then commit atomically
      const res = onExecuteForceBuy(winnerId);
      actionLockRef.current = false;
      if (!res.ok && res.error) {
        setFeedback(res.error);
        return;
      }
      playSoldCue(state.soundSettings, true);
      return;
    }

    // Both teams eligible: run cinematic 3D coin flip locked to winnerId,
    // and commit transaction atomically only when coin lands.
    clearFlipTimers();
    setCoinFlipAnim({
      playerName: activePlayer.name,
      playerAvatar: activePlayer.avatar,
      basePrice: activePlayer.basePrice,
      forcePrice: evalResult.forcePrice,
      winnerId,
      winnerName,
      wasCoinFlip: true,
      reason: evalResult.reason,
      phase: 'flipping',
    });

    const flipDuration = prefersReducedMotion ? 500 : 1700;
    const finishDelay = prefersReducedMotion ? 900 : 2600;

    if (!prefersReducedMotion) {
      [90, 240, 410, 600, 810, 1040, 1300].forEach((delay, i) => {
        const t = window.setTimeout(() => {
          playCoinFlipTickCue(state.soundSettings, i);
        }, delay);
        flipTimersRef.current.push(t);
      });
    }

    const landTimer = window.setTimeout(() => {
      playCoinLandedCue(state.soundSettings);
      setCoinFlipAnim((prev) => (prev ? { ...prev, phase: 'landed' } : null));
    }, flipDuration);
    flipTimersRef.current.push(landTimer);

    const finishTimer = window.setTimeout(() => {
      setCoinFlipAnim(null);
      const res = onExecuteForceBuy(winnerId);
      actionLockRef.current = false;
      if (!res.ok && res.error) {
        setFeedback(res.error);
      } else {
        playSoldCue(state.soundSettings, true);
      }
    }, finishDelay);
    flipTimersRef.current.push(finishTimer);
  };

  const handleCloseSaleModal = () => {
    const res = onAcknowledgeSale();
    if (!res.ok) return;
    if (res.state.autoAssignedBatch && res.state.autoAssignedBatch.length > 0) {
      onDismissAutoBatch();
    }
    if (res.state.status === 'COMPLETED') {
      onNavigate('results');
    } else {
      onNavigate('selection');
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!isActiveBidding || confirmHammerOpen || confirmForceBuyOpen || coinFlipAnim || isSaleModalOpen) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === '1' || key === 'a') {
        e.preventDefault();
        handleBid('alpha');
      } else if (key === '2' || key === 'b') {
        e.preventDefault();
        handleBid('bravo');
      } else if (key === 'h' && state.highestBidder !== null) {
        e.preventDefault();
        setConfirmHammerOpen(true);
      } else if (key === 'f' && state.highestBidder === null) {
        e.preventDefault();
        handleOpenForceBuyConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const renderRosterSlots = (teamId: TeamId) => {
    const team = state.teams[teamId];
    return (
      <ul className="flex flex-col gap-gutter-xs">
        <li className="px-gutter-sm py-gutter-xs bg-surface-secondary border border-outline-strong rounded-sm flex items-center justify-between gap-gutter-xs">
          <div className="flex items-center gap-gutter-xs min-w-0">
            <ResilientImage
              src={team.captainAvatar}
              alt={team.captain}
              fallbackLabel={team.captain}
              className="w-7 h-7 rounded-sm object-cover border border-outline-strong shrink-0"
            />
            <span className="font-body text-body-md text-on-surface font-semibold truncate">
              {team.captain}
            </span>
          </div>
          <span className="font-label text-label-sm uppercase text-primary shrink-0">CAPTAIN</span>
        </li>
        {Array.from({ length: slotsPerTeam }).map((_, idx) => {
          const pid = team.players[idx];
          const p = pid ? state.players.find((pl) => pl.id === pid) ?? null : null;
          if (p) {
            return (
              <motion.li
                key={p.id}
                initial={{ opacity: 0, x: teamId === 'alpha' ? -10 : 10, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 26 }}
                className="px-gutter-sm py-gutter-xs bg-surface border border-outline rounded-sm flex items-center justify-between gap-gutter-xs"
              >
                <div className="flex items-center gap-gutter-xs min-w-0">
                  <ResilientImage
                    src={p.avatar}
                    alt={p.name}
                    fallbackLabel={p.name}
                    className="w-7 h-7 rounded-sm object-cover border border-outline-strong shrink-0"
                  />
                  <span className="font-headline text-headline-sm uppercase text-on-surface truncate">
                    {p.name}
                  </span>
                </div>
                <div className="flex items-center gap-gutter-xs shrink-0">
                  <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                    {p.soldPrice ? formatINR(p.soldPrice) : ''}
                  </span>
                  {state.adminEditUnlocked && state.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => onReleasePlayer(p.id)}
                      title={`Release ${p.name} from ${team.name} & refund purse`}
                      aria-label={`Release ${p.name} from ${team.name}`}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-sm bg-surface-elevated border border-outline-strong text-on-surface-muted hover:text-on-secondary hover:bg-secondary hover:border-secondary transition-colors duration-state-change"
                    >
                      <span className="material-symbols-outlined text-label-lg">close</span>
                    </button>
                  )}
                </div>
              </motion.li>
            );
          }
          return (
            <li
              key={`empty-${teamId}-${idx}`}
              className="px-gutter-sm py-gutter-xs bg-surface/50 border border-outline border-dashed rounded-sm flex items-center justify-between text-on-surface-muted"
            >
              <span className="font-label text-label-sm uppercase">Draft Slot {idx + 1}</span>
              <span className="font-mono text-mono-sm">—</span>
            </li>
          );
        })}
      </ul>
    );
  };

  const renderTeamPanel = (teamId: TeamId) => {
    const isAlpha = teamId === 'alpha';
    const team = isAlpha ? alpha : bravo;
    const spent = isAlpha ? fin.alphaSpent : fin.bravoSpent;
    const purse = isAlpha ? fin.alphaPurse : fin.bravoPurse;
    const startPurse = isAlpha ? fin.alphaStartingPurse : fin.bravoStartingPurse;
    const isLeading = state.highestBidder === teamId;
    const liveHold = isLeading ? state.currentBid : 0;
    const effectiveLeft = Math.max(0, purse - liveHold);
    const pctLeft = startPurse > 0 ? Math.round((effectiveLeft / startPurse) * 100) : 0;
    const barHealth = getPurseBarColor(pctLeft);
    const validation = isAlpha ? alphaValidation : bravoValidation;
    const remainingSlots = Math.max(0, slotsPerTeam - team.players.length);
    const isTeamFull = team.players.length >= slotsPerTeam;
    const isOnlyEligible = fullCheck.oneFull && fullCheck.openTeamId === teamId;

    return (
      <section
        aria-label={team.name}
        className={`lg:col-span-3 ${isAlpha ? 'order-2 lg:order-1' : 'order-3'} bg-surface-card border-2 ${
          isAlpha ? 'border-team-alpha' : 'border-team-bravo'
        } rounded-sm p-gutter-md flex flex-col justify-between gap-gutter-md transition-shadow duration-200 ${
          isLeading
            ? isAlpha
              ? 'shadow-[0_0_28px_-4px_rgba(46,124,246,0.65)]'
              : 'shadow-[0_0_28px_-4px_rgba(240,90,40,0.65)]'
            : ''
        } ${isTeamFull ? 'opacity-90' : ''}`}
      >
        <div className="flex flex-col gap-gutter-sm">
          {/* Team Identity + Captain Portrait + Status */}
          <div className="flex items-center justify-between border-b border-outline pb-gutter-sm gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <ResilientImage
                src={team.logo || team.captainAvatar}
                alt={team.name}
                fallbackLabel={team.name}
                className={`w-12 h-12 rounded-sm border ${
                  isAlpha ? 'border-team-alpha' : 'border-team-bravo'
                } object-cover shrink-0`}
              />
              <div className="min-w-0">
                <h2 className="font-headline text-headline-md uppercase text-on-surface leading-none truncate">
                  {team.name}
                </h2>
                <p className="font-body text-body-md text-on-surface-muted truncate">
                  Capt: {team.captain}
                </p>
              </div>
            </div>
            {isTeamFull ? (
              <span className="px-gutter-xs py-1 rounded-sm bg-surface-elevated border border-outline-strong text-on-surface-muted font-label text-[10px] uppercase shrink-0">
                LOCKED 4/4
              </span>
            ) : isLeading ? (
              <motion.span
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className={`px-gutter-xs py-gutter-xs rounded-sm font-label text-label-sm uppercase shrink-0 ${
                  isAlpha
                    ? 'bg-team-alpha text-on-team-alpha'
                    : 'bg-team-bravo text-on-team-bravo'
                }`}
              >
                LEADING
              </motion.span>
            ) : isOnlyEligible ? (
              <span className="px-gutter-xs py-1 rounded-sm bg-gold-container border border-gold text-on-gold-container font-label text-[10px] uppercase shrink-0">
                ONLY ELIGIBLE
              </span>
            ) : (
              <span className="px-gutter-xs py-1 rounded-sm bg-surface-secondary border border-outline text-success font-label text-[10px] uppercase shrink-0">
                ELIGIBLE
              </span>
            )}
          </div>

          {/* Real-Time Financial Readout */}
          <div className="flex flex-col gap-gutter-xs bg-surface-secondary p-gutter-sm rounded-sm border border-outline">
            <div className="flex items-center justify-between font-mono text-mono-sm text-on-surface-muted tabular-nums">
              <span>Start: {formatINR(startPurse)}</span>
              <span className={barHealth.text}>{pctLeft}% • {barHealth.label}</span>
            </div>

            <div className="flex items-baseline justify-between gap-gutter-xs min-w-0">
              <span className="font-label text-label-sm uppercase text-on-surface-muted">
                {spent > 0 ? `${formatINR(startPurse)} →` : 'Remaining'}
              </span>
              <motion.span
                key={`${teamId}-left-${effectiveLeft}`}
                initial={{ scale: 1.12, color: isAlpha ? '#2E7CF6' : '#F05A28' }}
                animate={{ scale: 1, color: '#FFFFFF' }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                className="font-mono text-mono-lg text-on-surface tabular-nums origin-right"
              >
                {formatINR(effectiveLeft)}
              </motion.span>
            </div>

            {/* Purse Utilization Bar (Green / Yellow / Red) */}
            <div className="w-full h-2.5 bg-surface rounded-sm overflow-hidden flex border border-outline">
              <motion.div
                className={`h-full ${barHealth.bar}`}
                initial={false}
                animate={{ width: `${pctLeft}%` }}
                transition={{ type: 'spring', stiffness: 280, damping: 28 }}
              />
            </div>

            <div className="flex items-center justify-between gap-gutter-xs border-t border-outline pt-gutter-xs mt-0.5 font-mono text-mono-sm tabular-nums">
              <span className="text-on-surface-muted">
                Spent: <strong className="text-on-surface">{formatINR(spent)}</strong>
              </span>
              <span className="text-on-surface-muted">
                Slots Left: <strong className="text-on-surface">{remainingSlots}</strong>
              </span>
            </div>

            {(() => {
              const intel = computeTeamLiveBudgetIntelligence(state, teamId);
              return (
                <div className="border-t border-outline pt-1.5 font-mono text-[11px] tabular-nums space-y-1">
                  <div className="flex items-center justify-between text-on-surface-muted">
                    <span>Avg / Open Slot</span>
                    <strong className="text-emerald-300">
                      {remainingSlots > 0 ? formatINR(intel.avgBudgetPerRemainingSlot) : 'Squad Full'}
                    </strong>
                  </div>
                  {isActiveBidding && remainingSlots > 0 && state.highestBidder !== teamId && (
                    <div className="flex items-center justify-between text-on-surface-muted">
                      <span>Projected Spend (Bid)</span>
                      <strong className="text-on-surface">{formatINR(intel.projectedSpendingAfterBid)}</strong>
                    </div>
                  )}
                  {intel.budgetWarning && (
                    <div className="rounded-sm border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                      {intel.budgetWarning}
                    </div>
                  )}
                </div>
              );
            })()}

            {isLeading && (
              <div className="flex items-center justify-between text-gold font-mono text-mono-sm tabular-nums border-t border-outline pt-1">
                <span>Current Highest Bid</span>
                <span>{formatINR(state.currentBid)}</span>
              </div>
            )}
          </div>

          {/* Squad Roster */}
          <div>
            <div className="flex items-center justify-between mb-gutter-xs">
              <span className="font-label text-label-sm uppercase text-on-surface-muted">
                Players ({team.players.length}/{slotsPerTeam})
              </span>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                Squad {team.players.length + 1}/{squadCap}
              </span>
            </div>
            {renderRosterSlots(teamId)}
          </div>
        </div>

        {/* Team Bidding Controls: Opening Bid OR 3 Global Increment Bid Buttons (+5Cr / +2Cr / +1Cr) */}
        <div className="flex flex-col gap-gutter-xs">
          {isActiveBidding && !validation.ok && validation.error && (
            <p className="text-xs font-body text-on-surface-muted bg-surface-secondary border border-outline rounded-sm px-2 py-1">
              {validation.error}
            </p>
          )}

          {!isActiveBidding ? (
            <button
              type="button"
              disabled
              className={`w-full py-gutter-md px-gutter-md rounded-sm font-label text-label-lg uppercase tracking-wider opacity-35 cursor-not-allowed ${
                isAlpha
                  ? 'bg-team-alpha text-on-team-alpha'
                  : 'bg-team-bravo text-on-team-bravo'
              }`}
            >
              BID FOR {team.name}
            </button>
          ) : state.highestBidder === null ? (
            <motion.button
              type="button"
              disabled={!validation.ok || Boolean(coinFlipAnim)}
              whileHover={validation.ok ? { y: -1, scale: 1.02 } : undefined}
              whileTap={validation.ok ? { scale: 0.96 } : undefined}
              onClick={() => handleBid(teamId)}
              title={validation.error || `Open bidding for ${team.name} at base price`}
              className={`stage-sheen w-full py-gutter-md px-gutter-md rounded-sm font-label text-label-lg uppercase tracking-wider hover:opacity-95 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity duration-state-change whitespace-nowrap ${
                isAlpha
                  ? 'bg-team-alpha text-on-team-alpha'
                  : 'bg-team-bravo text-on-team-bravo'
              }`}
            >
              OPEN BID {formatINR(activePlayer.basePrice)}
            </motion.button>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {GLOBAL_BID_INCREMENTS_INR.map((inc) => {
                const check = validateBid(state, teamId, inc);
                const isSelectedInc = state.selectedIncrement === inc;
                return (
                  <motion.button
                    key={inc}
                    type="button"
                    disabled={!check.ok || Boolean(coinFlipAnim)}
                    whileHover={check.ok ? { y: -1, scale: 1.03 } : undefined}
                    whileTap={check.ok ? { scale: 0.95 } : undefined}
                    onClick={() => handleBid(teamId, inc)}
                    title={
                      check.error ||
                      `Bid ${formatINR(check.bidAmount)} (+${formatINR(inc)}) for ${team.name}`
                    }
                    className={`py-2 px-1.5 rounded-sm font-mono text-mono-sm font-bold flex flex-col items-center justify-center leading-tight transition-all duration-state-change disabled:opacity-30 disabled:cursor-not-allowed ${
                      isAlpha
                        ? 'bg-team-alpha text-on-team-alpha'
                        : 'bg-team-bravo text-on-team-bravo'
                    } ${isSelectedInc ? 'ring-2 ring-white/90' : 'opacity-90 hover:opacity-100'}`}
                  >
                    <span>+{formatINR(inc)}</span>
                    <span className="text-[11px] opacity-90 tabular-nums">
                      {formatINR(check.bidAmount)}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-lg pb-28 lg:pb-gutter-lg flex flex-col gap-gutter-lg">
      {/* Permanently Visible Real-Time Team Money Left Bar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-surface-secondary border border-outline-strong rounded-sm px-gutter-md py-gutter-sm">
        <div className="flex flex-wrap items-center gap-gutter-md">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            Live Team Money Left
          </span>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-card border border-team-alpha/60 rounded-sm">
              <span className="font-label text-label-sm uppercase text-team-alpha">{alpha.name}:</span>
              <motion.span
                key={`top-alpha-${fin.alphaPurse}`}
                initial={{ scale: 1.12, opacity: 0.7 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.2 }}
                className="font-mono text-mono-sm text-on-surface tabular-nums font-bold"
              >
                {formatINR(fin.alphaPurse)}
              </motion.span>
              <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
                ({alpha.players.length}/{slotsPerTeam})
              </span>
            </div>
            <div className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-card border border-team-bravo/60 rounded-sm">
              <span className="font-label text-label-sm uppercase text-team-bravo">{bravo.name}:</span>
              <motion.span
                key={`top-bravo-${fin.bravoPurse}`}
                initial={{ scale: 1.12, opacity: 0.7 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.2 }}
                className="font-mono text-mono-sm text-on-surface tabular-nums font-bold"
              >
                {formatINR(fin.bravoPurse)}
              </motion.span>
              <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
                ({bravo.players.length}/{slotsPerTeam})
              </span>
            </div>
            <span className="hidden md:inline-block font-mono text-mono-sm text-on-surface-muted tabular-nums">
              Combined Left: {formatINR(fin.leagueRemainingBudget)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-xs">
          {state.status !== 'COMPLETED' && (
            <button
              type="button"
              disabled={Boolean(coinFlipAnim)}
              onClick={state.isPaused ? onResumeAuction : onPauseAuction}
              title={state.isPaused ? 'Resume live auction' : 'Pause live auction'}
              className={`inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-sm border font-label text-label-sm uppercase whitespace-nowrap transition-colors duration-state-change ${
                state.isPaused
                  ? 'bg-success text-on-success border-success'
                  : 'bg-surface-card border-outline-strong text-gold hover:border-gold'
              }`}
            >
              <span className="material-symbols-outlined text-body-lg">
                {state.isPaused ? 'play_arrow' : 'pause'}
              </span>
              <span>{state.isPaused ? 'Resume' : 'Pause'}</span>
            </button>
          )}
          {activePlayer && (
            <button
              type="button"
              disabled={Boolean(coinFlipAnim)}
              onClick={() => setConfirmSkipOpen(true)}
              title="Skip active player and return to wheel pool"
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-body-lg">skip_next</span>
              <span>Skip</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLiveAnalytics((v) => !v)}
            title="Toggle Live Auction Analytics"
            className={`inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-sm border font-label text-label-sm uppercase whitespace-nowrap transition-colors ${
              showLiveAnalytics
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-card border-outline-strong text-on-surface hover:border-primary'
            }`}
          >
            <span className="material-symbols-outlined text-body-lg">analytics</span>
            <span>Analytics</span>
          </button>
          <motion.button
            type="button"
            disabled={!canUndo || Boolean(coinFlipAnim) || state.status === 'COMPLETED'}
            whileTap={canUndo && state.status !== 'COMPLETED' ? { scale: 0.95 } : undefined}
            onClick={onUndo}
            title={state.status === 'COMPLETED' ? 'Auction finalized — read-only' : 'Undo most recent action (Ctrl+Z)'}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-body-lg">undo</span>
            <span>Undo</span>
          </motion.button>
          <motion.button
            type="button"
            disabled={!canRedo || Boolean(coinFlipAnim) || state.status === 'COMPLETED'}
            whileTap={canRedo && state.status !== 'COMPLETED' ? { scale: 0.95 } : undefined}
            onClick={onRedo}
            title={state.status === 'COMPLETED' ? 'Auction finalized — read-only' : 'Redo last undone action (Ctrl+Y)'}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-body-lg">redo</span>
            <span>Redo</span>
          </motion.button>
          <motion.button
            type="button"
            disabled={Boolean(coinFlipAnim) || state.status === 'COMPLETED'}
            whileTap={state.status !== 'COMPLETED' ? { scale: 0.95 } : undefined}
            onClick={onOpenReset}
            title={state.status === 'COMPLETED' ? 'Auction finalized — read-only' : 'Reset auction (requires confirmation)'}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface-muted hover:text-on-secondary hover:bg-secondary hover:border-secondary disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-body-lg">restart_alt</span>
            <span>Reset</span>
          </motion.button>
        </div>
      </div>

      {state.adminWarning && (
        <div
          role="alert"
          className="bg-secondary-container border-2 border-error text-on-secondary-container rounded-sm px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
        >
          <div className="flex items-center gap-gutter-xs">
            <span className="material-symbols-outlined text-title-md text-error">warning</span>
            <span className="font-label text-label-lg uppercase">
              AUCTION WARNING: {state.adminWarning}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('rankings')}
            className="px-gutter-md py-1 bg-surface text-on-surface rounded-sm font-label text-label-sm uppercase"
          >
            Inspect Player Pool
          </button>
        </div>
      )}

      {state.isPaused && (
        <div
          role="status"
          className="bg-gold-container border-2 border-gold text-on-gold-container rounded-sm px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
        >
          <div className="flex items-center gap-gutter-xs">
            <span className="material-symbols-outlined text-title-md">pause_circle</span>
            <span className="font-label text-label-lg uppercase">
              AUCTION PAUSED BY ADMIN — Bidding, spinning, and sales are temporarily locked.
            </span>
          </div>
          <button
            type="button"
            onClick={onResumeAuction}
            className="px-gutter-md py-1 bg-success text-on-success rounded-sm font-label text-label-sm uppercase font-bold"
          >
            Resume Auction
          </button>
        </div>
      )}

      {/* 3-Column Arena Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-stretch">
        {renderTeamPanel('alpha')}

        {/* CENTRE PANEL: ACTIVE PLAYER */}
        <section
          aria-label="Active Player Stage"
          className="lg:col-span-6 order-1 lg:order-2 bg-surface-secondary border border-outline-strong rounded-sm p-gutter-lg flex flex-col justify-between gap-gutter-md"
        >
          <AnimatePresence mode="wait">
            {!activePlayer ? (
              <motion.div
                key="empty-stage"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="flex-1 flex flex-col items-center justify-center text-center py-gutter-xl gap-gutter-md"
              >
                <span className="material-symbols-outlined text-display-lg text-primary">
                  {fullCheck.oneFull ? 'bolt' : 'casino'}
                </span>
                <h1 className="font-headline text-headline-lg uppercase text-on-surface text-balance">
                  {state.status === 'COMPLETED'
                    ? `Auction Completed — ${soldCount}/${totalPlayers} Drafted`
                    : fullCheck.oneFull && fullCheck.fullTeamId && fullCheck.openTeamId
                      ? `${state.teams[fullCheck.fullTeamId].name} Full (4/4) — Auto-Complete ${state.teams[fullCheck.openTeamId].name}`
                      : 'No Active Player on Stage'}
                </h1>
                <p className="font-body text-body-md text-on-surface-muted max-w-md text-balance">
                  {state.status === 'COMPLETED'
                    ? 'Both squads are full. Review the verified Final Auction Results and transaction history.'
                    : fullCheck.oneFull && fullCheck.openTeamId
                      ? `No bidding or coin flip is allowed when only one team is eligible. Remaining players auto-assign to ${state.teams[fullCheck.openTeamId].name} at 1× base price.`
                      : 'Spin the Random Selection Wheel or Quick Draw the next player onto the stage.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
                  {state.status === 'COMPLETED' ? (
                    <motion.button
                      type="button"
                      whileHover={{ y: -2, scale: 1.02 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => onNavigate('results')}
                      className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-title-md">emoji_events</span>
                      <span>View Final Results</span>
                    </motion.button>
                  ) : fullCheck.oneFull && fullCheck.openTeamId ? (
                    <motion.button
                      type="button"
                      whileHover={{ y: -2, scale: 1.02 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={onAutoCompleteSquad}
                      className="stage-sheen inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-gold text-on-gold rounded-sm font-label text-label-lg uppercase tracking-wider font-bold whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-title-md">bolt</span>
                      <span>
                        AUTO-ASSIGN REMAINING TO {state.teams[fullCheck.openTeamId].name.toUpperCase()} (1× BASE)
                      </span>
                    </motion.button>
                  ) : !captainsConfigured ? (
                    <div className="rounded-sm border border-gold/40 bg-gold-container/25 px-4 py-3 font-mono text-xs text-amber-200">
                      Auction Inactive — Both Season 2 team captains must be officially selected before drawing or bidding begins.
                    </div>
                  ) : (
                    <>
                      <motion.button
                        type="button"
                        whileHover={{ y: -2, scale: 1.02 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => onNavigate('selection')}
                        className="stage-sheen inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-title-md">casino</span>
                        <span>Open Selection Wheel</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileHover={{ y: -2, scale: 1.02 }}
                        whileTap={{ scale: 0.97 }}
                        disabled={state.isPaused || state.players.every((p) => p.status !== 'AVAILABLE')}
                        onClick={handleQuickDrawWithIntro}
                        className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-surface-card border border-outline-strong text-on-surface rounded-sm font-label text-label-lg uppercase tracking-wider hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <span>Quick Draw Random</span>
                      </motion.button>
                    </>
                  )}
                </div>
              </motion.div>
            ) : isPlayerReveal ? (
              <motion.div
                key={`reveal-${activePlayer.id}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex-1 flex flex-col items-center justify-center text-center py-gutter-lg gap-gutter-md"
              >
                <span className="px-gutter-sm py-gutter-xs bg-gold-container text-on-gold-container border border-gold rounded-sm font-label text-label-sm uppercase">
                  PLAYER REVEALED — READY FOR STAGE
                </span>
                <ResilientImage
                  src={activePlayer.avatar}
                  alt={activePlayer.name}
                  fallbackLabel={activePlayer.name}
                  className="w-36 h-44 rounded-sm object-cover border-2 border-primary shadow-xl"
                />
                <h1 className="font-headline text-display-xl uppercase text-on-surface leading-none">
                  {activePlayer.name}
                </h1>
                <p className="font-mono text-mono-md text-primary tabular-nums">
                  {getSeason2TierMeta(activePlayer.tierLabel).displayLabel} • Base {formatINR(activePlayer.basePrice)} • 2× Force {formatINR(activePlayer.basePrice * 2)}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('selection')}
                  className="px-gutter-xl py-gutter-md bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider"
                >
                  Open Player Reveal &amp; Enter Auction
                </button>
              </motion.div>
            ) : (
              <motion.div
                key={activePlayer.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-gutter-md"
              >
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <span
                      className={`px-gutter-sm py-gutter-xs rounded-sm border font-label text-label-sm uppercase ${
                        getSeason2TierMeta(activePlayer.tierLabel).badgeClasses
                      }`}
                    >
                      {getSeason2TierMeta(activePlayer.tierLabel).displayLabel}
                    </span>
                    <span className="px-gutter-sm py-gutter-xs rounded-sm bg-primary text-on-primary font-label text-label-sm uppercase">
                      ACTIVE BIDDING
                    </span>
                  </div>
                  <span className="font-mono text-mono-sm text-gold tabular-nums">
                    <button
                      type="button"
                      onClick={() => setIntroModalPlayerId(activePlayer.id)}
                      className="mr-2 underline hover:text-on-surface"
                    >
                      Intro Card
                    </button>
                    2× Coin Flip: {formatINR(activePlayer.basePrice * 2)}
                  </span>
                </div>

                {/* Active Player Portrait + Info */}
                <div className="flex flex-col sm:flex-row items-center gap-gutter-lg py-gutter-xs">
                  <motion.div
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                  >
                    <ResilientImage
                      src={activePlayer.avatar}
                      alt={activePlayer.name}
                      fallbackLabel={activePlayer.name}
                      className="w-36 h-44 rounded-sm object-cover border-2 border-primary shrink-0 shadow-xl text-display-lg"
                    />
                  </motion.div>
                  <div className="flex-1 text-center sm:text-left flex flex-col gap-gutter-xs min-w-0">
                    <span className="font-label text-label-sm uppercase text-on-surface-muted">
                      Now Auctioning
                    </span>
                    <h1 className="font-headline text-display-xl-mobile md:text-display-xl uppercase text-on-surface leading-none truncate">
                      {activePlayer.name.toUpperCase()}
                    </h1>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-gutter-md mt-1">
                      <span className="font-mono text-mono-md text-on-surface-muted tabular-nums">
                        Base: <strong className="text-on-surface">{formatINR(activePlayer.basePrice)}</strong>
                      </span>
                      <span className="font-mono text-mono-md text-primary tabular-nums">
                        Next Bid: <strong>{formatINR(nextBid)}</strong>
                      </span>
                    </div>
                    {activeProfile && (
                      <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-sm border border-outline bg-surface-secondary px-2.5 py-2 font-mono text-[11px] tabular-nums text-left">
                        <div>
                          <div className="text-[9px] text-on-surface-muted">IGN / FREE AGENT</div>
                          <div className="font-bold text-on-surface truncate">{activeProfile.player.ign}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-on-surface-muted">RATING / RANK</div>
                          <div className="font-bold text-gold">
                            {activeProfile.ratings.overallRating}/100 (#{activeProfile.rankings.overallCareerRank})
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-on-surface-muted">ELIMS / KPM / MVP</div>
                          <div className="font-bold text-on-surface">
                            {activeProfile.careerStats.totalElims ?? 0}E • {activeProfile.careerStats.kpm ?? 'N/A'} • {activeProfile.careerStats.matchMvps}MVP
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-on-surface-muted">S1 MKT → S2 BASE</div>
                          <div className="font-bold text-emerald-300">
                            {formatINR(activeProfile.valuation.season2OpeningBaseInr)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Current Highest Bid & Leading Team */}
                <div
                  className={`bg-surface-card border-2 rounded-sm p-gutter-md grid grid-cols-1 sm:grid-cols-2 gap-gutter-md items-center transition-colors duration-200 ${
                    state.highestBidder === 'alpha'
                      ? 'border-team-alpha'
                      : state.highestBidder === 'bravo'
                        ? 'border-team-bravo'
                        : 'border-outline-strong'
                  }`}
                >
                  <div>
                    <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                      Current Highest Bid
                    </span>
                    <motion.span
                      key={`${state.currentBid}-${state.highestBidder ?? 'open'}`}
                      initial={{ scale: 1.18, y: -4, opacity: 0.6 }}
                      animate={{ scale: 1, y: 0, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                      className="inline-block font-mono text-mono-lg text-primary tabular-nums origin-left"
                    >
                      {state.highestBidder
                        ? formatINR(state.currentBid)
                        : `${formatINR(activePlayer.basePrice)} (OPENING)`}
                    </motion.span>
                  </div>
                  <div className="sm:text-right">
                    <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                      Leading Team
                    </span>
                    <motion.span
                      key={state.highestBidder ?? 'none'}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className={`inline-block font-headline text-headline-md uppercase ${
                        state.highestBidder === 'alpha'
                          ? 'text-team-alpha'
                          : state.highestBidder === 'bravo'
                            ? 'text-team-bravo'
                            : 'text-on-surface-muted'
                      }`}
                    >
                      {state.highestBidder ? state.teams[state.highestBidder].name : 'NO BIDS YET'}
                    </motion.span>
                  </div>
                </div>

                {/* Global Bid Increment Selector: ₹5 Cr | ₹2 Cr | ₹1 Cr */}
                <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
                  <div>
                    <span className="block font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      Global Bid Increment
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      Selected: +{formatINR(state.selectedIncrement)} → Next: {formatINR(nextBid)}
                    </span>
                  </div>
                  <div className="flex items-center gap-gutter-xs" role="group" aria-label="Global bid increment options">
                    {GLOBAL_BID_INCREMENTS_INR.map((amount) => {
                      const isActive = state.selectedIncrement === amount;
                      return (
                        <motion.button
                          key={amount}
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => onSelectIncrement(amount)}
                          className={`relative px-gutter-md py-gutter-xs rounded-sm font-mono text-mono-sm uppercase tabular-nums whitespace-nowrap transition-colors duration-state-change ${
                            isActive
                              ? 'text-on-primary font-bold'
                              : 'bg-surface-secondary border border-outline-strong text-on-surface hover:border-primary'
                          }`}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="global-increment-active"
                              transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                              className="absolute inset-0 bg-primary rounded-sm"
                            />
                          )}
                          <span className="relative z-10">+{formatINR(amount)}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* Validation Feedback Alert */}
                <AnimatePresence>
                  {feedback && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.16 }}
                      role="alert"
                      className="px-gutter-md py-gutter-sm rounded-sm bg-secondary-container border border-error text-on-secondary-container font-label text-label-sm uppercase tracking-wider"
                    >
                      {feedback}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Hammer Sell + FORCE BUY — COIN FLIP 2× Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs">
                  <motion.button
                    type="button"
                    disabled={state.highestBidder === null || Boolean(coinFlipAnim)}
                    whileHover={state.highestBidder !== null ? { y: -1, scale: 1.02 } : undefined}
                    whileTap={state.highestBidder !== null ? { scale: 0.96 } : undefined}
                    onClick={() => setConfirmHammerOpen(true)}
                    title="Confirm and finalize NORMAL SOLD to the highest bidder (Shortcut: H)"
                    className="stage-sheen inline-flex items-center justify-center gap-gutter-xs py-gutter-sm px-gutter-md bg-success text-on-success rounded-sm font-label text-label-lg uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed transition-opacity duration-state-change"
                  >
                    <span className="material-symbols-outlined text-title-md">gavel</span>
                    <span>HAMMER / SELL</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    disabled={
                      state.highestBidder !== null ||
                      Boolean(coinFlipAnim) ||
                      !forceBuyEval?.chosenTeam
                    }
                    whileHover={
                      state.highestBidder === null && forceBuyEval?.chosenTeam
                        ? { y: -1, scale: 1.02 }
                        : undefined
                    }
                    whileTap={
                      state.highestBidder === null && forceBuyEval?.chosenTeam
                        ? { scale: 0.96 }
                        : undefined
                    }
                    onClick={handleOpenForceBuyConfirm}
                    title={
                      forceBuyEval?.error ||
                      `No bids placed: force allocation at 2× base price (${formatINR(activePlayer.basePrice * 2)}) via fair 50/50 coin flip (Shortcut: F)`
                    }
                    className="stage-sheen inline-flex items-center justify-center gap-gutter-xs py-gutter-sm px-gutter-md bg-gold-container border-2 border-gold text-on-gold-container rounded-sm font-label text-label-sm uppercase tracking-wider hover:bg-gold hover:text-on-gold disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change"
                  >
                    <span className="material-symbols-outlined text-title-md">toll</span>
                    <span>FORCE BUY — COIN FLIP 2×</span>
                  </motion.button>
                </div>

                {forceBuyEval && (
                  <p className="font-body text-body-md text-on-surface-muted bg-surface-card border border-outline rounded-sm px-gutter-sm py-gutter-xs">
                    {forceBuyEval.chosenTeam ? (
                      forceBuyEval.wasCoinFlip ? (
                        <>
                          <strong>No-Bid Rule (2× Base):</strong> Both teams eligible — clicking{' '}
                          <strong>FORCE BUY — COIN FLIP 2×</strong> runs a fair 50/50 coin flip at{' '}
                          <strong className="text-gold">{formatINR(forceBuyEval.forcePrice)}</strong>.
                        </>
                      ) : (
                        <>
                          <strong>No-Bid Rule (Coin Flip Skipped):</strong> {forceBuyEval.reason}
                        </>
                      )
                    ) : (
                      <span className="text-error">{forceBuyEval.error}</span>
                    )}
                  </p>
                )}

                {/* Current Lot Bid History */}
                <div className="border-t border-outline pt-gutter-sm">
                  <div className="flex items-center justify-between mb-gutter-xs">
                    <span className="font-label text-label-sm uppercase text-on-surface-muted">
                      Current Lot Bid History
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface-muted">
                      A/1 (Ajay) • B/2 (Arpit) • H (Sell) • F (Force Buy)
                    </span>
                  </div>
                  <ul className="max-h-28 overflow-y-auto flex flex-col gap-gutter-xs text-body-md">
                    {state.bidHistory.length === 0 ? (
                      <li className="text-on-surface-muted font-mono text-mono-sm">
                        Awaiting opening bid at {formatINR(activePlayer.basePrice)}...
                      </li>
                    ) : (
                      <AnimatePresence initial={false}>
                        {state.bidHistory.map((b, i) => (
                          <motion.li
                            key={`${b.teamId}-${b.amount}-${state.bidHistory.length - i}`}
                            initial={{ opacity: 0, x: b.teamId === 'alpha' ? -12 : 12 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                            className="flex items-center justify-between font-mono text-mono-sm"
                          >
                            <span className={b.teamId === 'alpha' ? 'text-team-alpha' : 'text-team-bravo'}>
                              {b.teamName}{' '}
                              <span className="text-on-surface-muted">
                                ({b.incrementUsed > 0 ? `+${formatINR(b.incrementUsed)}` : 'Open'})
                              </span>
                            </span>
                            <span className="text-on-surface tabular-nums">{formatINR(b.amount)}</span>
                          </motion.li>
                        ))}
                      </AnimatePresence>
                    )}
                  </ul>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {renderTeamPanel('bravo')}
      </div>

      {/* BOTTOM SECTION: Transaction History & Live Activity, Pool Status, Next Player & Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        <section className="lg:col-span-5 bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
            <h3 className="font-headline text-headline-sm uppercase text-on-surface">
              Purchase &amp; Activity History
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-muted">
              {state.purchaseHistory.length} Sold
            </span>
          </div>

          {state.purchaseHistory.length > 0 && (
            <ul className="max-h-36 overflow-y-auto flex flex-col gap-1.5 border-b border-outline pb-2">
              {state.purchaseHistory.map((tx) => (
                <li
                  key={tx.id}
                  className="bg-surface-card border border-outline rounded-sm px-2 py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ResilientImage
                      src={tx.playerAvatar}
                      alt={tx.playerName}
                      fallbackLabel={tx.playerName}
                      className="w-7 h-7 rounded-sm object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-headline text-headline-sm uppercase text-on-surface">
                          {tx.playerName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-sm font-label text-[10px] uppercase ${
                            tx.method === 'AUTO_SOLD_BASE_PRICE' ||
                            tx.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
                              ? 'bg-primary-container text-on-primary-container border border-primary'
                              : tx.method === 'FORCE_BUY_COIN_FLIP'
                                ? 'bg-gold-container text-on-gold-container border border-gold'
                                : 'bg-success/20 text-success border border-success/50'
                          }`}
                        >
                          {getPurchaseMethodLabel(tx.method)}
                        </span>
                      </div>
                      <span className="block font-mono text-[11px] text-on-surface-muted truncate">
                        {tx.teamName} • Purse Left: {formatINR(tx.remainingPurseAfter)} • {tx.timestamp}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-mono-sm text-on-surface font-bold tabular-nums shrink-0">
                    {formatINR(tx.price)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <ul className="max-h-28 overflow-y-auto flex flex-col gap-gutter-xs font-body text-body-md text-on-surface-muted">
            {state.eventLog.length === 0 ? (
              <li>No auction events recorded yet.</li>
            ) : (
              state.eventLog.slice(0, 12).map((ev, i) => (
                <li
                  key={`${ev.time}-${i}`}
                  className="border-b border-outline pb-gutter-xs flex items-center gap-gutter-xs"
                >
                  {ev.playerAvatar && (
                    <ResilientImage
                      src={ev.playerAvatar}
                      alt={ev.playerName || ''}
                      fallbackLabel={ev.playerName || 'SP'}
                      className="w-5 h-5 rounded-sm object-cover shrink-0 border border-outline-strong"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-sm">
                    <span className="font-mono text-mono-sm text-on-surface-muted mr-1">
                      [{ev.time}]
                    </span>
                    <span className="text-on-surface/90">{ev.text}</span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="lg:col-span-4 bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-sm">
          <h3 className="font-headline text-headline-sm uppercase text-on-surface border-b border-outline pb-gutter-xs">
            Player Pool Status
          </h3>
          <div className="grid grid-cols-2 gap-gutter-xs">
            {state.players.map((p) => (
              <div
                key={p.id}
                className={`px-gutter-xs py-gutter-xs rounded-sm border flex items-center justify-between gap-gutter-xs transition-all duration-200 ${
                  p.status === 'SOLD'
                    ? 'border-outline bg-surface text-on-surface-muted opacity-50'
                    : p.status === 'ACTIVE'
                      ? 'border-primary bg-primary-container text-on-primary-container scale-[1.02]'
                      : 'border-outline-strong bg-surface-card text-on-surface'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <ResilientImage
                    src={p.avatar}
                    alt={p.name}
                    fallbackLabel={p.name}
                    className="w-6 h-6 rounded-sm object-cover shrink-0"
                  />
                  <span className="font-headline text-headline-sm uppercase truncate">{p.name}</span>
                </div>
                <span className="font-label text-[10px] uppercase shrink-0">{p.status}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-3 bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col justify-between gap-gutter-sm">
          <div>
            <h3 className="font-headline text-headline-sm uppercase text-on-surface border-b border-outline pb-gutter-xs mb-gutter-sm">
              Auction Progress
            </h3>
            <div className="flex items-center justify-between font-mono text-mono-md text-on-surface tabular-nums mb-gutter-xs">
              <span>Players Sold</span>
              <span>
                {soldCount} / {totalPlayers}
              </span>
            </div>
            <div className="w-full h-3 bg-surface-card border border-outline rounded-sm overflow-hidden">
              <motion.div
                className="h-full bg-primary"
                initial={false}
                animate={{ width: `${totalPlayers > 0 ? (soldCount / totalPlayers) * 100 : 0}%` }}
                transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(activePlayer) || state.status === 'COMPLETED'}
            onClick={() => onNavigate('selection')}
            className="w-full py-2 px-3 bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {state.status === 'COMPLETED' ? 'Draft Complete' : 'Next Player Wheel'}
          </button>
        </section>
      </div>

      {/* Sticky Mobile Bidding Bar */}
      {isActiveBidding && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface-secondary/95 backdrop-blur-md border-t border-outline-strong p-2 flex items-center gap-2">
          <button
            type="button"
            disabled={!alphaValidation.ok || Boolean(coinFlipAnim)}
            onClick={() => handleBid('alpha')}
            className="flex-1 py-2.5 px-2 bg-team-alpha text-on-team-alpha rounded-sm font-label text-label-sm uppercase disabled:opacity-35 truncate"
          >
            {alpha.name}: {formatINR(nextBid)}
          </button>
          <button
            type="button"
            disabled={!bravoValidation.ok || Boolean(coinFlipAnim)}
            onClick={() => handleBid('bravo')}
            className="flex-1 py-2.5 px-2 bg-team-bravo text-on-team-bravo rounded-sm font-label text-label-sm uppercase disabled:opacity-35 truncate"
          >
            {bravo.name}: {formatINR(nextBid)}
          </button>
          {state.highestBidder ? (
            <button
              type="button"
              onClick={() => setConfirmHammerOpen(true)}
              className="py-2.5 px-3 bg-success text-on-success rounded-sm font-label text-label-sm uppercase shrink-0"
            >
              Sell
            </button>
          ) : (
            <button
              type="button"
              disabled={!forceBuyEval?.chosenTeam}
              onClick={handleOpenForceBuyConfirm}
              className="py-2.5 px-3 bg-gold text-on-gold rounded-sm font-label text-label-sm uppercase disabled:opacity-35 shrink-0"
            >
              2× Flip
            </button>
          )}
        </div>
      )}

      {/* CONFIRMATION DIALOG BEFORE NORMAL HAMMER SALE */}
      <AnimatePresence>
        {confirmHammerOpen && activePlayer && state.highestBidder && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/85 backdrop-blur-sm p-gutter-md"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-hammer-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-surface-card border-2 border-success rounded-sm p-gutter-lg max-w-md w-full shadow-2xl flex flex-col gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm border-b border-outline pb-gutter-sm">
                <span className="material-symbols-outlined text-headline-md text-success">gavel</span>
                <h2 id="confirm-hammer-title" className="font-headline text-headline-md uppercase text-on-surface">
                  Confirm Normal Sale
                </h2>
              </div>
              <div className="flex items-center gap-gutter-md bg-surface-secondary border border-outline rounded-sm p-gutter-sm">
                <ResilientImage
                  src={activePlayer.avatar}
                  alt={activePlayer.name}
                  fallbackLabel={activePlayer.name}
                  className="w-16 h-20 rounded-sm object-cover border border-outline-strong shrink-0"
                />
                <div>
                  <p className="font-headline text-headline-md uppercase text-on-surface">
                    {activePlayer.name}
                  </p>
                  <p className="font-body text-body-md text-on-surface-muted">
                    Winning Team:{' '}
                    <strong className={state.highestBidder === 'alpha' ? 'text-team-alpha' : 'text-team-bravo'}>
                      {state.teams[state.highestBidder].name}
                    </strong>
                  </p>
                  <p className="font-mono text-mono-md text-success tabular-nums">
                    Final Price: {formatINR(state.currentBid)}
                  </p>
                  <p className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                    Purse After: {formatINR(state.teams[state.highestBidder].purse - state.currentBid)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setConfirmHammerOpen(false)}
                  className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-lg uppercase text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmHammerSold}
                  className="px-gutter-lg py-gutter-sm bg-success text-on-success rounded-sm font-label text-label-lg uppercase"
                >
                  Confirm Sold
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONFIRMATION DIALOG BEFORE FORCE BUY — COIN FLIP 2× */}
      <AnimatePresence>
        {confirmForceBuyOpen && activePlayer && forceBuyEval?.chosenTeam && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/85 backdrop-blur-sm p-gutter-md"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-force-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-surface-card border-2 border-gold rounded-sm p-gutter-lg max-w-md w-full shadow-2xl flex flex-col gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm border-b border-outline pb-gutter-sm">
                <span className="material-symbols-outlined text-headline-md text-gold">toll</span>
                <h2 id="confirm-force-title" className="font-headline text-headline-md uppercase text-on-surface">
                  Confirm Force Buy — Coin Flip 2×
                </h2>
              </div>

              <div className="flex items-center gap-gutter-md bg-surface-secondary border border-outline rounded-sm p-gutter-sm">
                <ResilientImage
                  src={activePlayer.avatar}
                  alt={activePlayer.name}
                  fallbackLabel={activePlayer.name}
                  className="w-16 h-20 rounded-sm object-cover border border-gold shrink-0"
                />
                <div>
                  <p className="font-headline text-headline-md uppercase text-on-surface">
                    {activePlayer.name}
                  </p>
                  <p className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                    Original Base: {formatINR(activePlayer.basePrice)}
                  </p>
                  <p className="font-mono text-mono-md text-gold font-bold tabular-nums">
                    Forced Price (2×): {formatINR(forceBuyEval.forcePrice)}
                  </p>
                </div>
              </div>

              <p className="font-body text-body-md text-on-surface-muted">
                {forceBuyEval.wasCoinFlip ? (
                  <>
                    Both <strong>{alpha.name}</strong> and <strong>{bravo.name}</strong> are eligible. A fair 50/50 coin flip will assign <strong>{activePlayer.name}</strong> at{' '}
                    <strong className="text-gold">{formatINR(forceBuyEval.forcePrice)}</strong> and deduct that amount from the winning team&apos;s purse.
                  </>
                ) : (
                  <>
                    <strong>Coin flip skipped:</strong> {forceBuyEval.reason}
                  </>
                )}
              </p>

              <div className="flex items-center justify-end gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setConfirmForceBuyOpen(false)}
                  className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-lg uppercase text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteForceBuyConfirmed}
                  className="px-gutter-lg py-gutter-sm bg-gold text-on-gold rounded-sm font-label text-label-lg uppercase font-bold"
                >
                  {forceBuyEval.wasCoinFlip ? 'Flip Coin (2×)' : 'Force Allocate (2×)'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CINEMATIC 3D COIN FLIP MODAL */}
      <AnimatePresence>
        {coinFlipAnim && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/92 backdrop-blur-sm p-gutter-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="coin-flip-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 360, damping: 26 }}
              className="bg-surface-card text-on-surface border-2 border-gold rounded-sm p-gutter-xl max-w-md w-full text-center shadow-[0_0_60px_-10px_rgba(229,184,75,0.6)] flex flex-col items-center gap-gutter-md"
            >
              <span className="px-gutter-sm py-gutter-xs bg-gold-container text-on-gold-container border border-gold rounded-sm font-label text-label-sm uppercase tracking-widest">
                NO BIDS • FAIR 50/50 COIN FLIP
              </span>

              <h2 id="coin-flip-title" className="font-headline text-display-lg uppercase text-on-surface leading-none">
                FORCE BUY — 2× BASE
              </h2>

              <div className="flex items-center gap-gutter-sm bg-surface-secondary border border-outline rounded-sm px-3 py-2">
                <ResilientImage
                  src={coinFlipAnim.playerAvatar}
                  alt={coinFlipAnim.playerName}
                  fallbackLabel={coinFlipAnim.playerName}
                  className="w-10 h-12 rounded-sm object-cover border border-gold shrink-0"
                />
                <div className="text-left">
                  <span className="block font-headline text-headline-md uppercase text-on-surface leading-none">
                    {coinFlipAnim.playerName}
                  </span>
                  <span className="font-mono text-mono-sm text-gold tabular-nums">
                    Base {formatINR(coinFlipAnim.basePrice)} → Forced {formatINR(coinFlipAnim.forcePrice)}
                  </span>
                </div>
              </div>

              {/* 3D Flipping Coin (Blue = Team Ajay, Orange = Team Arpit) */}
              <div className="py-gutter-md flex items-center justify-center" style={{ perspective: '950px' }}>
                <motion.div
                  initial={{ rotateY: 0, y: 0, scale: 0.9 }}
                  animate={{
                    rotateY: coinFlipAnim.winnerId === 'alpha' ? 1800 : 1980,
                    y: prefersReducedMotion ? 0 : [0, -64, 0],
                    scale: prefersReducedMotion ? 1 : [0.95, 1.18, 1],
                  }}
                  transition={{
                    duration: prefersReducedMotion ? 0.45 : 1.7,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="relative w-36 h-36"
                  style={{ transformStyle: 'preserve-3d' }}
                >
                  {/* Blue Side: Team Ajay */}
                  <div
                    className="absolute inset-0 rounded-full border-4 border-team-alpha bg-team-alpha-container flex flex-col items-center justify-center shadow-[0_0_32px_rgba(46,124,246,0.6)] p-2"
                    style={{ backfaceVisibility: 'hidden' }}
                  >
                    <span className="font-label text-[10px] uppercase text-on-team-alpha-container">
                      BLUE • HEADS
                    </span>
                    <span className="font-headline text-headline-md uppercase text-on-surface leading-tight">
                      {alpha.name}
                    </span>
                    <span className="font-body text-body-md text-on-team-alpha-container">
                      {alpha.captain}
                    </span>
                  </div>

                  {/* Orange Side: Team Arpit */}
                  <div
                    className="absolute inset-0 rounded-full border-4 border-team-bravo bg-team-bravo-container flex flex-col items-center justify-center shadow-[0_0_32px_rgba(240,90,40,0.6)] p-2"
                    style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                  >
                    <span className="font-label text-[10px] uppercase text-on-team-bravo-container">
                      ORANGE • TAILS
                    </span>
                    <span className="font-headline text-headline-md uppercase text-on-surface leading-tight">
                      {bravo.name}
                    </span>
                    <span className="font-body text-body-md text-on-team-bravo-container">
                      {bravo.captain}
                    </span>
                  </div>
                </motion.div>
              </div>

              <div className="min-h-12 flex items-center justify-center">
                {coinFlipAnim.phase === 'flipping' ? (
                  <p className="font-label text-label-lg uppercase tracking-wider text-on-surface-muted">
                    Flipping coin in mid-air...
                  </p>
                ) : (
                  <motion.div
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 22 }}
                    className="flex flex-col items-center gap-gutter-xs"
                  >
                    <span
                      className={`font-headline text-headline-lg uppercase leading-none ${
                        coinFlipAnim.winnerId === 'alpha' ? 'text-team-alpha' : 'text-team-bravo'
                      }`}
                    >
                      LANDED ON {coinFlipAnim.winnerName}!
                    </span>
                    <span className="font-body text-body-md text-on-surface-muted">
                      Deducting {formatINR(coinFlipAnim.forcePrice)} (2× Base Price)
                    </span>
                  </motion.div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CINEMATIC NORMAL SOLD / FORCE SOLD OVERLAY MODAL */}
      <AnimatePresence>
        {isSaleModalOpen && state.lastSoldRecord && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/92 backdrop-blur-sm p-gutter-md overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sold-player-name"
          >
            {(() => {
              const rec = state.lastSoldRecord;
              const isForceSold =
                state.status === 'FORCE_SOLD' || rec.method === 'FORCE_BUY_COIN_FLIP';
              const teamAccent = rec.teamId === 'alpha' ? '#2E7CF6' : '#F05A28';
              const teamPlayers = state.teams[rec.teamId].players
                .map((id) => state.players.find((p) => p.id === id))
                .filter((p): p is Player => Boolean(p));

              return (
                <motion.div
                  initial={{ opacity: 0, scale: 0.88, y: 18 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: 10 }}
                  transition={{ type: 'spring', stiffness: 350, damping: 24 }}
                  className={`relative overflow-hidden bg-surface-card text-on-surface border-2 ${
                    isForceSold ? 'border-gold' : 'border-primary'
                  } rounded-sm p-gutter-xl max-w-lg w-full text-center shadow-[0_0_60px_-10px_rgba(240,90,40,0.6)] my-auto`}
                >
                  <CelebrationBurst accentColor={teamAccent} />

                  <div className="relative z-10 flex flex-col items-center gap-gutter-md">
                    {/* Large Stamp */}
                    <div
                      className={`animate-sold-stamp inline-flex items-center gap-2 px-gutter-lg py-gutter-xs border-4 font-headline text-display-lg-mobile sm:text-display-lg uppercase tracking-widest rounded-sm bg-surface/80 ${
                        isForceSold ? 'border-gold text-gold' : 'border-primary text-primary'
                      }`}
                    >
                      <span className="material-symbols-outlined text-display-lg-mobile">
                        {rec.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
                          ? 'bolt'
                          : isForceSold
                            ? 'toll'
                            : 'gavel'}
                      </span>
                      <span>
                        {rec.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
                          ? 'AUTO ASSIGNED'
                          : isForceSold
                            ? 'FORCE SOLD'
                            : 'NORMAL SOLD'}
                      </span>
                    </div>

                    {/* Player Portrait */}
                    <motion.div
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ delay: 0.08, type: 'spring', stiffness: 320, damping: 22 }}
                    >
                      <ResilientImage
                        src={rec.playerAvatar}
                        alt={rec.playerName}
                        fallbackLabel={rec.playerName}
                        className="w-32 h-40 rounded-sm object-cover border-2 border-outline-strong shadow-xl text-display-lg"
                      />
                    </motion.div>

                    <div>
                      <motion.h2
                        id="sold-player-name"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.12, duration: 0.24 }}
                        className="font-headline text-display-lg uppercase text-on-surface leading-none"
                      >
                        {rec.playerName.toUpperCase()}
                      </motion.h2>
                      <p className="font-body text-body-md text-on-surface-muted mt-1">
                        {rec.reason}
                      </p>
                    </div>

                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.18, duration: 0.24 }}
                      className="w-full bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md grid grid-cols-2 gap-gutter-md"
                    >
                      <div>
                        <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                          {isForceSold ? 'Charged Team' : 'Winning Team'}
                        </span>
                        <span
                          className={`font-headline text-headline-md uppercase ${
                            rec.teamId === 'alpha' ? 'text-team-alpha' : 'text-team-bravo'
                          }`}
                        >
                          {rec.teamName}
                        </span>
                        <span className="block font-mono text-mono-sm text-on-surface-muted tabular-nums">
                          Purse Left: {formatINR(rec.remainingPurseAfter)}
                        </span>
                      </div>
                      <div>
                        <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                          {isForceSold ? '2× Forced Price' : 'Final Price'}
                        </span>
                        <span className="font-mono text-mono-lg text-on-surface tabular-nums">
                          {formatINR(rec.price)}
                        </span>
                        {isForceSold && (
                          <span className="block font-mono text-mono-sm text-gold tabular-nums">
                            Base: {formatINR(rec.basePrice)} × 2
                          </span>
                        )}
                      </div>
                    </motion.div>

                    {/* Updated Roster Preview */}
                    <div className="w-full bg-surface-secondary border border-outline rounded-sm p-gutter-sm text-left">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-label text-label-sm uppercase text-on-surface-muted">
                          {rec.teamName} Updated Roster ({teamPlayers.length}/{slotsPerTeam})
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {teamPlayers.map((tp) => (
                          <span
                            key={tp.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-surface-card border border-outline-strong rounded-sm font-headline text-headline-sm uppercase text-on-surface"
                          >
                            {tp.name}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Auto-Assigned Batch Summary (if filling 4th slot immediately auto-completed other squad at 1× Base) */}
                    {state.autoAssignedBatch.length > 0 && (
                      <div className="w-full bg-primary-container/25 border border-primary rounded-sm p-gutter-sm text-left flex flex-col gap-1.5">
                        <span className="font-label text-label-sm uppercase text-primary">
                          AUTO SOLD — BASE PRICE (1×) • {state.autoAssignedBatch.length} Remaining Player(s) Assigned
                        </span>
                        <ul className="flex flex-col gap-1 max-h-28 overflow-y-auto">
                          {state.autoAssignedBatch.map((tx) => (
                            <li
                              key={tx.id}
                              className="flex items-center justify-between font-mono text-[11px] text-on-surface"
                            >
                              <span>
                                {tx.playerName} → {tx.teamName}
                              </span>
                              <span className="tabular-nums text-primary font-bold">
                                {formatINR(tx.price)} (1×)
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {state.adminWarning && (
                      <div
                        role="alert"
                        className="w-full bg-secondary-container border border-error text-on-secondary-container rounded-sm p-gutter-sm text-left font-body text-body-md"
                      >
                        <strong>Admin Warning:</strong> {state.adminWarning}
                      </div>
                    )}

                    <motion.button
                      type="button"
                      whileHover={{ y: -2, scale: 1.02 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={handleCloseSaleModal}
                      className="stage-sheen w-full py-gutter-md px-gutter-lg bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container transition-colors duration-state-change"
                    >
                      {soldCount >= Math.min(totalPlayers, slotsPerTeam * 2)
                        ? 'VIEW FINAL RESULTS'
                        : 'CONTINUE'}
                    </motion.button>
                  </div>
                </motion.div>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>

      {/* AUTOMATIC SQUAD COMPLETION SUMMARY MODAL (when triggered directly) */}
      <AnimatePresence>
        {state.autoAssignedBatch.length > 0 && !isSaleModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/92 backdrop-blur-sm p-gutter-md overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auto-batch-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-surface-card border-2 border-primary rounded-sm p-gutter-xl max-w-lg w-full shadow-2xl flex flex-col gap-gutter-md my-auto"
            >
              <div className="text-center flex flex-col items-center gap-gutter-xs">
                <span className="px-gutter-md py-1 bg-primary-container border border-primary text-on-primary-container rounded-sm font-label text-label-sm uppercase tracking-wider">
                  AUTOMATIC SQUAD COMPLETION
                </span>
                <h2 id="auto-batch-title" className="font-headline text-display-lg-mobile uppercase text-on-surface leading-tight">
                  AUTO SOLD — BASE PRICE
                </h2>
                <p className="font-body text-body-md text-on-surface-muted">
                  One squad reached {slotsPerTeam}/{slotsPerTeam} drafted players. Remaining unsold players were automatically assigned at 1× original base price.
                </p>
              </div>

              <ul className="flex flex-col gap-gutter-xs max-h-72 overflow-y-auto">
                {state.autoAssignedBatch.map((tx) => (
                  <li
                    key={tx.id}
                    className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-sm flex items-center justify-between gap-gutter-sm"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <ResilientImage
                        src={tx.playerAvatar}
                        alt={tx.playerName}
                        fallbackLabel={tx.playerName}
                        className="w-11 h-12 rounded-sm object-cover border border-primary shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="block font-headline text-headline-sm uppercase text-on-surface truncate">
                          {tx.playerName} → {tx.teamName}
                        </span>
                        <span className="block font-mono text-[11px] text-on-surface-muted tabular-nums">
                          1× Base {formatINR(tx.basePrice)} • Purse Left: {formatINR(tx.remainingPurseAfter)}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono text-mono-md text-primary font-bold tabular-nums shrink-0">
                      {formatINR(tx.price)}
                    </span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => {
                  onDismissAutoBatch();
                  onNavigate('results');
                }}
                className="stage-sheen w-full py-gutter-md px-gutter-lg bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container"
              >
                VIEW FINAL SQUADS &amp; RESULTS
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Collapsible Live Auction Analytics Section */}
      <AnimatePresence>
        {showLiveAnalytics && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-lg"
          >
            <AuctionAnalytics state={state} compact />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm Skip Active Player */}
      <AnimatePresence>
        {confirmSkipOpen && activePlayer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/85 backdrop-blur-sm p-gutter-md"
            role="alertdialog"
            aria-modal="true"
          >
            <div className="bg-surface-card border-2 border-primary rounded-sm p-gutter-lg max-w-md w-full shadow-2xl flex flex-col gap-gutter-md">
              <h2 className="font-headline text-headline-md uppercase text-on-surface">
                Skip {activePlayer.name}?
              </h2>
              <p className="font-body text-body-md text-on-surface-muted">
                Returns <strong>{activePlayer.name}</strong> to the available wheel pool without deducting team purses.
              </p>
              <div className="flex justify-end gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setConfirmSkipOpen(false)}
                  className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-lg uppercase"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmSkipOpen(false);
                    onSkipActivePlayer();
                  }}
                  className="px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
                >
                  Confirm Skip
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cinematic Player Introduction Overlay (triggered on Quick Draw or Intro Card replay) */}
      <PlayerIntroReveal
        open={Boolean(activePlayer && introModalPlayerId === activePlayer.id)}
        player={activePlayer}
        profile={activeProfile}
        playerRank={
          activePlayer ? state.players.findIndex((p) => p.id === activePlayer.id) + 1 : 1
        }
        totalPlayers={totalPlayers}
        remainingPoolCount={state.players.filter((p) => p.status === 'AVAILABLE').length}
        auctionStatusLabel={state.isPaused ? 'PAUSED' : state.status.replace(/_/g, ' ')}
        soundSettings={state.soundSettings}
        primaryButtonLabel="START BIDDING"
        onEnterAuction={() => setIntroModalPlayerId(null)}
        onDismiss={() => setIntroModalPlayerId(null)}
      />
    </main>
  );
}
