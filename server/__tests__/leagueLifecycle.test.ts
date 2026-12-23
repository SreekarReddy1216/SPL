import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  computeCentralPlayerProfile,
  computePlayerValueAnalytics,
  computeTeamValueAnalytics,
  computeTournamentLeaderboard,
  exportAuctionTransactionsCSV,
  exportMarketAndRoiCSV,
  exportMatchScorecardsCSV,
  exportRostersCSV,
  exportTeamInvestmentCSV,
  exportTournamentSummaryCSV,
  exportValuationHistoryCSV,
  getCanonicalTournamentComputed,
} from '../../src/engine/leagueAnalytics';
import { buildAuctionLobbyProfiles } from '../../src/engine/auctionProfileEngine';
import {
  classifySeason2Tier,
  computePoolMedianInr,
  computeSeason2EconomyConversion,
  computeSqrtCompressedPriceInr,
  SEASON_2_FORMULA_VERSION,
  SEASON_2_PURSE_PER_TEAM_INR,
  SEASON_2_TOTAL_PURSE_INR,
} from '../../src/engine/season2Economy';
import { computeTeamLiveBudgetIntelligence, validateBid } from '../../src/engine/auctionEngine';
import { leagueSnapshotToGameAnalyticsState } from '../../src/services/leagueApi';
import type { LeagueSnapshot } from '../../src/types/league';
import { createLeagueDatabase } from '../db';
import {
  applySeason1Match4Result,
  applySeason2EconomyOverhaul,
  closeSeasonOneAndPrepareSeasonTwo,
  deduplicateScreenshotRows,
  finalizeSeason1Match5AndChampionship,
  resolvePlayerByIgn,
  SEASON1_MATCH3_SCREENSHOT_ROWS,
  SEASON1_MATCH4_SCREENSHOT_ROWS,
  SEASON1_MATCH5_SCREENSHOT_ROWS,
} from '../matchImport';
import { createApp } from '../routes';
import { createTursoSyncedDatabase } from '../tursoSync';
import {
  calculatePostMatchValuationProposals,
  computeRelativeMarketPrice,
  computeTournamentMedian,
  VALUATION_FORMULA_VERSION,
} from '../valuationEngine';
import { handleVercelApiRequest, resetVercelAppCacheForTests } from '../vercelApp';

async function startTestServer(dbPath = ':memory:') {
  const db = createLeagueDatabase(dbPath);
  const app = createApp(db);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  return { db, server, baseUrl };
}

async function reqJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

const CR = 10_000_000;

test('End-to-End Multi-Tournament Lifecycle, RBAC Permissions, ACID Auction/Budget Checks, Dynamic Valuations & Historical Isolation', async () => {
  const bkTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sapl-bk1-'));
  const prevBk = process.env.SAPL_BACKUP_DIR;
  process.env.SAPL_BACKUP_DIR = bkTmp;
  const { db, server, baseUrl } = await startTestServer();
  try {
    // 1. Verify public read-only snapshot preserves Season 1 & hides private audit logs
    const pubRes = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(pubRes.status, 200);
    const pubSnap = pubRes.json as LeagueSnapshot;
    assert.equal(pubSnap.players.length, 10);
    assert.equal(pubSnap.tournaments.length, 2); // Season 1 COMPLETED + Season 2 UPCOMING
    assert.equal(pubSnap.auditLogs.length, 0); // Hidden from public viewers!

    const s1Matches = pubSnap.matches.filter((m) => m.tournamentId === 'tour_spl_s1');
    assert.equal(s1Matches[0].winnerTeamId, 'ace');
    assert.deepEqual(s1Matches[0].mvpPlayerIds, ['player_sreekar']);
    assert.equal(s1Matches[1].winnerTeamId, 'intrepid');
    assert.deepEqual(s1Matches[1].mvpPlayerIds, ['player_harsh']);
    assert.equal(s1Matches[1].performances[0].damageDealt, null); // N/A preserved
    assert.equal(s1Matches[2].status, 'COMPLETED');
    assert.equal(s1Matches[2].winnerTeamId, 'ace');

    // 2. Verify backend RBAC rejects unauthenticated & viewer mutations
    const unauthCreate = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      body: { name: 'Unauthorized Tourney', season: 'S99' },
    });
    assert.equal(unauthCreate.status, 401);

    const viewerLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'viewer', password: 'viewer' },
    });
    assert.equal(viewerLogin.status, 200);
    const viewerToken = viewerLogin.json.token;

    const viewerCreate = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token: viewerToken,
      body: { name: 'Viewer Hack', season: 'S99' },
    });
    assert.equal(viewerCreate.status, 403);

    // 3. Sign in as ADMIN & verify Season 1 pending valuations exist
    const adminLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(adminLogin.status, 200);
    const token = adminLogin.json.token;

    const adminSnapRes = await reqJson(baseUrl, '/api/league/snapshot', { token });
    const s1Snap = adminSnapRes.json as LeagueSnapshot;
    assert.ok(s1Snap.auditLogs.length >= 1);
    assert.equal(
      s1Snap.valuations.filter((v) => v.status === 'PENDING').length,
      0,
      'Auto-publish mode should leave 0 pending approval rows'
    );
    const sreekarAutoVal = s1Snap.valuations.find(
      (v) => v.playerId === 'player_sreekar' && v.status === 'APPROVED'
    );
    assert.ok(sreekarAutoVal, 'Season 1 should have auto-published APPROVED valuation for Sreekar');

    // Manual Market Override requires mandatory written reason (>= 3 chars)
    const badOverride = await reqJson(baseUrl, '/api/players/player_sreekar/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 25 * CR, reason: '', tournamentId: 'tour_spl_s1' },
    });
    assert.equal(badOverride.status, 400);

    const approvedVal = await reqJson(baseUrl, '/api/players/player_sreekar/market-override', {
      method: 'POST',
      token,
      body: {
        overridePriceInr: 25 * CR,
        reason: 'Match 1 MVP + strong consistency across Bo9 opener',
        tournamentId: 'tour_spl_s1',
      },
    });
    assert.equal(approvedVal.status, 200);
    const afterValSnap = approvedVal.json.snapshot as LeagueSnapshot;

    // Verify Sreekar's future currentBasePriceInr updated to 25 Cr, while Season 1 purchase price stays 20 Cr!
    const sreekarPlayer = afterValSnap.players.find((p) => p.id === 'player_sreekar')!;
    assert.equal(sreekarPlayer.currentBasePriceInr, 25 * CR);
    const sreekarS1Roster = afterValSnap.rosters.find(
      (r) => r.tournamentId === 'tour_spl_s1' && r.playerId === 'player_sreekar'
    )!;
    assert.equal(sreekarS1Roster.purchasePriceInr, 20 * CR);

    // Check Purchase vs Current Value ROI Analytics for Season 1
    const s1ValueItems = computePlayerValueAnalytics(afterValSnap, 'tour_spl_s1');
    const sreekarRoi = s1ValueItems.find((i) => i.player.id === 'player_sreekar')!;
    assert.equal(sreekarRoi.actualPurchasePriceInr, 20 * CR);
    assert.equal(sreekarRoi.currentBasePriceInr, 25 * CR);
    assert.equal(sreekarRoi.valuationDeltaInr, 5 * CR);
    assert.equal(sreekarRoi.valuationDeltaPct, 25);

    const s1TeamRoi = computeTeamValueAnalytics(afterValSnap, 'tour_spl_s1');
    const aceRoi = s1TeamRoi.find((t) => t.team.id === 'ace')!;
    assert.equal(aceRoi.totalSpentInr, 52 * CR); // 20 + 15 + 10 + 7 = 52 Cr (screenshot-verified)
    const expectedAceCurVal = ['player_sreekar', 'player_sai', 'player_vansh', 'player_prashanth']
      .map((pid) => s1ValueItems.find((i) => i.player.id === pid)!.currentBasePriceInr)
      .reduce((a, b) => a + b, 0);
    assert.equal(aceRoi.combinedCurrentValuationInr, expectedAceCurVal);
    assert.equal(aceRoi.squadValueDeltaInr, expectedAceCurVal - 52 * CR);

    // 4. Create Season 2 tournament with DIFFERENT captains (Sreekar -> Ace, Harsh -> Intrepid)
    const s2Create = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: {
        name: 'SheraaAss Premier League — Season 2',
        season: 'Season 2',
        format: 'Best of 5 • First to 3 Wins',
        totalMatches: 5,
        winsToChampionship: 3,
        defaultPurseInr: 100 * CR,
        maxDraftedPerTeam: 4,
        teamAssignments: [
          { teamId: 'ace', captainPlayerId: 'player_sreekar', budgetInr: 100 * CR },
          { teamId: 'intrepid', captainPlayerId: 'player_harsh', budgetInr: 100 * CR },
        ],
      },
    });
    assert.equal(s2Create.status, 201);
    const s2Id = s2Create.json.tournamentId as string;

    // Also test changing Season 2 captain dynamically does NOT alter Season 1 captains
    const changeCap = await reqJson(baseUrl, `/api/tournaments/${s2Id}/captains`, {
      method: 'POST',
      token,
      body: { teamId: 'ace', playerId: 'player_vansh', reason: 'Season 2 rotation' },
    });
    assert.equal(changeCap.status, 200);
    const afterCapSnap = changeCap.json.snapshot as LeagueSnapshot;
    const s1AceTeam = afterCapSnap.tournamentTeams.find(
      (tt) => tt.tournamentId === 'tour_spl_s1' && tt.teamId === 'ace'
    )!;
    assert.equal(s1AceTeam.captainPlayerId, 'player_arpit'); // Season 1 preserved!

    // 5. Register a new player, create Season 2 auction, and test ACID Auction Transactions
    const newPlayerRes = await reqJson(baseUrl, '/api/players', {
      method: 'POST',
      token,
      body: { name: 'Rohan', ign: 'TAxRohanOP', basePriceInr: 10 * CR },
    });
    assert.equal(newPlayerRes.status, 201);
    const newPlayerId = newPlayerRes.json.playerId as string;

    const aucRes = await reqJson(baseUrl, '/api/auctions', {
      method: 'POST',
      token,
      body: { tournamentId: s2Id, name: 'Season 2 Mega Auction' },
    });
    assert.equal(aucRes.status, 201);
    const aucId = aucRes.json.auctionId as string;
    const aucSnap = aucRes.json.snapshot as LeagueSnapshot;
    const s2Lots = aucSnap.auctionLots.filter((l) => l.auctionId === aucId);

    // Verify Sreekar's lot inside Season 2 auction uses his UPDATED currentBasePriceInr (25 Cr)!
    const sreekarS2Lot = s2Lots.find((l) => l.playerId === 'player_sreekar')!;
    assert.equal(sreekarS2Lot.basePriceInr, 25 * CR);

    // Budget overrun must be REJECTED (105 Cr > 100 Cr purse)
    const overrunTx = await reqJson(
      baseUrl,
      `/api/auctions/${aucId}/lots/${sreekarS2Lot.id}/transact`,
      {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'ace', purchasePriceInr: 105 * CR },
      }
    );
    assert.equal(overrunTx.status, 400);

    // Valid SOLD purchase -> updates roster & spent automatically
    const soldTx = await reqJson(
      baseUrl,
      `/api/auctions/${aucId}/lots/${sreekarS2Lot.id}/transact`,
      {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'ace', purchasePriceInr: 30 * CR },
      }
    );
    assert.equal(soldTx.status, 200);

    // Duplicate purchase attempt on same already-sold lot without correction mode must fail!
    const dupTx = await reqJson(
      baseUrl,
      `/api/auctions/${aucId}/lots/${sreekarS2Lot.id}/transact`,
      {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'intrepid', purchasePriceInr: 28 * CR },
      }
    );
    assert.equal(dupTx.status, 400);

    // Buy the newly registered player using concurrent double-submit race test:
    // exactly ONE request must succeed (200) and the second concurrent request must fail (400)!
    const rohanLot = s2Lots.find((l) => l.playerId === newPlayerId)!;
    const [raceA, raceB] = await Promise.all([
      reqJson(baseUrl, `/api/auctions/${aucId}/lots/${rohanLot.id}/transact`, {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'intrepid', purchasePriceInr: 12 * CR },
      }),
      reqJson(baseUrl, `/api/auctions/${aucId}/lots/${rohanLot.id}/transact`, {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'ace', purchasePriceInr: 14 * CR },
      }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 400]);

    const postAuctionSnap = (raceA.status === 200 ? raceA.json.snapshot : raceB.json.snapshot) as LeagueSnapshot;

    // Test creating a new participating franchise
    const newTeamRes = await reqJson(baseUrl, '/api/teams', {
      method: 'POST',
      token,
      body: { name: 'APEX PREDATORS', shortName: 'APEX', accentHex: '#10B981' },
    });
    assert.equal(newTeamRes.status, 201);

    const s2AceTeam = postAuctionSnap.tournamentTeams.find(
      (tt) => tt.tournamentId === s2Id && tt.teamId === 'ace'
    )!;
    assert.equal(s2AceTeam.spentInr, 30 * CR);
    assert.ok(
      postAuctionSnap.rosters.some(
        (r) => r.tournamentId === s2Id && r.teamId === 'ace' && r.playerId === 'player_sreekar' && r.purchasePriceInr === 30 * CR
      )
    );

    // 6. Complete Season 2 Match 1 & verify leaderboard + fresh pending valuations + Season 1 safety
    const s2Match1 = postAuctionSnap.matches.find(
      (m) => m.tournamentId === s2Id && m.matchNumber === 1
    )!;
    const m1Update = await reqJson(baseUrl, `/api/matches/${s2Match1.id}`, {
      method: 'PUT',
      token,
      body: {
        status: 'COMPLETED',
        published: true,
        winnerTeamId: 'ace',
        mvpPlayerIds: ['player_sreekar'],
        notes: 'Season 2 Opener',
        performances: [
          { playerId: 'player_sreekar', teamId: 'ace', eliminations: 14, damageDealt: 3200, timesEliminated: 6, damageTaken: 1900 },
          { playerId: 'player_vansh', teamId: 'ace', eliminations: 9, damageDealt: 2100, timesEliminated: 8, damageTaken: 2200 },
          { playerId: 'player_harsh', teamId: 'intrepid', eliminations: 10, damageDealt: 2400, timesEliminated: 9, damageTaken: 2500 },
          { playerId: newPlayerId, teamId: 'intrepid', eliminations: 7, damageDealt: null, timesEliminated: null, damageTaken: null },
        ],
      },
    });
    assert.equal(m1Update.status, 200);
    const finalSnap = m1Update.json.snapshot as LeagueSnapshot;

    // Verify Season 2 leaderboard updates & central player profile connects both seasons
    const s2Lb = computeTournamentLeaderboard(finalSnap, s2Id, 'eliminations');
    assert.equal(s2Lb[0].player.id, 'player_sreekar');
    assert.equal(s2Lb[0].totalEliminations, 14);

    const centralSreekar = computeCentralPlayerProfile(finalSnap, 'player_sreekar')!;
    assert.equal(centralSreekar.totalTournaments, 3);
    assert.equal(centralSreekar.rosters.length, 3);
    assert.equal(centralSreekar.totalMvps, 5); // S1 (M1+M3+M4) + S2 M1 + test M1

    // Verify Season 1 historical match & roster totals are 100% untouched!
    const finalS1Lb = computeTournamentLeaderboard(finalSnap, 'tour_spl_s1', 'eliminations');
    assert.equal(finalS1Lb[0].totalEliminations, 75);
    const s1ResCheck = finalSnap.tournaments.find((t) => t.id === 'tour_spl_s1')!;
    assert.equal(s1ResCheck.status, 'COMPLETED');

    // Verify recordedAt timestamp & match format exist and all 7 CSV exports work
    const s2M1After = finalSnap.matches.find((m) => m.id === s2Match1.id)!;
    assert.ok(s2M1After.performances[0].recordedAt.length > 0);
    assert.ok(s2M1After.format.length > 0);

    assert.match(exportTournamentSummaryCSV(finalSnap), /Season 2/);
    const s1AucCsv = exportAuctionTransactionsCSV(finalSnap, 'tour_spl_s1');
    assert.match(s1AucCsv, /NORMAL_SOLD/);
    assert.match(s1AucCsv, /AUTO_SOLD_BASE_PRICE/);
    assert.match(s1AucCsv, /Ankur,TAxAnKuR,SOLD,INTREPID ESPORTS,Ajay,250000000,440000000/);
    assert.match(exportRostersCSV(finalSnap, 'tour_spl_s1'), /Sreekar/);
    assert.match(exportMatchScorecardsCSV(finalSnap, 'tour_spl_s1'), /N\/A/);
    assert.match(exportValuationHistoryCSV(finalSnap, 'tour_spl_s1'), /APPROVED/);
    // Verify Season 2 Match 1 used Season 1 verified records as Prior Performance factor!
    const s2SreekarVal = finalSnap.valuations.find(
      (v) => v.tournamentId === s2Id && v.playerId === 'player_sreekar' && v.status === 'APPROVED'
    )!;
    assert.ok(s2SreekarVal);
    assert.ok(s2SreekarVal.breakdown.priorMatchesCount >= 2);
    assert.equal(s2SreekarVal.breakdown.factorScores.priorRecordScore, 100);
    assert.equal(s2SreekarVal.oldBasePriceInr, 25 * CR); // Anchored at Season opening base price (₹25 Cr), NOT purchase price!

    assert.match(exportTeamInvestmentCSV(finalSnap, 'tour_spl_s1'), /TEAM ACE/);
    assert.match(
      exportMarketAndRoiCSV(finalSnap, 'tour_spl_s1'),
      /Sreekar.*200000000,250000000/
    );
    assert.match(
      exportMarketAndRoiCSV(finalSnap, s2Id),
      new RegExp(`Sreekar.*250000000,300000000,${s2SreekarVal.finalBasePriceInr}`)
    );

    // 7. Database Integrity, Checksummed Backup & Atomic Restore Recovery
    // RBAC guard: unauthenticated & viewer requests must fail
    const unauthIntegrity = await reqJson(baseUrl, '/api/admin/db/integrity');
    assert.equal(unauthIntegrity.status, 401);
    const viewerBackup = await reqJson(baseUrl, '/api/admin/db/backup', { token: viewerToken });
    assert.equal(viewerBackup.status, 403);

    // Admin integrity check passes cleanly (schema v22, 0 FK violations)
    const intRes = await reqJson(baseUrl, '/api/admin/db/integrity', { token });
    assert.equal(intRes.status, 200);
    assert.equal(intRes.json.healthy, true);
    assert.equal(intRes.json.schemaVersion, 22);
    assert.equal(intRes.json.foreignKeyViolations, 0);
    assert.equal(intRes.json.migrations.length, 22);

    // Export verified checksummed backup of Season 1 + Season 2 + Test Season state
    const backupRes = await reqJson(baseUrl, '/api/admin/db/backup', { token });
    assert.equal(backupRes.status, 200);
    const backupBundle = backupRes.json;
    assert.equal(backupBundle.backupFormatVersion, 1);
    assert.equal(backupBundle.schemaVersion, 22);
    assert.equal(backupBundle.counts.tournaments, 3);

    // Create a post-backup Season 3 tournament so restore clearly rolls state back cleanly
    const s3Create = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: { name: 'Temporary Season 3', season: 'Season 3' },
    });
    assert.equal(s3Create.status, 201);
    assert.equal(s3Create.json.snapshot.tournaments.length, 4);

    // Tampered checksum backup must be REJECTED atomically without altering Season 3!
    const tampered = structuredClone(backupBundle);
    tampered.sha256 = '0'.repeat(64);
    const badRestore = await reqJson(baseUrl, '/api/admin/db/restore', {
      method: 'POST',
      token,
      body: tampered,
    });
    assert.equal(badRestore.status, 400);

    // Valid backup restores exact Season 1 + Season 2 state cleanly and logs DATABASE_RESTORED
    const goodRestore = await reqJson(baseUrl, '/api/admin/db/restore', {
      method: 'POST',
      token,
      body: backupBundle,
    });
    assert.equal(goodRestore.status, 200);
    assert.equal(goodRestore.json.report.healthy, true);
    const restoredSnap = goodRestore.json.snapshot as LeagueSnapshot;
    assert.equal(restoredSnap.tournaments.length, 3);
    assert.ok(restoredSnap.tournaments.some((t) => t.id === 'tour_spl_s1'));
    assert.ok(restoredSnap.tournaments.some((t) => t.id === s2Id));
    assert.equal(restoredSnap.auditLogs[0]?.action, 'DATABASE_RESTORED');

    // 8. Real-Time SSE Event Stream, Same-Captain Conflict, Team Update & Schema v1 Backup Migration
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial connected chunk
    const firstChunk = await reader.read();
    const firstText = decoder.decode(firstChunk.value);
    assert.match(firstText, /league:connected/);

    // Trigger team edit + tournament archive and confirm SSE pushes live update
    const updTeamRes = await reqJson(baseUrl, `/api/teams/${newTeamRes.json.teamId}`, {
      method: 'PUT',
      token,
      body: { name: 'APEX ESPORTS', shortName: 'APEX', accentHex: '#22C55E' },
    });
    assert.equal(updTeamRes.status, 200);

    const secondChunk = await reader.read();
    const secondText = decoder.decode(secondChunk.value);
    assert.match(secondText, /league:updated/);
    sseAbort.abort();

    // Same player cannot be assigned as captain for both teams in the same tournament
    const sameCapConflict = await reqJson(baseUrl, `/api/tournaments/${s2Id}/captains`, {
      method: 'POST',
      token,
      body: { teamId: 'intrepid', playerId: 'player_vansh' },
    });
    assert.equal(sameCapConflict.status, 400);

    // Unpublished tournament must stay invisible to unauthenticated public snapshot
    const unpubRes = await reqJson(baseUrl, `/api/tournaments/${s2Id}`, {
      method: 'PUT',
      token,
      body: { status: 'ARCHIVED', published: false },
    });
    assert.equal(unpubRes.status, 200);
    const publicCheck = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(publicCheck.json.tournaments.length, 2); // Only Season 1 + published Season 2 UPCOMING

    // Restoring a simulated legacy schemaVersion=1 backup re-applies migrations forward cleanly
    const legacyBundle = structuredClone(backupBundle);
    legacyBundle.schemaVersion = 1;
    legacyBundle.data.schema_migrations = legacyBundle.data.schema_migrations.filter(
      (m: any) => m.version === 1
    );
    legacyBundle.sha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify(legacyBundle.data))
      .digest('hex');
    const legacyRestore = await reqJson(baseUrl, '/api/admin/db/restore', {
      method: 'POST',
      token,
      body: legacyBundle,
    });
    assert.equal(legacyRestore.status, 200);
    assert.equal(legacyRestore.json.report.schemaVersion, 22);
    assert.equal(legacyRestore.json.report.migrations.length, 22);
  } finally {
    server.close();
    db.close();
    if (prevBk !== undefined) process.env.SAPL_BACKUP_DIR = prevBk;
    else delete process.env.SAPL_BACKUP_DIR;
    fs.rmSync(bkTmp, { recursive: true, force: true });
  }
});

