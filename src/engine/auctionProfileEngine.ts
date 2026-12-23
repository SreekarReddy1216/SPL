import type { AuctionLotRecord, LeagueSnapshot } from '../types/league';

export interface AuctionPlayerTelemetrySummary {
  matchesPlayed: number;
  elimMatchesCount: number;
  totalElims: number | null;
  kpm: number | null;
  deathsMatchesCount: number;
  timesEliminated: number | null;
  kdRatio: number | null;
  damageMatchesCount: number;
  totalDamageDealt: number | null;
  assistsMatchesCount: number;
  totalAssists: number | null;
  survivalMatchesCount: number;
  totalSurvivalSeconds: number | null;
  firstDeaths: number | null; // Never invented; only populated if actually tracked
  matchMvps: number;
  overallTournamentMvps: number;
}

export interface AuctionPlayerSystemRatings {
  overallRating: number; // 0-100 (uses existing 4-factor score when present, documented formula)
  eliminatorRating: number; // 0-100: (KPM / maxPoolKPM) * 100
  consistencyRating: number | null; // 0-100: stddev stability + mean floor across >=2 matches
  mvpPerformanceRating: number; // 0-100: weighted official MVP ratio vs pool max
  historicalPerformanceRating: number | null; // 0-100: avg normalized per-match rating * 10
  starRating: number; // 1.0 - 5.0 derived monotonically from tier + overallRating
  formulas: {
    overall: string;
    eliminator: string;
    consistency: string;
    mvpPerformance: string;
    historical: string;
  };
}

export interface AuctionPlayerRankings {
  overallCareerRank: number;
  season1OverallRank: number;
  eliminationRank: number;
  kpmRank: number;
  mvpRank: number;
  teamContributionRank: number | null;
  teamContributionPct: number | null;
}

export interface AuctionPlayerValuationInfo {
  season1OrigBaseInr: number;
  season1FinalMarketInr: number;
  season2OpeningBaseInr: number;
  compressionMedianInr: number | null;
  formulaVersion: string | null;
  deltaS2VsS1MarketInr: number;
  deltaS2VsS1MarketPct: number;
  priceChangeFromS1BaseInr: number;
  priceChangeFromS1BasePct: number;
  valuationScore: number;
  historicalAuctionPaidInr: number | null; // Season 1 paid price (reference only, never S2 base anchor)
  historicalAuctionMethod: string | null;
  trend: 'RISING' | 'FALLING' | 'STABLE';
}

export interface AuctionPlayerProfile {
  player: LeagueSnapshot['players'][number];
  previousTeam: {
    id: string;
    name: string;
    shortName: string;
    accentHex: string;
    role: 'CAPTAIN' | 'DRAFTED';
  } | null;
  lot: AuctionLotRecord | null;
  isCaptainInTournament: boolean;
  lotStatus: 'AVAILABLE' | 'SOLD' | 'UNSOLD' | 'WITHDRAWN' | null;
  winningTeam: LeagueSnapshot['teams'][number] | null;
  purchasedByCaptain: LeagueSnapshot['players'][number] | null;
  finalSoldPriceInr: number | null;
  careerStats: AuctionPlayerTelemetrySummary;
  season1Stats: AuctionPlayerTelemetrySummary;
  currentTournamentStats: AuctionPlayerTelemetrySummary;
  ratings: AuctionPlayerSystemRatings;
  rankings: AuctionPlayerRankings;
  valuation: AuctionPlayerValuationInfo;
}

function assignCompetitionRanks<T>(
  items: T[],
  getKey: (item: T) => number | null
): Map<T, number | null> {
  const rankMap = new Map<T, number | null>();
  const valid = items
    .map((item) => ({ item, val: getKey(item) }))
    .filter((x): x is { item: T; val: number } => x.val !== null && Number.isFinite(x.val))
    .sort((a, b) => b.val - a.val);

  let prevVal: number | null = null;
  let currentRank = 0;
  valid.forEach((entry, idx) => {
    if (prevVal === null || Math.abs(entry.val - prevVal) > 1e-6) {
      currentRank = idx + 1;
      prevVal = entry.val;
    }
    rankMap.set(entry.item, currentRank);
  });

  for (const item of items) {
    if (!rankMap.has(item)) rankMap.set(item, null);
  }
  return rankMap;
}

