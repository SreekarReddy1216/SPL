import { createEmptyPlayerStats, OFFICIAL_PLAYERS } from '../data/gameAnalyticsSeed';
import type {
  AdminAuditLogEntry,
  GameAnalyticsState,
  GameMatch,
  GameMatchStatus,
  GamePlayer,
  GameTeamId,
  LeaderboardEntry,
  MatchPlayerRating,
  MatchSummaryCard,
  PlayerAggregatedStats,
  PlayerMatchLogEntry,
  PlayerMatchStats,
  RatingCategory,
  RatingConfig,
  SeriesOverview,
  TeamAggregatedStats,
} from '../types/gameAnalytics';

export interface SaveMatchPayload {
  matchId: string;
  status: GameMatchStatus;
  published?: boolean;
  winnerId: GameTeamId | null;
  mvpPlayerIds: string[];
  date: string;
  notes: string;
  screenshots: string[];
  playerStats: PlayerMatchStats[];
}

export interface EngineMutationResult {
  ok: boolean;
  state: GameAnalyticsState;
  error?: string;
}

export type LeaderboardScope = 'overall' | 'ace' | 'intrepid' | string; // string starting with 'match_' for match filter
export type LeaderboardSortKey =
  | 'eliminations'
  | 'avgRating'
  | 'damage'
  | 'mvps'
  | 'avgEliminations';

export interface AdvancedAnalyticsSummary {
  highestEliminationsPlayer: PlayerAggregatedStats | null;
  highestDamagePlayer: PlayerAggregatedStats | null;
  bestAvgDamagePlayer: PlayerAggregatedStats | null;
  bestAvgElimsPlayer: PlayerAggregatedStats | null;
  highestRatedPlayer: PlayerAggregatedStats | null;
  bestSingleMatchPerformance: {
    player: GamePlayer;
    matchNumber: number;
    rating: number;
    eliminations: number | null;
    damageDealt: number | null;
  } | null;
  mostConsistentPlayer: PlayerAggregatedStats | null;
  mostImprovedPlayer: PlayerAggregatedStats | null;
  mvpLeaderboard: PlayerAggregatedStats[];
  damageSampleMatches: number;
  elimSampleMatches: number;
  ratedSampleMatches: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeAuditEntry(
  action: AdminAuditLogEntry['action'],
  targetId: string,
  summary: string,
  reason?: string
): AdminAuditLogEntry {
  return {
    id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso(),
    action,
    targetId,
    summary,
    reason,
  };
}

function appendAudit(state: GameAnalyticsState, entry: AdminAuditLogEntry): AdminAuditLogEntry[] {
  return [entry, ...state.auditLogs].slice(0, 100);
}

function sumNullable(values: (number | null)[]): { total: number | null; count: number } {
  let total = 0;
  let count = 0;
  for (const val of values) {
    if (val !== null && Number.isFinite(val)) {
      total += val;
      count += 1;
    }
  }
  return { total: count > 0 ? total : null, count };
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(10, Number(score.toFixed(1))));
}

export function classifyRating(score: number | null): RatingCategory {
  if (score === null || !Number.isFinite(score)) return 'Pending';
  if (score >= 9.0) return 'Elite';
  if (score >= 8.0) return 'Excellent';
  if (score >= 7.0) return 'Good';
  if (score >= 6.0) return 'Average';
  return 'Needs Improvement';
}

export function getOfficialCompletedMatches(state: GameAnalyticsState): GameMatch[] {
  return [...state.matches]
    .filter((m) => m.status === 'COMPLETED' && m.published)
    .sort((a, b) => a.matchNumber - b.matchNumber);
}

/**
 * Computes transparent normalized 0.0-10.0 ratings for every player inside a single match,
 * redistributing unavailable metric weights proportionally and requiring minimum weight coverage
 * before publishing a calculated rating (otherwise "PENDING RATING").
 */