test('Unified Live Auction SQLite Transactions, 409 Optimistic Concurrency, Media Upload, Auto-Backups & Restart Persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sapl-v4-test-'));
  const dbPath = path.join(tmpDir, 'league.sqlite');
  const backupDir = path.join(tmpDir, 'backups');
  const prevBackupDir = process.env.SAPL_BACKUP_DIR;
  process.env.SAPL_BACKUP_DIR = backupDir;

  let srv1 = await startTestServer(dbPath);
  let token = '';
  let tourId = '';
  let uploadedMediaUrl = '';

  try {
    // Sign in Admin + Viewer
    const loginRes = await reqJson(srv1.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(loginRes.status, 200);
    token = loginRes.json.token;

    const viewerRes = await reqJson(srv1.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'viewer', password: 'viewer' },
    });
    assert.equal(viewerRes.status, 200);
    const viewerToken = viewerRes.json.token;

    // Create fresh Season 2 tournament for unified live interactive auction
    const tCreate = await reqJson(srv1.baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: { name: 'SPL Season 2 Live Auction', season: 'Season 2', status: 'LIVE', published: true },
    });
    assert.equal(tCreate.status, 201);
    tourId = tCreate.json.tournamentId;

    const liveInit = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction`);
    assert.equal(liveInit.status, 200);
    let ver = liveInit.json.session.version as number;

    // RBAC guard: unauthenticated & viewer requests must fail on live auction mutation
    const unauthSpin = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      body: { type: 'START_SPIN', expectedVersion: ver },
    });
    assert.equal(unauthSpin.status, 401);

    const viewerSpin = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token: viewerToken,
      body: { type: 'START_SPIN', expectedVersion: ver },
    });
    assert.equal(viewerSpin.status, 403);

    // 1. Spin -> Complete Spin (player_ankur) -> Enter Auction -> Bid -> Race Test (409)
    const rSpin = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'START_SPIN', expectedVersion: ver },
    });
    assert.equal(rSpin.status, 200);
    ver = rSpin.json.session.version;

    const rDoneSpin = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'COMPLETE_SPIN', playerId: 'player_ankur', expectedVersion: ver },
    });
    assert.equal(rDoneSpin.status, 200);
    ver = rDoneSpin.json.session.version;

    const rEnter = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'ENTER_AUCTION', expectedVersion: ver },
    });
    assert.equal(rEnter.status, 200);
    ver = rEnter.json.session.version;

    // Opening bid for Team Ajay (alpha)
    const rBid1 = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'PLACE_BID', teamId: 'alpha', expectedVersion: ver },
    });
    assert.equal(rBid1.status, 200);
    ver = rBid1.json.session.version;

    // Concurrent bidding race: two requests sharing the SAME expectedVersion -> one 200, one 409!
    const [raceA, raceB] = await Promise.all([
      reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
        method: 'POST',
        token,
        body: { type: 'PLACE_BID', teamId: 'bravo', incrementOverride: 20_000_000, expectedVersion: ver },
      }),
      reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
        method: 'POST',
        token,
        body: { type: 'PLACE_BID', teamId: 'bravo', incrementOverride: 50_000_000, expectedVersion: ver },
      }),
    ]);
    const statuses = [raceA.status, raceB.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const winnerRace = raceA.status === 200 ? raceA : raceB;
    ver = winnerRace.json.session.version;

    // Finalize sale -> persists SOLD in auction_lots, tournament_rosters, tournament_teams & auction_bids
    const rSold = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'FINALIZE_SALE', expectedVersion: ver },
    });
    assert.equal(rSold.status, 200);
    ver = rSold.json.session.version;
    const snapAfterSale = rSold.json.snapshot as LeagueSnapshot;
    const s2Rosters = snapAfterSale.rosters.filter((r) => r.tournamentId === tourId);
    assert.ok(s2Rosters.some((r) => r.playerId === 'player_ankur' && r.teamId === 'ace'));
    assert.ok(snapAfterSale.auctionBids.filter((b) => b.tournamentId === tourId).length === 2);

    const rAck = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'ACK_SALE', expectedVersion: ver },
    });
    assert.equal(rAck.status, 200);
    ver = rAck.json.session.version;

    // 2. Upload PNG into SQLite media_assets & retrieve binary
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const mediaRes = await reqJson(srv1.baseUrl, '/api/media/upload', {
      method: 'POST',
      token,
      body: { dataUrl: `data:image/png;base64,${tinyPngBase64}`, originalName: 'avatar.png' },
    });
    assert.equal(mediaRes.status, 201);
    uploadedMediaUrl = mediaRes.json.url;

    const upPlayer = await reqJson(srv1.baseUrl, `/api/players/player_ankur`, {
      method: 'PUT',
      token,
      body: { avatar: uploadedMediaUrl },
    });
    assert.equal(upPlayer.status, 200);

    // Trigger manual export -> creates disk auto-backup too
    const bkRes = await reqJson(srv1.baseUrl, '/api/admin/db/backup', { token });
    assert.equal(bkRes.status, 200);
    const diskList = await reqJson(srv1.baseUrl, '/api/admin/db/backups', { token });
    assert.equal(diskList.status, 200);
    assert.ok(diskList.json.backups.length >= 1);

    // 3. Simulate full server restart (close HTTP server & SQLite handle, reopen fresh instance on same file)
    srv1.server.close();
    srv1.db.close();

    srv1 = await startTestServer(dbPath);
    const snapAfterRestart = await reqJson(srv1.baseUrl, '/api/league/snapshot');
    assert.equal(snapAfterRestart.status, 200);
    const restartedSnap = snapAfterRestart.json as LeagueSnapshot;
    assert.equal(restartedSnap.tournaments.length, 3);
    assert.ok(
      restartedSnap.rosters.some((r) => r.tournamentId === tourId && r.playerId === 'player_ankur')
    );
    assert.equal(
      restartedSnap.players.find((p) => p.id === 'player_ankur')?.avatar,
      uploadedMediaUrl
    );
    assert.equal(restartedSnap.auctionBids.filter((b) => b.tournamentId === tourId).length, 2);

    const mediaFetch = await fetch(`${srv1.baseUrl}${uploadedMediaUrl}`);
    assert.equal(mediaFetch.status, 200);
    assert.equal(mediaFetch.headers.get('content-type'), 'image/png');

    // Re-hydrated live session preserves exact player SOLD status, synced avatar, and bumped version
    const restartedLive = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction`);
    assert.equal(restartedLive.status, 200);
    assert.equal(restartedLive.json.session.version, ver + 1);
    const restartedAnkur = restartedLive.json.session.state.players.find(
      (p: any) => p.name === 'Ankur'
    );
    assert.equal(restartedAnkur?.status, 'SOLD');
    assert.equal(restartedAnkur?.avatar, uploadedMediaUrl);
  } finally {
    srv1.server.close();
    srv1.db.close();
    if (prevBackupDir !== undefined) {
      process.env.SAPL_BACKUP_DIR = prevBackupDir;
    } else {
      delete process.env.SAPL_BACKUP_DIR;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Automated Auto-Published Performance & Market Price Engine: Immediate Match Revaluation, Idempotent Edits, Superseding Corrections & Manual Overrides', async () => {
  const bkTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sapl-val-test-'));
  const prevBk = process.env.SAPL_BACKUP_DIR;
  process.env.SAPL_BACKUP_DIR = bkTmp;
  const { db, server, baseUrl } = await startTestServer();

  try {
    const loginRes = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.token;

    // 1. Season 1 Match 1-2 auto-published on init with 4-factor model (40/25/15/20), ZERO pending approvals & ₹145 Cr spend intact
    const s1Snap = (await reqJson(baseUrl, '/api/league/snapshot', { token })).json as LeagueSnapshot;
    assert.equal(s1Snap.valuations.filter((v) => v.status === 'PENDING').length, 0);
    assert.equal(s1Snap.rules.elimWeight, 40);
    assert.equal(s1Snap.rules.priorRecordWeight, 25);
    assert.equal(s1Snap.rules.matchMvpWeight, 15);
    assert.equal(s1Snap.rules.overallMvpWeight, 20);

    const harshAuto = s1Snap.valuations.find(
      (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === 'player_harsh' && v.status === 'APPROVED'
    )!;
    assert.ok(harshAuto);
    assert.equal(harshAuto.sourceType, 'AUTO_RECALC');
    assert.equal(harshAuto.breakdown.matchesPlayed, 5);
    assert.equal(harshAuto.breakdown.overallMvpApplied, true);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.overallMvp, 20);
    // All 4 factors active -> exact 40% / 25% / 15% / 20%
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.eliminations, 40);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.priorRecord, 25);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.matchMvp, 15);
    assert.ok(harshAuto.breakdown.performanceScore >= 50);

    const aceTeam = s1Snap.tournamentTeams.find((t) => t.teamId === 'ace')!;
    const intTeam = s1Snap.tournamentTeams.find((t) => t.teamId === 'intrepid')!;
    assert.equal(aceTeam.spentInr, 52 * CR);
    assert.equal(intTeam.spentInr, 93 * CR);

    // 2. Super Admin configures 4-factor weights & limits (rejects invalid bounds/negatives)
    const badRules = await reqJson(baseUrl, '/api/valuation-rules', {
      method: 'PUT',
      token,
      body: { minChangePct: 40, maxChangePct: 10 },
    });
    assert.equal(badRules.status, 400);

    const updRules = await reqJson(baseUrl, '/api/valuation-rules', {
      method: 'PUT',
      token,
      body: {
        elimWeight: 40,
        priorRecordWeight: 25,
        matchMvpWeight: 15,
        overallMvpWeight: 20,
        smoothingFactor: 0.7,
        minMatchesFullWeight: 4,
      },
    });
    assert.equal(updRules.status, 200);
    assert.equal(updRules.json.snapshot.rules.smoothingFactor, 0.7);

    // 3. Save completed Match 6 -> IMMEDIATELY recalculates & auto-publishes affected players (damage/survival ignored)
    const m3 = s1Snap.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 6)!;
    const m3Payload = {
      status: 'COMPLETED',
      published: true,
      winnerTeamId: 'ace',
      mvpPlayerIds: ['player_sreekar'],
      notes: 'Rescheduled Match 3 played',
      performances: [
        { playerId: 'player_sreekar', teamId: 'ace', eliminations: 18, damageDealt: 100, timesEliminated: 20, damageTaken: 9000, survivalTimeSeconds: 10 },
        { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 2, damageDealt: 9999, timesEliminated: 0, damageTaken: 10, survivalTimeSeconds: 1800 },
      ],
    };
    const m3Save1 = await reqJson(baseUrl, `/api/matches/${m3.id}`, {
      method: 'PUT',
      token,
      body: m3Payload,
    });
    assert.equal(m3Save1.status, 200);
    const m3Snap1 = m3Save1.json.snapshot as LeagueSnapshot;
    assert.equal(m3Snap1.valuations.filter((v) => v.status === 'PENDING').length, 0);

    const sreekarM3Val = m3Snap1.valuations.find(
      (v) => v.matchId === m3.id && v.playerId === 'player_sreekar' && v.status === 'APPROVED'
    )!;
    const ajayM3Val = m3Snap1.valuations.find(
      (v) => v.matchId === m3.id && v.playerId === 'player_ajay' && v.status === 'APPROVED'
    )!;
    assert.ok(sreekarM3Val);
    assert.equal(sreekarM3Val.breakdown.matchesPlayed, 6);
    // Despite Ajay having 9999 dmg / 0 deaths / 1800s survival and Sreekar having 100 dmg / 20 deaths / 10s survival,
    // strict 4-factor engine scores Sreekar way above Ajay strictly on Kills + Prior + Match MVPs!
    assert.ok(sreekarM3Val.breakdown.performanceScore > ajayM3Val.breakdown.performanceScore + 50);
    const sreekarAfterM3 = m3Snap1.players.find((p) => p.id === 'player_sreekar')!;
    assert.equal(sreekarAfterM3.currentBasePriceInr, sreekarM3Val.finalBasePriceInr);

    // 4. Re-saving the exact same Match 3 is 100% IDEMPOTENT (zero duplicate rows!)
    const countBeforeIdem = m3Snap1.valuations.filter((v) => v.matchId === m3.id).length;
    const m3Save2 = await reqJson(baseUrl, `/api/matches/${m3.id}`, {
      method: 'PUT',
      token,
      body: m3Payload,
    });
    assert.equal(m3Save2.status, 200);
    assert.equal(
      (m3Save2.json.snapshot as LeagueSnapshot).valuations.filter((v) => v.matchId === m3.id).length,
      countBeforeIdem
    );

    // 5. Correcting Match 3 telemetry supersedes old record cleanly without double-compounding
    const m3Corrected = await reqJson(baseUrl, `/api/matches/${m3.id}`, {
      method: 'PUT',
      token,
      body: {
        ...m3Payload,
        mvpPlayerIds: ['player_ajay'],
        performances: [
          { playerId: 'player_sreekar', teamId: 'ace', eliminations: 3 },
          { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 17 },
        ],
      },
    });
    assert.equal(m3Corrected.status, 200);
    const corrSnap = m3Corrected.json.snapshot as LeagueSnapshot;
    const sreekarM3All = corrSnap.valuations.filter(
      (v) => v.matchId === m3.id && v.playerId === 'player_sreekar'
    );
    assert.equal(sreekarM3All.filter((v) => v.status === 'SUPERSEDED').length, 1);
    const sreekarM3Active = sreekarM3All.find((v) => v.status === 'APPROVED')!;
    assert.equal(sreekarM3Active.oldBasePriceInr, sreekarM3Val.oldBasePriceInr);

    // 6. Toggling Overall Tournament MVP dynamically excludes then re-activates the 20% factor (40/25/15/20 -> 100% active)
    const mvpCleared = await reqJson(baseUrl, '/api/tournaments/tour_spl_s1/overall-mvp', {
      method: 'POST',
      token,
      body: { playerId: null },
    });
    assert.equal(mvpCleared.status, 200);

    const mvpDeclared = await reqJson(baseUrl, '/api/tournaments/tour_spl_s1/overall-mvp', {
      method: 'POST',
      token,
      body: { playerId: 'player_sreekar' },
    });
    assert.equal(mvpDeclared.status, 200);
    const mvpSnap = mvpDeclared.json.snapshot as LeagueSnapshot;
    const s1AfterMvp = mvpSnap.tournaments.find((t) => t.id === 'tour_spl_s1')!;
    assert.equal(s1AfterMvp.overallMvpPlayerId, 'player_sreekar');
    const sreekarWithTourMvp = mvpSnap.valuations.find(
      (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === 'player_sreekar' && v.status === 'APPROVED' && v.sourceType === 'AUTO_RECALC'
    )!;
    assert.equal(sreekarWithTourMvp.breakdown.overallMvpApplied, true);
    assert.equal(sreekarWithTourMvp.breakdown.factorScores.overallMvpScore, 100);
    assert.equal(sreekarWithTourMvp.breakdown.effectiveWeightsPct.eliminations, 40);
    assert.equal(sreekarWithTourMvp.breakdown.effectiveWeightsPct.priorRecord, 25);
    assert.equal(sreekarWithTourMvp.breakdown.effectiveWeightsPct.matchMvp, 15);
    assert.equal(sreekarWithTourMvp.breakdown.effectiveWeightsPct.overallMvp, 20);

    // 7. Manual Market Override requires mandatory reason, preserves prior history & ₹145 Cr auction costs
    const badManual = await reqJson(baseUrl, '/api/players/player_harsh/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 18 * CR, reason: '' },
    });
    assert.equal(badManual.status, 400);

    const goodManual = await reqJson(baseUrl, '/api/players/player_harsh/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 18 * CR, reason: 'Post-Week 1 IGL leadership premium' },
    });
    assert.equal(goodManual.status, 200);
    const postManualSnap = goodManual.json.snapshot as LeagueSnapshot;
    assert.equal(postManualSnap.players.find((p) => p.id === 'player_harsh')!.currentBasePriceInr, 18 * CR);
    assert.ok(
      postManualSnap.valuations.some(
        (v) => v.playerId === 'player_harsh' && v.sourceType === 'MANUAL_OVERRIDE' && v.finalBasePriceInr === 18 * CR
      )
    );
    // Season 1 Harsh historical purchase price MUST stay 22 Cr!
    assert.equal(
      postManualSnap.rosters.find((r) => r.tournamentId === 'tour_spl_s1' && r.playerId === 'player_harsh')!.purchasePriceInr,
      22 * CR
    );
  } finally {
    server.close();
    db.close();
    if (prevBk !== undefined) process.env.SAPL_BACKUP_DIR = prevBk;
    else delete process.env.SAPL_BACKUP_DIR;
    fs.rmSync(bkTmp, { recursive: true, force: true });
  }
});

