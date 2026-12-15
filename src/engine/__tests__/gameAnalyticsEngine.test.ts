import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialGameAnalyticsState,
  normalizeGameAnalyticsState,
  OFFICIAL_PLAYERS,
} from '../../data/gameAnalyticsSeed';
import {
  classifyRating,
  clearMatchData,
  clearRatingOverride,
  computeAdvancedAnalytics,
  computeLeaderboard,
  computeMatchRatings,
  computeMatchSummaries,
  computePlayerStats,
  computeSeriesOverview,
  computeTeamComparison,
  exportLeaderboardCSV,
  exportMatchesCSV,
  exportPlayerStatsCSV,
  exportTeamAnalyticsCSV,
  saveMatchResult,
  setMatchStatus,
  setRatingOverride,
  updatePlayerProfile,
  updateRatingConfig,
} from '../gameAnalyticsEngine';
import type { PlayerMatchStats } from '../../types/gameAnalytics';

test('1-2: Official roster IGNs, Match 1 & Match 2 stats, and Harsh Match 2 MVP are exact', () => {
  const state = createInitialGameAnalyticsState();
  assert.equal(state.players.length, 10);
  assert.equal(state.matches.length, 7);

  // Exact IGN verification
  assert.equal(state.players.find((p) => p.name === 'Vansh')?.ign, 'OG VANSH');
  assert.equal(state.players.find((p) => p.name === 'Prashanth')?.ign, 'Daddy Prashu');
  assert.equal(state.players.find((p) => p.name === 'Sreekar')?.ign, 'Shadryx Playz');
  assert.equal(state.players.find((p) => p.name === 'Arpit')?.ign, 'TAxUNB10');
  assert.equal(state.players.find((p) => p.name === 'Sai')?.ign, 'TAxKaBooM');
  assert.equal(state.players.find((p) => p.name === 'Ajay')?.ign, 'TAxAjuu');
  assert.equal(state.players.find((p) => p.name === 'Ankur')?.ign, 'TAxAnKuR');
  assert.equal(state.players.find((p) => p.name === 'Manish')?.ign, 'Daddy Manish');
  assert.equal(state.players.find((p) => p.name === 'Harsh')?.ign, 'CoolharshOP');
  assert.equal(state.players.find((p) => p.name === 'Deepak')?.ign, 'TAxDeepxMETA');

  const summaries = computeMatchSummaries(state);
  const m1 = summaries[0];
  assert.equal(m1.match.status, 'COMPLETED');
  assert.equal(m1.match.winnerId, 'ace');
  assert.equal(m1.aceEliminations, 54);
  assert.equal(m1.intrepidEliminations, 52);
  assert.equal(m1.aceDamageDealt, 13625);
  assert.equal(m1.intrepidDamageDealt, 13283);
  assert.equal(m1.mvpPlayers[0]?.name, 'Sreekar');

  const m2 = summaries[1];
  assert.equal(m2.match.status, 'COMPLETED');
  assert.equal(m2.match.winnerId, 'intrepid');
  assert.equal(m2.aceEliminations, 49);
  assert.equal(m2.intrepidEliminations, 57);
  assert.equal(m2.aceDamageDealt, null);
  assert.equal(m2.intrepidDamageDealt, null);
  assert.equal(m2.totalDamageDealt, null);
  assert.equal(m2.hasCompleteDamage, false);
  // Corrected Match 2 MVP
  assert.deepEqual(
    m2.mvpPlayers.map((p) => p.id),
    ['player_harsh']
  );
  assert.equal(m2.mvpPlayers[0]?.name, 'Harsh');
});