export function computeMatchRatings(
  state: GameAnalyticsState,
  match: GameMatch
): Record<string, MatchPlayerRating> {
  const result: Record<string, MatchPlayerRating> = {};
  const playerById = new Map(state.players.map((p) => [p.id, p]));
  const { weights, minDataWeightPct, algorithmVersion } = state.ratingConfig;

  const totalConfigWeight =
    weights.eliminations +
    weights.damageDealt +
    weights.survivalPlacement +
    weights.assistsContribution +
    weights.survivalEfficiency +
    weights.matchWin;

  const isEligibleMatch = match.status === 'COMPLETED' && match.published;

  const maxElim = Math.max(
    0,
    ...match.playerStats.map((r) => (r.eliminations !== null ? r.eliminations : 0))
  );
  const maxDmgDealt = Math.max(
    0,
    ...match.playerStats.map((r) => (r.damageDealt !== null ? r.damageDealt : 0))
  );
  const maxAssists = Math.max(
    0,
    ...match.playerStats.map((r) => (r.assists !== null ? r.assists : 0))
  );
  const survivalValues = match.playerStats
    .map((r) => r.placementContribution ?? r.survivalTimeSeconds ?? null)
    .filter((v): v is number => v !== null);
  const maxSurvival = survivalValues.length > 0 ? Math.max(...survivalValues) : 0;

  const dmgTakenVals = match.playerStats
    .map((r) => r.damageTaken)
    .filter((v): v is number => v !== null);
  const minDmgTaken = dmgTakenVals.length > 0 ? Math.min(...dmgTakenVals) : null;

  const deathVals = match.playerStats
    .map((r) => r.timesEliminated)
    .filter((v): v is number => v !== null);
  const minDeaths = deathVals.length > 0 ? Math.min(...deathVals) : null;

  for (const player of state.players) {
    const override = state.ratingOverrides.find(
      (o) => o.matchId === match.id && o.playerId === player.id
    );

    if (!isEligibleMatch) {
      result[player.id] = {
        matchId: match.id,
        playerId: player.id,
        status: 'PENDING',
        calculatedScore: null,
        effectiveScore: null,
        category: 'Pending',
        activeWeightPct: 0,
        isOverridden: false,
        overrideReason: null,
        algorithmVersion,
      };
      continue;
    }

    const row = match.playerStats.find((s) => s.playerId === player.id);
    let availableWeight = 0;
    let weightedSum = 0;

    if (row && row.eliminations !== null && weights.eliminations > 0) {
      const norm = maxElim > 0 ? row.eliminations / maxElim : 1.0;
      availableWeight += weights.eliminations;
      weightedSum += weights.eliminations * norm;
    }

    if (row && row.damageDealt !== null && weights.damageDealt > 0) {
      const norm = maxDmgDealt > 0 ? row.damageDealt / maxDmgDealt : 1.0;
      availableWeight += weights.damageDealt;
      weightedSum += weights.damageDealt * norm;
    }

    const survivalMetric = row ? row.placementContribution ?? row.survivalTimeSeconds : null;
    if (survivalMetric !== null && weights.survivalPlacement > 0) {
      const norm = maxSurvival > 0 ? survivalMetric / maxSurvival : 1.0;
      availableWeight += weights.survivalPlacement;
      weightedSum += weights.survivalPlacement * norm;
    }

    if (row && row.assists !== null && weights.assistsContribution > 0) {
      const norm = maxAssists > 0 ? row.assists / maxAssists : 0.5;
      availableWeight += weights.assistsContribution;
      weightedSum += weights.assistsContribution * norm;
    }

    // Survival efficiency: average of normalized inverse damageTaken and inverse timesEliminated
    const effParts: number[] = [];
    if (row && row.damageTaken !== null && minDmgTaken !== null) {
      effParts.push(row.damageTaken > 0 ? minDmgTaken / row.damageTaken : 1.0);
    }
    if (row && row.timesEliminated !== null && minDeaths !== null) {
      effParts.push(row.timesEliminated > 0 ? minDeaths / row.timesEliminated : 1.0);
    }
    if (effParts.length > 0 && weights.survivalEfficiency > 0) {
      const norm = effParts.reduce((a, b) => a + b, 0) / effParts.length;
      availableWeight += weights.survivalEfficiency;
      weightedSum += weights.survivalEfficiency * norm;
    }

    if (match.winnerId !== null && weights.matchWin > 0) {
      const pInfo = playerById.get(player.id);
      const norm = pInfo && pInfo.teamId === match.winnerId ? 1.0 : 0.25;
      availableWeight += weights.matchWin;
      weightedSum += weights.matchWin * norm;
    }

    const activeWeightPct =
      totalConfigWeight > 0 ? Math.round((availableWeight / totalConfigWeight) * 100) : 0;

    const hasSufficientData =
      availableWeight > 0 && activeWeightPct >= minDataWeightPct;

    const calculatedScore = hasSufficientData
      ? clampScore((weightedSum / availableWeight) * 10)
      : null;

    if (override) {
      const effectiveScore = clampScore(override.overrideRating);
      result[player.id] = {
        matchId: match.id,
        playerId: player.id,
        status: 'OVERRIDDEN',
        calculatedScore,
        effectiveScore,
        category: classifyRating(effectiveScore),
        activeWeightPct,
        isOverridden: true,
        overrideReason: override.reason,
        algorithmVersion: override.algorithmVersionAtOverride || algorithmVersion,
      };
    } else if (calculatedScore !== null) {
      result[player.id] = {
        matchId: match.id,
        playerId: player.id,
        status: 'RATED',
        calculatedScore,
        effectiveScore: calculatedScore,
        category: classifyRating(calculatedScore),
        activeWeightPct,
        isOverridden: false,
        overrideReason: null,
        algorithmVersion,
      };
    } else {
      result[player.id] = {
        matchId: match.id,
        playerId: player.id,
        status: 'PENDING',
        calculatedScore: null,
        effectiveScore: null,
        category: 'Pending',
        activeWeightPct,
        isOverridden: false,
        overrideReason: null,
        algorithmVersion,
      };
    }
  }

  return result;
}

export function computeMatchSummaries(state: GameAnalyticsState): MatchSummaryCard[] {
  const playerById = new Map(state.players.map((p) => [p.id, p]));

  return [...state.matches]
    .sort((a, b) => a.matchNumber - b.matchNumber)
    .map((match) => {
      const playerRatings = computeMatchRatings(state, match);
      const aceRows = match.playerStats.filter((s) => playerById.get(s.playerId)?.teamId === 'ace');
      const intrepidRows = match.playerStats.filter(
        (s) => playerById.get(s.playerId)?.teamId === 'intrepid'
      );

      const aceElim = sumNullable(aceRows.map((r) => r.eliminations));
      const intrepidElim = sumNullable(intrepidRows.map((r) => r.eliminations));
      const aceDmg = sumNullable(aceRows.map((r) => r.damageDealt));
      const intrepidDmg = sumNullable(intrepidRows.map((r) => r.damageDealt));

      const aceRatings = aceRows
        .map((r) => playerRatings[r.playerId]?.effectiveScore ?? null)
        .filter((v): v is number => v !== null);
      const intrepidRatings = intrepidRows
        .map((r) => playerRatings[r.playerId]?.effectiveScore ?? null)
        .filter((v): v is number => v !== null);

      const aceAvgRating =
        aceRatings.length > 0
          ? Number((aceRatings.reduce((a, b) => a + b, 0) / aceRatings.length).toFixed(1))
          : null;
      const intrepidAvgRating =
        intrepidRatings.length > 0
          ? Number((intrepidRatings.reduce((a, b) => a + b, 0) / intrepidRatings.length).toFixed(1))
          : null;

      const totalEliminations =
        aceElim.total !== null || intrepidElim.total !== null
          ? (aceElim.total ?? 0) + (intrepidElim.total ?? 0)
          : null;

      const totalDamageDealt =
        aceDmg.total !== null || intrepidDmg.total !== null
          ? (aceDmg.total ?? 0) + (intrepidDmg.total ?? 0)
          : null;

      const hasCompleteDamage =
        match.status === 'COMPLETED' &&
        match.published &&
        match.playerStats.length === state.players.length &&
        match.playerStats.every((r) => r.damageDealt !== null);

      let maxElim = -1;
      for (const row of match.playerStats) {
        if (row.eliminations !== null && row.eliminations > maxElim) {
          maxElim = row.eliminations;
        }
      }

      const topElimPerformers: { player: GamePlayer; eliminations: number }[] = [];
      if (maxElim >= 0) {
        for (const row of match.playerStats) {
          if (row.eliminations === maxElim) {
            const player = playerById.get(row.playerId);
            if (player) topElimPerformers.push({ player, eliminations: maxElim });
          }
        }
      }

      const mvpPlayers = match.mvpPlayerIds
        .map((id) => playerById.get(id))
        .filter((p): p is GamePlayer => Boolean(p));

      return {
        match,
        aceEliminations: aceElim.total,
        intrepidEliminations: intrepidElim.total,
        totalEliminations,
        aceDamageDealt: aceDmg.total,
        intrepidDamageDealt: intrepidDmg.total,
        totalDamageDealt,
        aceAvgRating,
        intrepidAvgRating,
        hasCompleteDamage,
        topElimPerformers,
        mvpPlayers,
        playerRatings,
      };
    });
}