test('Cross-Page Canonical Consistency, Live Session Sync & Multi-Season Isolation', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');
  const CR = 10_000_000;
  try {
    // 1. Public snapshot consistency check on verified Season 1 data
    const pubRes = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(pubRes.status, 200);
    const snap = pubRes.json as LeagueSnapshot;

    // Public response must redact admin auditLogs & valuationConfig while exposing canonical computed stats
    assert.equal(snap.auditLogs.length, 0);
    assert.ok(snap.computedByTournament?.tour_spl_s1);

    const canonicalS1 = getCanonicalTournamentComputed(snap, 'tour_spl_s1');
    const liveS1 = await reqJson(baseUrl, '/api/tournaments/tour_spl_s1/live-auction');
    assert.equal(liveS1.status, 200);

    // Finance consistency across Canonical Summary, Live Session, Team Analytics & Lots
    assert.equal(canonicalS1.financialSummary.totalSpentInr, 145 * CR);
    assert.equal(canonicalS1.financialSummary.remainingPoolInr, 55 * CR);
    assert.equal(canonicalS1.financialSummary.startingPoolInr, 200 * CR);
    assert.equal(canonicalS1.financialSummary.soldCount, 8);
    assert.equal(canonicalS1.financialSummary.totalLots, 8);

    const liveTeams = Object.values(liveS1.json.session.state.teams) as Array<{
      id: string;
      spent: number;
      purse: number;
    }>;
    const liveSpent = liveTeams.reduce((s, t) => s + t.spent, 0);
    assert.equal(liveSpent, canonicalS1.financialSummary.totalSpentInr);

    const teamInt = canonicalS1.teams.find((t) => t.team.id === 'intrepid')!;
    const teamAce = canonicalS1.teams.find((t) => t.team.id === 'ace')!;
    assert.equal(teamInt.totalSpentInr, 93 * CR);
    assert.equal(teamInt.remainingBudgetInr, 7 * CR);
    assert.equal(teamAce.totalSpentInr, 52 * CR);
    assert.equal(teamAce.remainingBudgetInr, 48 * CR);

    // Game Analytics engine derivation vs canonical tournament match metrics
    const gaS1 = leagueSnapshotToGameAnalyticsState(snap, 'tour_spl_s1');
    assert.equal(gaS1.players.length, 10);
    const acePlayerIds = new Set(gaS1.players.filter((p) => p.teamId === 'ace').map((p) => p.id));
    const intPlayerIds = new Set(gaS1.players.filter((p) => p.teamId === 'intrepid').map((p) => p.id));
    const aceTotalElims = gaS1.matches
      .filter((m) => m.status === 'COMPLETED')
      .reduce(
        (s, m) =>
          s + m.playerStats.filter((ps) => acePlayerIds.has(ps.playerId)).reduce((psSum, ps) => psSum + (ps.eliminations ?? 0), 0),
        0
      );
    const intTotalElims = gaS1.matches
      .filter((m) => m.status === 'COMPLETED')
      .reduce(
        (s, m) =>
          s +
          m.playerStats.filter((ps) => intPlayerIds.has(ps.playerId)).reduce((psSum, ps) => psSum + (ps.eliminations ?? 0), 0),
        0
      );
    assert.equal(aceTotalElims, 244);
    assert.equal(intTotalElims, 223);
    assert.equal(aceTotalElims + intTotalElims, canonicalS1.seriesScore.totalEliminations);

    // Every rostered player matches identically across Leaderboard, Central Profile, Market Analytics & Game Analytics
    for (const lbRow of canonicalS1.leaderboard) {
      const prof = computeCentralPlayerProfile(snap, lbRow.player.id);
      const marketRow = canonicalS1.players.find((p) => p.player.id === lbRow.player.id);
      const gaPlayerElims = gaS1.matches
        .filter((m) => m.status === 'COMPLETED')
        .reduce(
          (s, m) => s + (m.playerStats.find((ps) => ps.playerId === lbRow.player.id)?.eliminations ?? 0),
          0
        );
      const s2M1Elims =
        snap.matches
          .filter((m) => m.tournamentId === 'tour_spl_s2' && m.status === 'COMPLETED')
          .reduce(
            (s, m) => s + (m.performances.find((pf) => pf.playerId === lbRow.player.id)?.eliminations ?? 0),
            0
          );
      const s2Mvps =
        snap.matches
          .filter((m) => m.tournamentId === 'tour_spl_s2' && m.status === 'COMPLETED')
          .filter((m) => m.mvpPlayerIds.includes(lbRow.player.id)).length;
      assert.ok(prof);
      assert.equal(prof.totalEliminations, (lbRow.totalEliminations ?? 0) + s2M1Elims);
      assert.equal(gaPlayerElims, lbRow.totalEliminations);
      assert.equal(prof.totalMvps, lbRow.mvpCount + s2Mvps);
      if (marketRow) {
        assert.equal(
          marketRow.currentBasePriceInr,
          prof.player.season1FinalMarketInr ?? prof.player.currentBasePriceInr
        );
        const s2MarketRow = computePlayerValueAnalytics(snap, 'tour_spl_s2').find(
          (p) => p.player.id === lbRow.player.id
        );
        if (s2MarketRow) {
          const latestS2Val = snap.valuations.find(
            (v) =>
              v.tournamentId === 'tour_spl_s2' &&
              v.playerId === lbRow.player.id &&
              v.status === 'APPROVED'
          );
          assert.equal(
            s2MarketRow.currentBasePriceInr,
            latestS2Val?.finalBasePriceInr ?? s2MarketRow.actualPurchasePriceInr ?? prof.player.currentBasePriceInr
          );
        }
        const rosterRow = snap.rosters.find(
          (r) => r.tournamentId === 'tour_spl_s1' && r.playerId === lbRow.player.id
        );
        if (rosterRow?.role === 'DRAFTED') {
          assert.equal(marketRow.actualPurchasePriceInr, rosterRow.purchasePriceInr);
        }
      }
    }

    // 2. Admin manual auction transaction in Season 2 must synchronously update live_auction_sessions
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(login.status, 200);
    const token = login.json.token;

    const createS2 = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: {
        name: 'SAPL Consistency Season 2',
        season: 'Season 2',
        format: 'Best of 5 • First to 3 Wins',
        totalMatches: 5,
        winsToChampionship: 3,
        defaultPurseInr: 100 * CR,
        maxDraftedPerTeam: 4,
        teamAssignments: [
          { teamId: 'ace', captainPlayerId: 'player_arpit', budgetInr: 100 * CR },
          { teamId: 'intrepid', captainPlayerId: 'player_ajay', budgetInr: 100 * CR },
        ],
      },
    });
    assert.equal(createS2.status, 201);
    const s2Id = createS2.json.tournamentId as string;

    const createAuc = await reqJson(baseUrl, '/api/auctions', {
      method: 'POST',
      token,
      body: {
        tournamentId: s2Id,
        name: 'Season 2 Manual Sync Auction',
      },
    });
    assert.equal(createAuc.status, 201);
    const aucId = createAuc.json.auctionId as string;
    const initAucSnap = createAuc.json.snapshot as LeagueSnapshot;
    const sreekarLot = initAucSnap.auctionLots.find(
      (l) => l.auctionId === aucId && l.playerId === 'player_sreekar'
    )!;
    assert.ok(sreekarLot);

    // Fetch live session first so row exists, then transact a manual lot via REST API
    const liveS2Before = await reqJson(baseUrl, `/api/tournaments/${s2Id}/live-auction`);
    assert.equal(liveS2Before.status, 200);

    const transact = await reqJson(baseUrl, `/api/auctions/${aucId}/lots/${sreekarLot.id}/transact`, {
      method: 'POST',
      token,
      body: {
        status: 'SOLD',
        winningTeamId: 'ace',
        purchasePriceInr: 30 * CR,
      },
    });
    assert.equal(transact.status, 200);

    // Live session & canonical snapshot must immediately reflect Sreekar SOLD for ₹30 Cr to Team Ace!
    const liveS2After = await reqJson(baseUrl, `/api/tournaments/${s2Id}/live-auction`);
    assert.equal(liveS2After.status, 200);
    const liveSreekar = liveS2After.json.session.state.players.find(
      (p: any) => p.name === 'Sreekar'
    );
    assert.equal(liveSreekar?.status, 'SOLD');
    assert.equal(liveSreekar?.soldPrice, 30 * CR);

    const snapS2 = transact.json.snapshot as LeagueSnapshot;
    const canonicalS2 = getCanonicalTournamentComputed(snapS2, s2Id);
    assert.equal(canonicalS2.financialSummary.totalSpentInr, 30 * CR);
    assert.equal(canonicalS2.financialSummary.remainingPoolInr, 170 * CR);

    // Game Analytics for Season 2 must ONLY contain Season 2's 5 UPCOMING matches — zero Season 1 leak!
    const gaS2 = leagueSnapshotToGameAnalyticsState(snapS2, s2Id);
    assert.equal(gaS2.matches.length, 5);
    assert.ok(
      gaS2.matches.every(
        (m) =>
          m.status === 'UPCOMING' &&
          m.winnerId === null &&
          m.playerStats.every((ps) => ps.eliminations === null && ps.damageDealt === null)
      )
    );
    assert.equal(gaS2.players.length, 3); // Arpit (cap), Ajay (cap), Sreekar (sold)
  } finally {
    server.close();
    db.close();
  }
});

