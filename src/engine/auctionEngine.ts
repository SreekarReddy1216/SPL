import {
  DEFAULT_GLOBAL_BID_INCREMENT,
  formatEventTime,
  formatINR,
  getTierLabel,
  getTierName,
  isValidGlobalIncrement,
} from '../config/tournamentConfig';
import type {
  ActionResult,
  AuctionConfig,
  AuctionState,
  AuctionStatus,
  GlobalBidIncrement,
  Player,
  PurchaseRecord,
  Team,
  TeamId,
} from '../types/auction';

export interface FinancialSnapshot {
  alphaStartingPurse: number;
  bravoStartingPurse: number;
  alphaSpent: number;
  bravoSpent: number;
  alphaPurse: number;
  bravoPurse: number;
  combinedStartingBudget: number;
  combinedSpending: number;
  leagueRemainingBudget: number;
  isBalanced: boolean;
}

export interface FeasibilityResult {
  feasible: boolean;
  reason?: string;
}

export interface ForceBuyEvaluation {
  eligibleTeams: TeamId[];
  chosenTeam: TeamId | null;
  forcePrice: number;
  wasCoinFlip: boolean;
  coinFlipResult?: string;
  reason: string;
  ineligibleReasons: Partial<Record<TeamId, string>>;
  error?: string;
}

export function getSlotsPerTeam(stateOrPlayersCount: AuctionState | number): number {
  if (typeof stateOrPlayersCount === 'number') {
    return Math.max(1, Math.ceil(stateOrPlayersCount / 2));
  }
  const configured = stateOrPlayersCount.config?.maxDraftedPerTeam;
  if (Number.isSafeInteger(configured) && configured > 0) {
    return configured;
  }
  return Math.max(1, Math.ceil(stateOrPlayersCount.players.length / 2));
}

export function isOneTeamFull(state: AuctionState): {
  oneFull: boolean;
  fullTeamId: TeamId | null;
  openTeamId: TeamId | null;
} {
  const slots = getSlotsPerTeam(state);
  const alphaFull = state.teams.alpha.players.length >= slots;
  const bravoFull = state.teams.bravo.players.length >= slots;
  if (alphaFull && !bravoFull) {
    return { oneFull: true, fullTeamId: 'alpha', openTeamId: 'bravo' };
  }
  if (bravoFull && !alphaFull) {
    return { oneFull: true, fullTeamId: 'bravo', openTeamId: 'alpha' };
  }
  return { oneFull: false, fullTeamId: null, openTeamId: null };
}

export function computeFinancialSnapshot(state: AuctionState): FinancialSnapshot {
  const alphaStartingPurse = Math.trunc(state.teams.alpha.startingPurse);
  const bravoStartingPurse = Math.trunc(state.teams.bravo.startingPurse);

  const alphaSpent = state.players
    .filter((p) => p.status === 'SOLD' && p.soldTo === 'alpha')
    .reduce((sum, p) => sum + Math.trunc(p.soldPrice ?? 0), 0);

  const bravoSpent = state.players
    .filter((p) => p.status === 'SOLD' && p.soldTo === 'bravo')
    .reduce((sum, p) => sum + Math.trunc(p.soldPrice ?? 0), 0);

  const alphaPurse = alphaStartingPurse - alphaSpent;
  const bravoPurse = bravoStartingPurse - bravoSpent;
  const combinedStartingBudget = alphaStartingPurse + bravoStartingPurse;
  const combinedSpending = alphaSpent + bravoSpent;
  const leagueRemainingBudget = alphaPurse + bravoPurse;

  return {
    alphaStartingPurse,
    bravoStartingPurse,
    alphaSpent,
    bravoSpent,
    alphaPurse,
    bravoPurse,
    combinedStartingBudget,
    combinedSpending,
    leagueRemainingBudget,
    isBalanced:
      alphaPurse >= 0 &&
      bravoPurse >= 0 &&
      combinedSpending + leagueRemainingBudget === combinedStartingBudget,
  };
}

/**
 * Exact budget feasibility check accounting for Automatic Squad Completion:
 * - When one team is full (`slotsNeeded === 0`), ALL remaining players for the other team
 *   must be auto-assigned at 2× base price.
 * - When both teams still need slots (`alphaSlotsNeeded > 0 && bravoSlotsNeeded > 0`),
 *   checks that there exists a valid assignment where whichever team finishes last pays
 *   2× base price on its final auto-assigned player(s) and >= 1× on earlier players.
 */
export function checkBudgetFeasibility(params: {
  alphaName: string;
  bravoName: string;
  alphaRemainingPurse: number;
  alphaSlotsNeeded: number;
  bravoRemainingPurse: number;
  bravoSlotsNeeded: number;
  remainingPlayers: Pick<Player, 'id' | 'name' | 'basePrice'>[];
}): FeasibilityResult {
  const {
    alphaName,
    bravoName,
    alphaRemainingPurse,
    alphaSlotsNeeded,
    bravoRemainingPurse,
    bravoSlotsNeeded,
    remainingPlayers,
  } = params;

  if (alphaRemainingPurse < 0) {
    return {
      feasible: false,
      reason: `${alphaName} purse would become negative (${formatINR(alphaRemainingPurse)}).`,
    };
  }
  if (bravoRemainingPurse < 0) {
    return {
      feasible: false,
      reason: `${bravoName} purse would become negative (${formatINR(bravoRemainingPurse)}).`,
    };
  }
  if (alphaSlotsNeeded < 0 || bravoSlotsNeeded < 0) {
    return {
      feasible: false,
      reason: 'A team cannot exceed its maximum drafted squad slots.',
    };
  }

  const totalNeeded = alphaSlotsNeeded + bravoSlotsNeeded;
  if (remainingPlayers.length < totalNeeded) {
    return {
      feasible: false,
      reason: `Not enough remaining players (${remainingPlayers.length}) to fill ${totalNeeded} remaining squad slot(s).`,
    };
  }

  if (totalNeeded === 0) {
    return { feasible: true };
  }

  const sortedAsc = [...remainingPlayers]
    .map((p) => Math.trunc(p.basePrice))
    .sort((a, b) => a - b);

  // Case B: Alpha is full (0 slots left) -> Bravo takes remaining slots at 1× base price.
  if (alphaSlotsNeeded === 0) {
    const baseCostForBravo = sortedAsc
      .slice(0, bravoSlotsNeeded)
      .reduce((s, v) => s + v, 0);
    if (bravoRemainingPurse < baseCostForBravo) {
      return {
        feasible: false,
        reason: `Filling ${alphaName}'s 4th slot would leave ${bravoSlotsNeeded} remaining player(s) costing ${formatINR(baseCostForBravo)} (1× base price), exceeding ${bravoName}'s remaining purse (${formatINR(bravoRemainingPurse)}).`,
      };
    }
    return { feasible: true };
  }

  // Case C: Bravo is full (0 slots left) -> Alpha takes remaining slots at 1× base price.
  if (bravoSlotsNeeded === 0) {
    const baseCostForAlpha = sortedAsc
      .slice(0, alphaSlotsNeeded)
      .reduce((s, v) => s + v, 0);
    if (alphaRemainingPurse < baseCostForAlpha) {
      return {
        feasible: false,
        reason: `Filling ${bravoName}'s 4th slot would leave ${alphaSlotsNeeded} remaining player(s) costing ${formatINR(baseCostForAlpha)} (1× base price), exceeding ${alphaName}'s remaining purse (${formatINR(alphaRemainingPurse)}).`,
      };
    }
    return { feasible: true };
  }

  // Case D: Both teams still have > 0 slots.
  const pool = sortedAsc.slice(0, totalNeeded);
  const minForAlpha = pool.slice(0, alphaSlotsNeeded).reduce((s, v) => s + v, 0);
  if (alphaRemainingPurse < minForAlpha) {
    return {
      feasible: false,
      reason: `${alphaName} would only have ${formatINR(alphaRemainingPurse)} left for ${alphaSlotsNeeded} remaining slot(s), which cannot cover the minimum ${formatINR(minForAlpha)} required.`,
    };
  }

  const minForBravo = pool.slice(0, bravoSlotsNeeded).reduce((s, v) => s + v, 0);
  if (bravoRemainingPurse < minForBravo) {
    return {
      feasible: false,
      reason: `${bravoName} would only have ${formatINR(bravoRemainingPurse)} left for ${bravoSlotsNeeded} remaining slot(s), which cannot cover the minimum ${formatINR(minForBravo)} required.`,
    };
  }

  const totalPoolBase = pool.reduce((s, v) => s + v, 0);
  if (alphaRemainingPurse + bravoRemainingPurse < totalPoolBase) {
    return {
      feasible: false,
      reason: `Combined remaining budget (${formatINR(alphaRemainingPurse + bravoRemainingPurse)}) cannot cover remaining players' base prices (${formatINR(totalPoolBase)}).`,
    };
  }

  const low = Math.max(0, totalPoolBase - bravoRemainingPurse);
  const high = alphaRemainingPurse;
  const k = alphaSlotsNeeded;

  const desc = [...pool].sort((a, b) => b - a);
  const n = desc.length;
  const memo = new Set<string>();

  const canPartition = (idx: number, picked: number, sum: number): boolean => {
    if (sum > high) return false;
    const remPick = k - picked;
    if (remPick === 0) {
      return sum >= low && sum <= high;
    }
    if (idx + remPick > n) return false;

    let maxAdd = 0;
    for (let i = 0; i < remPick; i++) maxAdd += desc[idx + i];
    if (sum + maxAdd < low) return false;

    let minAdd = 0;
    for (let i = 0; i < remPick; i++) minAdd += desc[n - 1 - i];
    if (sum + minAdd > high) return false;

    const key = `${idx}:${picked}:${sum}`;
    if (memo.has(key)) return false;

    if (canPartition(idx + 1, picked + 1, sum + desc[idx])) return true;
    if (canPartition(idx + 1, picked, sum)) return true;

    memo.add(key);
    return false;
  };

  if (canPartition(0, 0, 0)) {
    return { feasible: true };
  }

  return {
    feasible: false,
    reason: `Remaining players cannot be feasibly distributed between ${alphaName} (${formatINR(alphaRemainingPurse)} for ${alphaSlotsNeeded} slot(s)) and ${bravoName} (${formatINR(bravoRemainingPurse)} for ${bravoSlotsNeeded} slot(s)).`,
  };
}

