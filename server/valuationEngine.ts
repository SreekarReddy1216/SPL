import type {
  AuctionLotRecord,
  LeagueMatchRecord,
  LeaguePlayer,
  MarketTrend,
  TournamentRecord,
  TournamentRosterRecord,
  ValuationBreakdown,
  ValuationRuleRecord,
} from '../src/types/league';

export interface CalculatedMatchRatings {
  [playerId: string]: {
    score: number | null;
    status: 'RATED' | 'PENDING';
    activeWeightPct: number;
  };
}

const DEFAULT_RATING_WEIGHTS = {
  eliminations: 30,
  damageDealt: 25,
  survivalPlacement: 15,
  assistsContribution: 15,
  survivalEfficiency: 10,
  matchWin: 5,
  minDataWeightPct: 50,
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function computeNormalizedMatchRatings(
  performances: {
    playerId: string;
    teamId: string;
    eliminations: number | null;
    damageDealt: number | null;
    damageTaken: number | null;
    timesEliminated: number | null;
    assists: number | null;
    survivalTimeSeconds: number | null;
    placementContribution: number | null;
  }[],
  winnerTeamId: string | null,
  status: string,
  published: boolean
): CalculatedMatchRatings {
  const result: CalculatedMatchRatings = {};
  const totalWeight =
    DEFAULT_RATING_WEIGHTS.eliminations +
    DEFAULT_RATING_WEIGHTS.damageDealt +
    DEFAULT_RATING_WEIGHTS.survivalPlacement +
    DEFAULT_RATING_WEIGHTS.assistsContribution +
    DEFAULT_RATING_WEIGHTS.survivalEfficiency +
    DEFAULT_RATING_WEIGHTS.matchWin;

  const isEligible = status === 'COMPLETED' && published;

  const maxElim = Math.max(0, ...performances.map((p) => p.eliminations ?? 0));
  const maxDmg = Math.max(0, ...performances.map((p) => p.damageDealt ?? 0));
  const maxAssists = Math.max(0, ...performances.map((p) => p.assists ?? 0));
  const survivalVals = performances
    .map((p) => p.placementContribution ?? p.survivalTimeSeconds ?? null)
    .filter((v): v is number => v !== null);
  const maxSurvival = survivalVals.length > 0 ? Math.max(...survivalVals) : 0;

  const dmgTakenVals = performances
    .map((p) => p.damageTaken)
    .filter((v): v is number => v !== null);
  const minDmgTaken = dmgTakenVals.length > 0 ? Math.min(...dmgTakenVals) : null;

  const deathVals = performances
    .map((p) => p.timesEliminated)
    .filter((v): v is number => v !== null);
  const minDeaths = deathVals.length > 0 ? Math.min(...deathVals) : null;

  for (const row of performances) {
    if (!isEligible) {
      result[row.playerId] = { score: null, status: 'PENDING', activeWeightPct: 0 };
      continue;
    }

    let availableWeight = 0;
    let weightedSum = 0;

    if (row.eliminations !== null) {
      availableWeight += DEFAULT_RATING_WEIGHTS.eliminations;
      weightedSum +=
        DEFAULT_RATING_WEIGHTS.eliminations * (maxElim > 0 ? row.eliminations / maxElim : 1);
    }

    if (row.damageDealt !== null) {
      availableWeight += DEFAULT_RATING_WEIGHTS.damageDealt;
      weightedSum +=
        DEFAULT_RATING_WEIGHTS.damageDealt * (maxDmg > 0 ? row.damageDealt / maxDmg : 1);
    }

    const surv = row.placementContribution ?? row.survivalTimeSeconds;
    if (surv !== null) {
      availableWeight += DEFAULT_RATING_WEIGHTS.survivalPlacement;
      weightedSum +=
        DEFAULT_RATING_WEIGHTS.survivalPlacement * (maxSurvival > 0 ? surv / maxSurvival : 1);
    }

    if (row.assists !== null) {
      availableWeight += DEFAULT_RATING_WEIGHTS.assistsContribution;
      weightedSum +=
        DEFAULT_RATING_WEIGHTS.assistsContribution *
        (maxAssists > 0 ? row.assists / maxAssists : 0.5);
    }

    const effParts: number[] = [];
    if (row.damageTaken !== null && minDmgTaken !== null) {
      effParts.push(row.damageTaken > 0 ? minDmgTaken / row.damageTaken : 1);
    }
    if (row.timesEliminated !== null && minDeaths !== null) {
      effParts.push(row.timesEliminated > 0 ? minDeaths / row.timesEliminated : 1);
    }
    if (effParts.length > 0) {
      availableWeight += DEFAULT_RATING_WEIGHTS.survivalEfficiency;
      weightedSum +=
        DEFAULT_RATING_WEIGHTS.survivalEfficiency *
        (effParts.reduce((a, b) => a + b, 0) / effParts.length);
    }

    if (winnerTeamId) {
      availableWeight += DEFAULT_RATING_WEIGHTS.matchWin;
      weightedSum += DEFAULT_RATING_WEIGHTS.matchWin * (row.teamId === winnerTeamId ? 1.0 : 0.25);
    }

    const activeWeightPct = Math.round((availableWeight / totalWeight) * 100);
    if (availableWeight > 0 && activeWeightPct >= DEFAULT_RATING_WEIGHTS.minDataWeightPct) {
      const score = clamp(Number(((weightedSum / availableWeight) * 10).toFixed(1)), 0, 10);
      result[row.playerId] = { score, status: 'RATED', activeWeightPct };
    } else {
      result[row.playerId] = { score: null, status: 'PENDING', activeWeightPct };
    }
  }

  return result;
}

export interface PlayerValuationProposal {
  playerId: string;
  oldBasePriceInr: number;
  suggestedBasePriceInr: number;
  changePct: number;
  performanceIndex: number;
  trendDirection: MarketTrend;
  breakdown: ValuationBreakdown;
  reason: string;
}

export interface FourFactorValuationContext {
  currentTournament?: TournamentRecord | null;
  allTournaments?: TournamentRecord[];
  allCompletedMatches?: LeagueMatchRecord[];
  rosters?: TournamentRosterRecord[];
  auctionLots?: AuctionLotRecord[];
}

/**
 * Resolves the authoritative valuation anchor for each player within a tournament:
 * 1. Winning auction purchase price in this tournament (DRAFTED roster / SOLD lot > 0).
 * 2. Retained captain opening/base price for this tournament (explicit initial or prior-season market carryover).
 * 3. Explicit initial base price rule for un-auctioned / debut players (never invented).
 */
export function resolveTournamentValuationAnchors(params: {
  players: LeaguePlayer[];
  tournamentId: string;
  rosters?: TournamentRosterRecord[];
  auctionLots?: AuctionLotRecord[];
}): Record<string, number> {
  const { players, tournamentId, rosters = [], auctionLots = [] } = params;
  const rosterByPlayer = new Map(
    rosters.filter((r) => r.tournamentId === tournamentId).map((r) => [r.playerId, r])
  );
  const soldLotByPlayer = new Map(
    auctionLots
      .filter(
        (l) =>
          l.tournamentId === tournamentId &&
          l.status === 'SOLD' &&
          l.purchasePriceInr !== null &&
          l.purchasePriceInr > 0
      )
      .map((l) => [l.playerId, l])
  );

  const anchors: Record<string, number> = {};
  for (const player of players) {
    const r = rosterByPlayer.get(player.id);
    const sold = soldLotByPlayer.get(player.id);

    if (r && r.role === 'DRAFTED' && r.purchasePriceInr > 0) {
      anchors[player.id] = r.purchasePriceInr;
    } else if (sold && sold.purchasePriceInr !== null && sold.purchasePriceInr > 0) {
      anchors[player.id] = sold.purchasePriceInr;
    } else if (r && r.auctionBasePriceInr > 0) {
      anchors[player.id] = r.auctionBasePriceInr;
    } else {
      anchors[player.id] = player.initialBasePriceInr;
    }
  }
  return anchors;
}

/**
 * STRICT 4-FACTOR BGMI PERFORMANCE & MARKET VALUATION ENGINE
 *
 * Uses ONLY these four factors (never damage, survival, placement, K/D ratio, or unverified stats):
 *   1. Player eliminations (kills): default 40%
 *   2. Previous performance & previous tournament records: default 25%
 *   3. Official Match MVP awards: default 15%
 *   4. Official Overall Tournament MVP award: default 20%
 *      (Excluded until officially declared on the tournament; remaining active weights normalize proportionally to 100%)
 */
export function calculatePostMatchValuationProposals(
  players: LeaguePlayer[],
  completedMatches: LeagueMatchRecord[],
  rules: ValuationRuleRecord,
  anchorPriceByPlayer?: Record<string, number>,
  context?: FourFactorValuationContext
): PlayerValuationProposal[] {
  if (completedMatches.length === 0) return [];

  const sortedMatches = [...completedMatches].sort((a, b) => a.matchNumber - b.matchNumber);
  const currentTourId = sortedMatches[0].tournamentId;
  const currentTournament =
    context?.currentTournament ??
    context?.allTournaments?.find((t) => t.id === currentTourId) ??
    null;

  // Prior performance scope = earlier completed matches in THIS tournament + verified records from OTHER completed/historical tournaments
  const priorMatchesCurrentTour = sortedMatches.slice(0, -1);
  const previousTourMatches = (context?.allCompletedMatches ?? []).filter(
    (m) => m.tournamentId !== currentTourId && m.status === 'COMPLETED' && m.published
  );
  const previousTournamentsById = new Map(
    (context?.allTournaments ?? [])
      .filter((t) => t.id !== currentTourId)
      .map((t) => [t.id, t])
  );
  const allPriorMatches = [...priorMatchesCurrentTour, ...previousTourMatches];

  const overallMvpPlayerId = currentTournament?.overallMvpPlayerId ?? null;
  const overallMvpDeclared = Boolean(
    overallMvpPlayerId && players.some((p) => p.id === overallMvpPlayerId)
  );

  // Build per-player aggregates strictly from eliminations + verified MVP awards
  const playerStats = players.map((player) => {
    const curElims = sortedMatches
      .map((m) => m.performances.find((p) => p.playerId === player.id)?.eliminations ?? null)
      .filter((v): v is number => v !== null);

    const totalElims = curElims.reduce((s, v) => s + v, 0);
    const avgElim = curElims.length > 0 ? totalElims / curElims.length : null;
    const matchMvpCount = sortedMatches.filter((m) => m.mvpPlayerIds.includes(player.id)).length;

    // Verified prior performance records (prior matches in this tournament + prior tournaments)
    const priorElims = allPriorMatches
      .map((m) => m.performances.find((p) => p.playerId === player.id)?.eliminations ?? null)
      .filter((v): v is number => v !== null);
    const priorMatchMvps = allPriorMatches.filter((m) =>
      m.mvpPlayerIds.includes(player.id)
    ).length;
    const priorTourMvpsWon = Array.from(previousTournamentsById.values()).filter(
      (t) => t.overallMvpPlayerId === player.id
    ).length;

    const priorAvgElim =
      priorElims.length > 0 ? priorElims.reduce((s, v) => s + v, 0) / priorElims.length : null;
    const priorMvpRate =
      priorElims.length > 0 ? (priorMatchMvps + priorTourMvpsWon * 2) / priorElims.length : null;

    return {
      player,
      matchesPlayed: curElims.length,
      totalElims,
      avgElim,
      matchMvpCount,
      priorMatchesCount: priorElims.length,
      priorAvgElim,
      priorMvpRate,
      isOverallMvp: overallMvpDeclared && overallMvpPlayerId === player.id,
    };
  });

  const activePlayers = playerStats.filter((s) => s.matchesPlayed > 0);
  if (activePlayers.length === 0) return [];

  const maxAvgElim = Math.max(0, ...activePlayers.map((s) => s.avgElim ?? 0));
  const maxPriorAvgElim = Math.max(0, ...activePlayers.map((s) => s.priorAvgElim ?? 0));
  const maxPriorMvpRate = Math.max(0, ...activePlayers.map((s) => s.priorMvpRate ?? 0));
  const maxMatchMvps = Math.max(0, ...activePlayers.map((s) => s.matchMvpCount));

  const wElim = Math.max(0, Number(rules.elimWeight ?? 40));
  const wPrior = Math.max(0, Number(rules.priorRecordWeight ?? 25));
  const wMatchMvp = Math.max(0, Number(rules.matchMvpWeight ?? 15));
  const wOverallMvp = Math.max(0, Number(rules.overallMvpWeight ?? 20));

  const fullSamples = Math.max(1, rules.minMatchesFullWeight ?? 4);
  const smoothingFactor = clamp(rules.smoothingFactor ?? 0.65, 0.1, 1);

  const resolvedAnchors =
    anchorPriceByPlayer && Object.keys(anchorPriceByPlayer).length > 0
      ? anchorPriceByPlayer
      : context?.rosters || context?.auctionLots
        ? resolveTournamentValuationAnchors({
            players,
            tournamentId: currentTourId,
            rosters: context?.rosters,
            auctionLots: context?.auctionLots,
          })
        : undefined;

  return activePlayers.map((item) => {
    // 1. Eliminations (Kills) [0..1]
    const fElim: number | null =
      item.avgElim !== null && wElim > 0
        ? maxAvgElim > 0
          ? clamp(item.avgElim / maxAvgElim, 0, 1)
          : 1
        : null;

    // 2. Previous Performance & Previous Tournament Records [0..1] (NULL if no verified prior matches/tournaments exist yet)
    let fPrior: number | null = null;
    if (item.priorMatchesCount > 0 && item.priorAvgElim !== null && wPrior > 0) {
      const priorElimNorm =
        maxPriorAvgElim > 0 ? clamp(item.priorAvgElim / maxPriorAvgElim, 0, 1) : 1;
      if (maxPriorMvpRate > 0 && item.priorMvpRate !== null) {
        const priorMvpNorm = clamp(item.priorMvpRate / maxPriorMvpRate, 0, 1);
        fPrior = 0.75 * priorElimNorm + 0.25 * priorMvpNorm;
      } else {
        fPrior = priorElimNorm;
      }
    }

    // 3. Official Match MVP Awards [0..1] (excluded only if ZERO official Match MVPs exist yet across all completed matches)
    const fMatchMvp: number | null =
      maxMatchMvps > 0 && wMatchMvp > 0
        ? clamp(item.matchMvpCount / maxMatchMvps, 0, 1)
        : null;

    // 4. Official Overall Tournament MVP Award [0..1] (STRICTLY excluded until officially declared!)
    const fOverallMvp: number | null =
      overallMvpDeclared && wOverallMvp > 0 ? (item.isOverallMvp ? 1.0 : 0.0) : null;

    // Proportional normalization across available active weights
    const activeWeightSum =
      (fElim !== null ? wElim : 0) +
      (fPrior !== null ? wPrior : 0) +
      (fMatchMvp !== null ? wMatchMvp : 0) +
      (fOverallMvp !== null ? wOverallMvp : 0);

    const weightedSum =
      (fElim !== null ? wElim * fElim : 0) +
      (fPrior !== null ? wPrior * fPrior : 0) +
      (fMatchMvp !== null ? wMatchMvp * fMatchMvp : 0) +
      (fOverallMvp !== null ? wOverallMvp * fOverallMvp : 0);

    const performanceScore =
      activeWeightSum > 0
        ? Number(clamp((weightedSum / activeWeightSum) * 100, 0, 100).toFixed(1))
        : 50;
    const performanceIndex = Number((performanceScore / 100).toFixed(3));

    const effectiveWeightsPct = {
      eliminations:
        fElim !== null && activeWeightSum > 0
          ? Number(((wElim / activeWeightSum) * 100).toFixed(1))
          : 0,
      priorRecord:
        fPrior !== null && activeWeightSum > 0
          ? Number(((wPrior / activeWeightSum) * 100).toFixed(1))
          : 0,
      matchMvp:
        fMatchMvp !== null && activeWeightSum > 0
          ? Number(((wMatchMvp / activeWeightSum) * 100).toFixed(1))
          : 0,
      overallMvp:
        fOverallMvp !== null && activeWeightSum > 0
          ? Number(((wOverallMvp / activeWeightSum) * 100).toFixed(1))
          : 0,
    };

    const sampleDampener = Number(
      clamp(item.matchesPlayed / fullSamples, 0.35, 1.0).toFixed(2)
    );

    // Market price delta centered around 55/100 competitive benchmark
    const centered = (performanceScore - 55) / 45;
    const targetPct =
      centered >= 0
        ? centered * rules.maxChangePct
        : centered * Math.abs(rules.minChangePct);
    const rawPct = clamp(
      targetPct * sampleDampener * smoothingFactor,
      rules.minChangePct,
      rules.maxChangePct
    );

    const oldPrice =
      resolvedAnchors?.[item.player.id] ?? item.player.currentBasePriceInr;
    const rawNewPrice = oldPrice * (1 + rawPct / 100);
    const step = Math.max(1_000_000, rules.stepInr);
    const effectiveMinFloor = Math.min(rules.minFloorInr, oldPrice);
    const effectiveMaxCap = Math.max(rules.maxCapInr, oldPrice);
    const snappedPrice = clamp(
      Math.round(rawNewPrice / step) * step,
      effectiveMinFloor,
      effectiveMaxCap
    );

    const actualChangePct =
      oldPrice > 0 ? Number((((snappedPrice - oldPrice) / oldPrice) * 100).toFixed(1)) : 0;

    const trendDirection: MarketTrend =
      snappedPrice > oldPrice ? 'RISING' : snappedPrice < oldPrice ? 'FALLING' : 'STABLE';

    const breakdown: ValuationBreakdown = {
      performanceScore: Math.round(performanceScore),
      factorScores: {
        eliminationsScore: fElim !== null ? Math.round(fElim * 100) : null,
        priorRecordScore: fPrior !== null ? Math.round(fPrior * 100) : null,
        matchMvpScore: fMatchMvp !== null ? Math.round(fMatchMvp * 100) : null,
        overallMvpScore: fOverallMvp !== null ? Math.round(fOverallMvp * 100) : null,
      },
      effectiveWeightsPct,
      overallMvpApplied: overallMvpDeclared,
      matchesPlayed: item.matchesPlayed,
      priorMatchesCount: item.priorMatchesCount,
      totalEliminations: item.totalElims,
      avgElims: item.avgElim !== null ? Number(item.avgElim.toFixed(1)) : null,
      mvps: item.matchMvpCount,
      isOverallTournamentMvp: item.isOverallMvp,
      sampleDampener,
      smoothingFactor,
    };

    const reasonParts = [
      `Score ${breakdown.performanceScore}/100`,
      `Kills ${item.totalElims}E (${item.avgElim?.toFixed(1)} avg • ${effectiveWeightsPct.eliminations}% wt)`,
      fPrior !== null ? `Prior ${item.priorMatchesCount}M (${effectiveWeightsPct.priorRecord}% wt)` : null,
      fMatchMvp !== null ? `Match MVP ${item.matchMvpCount} (${effectiveWeightsPct.matchMvp}% wt)` : null,
      overallMvpDeclared
        ? item.isOverallMvp
          ? `Overall MVP WINNER (${effectiveWeightsPct.overallMvp}% wt)`
          : `Overall MVP Declared (0 pts • ${effectiveWeightsPct.overallMvp}% wt)`
        : 'Overall MVP Undeclared (Excluded)',
    ].filter(Boolean);

    return {
      playerId: item.player.id,
      oldBasePriceInr: oldPrice,
      suggestedBasePriceInr: snappedPrice,
      changePct: actualChangePct,
      performanceIndex,
      trendDirection,
      breakdown,
      reason: reasonParts.join(' • '),
    };
  });
}