test('Multi-Client Simultaneous SSE Synchronization & Gzip Response Compression', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');

  const connectSseClient = () =>
    new Promise<{ events: any[]; close: () => void }>((resolve, reject) => {
      const events: any[] = [];
      const req = http.get(`${baseUrl}/api/events`, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Unexpected SSE status ${res.statusCode}`));
          return;
        }
        let buf = '';
        let resolved = false;
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buf += chunk;
          const frames = buf.split('\n\n');
          buf = frames.pop() ?? '';
          for (const frame of frames) {
            for (const line of frame.split('\n')) {
              if (line.startsWith('data: ')) {
                events.push(JSON.parse(line.slice(6)));
              }
            }
          }
          if (!resolved && events.some((e) => e.type === 'league:connected')) {
            resolved = true;
            resolve({
              events,
              close: () => {
                req.destroy();
                res.destroy();
              },
            });
          }
        });
      });
      req.on('error', () => {
        // Closed intentionally on cleanup
      });
    });

  const c1 = await connectSseClient();
  const c2 = await connectSseClient();
  const c3 = await connectSseClient();

  try {
    // 1. Verify all 3 simultaneous clients are registered on /api/health
    const healthRes = await reqJson(baseUrl, '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.clients, 3);

    // 2. Verify gzip compression on /api/league/snapshot
    const gzipMetrics = await new Promise<{
      encoding: string | undefined;
      compressedBytes: number;
      rawBytes: number;
    }>((resolve, reject) => {
      http
        .get(`${baseUrl}/api/league/snapshot`, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (d) => chunks.push(d));
          res.on('end', () => {
            const gz = Buffer.concat(chunks);
            const raw = zlib.gunzipSync(gz);
            JSON.parse(raw.toString('utf8'));
            resolve({
              encoding: res.headers['content-encoding'],
              compressedBytes: gz.length,
              rawBytes: raw.length,
            });
          });
        })
        .on('error', reject);
    });
    assert.equal(gzipMetrics.encoding, 'gzip');
    assert.ok(gzipMetrics.compressedBytes < gzipMetrics.rawBytes * 0.5);

    // 3. Trigger an admin mutation & verify ALL 3 simultaneous SSE clients receive the broadcast!
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(login.status, 200);
    const token = login.json.token;

    const CR = 10_000_000;
    const mutRes = await reqJson(baseUrl, '/api/players/player_vansh/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 14 * CR, reason: 'SSE Multi-Client Sync Verification' },
    });
    assert.equal(mutRes.status, 200);

    // Wait briefly for socket delivery across all 3 listeners
    await new Promise((r) => setTimeout(r, 120));
    for (const [idx, client] of [c1, c2, c3].entries()) {
      assert.ok(
        client.events.some((e) => e.type === 'valuation:updated'),
        `SSE client ${idx + 1} did not receive valuation:updated event`
      );
    }

    // 4. Close 1 client cleanly and verify health reports 2 active clients while remaining 2 keep receiving events
    c1.close();
    await new Promise((r) => setTimeout(r, 80));
    const afterDrop = await reqJson(baseUrl, '/api/health');
    assert.equal(afterDrop.json.clients, 2);

    const mut2 = await reqJson(baseUrl, '/api/players/player_sai/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 16 * CR, reason: 'Second SSE Check After Client Drop' },
    });
    assert.equal(mut2.status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(c2.events.filter((e) => e.type === 'valuation:updated').length, 2);
    assert.equal(c3.events.filter((e) => e.type === 'valuation:updated').length, 2);
  } finally {
    c1.close();
    c2.close();
    c3.close();
    server.close();
    db.close();
  }
});

test('Turso/libSQL Cross-Instance Serverless Persistence, Env Config & Error Handling', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sapl-turso-test-'));
  const libsqlFile = path.join(tmpDir, 'remote_turso_sim.sqlite');
  const tursoUrl = `file:${libsqlFile}`;
  const CR = 10_000_000;

  let lambdaA: Awaited<ReturnType<typeof createTursoSyncedDatabase>> | null = null;
  let lambdaB: Awaited<ReturnType<typeof createTursoSyncedDatabase>> | null = null;
  let srvA: http.Server | null = null;
  let srvB: http.Server | null = null;

  const prevUrl = process.env.TURSO_DATABASE_URL;
  const prevToken = process.env.TURSO_AUTH_TOKEN;
  const prevAdminPwd = process.env.ADMIN_PASSWORD;

  try {
    // 1. Verify missing TURSO_DATABASE_URL produces clear 503 JSON error (never phantom fake data)
    delete process.env.TURSO_DATABASE_URL;
    resetVercelAppCacheForTests();
    let errorStatus = 200;
    let errorBody: any = null;
    await handleVercelApiRequest({ method: 'GET', url: '/api/health', headers: {} } as any, {
      headersSent: false,
      status(code: number) {
        errorStatus = code;
        return this;
      },
      json(body: any) {
        errorBody = body;
        return this;
      },
      once() {
        return this;
      },
    } as any);
    assert.equal(errorStatus, 503);
    assert.ok(String(errorBody?.error || '').includes('TURSO_DATABASE_URL'));

    // 2. Initialize Lambda A & Lambda B sharing the exact same libSQL store (different local cache files!)
    process.env.ADMIN_PASSWORD = 'VercelProdPassword!99';
    lambdaA = await createTursoSyncedDatabase({
      tursoUrl,
      localCachePath: path.join(tmpDir, 'lambdaA_cache.sqlite'),
      seedSourceDbPath: path.join(tmpDir, 'nonexistent_seed.sqlite'),
    });
    const appA = createApp(lambdaA.db, { tursoSync: lambdaA.syncManager });
    srvA = await new Promise<http.Server>((resolve) => {
      const s = appA.listen(0, '127.0.0.1', () => resolve(s));
    });
    const portA = (srvA.address() as any).port;
    const baseA = `http://127.0.0.1:${portA}`;

    lambdaB = await createTursoSyncedDatabase({
      tursoUrl,
      localCachePath: path.join(tmpDir, 'lambdaB_cache.sqlite'),
    });
    const appB = createApp(lambdaB.db, { tursoSync: lambdaB.syncManager });
    srvB = await new Promise<http.Server>((resolve) => {
      const s = appB.listen(0, '127.0.0.1', () => resolve(s));
    });
    const portB = (srvB.address() as any).port;
    const baseB = `http://127.0.0.1:${portB}`;

    // Verify Season 1 preserved cleanly on Turso/libSQL & ADMIN_PASSWORD env override works
    const hA = await reqJson(baseA, '/api/health');
    assert.equal(hA.status, 200);
    assert.equal(hA.json.db, 'turso-libsql');

    const loginA = await reqJson(baseA, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'VercelProdPassword!99' },
    });
    assert.equal(loginA.status, 200);
    const token = loginA.json.token;

    // 3. Mutate via Lambda A -> commits to libSQL -> verify Lambda B sees it automatically on next request!
    const overrideRes = await reqJson(baseA, '/api/players/player_sreekar/market-override', {
      method: 'POST',
      token,
      body: { overridePriceInr: 28 * CR, reason: 'Cross-Lambda Turso Persistence Check' },
    });
    assert.equal(overrideRes.status, 200);

    const snapFromB = await reqJson(baseB, '/api/league/snapshot');
    assert.equal(snapFromB.status, 200);
    const sreekarB = (snapFromB.json as LeagueSnapshot).players.find(
      (p) => p.id === 'player_sreekar'
    );
    assert.equal(sreekarB?.currentBasePriceInr, 28 * CR);

    // Season 1 ₹145 Cr spend preserved untouched across lambdas!
    const s1ComputedB = getCanonicalTournamentComputed(snapFromB.json as LeagueSnapshot, 'tour_spl_s1');
    assert.equal(s1ComputedB.financialSummary.totalSpentInr, 145 * CR);
  } finally {
    srvA?.close();
    srvB?.close();
    lambdaA?.close();
    lambdaB?.close();
    if (prevUrl !== undefined) process.env.TURSO_DATABASE_URL = prevUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (prevToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (prevAdminPwd !== undefined) process.env.ADMIN_PASSWORD = prevAdminPwd;
    else delete process.env.ADMIN_PASSWORD;
    resetVercelAppCacheForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Purchase-Price-Anchored Valuation Lifecycle, Non-Compounding Match Re-Saves & Season 2 Carryover', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');
  const CR = 10_000_000;
  try {
    // 1. Verify Season 1 winning purchase prices are untouched AND serve as APPROVED valuation anchors
    const res1 = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(res1.status, 200);
    const s1 = res1.json as LeagueSnapshot;

    const expectedS1Paid: Record<string, { base: number; paid: number; minMarket: number }> = {
      player_ankur: { base: 25 * CR, paid: 44 * CR, minMarket: 44 * CR },
      player_harsh: { base: 10 * CR, paid: 22 * CR, minMarket: 22 * CR },
      player_sreekar: { base: 20 * CR, paid: 20 * CR, minMarket: 20 * CR },
      player_manish: { base: 8 * CR, paid: 17 * CR, minMarket: 17 * CR },
      player_sai: { base: 15 * CR, paid: 15 * CR, minMarket: 15 * CR },
      player_vansh: { base: 10 * CR, paid: 10 * CR, minMarket: 10 * CR },
      player_deepak: { base: 5 * CR, paid: 10 * CR, minMarket: 10 * CR },
      player_prashanth: { base: 5 * CR, paid: 7 * CR, minMarket: 7 * CR },
    };

    for (const [pid, exp] of Object.entries(expectedS1Paid)) {
      const roster = s1.rosters.find((r) => r.tournamentId === 'tour_spl_s1' && r.playerId === pid)!;
      assert.equal(roster.auctionBasePriceInr, exp.base);
      assert.equal(roster.purchasePriceInr, exp.paid);
      const val = s1.valuations.find(
        (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === pid && v.status === 'APPROVED'
      )!;
      assert.ok(val, `Missing APPROVED valuation for ${pid}`);
      assert.equal(val.oldBasePriceInr, exp.base, `${pid} Season 1 closure valuation must anchor at original base price!`);
    }

    const s1HarshPlayer = s1.players.find((p) => p.id === 'player_harsh')!;
    const s1AnkurPlayer = s1.players.find((p) => p.id === 'player_ankur')!;
    const s1SreekarPlayer = s1.players.find((p) => p.id === 'player_sreekar')!;
    const s1PrashanthPlayer = s1.players.find((p) => p.id === 'player_prashanth')!;
    assert.ok((s1AnkurPlayer.season1FinalMarketInr ?? 0) > 25 * CR); // Preserved S1 market above original base!
    assert.ok((s1HarshPlayer.season1FinalMarketInr ?? 0) > 10 * CR); // Preserved S1 market above original base!
    assert.ok((s1SreekarPlayer.season1FinalMarketInr ?? 0) > 20 * CR); // Preserved S1 market above original base!
    assert.ok((s1PrashanthPlayer.season1FinalMarketInr ?? 0) < 5 * CR); // Preserved S1 market below original base!

    // Season 1 captains have ₹5 Cr original base + relative change% preserved in S1, and compressed into S2 tiers
    const ajayPlayer = s1.players.find((p) => p.id === 'player_ajay')!;
    const arpitPlayer = s1.players.find((p) => p.id === 'player_arpit')!;
    assert.equal(ajayPlayer.tierLabel, 'GOLD');
    assert.equal(arpitPlayer.tierLabel, 'BRONZE');
    assert.equal(ajayPlayer.initialBasePriceInr, 5 * CR);
    assert.equal(arpitPlayer.initialBasePriceInr, 5 * CR);

    const ajayVal = s1.valuations.find(
      (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === 'player_ajay' && v.status === 'APPROVED'
    )!;
    assert.equal(ajayVal.oldBasePriceInr, 5 * CR);
    assert.ok((ajayPlayer.season1FinalMarketInr ?? 0) < 5 * CR);

    // 2. Save Match 3 in Season 1 -> anchors MUST remain 25 / 10 / 20 Cr (ZERO compounding on previous gain!)
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(login.status, 200);
    const token = login.json.token;

    const m3 = s1.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 3)!;
    const m3Save = await reqJson(baseUrl, `/api/matches/${m3.id}`, {
      method: 'PUT',
      token,
      body: {
        status: 'COMPLETED',
        published: true,
        winnerTeamId: 'intrepid',
        mvpPlayerIds: ['player_ankur'],
        performances: [
          { playerId: 'player_ankur', teamId: 'intrepid', eliminations: 16 },
          { playerId: 'player_harsh', teamId: 'intrepid', eliminations: 14 },
          { playerId: 'player_sreekar', teamId: 'ace', eliminations: 10 },
        ],
      },
    });
    assert.equal(m3Save.status, 200);
    const snapAfterM3 = m3Save.json.snapshot as LeagueSnapshot;
    const ankurM3Val = snapAfterM3.valuations.find(
      (v) => v.matchId === m3.id && v.playerId === 'player_ankur' && v.status === 'APPROVED'
    )!;
    assert.equal(ankurM3Val.oldBasePriceInr, 25 * CR); // Original base anchor, ZERO compounding!

    // Save Season 1 final current market price for Sreekar before starting a fresh tournament
    const s1FinalSreekarMarket = snapAfterM3.players.find((p) => p.id === 'player_sreekar')!.currentBasePriceInr;

    // 3. Start custom future Season -> Auction lot & opening base MUST carry over final market price!
    const createS2 = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: {
        name: 'SAPL Carryover Season 2 Custom',
        season: 'Season 2 Test',
        format: 'Best of 5 • First to 3 Wins',
        totalMatches: 5,
        winsToChampionship: 3,
        defaultPurseInr: 100 * CR,
        maxDraftedPerTeam: 4,
        teamAssignments: [
          { teamId: 'ace', captainPlayerId: 'player_arpit', budgetInr: 100 * CR },
          { teamId: 'intrepid', captainPlayerId: 'player_ajay', budgetInr: 100 * CR },
        ],
      },
    });
    assert.equal(createS2.status, 201);
    const s2Id = createS2.json.tournamentId as string;

    const aucS2 = await reqJson(baseUrl, '/api/auctions', {
      method: 'POST',
      token,
      body: { tournamentId: s2Id, name: 'Season 2 Draft' },
    });
    assert.equal(aucS2.status, 201);
    const aucS2Id = aucS2.json.auctionId as string;
    const aucS2Snap = aucS2.json.snapshot as LeagueSnapshot;
    const s2SreekarLot = aucS2Snap.auctionLots.find(
      (l) => l.auctionId === aucS2Id && l.playerId === 'player_sreekar'
    )!;
    assert.equal(s2SreekarLot.basePriceInr, s1FinalSreekarMarket);

    // 4. Captain purchases Sreekar in Season 2 Test for ₹32 Cr -> valuation anchors from Season 2 opening base price (`s1FinalSreekarMarket`)
    const buySreekarS2 = await reqJson(
      baseUrl,
      `/api/auctions/${aucS2Id}/lots/${s2SreekarLot.id}/transact`,
      {
        method: 'POST',
        token,
        body: { status: 'SOLD', winningTeamId: 'ace', purchasePriceInr: 32 * CR },
      }
    );
    assert.equal(buySreekarS2.status, 200);
    const s2AfterBuy = buySreekarS2.json.snapshot as LeagueSnapshot;

    // Verify 3 separate price columns on PlayerValueAnalytics for Season 2 Test before Match 1
    const s2PlayerAnalyticsPre = computePlayerValueAnalytics(s2AfterBuy, s2Id);
    const s2SreekarPre = s2PlayerAnalyticsPre.find((p) => p.player.id === 'player_sreekar')!;
    assert.equal(s2SreekarPre.previousTournamentBasePriceInr, 170_800_000); // Previous tournament (S2) opening base
    assert.equal(s2SreekarPre.auctionBasePriceInr, s1FinalSreekarMarket); // Season 2 opening base
    assert.equal(s2SreekarPre.actualPurchasePriceInr, 32 * CR); // Season 2 winning bid

    const s2M1 = s2AfterBuy.matches.find((m) => m.tournamentId === s2Id && m.matchNumber === 1)!;
    const s2M1Save = await reqJson(baseUrl, `/api/matches/${s2M1.id}`, {
      method: 'PUT',
      token,
      body: {
        status: 'COMPLETED',
        published: true,
        winnerTeamId: 'ace',
        mvpPlayerIds: ['player_sreekar'],
        performances: [
          { playerId: 'player_sreekar', teamId: 'ace', eliminations: 20 },
          { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 4 },
        ],
      },
    });
    assert.equal(s2M1Save.status, 200);
    const s2PostMatch = s2M1Save.json.snapshot as LeagueSnapshot;
    const s2SreekarVal = s2PostMatch.valuations.find(
      (v) => v.tournamentId === s2Id && v.playerId === 'player_sreekar' && v.status === 'APPROVED'
    )!;
    assert.equal(s2SreekarVal.oldBasePriceInr, s1FinalSreekarMarket); // Anchored from opening base price!

    // Season 1 Sreekar purchase price (20 Cr) & Ankur purchase price (44 Cr) MUST remain untouched!
    assert.equal(
      s2PostMatch.rosters.find((r) => r.tournamentId === 'tour_spl_s1' && r.playerId === 'player_sreekar')!.purchasePriceInr,
      20 * CR
    );
    assert.equal(
      s2PostMatch.rosters.find((r) => r.tournamentId === 'tour_spl_s1' && r.playerId === 'player_ankur')!.purchasePriceInr,
      44 * CR
    );
    assert.equal(s1SreekarPlayer.initialBasePriceInr, 20 * CR);
  } finally {
    server.close();
    db.close();
  }
});