export function computePlayerStats(state: GameAnalyticsState): PlayerAggregatedStats[] {
  const completedMatches = getOfficialCompletedMatches(state);
  const ratingsByMatch = new Map<string, Record<string, MatchPlayerRating>>();
  for (const m of state.matches) {
    ratingsByMatch.set(m.id, computeMatchRatings(state, m));
  }

  return state.players.map((player) => {
    const teamName = state.teams[player.teamId].name;

    let elimSum = 0;
    let elimSampleCount = 0;
    let dmgDealtSum = 0;
    let damageDealtSampleCount = 0;
    let dmgTakenSum = 0;
    let damageTakenSampleCount = 0;
    let timesElimSum = 0;
    let timesEliminatedSampleCount = 0;
    let assistsSum = 0;
    let assistsSampleCount = 0;

    let pairedElimSum = 0;
    let pairedDeathSum = 0;
    let kdSampleCount = 0;

    let highestEliminations: number | null = null;
    let highestDamageDealt: number | null = null;
    let mvpCount = 0;
    const elimValues: number[] = [];
    const ratedEntries: { matchNumber: number; score: number }[] = [];

    const matchLogs: PlayerMatchLogEntry[] = [...state.matches]
      .sort((a, b) => a.matchNumber - b.matchNumber)
      .map((match) => {
        const row = match.playerStats.find((s) => s.playerId === player.id);
        const isOfficialCompleted = match.status === 'COMPLETED' && match.published;
        const isMvp = isOfficialCompleted && match.mvpPlayerIds.includes(player.id);
        const rating = ratingsByMatch.get(match.id)![player.id];

        if (isOfficialCompleted) {
          if (isMvp) mvpCount += 1;

          if (rating.effectiveScore !== null) {
            ratedEntries.push({
              matchNumber: match.matchNumber,
              score: rating.effectiveScore,
            });
          }

          if (row) {
            if (row.eliminations !== null) {
              elimSum += row.eliminations;
              elimSampleCount += 1;
              elimValues.push(row.eliminations);
              highestEliminations =
                highestEliminations === null
                  ? row.eliminations
                  : Math.max(highestEliminations, row.eliminations);
            }
            if (row.damageDealt !== null) {
              dmgDealtSum += row.damageDealt;
              damageDealtSampleCount += 1;
              highestDamageDealt =
                highestDamageDealt === null
                  ? row.damageDealt
                  : Math.max(highestDamageDealt, row.damageDealt);
            }
            if (row.damageTaken !== null) {
              dmgTakenSum += row.damageTaken;
              damageTakenSampleCount += 1;
            }
            if (row.timesEliminated !== null) {
              timesElimSum += row.timesEliminated;
              timesEliminatedSampleCount += 1;
            }
            if (row.assists !== null) {
              assistsSum += row.assists;
              assistsSampleCount += 1;
            }
            if (row.eliminations !== null && row.timesEliminated !== null) {
              pairedElimSum += row.eliminations;
              pairedDeathSum += row.timesEliminated;
              kdSampleCount += 1;
            }
          }
        }

        return {
          matchId: match.id,
          matchNumber: match.matchNumber,
          status: match.status,
          published: match.published,
          winnerId: match.winnerId,
          isMvp,
          eliminations: isOfficialCompleted ? row?.eliminations ?? null : null,
          damageDealt: isOfficialCompleted ? row?.damageDealt ?? null : null,
          timesEliminated: isOfficialCompleted ? row?.timesEliminated ?? null : null,
          damageTaken: isOfficialCompleted ? row?.damageTaken ?? null : null,
          assists: isOfficialCompleted ? row?.assists ?? null : null,
          survivalTimeSeconds: isOfficialCompleted ? row?.survivalTimeSeconds ?? null : null,
          placementContribution: isOfficialCompleted ? row?.placementContribution ?? null : null,
          rating,
        };
      });

    const matchesPlayed = completedMatches.length;
    const totalEliminations = elimSampleCount > 0 ? elimSum : null;
    const totalDamageDealt = damageDealtSampleCount > 0 ? dmgDealtSum : null;
    const totalDamageTaken = damageTakenSampleCount > 0 ? dmgTakenSum : null;
    const totalTimesEliminated = timesEliminatedSampleCount > 0 ? timesElimSum : null;
    const totalAssists = assistsSampleCount > 0 ? assistsSum : null;

    const avgEliminations = elimSampleCount > 0 ? elimSum / elimSampleCount : null;
    const avgDamageDealt = damageDealtSampleCount > 0 ? dmgDealtSum / damageDealtSampleCount : null;

    const kdRatio =
      kdSampleCount > 0
        ? pairedDeathSum > 0
          ? pairedElimSum / pairedDeathSum
          : pairedElimSum
        : null;

    const matchesRated = ratedEntries.length;
    const avgRating =
      matchesRated > 0
        ? Number(
            (ratedEntries.reduce((acc, r) => acc + r.score, 0) / matchesRated).toFixed(1)
          )
        : null;
    const highestRating =
      matchesRated > 0 ? Math.max(...ratedEntries.map((r) => r.score)) : null;
    const lowestRating =
      matchesRated > 0 ? Math.min(...ratedEntries.map((r) => r.score)) : null;

    let bestMatchNumber: number | null = null;
    let bestMatchRating: number | null = null;
    if (matchesRated > 0) {
      const best = [...ratedEntries].sort((a, b) => b.score - a.score || a.matchNumber - b.matchNumber)[0];
      bestMatchNumber = best.matchNumber;
      bestMatchRating = best.score;
    } else if (highestEliminations !== null) {
      const bestElimLog = [...matchLogs]
        .filter((l) => l.eliminations === highestEliminations)
        .sort((a, b) => a.matchNumber - b.matchNumber)[0];
      bestMatchNumber = bestElimLog?.matchNumber ?? null;
    }

    const ratingTrend =
      ratedEntries.length >= 2
        ? Number(
            (
              ratedEntries[ratedEntries.length - 1].score -
              ratedEntries.slice(0, -1).reduce((a, b) => a + b.score, 0) /
                (ratedEntries.length - 1)
            ).toFixed(1)
          )
        : null;

    let elimStdDev: number | null = null;
    let consistencyScore: number | null = null;
    let improvementDelta: number | null = null;

    if (elimValues.length >= 2 && avgEliminations !== null) {
      const variance =
        elimValues.reduce((acc, v) => acc + Math.pow(v - avgEliminations, 2), 0) / elimValues.length;
      elimStdDev = Math.sqrt(variance);
      consistencyScore =
        avgEliminations > 0
          ? Math.max(0, Math.min(100, Math.round((1 - Math.min(1, elimStdDev / avgEliminations)) * 100)))
          : 100;

      const latest = elimValues[elimValues.length - 1];
      const priorAvg = elimValues.slice(0, -1).reduce((a, b) => a + b, 0) / (elimValues.length - 1);
      improvementDelta = latest - priorAvg;
    }

    return {
      player,
      teamName,
      matchesPlayed,
      matchesRated,
      elimSampleCount,
      damageDealtSampleCount,
      damageTakenSampleCount,
      timesEliminatedSampleCount,
      kdSampleCount,
      totalEliminations,
      totalDamageDealt,
      totalDamageTaken,
      totalTimesEliminated,
      totalAssists,
      avgEliminations,
      avgDamageDealt,
      kdRatio,
      mvpCount,
      highestEliminations,
      highestDamageDealt,
      avgRating,
      ratingCategory: classifyRating(avgRating),
      highestRating,
      lowestRating,
      bestMatchNumber,
      bestMatchRating,
      ratingTrend,
      consistencyScore,
      elimStdDev,
      improvementDelta,
      matchLogs,
    };
  });
}