export function checkActionFeasibility(
  state: AuctionState,
  candidateTeamId: TeamId,
  activePlayer: Player,
  price: number
): FeasibilityResult {
  const slotsPerTeam = getSlotsPerTeam(state);
  const alpha = state.teams.alpha;
  const bravo = state.teams.bravo;

  const nextAlphaPurse = candidateTeamId === 'alpha' ? alpha.purse - price : alpha.purse;
  const nextBravoPurse = candidateTeamId === 'bravo' ? bravo.purse - price : bravo.purse;

  const nextAlphaSlots =
    slotsPerTeam - alpha.players.length - (candidateTeamId === 'alpha' ? 1 : 0);
  const nextBravoSlots =
    slotsPerTeam - bravo.players.length - (candidateTeamId === 'bravo' ? 1 : 0);

  const remainingPlayers = state.players.filter(
    (p) => p.id !== activePlayer.id && p.status === 'AVAILABLE'
  );

  return checkBudgetFeasibility({
    alphaName: alpha.name,
    bravoName: bravo.name,
    alphaRemainingPurse: nextAlphaPurse,
    alphaSlotsNeeded: nextAlphaSlots,
    bravoRemainingPurse: nextBravoPurse,
    bravoSlotsNeeded: nextBravoSlots,
    remainingPlayers,
  });
}

export function deriveIdleStatus(
  players: Player[],
  activePlayerId: string | null,
  maxDraftedPerTeam: number
): AuctionStatus {
  if (activePlayerId) return 'ACTIVE_BIDDING';
  const total = players.length;
  const sold = players.filter((p) => p.status === 'SOLD').length;
  if (total > 0 && sold >= Math.min(total, maxDraftedPerTeam * 2)) {
    return 'COMPLETED';
  }
  if (sold > 0) return 'NEXT_PLAYER';
  return 'READY';
}

export function setGlobalBidIncrement(
  state: AuctionState,
  increment: number
): ActionResult {
  if (!isValidGlobalIncrement(increment)) {
    return {
      ok: false,
      state,
      error: `Invalid bid increment (${formatINR(increment)}). Only ₹5 Cr, ₹2 Cr, or ₹1 Cr are permitted.`,
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      selectedIncrement: increment,
    },
  };
}

export function getNextValidBid(
  state: AuctionState,
  incrementOverride?: number
): number {
  const activePlayer = state.players.find((p) => p.id === state.activePlayerId);
  if (!activePlayer) return 0;
  if (state.highestBidder === null) {
    return Math.trunc(activePlayer.basePrice);
  }
  const inc = incrementOverride ?? state.selectedIncrement ?? DEFAULT_GLOBAL_BID_INCREMENT;
  return Math.trunc(state.currentBid) + Math.trunc(inc);
}

export function validateBid(
  state: AuctionState,
  teamId: TeamId,
  incrementOverride?: number
): { ok: boolean; error?: string; bidAmount: number; incrementUsed: number } {
  if (state.isPaused) {
    return {
      ok: false,
      bidAmount: 0,
      incrementUsed: 0,
      error: 'Auction is paused by Admin. Resume auction to continue bidding.',
    };
  }
  if (state.status !== 'ACTIVE_BIDDING') {
    return {
      ok: false,
      bidAmount: 0,
      incrementUsed: 0,
      error: `Cannot place bid while auction is in ${state.status} state.`,
    };
  }

  const fullCheck = isOneTeamFull(state);
  if (fullCheck.oneFull && fullCheck.fullTeamId && fullCheck.openTeamId) {
    return {
      ok: false,
      bidAmount: 0,
      incrementUsed: 0,
      error: `${state.teams[fullCheck.fullTeamId].name} is locked (4/4). No bidding allowed — remaining players auto-assign to ${state.teams[fullCheck.openTeamId].name} at 1× base price.`,
    };
  }

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId);
  if (!activePlayer || activePlayer.status !== 'ACTIVE') {
    return {
      ok: false,
      bidAmount: 0,
      incrementUsed: 0,
      error: 'No active player is currently open for bidding.',
    };
  }

  const inc = incrementOverride ?? state.selectedIncrement;
  if (!isValidGlobalIncrement(inc)) {
    return {
      ok: false,
      bidAmount: 0,
      incrementUsed: 0,
      error: `Invalid bid increment (${formatINR(inc)}). Allowed increments are ₹5 Cr, ₹2 Cr, or ₹1 Cr.`,
    };
  }

  const slotsPerTeam = getSlotsPerTeam(state);
  const team = state.teams[teamId];
  const isOpening = state.highestBidder === null;
  const expectedBid = isOpening
    ? Math.trunc(activePlayer.basePrice)
    : Math.trunc(state.currentBid) + inc;

  if (team.players.length >= slotsPerTeam) {
    return {
      ok: false,
      bidAmount: expectedBid,
      incrementUsed: isOpening ? 0 : inc,
      error: `${team.name} is locked (${slotsPerTeam}/${slotsPerTeam} drafted slots full).`,
    };
  }

  if (state.highestBidder === teamId) {
    return {
      ok: false,
      bidAmount: expectedBid,
      incrementUsed: isOpening ? 0 : inc,
      error: `${team.name} already holds the highest bid (${formatINR(state.currentBid)}).`,
    };
  }

  if (team.purse < expectedBid) {
    return {
      ok: false,
      bidAmount: expectedBid,
      incrementUsed: isOpening ? 0 : inc,
      error: `${team.name} has insufficient purse (${formatINR(team.purse)} remaining, needs ${formatINR(expectedBid)}).`,
    };
  }

  const feasibility = checkActionFeasibility(state, teamId, activePlayer, expectedBid);
  if (!feasibility.feasible) {
    return {
      ok: false,
      bidAmount: expectedBid,
      incrementUsed: isOpening ? 0 : inc,
      error: `Bid rejected: ${feasibility.reason}`,
    };
  }

  return {
    ok: true,
    bidAmount: expectedBid,
    incrementUsed: isOpening ? 0 : inc,
  };
}

export function pauseAuction(state: AuctionState): ActionResult {
  if (state.status === 'COMPLETED') {
    return { ok: false, state, error: 'Auction is already completed.' };
  }
  if (state.isPaused) {
    return { ok: true, state };
  }
  return {
    ok: true,
    state: {
      ...state,
      isPaused: true,
      eventLog: [
        {
          time: formatEventTime(),
          type: 'admin',
          text: 'ADMIN PAUSE: Auction paused by administrator.',
        },
        ...state.eventLog,
      ],
    },
  };
}

export function resumeAuction(state: AuctionState): ActionResult {
  if (!state.isPaused) {
    return { ok: true, state };
  }
  return {
    ok: true,
    state: {
      ...state,
      isPaused: false,
      eventLog: [
        {
          time: formatEventTime(),
          type: 'admin',
          text: 'ADMIN RESUME: Auction resumed by administrator.',
        },
        ...state.eventLog,
      ],
    },
  };
}

/**
 * Safely skips/defers the currently active player back to AVAILABLE in the wheel pool.
 * Never alters team purses or completed purchases, preserving compulsory-buy rules.
 */