test('Relative Exponential Player Market Model: Exact Formula, Median Benchmark, Downward Movements, Missing Stats & Determinism', async () => {
  const CR = 10_000_000;
  // 1. Verify exact formula outputs on ₹20 Cr anchor & Median = 50 (no arbitrary % caps)
  const cases = [
    { score: 90, expectedPct: 31.95, expectedInr: 263_900_000 }, // ₹26.39 Cr
    { score: 75, expectedPct: 18.92, expectedInr: 237_800_000 }, // ₹23.78 Cr
    { score: 50, expectedPct: 0, expectedInr: 200_000_000 }, // ₹20.00 Cr
    { score: 35, expectedPct: -9.87, expectedInr: 180_300_000 }, // ₹18.03 Cr
    { score: 20, expectedPct: -18.77, expectedInr: 162_500_000 }, // ₹16.25 Cr
  ];
  for (const c of cases) {
    const out = computeRelativeMarketPrice({
      anchorPriceInr: 20 * CR,
      playerScore: c.score,
      tournamentMedianScore: 50,
    });
    assert.equal(out.changePct, c.expectedPct, `Pct mismatch for score ${c.score}`);
    assert.equal(out.newMarketPriceInr, c.expectedInr, `Price mismatch for score ${c.score}`);
    assert.ok(out.newMarketPriceInr >= 0);
  }

  // Median helper handles both odd and even pool counts accurately
  assert.equal(computeTournamentMedian([90, 20, 50]), 50);
  assert.equal(computeTournamentMedian([10, 40, 60, 90]), 50);

  // 2. Verify live Season 1 database records against relative formula
  const { db, server, baseUrl } = await startTestServer(':memory:');
  try {
    const pub = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(pub.status, 200);
    const snap = pub.json as LeagueSnapshot;
    const activeVals = snap.valuations.filter(
      (v) => v.tournamentId === 'tour_spl_s1' && v.status === 'APPROVED'
    );
    assert.equal(activeVals.length, 10);

    // Every active valuation must carry formulaVersion, median, anchor, and both UP & DOWN movements
    assert.ok(activeVals.some((v) => v.changePct > 0 && v.trendDirection === 'RISING'));
    assert.ok(activeVals.some((v) => v.changePct < 0 && v.trendDirection === 'FALLING'));
    for (const v of activeVals) {
      assert.equal(v.formulaVersion, VALUATION_FORMULA_VERSION);
      assert.ok(typeof v.tournamentMedianScore === 'number' && v.tournamentMedianScore > 0);
      assert.ok(typeof v.valuationAnchorInr === 'number' && v.valuationAnchorInr > 0);
      assert.ok((v.finalBasePriceInr ?? 0) >= 0);
    }

    // 3. Register a new player with ZERO verified matches -> retains explicit initial price (never treated as 0 perf or included in median)
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    assert.equal(login.status, 200);
    const token = login.json.token;

    const regIdle = await reqJson(baseUrl, '/api/players', {
      method: 'POST',
      token,
      body: { name: 'BenchPlayer', ign: 'TAxBench', basePriceInr: 12 * CR },
    });
    assert.equal(regIdle.status, 201);
    const idleId = regIdle.json.playerId as string;

    // Trigger Match 3 with missing/null stats for BenchPlayer & telemetry only for Sreekar/Ajay ->
    // Median uses ALL 10 eligible Season 1 players (NOT just Sreekar & Ajay!), excludes BenchPlayer,
    // recalculates ALL 10 eligible players, and preserves BenchPlayer at ₹12 Cr!
    const m3 = snap.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 3)!;
    const m3Save = await reqJson(baseUrl, `/api/matches/${m3.id}`, {
      method: 'PUT',
      token,
      body: {
        status: 'COMPLETED',
        published: true,
        winnerTeamId: 'intrepid',
        mvpPlayerIds: ['player_ajay'],
        performances: [
          { playerId: 'player_sreekar', teamId: 'ace', eliminations: 2 },
          { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 20 },
          { playerId: idleId, teamId: 'ace', eliminations: null },
        ],
      },
    });
    assert.equal(m3Save.status, 200);
    const postM3 = m3Save.json.snapshot as LeagueSnapshot;

    // BenchPlayer (null eliminations) MUST retain ₹12 Cr untouched!
    assert.equal(postM3.players.find((p) => p.id === idleId)!.currentBasePriceInr, 12 * CR);

    // Players who didn't play in Match 3 (e.g. Harsh, Ankur) STILL got recalculated against the new 10-player tournament median!
    const harshM3Val = postM3.valuations.find(
      (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === 'player_harsh' && v.status === 'APPROVED'
    )!;
    assert.equal(harshM3Val.matchId, m3.id);

    // 4. Determinism: identical inputs produce 100% identical outputs
    const s1Completed = postM3.matches.filter(
      (m) => m.tournamentId === 'tour_spl_s1' && m.status === 'COMPLETED' && m.published
    );
    const run1 = calculatePostMatchValuationProposals(postM3.players, s1Completed, postM3.rules, undefined, {
      currentTournament: postM3.tournaments.find((t) => t.id === 'tour_spl_s1'),
      allTournaments: postM3.tournaments,
      allCompletedMatches: postM3.matches,
      rosters: postM3.rosters,
      auctionLots: postM3.auctionLots,
    });
    const run2 = calculatePostMatchValuationProposals(postM3.players, s1Completed, postM3.rules, undefined, {
      currentTournament: postM3.tournaments.find((t) => t.id === 'tour_spl_s1'),
      allTournaments: postM3.tournaments,
      allCompletedMatches: postM3.matches,
      rosters: postM3.rosters,
      auctionLots: postM3.auctionLots,
    });
    assert.deepEqual(run1, run2);
  } finally {
    server.close();
    db.close();
  }
});