function getMetricSortValue(entry: LeaderboardEntry, sortBy: LeaderboardSortKey): number {
  switch (sortBy) {
    case 'avgRating':
      return entry.avgRating ?? -1;
    case 'damage':
      return entry.totalDamageDealt ?? -1;
    case 'mvps':
      return entry.mvpCount;
    case 'avgEliminations':
      return entry.avgEliminations ?? -1;
    case 'eliminations':
    default:
      return entry.totalEliminations ?? -1;
  }
}

export function computeLeaderboard(
  state: GameAnalyticsState,
  options?: { scope?: LeaderboardScope; sortBy?: LeaderboardSortKey }
): LeaderboardEntry[] {
  const scope = options?.scope ?? 'overall';
  const sortBy = options?.sortBy ?? 'eliminations';

  let rawEntries: LeaderboardEntry[];

  if (scope.startsWith('match_')) {
    const match = state.matches.find((m) => m.id === scope);
    if (!match) return [];
    const ratings = computeMatchRatings(state, match);
    const isCompleted = match.status === 'COMPLETED' && match.published;

    rawEntries = state.players.map((player) => {
      const row = match.playerStats.find((r) => r.playerId === player.id);
      const rating = ratings[player.id];
      const elims = isCompleted ? row?.eliminations ?? null : null;
      const dmg = isCompleted ? row?.damageDealt ?? null : null;
      const deaths = isCompleted ? row?.timesEliminated ?? null : null;
      const kd =
        elims !== null && deaths !== null ? (deaths > 0 ? elims / deaths : elims) : null;

      return {
        rank: 0,
        player,
        teamName: state.teams[player.teamId].name,
        matchesPlayed: isCompleted ? 1 : 0,
        totalEliminations: elims,
        totalDamageDealt: dmg,
        avgEliminations: elims,
        avgDamageDealt: dmg,
        avgRating: rating?.effectiveScore ?? null,
        ratingCategory: rating?.category ?? 'Pending',
        kdRatio: kd,
        mvpCount: isCompleted && match.mvpPlayerIds.includes(player.id) ? 1 : 0,
      };
    });
  } else {
    const stats = computePlayerStats(state).filter((p) => {
      if (scope === 'ace') return p.player.teamId === 'ace';
      if (scope === 'intrepid') return p.player.teamId === 'intrepid';
      return true;
    });

    rawEntries = stats.map((s) => ({
      rank: 0,
      player: s.player,
      teamName: s.teamName,
      matchesPlayed: s.matchesPlayed,
      totalEliminations: s.totalEliminations,
      totalDamageDealt: s.totalDamageDealt,
      avgEliminations: s.avgEliminations,
      avgDamageDealt: s.avgDamageDealt,
      avgRating: s.avgRating,
      ratingCategory: s.ratingCategory,
      kdRatio: s.kdRatio,
      mvpCount: s.mvpCount,
    }));
  }

  rawEntries.sort((a, b) => {
    const diff = getMetricSortValue(b, sortBy) - getMetricSortValue(a, sortBy);
    if (diff !== 0) return diff;
    const elimDiff = (b.totalEliminations ?? -1) - (a.totalEliminations ?? -1);
    if (elimDiff !== 0) return elimDiff;
    if (b.mvpCount !== a.mvpCount) return b.mvpCount - a.mvpCount;
    const dmgDiff = (b.totalDamageDealt ?? -1) - (a.totalDamageDealt ?? -1);
    if (dmgDiff !== 0) return dmgDiff;
    return a.player.name.localeCompare(b.player.name);
  });

  // Standard competition ranking (1, 1, 3...) based on primary sort key
  let prevPrimary: number | null = null;
  let currentRank = 0;

  return rawEntries.map((entry, idx) => {
    const val = getMetricSortValue(entry, sortBy);
    if (prevPrimary === null || val !== prevPrimary) {
      currentRank = idx + 1;
      prevPrimary = val;
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });
}

export function computeTeamComparison(
  state: GameAnalyticsState
): Record<GameTeamId, TeamAggregatedStats> {
  const playerStats = computePlayerStats(state);
  const completedMatches = getOfficialCompletedMatches(state);
  const summaries = computeMatchSummaries(state).filter(
    (s) => s.match.status === 'COMPLETED' && s.match.published
  );

  const buildForTeam = (teamId: GameTeamId): TeamAggregatedStats => {
    const team = state.teams[teamId];
    const teamPlayers = playerStats.filter((ps) => ps.player.teamId === teamId);

    const wins = completedMatches.filter((m) => m.winnerId === teamId).length;
    const losses = completedMatches.filter(
      (m) => m.winnerId !== null && m.winnerId !== teamId
    ).length;
    const matchesCompleted = completedMatches.length;
    const winRatePct = matchesCompleted > 0 ? (wins / matchesCompleted) * 100 : null;

    const elimPerMatch = summaries
      .map((s) => (teamId === 'ace' ? s.aceEliminations : s.intrepidEliminations))
      .filter((v): v is number => v !== null);
    const elimSampleMatches = elimPerMatch.length;
    const totalEliminations =
      elimSampleMatches > 0 ? elimPerMatch.reduce((acc, v) => acc + v, 0) : null;
    const avgEliminationsPerMatch =
      totalEliminations !== null && elimSampleMatches > 0
        ? totalEliminations / elimSampleMatches
        : null;

    const dmgDealtPerMatch = summaries
      .filter((s) => s.hasCompleteDamage)
      .map((s) => (teamId === 'ace' ? s.aceDamageDealt : s.intrepidDamageDealt))
      .filter((v): v is number => v !== null);
    const damageSampleMatches = dmgDealtPerMatch.length;

    const teamDmgDealtSum = sumNullable(teamPlayers.map((p) => p.totalDamageDealt));
    const teamDmgTakenSum = sumNullable(teamPlayers.map((p) => p.totalDamageTaken));

    const totalDamageDealt = teamDmgDealtSum.total;
    const totalDamageTaken = teamDmgTakenSum.total;
    const avgDamagePerMatch =
      damageSampleMatches > 0
        ? dmgDealtPerMatch.reduce((acc, v) => acc + v, 0) / damageSampleMatches
        : null;

    const ratedScores = teamPlayers.flatMap((p) =>
      p.matchLogs
        .filter((l) => l.status === 'COMPLETED' && l.published && l.rating.effectiveScore !== null)
        .map((l) => l.rating.effectiveScore!)
    );
    const ratedPlayerSamples = ratedScores.length;
    const avgRating =
      ratedPlayerSamples > 0
        ? Number((ratedScores.reduce((a, b) => a + b, 0) / ratedPlayerSamples).toFixed(1))
        : null;

    const mvpCount = completedMatches.reduce((acc, m) => {
      const mvpOnTeam = m.mvpPlayerIds.some(
        (id) => state.players.find((p) => p.id === id)?.teamId === teamId
      );
      return acc + (mvpOnTeam ? 1 : 0);
    }, 0);

    const playerContributions = teamPlayers
      .map((p) => ({
        player: p.player,
        eliminations: p.totalEliminations,
        elimSharePct:
          p.totalEliminations !== null && totalEliminations !== null && totalEliminations > 0
            ? (p.totalEliminations / totalEliminations) * 100
            : null,
        damageDealt: p.totalDamageDealt,
        damageSharePct:
          p.totalDamageDealt !== null && totalDamageDealt !== null && totalDamageDealt > 0
            ? (p.totalDamageDealt / totalDamageDealt) * 100
            : null,
        avgRating: p.avgRating,
      }))
      .sort((a, b) => (b.eliminations ?? -1) - (a.eliminations ?? -1));

    return {
      team,
      wins,
      losses,
      winRatePct,
      matchesCompleted,
      totalEliminations,
      elimSampleMatches,
      avgEliminationsPerMatch,
      totalDamageDealt,
      totalDamageTaken,
      damageSampleMatches,
      avgDamagePerMatch,
      avgRating,
      ratedPlayerSamples,
      mvpCount,
      playerContributions,
    };
  };

  return {
    ace: buildForTeam('ace'),
    intrepid: buildForTeam('intrepid'),
  };
}

export function computeSeriesOverview(state: GameAnalyticsState): SeriesOverview {
  const completedMatches = getOfficialCompletedMatches(state);
  const postponedMatches = state.matches.filter((m) => m.status === 'POSTPONED').length;
  const upcomingMatches = state.matches.filter((m) => m.status === 'UPCOMING').length;
  const notPlayedMatches = state.matches.filter((m) => m.status === 'NOT_PLAYED').length;

  const aceWins = completedMatches.filter((m) => m.winnerId === 'ace').length;
  const intrepidWins = completedMatches.filter((m) => m.winnerId === 'intrepid').length;

  const championTeamId: GameTeamId | null =
    aceWins >= state.winsToChampionship
      ? 'ace'
      : intrepidWins >= state.winsToChampionship
      ? 'intrepid'
      : null;

  const summaries = computeMatchSummaries(state).filter(
    (s) => s.match.status === 'COMPLETED' && s.match.published
  );
  const totalElimObj = sumNullable(summaries.map((s) => s.totalEliminations));
  const aceElimObj = sumNullable(summaries.map((s) => s.aceEliminations));
  const intrepidElimObj = sumNullable(summaries.map((s) => s.intrepidEliminations));
  const dmgMatches = summaries.filter((s) => s.totalDamageDealt !== null);
  const totalDmgObj = sumNullable(dmgMatches.map((s) => s.totalDamageDealt));

  const playerStats = computePlayerStats(state);

  const highestElimPlayer =
    [...playerStats]
      .filter((p) => p.totalEliminations !== null)
      .sort((a, b) => (b.totalEliminations ?? 0) - (a.totalEliminations ?? 0))[0] ?? null;

  const highestDamagePlayer =
    [...playerStats]
      .filter((p) => p.totalDamageDealt !== null)
      .sort((a, b) => (b.totalDamageDealt ?? 0) - (a.totalDamageDealt ?? 0))[0] ?? null;

  const mvpLeaders = [...playerStats]
    .filter((p) => p.mvpCount > 0)
    .sort((a, b) => {
      if (b.mvpCount !== a.mvpCount) return b.mvpCount - a.mvpCount;
      if ((b.avgRating ?? -1) !== (a.avgRating ?? -1)) return (b.avgRating ?? -1) - (a.avgRating ?? -1);
      return (b.totalEliminations ?? 0) - (a.totalEliminations ?? 0);
    });

  const highestRatedPlayers = [...playerStats]
    .filter((p) => p.avgRating !== null)
    .sort((a, b) => (b.avgRating ?? -1) - (a.avgRating ?? -1))
    .slice(0, 3);

  return {
    aceWins,
    intrepidWins,
    completedMatches: completedMatches.length,
    postponedMatches,
    upcomingMatches,
    notPlayedMatches,
    remainingMatches: championTeamId
      ? 0
      : Math.max(0, state.totalMatches - completedMatches.length - notPlayedMatches),
    totalMatches: state.totalMatches,
    winsToChampionship: state.winsToChampionship,
    championTeamId,
    totalEliminations: totalElimObj.total,
    aceTotalEliminations: aceElimObj.total,
    intrepidTotalEliminations: intrepidElimObj.total,
    totalDamageDealt: totalDmgObj.total,
    damageSampleMatches: dmgMatches.length,
    mvpLeaders,
    highestRatedPlayers,
    highestElimPlayer,
    highestDamagePlayer,
  };
}

export function computeAdvancedAnalytics(state: GameAnalyticsState): AdvancedAnalyticsSummary {
  const playerStats = computePlayerStats(state);
  const summaries = computeMatchSummaries(state).filter(
    (s) => s.match.status === 'COMPLETED' && s.match.published
  );

  const withElims = playerStats.filter((p) => p.totalEliminations !== null);
  const withDamage = playerStats.filter((p) => p.totalDamageDealt !== null);
  const withRatings = playerStats.filter((p) => p.avgRating !== null);

  const highestEliminationsPlayer =
    [...withElims].sort((a, b) => (b.highestEliminations ?? -1) - (a.highestEliminations ?? -1))[0] ??
    null;

  const highestDamagePlayer =
    [...withDamage].sort((a, b) => (b.highestDamageDealt ?? -1) - (a.highestDamageDealt ?? -1))[0] ??
    null;

  const bestAvgDamagePlayer =
    [...withDamage].sort((a, b) => (b.avgDamageDealt ?? -1) - (a.avgDamageDealt ?? -1))[0] ?? null;

  const bestAvgElimsPlayer =
    [...withElims].sort((a, b) => (b.avgEliminations ?? -1) - (a.avgEliminations ?? -1))[0] ?? null;

  const highestRatedPlayer =
    [...withRatings].sort((a, b) => (b.avgRating ?? -1) - (a.avgRating ?? -1))[0] ?? null;

  let bestSingleMatchPerformance: AdvancedAnalyticsSummary['bestSingleMatchPerformance'] = null;
  for (const p of playerStats) {
    for (const log of p.matchLogs) {
      if (log.status === 'COMPLETED' && log.published && log.rating.effectiveScore !== null) {
        if (
          !bestSingleMatchPerformance ||
          log.rating.effectiveScore > bestSingleMatchPerformance.rating
        ) {
          bestSingleMatchPerformance = {
            player: p.player,
            matchNumber: log.matchNumber,
            rating: log.rating.effectiveScore,
            eliminations: log.eliminations,
            damageDealt: log.damageDealt,
          };
        }
      }
    }
  }

  const mostConsistentPlayer =
    [...playerStats]
      .filter((p) => p.consistencyScore !== null && p.elimSampleCount >= 2)
      .sort((a, b) => {
        if ((b.consistencyScore ?? 0) !== (a.consistencyScore ?? 0)) {
          return (b.consistencyScore ?? 0) - (a.consistencyScore ?? 0);
        }
        return (a.elimStdDev ?? 999) - (b.elimStdDev ?? 999);
      })[0] ?? null;

  const mostImprovedPlayer =
    [...playerStats]
      .filter((p) => p.improvementDelta !== null && p.elimSampleCount >= 2)
      .sort((a, b) => (b.improvementDelta ?? -999) - (a.improvementDelta ?? -999))[0] ?? null;

  const mvpLeaderboard = [...playerStats]
    .filter((p) => p.mvpCount > 0)
    .sort((a, b) => {
      if (b.mvpCount !== a.mvpCount) return b.mvpCount - a.mvpCount;
      return (b.totalEliminations ?? 0) - (a.totalEliminations ?? 0);
    });

  const ratedSampleMatches = summaries.filter((s) =>
    Object.values(s.playerRatings).some((r) => r.effectiveScore !== null)
  ).length;

  return {
    highestEliminationsPlayer,
    highestDamagePlayer,
    bestAvgDamagePlayer,
    bestAvgElimsPlayer,
    highestRatedPlayer,
    bestSingleMatchPerformance,
    mostConsistentPlayer,
    mostImprovedPlayer,
    mvpLeaderboard,
    damageSampleMatches: summaries.filter((s) => s.hasCompleteDamage).length,
    elimSampleMatches: summaries.filter((s) => s.totalEliminations !== null).length,
    ratedSampleMatches,
  };
}

function validateNonNegativeIntOrNull(val: number | null, label: string): string | null {
  if (val === null) return null;
  if (!Number.isFinite(val) || val < 0 || !Number.isInteger(val)) {
    return `${label} must be a non-negative integer or blank (N/A).`;
  }
  return null;
}

export function saveMatchResult(
  state: GameAnalyticsState,
  payload: SaveMatchPayload
): EngineMutationResult {
  const matchIdx = state.matches.findIndex((m) => m.id === payload.matchId);
  if (matchIdx === -1) {
    return { ok: false, state, error: `Match "${payload.matchId}" not found.` };
  }

  const officialIds = new Set(OFFICIAL_PLAYERS.map((p) => p.id));
  const seenIds = new Set<string>();
  const normalizedRows: PlayerMatchStats[] = [];

  for (const row of payload.playerStats) {
    if (!officialIds.has(row.playerId)) {
      return { ok: false, state, error: `Unknown player ID "${row.playerId}".` };
    }
    if (seenIds.has(row.playerId)) {
      return { ok: false, state, error: `Duplicate player stats detected for "${row.playerId}".` };
    }
    seenIds.add(row.playerId);

    const err =
      validateNonNegativeIntOrNull(row.eliminations, 'Eliminations') ||
      validateNonNegativeIntOrNull(row.damageDealt, 'Damage Dealt') ||
      validateNonNegativeIntOrNull(row.timesEliminated, 'Times Eliminated') ||
      validateNonNegativeIntOrNull(row.damageTaken, 'Damage Taken') ||
      validateNonNegativeIntOrNull(row.assists ?? null, 'Assists') ||
      validateNonNegativeIntOrNull(row.survivalTimeSeconds ?? null, 'Survival Time') ||
      validateNonNegativeIntOrNull(row.placementContribution ?? null, 'Placement Contribution');
    if (err) {
      return { ok: false, state, error: err };
    }

    normalizedRows.push({
      playerId: row.playerId,
      eliminations: row.eliminations,
      damageDealt: row.damageDealt,
      timesEliminated: row.timesEliminated,
      damageTaken: row.damageTaken,
      assists: row.assists ?? null,
      survivalTimeSeconds: row.survivalTimeSeconds ?? null,
      placementContribution: row.placementContribution ?? null,
    });
  }

  if (payload.status === 'COMPLETED') {
    if (payload.winnerId !== 'ace' && payload.winnerId !== 'intrepid') {
      return {
        ok: false,
        state,
        error: 'A completed match must have a selected match winner (Team Ace or INTREPID ESPORTS).',
      };
    }
    if (seenIds.size !== OFFICIAL_PLAYERS.length) {
      return {
        ok: false,
        state,
        error: `Completed match must contain records for all ${OFFICIAL_PLAYERS.length} official players.`,
      };
    }
    const missingElims = normalizedRows.filter((r) => r.eliminations === null);
    if (missingElims.length > 0) {
      return {
        ok: false,
        state,
        error: 'All 10 players must have Eliminations recorded before saving a completed match.',
      };
    }
  }

  const byId = new Map(normalizedRows.map((r) => [r.playerId, r]));
  const finalStats: PlayerMatchStats[] = OFFICIAL_PLAYERS.map(
    (p) =>
      byId.get(p.id) ?? {
        playerId: p.id,
        eliminations: null,
        damageDealt: null,
        timesEliminated: null,
        damageTaken: null,
        assists: null,
        survivalTimeSeconds: null,
        placementContribution: null,
      }
  );

  const uniqueMvps =
    payload.status === 'COMPLETED'
      ? Array.from(new Set(payload.mvpPlayerIds.filter((id) => officialIds.has(id))))
      : [];

  const targetMatch = state.matches[matchIdx];
  const nextPublished = payload.published ?? targetMatch.published;

  const updatedMatches = state.matches.map((m, idx) =>
    idx === matchIdx
      ? {
          ...m,
          status: payload.status,
          published: nextPublished,
          winnerId: payload.status === 'COMPLETED' ? payload.winnerId : null,
          mvpPlayerIds: uniqueMvps,
          date: payload.date.trim(),
          notes: payload.notes.trim(),
          screenshots: payload.screenshots.slice(0, 6),
          playerStats: payload.status === 'UPCOMING' ? createEmptyPlayerStats() : finalStats,
        }
      : m
  );

  const audit = makeAuditEntry(
    'MATCH_SAVED',
    targetMatch.id,
    `Match ${targetMatch.matchNumber} saved (${payload.status}, ${nextPublished ? 'Published' : 'Unpublished'}${payload.winnerId ? `, Winner: ${state.teams[payload.winnerId].shortName}` : ''})`
  );

  return {
    ok: true,
    state: {
      ...state,
      matches: updatedMatches,
      auditLogs: appendAudit(state, audit),
    },
  };
}

export function setMatchStatus(
  state: GameAnalyticsState,
  matchId: string,
  status: GameMatchStatus,
  notes?: string
): EngineMutationResult {
  const existing = state.matches.find((m) => m.id === matchId);
  if (!existing) {
    return { ok: false, state, error: `Match "${matchId}" not found.` };
  }
  if (status === 'COMPLETED' && !existing.winnerId) {
    return {
      ok: false,
      state,
      error: 'Cannot mark a match Completed without a winner and player stats. Edit the scorecard instead.',
    };
  }

  return saveMatchResult(state, {
    matchId,
    status,
    published: existing.published,
    winnerId: status === 'COMPLETED' ? existing.winnerId : null,
    mvpPlayerIds: status === 'COMPLETED' ? existing.mvpPlayerIds : [],
    date: existing.date,
    notes: notes !== undefined ? notes : existing.notes,
    screenshots: existing.screenshots,
    playerStats: existing.playerStats,
  });
}

export function clearMatchData(
  state: GameAnalyticsState,
  matchId: string,
  nextStatus: 'UPCOMING' | 'POSTPONED' = 'UPCOMING'
): EngineMutationResult {
  const existing = state.matches.find((m) => m.id === matchId);
  if (!existing) {
    return { ok: false, state, error: `Match "${matchId}" not found.` };
  }

  const updatedMatches = state.matches.map((m) =>
    m.id === matchId
      ? {
          ...m,
          status: nextStatus,
          winnerId: null,
          mvpPlayerIds: [],
          notes: nextStatus === 'POSTPONED' ? 'Postponed; pending reschedule.' : '',
          screenshots: [],
          playerStats: createEmptyPlayerStats(),
        }
      : m
  );

  // Clean overrides referencing cleared match
  const remainingOverrides = state.ratingOverrides.filter((o) => o.matchId !== matchId);

  const audit = makeAuditEntry(
    'MATCH_CLEARED',
    matchId,
    `Cleared Match ${existing.matchNumber} stats and reset status to ${nextStatus}`
  );

  return {
    ok: true,
    state: {
      ...state,
      matches: updatedMatches,
      ratingOverrides: remainingOverrides,
      auditLogs: appendAudit(state, audit),
    },
  };
}

export function updatePlayerProfile(
  state: GameAnalyticsState,
  payload: { playerId: string; name: string; ign: string; avatar?: string }
): EngineMutationResult {
  const existing = state.players.find((p) => p.id === payload.playerId);
  if (!existing) {
    return { ok: false, state, error: `Player "${payload.playerId}" not found.` };
  }
  const cleanName = payload.name.trim();
  const cleanIgn = payload.ign.trim();
  if (!cleanName || !cleanIgn) {
    return { ok: false, state, error: 'Player display name and IGN cannot be empty.' };
  }

  const updatedPlayers = state.players.map((p) =>
    p.id === payload.playerId
      ? {
          ...p,
          name: cleanName,
          ign: cleanIgn,
          avatar: payload.avatar !== undefined ? payload.avatar : p.avatar,
        }
      : p
  );

  const audit = makeAuditEntry(
    'PLAYER_UPDATED',
    payload.playerId,
    `Updated ${cleanName} (${cleanIgn}) profile`
  );

  return {
    ok: true,
    state: {
      ...state,
      players: updatedPlayers,
      auditLogs: appendAudit(state, audit),
    },
  };
}

export function updateRatingConfig(
  state: GameAnalyticsState,
  payload: {
    weights: RatingConfig['weights'];
    minDataWeightPct: number;
    note?: string;
  }
): EngineMutationResult {
  const weightSum =
    payload.weights.eliminations +
    payload.weights.damageDealt +
    payload.weights.survivalPlacement +
    payload.weights.assistsContribution +
    payload.weights.survivalEfficiency +
    payload.weights.matchWin;

  if (weightSum <= 0) {
    return { ok: false, state, error: 'Total rating weight must be greater than 0.' };
  }
  if (payload.minDataWeightPct < 10 || payload.minDataWeightPct > 100) {
    return {
      ok: false,
      state,
      error: 'Minimum data coverage threshold must be between 10% and 100%.',
    };
  }

  const nextMinor = state.ratingVersions.length + 1;
  const nextVersion = `v1.${nextMinor - 1}.0`;
  const nextConfig: RatingConfig = {
    algorithmVersion: nextVersion,
    minDataWeightPct: Math.round(payload.minDataWeightPct),
    weights: { ...payload.weights },
  };

  const versionRecord = {
    version: nextVersion,
    createdAt: nowIso(),
    note: payload.note?.trim() || 'Admin rating weight configuration update',
    minDataWeightPct: nextConfig.minDataWeightPct,
    weights: { ...nextConfig.weights },
  };

  const audit = makeAuditEntry(
    'RATING_CONFIG_UPDATED',
    nextVersion,
    `Updated rating model to ${nextVersion} (min coverage ${nextConfig.minDataWeightPct}%)`,
    versionRecord.note
  );

  return {
    ok: true,
    state: {
      ...state,
      ratingConfig: nextConfig,
      ratingVersions: [...state.ratingVersions, versionRecord],
      auditLogs: appendAudit(state, audit),
    },
  };
}

export function setRatingOverride(
  state: GameAnalyticsState,
  payload: { matchId: string; playerId: string; rating: number; reason: string }
): EngineMutationResult {
  const match = state.matches.find((m) => m.id === payload.matchId);
  if (!match || match.status !== 'COMPLETED') {
    return {
      ok: false,
      state,
      error: 'Ratings can only be overridden on completed matches.',
    };
  }
  const player = state.players.find((p) => p.id === payload.playerId);
  if (!player) {
    return { ok: false, state, error: `Player "${payload.playerId}" not found.` };
  }
  if (!Number.isFinite(payload.rating) || payload.rating < 0 || payload.rating > 10) {
    return { ok: false, state, error: 'Override rating must be between 0.0 and 10.0.' };
  }
  const cleanReason = payload.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      state,
      error: 'A clear audit reason (at least 3 characters) is required for manual rating overrides.',
    };
  }

  const clamped = clampScore(payload.rating);
  const filtered = state.ratingOverrides.filter(
    (o) => !(o.matchId === payload.matchId && o.playerId === payload.playerId)
  );
  const newOverride = {
    matchId: payload.matchId,
    playerId: payload.playerId,
    overrideRating: clamped,
    reason: cleanReason,
    updatedAt: nowIso(),
    algorithmVersionAtOverride: state.ratingConfig.algorithmVersion,
  };

  const audit = makeAuditEntry(
    'RATING_OVERRIDE_SET',
    `${payload.matchId}:${payload.playerId}`,
    `Overrode ${player.name} M${match.matchNumber} rating to ${clamped.toFixed(1)}`,
    cleanReason
  );

  return {
    ok: true,
    state: {
      ...state,
      ratingOverrides: [...filtered, newOverride],
      auditLogs: appendAudit(state, audit),
    },
  };
}