export function skipActivePlayer(state: AuctionState): ActionResult {
  if (!state.activePlayerId || (state.status !== 'ACTIVE_BIDDING' && state.status !== 'PLAYER_REVEAL')) {
    return {
      ok: false,
      state,
      error: 'No active player on stage to skip.',
    };
  }
  const activePlayer = state.players.find((p) => p.id === state.activePlayerId);
  if (!activePlayer) {
    return { ok: false, state, error: 'Active player not found.' };
  }

  const updatedPlayers = state.players.map((p) =>
    p.id === activePlayer.id ? { ...p, status: 'AVAILABLE' as const } : p
  );
  const nextStatus = deriveIdleStatus(updatedPlayers, null, getSlotsPerTeam(state));

  return {
    ok: true,
    state: {
      ...state,
      activePlayerId: null,
      currentBid: 0,
      highestBidder: null,
      bidHistory: [],
      status: nextStatus,
      players: updatedPlayers,
      eventLog: [
        {
          time: formatEventTime(),
          type: 'admin',
          playerId: activePlayer.id,
          playerName: activePlayer.name,
          playerAvatar: activePlayer.avatar,
          text: `ADMIN SKIP: ${activePlayer.name} returned to wheel pool for later draw.`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function startSpin(state: AuctionState): ActionResult {
  if (state.isPaused) {
    return { ok: false, state, error: 'Auction is paused by Admin. Resume before spinning.' };
  }
  if (state.status !== 'READY' && state.status !== 'NEXT_PLAYER') {
    return {
      ok: false,
      state,
      error: `Cannot spin the wheel during ${state.status} state.`,
    };
  }
  const fullCheck = isOneTeamFull(state);
  if (fullCheck.oneFull && fullCheck.fullTeamId && fullCheck.openTeamId) {
    return {
      ok: false,
      state,
      error: `${state.teams[fullCheck.fullTeamId].name} is full. Remaining players auto-assign to ${state.teams[fullCheck.openTeamId].name} at 1× base price.`,
    };
  }
  if (state.activePlayerId !== null) {
    return {
      ok: false,
      state,
      error: 'Finish the current player auction before spinning again.',
    };
  }
  const available = state.players.filter((p) => p.status === 'AVAILABLE');
  if (available.length === 0) {
    return {
      ok: false,
      state,
      error: 'No available players left in the pool.',
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      status: 'SPINNING',
    },
  };
}

export function completeSpin(state: AuctionState, playerId: string): ActionResult {
  if (state.isPaused) {
    return { ok: false, state, error: 'Auction is paused by Admin.' };
  }
  if (
    state.status !== 'SPINNING' &&
    state.status !== 'READY' &&
    state.status !== 'NEXT_PLAYER'
  ) {
    return {
      ok: false,
      state,
      error: `Cannot select a player during ${state.status} state.`,
    };
  }
  const fullCheck = isOneTeamFull(state);
  if (fullCheck.oneFull && fullCheck.openTeamId) {
    return {
      ok: false,
      state,
      error: `One team is full — auto-assign remaining players to ${state.teams[fullCheck.openTeamId].name} instead of wheel selection.`,
    };
  }
  if (state.activePlayerId !== null) {
    return {
      ok: false,
      state,
      error: 'Another player is already active on stage.',
    };
  }
  const chosen = state.players.find((p) => p.id === playerId);
  if (!chosen) {
    return { ok: false, state, error: 'Selected player not found.' };
  }
  if (chosen.status !== 'AVAILABLE') {
    return {
      ok: false,
      state,
      error: `${chosen.name} is already ${chosen.status} and cannot be selected again.`,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      activePlayerId: chosen.id,
      status: 'PLAYER_REVEAL',
      currentBid: 0,
      highestBidder: null,
      bidHistory: [],
      players: state.players.map((p) =>
        p.id === chosen.id ? { ...p, status: 'ACTIVE' } : p
      ),
      eventLog: [
        {
          time: formatEventTime(),
          type: 'info',
          playerId: chosen.id,
          playerName: chosen.name,
          playerAvatar: chosen.avatar,
          text: `${chosen.name} (${getTierName(chosen.tier)}) drawn by selection wheel.`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function enterAuction(state: AuctionState): ActionResult {
  if (!state.activePlayerId) {
    return { ok: false, state, error: 'No player revealed to enter auction.' };
  }
  if (state.status !== 'PLAYER_REVEAL' && state.status !== 'ACTIVE_BIDDING') {
    return {
      ok: false,
      state,
      error: `Cannot enter bidding arena from ${state.status} state.`,
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      status: 'ACTIVE_BIDDING',
    },
  };
}

export function quickDrawPlayer(
  state: AuctionState,
  rng: () => number = Math.random
): ActionResult {
  if (state.isPaused) {
    return { ok: false, state, error: 'Auction is paused by Admin. Resume before drawing.' };
  }
  if (state.status !== 'READY' && state.status !== 'NEXT_PLAYER') {
    return {
      ok: false,
      state,
      error: `Cannot draw a player while in ${state.status} state.`,
    };
  }
  const fullCheck = isOneTeamFull(state);
  if (fullCheck.oneFull && fullCheck.openTeamId) {
    return {
      ok: false,
      state,
      error: `One team is full — auto-assign remaining players to ${state.teams[fullCheck.openTeamId].name} instead.`,
    };
  }
  const available = state.players.filter((p) => p.status === 'AVAILABLE');
  if (available.length === 0) {
    return { ok: false, state, error: 'No available players left.' };
  }
  const index = Math.min(available.length - 1, Math.floor(rng() * available.length));
  const chosen = available[index];
  return {
    ok: true,
    state: {
      ...state,
      activePlayerId: chosen.id,
      status: 'ACTIVE_BIDDING',
      currentBid: 0,
      highestBidder: null,
      bidHistory: [],
      players: state.players.map((p) =>
        p.id === chosen.id ? { ...p, status: 'ACTIVE' } : p
      ),
      eventLog: [
        {
          time: formatEventTime(),
          type: 'info',
          playerId: chosen.id,
          playerName: chosen.name,
          playerAvatar: chosen.avatar,
          text: `${chosen.name} (${getTierName(chosen.tier)}) drawn directly to the Live Arena.`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function placeBid(
  state: AuctionState,
  teamId: TeamId,
  incrementOverride?: number
): ActionResult {
  const check = validateBid(state, teamId, incrementOverride);
  if (!check.ok) {
    return { ok: false, state, error: check.error };
  }

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId)!;
  const team = state.teams[teamId];
  const bidAmount = check.bidAmount;
  const nextSelectedIncrement: GlobalBidIncrement =
    incrementOverride !== undefined && isValidGlobalIncrement(incrementOverride)
      ? incrementOverride
      : state.selectedIncrement;
  const now = formatEventTime();
  const stepText =
    check.incrementUsed === 0 ? 'Opening Bid' : `+${formatINR(check.incrementUsed)}`;

  return {
    ok: true,
    state: {
      ...state,
      selectedIncrement: nextSelectedIncrement,
      currentBid: bidAmount,
      highestBidder: teamId,
      bidHistory: [
        {
          teamId,
          teamName: team.name,
          amount: bidAmount,
          incrementUsed: check.incrementUsed,
          timestamp: now,
        },
        ...state.bidHistory,
      ],
      eventLog: [
        {
          time: now,
          type: 'bid',
          playerId: activePlayer.id,
          playerName: activePlayer.name,
          playerAvatar: activePlayer.avatar,
          teamId,
          amount: bidAmount,
          text: `${team.name} bid ${formatINR(bidAmount)} for ${activePlayer.name} (${stepText}).`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function finalizeBidSale(state: AuctionState): ActionResult {
  if (state.isPaused) {
    return { ok: false, state, error: 'Auction is paused by Admin. Resume before finalizing sale.' };
  }
  if (state.status !== 'ACTIVE_BIDDING') {
    return {
      ok: false,
      state,
      error: `Cannot finalize sale while in ${state.status} state.`,
    };
  }

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId);
  if (!activePlayer || activePlayer.status !== 'ACTIVE') {
    return { ok: false, state, error: 'No active player to sell.' };
  }
  if (!state.highestBidder) {
    return {
      ok: false,
      state,
      error: 'No bids placed yet. Use FORCE BUY — COIN FLIP 2× if neither team bids.',
    };
  }

  const teamId = state.highestBidder;
  const team = state.teams[teamId];
  const price = Math.trunc(state.currentBid);
  const slotsPerTeam = getSlotsPerTeam(state);

  if (
    team.players.includes(activePlayer.id) ||
    state.teams.alpha.players.includes(activePlayer.id) ||
    state.teams.bravo.players.includes(activePlayer.id)
  ) {
    return { ok: false, state, error: `${activePlayer.name} is already on a roster.` };
  }
  if (team.players.length >= slotsPerTeam) {
    return { ok: false, state, error: `${team.name} roster is already full.` };
  }
  if (team.purse < price) {
    return { ok: false, state, error: `${team.name} has insufficient purse.` };
  }
  if (price < activePlayer.basePrice) {
    return { ok: false, state, error: 'Final price cannot be lower than base price.' };
  }

  const feasibility = checkActionFeasibility(state, teamId, activePlayer, price);
  if (!feasibility.feasible) {
    return { ok: false, state, error: feasibility.reason };
  }

  const now = formatEventTime();
  const remainingPurseAfter = team.purse - price;
  const bidHistoryChronological = [...state.bidHistory].reverse();
  const reason = `Normal Sold (${bidHistoryChronological.length} bid${bidHistoryChronological.length === 1 ? '' : 's'})`;

  const record = {
    playerId: activePlayer.id,
    playerName: activePlayer.name,
    playerAvatar: activePlayer.avatar,
    tier: activePlayer.tier,
    basePrice: activePlayer.basePrice,
    teamId,
    teamName: team.name,
    price,
    remainingPurseAfter,
    method: 'NORMAL_SOLD' as const,
    reason,
    wasCoinFlip: false,
    bidIncrementHistory: bidHistoryChronological,
  };

  const purchase: PurchaseRecord = {
    id: `tx-${activePlayer.id}-${Date.now()}`,
    playerId: activePlayer.id,
    playerName: activePlayer.name,
    playerAvatar: activePlayer.avatar,
    tier: activePlayer.tier,
    basePrice: activePlayer.basePrice,
    teamId,
    teamName: team.name,
    price,
    remainingPurseAfter,
    method: 'NORMAL_SOLD',
    reason,
    bidIncrementHistory: bidHistoryChronological,
    timestamp: now,
  };

  const updatedPlayers = state.players.map((p) =>
    p.id === activePlayer.id
      ? {
          ...p,
          status: 'SOLD' as const,
          soldTo: teamId,
          soldPrice: price,
          soldMethod: 'NORMAL_SOLD' as const,
        }
      : p
  );

  const nextState: AuctionState = {
    ...state,
    adminWarning: null,
    activePlayerId: null,
    currentBid: 0,
    highestBidder: null,
    bidHistory: [],
    status: 'SOLD',
    lastSoldRecord: record,
    purchaseHistory: [purchase, ...state.purchaseHistory],
    teams: {
      ...state.teams,
      [teamId]: {
        ...team,
        players: [...team.players, activePlayer.id],
        purse: remainingPurseAfter,
        spent: team.spent + price,
      },
    },
    players: updatedPlayers,
    eventLog: [
      {
        time: now,
        type: 'sold',
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        playerAvatar: activePlayer.avatar,
        teamId,
        amount: price,
        text: `NORMAL SOLD: ${activePlayer.name} → ${team.name} for ${formatINR(price)} (Purse Left: ${formatINR(remainingPurseAfter)}).`,
      },
      ...state.eventLog,
    ],
  };

  // Immediately lock full team and auto-assign remaining unsold players at 1× base price
  if (isOneTeamFull(nextState).oneFull) {
    const autoRes = autoCompleteRemainingSquad(nextState, { preserveStatus: 'SOLD' });
    return { ok: true, state: autoRes.state, record, error: autoRes.error };
  }

  return { ok: true, state: nextState, record };
}

/**
 * Evaluates eligibility for FORCE BUY — COIN FLIP 2× (when zero bids are placed).
 */
export function evaluateForceBuy(
  state: AuctionState,
  rng: () => number = Math.random
): ForceBuyEvaluation {
  const activePlayer = state.players.find((p) => p.id === state.activePlayerId);
  if (!activePlayer || activePlayer.status !== 'ACTIVE') {
    return {
      eligibleTeams: [],
      chosenTeam: null,
      forcePrice: 0,
      wasCoinFlip: false,
      reason: '',
      ineligibleReasons: {},
      error: 'No active player on stage for Force Buy.',
    };
  }

  if (state.highestBidder !== null || state.bidHistory.length > 0) {
    return {
      eligibleTeams: [],
      chosenTeam: null,
      forcePrice: Math.trunc(activePlayer.basePrice) * 2,
      wasCoinFlip: false,
      reason: '',
      ineligibleReasons: {},
      error: 'Force Buy is only available when neither team has placed a bid.',
    };
  }

  const slotsPerTeam = getSlotsPerTeam(state);
  const forcePrice = Math.trunc(activePlayer.basePrice) * 2;
  const ineligibleReasons: Partial<Record<TeamId, string>> = {};
  const eligibleTeams: TeamId[] = [];

  for (const id of ['alpha', 'bravo'] as const) {
    const t = state.teams[id];
    if (t.players.length >= slotsPerTeam) {
      ineligibleReasons[id] = `${t.name} is locked (${slotsPerTeam}/${slotsPerTeam} full)`;
      continue;
    }
    if (t.purse < forcePrice) {
      ineligibleReasons[id] = `${t.name} lacks ${formatINR(forcePrice)} purse (${formatINR(t.purse)} left)`;
      continue;
    }
    const feas = checkActionFeasibility(state, id, activePlayer, forcePrice);
    if (!feas.feasible) {
      ineligibleReasons[id] = feas.reason || `${t.name} would violate remaining budget feasibility`;
      continue;
    }
    eligibleTeams.push(id);
  }

  if (eligibleTeams.length === 0) {
    const details = Object.values(ineligibleReasons).join(' • ');
    return {
      eligibleTeams: [],
      chosenTeam: null,
      forcePrice,
      wasCoinFlip: false,
      reason: '',
      ineligibleReasons,
      error: `Cannot Force Buy ${activePlayer.name} at ${formatINR(forcePrice)} (2× Base): ${details}`,
    };
  }

  if (eligibleTeams.length === 1) {
    const onlyId = eligibleTeams[0];
    const otherId: TeamId = onlyId === 'alpha' ? 'bravo' : 'alpha';
    const skipReason = ineligibleReasons[otherId] || 'other team ineligible';
    return {
      eligibleTeams,
      chosenTeam: onlyId,
      forcePrice,
      wasCoinFlip: false,
      coinFlipResult: `Auto-assigned without flip (${skipReason})`,
      reason: `Only ${state.teams[onlyId].name} eligible (${skipReason}); auto-assigned at 2× base price.`,
      ineligibleReasons,
    };
  }

  const chosenTeam: TeamId = rng() < 0.5 ? 'alpha' : 'bravo';
  return {
    eligibleTeams,
    chosenTeam,
    forcePrice,
    wasCoinFlip: true,
    coinFlipResult: `50/50 Coin Flip landed on ${state.teams[chosenTeam].name}`,
    reason: `No bids — Fair 50/50 coin flip landed on ${state.teams[chosenTeam].name} at 2× base price.`,
    ineligibleReasons,
  };
}

/**
 * Executes FORCE BUY — COIN FLIP 2× (when 2 teams eligible)
 * or AUTO ASSIGNED — ONLY TEAM ELIGIBLE (when 1 team eligible).
 */
export function executeForceBuyCoinFlip(
  state: AuctionState,
  preselectedWinner?: TeamId,
  rng: () => number = Math.random
): ActionResult {
  if (state.isPaused) {
    return { ok: false, state, error: 'Auction is paused by Admin. Resume before Force Buy.' };
  }
  if (state.status !== 'ACTIVE_BIDDING') {
    return {
      ok: false,
      state,
      error: `Cannot execute Force Buy while in ${state.status} state.`,
    };
  }

  const evalResult = evaluateForceBuy(state, rng);
  if (!evalResult.chosenTeam) {
    return { ok: false, state, error: evalResult.error };
  }

  let teamId = evalResult.chosenTeam;
  let coinFlipResult = evalResult.coinFlipResult;
  let reason = evalResult.reason;

  if (preselectedWinner) {
    if (!evalResult.eligibleTeams.includes(preselectedWinner)) {
      return {
        ok: false,
        state,
        error: `${state.teams[preselectedWinner].name} is not eligible (${evalResult.ineligibleReasons[preselectedWinner] || 'ineligible'}).`,
      };
    }
    teamId = preselectedWinner;
    if (evalResult.wasCoinFlip) {
      coinFlipResult = `50/50 Coin Flip landed on ${state.teams[teamId].name}`;
      reason = `No bids — Fair 50/50 coin flip landed on ${state.teams[teamId].name} at 2× base price.`;
    }
  }

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId)!;
  const team = state.teams[teamId];
  const price = evalResult.forcePrice;
  const remainingPurseAfter = team.purse - price;
  const now = formatEventTime();
  const method = evalResult.wasCoinFlip
    ? ('FORCE_BUY_COIN_FLIP' as const)
    : ('AUTO_ASSIGNED_ONLY_ELIGIBLE' as const);

  const record = {
    playerId: activePlayer.id,
    playerName: activePlayer.name,
    playerAvatar: activePlayer.avatar,
    tier: activePlayer.tier,
    basePrice: activePlayer.basePrice,
    teamId,
    teamName: team.name,
    price,
    remainingPurseAfter,
    method,
    reason,
    coinFlipResult,
    wasCoinFlip: evalResult.wasCoinFlip,
    bidIncrementHistory: [],
  };

  const purchase: PurchaseRecord = {
    id: `tx-${activePlayer.id}-${Date.now()}`,
    playerId: activePlayer.id,
    playerName: activePlayer.name,
    playerAvatar: activePlayer.avatar,
    tier: activePlayer.tier,
    basePrice: activePlayer.basePrice,
    teamId,
    teamName: team.name,
    price,
    remainingPurseAfter,
    method,
    reason: evalResult.wasCoinFlip ? 'No bids' : 'Only team eligible',
    coinFlipResult,
    bidIncrementHistory: [],
    timestamp: now,
  };

  const updatedPlayers = state.players.map((p) =>
    p.id === activePlayer.id
      ? {
          ...p,
          status: 'SOLD' as const,
          soldTo: teamId,
          soldPrice: price,
          soldMethod: method,
        }
      : p
  );

  const label = evalResult.wasCoinFlip
    ? 'FORCE SOLD — COIN FLIP'
    : 'AUTO ASSIGNED — ONLY TEAM ELIGIBLE';

  const nextState: AuctionState = {
    ...state,
    adminWarning: null,
    activePlayerId: null,
    currentBid: 0,
    highestBidder: null,
    bidHistory: [],
    status: 'FORCE_SOLD',
    lastSoldRecord: record,
    purchaseHistory: [purchase, ...state.purchaseHistory],
    teams: {
      ...state.teams,
      [teamId]: {
        ...team,
        players: [...team.players, activePlayer.id],
        purse: remainingPurseAfter,
        spent: team.spent + price,
      },
    },
    players: updatedPlayers,
    eventLog: [
      {
        time: now,
        type: evalResult.wasCoinFlip ? 'force_sold' : 'auto_assigned',
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        playerAvatar: activePlayer.avatar,
        teamId,
        amount: price,
        text: `${label}: ${activePlayer.name} → ${team.name} at ${formatINR(price)} (2× Base ${formatINR(activePlayer.basePrice)}; Purse Left: ${formatINR(remainingPurseAfter)}).`,
      },
      ...state.eventLog,
    ],
  };

  // Immediately lock full team and auto-assign remaining unsold players at 1× base price
  if (isOneTeamFull(nextState).oneFull) {
    const autoRes = autoCompleteRemainingSquad(nextState, { preserveStatus: 'FORCE_SOLD' });
    return { ok: true, state: autoRes.state, record, error: autoRes.error };
  }

  return { ok: true, state: nextState, record };
}

/**
 * Automatically assigns remaining unsold players to the sole open team
 * at exactly 1× original base price each once the other team fills all 4 drafted slots.
 * Validates purse and roster capacity before each individual assignment;
 * if unaffordable, stops immediately and sets an adminWarning without negative purse.
 */
export function autoCompleteRemainingSquad(
  state: AuctionState,
  options?: { preserveStatus?: AuctionStatus }
): ActionResult {
  if (state.isPaused && !options?.preserveStatus) {
    return { ok: false, state, error: 'Auction is paused by Admin. Resume before auto-completing.' };
  }
  const slotsPerTeam = getSlotsPerTeam(state);
  const fullCheck = isOneTeamFull(state);
  if (!fullCheck.oneFull || !fullCheck.openTeamId || !fullCheck.fullTeamId) {
    return {
      ok: false,
      state,
      error: 'Automatic squad completion applies only when one team has filled all drafted slots.',
    };
  }

  if (state.activePlayerId !== null) {
    return {
      ok: false,
      state,
      error: 'Resolve the current active player before auto-completing remaining slots.',
    };
  }

  const openTeamId = fullCheck.openTeamId;
  const fullTeam = state.teams[fullCheck.fullTeamId];
  const openTeam = state.teams[openTeamId];
  const slotsNeeded = slotsPerTeam - openTeam.players.length;
  const available = state.players.filter((p) => p.status === 'AVAILABLE');

  if (slotsNeeded <= 0) {
    return {
      ok: true,
      state: { ...state, status: options?.preserveStatus ?? 'COMPLETED', adminWarning: null },
    };
  }

  if (available.length === 0) {
    const warn = `Automatic assignment stopped: no available players remain to fill ${openTeam.name}'s ${slotsNeeded} remaining slot(s).`;
    return {
      ok: false,
      state: { ...state, adminWarning: warn },
      error: warn,
    };
  }

  const now = formatEventTime();
  let runningPurse = openTeam.purse;
  let runningSpent = openTeam.spent;
  let remainingSlots = slotsNeeded;
  const addedIds: string[] = [];
  const newPurchases: PurchaseRecord[] = [];
  const newEvents = [...state.eventLog];
  const assignMap = new Map<string, number>();
  let adminWarning: string | null = null;

  for (let i = 0; i < available.length && remainingSlots > 0; i++) {
    const p = available[i];
    if (openTeam.players.includes(p.id) || fullTeam.players.includes(p.id) || p.status !== 'AVAILABLE') {
      continue;
    }

    const basePrice1x = Math.trunc(p.basePrice);
    // Validate roster capacity and purse before EACH individual assignment
    if (remainingSlots <= 0) {
      break;
    }
    if (runningPurse < basePrice1x) {
      adminWarning = `Automatic assignment stopped: ${openTeam.name} has ${formatINR(runningPurse)} remaining and cannot afford ${p.name}'s base price (${formatINR(basePrice1x)}).`;
      newEvents.unshift({
        time: now,
        type: 'error',
        playerId: p.id,
        playerName: p.name,
        playerAvatar: p.avatar,
        teamId: openTeamId,
        text: `ADMIN WARNING: ${adminWarning}`,
      });
      break;
    }

    runningPurse -= basePrice1x;
    runningSpent += basePrice1x;
    remainingSlots -= 1;
    addedIds.push(p.id);
    assignMap.set(p.id, basePrice1x);

    const tx: PurchaseRecord = {
      id: `tx-auto-${p.id}-${Date.now()}-${i}`,
      playerId: p.id,
      playerName: p.name,
      playerAvatar: p.avatar,
      tier: p.tier,
      basePrice: p.basePrice,
      teamId: openTeamId,
      teamName: openTeam.name,
      price: basePrice1x,
      remainingPurseAfter: runningPurse,
      method: 'AUTO_SOLD_BASE_PRICE',
      reason: `${fullTeam.name} reached ${slotsPerTeam}/${slotsPerTeam} slots (locked)`,
      coinFlipResult: `Auto-assigned to ${openTeam.name} (1× Base Price)`,
      bidIncrementHistory: [],
      timestamp: now,
    };

    newPurchases.unshift(tx);
    newEvents.unshift({
      time: now,
      type: 'auto_assigned',
      playerId: p.id,
      playerName: p.name,
      playerAvatar: p.avatar,
      teamId: openTeamId,
      amount: basePrice1x,
      text: `AUTO SOLD — BASE PRICE: ${p.name} → ${openTeam.name} at ${formatINR(basePrice1x)} (1× Base; Purse Left: ${formatINR(runningPurse)}).`,
    });
  }

  const updatedPlayers = state.players.map((p) => {
    const assignedPrice = assignMap.get(p.id);
    if (assignedPrice === undefined) return p;
    return {
      ...p,
      status: 'SOLD' as const,
      soldTo: openTeamId,
      soldPrice: assignedPrice,
      soldMethod: 'AUTO_SOLD_BASE_PRICE' as const,
    };
  });

  const derived = deriveIdleStatus(updatedPlayers, null, slotsPerTeam);
  const nextState: AuctionState = {
    ...state,
    adminWarning,
    status: options?.preserveStatus ?? derived,
    autoAssignedBatch: [...newPurchases].reverse(),
    purchaseHistory: [...newPurchases, ...state.purchaseHistory],
    eventLog: newEvents,
    teams: {
      ...state.teams,
      [openTeamId]: {
        ...openTeam,
        players: [...openTeam.players, ...addedIds],
        purse: runningPurse,
        spent: runningSpent,
      },
    },
    players: updatedPlayers,
  };

  if (adminWarning) {
    return { ok: addedIds.length > 0, state: nextState, error: adminWarning };
  }

  return { ok: true, state: nextState };
}

export function acknowledgeSaleAndProceed(state: AuctionState): ActionResult {
  if (state.status !== 'SOLD' && state.status !== 'FORCE_SOLD') {
    return { ok: true, state };
  }
  const slots = getSlotsPerTeam(state);
  const baseNext: AuctionState = {
    ...state,
    status: deriveIdleStatus(state.players, null, slots),
  };

  // Fallback check if any available players remain while one team is full
  const fullCheck = isOneTeamFull(baseNext);
  if (fullCheck.oneFull && baseNext.players.some((p) => p.status === 'AVAILABLE')) {
    return autoCompleteRemainingSquad(baseNext);
  }

  return { ok: true, state: baseNext };
}

export function dismissAutoAssignedBatch(state: AuctionState): AuctionState {
  if (state.autoAssignedBatch.length === 0) return state;
  return { ...state, autoAssignedBatch: [] };
}

export function releasePlayerFromTeam(state: AuctionState, playerId: string): ActionResult {
  const target = state.players.find((p) => p.id === playerId);
  if (!target || target.status !== 'SOLD' || !target.soldTo) {
    return { ok: false, state, error: 'Player is not currently sold to a team.' };
  }

  const teamId = target.soldTo;
  const team = state.teams[teamId];
  const refund = Math.trunc(target.soldPrice ?? 0);

  const updatedPlayers = state.players.map((p) =>
    p.id === playerId
      ? { ...p, status: 'AVAILABLE' as const, soldTo: null, soldPrice: null, soldMethod: null }
      : p
  );

  const updatedTeams = {
    ...state.teams,
    [teamId]: {
      ...team,
      players: team.players.filter((id) => id !== playerId),
    },
  };

  const reconciledTeams = recomputeTeamFinances(updatedTeams, updatedPlayers);
  const nextStatus = deriveIdleStatus(
    updatedPlayers,
    state.activePlayerId,
    getSlotsPerTeam(state)
  );

  return {
    ok: true,
    state: {
      ...state,
      status: nextStatus,
      autoAssignedBatch: state.autoAssignedBatch.filter((tx) => tx.playerId !== playerId),
      teams: reconciledTeams,
      players: updatedPlayers,
      purchaseHistory: state.purchaseHistory.filter((tx) => tx.playerId !== playerId),
      lastSoldRecord:
        state.lastSoldRecord?.playerId === playerId ? null : state.lastSoldRecord,
      eventLog: [
        {
          time: formatEventTime(),
          type: 'admin',
          playerId: target.id,
          playerName: target.name,
          playerAvatar: target.avatar,
          teamId,
          amount: refund,
          text: `RELEASED: ${target.name} removed from ${team.name} (Refunded ${formatINR(refund)}).`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function removePlayerFromPool(state: AuctionState, playerId: string): ActionResult {
  const target = state.players.find((p) => p.id === playerId);
  if (!target) return { ok: false, state, error: 'Player not found.' };

  const updatedPlayers = state.players.filter((p) => p.id !== playerId);
  const wasActive = state.activePlayerId === playerId;
  const nextActiveId = wasActive ? null : state.activePlayerId;

  const updatedTeams = recomputeTeamFinances(
    {
      alpha: {
        ...state.teams.alpha,
        players: state.teams.alpha.players.filter((id) => id !== playerId),
      },
      bravo: {
        ...state.teams.bravo,
        players: state.teams.bravo.players.filter((id) => id !== playerId),
      },
    },
    updatedPlayers
  );

  const nextMax = Math.min(
    state.config.maxDraftedPerTeam,
    Math.max(1, Math.floor(updatedPlayers.length / 2))
  );

  return {
    ok: true,
    state: {
      ...state,
      activePlayerId: nextActiveId,
      currentBid: wasActive ? 0 : state.currentBid,
      highestBidder: wasActive ? null : state.highestBidder,
      bidHistory: wasActive ? [] : state.bidHistory,
      autoAssignedBatch: state.autoAssignedBatch.filter((tx) => tx.playerId !== playerId),
      status: deriveIdleStatus(updatedPlayers, nextActiveId, nextMax),
      teams: updatedTeams,
      players: updatedPlayers,
      purchaseHistory: state.purchaseHistory.filter((tx) => tx.playerId !== playerId),
      lastSoldRecord:
        state.lastSoldRecord?.playerId === playerId ? null : state.lastSoldRecord,
      eventLog: [
        {
          time: formatEventTime(),
          type: 'admin',
          playerId: target.id,
          playerName: target.name,
          playerAvatar: target.avatar,
          text: `REMOVED: ${target.name} removed from auction pool.`,
        },
        ...state.eventLog,
      ],
    },
  };
}

export function recomputeTeamFinances(
  teams: { alpha: Team; bravo: Team },
  players: Player[]
): { alpha: Team; bravo: Team } {
  const rebuildTeam = (teamId: TeamId, team: Team): Team => {
    const ownedPlayers = players.filter((p) => p.status === 'SOLD' && p.soldTo === teamId);
    const ownedIds = ownedPlayers.map((p) => p.id);
    const orderedIds = [
      ...team.players.filter((id) => ownedIds.includes(id)),
      ...ownedIds.filter((id) => !team.players.includes(id)),
    ];
    const spent = ownedPlayers.reduce((sum, p) => sum + Math.trunc(p.soldPrice ?? 0), 0);
    const startingPurse = Math.trunc(team.startingPurse);
    return {
      ...team,
      startingPurse,
      players: orderedIds,
      spent,
      purse: startingPurse - spent,
    };
  };

  return {
    alpha: rebuildTeam('alpha', teams.alpha),
    bravo: rebuildTeam('bravo', teams.bravo),
  };
}

export interface ConfigValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateConfiguration(
  config: AuctionConfig,
  teams: { alpha: Team; bravo: Team },
  players: Player[]
): ConfigValidationResult {
  const errors: string[] = [];

  if (!config.leagueName.trim()) {
    errors.push('League name cannot be empty.');
  }
  if (!Number.isSafeInteger(config.startingPursePerTeam) || config.startingPursePerTeam <= 0) {
    errors.push('Starting purse must be a positive integer INR value.');
  }
  if (!Number.isSafeInteger(config.maxDraftedPerTeam) || config.maxDraftedPerTeam < 1) {
    errors.push('Drafted players per team must be at least 1.');
  }

  if (!teams.alpha.name.trim() || !teams.bravo.name.trim()) {
    errors.push('Both team names are required.');
  }
  if (teams.alpha.name.trim().toLowerCase() === teams.bravo.name.trim().toLowerCase()) {
    errors.push('Team names must be distinct.');
  }
  if (!teams.alpha.captain.trim() || !teams.bravo.captain.trim()) {
    errors.push('Both captain names are required.');
  }

  const requiredPlayers = config.maxDraftedPerTeam * 2;
  if (players.length < requiredPlayers) {
    errors.push(
      `At least ${requiredPlayers} players are required for ${config.maxDraftedPerTeam} drafted slots per team (currently ${players.length}).`
    );
  }

  const seenNames = new Set<string>();
  for (const p of players) {
    const norm = p.name.trim().toLowerCase();
    if (!norm) {
      errors.push('Every player must have a name.');
      break;
    }
    if (seenNames.has(norm)) {
      errors.push(`Duplicate player name detected: "${p.name}".`);
    }
    seenNames.add(norm);
    if (!Number.isSafeInteger(p.basePrice) || p.basePrice <= 0) {
      errors.push(`${p.name || 'Player'} must have a positive base price.`);
    }
  }

  if (errors.length === 0) {
    const available = players.filter((p) => p.status !== 'SOLD');
    const alphaSlotsNeeded = config.maxDraftedPerTeam - teams.alpha.players.length;
    const bravoSlotsNeeded = config.maxDraftedPerTeam - teams.bravo.players.length;
    const feasibility = checkBudgetFeasibility({
      alphaName: teams.alpha.name,
      bravoName: teams.bravo.name,
      alphaRemainingPurse: teams.alpha.purse,
      alphaSlotsNeeded,
      bravoRemainingPurse: teams.bravo.purse,
      bravoSlotsNeeded,
      remainingPlayers: available,
    });
    if (!feasibility.feasible && feasibility.reason) {
      errors.push(`Invalid budget setup: ${feasibility.reason}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function verifyAuctionInvariants(state: AuctionState): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  const slots = getSlotsPerTeam(state);
  const fin = computeFinancialSnapshot(state);

  if (state.teams.alpha.purse < 0) violations.push('Team Ajay purse is negative.');
  if (state.teams.bravo.purse < 0) violations.push('Team Arpit purse is negative.');
  if (state.teams.alpha.purse !== fin.alphaPurse) violations.push('Team Ajay purse mismatch.');
  if (state.teams.bravo.purse !== fin.bravoPurse) violations.push('Team Arpit purse mismatch.');
  if (state.teams.alpha.spent !== fin.alphaSpent) violations.push('Team Ajay spent mismatch.');
  if (state.teams.bravo.spent !== fin.bravoSpent) violations.push('Team Arpit spent mismatch.');
  if (fin.combinedSpending + fin.leagueRemainingBudget !== fin.combinedStartingBudget) {
    violations.push('Combined spending + remaining budget does not equal total starting budget.');
  }

  const alphaSet = new Set(state.teams.alpha.players);
  const bravoSet = new Set(state.teams.bravo.players);
  if (alphaSet.size !== state.teams.alpha.players.length) {
    violations.push('Duplicate player ID in Team Ajay roster.');
  }
  if (bravoSet.size !== state.teams.bravo.players.length) {
    violations.push('Duplicate player ID in Team Arpit roster.');
  }
  for (const id of alphaSet) {
    if (bravoSet.has(id)) {
      violations.push(`Player ${id} appears in both rosters.`);
    }
  }

  if (state.teams.alpha.players.length > slots) {
    violations.push('Team Ajay exceeded max drafted players.');
  }
  if (state.teams.bravo.players.length > slots) {
    violations.push('Team Arpit exceeded max drafted players.');
  }

  const soldPlayers = state.players.filter((p) => p.status === 'SOLD');
  for (const p of soldPlayers) {
    if (!p.soldTo || p.soldPrice === null || p.soldPrice < p.basePrice) {
      violations.push(`Invalid sold record on player ${p.name}.`);
    }
    if (
      (p.soldMethod === 'FORCE_BUY_COIN_FLIP' || p.soldMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE') &&
      p.soldPrice !== p.basePrice * 2
    ) {
      violations.push(`2× assignment price for ${p.name} is not 2× base price.`);
    }
    if (p.soldMethod === 'AUTO_SOLD_BASE_PRICE' && p.soldPrice !== p.basePrice) {
      violations.push(`Auto-sold price for ${p.name} is not 1× base price.`);
    }
    const txMatches = state.purchaseHistory.filter((tx) => tx.playerId === p.id);
    if (txMatches.length > 1) {
      violations.push(`Duplicate purchase history record for ${p.name}.`);
    }
  }

  if (state.status === 'COMPLETED') {
    if (soldPlayers.length !== state.players.length) {
      violations.push(`Expected all ${state.players.length} players sold, got ${soldPlayers.length}.`);
    }
    if (state.teams.alpha.players.length !== slots) {
      violations.push(`Team Ajay finished with ${state.teams.alpha.players.length} instead of ${slots}.`);
    }
    if (state.teams.bravo.players.length !== slots) {
      violations.push(`Team Arpit finished with ${state.teams.bravo.players.length} instead of ${slots}.`);
    }
  }

  return { ok: violations.length === 0, violations };
}

export function getPurchaseMethodLabel(method: Player['soldMethod']): string {
  if (method === 'AUTO_SOLD_BASE_PRICE') {
    return 'AUTO SOLD — BASE PRICE';
  }
  if (method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE') {
    return 'AUTO ASSIGNED — ONLY TEAM ELIGIBLE';
  }
  if (method === 'FORCE_BUY_COIN_FLIP') {
    return 'FORCE SOLD — COIN FLIP';
  }
  if (method === 'NORMAL_SOLD') {
    return 'NORMAL SOLD';
  }
  return '—';
}

export function buildResultsCSV(state: AuctionState): string {
  const esc = (val: string | number) => {
    const s = String(val);
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows: string[] = [
    [
      'Player',
      'Tier',
      'Base Price (INR)',
      'Base Price (Display)',
      'Status',
      'Purchase Type',
      'Winning Team',
      'Captain',
      'Final Price (INR)',
      'Final Price (Display)',
      'Coin Flip / Auto-Assign / Bid Details',
      'Remaining Purse After',
      'Timestamp',
    ].join(','),
  ];

  for (const p of state.players) {
    const team = p.soldTo ? state.teams[p.soldTo] : null;
    const tx = state.purchaseHistory.find((r) => r.playerId === p.id);
    const purchaseType = getPurchaseMethodLabel(p.soldMethod);
    const details = tx
      ? tx.method === 'FORCE_BUY_COIN_FLIP' ||
        tx.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE' ||
        tx.method === 'AUTO_SOLD_BASE_PRICE'
        ? `${tx.coinFlipResult || purchaseType} (Reason: ${tx.reason})`
        : tx.bidIncrementHistory
            .map(
              (b) =>
                `${b.teamName}: ${formatINR(b.amount)}${
                  b.incrementUsed > 0 ? ` (+${formatINR(b.incrementUsed)})` : ' (Open)'
                }`
            )
            .join(' | ')
      : '—';

    rows.push(
      [
        esc(p.name),
        esc(`${getTierName(p.tier)} (${getTierLabel(p.tier)})`),
        esc(p.basePrice),
        esc(formatINR(p.basePrice)),
        esc(p.status),
        esc(purchaseType),
        esc(team ? team.name : 'Unassigned'),
        esc(team ? team.captain : '—'),
        esc(p.soldPrice ?? 0),
        esc(p.soldPrice ? formatINR(p.soldPrice) : '—'),
        esc(details),
        esc(tx ? formatINR(tx.remainingPurseAfter) : '—'),
        esc(tx ? tx.timestamp : '—'),
      ].join(',')
    );
  }

  rows.push('');
  rows.push(
    [
      'Team Summary',
      'Captain',
      'Drafted Count',
      'Total Squad (incl. Captain)',
      'Spent (INR)',
      'Spent (Display)',
      'Remaining Purse (INR)',
      'Remaining Purse (Display)',
    ].join(',')
  );

  const fin = computeFinancialSnapshot(state);
  (['alpha', 'bravo'] as const).forEach((id) => {
    const t = state.teams[id];
    const spent = id === 'alpha' ? fin.alphaSpent : fin.bravoSpent;
    const purse = id === 'alpha' ? fin.alphaPurse : fin.bravoPurse;
    rows.push(
      [
        esc(t.name),
        esc(t.captain),
        esc(t.players.length),
        esc(t.players.length + (state.config.captainSeparate ? 1 : 0)),
        esc(spent),
        esc(formatINR(spent)),
        esc(purse),
        esc(formatINR(purse)),
      ].join(',')
    );
  });

  return rows.join('\n');
}

export interface TierAnalytics {
  tier: 1 | 2 | 3;
  tierName: string;
  totalCount: number;
  soldCount: number;
  remainingCount: number;
  totalSpend: number;
  avgSoldPrice: number;
}

export interface TeamAnalytics {
  teamId: TeamId;
  teamName: string;
  captain: string;
  startingPurse: number;
  spent: number;
  remainingPurse: number;
  utilizationPct: number;
  draftedCount: number;
  maxDrafted: number;
  tierCounts: { 1: number; 2: number; 3: number };
  tierSpend: { 1: number; 2: number; 3: number };
  normalSoldSpend: number;
  forced2xSpend: number;
}

export interface AuctionAnalyticsSnapshot {
  financial: FinancialSnapshot;
  totalPlayers: number;
  soldCount: number;
  remainingCount: number;
  averagePurchasePrice: number;
  highestPurchase: Player | null;
  lowestPurchase: Player | null;
  methodCounts: {
    normalSold: number;
    coinFlip2x: number;
    autoAssigned2x: number;
    autoSold1x: number;
  };
  tierBreakdown: TierAnalytics[];
  teamBreakdown: {
    alpha: TeamAnalytics;
    bravo: TeamAnalytics;
  };
  mostExpensivePurchases: Player[];
}

export function computeAuctionAnalytics(state: AuctionState): AuctionAnalyticsSnapshot {
  const fin = computeFinancialSnapshot(state);
  const slots = getSlotsPerTeam(state);
  const soldPlayers = state.players.filter((p) => p.status === 'SOLD' && p.soldPrice !== null);

  const sortedExpensive = [...soldPlayers].sort(
    (a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0)
  );

  const highestPurchase = sortedExpensive[0] ?? null;
  const lowestPurchase = sortedExpensive[sortedExpensive.length - 1] ?? null;
  const averagePurchasePrice =
    soldPlayers.length > 0 ? Math.round(fin.combinedSpending / soldPlayers.length) : 0;

  const methodCounts = {
    normalSold: soldPlayers.filter((p) => p.soldMethod === 'NORMAL_SOLD').length,
    coinFlip2x: soldPlayers.filter((p) => p.soldMethod === 'FORCE_BUY_COIN_FLIP').length,
    autoAssigned2x: soldPlayers.filter((p) => p.soldMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE')
      .length,
    autoSold1x: soldPlayers.filter((p) => p.soldMethod === 'AUTO_SOLD_BASE_PRICE').length,
  };

  const tierBreakdown: TierAnalytics[] = ([1, 2, 3] as const).map((tier) => {
    const inTier = state.players.filter((p) => p.tier === tier);
    const soldInTier = inTier.filter((p) => p.status === 'SOLD' && p.soldPrice !== null);
    const totalSpend = soldInTier.reduce((s, p) => s + Math.trunc(p.soldPrice ?? 0), 0);
    return {
      tier,
      tierName: getTierName(tier),
      totalCount: inTier.length,
      soldCount: soldInTier.length,
      remainingCount: inTier.length - soldInTier.length,
      totalSpend,
      avgSoldPrice: soldInTier.length > 0 ? Math.round(totalSpend / soldInTier.length) : 0,
    };
  });

  const buildTeamAnalytics = (teamId: TeamId): TeamAnalytics => {
    const team = state.teams[teamId];
    const spent = teamId === 'alpha' ? fin.alphaSpent : fin.bravoSpent;
    const remainingPurse = teamId === 'alpha' ? fin.alphaPurse : fin.bravoPurse;
    const startingPurse = teamId === 'alpha' ? fin.alphaStartingPurse : fin.bravoStartingPurse;
    const teamPlayers = soldPlayers.filter((p) => p.soldTo === teamId);

    const tierCounts = {
      1: teamPlayers.filter((p) => p.tier === 1).length,
      2: teamPlayers.filter((p) => p.tier === 2).length,
      3: teamPlayers.filter((p) => p.tier === 3).length,
    };
    const tierSpend = {
      1: teamPlayers.filter((p) => p.tier === 1).reduce((s, p) => s + Math.trunc(p.soldPrice ?? 0), 0),
      2: teamPlayers.filter((p) => p.tier === 2).reduce((s, p) => s + Math.trunc(p.soldPrice ?? 0), 0),
      3: teamPlayers.filter((p) => p.tier === 3).reduce((s, p) => s + Math.trunc(p.soldPrice ?? 0), 0),
    };
    const normalSoldSpend = teamPlayers
      .filter((p) => p.soldMethod === 'NORMAL_SOLD' || p.soldMethod === 'AUTO_SOLD_BASE_PRICE')
      .reduce((s, p) => s + Math.trunc(p.soldPrice ?? 0), 0);
    const forced2xSpend = spent - normalSoldSpend;

    return {
      teamId,
      teamName: team.name,
      captain: team.captain,
      startingPurse,
      spent,
      remainingPurse,
      utilizationPct: startingPurse > 0 ? Math.round((spent / startingPurse) * 100) : 0,
      draftedCount: team.players.length,
      maxDrafted: slots,
      tierCounts,
      tierSpend,
      normalSoldSpend,
      forced2xSpend,
    };
  };

  return {
    financial: fin,
    totalPlayers: state.players.length,
    soldCount: soldPlayers.length,
    remainingCount: state.players.length - soldPlayers.length,
    averagePurchasePrice,
    highestPurchase,
    lowestPurchase,
    methodCounts,
    tierBreakdown,
    teamBreakdown: {
      alpha: buildTeamAnalytics('alpha'),
      bravo: buildTeamAnalytics('bravo'),
    },
    mostExpensivePurchases: sortedExpensive,
  };
}

export interface TeamLiveBudgetIntelligence {
  teamId: TeamId;
  startingPurse: number;
  spent: number;
  remainingPurse: number;
  filledSlots: number;
  remainingSlots: number;
  maxSlots: number;
  avgBudgetPerRemainingSlot: number;
  proposedNextBid: number;
  projectedSpendingAfterBid: number;
  remainingPurseAfterBid: number;
  remainingSlotsAfterBid: number;
  minRequiredAfterBid: number;
  canAffordRemainingMinimum: boolean;
  budgetWarning: string | null;
}

/**
 * Live Budget Intelligence for active captain bidding:
 * - Calculates Average Available Budget Per Remaining Slot = Remaining Purse / Remaining Drafted Slots
 * - Projects squad spend and checks whether a proposed next bid leaves enough purse
 *   for the team's remaining slots at their current minimum opening prices.
 */
export function computeTeamLiveBudgetIntelligence(
  state: AuctionState,
  teamId: TeamId,
  incrementOverride?: number
): TeamLiveBudgetIntelligence {
  const fin = computeFinancialSnapshot(state);
  const team = state.teams[teamId];
  const maxSlots = getSlotsPerTeam(state);
  const filledSlots = team.players.length;
  const remainingSlots = Math.max(0, maxSlots - filledSlots);
  const startingPurse =
    teamId === 'alpha' ? fin.alphaStartingPurse : fin.bravoStartingPurse;
  const spent = teamId === 'alpha' ? fin.alphaSpent : fin.bravoSpent;
  const remainingPurse = teamId === 'alpha' ? fin.alphaPurse : fin.bravoPurse;

  const avgBudgetPerRemainingSlot =
    remainingSlots > 0 ? Math.floor(remainingPurse / remainingSlots) : 0;

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId) ?? null;
  const proposedNextBid = activePlayer
    ? getNextValidBid(state, incrementOverride)
    : 0;
  const projectedSpendingAfterBid = spent + proposedNextBid;
  const remainingPurseAfterBid = remainingPurse - proposedNextBid;
  const remainingSlotsAfterBid = Math.max(0, remainingSlots - 1);

  const otherAvailableAsc = state.players
    .filter(
      (p) =>
        p.id !== state.activePlayerId &&
        p.status === 'AVAILABLE'
    )
    .map((p) => Math.trunc(p.basePrice))
    .sort((a, b) => a - b);

  const minRequiredAfterBid = otherAvailableAsc
    .slice(0, remainingSlotsAfterBid)
    .reduce((sum, v) => sum + v, 0);

  const canAffordRemainingMinimum =
    remainingPurseAfterBid >= minRequiredAfterBid;

  let budgetWarning: string | null = null;
  if (activePlayer && remainingSlots > 0 && state.highestBidder !== teamId) {
    if (remainingPurseAfterBid < 0) {
      budgetWarning = `Proposed bid exceeds remaining purse (${formatINR(remainingPurse)}).`;
    } else if (!canAffordRemainingMinimum) {
      budgetWarning = `Warning: A ${formatINR(proposedNextBid)} bid leaves ${formatINR(remainingPurseAfterBid)}, insufficient for ${remainingSlotsAfterBid} remaining slot(s) min ${formatINR(minRequiredAfterBid)}.`;
    } else if (
      remainingSlotsAfterBid > 0 &&
      Math.floor(remainingPurseAfterBid / remainingSlotsAfterBid) <
        (otherAvailableAsc[remainingSlotsAfterBid - 1] ?? 0)
    ) {
      budgetWarning = `Tight cap: Avg left drops to ${formatINR(Math.floor(remainingPurseAfterBid / remainingSlotsAfterBid))}/slot for ${remainingSlotsAfterBid} open slot(s).`;
    }
  }

  return {
    teamId,
    startingPurse,
    spent,
    remainingPurse,
    filledSlots,
    remainingSlots,
    maxSlots,
    avgBudgetPerRemainingSlot,
    proposedNextBid,
    projectedSpendingAfterBid,
    remainingPurseAfterBid,
    remainingSlotsAfterBid,
    minRequiredAfterBid,
    canAffordRemainingMinimum,
    budgetWarning,
  };
}

export function buildAnalyticsJSON(state: AuctionState): string {
  const analytics = computeAuctionAnalytics(state);
  return JSON.stringify(
    {
      league: state.tournamentTitle,
      status: state.status,
      isPaused: state.isPaused,
      exportedAt: new Date().toISOString(),
      summary: {
        combinedStartingBudget: analytics.financial.combinedStartingBudget,
        combinedSpending: analytics.financial.combinedSpending,
        leagueRemainingBudget: analytics.financial.leagueRemainingBudget,
        averagePurchasePrice: analytics.averagePurchasePrice,
        highestPurchase: analytics.highestPurchase
          ? {
              name: analytics.highestPurchase.name,
              team: analytics.highestPurchase.soldTo
                ? state.teams[analytics.highestPurchase.soldTo].name
                : null,
              price: analytics.highestPurchase.soldPrice,
            }
          : null,
        methodCounts: analytics.methodCounts,
      },
      teams: analytics.teamBreakdown,
      tiers: analytics.tierBreakdown,
      mostExpensivePurchases: analytics.mostExpensivePurchases.map((p) => ({
        name: p.name,
        tier: getTierName(p.tier),
        basePrice: p.basePrice,
        soldPrice: p.soldPrice,
        team: p.soldTo ? state.teams[p.soldTo].name : null,
        method: getPurchaseMethodLabel(p.soldMethod),
      })),
    },
    null,
    2
  );
}

