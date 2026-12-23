import type {
  AuctionLotRecord,
  CanonicalFinancialSummary,
  CanonicalTournamentComputed,
  CaptainHistoryRecord,
  LeaguePlayer,
  LeagueSnapshot,
  PlayerValuationRecord,
  PlayerValueAnalyticsItem,
  TeamValueAnalyticsItem,
  TournamentLeaderboardRow,
  TournamentRosterRecord,
} from '../types/league';

export interface CentralPlayerProfileData {
  player: LeaguePlayer;
  totalTournaments: number;
  totalMatchesPlayed: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  avgRating: number | null;
  totalMvps: number;
  rosters: (TournamentRosterRecord & { tournamentName: string; season: string; teamName: string })[];
  auctions: (AuctionLotRecord & { tournamentName: string; teamName: string | null })[];
  captaincies: (CaptainHistoryRecord & { tournamentName: string; teamName: string })[];
  valuations: (PlayerValuationRecord & { tournamentName: string })[];
  matchPerformances: {
    tournamentId: string;
    tournamentName: string;
    matchNumber: number;
    status: string;
    winnerTeamId: string | null;
    teamId: string;
    eliminations: number | null;
    damageDealt: number | null;
    damageTaken: number | null;
    timesEliminated: number | null;
    matchRating: number | null;
    isMvp: boolean;
  }[];
}

export function formatCroresShort(inr: number | null | undefined): string {
  if (inr === null || inr === undefined) return 'N/A';
  const cr = inr / 10_000_000;
  return Number.isInteger(cr) ? `₹${cr} Cr` : `₹${cr.toFixed(2).replace(/\.00$/, '')} Cr`;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function formatTournamentDate(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr === 'TBD') return 'TBD';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return dateStr;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthName = MONTH_NAMES[monthIdx];
  if (!monthName) return dateStr;
  return `${day} ${monthName} ${year}`;
}