export function clearRatingOverride(
  state: GameAnalyticsState,
  matchId: string,
  playerId: string
): EngineMutationResult {
  const exists = state.ratingOverrides.some(
    (o) => o.matchId === matchId && o.playerId === playerId
  );
  if (!exists) {
    return { ok: false, state, error: 'No manual rating override found for this player/match.' };
  }
  const player = state.players.find((p) => p.id === playerId);
  const match = state.matches.find((m) => m.id === matchId);

  const audit = makeAuditEntry(
    'RATING_OVERRIDE_CLEARED',
    `${matchId}:${playerId}`,
    `Removed rating override for ${player?.name ?? playerId} in M${match?.matchNumber ?? '?'}`
  );

  return {
    ok: true,
    state: {
      ...state,
      ratingOverrides: state.ratingOverrides.filter(
        (o) => !(o.matchId === matchId && o.playerId === playerId)
      ),
      auditLogs: appendAudit(state, audit),
    },
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'N/A';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportMatchesCSV(state: GameAnalyticsState): string {
  const summaries = computeMatchSummaries(state);
  const headers = [
    'Match #',
    'Status',
    'Published',
    'Date',
    'Winner',
    'Team Ace Elims',
    'INTREPID Elims',
    'Total Elims',
    'Team Ace Damage',
    'INTREPID Damage',
    'Total Damage',
    'Ace Avg Rating',
    'INTREPID Avg Rating',
    'MVP',
    'Notes',
  ];

  const rows = summaries.map((s) => [
    s.match.matchNumber,
    s.match.status,
    s.match.published ? 'YES' : 'NO',
    s.match.date || 'N/A',
    s.match.winnerId ? state.teams[s.match.winnerId].name : 'N/A',
    s.aceEliminations,
    s.intrepidEliminations,
    s.totalEliminations,
    s.aceDamageDealt,
    s.intrepidDamageDealt,
    s.totalDamageDealt,
    s.aceAvgRating !== null ? s.aceAvgRating.toFixed(1) : null,
    s.intrepidAvgRating !== null ? s.intrepidAvgRating.toFixed(1) : null,
    s.mvpPlayers.length > 0 ? s.mvpPlayers.map((p) => p.name).join(' / ') : 'N/A',
    s.match.notes || '',
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function exportPlayerStatsCSV(state: GameAnalyticsState): string {
  const stats = computePlayerStats(state);
  const headers = [
    'Player',
    'IGN',
    'Team',
    'Matches Played',
    'Matches Rated',
    'Avg Rating /10',
    'Total Eliminations',
    'Avg Eliminations',
    'Highest Elims',
    'Total Damage Dealt',
    'Avg Damage Dealt',
    'Highest Damage',
    'Total Damage Taken',
    'Times Eliminated',
    'K/D Ratio',
    'MVP Count',
  ];

  const rows = stats.map((p) => [
    p.player.name,
    p.player.ign,
    p.teamName,
    p.matchesPlayed,
    p.matchesRated,
    p.avgRating !== null ? p.avgRating.toFixed(1) : 'PENDING RATING',
    p.totalEliminations,
    p.avgEliminations !== null ? p.avgEliminations.toFixed(2) : null,
    p.highestEliminations,
    p.totalDamageDealt,
    p.avgDamageDealt !== null ? p.avgDamageDealt.toFixed(1) : null,
    p.highestDamageDealt,
    p.totalDamageTaken,
    p.totalTimesEliminated,
    p.kdRatio !== null ? p.kdRatio.toFixed(2) : null,
    p.mvpCount,
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function exportLeaderboardCSV(state: GameAnalyticsState): string {
  const leaderboard = computeLeaderboard(state);
  const headers = [
    'Rank',
    'Player',
    'IGN',
    'Team',
    'Matches Played',
    'Total Eliminations',
    'Avg Elims',
    'Total Damage Dealt',
    'Avg Damage',
    'Avg Rating /10',
    'K/D Ratio',
    'MVP Count',
  ];

  const rows = leaderboard.map((entry) => [
    entry.rank,
    entry.player.name,
    entry.player.ign,
    entry.teamName,
    entry.matchesPlayed,
    entry.totalEliminations,
    entry.avgEliminations !== null ? entry.avgEliminations.toFixed(2) : null,
    entry.totalDamageDealt,
    entry.avgDamageDealt !== null ? entry.avgDamageDealt.toFixed(1) : null,
    entry.avgRating !== null ? entry.avgRating.toFixed(1) : 'PENDING RATING',
    entry.kdRatio !== null ? entry.kdRatio.toFixed(2) : null,
    entry.mvpCount,
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function exportTeamAnalyticsCSV(state: GameAnalyticsState): string {
  const teams = computeTeamComparison(state);
  const headers = [
    'Team',
    'Wins',
    'Losses',
    'Win Rate %',
    'Total Eliminations',
    'Avg Elims / Match',
    'Total Damage Dealt',
    'Avg Damage / Match (Recorded)',
    'Damage Sample Matches',
    'Total Damage Taken',
    'Avg Team Rating /10',
    'MVP Awards',
  ];

  const rows = (['ace', 'intrepid'] as GameTeamId[]).map((id) => {
    const t = teams[id];
    return [
      t.team.name,
      t.wins,
      t.losses,
      t.winRatePct !== null ? t.winRatePct.toFixed(1) : null,
      t.totalEliminations,
      t.avgEliminationsPerMatch !== null ? t.avgEliminationsPerMatch.toFixed(2) : null,
      t.totalDamageDealt,
      t.avgDamagePerMatch !== null ? t.avgDamagePerMatch.toFixed(1) : null,
      t.damageSampleMatches,
      t.totalDamageTaken,
      t.avgRating !== null ? t.avgRating.toFixed(1) : null,
      t.mvpCount,
    ];
  });

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