function summarizeMatchesForPlayer(
  matches: LeagueSnapshot['matches'],
  tournaments: LeagueSnapshot['tournaments'],
  playerId: string
): AuctionPlayerTelemetrySummary {
  const perfs = matches
    .filter((m) => m.status === 'COMPLETED' && m.published)
    .map((m) => ({
      match: m,
      perf: m.performances.find((p) => p.playerId === playerId) ?? null,
    }))
    .filter((x): x is { match: LeagueSnapshot['matches'][number]; perf: NonNullable<typeof x.perf> } => x.perf !== null);

  const elimVals = perfs
    .map((x) => x.perf.eliminations)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalElims = elimVals.length > 0 ? elimVals.reduce((s, v) => s + v, 0) : null;
  const kpm =
    totalElims !== null && elimVals.length > 0
      ? Number((totalElims / elimVals.length).toFixed(2))
      : null;

  const deathVals = perfs
    .map((x) => x.perf.timesEliminated)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const timesEliminated = deathVals.length > 0 ? deathVals.reduce((s, v) => s + v, 0) : null;

  // K/D strictly from matches where BOTH eliminations & positive timesEliminated were actually tracked
  const kdPairs = perfs.filter(
    (x) =>
      x.perf.eliminations !== null &&
      x.perf.timesEliminated !== null &&
      x.perf.timesEliminated >= 0
  );
  const kdElims = kdPairs.reduce((s, x) => s + (x.perf.eliminations ?? 0), 0);
  const kdDeaths = kdPairs.reduce((s, x) => s + (x.perf.timesEliminated ?? 0), 0);
  const kdRatio = kdPairs.length > 0 && kdDeaths > 0 ? Number((kdElims / kdDeaths).toFixed(2)) : null;

  const dmgVals = perfs
    .map((x) => x.perf.damageDealt)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalDamageDealt = dmgVals.length > 0 ? dmgVals.reduce((s, v) => s + v, 0) : null;

  const assistVals = perfs
    .map((x) => x.perf.assists)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalAssists = assistVals.length > 0 ? assistVals.reduce((s, v) => s + v, 0) : null;

  const survVals = perfs
    .map((x) => x.perf.survivalTimeSeconds)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalSurvivalSeconds = survVals.length > 0 ? survVals.reduce((s, v) => s + v, 0) : null;

  const matchMvps = perfs.filter((x) => x.match.mvpPlayerIds.includes(playerId)).length;
  const tourIdsInScope = new Set(matches.map((m) => m.tournamentId));
  const overallTournamentMvps = tournaments.filter(
    (t) => tourIdsInScope.has(t.id) && t.overallMvpPlayerId === playerId
  ).length;

  return {
    matchesPlayed: perfs.length,
    elimMatchesCount: elimVals.length,
    totalElims,
    kpm,
    deathsMatchesCount: deathVals.length,
    timesEliminated,
    kdRatio,
    damageMatchesCount: dmgVals.length,
    totalDamageDealt,
    assistsMatchesCount: assistVals.length,
    totalAssists,
    survivalMatchesCount: survVals.length,
    totalSurvivalSeconds,
    firstDeaths: null, // Not tracked in BGMI schema; never invented
    matchMvps,
    overallTournamentMvps,
  };
}