export function computePlayerValueAnalytics(
  snapshot: LeagueSnapshot,
  tournamentId: string
): PlayerValueAnalyticsItem[] {
  const rosters = snapshot.rosters.filter((r) => r.tournamentId === tournamentId);
  const completedMatches = snapshot.matches.filter(
    (m) => m.tournamentId === tournamentId && m.status === 'COMPLETED' && m.published
  );
  const lots = snapshot.auctionLots.filter((l) => l.tournamentId === tournamentId && l.status === 'SOLD');
  const teamById = new Map(snapshot.teams.map((t) => [t.id, t]));

  const sortedTournaments = [...snapshot.tournaments].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
  const currentTourIdx = sortedTournaments.findIndex((t) => t.id === tournamentId);
  const priorTourIds =
    currentTourIdx > 0
      ? sortedTournaments.slice(0, currentTourIdx).map((t) => t.id)
      : [];

  return snapshot.players.map((player) => {
    const roster = rosters.find((r) => r.playerId === player.id) ?? null;
    const lot = lots.find((l) => l.playerId === player.id) ?? null;

    let previousTournamentBasePriceInr: number | null = null;
    for (let i = priorTourIds.length - 1; i >= 0; i--) {
      const prevTourId = priorTourIds[i];
      const prevTour = snapshot.tournaments.find((t) => t.id === prevTourId);
      if (prevTour?.status === 'UPCOMING') continue;
      const prevRoster = snapshot.rosters.find(
        (r) => r.tournamentId === prevTourId && r.playerId === player.id
      );
      const prevLot = snapshot.auctionLots.find(
        (l) => l.tournamentId === prevTourId && l.playerId === player.id
      );
      const prevBase = prevRoster?.auctionBasePriceInr ?? prevLot?.basePriceInr ?? null;
      if (prevBase !== null && prevBase > 0) {
        previousTournamentBasePriceInr = prevBase;
        break;
      }
    }

    const perfs = completedMatches
      .map((m) => ({
        match: m,
        perf: m.performances.find((p) => p.playerId === player.id) ?? null,
      }))
      .filter((x) => x.perf !== null);

    const elims = perfs
      .map((x) => x.perf!.eliminations)
      .filter((v): v is number => v !== null);
    const dmgs = perfs
      .map((x) => x.perf!.damageDealt)
      .filter((v): v is number => v !== null);
    const ratings = perfs
      .map((x) => x.perf!.matchRating)
      .filter((v): v is number => v !== null);
    const mvps = completedMatches.filter((m) => m.mvpPlayerIds.includes(player.id)).length;

    const actualPurchasePriceInr =
      roster?.role === 'DRAFTED'
        ? roster.purchasePriceInr
        : lot?.purchasePriceInr ?? null;

    const auctionBasePriceInr =
      roster?.auctionBasePriceInr ?? lot?.basePriceInr ?? player.initialBasePriceInr;

    const playerTourVals = snapshot.valuations.filter(
      (v) => v.playerId === player.id && v.tournamentId === tournamentId
    );
    const pendingValuationCount = playerTourVals.filter((v) => v.status === 'PENDING').length;
    const holdValuationCount = playerTourVals.filter((v) => v.status === 'HOLD').length;
    const latestApproved = playerTourVals.find((v) => v.status === 'APPROVED');
    const latestAny = playerTourVals[0];

    const tournamentObj = snapshot.tournaments.find((t) => t.id === tournamentId);
    const tournamentMarketValueInr =
      latestApproved
        ? latestApproved.finalBasePriceInr ?? latestApproved.suggestedBasePriceInr
        : actualPurchasePriceInr !== null && actualPurchasePriceInr > 0
          ? actualPurchasePriceInr
          : tournamentObj?.status === 'UPCOMING'
            ? roster?.auctionBasePriceInr ?? lot?.basePriceInr ?? player.currentBasePriceInr
            : tournamentId === 'tour_spl_s1' && player.season1FinalMarketInr
              ? player.season1FinalMarketInr
              : player.currentBasePriceInr;

    const valuationDeltaInr =
      actualPurchasePriceInr !== null
        ? tournamentMarketValueInr - actualPurchasePriceInr
        : null;
    const valuationDeltaPct =
      actualPurchasePriceInr !== null && actualPurchasePriceInr > 0 && valuationDeltaInr !== null
        ? Number(((valuationDeltaInr / actualPurchasePriceInr) * 100).toFixed(1))
        : null;

    const marketDeltaFromInitialInr = tournamentMarketValueInr - auctionBasePriceInr;
    const marketDeltaFromInitialPct =
      auctionBasePriceInr > 0
        ? Number(((marketDeltaFromInitialInr / auctionBasePriceInr) * 100).toFixed(1))
        : 0;

    const anchorForTrend =
      latestApproved?.oldBasePriceInr ??
      actualPurchasePriceInr ??
      auctionBasePriceInr;
    const trendDirection =
      latestApproved?.trendDirection ??
      (anchorForTrend > 0 && tournamentMarketValueInr > anchorForTrend
        ? 'RISING'
        : anchorForTrend > 0 && tournamentMarketValueInr < anchorForTrend
          ? 'FALLING'
          : 'STABLE');
    const performanceScore =
      latestApproved?.breakdown?.performanceScore ??
      latestAny?.breakdown?.performanceScore ??
      (latestAny ? Math.round(latestAny.performanceIndex * 100) : null);

    return {
      player: {
        ...player,
        currentBasePriceInr: tournamentMarketValueInr,
      },
      tournamentId,
      teamId: roster?.teamId ?? null,
      teamName: roster ? teamById.get(roster.teamId)?.name ?? null : null,
      role: roster?.role ?? null,
      previousTournamentBasePriceInr,
      auctionBasePriceInr,
      actualPurchasePriceInr,
      currentBasePriceInr: tournamentMarketValueInr,
      matchesPlayed: perfs.length,
      totalEliminations: elims.length > 0 ? elims.reduce((a, b) => a + b, 0) : null,
      totalDamageDealt: dmgs.length > 0 ? dmgs.reduce((a, b) => a + b, 0) : null,
      avgRating:
        ratings.length > 0
          ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
          : null,
      mvpCount: mvps,
      valuationDeltaInr,
      valuationDeltaPct,
      marketDeltaFromInitialInr,
      marketDeltaFromInitialPct,
      trendDirection,
      performanceScore,
      pendingValuationCount,
      holdValuationCount,
    };
  });
}