test('3-4: Series score displays 4-1 Championship, Match 5 COMPLETED (Team Ace Champions), Matches 6-7 NOT_PLAYED, and Sreekar/Harsh/Sai lead MVPs', () => {
  const state = createInitialGameAnalyticsState();
  const overview = computeSeriesOverview(state);

  assert.equal(overview.aceWins, 4);
  assert.equal(overview.intrepidWins, 1);
  assert.equal(overview.completedMatches, 5);
  assert.equal(overview.postponedMatches, 0);
  assert.equal(overview.upcomingMatches, 0);
  assert.equal(overview.notPlayedMatches, 2);
  assert.equal(overview.remainingMatches, 0);
  assert.equal(overview.championTeamId, 'ace');
  assert.equal(overview.totalEliminations, 467);
  assert.equal(overview.aceTotalEliminations, 244);
  assert.equal(overview.intrepidTotalEliminations, 223);

  const mvpIds = new Set(overview.mvpLeaders.map((p) => p.player.id));
  assert.equal(mvpIds.has('player_sreekar'), true);
  assert.equal(mvpIds.has('player_harsh'), true);
  assert.equal(mvpIds.has('player_sai'), true);

  const m5 = state.matches.find((m) => m.matchNumber === 5);
  assert.equal(m5?.status, 'COMPLETED');
  assert.equal(m5?.winnerId, 'ace');
  assert.deepEqual(m5?.mvpPlayerIds, ['player_sai']);

  const m6 = state.matches.find((m) => m.matchNumber === 6);
  const m7 = state.matches.find((m) => m.matchNumber === 7);
  assert.equal(m6?.status, 'NOT_PLAYED');
  assert.equal(m7?.status, 'NOT_PLAYED');
});

test('5-8: Leaderboard across 5 completed matches reflects exact totals and MVPs without counting M6-M7', () => {
  const state = createInitialGameAnalyticsState();
  const leaderboard = computeLeaderboard(state, { scope: 'overall', sortBy: 'eliminations' });
  const teams = computeTeamComparison(state);

  assert.equal(leaderboard.length, 10);
  assert.equal(teams.ace.totalEliminations, 244);
  assert.equal(teams.intrepid.totalEliminations, 223);
  assert.equal(teams.ace.mvpCount, 4);
  assert.equal(teams.intrepid.mvpCount, 1);

  const expected: Array<[number, string, number, number]> = [
    [1, 'Sreekar', 75, 3],
    [2, 'Vansh', 63, 0],
    [3, 'Harsh', 59, 1],
    [4, 'Ankur', 58, 0],
    [5, 'Sai', 45, 1],
    [6, 'Deepak', 40, 0],
    [7, 'Manish', 36, 0],
    [8, 'Prashanth', 33, 0],
    [9, 'Ajay', 30, 0],
    [10, 'Arpit', 28, 0],
  ];

  leaderboard.forEach((row, idx) => {
    assert.equal(row.rank, expected[idx][0]);
    assert.equal(row.player.name, expected[idx][1]);
    assert.equal(row.totalEliminations, expected[idx][2]);
    assert.equal(row.mvpCount, expected[idx][3]);
  });

  // Match 2 scoped leaderboard puts Ankur and Harsh tied at #1 (16 elims each)
  const m2Board = computeLeaderboard(state, { scope: 'match_2', sortBy: 'eliminations' });
  assert.equal(m2Board[0].rank, 1);
  assert.equal(m2Board[1].rank, 1);
  assert.equal(m2Board[2].rank, 3);
});