test('Season 1 Match 3 Official Import: Exact/Alias IGN Resolution, Zero Duplication, 2–1 Series Lead & 4-Factor Recalculation', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');
  try {
    const res = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(res.status, 200);
    const snap = res.json as LeagueSnapshot;

    // 1. Verify no duplicate players and all 10 Match 3 IGNs resolve cleanly
    assert.equal(snap.players.length, 10);
    for (const row of SEASON1_MATCH3_SCREENSHOT_ROWS) {
      const resolved = resolvePlayerByIgn(snap.players, row.inputIgn);
      assert.equal(resolved.matched, true, `Expected IGN ${row.inputIgn} to resolve`);
      assert.ok(resolved.playerId);
    }
    assert.equal(resolvePlayerByIgn(snap.players, 'OGxVanSH').playerId, 'player_vansh');
    assert.equal(resolvePlayerByIgn(snap.players, 'TAxUNBID').playerId, 'player_arpit');
    assert.equal(resolvePlayerByIgn(snap.players, 'UnknownRandomIGN').matched, false);

    // 2. Verify Season 1 COMPLETED Best of 7 state (4–1 Team Ace), M1–M5 completed, M6–M7 NOT_PLAYED
    const s1Computed = getCanonicalTournamentComputed(snap, 'tour_spl_s1');
    assert.equal(s1Computed.seriesScore.teamAId, 'ace');
    assert.equal(s1Computed.seriesScore.teamBId, 'intrepid');
    assert.equal(s1Computed.seriesScore.teamAWins, 4);
    assert.equal(s1Computed.seriesScore.teamBWins, 1);
    assert.equal(s1Computed.seriesScore.completedMatches, 5);
    assert.equal(s1Computed.seriesScore.postponedMatches, 0);
    assert.equal(s1Computed.seriesScore.upcomingMatches, 0);
    assert.equal(s1Computed.seriesScore.remainingMatches, 0);
    assert.equal(s1Computed.seriesScore.totalEliminations, 467);

    const m3 = snap.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 3)!;
    assert.equal(m3.status, 'COMPLETED');
    assert.equal(m3.winnerTeamId, 'ace');
    assert.deepEqual(m3.mvpPlayerIds, ['player_sreekar']);
    assert.equal(m3.performances.length, 10);

    const perfByPlayer = new Map(m3.performances.map((p) => [p.playerId, p]));
    assert.deepEqual(
      {
        e: perfByPlayer.get('player_sreekar')?.eliminations,
        a: perfByPlayer.get('player_sreekar')?.assists,
        s: perfByPlayer.get('player_sreekar')?.survivalTimeSeconds,
        d: perfByPlayer.get('player_sreekar')?.damageDealt,
        te: perfByPlayer.get('player_sreekar')?.timesEliminated,
        dt: perfByPlayer.get('player_sreekar')?.damageTaken,
      },
      { e: 20, a: 4, s: 1777, d: 2509, te: null, dt: null }
    );
    assert.deepEqual(
      {
        e: perfByPlayer.get('player_arpit')?.eliminations,
        a: perfByPlayer.get('player_arpit')?.assists,
        s: perfByPlayer.get('player_arpit')?.survivalTimeSeconds,
        d: perfByPlayer.get('player_arpit')?.damageDealt,
      },
      { e: 4, a: 10, s: 1928, d: 1962 }
    );

    // 3. Verify 4-factor valuation rows reflect Matches 1–5 without damage/assists/survival weights
    const sreekarVal = snap.valuations.find(
      (v) => v.tournamentId === 'tour_spl_s1' && v.playerId === 'player_sreekar' && v.status === 'APPROVED'
    )!;
    assert.ok(sreekarVal);
    assert.equal(sreekarVal.breakdown.matchesPlayed, 5);
    assert.equal(snap.rules.elimWeight, 40);
    assert.equal(snap.rules.priorRecordWeight, 25);
    assert.equal(snap.rules.matchMvpWeight, 15);
    assert.equal(snap.rules.overallMvpWeight, 20);
    assert.equal(sreekarVal.breakdown.effectiveWeightsPct.eliminations, 40);
    assert.equal(sreekarVal.breakdown.effectiveWeightsPct.priorRecord, 25);
    assert.equal(sreekarVal.breakdown.effectiveWeightsPct.matchMvp, 15);
    assert.equal(sreekarVal.breakdown.effectiveWeightsPct.overallMvp, 20);
  } finally {
    server.close();
    db.close();
  }
});

test('Season 1 Match 4 Official Import: Overlapping Screenshot Deduplication, Team 2=ACE Resolution & 4-Factor Update', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');
  try {
    // 1. Overlapping rows (TAxKabooM + TAxAjuu appearing identically in both screenshots) deduplicate cleanly
    const overlapped = [
      ...SEASON1_MATCH4_SCREENSHOT_ROWS,
      { inputIgn: 'TAxKabooM', eliminations: 3, assists: 11, timesEliminated: 12, damageDealt: 1544, damageTaken: 3636 },
      { inputIgn: 'TAxAjuu', eliminations: 6, assists: 8, timesEliminated: 7, damageDealt: 1365, damageTaken: 2518 },
    ];
    const dedup = deduplicateScreenshotRows(overlapped);
    assert.equal(dedup.rows.length, 10);
    assert.deepEqual(dedup.duplicateIgnsIgnored, ['TAxKabooM', 'TAxAjuu']);

    // Conflicting duplicate stats must throw instead of silently overwriting
    assert.throws(
      () =>
        deduplicateScreenshotRows([
          ...SEASON1_MATCH4_SCREENSHOT_ROWS,
          { inputIgn: 'TAxKabooM', eliminations: 99, assists: 11, timesEliminated: 12, damageDealt: 1544, damageTaken: 3636 },
        ]),
      /Conflicting duplicate screenshot stats/
    );

    // Re-running import with overlapped rows remains 100% idempotent (exactly 10 rows, no duplicates)
    const reimport = applySeason1Match4Result(db, { inputRows: overlapped, syncValuations: false });
    assert.equal(reimport.applied, true);
    assert.equal(reimport.matchedCount, 10);
    assert.deepEqual(reimport.duplicateIgnsIgnored, ['TAxKabooM', 'TAxAjuu']);

    const res = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(res.status, 200);
    const snap = res.json as LeagueSnapshot;
    assert.equal(snap.players.length, 10);

    const m4 = snap.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 4)!;
    assert.equal(m4.status, 'COMPLETED');
    assert.equal(m4.winnerTeamId, 'ace');
    assert.deepEqual(m4.mvpPlayerIds, ['player_sreekar']);
    assert.equal(m4.performances.length, 10);

    // Player-team assignments match existing Season 1 rosters (never inverted by Room Team 2/1 slots)
    const m4ByPlayer = new Map(m4.performances.map((p) => [p.playerId, p]));
    assert.equal(m4ByPlayer.get('player_sai')?.teamId, 'ace');
    assert.equal(m4ByPlayer.get('player_ajay')?.teamId, 'intrepid');
    assert.equal(m4ByPlayer.get('player_vansh')?.teamId, 'ace');
    assert.equal(m4ByPlayer.get('player_ankur')?.teamId, 'intrepid');

    // Exact telemetry preserved & unavailable survivalTimeSeconds kept NULL
    assert.deepEqual(
      {
        e: m4ByPlayer.get('player_ankur')?.eliminations,
        a: m4ByPlayer.get('player_ankur')?.assists,
        te: m4ByPlayer.get('player_ankur')?.timesEliminated,
        dd: m4ByPlayer.get('player_ankur')?.damageDealt,
        dt: m4ByPlayer.get('player_ankur')?.damageTaken,
        s: m4ByPlayer.get('player_ankur')?.survivalTimeSeconds,
      },
      { e: 11, a: 15, te: 7, dd: 4154, dt: 1777, s: null }
    );
    assert.deepEqual(
      {
        e: m4ByPlayer.get('player_vansh')?.eliminations,
        a: m4ByPlayer.get('player_vansh')?.assists,
        te: m4ByPlayer.get('player_vansh')?.timesEliminated,
        dd: m4ByPlayer.get('player_vansh')?.damageDealt,
        dt: m4ByPlayer.get('player_vansh')?.damageTaken,
      },
      { e: 14, a: 5, te: 8, dd: 4111, dt: 2983 }
    );

    const s1Computed = getCanonicalTournamentComputed(snap, 'tour_spl_s1');
    assert.equal(s1Computed.financialSummary.totalSpentInr, 145 * 10_000_000);
    assert.equal(s1Computed.seriesScore.teamAWins, 4);
    assert.equal(s1Computed.seriesScore.teamBWins, 1);
    assert.equal(s1Computed.seriesScore.totalEliminations, 467);
    assert.equal(s1Computed.leaderboard[0].player.name, 'Sreekar');
    assert.equal(s1Computed.leaderboard[0].totalEliminations, 75);
    assert.equal(s1Computed.leaderboard[0].mvpCount, 3);
    assert.equal(s1Computed.leaderboard[1].player.name, 'Vansh');
    assert.equal(s1Computed.leaderboard[1].totalEliminations, 63);
  } finally {
    server.close();
    db.close();
  }
});