export function computeTeamValueAnalytics(
  snapshot: LeagueSnapshot,
  tournamentId: string
): TeamValueAnalyticsItem[] {
  const tts = snapshot.tournamentTeams.filter((tt) => tt.tournamentId === tournamentId);
  const completedMatches = snapshot.matches.filter(
    (m) => m.tournamentId === tournamentId && m.status === 'COMPLETED' && m.published
  );
  const playerAnalytics = computePlayerValueAnalytics(snapshot, tournamentId);

  return tts.map((tt) => {
    const team = snapshot.teams.find((t) => t.id === tt.teamId)!;
    const captain = snapshot.players.find((p) => p.id === tt.captainPlayerId) ?? null;
    const squadRows = snapshot.rosters.filter(
      (r) => r.tournamentId === tournamentId && r.teamId === tt.teamId
    );
    const draftedRows = squadRows.filter((r) => r.role === 'DRAFTED');

    // Combined current market valuation of drafted players (matching money spent on drafted players)
    const draftedValuation = draftedRows.reduce((acc, r) => {
      const pa = playerAnalytics.find((x) => x.player.id === r.playerId);
      return acc + (pa?.currentBasePriceInr ?? r.auctionBasePriceInr);
    }, 0);

    const squadValueDeltaInr = draftedValuation - tt.spentInr;
    const squadValueDeltaPct =
      tt.spentInr > 0
        ? Number(((squadValueDeltaInr / tt.spentInr) * 100).toFixed(1))
        : null;

    const wins = completedMatches.filter((m) => m.winnerTeamId === tt.teamId).length;
    const losses = completedMatches.filter(
      (m) =>
        (m.teamAId === tt.teamId || m.teamBId === tt.teamId) &&
        m.winnerTeamId !== null &&
        m.winnerTeamId !== tt.teamId
    ).length;

    const teamPerfs = completedMatches.flatMap((m) =>
      m.performances.filter((p) => p.teamId === tt.teamId)
    );
    const elims = teamPerfs
      .map((p) => p.eliminations)
      .filter((v): v is number => v !== null);
    const dmgs = teamPerfs
      .map((p) => p.damageDealt)
      .filter((v): v is number => v !== null);
    const ratings = teamPerfs
      .map((p) => p.matchRating)
      .filter((v): v is number => v !== null);

    // Count Match MVPs credited to players performing for this team (fallback to roster affiliation)
    let mvpCount = 0;
    for (const m of completedMatches) {
      for (const mvpPid of m.mvpPlayerIds) {
        const perfTeam = m.performances.find((p) => p.playerId === mvpPid)?.teamId;
        const rosterTeam = playerAnalytics.find((pa) => pa.player.id === mvpPid)?.teamId;
        if ((perfTeam ?? rosterTeam) === tt.teamId) {
          mvpCount++;
        }
      }
    }

    return {
      team,
      tournamentTeam: tt,
      captain,
      draftedCount: draftedRows.length,
      auctionBudgetInr: tt.budgetInr,
      totalSpentInr: tt.spentInr,
      remainingBudgetInr: Math.max(0, tt.budgetInr - tt.spentInr),
      combinedCurrentValuationInr: draftedValuation,
      squadValueDeltaInr,
      squadValueDeltaPct,
      wins,
      losses,
      totalEliminations: elims.length > 0 ? elims.reduce((a, b) => a + b, 0) : null,
      totalDamageDealt: dmgs.length > 0 ? dmgs.reduce((a, b) => a + b, 0) : null,
      avgRating:
        ratings.length > 0
          ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
          : null,
      mvpCount,
    };
  });
}