test('9: Performance Rating engine computes normalized 0-10 ratings in M1 and PENDING RATING in M2', () => {
  const state = createInitialGameAnalyticsState();
  const m1Ratings = computeMatchRatings(state, state.matches[0]);
  const m2Ratings = computeMatchRatings(state, state.matches[1]);

  // Match 1 has Elims (30%) + Dmg Dealt (25%) + Survival Efficiency (10%) + Win (5%) = 70% >= 50% -> RATED
  const sreekarM1 = m1Ratings['player_sreekar'];
  assert.equal(sreekarM1.status, 'RATED');
  assert.equal(sreekarM1.activeWeightPct, 70);
  assert.ok(sreekarM1.effectiveScore !== null && sreekarM1.effectiveScore >= 9.0 && sreekarM1.effectiveScore <= 10.0);
  assert.equal(sreekarM1.category, 'Elite');

  // Ensure every M1 rating stays within 0.0 - 10.0
  for (const r of Object.values(m1Ratings)) {
    assert.ok(r.effectiveScore !== null && r.effectiveScore >= 0 && r.effectiveScore <= 10);
  }

  // Match 2 only has Eliminations (30%) + Win (5%) = 35% < 50% -> PENDING RATING
  for (const r of Object.values(m2Ratings)) {
    assert.equal(r.status, 'PENDING');
    assert.equal(r.effectiveScore, null);
    assert.equal(r.category, 'Pending');
  }

  // Player tournament rating uses only rated completed matches (M1, M3 & M4 rated; M2 & M5 pending)
  const stats = computePlayerStats(state);
  const harsh = stats.find((p) => p.player.id === 'player_harsh')!;
  assert.equal(harsh.matchesPlayed, 5);
  assert.equal(harsh.matchesRated, 3);
  assert.equal(harsh.mvpCount, 1);
  const m3Ratings = computeMatchRatings(state, state.matches[2]);
  const m4Ratings = computeMatchRatings(state, state.matches[3]);
  const expectedHarshAvg = Number(
    (
      ((m1Ratings['player_harsh'].effectiveScore ?? 0) +
        (m3Ratings['player_harsh'].effectiveScore ?? 0) +
        (m4Ratings['player_harsh'].effectiveScore ?? 0)) /
      3
    ).toFixed(1)
  );
  assert.equal(harsh.avgRating, expectedHarshAvg);

  assert.equal(classifyRating(9.2), 'Elite');
  assert.equal(classifyRating(8.4), 'Excellent');
  assert.equal(classifyRating(7.3), 'Good');
  assert.equal(classifyRating(6.1), 'Average');
  assert.equal(classifyRating(5.4), 'Needs Improvement');
});

test('10-12: Admin overrides (auditable), rating weight updates, match edits, and Bo9 championship work cleanly', () => {
  const initial = createInitialGameAnalyticsState();

  // Rating override rejects empty reason
  const badOvr = setRatingOverride(initial, {
    matchId: 'match_1',
    playerId: 'player_vansh',
    rating: 9.0,
    reason: ' ',
  });
  assert.equal(badOvr.ok, false);

  // Valid override preserves calculated score and adds audit entry
  const withOvr = setRatingOverride(initial, {
    matchId: 'match_1',
    playerId: 'player_vansh',
    rating: 9.1,
    reason: 'Key late-circle clutches adjusted by panel review',
  });
  assert.equal(withOvr.ok, true);
  const m1WithOvr = computeMatchRatings(withOvr.state, withOvr.state.matches[0]);
  assert.equal(m1WithOvr['player_vansh'].isOverridden, true);
  assert.equal(m1WithOvr['player_vansh'].effectiveScore, 9.1);
  assert.ok(m1WithOvr['player_vansh'].calculatedScore !== 9.1);
  assert.equal(withOvr.state.auditLogs[0]?.action, 'RATING_OVERRIDE_SET');

  // Clear override restores calculated rating
  const clearedOvr = clearRatingOverride(withOvr.state, 'match_1', 'player_vansh');
  assert.equal(clearedOvr.ok, true);
  assert.equal(
    computeMatchRatings(clearedOvr.state, clearedOvr.state.matches[0])['player_vansh'].isOverridden,
    false
  );

  // Updating rating weights increments algorithm version and recalculates
  const withConfig = updateRatingConfig(initial, {
    weights: {
      eliminations: 40,
      damageDealt: 25,
      survivalPlacement: 10,
      assistsContribution: 10,
      survivalEfficiency: 10,
      matchWin: 5,
    },
    minDataWeightPct: 50,
    note: 'Higher elim emphasis test',
  });
  assert.equal(withConfig.ok, true);
  assert.equal(withConfig.state.ratingConfig.algorithmVersion, 'v1.1.0');
  assert.equal(withConfig.state.ratingVersions.length, 2);

  // Add Match 6 & edit without double counting
  const fullStats: PlayerMatchStats[] = OFFICIAL_PLAYERS.map((p) => ({
    playerId: p.id,
    eliminations: p.teamId === 'ace' ? 10 : 8,
    damageDealt: 2200,
    timesEliminated: 5,
    damageTaken: 1600,
    assists: 2,
    survivalTimeSeconds: 900,
    placementContribution: null,
  }));

  const m6Saved = saveMatchResult(initial, {
    matchId: 'match_6',
    status: 'COMPLETED',
    published: true,
    winnerId: 'ace',
    mvpPlayerIds: ['player_vansh'],
    date: 'Day 2',
    notes: 'Match 6 synthetic test',
    screenshots: [],
    playerStats: fullStats,
  });
  assert.equal(m6Saved.ok, true);
  assert.equal(computeTeamComparison(m6Saved.state).ace.totalEliminations, 294);

  // Edit M6 Vansh 10 -> 14 (must add 4, never double count)
  const editedStats = fullStats.map((r) =>
    r.playerId === 'player_vansh' ? { ...r, eliminations: 14 } : r
  );
  const m6Edited = saveMatchResult(m6Saved.state, {
    matchId: 'match_6',
    status: 'COMPLETED',
    published: true,
    winnerId: 'ace',
    mvpPlayerIds: ['player_vansh'],
    date: 'Day 2',
    notes: 'Edited',
    screenshots: [],
    playerStats: editedStats,
  });
  assert.equal(m6Edited.ok, true);
  assert.equal(computeTeamComparison(m6Edited.state).ace.totalEliminations, 298);

  // Player management profile update
  const updatedPlayer = updatePlayerProfile(initial, {
    playerId: 'player_vansh',
    name: 'Vansh',
    ign: 'OG VANSH',
  });
  assert.equal(updatedPlayer.ok, true);

  // Clear match restores state & cleans overrides
  const clearedM6 = clearMatchData(m6Edited.state, 'match_6', 'UPCOMING');
  assert.equal(clearedM6.ok, true);
  assert.equal(computeSeriesOverview(clearedM6.state).aceWins, 4);

  // Unused import sanity check
  assert.equal(setMatchStatus(initial, 'match_7', 'COMPLETED').ok, false);
});