test('Season 1 Match 5 & Best of 7 Championship Conclusion: 4–1 Title, 5 MVPs, Unavailable Damage, Obscured Manish & M6–M7 NOT_PLAYED', async () => {
  const { db, server, baseUrl } = await startTestServer(':memory:');
  try {
    // Re-running finalization must remain strictly idempotent
    assert.equal(SEASON1_MATCH5_SCREENSHOT_ROWS.length, 10);
    const rerun = finalizeSeason1Match5AndChampionship(db, { syncValuations: false });
    assert.equal(rerun.applied, true);
    assert.equal(rerun.matchedCount, 10);
    assert.deepEqual(rerun.unavailableStatIgns, ['Daddy Manish']);
    assert.deepEqual(rerun.matchesMarkedNotPlayed, [6, 7]);

    const res = await reqJson(baseUrl, '/api/league/snapshot');
    assert.equal(res.status, 200);
    const snap = res.json as LeagueSnapshot;

    // 1. Tournament Best of 7 COMPLETED, Champion Team Ace, Official Season 1 MVP: Sreekar
    const tour = snap.tournaments.find((t) => t.id === 'tour_spl_s1')!;
    assert.equal(tour.status, 'COMPLETED');
    assert.equal(tour.totalMatches, 7);
    assert.equal(tour.winsToChampionship, 4);
    assert.equal(tour.championTeamId, 'ace');
    assert.equal(tour.overallMvpPlayerId, 'player_sreekar');
    assert.match(tour.format, /Best of 7/);

    // 2. Match 5 exact telemetry (damage strictly NULL, Daddy Manish eliminations strictly NULL)
    const s1Matches = snap.matches.filter((m) => m.tournamentId === 'tour_spl_s1').sort((a, b) => a.matchNumber - b.matchNumber);
    assert.equal(s1Matches.length, 7);
    assert.deepEqual(
      s1Matches.map((m) => m.status),
      ['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'NOT_PLAYED', 'NOT_PLAYED']
    );
    assert.deepEqual(s1Matches[0].mvpPlayerIds, ['player_sreekar']);
    assert.deepEqual(s1Matches[1].mvpPlayerIds, ['player_harsh']);
    assert.deepEqual(s1Matches[2].mvpPlayerIds, ['player_sreekar']);
    assert.deepEqual(s1Matches[3].mvpPlayerIds, ['player_sreekar']);
    assert.deepEqual(s1Matches[4].mvpPlayerIds, ['player_sai']);

    const m5 = s1Matches[4];
    assert.equal(m5.winnerTeamId, 'ace');
    assert.equal(m5.performances.length, 10);
    for (const p of m5.performances) {
      assert.equal(p.damageDealt, null, `Match 5 damage must remain null for ${p.playerId}`);
    }
    const m5ByPlayer = new Map(m5.performances.map((p) => [p.playerId, p]));
    assert.equal(m5ByPlayer.get('player_sai')?.eliminations, 11);
    assert.equal(m5ByPlayer.get('player_prashanth')?.eliminations, 5);
    assert.equal(m5ByPlayer.get('player_sreekar')?.eliminations, 9);
    assert.equal(m5ByPlayer.get('player_arpit')?.eliminations, 9);
    assert.equal(m5ByPlayer.get('player_vansh')?.eliminations, 10);
    assert.equal(m5ByPlayer.get('player_ajay')?.eliminations, 6);
    assert.equal(m5ByPlayer.get('player_deepak')?.eliminations, 4);
    assert.equal(m5ByPlayer.get('player_ankur')?.eliminations, 6);
    assert.equal(m5ByPlayer.get('player_harsh')?.eliminations, 7);
    assert.equal(m5ByPlayer.get('player_manish')?.eliminations, null);

    // 3. Matches 6 & 7 have zero performances and are never counted in team wins/losses or eliminations
    assert.equal(s1Matches[5].performances.length, 0);
    assert.equal(s1Matches[6].performances.length, 0);
    const s1Computed = getCanonicalTournamentComputed(snap, 'tour_spl_s1');
    assert.equal(s1Computed.teams.find((t) => t.team.id === 'ace')?.wins, 4);
    assert.equal(s1Computed.teams.find((t) => t.team.id === 'ace')?.losses, 1);
    assert.equal(s1Computed.teams.find((t) => t.team.id === 'intrepid')?.wins, 1);
    assert.equal(s1Computed.teams.find((t) => t.team.id === 'intrepid')?.losses, 4);
    assert.equal(s1Computed.seriesScore.totalEliminations, 467);
    assert.equal(s1Computed.seriesScore.remainingMatches, 0);
    assert.equal(s1Computed.leaderboard.find((r) => r.player.id === 'player_manish')?.totalEliminations, 36);
    assert.equal(s1Computed.leaderboard.find((r) => r.player.id === 'player_sai')?.mvpCount, 1);

    // 4. Verify Seeded Season 1 Closure + Reconciled Official Season 2 Auction (₹108.49 Cr, 8/8 Sold)
    const closedRes = await reqJson(baseUrl, '/api/league/snapshot');
    const closedSnap = closedRes.json as LeagueSnapshot;

    const expectedS2TeamByPlayer: Record<string, { team: string; role: 'CAPTAIN' | 'DRAFTED'; rosterStatus: 'CAPTAIN' | 'ASSIGNED'; paid: number }> = {
      player_sai: { team: 'ace', role: 'CAPTAIN', rosterStatus: 'CAPTAIN', paid: 0 },
      player_deepak: { team: 'intrepid', role: 'CAPTAIN', rosterStatus: 'CAPTAIN', paid: 0 },
      player_sreekar: { team: 'ace', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 280_800_000 },
      player_ankur: { team: 'intrepid', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 218_200_000 },
      player_vansh: { team: 'intrepid', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 151_100_000 },
      player_harsh: { team: 'ace', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 122_700_000 },
      player_prashanth: { team: 'intrepid', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 96_000_000 },
      player_manish: { team: 'ace', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 86_000_000 },
      player_ajay: { team: 'intrepid', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 65_300_000 },
      player_arpit: { team: 'ace', role: 'DRAFTED', rosterStatus: 'ASSIGNED', paid: 64_800_000 },
    };

    for (const p of closedSnap.players) {
      const exp = expectedS2TeamByPlayer[p.id]!;
      assert.equal(p.activeTeamId, exp.team, `${p.name} activeTeamId mismatch`);
      assert.equal(p.rosterStatus, exp.rosterStatus, `${p.name} rosterStatus mismatch`);
      assert.equal(p.isActiveCaptain, exp.role === 'CAPTAIN');
    }

    const s1CapHist = closedSnap.captainHistory.filter((c) => c.tournamentId === 'tour_spl_s1');
    assert.equal(s1CapHist.length, 2);
    for (const ch of s1CapHist) {
      assert.equal(ch.status, 'HISTORICAL');
      assert.ok(ch.releasedAt);
    }

    // Season 1 captains verify ₹5 Cr S1 base + Season 2 compressed 5-tier classification
    const ajayClosed = closedSnap.players.find((p) => p.id === 'player_ajay')!;
    const arpitClosed = closedSnap.players.find((p) => p.id === 'player_arpit')!;
    assert.equal(ajayClosed.tierLabel, 'GOLD');
    assert.equal(arpitClosed.tierLabel, 'BRONZE');
    assert.equal(ajayClosed.initialBasePriceInr, 5 * CR);
    assert.equal(arpitClosed.initialBasePriceInr, 5 * CR);
    assert.equal(ajayClosed.season1FinalMarketInr, 45_500_000);
    assert.equal(arpitClosed.season1FinalMarketInr, 44_700_000);

    // Historical Season 1 rosters (10 rows) & ₹145 Cr auction lots MUST remain intact!
    assert.equal(closedSnap.rosters.filter((r) => r.tournamentId === 'tour_spl_s1').length, 10);
    assert.equal(closedSnap.auctionLots.filter((l) => l.tournamentId === 'tour_spl_s1' && l.status === 'SOLD').length, 8);

    // Season 2 LIVE state (Team Ace 1–0 INTREPID ESPORTS after Match 1, Best of 7, ₹70 Cr/team = ₹140 Cr)
    const s2Tour = closedSnap.tournaments.find((t) => t.id === 'tour_spl_s2')!;
    assert.ok(s2Tour);
    assert.equal(s2Tour.name, 'SheraaAss Premier League – Season 2');
    assert.equal(s2Tour.startDate, '2027-01-16');
    assert.equal(s2Tour.endDate, 'TBD');
    assert.equal(s2Tour.format, 'Best of 7 • First to 4 Wins');
    assert.equal(s2Tour.status, 'LIVE');
    assert.equal(s2Tour.defaultPurseInr, SEASON_2_PURSE_PER_TEAM_INR);
    assert.equal(s2Tour.maxDraftedPerTeam, 4);
    assert.equal(s2Tour.championTeamId, null);
    assert.equal(s2Tour.overallMvpPlayerId, null);

    // Verify Season 2 IGN updates with zero duplicate players
    assert.equal(closedSnap.players.length, 10);
    assert.equal(closedSnap.players.find((p) => p.id === 'player_sreekar')?.ign, 'TAxDusTieFTR');
    assert.equal(closedSnap.players.find((p) => p.id === 'player_prashanth')?.ign, 'TAxKanna3351t');
    assert.equal(closedSnap.players.find((p) => p.id === 'player_vansh')?.ign, 'OGxVanSH');

    const s2Teams = closedSnap.tournamentTeams.filter((t) => t.tournamentId === 'tour_spl_s2');
    assert.equal(s2Teams.length, 2);
    assert.equal(s2Teams.reduce((s, t) => s + t.budgetInr, 0), SEASON_2_TOTAL_PURSE_INR);
    const s2AceTeam = s2Teams.find((t) => t.teamId === 'ace')!;
    const s2IntTeam = s2Teams.find((t) => t.teamId === 'intrepid')!;
    assert.equal(s2AceTeam.captainPlayerId, 'player_sai');
    assert.equal(s2IntTeam.captainPlayerId, 'player_deepak');
    assert.equal(s2AceTeam.spentInr, 554_300_000);
    assert.equal(s2IntTeam.spentInr, 530_600_000);
    assert.equal(s2AceTeam.budgetInr - s2AceTeam.spentInr + (s2IntTeam.budgetInr - s2IntTeam.spentInr), 315_100_000);

    const s2Rosters = closedSnap.rosters.filter((r) => r.tournamentId === 'tour_spl_s2');
    assert.equal(s2Rosters.length, 10);
    assert.equal(s2Rosters.filter((r) => r.role === 'CAPTAIN' && r.purchasePriceInr === 0).length, 2);
    assert.equal(s2Rosters.filter((r) => r.role === 'DRAFTED').length, 8);

    const s2Matches = closedSnap.matches.filter((m) => m.tournamentId === 'tour_spl_s2');
    assert.equal(s2Matches.length, 7);
    const s2M1 = s2Matches.find((m) => m.matchNumber === 1)!;
    assert.equal(s2M1.status, 'COMPLETED');
    assert.equal(s2M1.winnerTeamId, 'ace');
    assert.deepEqual(s2M1.mvpPlayerIds, ['player_sreekar']);
    assert.equal(s2M1.performances.length, 10);
    assert.equal(
      s2M1.performances.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.eliminations ?? 0), 0),
      49
    );
    assert.equal(
      s2M1.performances.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.eliminations ?? 0), 0),
      47
    );
    for (const pf of s2M1.performances) {
      assert.equal(pf.damageDealt, null);
      assert.equal(pf.assists, null);
      assert.equal(pf.survivalTimeSeconds, null);
      assert.equal(pf.timesEliminated, null);
    }

    // Verify Season 2 Match 2 totals (Team Ace 67 kills / 55 assists / 13,848 dmg vs Intrepid 34 / 18 / 9,424)
    const s2M2 = s2Matches.find((m) => m.matchNumber === 2)!;
    assert.equal(s2M2.status, 'COMPLETED');
    assert.equal(s2M2.winnerTeamId, 'ace');
    assert.deepEqual(s2M2.mvpPlayerIds, ['player_harsh']);
    assert.equal(s2M2.performances.length, 10);
    assert.equal(
      s2M2.performances.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.eliminations ?? 0), 0),
      67
    );
    assert.equal(
      s2M2.performances.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.eliminations ?? 0), 0),
      34
    );
    assert.equal(
      s2M2.performances.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.damageDealt ?? 0), 0),
      13_848
    );
    assert.equal(
      s2M2.performances.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.damageDealt ?? 0), 0),
      9_424
    );

    // Idempotent re-run of applySeason2Match2Result must NEVER duplicate performances or change Match 1
    const { applySeason2Match2Result } = await import('../matchImport');
    applySeason2Match2Result(db);
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS c FROM match_player_performances WHERE match_id = 'match_s2_m2'`).get() as any).c,
      10
    );

    const s2Auc = closedSnap.auctions.find((a) => a.tournamentId === 'tour_spl_s2')!;
    assert.equal(s2Auc.status, 'COMPLETED');
    const s2Lots = closedSnap.auctionLots.filter((l) => l.tournamentId === 'tour_spl_s2');
    assert.equal(s2Lots.length, 8);
    assert.ok(!s2Lots.some((l) => l.playerId === 'player_sai' || l.playerId === 'player_deepak'));
    assert.equal(s2Lots.reduce((s, l) => s + (l.purchasePriceInr ?? 0), 0), 1_084_900_000);
    for (const lot of s2Lots) {
      const exp = expectedS2TeamByPlayer[lot.playerId]!;
      assert.equal(lot.status, 'SOLD');
      assert.equal(lot.purchasePriceInr, exp.paid);
      assert.equal(lot.winningTeamId, exp.team);
    }

    // Season 2 computed standings & cumulative M1+M2 eliminations (Team Ace 2–0 INTREPID, 116 vs 81 = 197 total, 0 MVPs)
    const s2Computed = getCanonicalTournamentComputed(closedSnap, 'tour_spl_s2');
    assert.equal(s2Computed.seriesScore.completedMatches, 2);
    assert.equal(s2Computed.seriesScore.teamAWins, 2);
    assert.equal(s2Computed.seriesScore.teamBWins, 0);
    assert.equal(s2Computed.seriesScore.totalEliminations, 197);
    assert.equal(s2Computed.seriesScore.totalDamageDealt, 23_272);
    const expectedS2CumElims: Record<string, number> = {
      player_sai: 28,
      player_manish: 27,
      player_harsh: 26,
      player_sreekar: 25,
      player_ankur: 24,
      player_vansh: 23,
      player_deepak: 19,
      player_arpit: 10,
      player_ajay: 9,
      player_prashanth: 6,
    };
    for (const row of s2Computed.leaderboard) {
      const exp = expectedS2TeamByPlayer[row.player.id]!;
      assert.equal(row.teamName, exp.team === 'ace' ? 'ACE' : 'INTREPID');
      assert.equal(row.matchesPlayed, 2);
      assert.equal(row.totalEliminations, expectedS2CumElims[row.player.id]);
      const expectedS2Mvp =
        row.player.id === 'player_sreekar' || row.player.id === 'player_harsh' ? 1 : 0;
      assert.equal(row.mvpCount, expectedS2Mvp);
    }

    // 5. Verify Season 2 Auction Lobby Profiles & Reconciled Live Session State
    const lobbyProfiles = buildAuctionLobbyProfiles(closedSnap, 'tour_spl_s2');
    assert.equal(lobbyProfiles.length, 10);
    assert.equal(new Set(lobbyProfiles.map((p) => p.player.id)).size, 10);
    assert.equal(lobbyProfiles.filter((p) => !p.isCaptainInTournament).length, 8);
    assert.equal(lobbyProfiles.filter((p) => p.isCaptainInTournament).length, 2);

    for (const p of lobbyProfiles) {
      const exp = expectedS2TeamByPlayer[p.player.id]!;
      const isS2Cap = exp.role === 'CAPTAIN';
      assert.equal(p.isCaptainInTournament, isS2Cap);
      assert.equal(p.player.rosterStatus, exp.rosterStatus);
      assert.equal(p.lotStatus, isS2Cap ? null : 'SOLD');
      assert.equal(p.finalSoldPriceInr, isS2Cap ? null : exp.paid);
      assert.equal(p.currentTournamentStats.matchesPlayed, 2);
      assert.equal(p.currentTournamentStats.totalElims, expectedS2CumElims[p.player.id]);
      assert.equal(p.careerStats.firstDeaths, null);
      assert.equal(p.valuation.formulaVersion, SEASON_2_FORMULA_VERSION);
      assert.equal(p.valuation.compressionMedianInr, 93_850_000); // Exact ₹9.385 Cr median!
      assert.ok(
        p.valuation.season2OpeningBaseInr > 0 &&
          p.valuation.season2OpeningBaseInr ===
            computeSqrtCompressedPriceInr(p.valuation.season1FinalMarketInr, 93_850_000).roundedInr,
        `${p.player.name} S2 opening price must match sqrt(S1_Market * M)`
      );
      assert.ok(p.ratings.overallRating > 0 && p.ratings.overallRating <= 100);
      assert.ok(p.rankings.overallCareerRank >= 1 && p.rankings.overallCareerRank <= 10);
    }

    const sreekarLobby = lobbyProfiles.find((p) => p.player.id === 'player_sreekar')!;
    assert.equal(sreekarLobby.careerStats.matchesPlayed, 7);
    assert.equal(sreekarLobby.careerStats.totalElims, 100); // 75 S1 + 16 M1 + 9 M2
    assert.equal(sreekarLobby.careerStats.damageMatchesCount, 4); // M1,M3,M4 S1 + M2 S2 (M2/M5 S1 & M1 S2 excluded!)
    assert.equal(sreekarLobby.careerStats.matchMvps, 4); // 3 S1 + 1 S2 M1
    assert.equal(sreekarLobby.careerStats.overallTournamentMvps, 1);
    assert.equal(sreekarLobby.rankings.overallCareerRank, 1);
    assert.equal(sreekarLobby.rankings.eliminationRank, 1);
    assert.equal(sreekarLobby.rankings.mvpRank, 1);
    assert.equal(sreekarLobby.valuation.season1OrigBaseInr, 20 * CR);
    assert.equal(sreekarLobby.valuation.historicalAuctionPaidInr, 20 * CR);
    assert.equal(sreekarLobby.valuation.season1FinalMarketInr, 310_700_000); // ₹31.07 Cr preserved
    assert.equal(sreekarLobby.valuation.season2OpeningBaseInr, 170_800_000); // ₹17.08 Cr compressed

    const ajayLobby = lobbyProfiles.find((p) => p.player.id === 'player_ajay')!;
    assert.equal(ajayLobby.player.tierLabel, 'GOLD');
    assert.equal(ajayLobby.valuation.season1OrigBaseInr, 5 * CR);
    assert.equal(ajayLobby.valuation.season1FinalMarketInr, 45_500_000);
    assert.equal(ajayLobby.valuation.season2OpeningBaseInr, 65_300_000); // ₹6.53 Cr compressed
    assert.equal(ajayLobby.valuation.historicalAuctionPaidInr, null);

    // Verify live-auction endpoint reflects exact 8/8 COMPLETED Season 2 state & Tier Totals
    const liveS2Res = await reqJson(baseUrl, '/api/tournaments/tour_spl_s2/live-auction');
    assert.equal(liveS2Res.status, 200);
    const s2State = liveS2Res.json.session.state;
    assert.equal(s2State.status, 'COMPLETED');
    assert.equal(s2State.teams.alpha.spent, 530_600_000);
    assert.equal(s2State.teams.alpha.purse, 169_400_000);
    assert.equal(s2State.teams.bravo.spent, 554_300_000);
    assert.equal(s2State.teams.bravo.purse, 145_700_000);
    const tier1 = s2State.players.filter((p: any) => p.tier === 1);
    const tier2 = s2State.players.filter((p: any) => p.tier === 2);
    const tier3 = s2State.players.filter((p: any) => p.tier === 3);
    assert.equal(tier1.length, 2);
    assert.equal(tier1.reduce((s: number, p: any) => s + (p.soldPrice ?? 0), 0), 499_000_000);
    assert.equal(tier2.length, 5);
    assert.equal(tier2.reduce((s: number, p: any) => s + (p.soldPrice ?? 0), 0), 521_100_000);
    assert.equal(tier3.length, 1);
    assert.equal(tier3.reduce((s: number, p: any) => s + (p.soldPrice ?? 0), 0), 64_800_000);

    // Completed Auction MUST be strictly READ-ONLY (reject RESET, QUICK_DRAW, RELEASE_PLAYER, UNDO, /lots, /transact)
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    for (const badPayload of [
      { type: 'RESET' },
      { type: 'QUICK_DRAW' },
      { type: 'RELEASE_PLAYER', playerId: 'player_sreekar' },
      { type: 'UNDO' },
    ]) {
      const lockedRes = await reqJson(baseUrl, '/api/tournaments/tour_spl_s2/live-auction/action', {
        method: 'POST',
        token: login.json.token,
        body: badPayload,
      });
      assert.equal(lockedRes.status, 400);
      assert.match(String(lockedRes.json.error), /read-only/i);
    }

    const lockedLotAdd = await reqJson(baseUrl, '/api/auctions/auc_spl_s2/lots', {
      method: 'POST',
      token: login.json.token,
      body: { playerId: 'player_sai', basePriceInr: 100_000_000 },
    });
    assert.equal(lockedLotAdd.status, 400);
    assert.match(String(lockedLotAdd.json.error), /read-only/i);

    const lockedTransact = await reqJson(baseUrl, '/api/auctions/auc_spl_s2/lots/lot_s2_player_sreekar/transact', {
      method: 'POST',
      token: login.json.token,
      body: { status: 'SOLD', winningTeamId: 'intrepid', purchasePriceInr: 200_000_000, allowCorrection: true },
    });
    assert.equal(lockedTransact.status, 400);
    assert.match(String(lockedTransact.json.error), /read-only/i);

    // Captain Readiness Guard still blocks any uncaptained open tournament from spinning
    const uncapTour = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token: login.json.token,
      body: {
        name: 'Season 3 Test',
        season: 'Season 3',
        defaultPurseInr: 70 * CR,
        teamAssignments: [
          { teamId: 'ace', captainPlayerId: null, budgetInr: 70 * CR },
          { teamId: 'intrepid', captainPlayerId: null, budgetInr: 70 * CR },
        ],
      },
    });
    assert.equal(uncapTour.status, 201);
    const blockedSpin = await reqJson(baseUrl, `/api/tournaments/${uncapTour.json.tournamentId}/live-auction/action`, {
      method: 'POST',
      token: login.json.token,
      body: { type: 'QUICK_DRAW' },
    });
    assert.equal(blockedSpin.status, 400);
    assert.match(String(blockedSpin.json.error), /inactive until official captains/i);
  } finally {
    server.close();
    db.close();
  }
});

test('Season 2 Complete Auction Economy Overhaul: Sqrt Formula, Odd/Even Median, 5 Tiers, Idempotence, ₹70 Cr Purse & Budget Intelligence', async () => {
  // 1-2. Odd & Even Median Calculation
  assert.equal(computePoolMedianInr([10 * CR, 30 * CR, 20 * CR]), 20 * CR);
  assert.equal(computePoolMedianInr([4 * CR, 8 * CR, 12 * CR, 20 * CR]), 10 * CR);

  // 3-7. All 10 Season 1 Reference Prices, Relative Ordering, Compression, Rounding
  const refInputs = [
    { playerId: 'p1', playerName: 'Sreekar', s1FinalMarketInr: 310_700_000 },
    { playerId: 'p2', playerName: 'Ankur', s1FinalMarketInr: 266_600_000 },
    { playerId: 'p3', playerName: 'Sai', s1FinalMarketInr: 152_400_000 },
    { playerId: 'p4', playerName: 'Harsh', s1FinalMarketInr: 112_400_000 },
    { playerId: 'p5', playerName: 'Vansh', s1FinalMarketInr: 108_900_000 },
    { playerId: 'p6', playerName: 'Manish', s1FinalMarketInr: 78_800_000 },
    { playerId: 'p7', playerName: 'Deepak', s1FinalMarketInr: 48_300_000 },
    { playerId: 'p8', playerName: 'Prashanth', s1FinalMarketInr: 46_400_000 },
    { playerId: 'p9', playerName: 'Ajay', s1FinalMarketInr: 45_500_000 },
    { playerId: 'p10', playerName: 'Arpit', s1FinalMarketInr: 44_700_000 },
  ];
  const conv = computeSeason2EconomyConversion(refInputs);
  assert.equal(conv.formulaVersion, SEASON_2_FORMULA_VERSION);
  assert.equal(conv.medianMarketPriceInr, 93_850_000); // Exact (7.88 + 10.89)/2 Cr

  const expectedByName: Record<string, { openCr: number; tier: string }> = {
    Sreekar: { openCr: 17.08, tier: 'ELITE' },
    Ankur: { openCr: 15.82, tier: 'ELITE' },
    Sai: { openCr: 11.96, tier: 'DIAMOND' },
    Harsh: { openCr: 10.27, tier: 'PLATINUM' },
    Vansh: { openCr: 10.11, tier: 'PLATINUM' },
    Manish: { openCr: 8.6, tier: 'PLATINUM' },
    Deepak: { openCr: 6.73, tier: 'GOLD' },
    Prashanth: { openCr: 6.6, tier: 'GOLD' },
    Ajay: { openCr: 6.53, tier: 'GOLD' },
    Arpit: { openCr: 6.48, tier: 'BRONZE' },
  };

  for (const row of conv.conversions) {
    const exp = expectedByName[row.playerName];
    assert.equal(row.compressedOpeningCr, exp.openCr, `${row.playerName} S2 compressed price mismatch`);
    assert.equal(classifySeason2Tier(row.compressedOpeningInr), exp.tier, `${row.playerName} tier mismatch`);
    assert.ok(row.compressedOpeningInr > 0);
  }

  // Relative order preserved strictly & gap compressed cleanly
  for (let i = 0; i < conv.conversions.length - 1; i++) {
    assert.ok(conv.conversions[i].compressedOpeningInr > conv.conversions[i + 1].compressedOpeningInr);
  }
  const oldSpread = 31.07 - 4.47;
  const newSpread = conv.conversions[0].compressedOpeningCr - conv.conversions[9].compressedOpeningCr;
  assert.ok(newSpread < oldSpread, 'Compression must shrink max-min spread');
  assert.ok(conv.conversions[9].deltaVsS1MarketPct > 0, 'Lower-valued player must gain relatively');
  assert.ok(conv.conversions[0].compressedOpeningInr > conv.conversions[9].compressedOpeningInr, 'Top player retains premium');

  // 8-17. Database idempotence, ₹70 Cr purse, live budget intelligence, and bid guards
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sapl-s2-econ-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const db = createLeagueDatabase(dbPath);
  const { app } = await import('../routes').then((m) => ({ app: m.createApp(db) }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    // Run overhaul repeatedly -> prices must NOT change on re-runs!
    const rerun1 = applySeason2EconomyOverhaul(db);
    const rerun2 = applySeason2EconomyOverhaul(db);
    assert.equal(rerun1.alreadyConverted, true);
    assert.equal(rerun2.alreadyConverted, true);

    const res = await reqJson(baseUrl, '/api/league/snapshot');
    const snap = res.json as LeagueSnapshot;
    const s2Sreekar = snap.players.find((p) => p.id === 'player_sreekar')!;
    assert.equal(s2Sreekar.season1FinalMarketInr, 310_700_000); // S1 preserved
    const s2SreekarConv = snap.season2Conversions?.find((c) => c.playerId === 'player_sreekar');
    assert.equal(s2SreekarConv?.compressedOpeningInr, 170_800_000); // S2 sqrt opening price unchanged on rerun

    // Verify Season 1 lots & ₹145 Cr spend untouched
    assert.equal(
      snap.auctionLots
        .filter((l) => l.tournamentId === 'tour_spl_s1' && l.status === 'SOLD')
        .reduce((s, l) => s + (l.purchasePriceInr ?? 0), 0),
      145 * CR
    );

    // Assign Season 2 captains & verify 2 Captains + 8 Available Draft Lots at ₹70 Cr each
    const login = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'SAPL@2026' },
    });
    const token = login.json.token;

    const simTourRes = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: {
        name: 'Season 3 Economy Simulation',
        season: 'Season 3',
        defaultPurseInr: 70 * CR,
        maxDraftedPerTeam: 4,
      },
    });
    assert.equal(simTourRes.status, 201);
    const simTourId = simTourRes.json.tournamentId as string;

    const capAce = await reqJson(baseUrl, `/api/tournaments/${simTourId}/captains`, {
      method: 'POST',
      token,
      body: { teamId: 'ace', playerId: 'player_arpit', reason: 'Sim Captain ACE' },
    });
    assert.equal(capAce.status, 200);
    const capInt = await reqJson(baseUrl, `/api/tournaments/${simTourId}/captains`, {
      method: 'POST',
      token,
      body: { teamId: 'intrepid', playerId: 'player_ajay', reason: 'Sim Captain INTREPID' },
    });
    assert.equal(capInt.status, 200);

    const liveRes = await reqJson(baseUrl, `/api/tournaments/${simTourId}/live-auction`);
    const liveSession = liveRes.json.session;
    const liveState = liveSession.state;
    assert.equal(liveState.teams.alpha.startingPurse, 70 * CR);
    assert.equal(liveState.teams.bravo.startingPurse, 70 * CR);
    assert.equal(liveState.config.maxDraftedPerTeam, 4);
    assert.equal(liveState.config.captainSeparate, true);
    assert.equal(liveState.players.length, 8); // 2 captains separate, 8 in draft pool!

    // Quick draw player, bid using only valid increments (1/2/5 Cr), reject invalid increment & overspend
    const drawRes = await reqJson(baseUrl, `/api/tournaments/${simTourId}/live-auction/action`, {
      method: 'POST',
      token,
      body: { type: 'QUICK_DRAW' },
    });
    assert.equal(drawRes.status, 200);
    const activeState = drawRes.json.session.state;

    // Live Budget Intelligence check (70 Cr / 4 slots = 17.50 Cr avg per slot)
    const intelAlpha = computeTeamLiveBudgetIntelligence(activeState, 'alpha');
    assert.equal(intelAlpha.startingPurse, 70 * CR);
    assert.equal(intelAlpha.avgBudgetPerRemainingSlot, Math.floor((70 * CR) / 4));
    assert.equal(intelAlpha.canAffordRemainingMinimum, true);

    // Invalid bid increment rejected (e.g., 3 Cr)
    const badBidRes = validateBid(activeState, 'alpha', 3 * CR);
    assert.equal(badBidRes.ok, false);

    // Bid exceeding ₹70 Cr rejected cleanly (never allows negative purse!)
    const overState = structuredClone(activeState);
    overState.currentBid = 70 * CR;
    overState.highestBidder = 'bravo';
    assert.equal(validateBid(overState, 'alpha', 1 * CR).ok, false);
  } finally {
    server.close();
    db.close();
  }
});