export function computeCentralPlayerProfile(
  snapshot: LeagueSnapshot,
  playerId: string
): CentralPlayerProfileData | null {
  const player = snapshot.players.find((p) => p.id === playerId);
  if (!player) return null;

  const tourById = new Map(snapshot.tournaments.map((t) => [t.id, t]));
  const teamById = new Map(snapshot.teams.map((t) => [t.id, t]));

  const rosters = snapshot.rosters
    .filter((r) => r.playerId === playerId)
    .map((r) => {
      const t = tourById.get(r.tournamentId);
      const team = teamById.get(r.teamId);
      return {
        ...r,
        tournamentName: t?.name ?? r.tournamentId,
        season: t?.season ?? '',
        teamName: team?.name ?? r.teamId,
      };
    });

  const auctions = snapshot.auctionLots
    .filter((l) => l.playerId === playerId)
    .map((l) => ({
      ...l,
      tournamentName: tourById.get(l.tournamentId)?.name ?? l.tournamentId,
      teamName: l.winningTeamId ? teamById.get(l.winningTeamId)?.name ?? l.winningTeamId : null,
    }));

  const captaincies = snapshot.captainHistory
    .filter((c) => c.playerId === playerId)
    .map((c) => ({
      ...c,
      tournamentName: tourById.get(c.tournamentId)?.name ?? c.tournamentId,
      teamName: teamById.get(c.teamId)?.name ?? c.teamId,
    }));

  const valuations = snapshot.valuations
    .filter((v) => v.playerId === playerId)
    .map((v) => ({
      ...v,
      tournamentName: tourById.get(v.tournamentId)?.name ?? v.tournamentId,
    }));

  const matchPerformances: CentralPlayerProfileData['matchPerformances'] = [];
  for (const m of snapshot.matches) {
    if (m.status !== 'COMPLETED' || !m.published) continue;
    const perf = m.performances.find((p) => p.playerId === playerId);
    if (!perf) continue;
    matchPerformances.push({
      tournamentId: m.tournamentId,
      tournamentName: tourById.get(m.tournamentId)?.name ?? m.tournamentId,
      matchNumber: m.matchNumber,
      status: m.status,
      winnerTeamId: m.winnerTeamId,
      teamId: perf.teamId,
      eliminations: perf.eliminations,
      damageDealt: perf.damageDealt,
      damageTaken: perf.damageTaken,
      timesEliminated: perf.timesEliminated,
      matchRating: perf.matchRating,
      isMvp: m.mvpPlayerIds.includes(playerId),
    });
  }

  const elims = matchPerformances
    .map((p) => p.eliminations)
    .filter((v): v is number => v !== null);
  const dmgs = matchPerformances
    .map((p) => p.damageDealt)
    .filter((v): v is number => v !== null);
  const ratings = matchPerformances
    .map((p) => p.matchRating)
    .filter((v): v is number => v !== null);

  return {
    player,
    totalTournaments: new Set(rosters.map((r) => r.tournamentId)).size,
    totalMatchesPlayed: matchPerformances.length,
    totalEliminations: elims.length > 0 ? elims.reduce((a, b) => a + b, 0) : null,
    totalDamageDealt: dmgs.length > 0 ? dmgs.reduce((a, b) => a + b, 0) : null,
    avgRating:
      ratings.length > 0
        ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
        : null,
    totalMvps: matchPerformances.filter((p) => p.isMvp).length,
    rosters,
    auctions,
    captaincies,
    valuations,
    matchPerformances,
  };
}

