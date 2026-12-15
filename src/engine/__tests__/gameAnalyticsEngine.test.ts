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
  assert.equal(state.matches.length, 9);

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

test('3-4: Series score displays 1-1, Match 3 POSTPONED, and Harsh + Sreekar lead MVPs', () => {
  const state = createInitialGameAnalyticsState();
  const overview = computeSeriesOverview(state);

  assert.equal(overview.aceWins, 1);
  assert.equal(overview.intrepidWins, 1);
  assert.equal(overview.completedMatches, 2);
  assert.equal(overview.postponedMatches, 1);
  assert.equal(overview.upcomingMatches, 6);
  assert.equal(overview.remainingMatches, 7);
  assert.equal(overview.championTeamId, null);
  assert.equal(overview.totalEliminations, 212);
  assert.equal(overview.aceTotalEliminations, 103);
  assert.equal(overview.intrepidTotalEliminations, 109);

  const mvpIds = new Set(overview.mvpLeaders.map((p) => p.player.id));
  assert.equal(mvpIds.has('player_sreekar'), true);
  assert.equal(mvpIds.has('player_harsh'), true);

  const m3 = state.matches.find((m) => m.matchNumber === 3);
  assert.equal(m3?.status, 'POSTPONED');
  assert.equal(m3?.winnerId, null);
});

test('5-8: Tied leaderboard works overall and per-match with exact totals', () => {
  const state = createInitialGameAnalyticsState();
  const leaderboard = computeLeaderboard(state, { scope: 'overall', sortBy: 'eliminations' });
  const teams = computeTeamComparison(state);

  assert.equal(leaderboard.length, 10);
  assert.equal(teams.ace.totalEliminations, 103);
  assert.equal(teams.intrepid.totalEliminations, 109);
  assert.equal(teams.ace.mvpCount, 1);
  assert.equal(teams.intrepid.mvpCount, 1);

  const expected: Array<[number, string, number, number]> = [
    [1, 'Sreekar', 31, 1],
    [1, 'Harsh', 31, 1],
    [3, 'Ankur', 29, 0],
    [4, 'Vansh', 23, 0],
    [5, 'Manish', 22, 0],
    [6, 'Prashanth', 19, 0],
    [7, 'Sai', 18, 0],
    [8, 'Deepak', 17, 0],
    [9, 'Arpit', 12, 0],
    [10, 'Ajay', 10, 0],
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

  // Player tournament rating uses only rated completed matches (M1 = 1 rated match, M2 pending)
  const stats = computePlayerStats(state);
  const harsh = stats.find((p) => p.player.id === 'player_harsh')!;
  assert.equal(harsh.matchesPlayed, 2);
  assert.equal(harsh.matchesRated, 1);
  assert.equal(harsh.mvpCount, 1);
  assert.equal(harsh.avgRating, m1Ratings['player_harsh'].effectiveScore);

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

  // Add Match 3 & edit without double counting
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

  const m3Saved = saveMatchResult(initial, {
    matchId: 'match_3',
    status: 'COMPLETED',
    published: true,
    winnerId: 'ace',
    mvpPlayerIds: ['player_vansh'],
    date: 'Day 2',
    notes: 'Rescheduled Match 3',
    screenshots: [],
    playerStats: fullStats,
  });
  assert.equal(m3Saved.ok, true);
  assert.equal(computeTeamComparison(m3Saved.state).ace.totalEliminations, 153);

  // Edit M3 Vansh 10 -> 14 (must add 4, never double count)
  const editedStats = fullStats.map((r) =>
    r.playerId === 'player_vansh' ? { ...r, eliminations: 14 } : r
  );
  const m3Edited = saveMatchResult(m3Saved.state, {
    matchId: 'match_3',
    status: 'COMPLETED',
    published: true,
    winnerId: 'ace',
    mvpPlayerIds: ['player_vansh'],
    date: 'Day 2',
    notes: 'Edited',
    screenshots: [],
    playerStats: editedStats,
  });
  assert.equal(m3Edited.ok, true);
  assert.equal(computeTeamComparison(m3Edited.state).ace.totalEliminations, 157);

  // Player management profile update
  const updatedPlayer = updatePlayerProfile(initial, {
    playerId: 'player_vansh',
    name: 'Vansh',
    ign: 'OG VANSH',
  });
  assert.equal(updatedPlayer.ok, true);

  // Clear match restores state & cleans overrides
  const clearedM3 = clearMatchData(m3Edited.state, 'match_3', 'POSTPONED');
  assert.equal(clearedM3.ok, true);
  assert.equal(computeSeriesOverview(clearedM3.state).aceWins, 1);

  // Unused import sanity check
  assert.equal(setMatchStatus(initial, 'match_4', 'COMPLETED').ok, false);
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
  assert.match(matchesCsv, /3,POSTPONED/);
  assert.match(playersCsv, /Harsh,CoolharshOP,INTREPID ESPORTS/);
  assert.match(leaderboardCsv, /Avg Rating \/10/);
  assert.match(teamCsv, /TEAM ACE,1,1,50.0,103/);
});