test('13-14: Schema v1->v2 migration preserves Harsh Match 2 MVP & updated IGNs, and CSV exports include Ratings & Harsh', () => {
  const legacyV1: any = createInitialGameAnalyticsState();
  legacyV1.schemaVersion = 1;
  legacyV1.matches[1].mvpPlayerIds = [];
  legacyV1.players[0].ign = 'OGxVanSH';

  const migrated = normalizeGameAnalyticsState(legacyV1);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.players.find((p) => p.id === 'player_vansh')?.ign, 'OG VANSH');
  assert.deepEqual(migrated.matches[1].mvpPlayerIds, ['player_harsh']);

  const adv = computeAdvancedAnalytics(migrated);
  assert.equal(adv.highestRatedPlayer?.player.name, 'Sreekar');

  const matchesCsv = exportMatchesCSV(migrated);
  const playersCsv = exportPlayerStatsCSV(migrated);
  const leaderboardCsv = exportLeaderboardCSV(migrated);
  const teamCsv = exportTeamAnalyticsCSV(migrated);

  assert.match(matchesCsv, /2,COMPLETED,YES,Day 1,INTREPID ESPORTS,49,57,106,N\/A,N\/A,N\/A,N\/A,N\/A,Harsh/);
  assert.match(matchesCsv, /3,COMPLETED,YES,Rescheduled • Day 2,TEAM ACE,55,48,103,11857,11972,23829,6\.8,6\.1,Sreekar/);
  assert.match(matchesCsv, /5,COMPLETED,YES,Day 2 • Match 5,TEAM ACE,44,23,67,N\/A,N\/A,N\/A,N\/A,N\/A,Sai/);
  assert.match(matchesCsv, /6,NOT_PLAYED/);
  assert.match(playersCsv, /Harsh,CoolharshOP,INTREPID ESPORTS/);
  assert.match(leaderboardCsv, /Avg Rating \/10/);
  assert.match(teamCsv, /TEAM ACE,4,1,80\.0,244/);
});