export function computeTournamentLeaderboard(
  snapshot: LeagueSnapshot,
  tournamentId: string | 'ALL',
  sortBy: 'eliminations' | 'damage' | 'avgRating' | 'mvps' = 'eliminations',
  teamFilter: 'ALL' | string = 'ALL'
) {
  const matches = snapshot.matches.filter(
    (m) =>
      (tournamentId === 'ALL' || m.tournamentId === tournamentId) &&
      m.status === 'COMPLETED' &&
      m.published
  );

  const rosters =
    tournamentId === 'ALL'
      ? snapshot.rosters
      : snapshot.rosters.filter((r) => r.tournamentId === tournamentId);
  const tourLots =
    tournamentId === 'ALL'
      ? snapshot.auctionLots
      : snapshot.auctionLots.filter((l) => l.tournamentId === tournamentId);
  const tourVals =
    tournamentId === 'ALL'
      ? snapshot.valuations
      : snapshot.valuations.filter((v) => v.tournamentId === tournamentId);

  const rows = snapshot.players
    .map((player) => {
      const playerPerfs = matches.flatMap((m) =>
        m.performances
          .filter((p) => p.playerId === player.id)
          .map((p) => ({ m, p }))
      );

      const elims = playerPerfs.map((x) => x.p.eliminations).filter((v): v is number => v !== null);
      const dmgs = playerPerfs.map((x) => x.p.damageDealt).filter((v): v is number => v !== null);
      const ratings = playerPerfs.map((x) => x.p.matchRating).filter((v): v is number => v !== null);
      const mvps = matches.filter((m) => m.mvpPlayerIds.includes(player.id)).length;

      const latestPerfTeam = playerPerfs[playerPerfs.length - 1]?.p.teamId;
      const playerRosters = rosters.filter((r) => r.playerId === player.id);
      const roster = playerRosters[playerRosters.length - 1] ?? null;
      const soldLot =
        tourLots.find((l) => l.playerId === player.id && l.status === 'SOLD') ??
        tourLots.find((l) => l.playerId === player.id) ??
        null;
      const latestApprovedVal = tourVals.find(
        (v) => v.playerId === player.id && v.status === 'APPROVED'
      );

      const teamId = roster?.teamId ?? latestPerfTeam ?? null;
      const teamName = teamId
        ? snapshot.teams.find((t) => t.id === teamId)?.shortName ?? teamId
        : 'Free Agent';

      const basePriceInr =
        roster?.auctionBasePriceInr ?? soldLot?.basePriceInr ?? player.initialBasePriceInr;
      const auctionPriceInr =
        roster?.role === 'DRAFTED' && roster.purchasePriceInr > 0
          ? roster.purchasePriceInr
          : soldLot?.status === 'SOLD' && soldLot.purchasePriceInr && soldLot.purchasePriceInr > 0
            ? soldLot.purchasePriceInr
            : null;
      const currentMarketInr =
        tournamentId === 'tour_spl_s1'
          ? latestApprovedVal?.finalBasePriceInr ??
            latestApprovedVal?.suggestedBasePriceInr ??
            player.season1FinalMarketInr ??
            player.currentBasePriceInr
          : tournamentId === 'tour_spl_s2'
            ? soldLot?.basePriceInr ?? player.currentBasePriceInr
            : player.currentBasePriceInr;
      const anchorInr =
        latestApprovedVal?.oldBasePriceInr ?? auctionPriceInr ?? basePriceInr;
      const marketDeltaPct =
        latestApprovedVal?.changePct ??
        (anchorInr > 0
          ? Number((((currentMarketInr - anchorInr) / anchorInr) * 100).toFixed(2))
          : 0);

      return {
        rank: 0,
        player,
        teamId,
        teamName,
        role: roster?.role ?? null,
        basePriceInr,
        auctionPriceInr,
        currentMarketInr,
        marketDeltaPct,
        matchesPlayed: playerPerfs.length,
        totalEliminations: elims.length > 0 ? elims.reduce((a, b) => a + b, 0) : null,
        totalDamageDealt: dmgs.length > 0 ? dmgs.reduce((a, b) => a + b, 0) : null,
        avgRating:
          ratings.length > 0
            ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
            : null,
        mvpCount: mvps,
      };
    })
    .filter((r) => (teamFilter === 'ALL' ? true : r.teamId === teamFilter));

  const getMetric = (r: (typeof rows)[number]) => {
    if (sortBy === 'avgRating') return r.avgRating ?? -1;
    if (sortBy === 'damage') return r.totalDamageDealt ?? -1;
    if (sortBy === 'mvps') return r.mvpCount;
    return r.totalEliminations ?? -1;
  };

  rows.sort((a, b) => {
    const diff = getMetric(b) - getMetric(a);
    if (diff !== 0) return diff;
    return (b.totalEliminations ?? -1) - (a.totalEliminations ?? -1);
  });

  let prevVal: number | null = null;
  let currentRank = 0;
  return rows.map((r, idx) => {
    const val = getMetric(r);
    if (prevVal === null || val !== prevVal) {
      currentRank = idx + 1;
      prevVal = val;
    }
    return { ...r, rank: currentRank };
  });
}

