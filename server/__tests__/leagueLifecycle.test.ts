import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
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
} from '../../src/engine/leagueAnalytics';
import type { LeagueSnapshot } from '../../src/types/league';
import { createLeagueDatabase } from '../db';
import { createApp } from '../routes';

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
    assert.equal(pubSnap.tournaments.length, 1);
    assert.equal(pubSnap.auditLogs.length, 0); // Hidden from public viewers!

    const s1Matches = pubSnap.matches.filter((m) => m.tournamentId === 'tour_spl_s1');
    assert.equal(s1Matches[0].winnerTeamId, 'ace');
    assert.deepEqual(s1Matches[0].mvpPlayerIds, ['player_sreekar']);
    assert.equal(s1Matches[1].winnerTeamId, 'intrepid');
    assert.deepEqual(s1Matches[1].mvpPlayerIds, ['player_harsh']);
    assert.equal(s1Matches[1].performances[0].damageDealt, null); // N/A preserved
    assert.equal(s1Matches[2].status, 'POSTPONED');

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
      .map((pid) => afterValSnap.players.find((p) => p.id === pid)!.currentBasePriceInr)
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
    assert.equal(centralSreekar.totalTournaments, 2);
    assert.equal(centralSreekar.rosters.length, 2);
    assert.equal(centralSreekar.totalMvps, 2); // S1 M1 + S2 M1

    // Verify Season 1 historical match & roster totals are 100% untouched!
    const finalS1Lb = computeTournamentLeaderboard(finalSnap, 'tour_spl_s1', 'eliminations');
    assert.equal(finalS1Lb[0].totalEliminations, 31);
    const s1ResCheck = finalSnap.tournaments.find((t) => t.id === 'tour_spl_s1')!;
    assert.equal(s1ResCheck.status, 'LIVE');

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

    assert.match(exportTeamInvestmentCSV(finalSnap, 'tour_spl_s1'), /TEAM ACE/);
    assert.match(exportMarketAndRoiCSV(finalSnap, 'tour_spl_s1'), /Sreekar.*200000000,270000000,70000000,35%/);

    // 7. Database Integrity, Checksummed Backup & Atomic Restore Recovery
    // RBAC guard: unauthenticated & viewer requests must fail
    const unauthIntegrity = await reqJson(baseUrl, '/api/admin/db/integrity');
    assert.equal(unauthIntegrity.status, 401);
    const viewerBackup = await reqJson(baseUrl, '/api/admin/db/backup', { token: viewerToken });
    assert.equal(viewerBackup.status, 403);

    // Admin integrity check passes cleanly (schema v7, 0 FK violations)
    const intRes = await reqJson(baseUrl, '/api/admin/db/integrity', { token });
    assert.equal(intRes.status, 200);
    assert.equal(intRes.json.healthy, true);
    assert.equal(intRes.json.schemaVersion, 7);
    assert.equal(intRes.json.foreignKeyViolations, 0);
    assert.equal(intRes.json.migrations.length, 7);

    // Export verified checksummed backup of Season 1 + Season 2 state
    const backupRes = await reqJson(baseUrl, '/api/admin/db/backup', { token });
    assert.equal(backupRes.status, 200);
    const backupBundle = backupRes.json;
    assert.equal(backupBundle.backupFormatVersion, 1);
    assert.equal(backupBundle.schemaVersion, 7);
    assert.equal(backupBundle.counts.tournaments, 2);

    // Create a post-backup Season 3 tournament so restore clearly rolls state back cleanly
    const s3Create = await reqJson(baseUrl, '/api/tournaments', {
      method: 'POST',
      token,
      body: { name: 'Temporary Season 3', season: 'Season 3' },
    });
    assert.equal(s3Create.status, 201);
    assert.equal(s3Create.json.snapshot.tournaments.length, 3);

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
    assert.equal(restoredSnap.tournaments.length, 2);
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
    assert.equal(publicCheck.json.tournaments.length, 1);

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
    assert.equal(legacyRestore.json.report.schemaVersion, 7);
    assert.equal(legacyRestore.json.report.migrations.length, 7);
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
    assert.equal(restartedSnap.tournaments.length, 2);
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

    // Re-hydrated live session preserves exact player SOLD status and next version
    const restartedLive = await reqJson(srv1.baseUrl, `/api/tournaments/${tourId}/live-auction`);
    assert.equal(restartedLive.status, 200);
    assert.equal(restartedLive.json.session.version, ver);
    assert.equal(
      restartedLive.json.session.state.players.find((p: any) => p.name === 'Ankur')?.status,
      'SOLD'
    );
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

    const harshAuto = s1Snap.valuations.find((v) => v.playerId === 'player_harsh' && v.status === 'APPROVED')!;
    assert.ok(harshAuto);
    assert.equal(harshAuto.sourceType, 'AUTO_MATCH');
    assert.equal(harshAuto.breakdown.matchesPlayed, 2);
    assert.equal(harshAuto.breakdown.overallMvpApplied, false);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.overallMvp, 0);
    // Remaining weights (40 + 25 + 15 = 80) proportionally normalized -> 50% / 31.3% / 18.8%
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.eliminations, 50);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.priorRecord, 31.3);
    assert.equal(harshAuto.breakdown.effectiveWeightsPct.matchMvp, 18.8);
    assert.ok(harshAuto.breakdown.performanceScore >= 90);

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

    // 3. Save completed Match 3 -> IMMEDIATELY recalculates & auto-publishes affected players (damage/survival ignored)
    const m3 = s1Snap.matches.find((m) => m.tournamentId === 'tour_spl_s1' && m.matchNumber === 3)!;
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
    assert.equal(sreekarM3Val.breakdown.matchesPlayed, 3);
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

    // 6. Declaring Official Overall Tournament MVP activates the 20% factor (40/25/15/20 -> 100% active)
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
      (v) => v.playerId === 'player_sreekar' && v.status === 'APPROVED' && v.sourceType === 'AUTO_RECALC'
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