export function buildAuctionLobbyProfiles(
  snapshot: LeagueSnapshot,
  tournamentId: string
): AuctionPlayerProfile[] {
  const s1TourId =
    snapshot.tournaments.find((t) => t.id === 'tour_spl_s1')?.id ??
    snapshot.tournaments.find((t) => t.status === 'COMPLETED')?.id ??
    null;

  const allCompletedMatches = snapshot.matches.filter(
    (m) => m.status === 'COMPLETED' && m.published
  );
  const s1CompletedMatches = s1TourId
    ? allCompletedMatches.filter((m) => m.tournamentId === s1TourId)
    : [];
  const curCompletedMatches = allCompletedMatches.filter(
    (m) => m.tournamentId === tournamentId
  );

  const curLots = snapshot.auctionLots.filter((l) => l.tournamentId === tournamentId);
  const s1Lots = s1TourId
    ? snapshot.auctionLots.filter((l) => l.tournamentId === s1TourId)
    : [];
  const s1Rosters = s1TourId
    ? snapshot.rosters.filter((r) => r.tournamentId === s1TourId)
    : [];
  const s1ApprovedVals = s1TourId
    ? snapshot.valuations.filter(
        (v) => v.tournamentId === s1TourId && v.status === 'APPROVED'
      )
    : [];

  // Team total Season 1 eliminations (for Team Contribution % & rank)
  const s1TeamTotalElims = new Map<string, number>();
  for (const m of s1CompletedMatches) {
    for (const p of m.performances) {
      if (p.eliminations !== null) {
        s1TeamTotalElims.set(p.teamId, (s1TeamTotalElims.get(p.teamId) ?? 0) + p.eliminations);
      }
    }
  }

  const rawDraft = snapshot.players.map((player) => {
    const careerStats = summarizeMatchesForPlayer(
      allCompletedMatches,
      snapshot.tournaments,
      player.id
    );
    const season1Stats = summarizeMatchesForPlayer(
      s1CompletedMatches,
      snapshot.tournaments,
      player.id
    );
    const currentTournamentStats = summarizeMatchesForPlayer(
      curCompletedMatches,
      snapshot.tournaments,
      player.id
    );

    const s1Roster = s1Rosters.find((r) => r.playerId === player.id) ?? null;
    const prevTeamObj = s1Roster
      ? snapshot.teams.find((t) => t.id === s1Roster.teamId) ?? null
      : null;
    const previousTeam =
      prevTeamObj && s1Roster
        ? {
            id: prevTeamObj.id,
            name: prevTeamObj.name,
            shortName: prevTeamObj.shortName,
            accentHex: prevTeamObj.accentHex,
            role: s1Roster.role,
          }
        : null;

    const s1Lot = s1Lots.find((l) => l.playerId === player.id) ?? null;
    const curLot = curLots.find((l) => l.playerId === player.id) ?? null;

    const s1LatestVal = s1ApprovedVals.find((v) => v.playerId === player.id) ?? null;
    const curLatestVal =
      snapshot.valuations.find(
        (v) => v.tournamentId === tournamentId && v.playerId === player.id && v.status === 'APPROVED'
      ) ?? null;

    const s1OrigRosterBase = s1Roster?.auctionBasePriceInr ?? player.initialBasePriceInr;
    const convRow =
      snapshot.season2Conversions?.find(
        (c) => c.tournamentId === tournamentId && c.playerId === player.id
      ) ??
      snapshot.season2Conversions?.find((c) => c.playerId === player.id) ??
      null;

    const season1OrigBaseInr = s1OrigRosterBase;
    const season1FinalMarketInr =
      player.season1FinalMarketInr ??
      s1LatestVal?.finalBasePriceInr ??
      s1LatestVal?.suggestedBasePriceInr ??
      convRow?.sourceMarketPriceInr ??
      player.currentBasePriceInr;
    const season2OpeningBaseInr =
      curLot?.basePriceInr ??
      convRow?.compressedOpeningInr ??
      player.currentBasePriceInr;

    const compressionMedianInr = convRow?.medianMarketPriceInr ?? null;
    const formulaVersion = convRow?.formulaVersion ?? null;
    const deltaS2VsS1MarketInr = season2OpeningBaseInr - season1FinalMarketInr;
    const deltaS2VsS1MarketPct =
      season1FinalMarketInr > 0
        ? Number(((deltaS2VsS1MarketInr / season1FinalMarketInr) * 100).toFixed(2))
        : 0;

    const priceChangeFromS1BaseInr = season1FinalMarketInr - season1OrigBaseInr;
    const priceChangeFromS1BasePct =
      s1LatestVal?.changePct !== undefined
        ? Number(s1LatestVal.changePct.toFixed(2))
        : season1OrigBaseInr > 0
          ? Number(((priceChangeFromS1BaseInr / season1OrigBaseInr) * 100).toFixed(2))
          : 0;
    const valuationScore = Number(
      (
        curLatestVal?.breakdown.performanceScore ??
        s1LatestVal?.breakdown.performanceScore ??
        Math.round((s1LatestVal?.performanceIndex ?? 0.5) * 100)
      ).toFixed(1)
    );

    const historicalAuctionPaidInr =
      s1Roster?.role === 'DRAFTED' && s1Roster.purchasePriceInr > 0
        ? s1Roster.purchasePriceInr
        : s1Lot?.status === 'SOLD' && s1Lot.purchasePriceInr && s1Lot.purchasePriceInr > 0
          ? s1Lot.purchasePriceInr
          : null;

    // Raw per-match eliminations array for consistency stddev
    const careerElimSeries = allCompletedMatches
      .map((m) => m.performances.find((p) => p.playerId === player.id)?.eliminations ?? null)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const matchRatings = allCompletedMatches
      .map((m) => m.performances.find((p) => p.playerId === player.id)?.matchRating ?? null)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const teamTotalElim = prevTeamObj ? s1TeamTotalElims.get(prevTeamObj.id) ?? 0 : 0;
    const teamContributionPct =
      teamTotalElim > 0 && season1Stats.totalElims !== null
        ? Number(((season1Stats.totalElims / teamTotalElim) * 100).toFixed(1))
        : null;

    return {
      player,
      previousTeam,
      curLot,
      careerStats,
      season1Stats,
      currentTournamentStats,
      valuationScore,
      season1OrigBaseInr,
      season1FinalMarketInr,
      season2OpeningBaseInr,
      compressionMedianInr,
      formulaVersion,
      deltaS2VsS1MarketInr,
      deltaS2VsS1MarketPct,
      priceChangeFromS1BaseInr,
      priceChangeFromS1BasePct,
      historicalAuctionPaidInr,
      historicalAuctionMethod: s1Lot?.method ?? null,
      careerElimSeries,
      matchRatings,
      teamContributionPct,
      s1OverallScore:
        s1LatestVal?.breakdown.performanceScore ?? valuationScore,
    };
  });

  const maxKpm = Math.max(0.01, ...rawDraft.map((d) => d.careerStats.kpm ?? 0));
  const maxMvpWeighted = Math.max(
    1,
    ...rawDraft.map(
      (d) => d.careerStats.matchMvps + d.careerStats.overallTournamentMvps * 2
    )
  );

  const draftsWithRatings = rawDraft.map((d) => {
    const kpm = d.careerStats.kpm ?? 0;
    const eliminatorRating = Number(Math.min(100, (kpm / maxKpm) * 100).toFixed(1));

    let consistencyRating: number | null = null;
    if (d.careerElimSeries.length >= 2) {
      const mean =
        d.careerElimSeries.reduce((s, v) => s + v, 0) / d.careerElimSeries.length;
      const variance =
        d.careerElimSeries.reduce((s, v) => s + Math.pow(v - mean, 2), 0) /
        d.careerElimSeries.length;
      const stddev = Math.sqrt(variance);
      const stability = 1 - Math.min(stddev / Math.max(mean, 1), 1);
      const rawCons = stability * 60 + (mean / maxKpm) * 40;
      consistencyRating = Number(Math.max(0, Math.min(100, rawCons)).toFixed(1));
    }

    const mvpWeighted =
      d.careerStats.matchMvps + d.careerStats.overallTournamentMvps * 2;
    const mvpPerformanceRating = Number(
      Math.min(100, (mvpWeighted / maxMvpWeighted) * 100).toFixed(1)
    );

    const historicalPerformanceRating =
      d.matchRatings.length > 0
        ? Number(
            Math.min(
              100,
              (d.matchRatings.reduce((s, v) => s + v, 0) / d.matchRatings.length) * 10
            ).toFixed(1)
          )
        : null;

    const overallRating = d.valuationScore;
    const starRating = Number(
      Math.max(1, Math.min(5, 1 + (overallRating / 100) * 4)).toFixed(1)
    );

    return {
      ...d,
      mvpWeighted,
      ratings: {
        overallRating,
        eliminatorRating,
        consistencyRating,
        mvpPerformanceRating,
        historicalPerformanceRating,
        starRating,
        formulas: {
          overall: 'Four-Factor Weighted Score (40% Kills • 25% Prior • 15% Match MVP • 20% Overall MVP)',
          eliminator: '(Career KPM ÷ Pool Max KPM) × 100',
          consistency: '(1 − min(σ / μ, 1)) × 60 + (μ ÷ Max KPM) × 40 across tracked matches',
          mvpPerformance: '((Match MVPs × 1 + Overall MVPs × 2) ÷ Pool Max) × 100',
          historical: 'Average Per-Match Normalized Rating (/10) × 10 across completed matches',
        },
      } satisfies AuctionPlayerSystemRatings,
    };
  });

  // Compute exact competition rankings from real stats
  const overallCareerRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.ratings.overallRating * 1000 + (d.careerStats.totalElims ?? 0)
  );
  const season1OverallRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.s1OverallScore * 1000 + (d.season1Stats.totalElims ?? 0)
  );
  const eliminationRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.careerStats.totalElims
  );
  const kpmRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.careerStats.kpm
  );
  const mvpRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.mvpWeighted
  );
  const contribRanks = assignCompetitionRanks(
    draftsWithRatings,
    (d) => d.teamContributionPct
  );

  const tourCaptainIds = new Set(
    snapshot.tournamentTeams
      .filter((tt) => tt.tournamentId === tournamentId && tt.captainPlayerId)
      .map((tt) => tt.captainPlayerId as string)
  );

  return draftsWithRatings
    .map((d) => {
      const isCaptainInTournament = tourCaptainIds.has(d.player.id);
      const lotStatus: AuctionPlayerProfile['lotStatus'] = isCaptainInTournament
        ? null
        : d.curLot
        ? d.curLot.status
        : 'AVAILABLE';
      const winningTeam = d.curLot?.winningTeamId
        ? snapshot.teams.find((t) => t.id === d.curLot!.winningTeamId) ?? null
        : null;
      const purchasedByCaptain = d.curLot?.purchasedByCaptainId
        ? snapshot.players.find((p) => p.id === d.curLot!.purchasedByCaptainId) ?? null
        : null;

      return {
        player: d.player,
        previousTeam: d.previousTeam,
        lot: d.curLot,
        isCaptainInTournament,
        lotStatus,
        winningTeam,
        purchasedByCaptain,
        finalSoldPriceInr: d.curLot?.purchasePriceInr ?? null,
        careerStats: d.careerStats,
        season1Stats: d.season1Stats,
        currentTournamentStats: d.currentTournamentStats,
        ratings: d.ratings,
        rankings: {
          overallCareerRank: overallCareerRanks.get(d) ?? 10,
          season1OverallRank: season1OverallRanks.get(d) ?? 10,
          eliminationRank: eliminationRanks.get(d) ?? 10,
          kpmRank: kpmRanks.get(d) ?? 10,
          mvpRank: mvpRanks.get(d) ?? 10,
          teamContributionRank: contribRanks.get(d) ?? null,
          teamContributionPct: d.teamContributionPct,
        },
        valuation: {
          season1OrigBaseInr: d.season1OrigBaseInr,
          season1FinalMarketInr: d.season1FinalMarketInr,
          season2OpeningBaseInr: d.season2OpeningBaseInr,
          compressionMedianInr: d.compressionMedianInr,
          formulaVersion: d.formulaVersion,
          deltaS2VsS1MarketInr: d.deltaS2VsS1MarketInr,
          deltaS2VsS1MarketPct: d.deltaS2VsS1MarketPct,
          priceChangeFromS1BaseInr: d.priceChangeFromS1BaseInr,
          priceChangeFromS1BasePct: d.priceChangeFromS1BasePct,
          valuationScore: d.valuationScore,
          historicalAuctionPaidInr: d.historicalAuctionPaidInr,
          historicalAuctionMethod: d.historicalAuctionMethod,
          trend:
            d.priceChangeFromS1BaseInr > 0
              ? 'RISING'
              : d.priceChangeFromS1BaseInr < 0
                ? 'FALLING'
                : 'STABLE',
        },
      } satisfies AuctionPlayerProfile;
    })
    .sort((a, b) => a.rankings.overallCareerRank - b.rankings.overallCareerRank);
}