export function computeCanonicalFinancialSummary(
  snapshot: LeagueSnapshot,
  tournamentId: string
): CanonicalFinancialSummary {
  const tts = snapshot.tournamentTeams.filter((tt) => tt.tournamentId === tournamentId);
  const lots = snapshot.auctionLots.filter((l) => l.tournamentId === tournamentId);
  const rosters = snapshot.rosters.filter(
    (r) => r.tournamentId === tournamentId && r.role === 'DRAFTED'
  );
  const soldLots = lots.filter((l) => l.status === 'SOLD');
  const startingPoolInr = tts.reduce((s, t) => s + t.budgetInr, 0);
  // Sum confirmed team spend (kept atomic with auction_lots/tournament_teams)
  const totalSpentInr = tts.reduce((s, t) => s + t.spentInr, 0);
  const remainingPoolInr = Math.max(0, startingPoolInr - totalSpentInr);

  const playerById = new Map(snapshot.players.map((p) => [p.id, p]));
  const teamById = new Map(snapshot.teams.map((t) => [t.id, t]));

  const purchasedEntries =
    soldLots.length > 0
      ? soldLots.map((l) => ({
        playerId: l.playerId,
        teamId: l.winningTeamId,
        priceInr: l.purchasePriceInr ?? l.basePriceInr,
        method: l.method || 'NORMAL_SOLD',
        basePriceInr: l.basePriceInr,
      }))
      : rosters.map((r) => ({
        playerId: r.playerId,
        teamId: r.teamId,
        priceInr: r.purchasePriceInr,
        method: 'NORMAL_SOLD',
        basePriceInr: r.auctionBasePriceInr,
      }));

  const soldCount = purchasedEntries.length;
  const averagePurchasePriceInr =
    soldCount > 0
      ? Math.round(purchasedEntries.reduce((s, e) => s + e.priceInr, 0) / soldCount)
      : 0;

  let highestPurchase: CanonicalFinancialSummary['highestPurchase'] = null;
  for (const entry of purchasedEntries) {
    if (!highestPurchase || entry.priceInr > highestPurchase.priceInr) {
      const p = playerById.get(entry.playerId);
      const tm = entry.teamId ? teamById.get(entry.teamId) : null;
      highestPurchase = {
        playerId: entry.playerId,
        playerName: p?.name ?? entry.playerId,
        avatar: p?.avatar ?? '',
        teamId: entry.teamId,
        teamName: tm?.name ?? null,
        priceInr: entry.priceInr,
      };
    }
  }

  let normalSold = 0;
  let autoSold1x = 0;
  let forceBuy2x = 0;
  for (const entry of purchasedEntries) {
    if (entry.method === 'AUTO_SOLD_BASE_PRICE' || entry.method === 'AUTO_SOLD_1X') {
      autoSold1x++;
    } else if (entry.method === 'FORCE_BUY_COIN_FLIP' || entry.method === 'AUTO_ASSIGNED_2X') {
      forceBuy2x++;
    } else {
      normalSold++;
    }
  }

  const isLegacyS1 = tournamentId === 'tour_spl_s1';
  const tierLabels = isLegacyS1
    ? (['ELITE', 'PRO', 'UNDERGODS'] as const)
    : (['ELITE', 'DIAMOND', 'PLATINUM', 'GOLD', 'BRONZE'] as const);
  const tierBreakdown = tierLabels.map((tierLabel) => {
    const lotsInTier = lots.filter((l) => {
      if (isLegacyS1) {
        const legacyTier =
          l.basePriceInr >= 200_000_000
            ? 'ELITE'
            : l.basePriceInr >= 100_000_000
              ? 'PRO'
              : 'UNDERGODS';
        return legacyTier === tierLabel;
      }
      const p = playerById.get(l.playerId);
      const conv = snapshot.season2Conversions?.find(
        (c) => c.tournamentId === tournamentId && c.playerId === l.playerId
      );
      const resolvedTier = conv?.assignedTier ?? p?.tierLabel ?? 'BRONZE';
      return resolvedTier === tierLabel;
    });
    const soldInTier = lotsInTier.filter((l) => l.status === 'SOLD');
    const totalSpendInr = soldInTier.reduce(
      (s, l) => s + (l.purchasePriceInr ?? l.basePriceInr),
      0
    );
    return {
      tierLabel,
      totalCount: lotsInTier.length,
      soldCount: soldInTier.length,
      totalSpendInr,
      avgPriceInr: soldInTier.length > 0 ? Math.round(totalSpendInr / soldInTier.length) : 0,
    };
  });

  return {
    startingPoolInr,
    totalSpentInr,
    remainingPoolInr,
    soldCount,
    totalLots: lots.length,
    averagePurchasePriceInr,
    highestPurchase,
    methodCounts: { normalSold, autoSold1x, forceBuy2x },
    tierBreakdown,
  };
}

export function buildCanonicalTournamentComputed(
  snapshot: LeagueSnapshot,
  tournamentId: string
): CanonicalTournamentComputed {
  const players = computePlayerValueAnalytics(snapshot, tournamentId);
  const teams = computeTeamValueAnalytics(snapshot, tournamentId);
  const leaderboard = computeTournamentLeaderboard(snapshot, tournamentId, 'eliminations', 'ALL');
  const financialSummary = computeCanonicalFinancialSummary(snapshot, tournamentId);

  const tourMatches = snapshot.matches.filter((m) => m.tournamentId === tournamentId);
  const completedMatches = tourMatches.filter((m) => m.status === 'COMPLETED' && m.published);
  const postponedMatches = tourMatches.filter((m) => m.status === 'POSTPONED').length;
  const upcomingMatches = tourMatches.filter(
    (m) => m.status === 'UPCOMING' || m.status === 'LIVE'
  ).length;
  const tour = snapshot.tournaments.find((t) => t.id === tournamentId);
  const totalExpected = tour?.totalMatches ?? tourMatches.length;

  const teamA = teams[0] ?? null;
  const teamB = teams[1] ?? null;
  const totalEliminations = completedMatches.reduce(
    (sum, m) => sum + m.performances.reduce((s, p) => s + (p.eliminations ?? 0), 0),
    0
  );
  const dmgVals = completedMatches
    .flatMap((m) => m.performances.map((p) => p.damageDealt))
    .filter((v): v is number => v !== null);

  return {
    tournamentId,
    seriesScore: {
      teamAId: teamA?.team.id ?? null,
      teamBId: teamB?.team.id ?? null,
      teamAWins: teamA?.wins ?? 0,
      teamBWins: teamB?.wins ?? 0,
      completedMatches: completedMatches.length,
      postponedMatches,
      upcomingMatches,
      remainingMatches:
        tour?.status === 'COMPLETED' || tour?.championTeamId
          ? 0
          : Math.max(0, totalExpected - completedMatches.length),
      totalEliminations,
      totalDamageDealt: dmgVals.length > 0 ? dmgVals.reduce((a, b) => a + b, 0) : null,
    },
    financialSummary,
    teams,
    players,
    leaderboard,
  };
}

export function getCanonicalTournamentComputed(
  snapshot: LeagueSnapshot,
  tournamentId: string
): CanonicalTournamentComputed {
  return snapshot.computedByTournament?.[tournamentId] ?? buildCanonicalTournamentComputed(snapshot, tournamentId);
}

export function exportMarketAndRoiCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const playerAnalytics = computePlayerValueAnalytics(snapshot, tournamentId);
  const headers = [
    'Player',
    'IGN',
    'Team',
    'Role',
    'Auction Base Price (INR)',
    'Actual Purchase Price (INR)',
    'Current Base Price (INR)',
    'Value Delta (INR)',
    'Value Delta (%)',
    'Matches',
    'Total Elims',
    'Total Damage',
    'Avg Rating',
    'MVPs',
  ];
  const rows = playerAnalytics.map((item) => [
    item.player.name,
    item.player.ign,
    item.teamName ?? 'Unassigned',
    item.role ?? 'N/A',
    item.auctionBasePriceInr ?? 'N/A',
    item.actualPurchasePriceInr ?? 'N/A',
    item.currentBasePriceInr,
    item.valuationDeltaInr ?? 'N/A',
    item.valuationDeltaPct !== null ? `${item.valuationDeltaPct}%` : 'N/A',
    item.matchesPlayed,
    item.totalEliminations ?? 'N/A',
    item.totalDamageDealt ?? 'N/A',
    item.avgRating ?? 'PENDING',
    item.mvpCount,
  ]);
  return [headers, ...rows].map((r) => r.join(',')).join('\n');
}

function csvEscape(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A';
  const s = String(val);
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export function exportAuctionTransactionsCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const lots = snapshot.auctionLots.filter((l) => l.tournamentId === tournamentId);
  const headers = ['Tournament ID', 'Auction ID', 'Player', 'IGN', 'Status', 'Winning Team', 'Purchased By Captain', 'Base Price at Auction (INR)', 'Purchase Price (INR)', 'Method', 'Timestamp'];
  const rows = lots.map((l) => {
    const p = snapshot.players.find((x) => x.id === l.playerId);
    const tm = snapshot.teams.find((t) => t.id === l.winningTeamId);
    const cap = snapshot.players.find((x) => x.id === l.purchasedByCaptainId);
    return [l.tournamentId, l.auctionId, p?.name ?? l.playerId, p?.ign ?? '', l.status, tm?.name ?? 'N/A', cap?.name ?? 'N/A', l.basePriceInr, l.purchasePriceInr ?? 'N/A', l.method ?? '', l.updatedAt];
  });
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportRostersCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const rows = snapshot.rosters.filter((r) => r.tournamentId === tournamentId);
  const headers = ['Tournament ID', 'Team', 'Player', 'IGN', 'Role', 'Base Price at Auction (INR)', 'Actual Purchase Price (INR)', 'Current Market Base (INR)', 'Acquired At'];
  const mapped = rows.map((r) => {
    const p = snapshot.players.find((x) => x.id === r.playerId);
    const tm = snapshot.teams.find((t) => t.id === r.teamId);
    return [r.tournamentId, tm?.name ?? r.teamId, p?.name ?? r.playerId, p?.ign ?? '', r.role, r.auctionBasePriceInr, r.purchasePriceInr, p?.currentBasePriceInr ?? 'N/A', r.acquiredAt];
  });
  return [headers, ...mapped].map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportMatchScorecardsCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const matches = snapshot.matches.filter((m) => m.tournamentId === tournamentId);
  const headers = ['Match #', 'Format', 'Status', 'Scheduled', 'Winner', 'MVPs', 'Player', 'Team', 'Eliminations', 'Damage Dealt', 'Times Eliminated', 'Damage Taken', 'Assists', 'Rating /10', 'Recorded At'];
  const rows: (string | number | null)[][] = [];
  for (const m of matches) {
    const winner = snapshot.teams.find((t) => t.id === m.winnerTeamId)?.name ?? 'N/A';
    const mvps = m.mvpPlayerIds.map((id) => snapshot.players.find((p) => p.id === id)?.name ?? id).join(' / ') || 'N/A';
    if (m.performances.length === 0) {
      rows.push([m.matchNumber, m.format, m.status, m.scheduledAt, winner, mvps, 'N/A', 'N/A', null, null, null, null, null, null, 'N/A']);
    } else {
      for (const perf of m.performances) {
        const pl = snapshot.players.find((p) => p.id === perf.playerId);
        const tm = snapshot.teams.find((t) => t.id === perf.teamId);
        rows.push([m.matchNumber, m.format, m.status, m.scheduledAt, winner, mvps, pl?.name ?? perf.playerId, tm?.name ?? perf.teamId, perf.eliminations, perf.damageDealt, perf.timesEliminated, perf.damageTaken, perf.assists, perf.matchRating ?? 'PENDING', perf.recordedAt]);
      }
    }
  }
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportValuationHistoryCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const vals = snapshot.valuations.filter((v) => v.tournamentId === tournamentId);
  const headers = ['Player', 'IGN', 'Tournament ID', 'Match ID', 'Old Base (INR)', 'Suggested Base (INR)', 'Final Approved Base (INR)', 'Change %', 'Perf Index', 'Status', 'Reason', 'Reviewed By', 'Created At'];
  const rows = vals.map((v) => {
    const p = snapshot.players.find((x) => x.id === v.playerId);
    return [p?.name ?? v.playerId, p?.ign ?? '', v.tournamentId, v.matchId ?? 'N/A', v.oldBasePriceInr, v.suggestedBasePriceInr, v.finalBasePriceInr ?? 'N/A', `${v.changePct}%`, v.performanceIndex, v.status, v.reason, v.reviewedBy ?? 'N/A', v.createdAt];
  });
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportTeamInvestmentCSV(snapshot: LeagueSnapshot, tournamentId: string): string {
  const teams = computeTeamValueAnalytics(snapshot, tournamentId);
  const headers = ['Team', 'Captain', 'Drafted Count', 'Auction Budget (INR)', 'Total Spent (INR)', 'Remaining Purse (INR)', 'Combined Current Squad Valuation (INR)', 'Squad Value Gain/Loss (INR)', 'Delta %', 'Wins', 'Losses', 'Total Elims', 'Total Damage', 'Avg Rating', 'MVPs'];
  const rows = teams.map((t) => [
    t.team.name,
    t.captain?.name ?? 'TBD',
    t.draftedCount,
    t.auctionBudgetInr,
    t.totalSpentInr,
    t.remainingBudgetInr,
    t.combinedCurrentValuationInr,
    t.squadValueDeltaInr,
    t.squadValueDeltaPct !== null ? `${t.squadValueDeltaPct}%` : 'N/A',
    t.wins,
    t.losses,
    t.totalEliminations,
    t.totalDamageDealt,
    t.avgRating ?? 'PENDING',
    t.mvpCount,
  ]);
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportTournamentSummaryCSV(snapshot: LeagueSnapshot): string {
  const headers = ['Tournament ID', 'Season', 'Name', 'Game', 'Format', 'Status', 'Published', 'Start Date', 'End Date', 'Champion'];
  const rows = snapshot.tournaments.map((t) => [
    t.id,
    t.season,
    t.name,
    t.game,
    t.format,
    t.status,
    t.published ? 'YES' : 'NO',
    t.startDate,
    t.endDate,
    snapshot.teams.find((tm) => tm.id === t.championTeamId)?.name ?? 'TBD',
  ]);
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}
