import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_GLOBAL_BID_INCREMENT,
  formatINR,
} from '../src/config/tournamentConfig';
import { DEFAULT_SOUND_SETTINGS } from '../src/data/defaultState';
import {
  acknowledgeSaleAndProceed,
  autoCompleteRemainingSquad,
  completeSpin,
  dismissAutoAssignedBatch,
  enterAuction,
  executeForceBuyCoinFlip,
  finalizeBidSale,
  pauseAuction,
  placeBid,
  quickDrawPlayer,
  releasePlayerFromTeam,
  removePlayerFromPool,
  resumeAuction,
  setGlobalBidIncrement,
  skipActivePlayer,
  startSpin,
  validateConfiguration,
} from '../src/engine/auctionEngine';
import type {
  ActionResult,
  AuctionState,
  AuctionTierLabel,
  GlobalBidIncrement,
  Player,
  TeamId,
} from '../src/types/auction';
import { getSeason2TierMeta } from '../src/engine/season2Economy';
import { withTransaction } from './db';

export type LiveAuctionActionPayload =
  | { type: 'START_SPIN'; expectedVersion?: number }
  | { type: 'COMPLETE_SPIN'; playerId: string; expectedVersion?: number }
  | { type: 'ENTER_AUCTION'; expectedVersion?: number }
  | { type: 'QUICK_DRAW'; expectedVersion?: number }
  | { type: 'SELECT_INCREMENT'; increment: GlobalBidIncrement; expectedVersion?: number }
  | { type: 'PLACE_BID'; teamId: TeamId; incrementOverride?: GlobalBidIncrement; expectedVersion?: number }
  | { type: 'FINALIZE_SALE'; expectedVersion?: number }
  | { type: 'FORCE_BUY_COIN_FLIP'; winnerId?: TeamId; expectedVersion?: number }
  | { type: 'ACK_SALE'; expectedVersion?: number }
  | { type: 'AUTO_COMPLETE_SQUAD'; expectedVersion?: number }
  | { type: 'PAUSE'; expectedVersion?: number }
  | { type: 'RESUME'; expectedVersion?: number }
  | { type: 'SKIP_PLAYER'; expectedVersion?: number }
  | { type: 'DISMISS_AUTO_BATCH'; expectedVersion?: number }
  | { type: 'RELEASE_PLAYER'; playerId: string; expectedVersion?: number }
  | { type: 'REMOVE_PLAYER'; playerId: string; expectedVersion?: number }
  | { type: 'SAVE_SETUP'; nextState: AuctionState; expectedVersion?: number }
  | { type: 'UPDATE_PLAYER'; playerId: string; updates: { name?: string; avatar?: string }; expectedVersion?: number }
  | { type: 'UPDATE_BRANDING'; title: string; tagline: string; expectedVersion?: number }
  | { type: 'UPDATE_TEAM_INFO'; teamId: TeamId; name: string; captain: string; captainAvatar?: string; expectedVersion?: number }
  | { type: 'RESET'; expectedVersion?: number }
  | { type: 'UNDO'; expectedVersion?: number }
  | { type: 'REDO'; expectedVersion?: number };

export interface LiveAuctionSessionDTO {
  tournamentId: string;
  auctionId: string;
  teamAlphaId: string;
  teamBravoId: string;
  version: number;
  canUndo: boolean;
  canRedo: boolean;
  state: AuctionState;
  updatedAt: string;
}

interface StoredHistory {
  past: AuctionState[];
  future: AuctionState[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function tierFromLabelOrPrice(
  tierLabel: string,
  basePrice: number
): { tier: 1 | 2 | 3; label: AuctionTierLabel } {
  const upper = String(tierLabel || '').toUpperCase();
  if (
    upper === 'ELITE' ||
    upper === 'DIAMOND' ||
    upper === 'PLATINUM' ||
    upper === 'GOLD' ||
    upper === 'BRONZE' ||
    upper === 'PRO' ||
    upper === 'UNDERGODS'
  ) {
    const meta = getSeason2TierMeta(upper);
    return { tier: meta.numericRank, label: upper as AuctionTierLabel };
  }
  if (basePrice >= 155_000_000) return { tier: 1, label: 'ELITE' };
  if (basePrice >= 115_000_000) return { tier: 1, label: 'DIAMOND' };
  if (basePrice >= 85_000_000) return { tier: 2, label: 'PLATINUM' };
  if (basePrice >= 65_000_000) return { tier: 2, label: 'GOLD' };
  return { tier: 3, label: 'BRONZE' };
}

function buildLiveAuctionStateFromDb(
  db: DatabaseSync,
  tournamentId: string
): {
  auctionId: string;
  teamAlphaId: string;
  teamBravoId: string;
  state: AuctionState;
} {
  const tour = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(tournamentId) as any;
  if (!tour) {
    throw new Error(`Tournament "${tournamentId}" not found.`);
  }

  const tts = db
    .prepare(
      `SELECT * FROM tournament_teams
       WHERE tournament_id = ?
       ORDER BY CASE team_id WHEN 'intrepid' THEN 0 WHEN 'ace' THEN 1 ELSE 2 END, team_id ASC, id ASC`
    )
    .all(tournamentId) as any[];
  if (tts.length < 2) {
    throw new Error(`Tournament "${tour.name}" requires 2 enrolled teams for a live auction.`);
  }

  const ttA = tts[0];
  const ttB = tts[1];
  const teamA = db.prepare(`SELECT * FROM teams WHERE id = ?`).get(ttA.team_id) as any;
  const teamB = db.prepare(`SELECT * FROM teams WHERE id = ?`).get(ttB.team_id) as any;

  const capA = ttA.captain_player_id
    ? (db.prepare(`SELECT * FROM players WHERE id = ?`).get(ttA.captain_player_id) as any)
    : null;
  const capB = ttB.captain_player_id
    ? (db.prepare(`SELECT * FROM players WHERE id = ?`).get(ttB.captain_player_id) as any)
    : null;

  // Ensure an auction session exists for this tournament
  let auction = db
    .prepare(`SELECT * FROM auctions WHERE tournament_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(tournamentId) as any;

  const now = new Date().toISOString();
  if (!auction) {
    const auctionId = makeId('auc');
    db.prepare(
      `INSERT INTO auctions (id, tournament_id, name, status, created_at, completed_at) VALUES (?, ?, ?, 'LIVE', ?, NULL)`
    ).run(auctionId, tournamentId, `${tour.season} Live Player Auction`, now);

    const captainIds = new Set(
      [ttA.captain_player_id, ttB.captain_player_id].filter(Boolean) as string[]
    );
    const allPlayers = db.prepare(`SELECT * FROM players`).all() as any[];
    const insLot = db.prepare(
      `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, '', ?)`
    );
    for (const p of allPlayers) {
      if (!captainIds.has(p.id)) {
        insLot.run(makeId('lot'), auctionId, tournamentId, p.id, p.current_base_price_inr, now);
      }
    }
    auction = db.prepare(`SELECT * FROM auctions WHERE id = ?`).get(auctionId);
  }

  const lots = db
    .prepare(
      `SELECT l.*, p.name AS player_name, p.avatar AS player_avatar, p.tier_label AS player_tier
       FROM auction_lots l
       JOIN players p ON p.id = l.player_id
       WHERE l.auction_id = ?
       ORDER BY l.base_price_inr DESC, p.name ASC`
    )
    .all(auction.id) as any[];

  const players: Player[] = lots.map((l) => {
    const tInfo = tierFromLabelOrPrice(l.player_tier, l.base_price_inr);
    const soldTo: TeamId | null =
      l.status === 'SOLD'
        ? l.winning_team_id === ttA.team_id
          ? 'alpha'
          : l.winning_team_id === ttB.team_id
          ? 'bravo'
          : null
        : null;
    return {
      id: l.player_id,
      name: l.player_name,
      tier: tInfo.tier,
      tierLabel: tInfo.label,
      basePrice: l.base_price_inr,
      status: l.status === 'SOLD' ? 'SOLD' : 'AVAILABLE',
      soldTo,
      soldPrice: l.purchase_price_inr ?? null,
      soldMethod: l.method === 'FORCE_BUY_COIN_FLIP' || l.method === 'AUTO_SOLD_BASE_PRICE' ? l.method : l.status === 'SOLD' ? 'NORMAL_SOLD' : null,
      avatar: l.player_avatar,
    };
  });

  const alphaPlayers = players.filter((p) => p.soldTo === 'alpha').map((p) => p.id);
  const bravoPlayers = players.filter((p) => p.soldTo === 'bravo').map((p) => p.id);
  const alphaSpent = players
    .filter((p) => p.soldTo === 'alpha')
    .reduce((s, p) => s + (p.soldPrice ?? 0), 0);
  const bravoSpent = players
    .filter((p) => p.soldTo === 'bravo')
    .reduce((s, p) => s + (p.soldPrice ?? 0), 0);

  const purchaseHistory = lots
    .filter((l) => l.status === 'SOLD')
    .map((l) => {
      const tInfo = tierFromLabelOrPrice(l.player_tier, l.base_price_inr);
      const teamSide: TeamId = l.winning_team_id === ttA.team_id ? 'alpha' : 'bravo';
      const teamName = teamSide === 'alpha' ? teamA.name : teamB.name;
      return {
        id: l.id,
        playerId: l.player_id,
        playerName: l.player_name,
        playerAvatar: l.player_avatar,
        tier: tInfo.tier,
        basePrice: l.base_price_inr,
        teamId: teamSide,
        teamName,
        price: l.purchase_price_inr ?? l.base_price_inr,
        remainingPurseAfter:
          teamSide === 'alpha' ? Math.max(0, ttA.budget_inr - alphaSpent) : Math.max(0, ttB.budget_inr - bravoSpent),
        method: (l.method === 'FORCE_BUY_COIN_FLIP' || l.method === 'AUTO_SOLD_BASE_PRICE'
          ? l.method
          : 'NORMAL_SOLD') as any,
        reason: l.notes || 'Recorded in SQLite ledger',
        bidIncrementHistory: [],
        timestamp: l.updated_at,
      };
    });

  const allSold = players.length > 0 && players.every((p) => p.status === 'SOLD');

  const state: AuctionState = {
    schemaVersion: 3,
    photoVersion: 4,
    tournamentTitle: tour.name,
    tournamentTagline: `${tour.season} • ${tour.format}`,
    config: {
      leagueName: tour.name,
      tagline: `${tour.season} • ${tour.format}`,
      startingPursePerTeam: tour.default_purse_inr,
      maxDraftedPerTeam: tour.max_drafted_per_team,
      captainSeparate: true,
      compulsoryBuy: true,
    },
    adminEditUnlocked: true,
    adminWarning: null,
    isPaused: false,
    status: allSold ? 'COMPLETED' : 'READY',
    soundMuted: false,
    soundSettings: structuredClone(DEFAULT_SOUND_SETTINGS),
    selectedIncrement: DEFAULT_GLOBAL_BID_INCREMENT,
    activePlayerId: null,
    currentBid: 0,
    highestBidder: null,
    bidHistory: [],
    lastSoldRecord: null,
    autoAssignedBatch: [],
    teams: {
      alpha: {
        id: 'alpha',
        name: teamA.name,
        captain: capA?.name ?? 'TO BE SELECTED',
        captainAvatar: capA?.avatar ?? '',
        logo: teamA.logo ?? undefined,
        startingPurse: ttA.budget_inr,
        purse: Math.max(0, ttA.budget_inr - alphaSpent),
        spent: alphaSpent,
        players: alphaPlayers,
      },
      bravo: {
        id: 'bravo',
        name: teamB.name,
        captain: capB?.name ?? 'TO BE SELECTED',
        captainAvatar: capB?.avatar ?? '',
        logo: teamB.logo ?? undefined,
        startingPurse: ttB.budget_inr,
        purse: Math.max(0, ttB.budget_inr - bravoSpent),
        spent: bravoSpent,
        players: bravoPlayers,
      },
    },
    players,
    purchaseHistory,
    eventLog: [
      {
        time: 'LIVE DB',
        type: 'admin',
        text: `Connected ${tour.season} Live Auction directly to SQLite (${players.length} lots, ${alphaPlayers.length + bravoPlayers.length} sold).`,
      },
    ],
  };

  return {
    auctionId: auction.id,
    teamAlphaId: ttA.team_id,
    teamBravoId: ttB.team_id,
    state,
  };
}

function ensureLiveAuctionSessionInTx(
  db: DatabaseSync,
  tournamentId: string
): LiveAuctionSessionDTO {
  const existing = db
    .prepare(`SELECT * FROM live_auction_sessions WHERE tournament_id = ?`)
    .get(tournamentId) as any;

  if (existing) {
    const state = JSON.parse(existing.auction_state_json) as AuctionState;
    const hist = JSON.parse(existing.history_json || '{"past":[],"future":[]}') as StoredHistory;
    return {
      tournamentId: existing.tournament_id,
      auctionId: existing.auction_id,
      teamAlphaId: existing.team_alpha_id,
      teamBravoId: existing.team_bravo_id,
      version: existing.version,
      canUndo: hist.past.length > 0,
      canRedo: hist.future.length > 0,
      state,
      updatedAt: existing.updated_at,
    };
  }

  const built = buildLiveAuctionStateFromDb(db, tournamentId);
  const now = new Date().toISOString();
  const emptyHist: StoredHistory = { past: [], future: [] };
  db.prepare(
    `INSERT INTO live_auction_sessions (tournament_id, auction_id, team_alpha_id, team_bravo_id, auction_state_json, history_json, version, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    tournamentId,
    built.auctionId,
    built.teamAlphaId,
    built.teamBravoId,
    JSON.stringify(built.state),
    JSON.stringify(emptyHist),
    now
  );

  return {
    tournamentId,
    auctionId: built.auctionId,
    teamAlphaId: built.teamAlphaId,
    teamBravoId: built.teamBravoId,
    version: 1,
    canUndo: false,
    canRedo: false,
    state: built.state,
    updatedAt: now,
  };
}

export function getOrInitLiveAuctionSession(
  db: DatabaseSync,
  tournamentId: string
): LiveAuctionSessionDTO {
  const existing = db
    .prepare(`SELECT * FROM live_auction_sessions WHERE tournament_id = ?`)
    .get(tournamentId) as any;
  if (existing) {
    return ensureLiveAuctionSessionInTx(db, tournamentId);
  }
  return withTransaction(db, () => ensureLiveAuctionSessionInTx(db, tournamentId));
}

/**
 * Rebuilds live_auction_sessions deterministically from SQLite relational tables whenever
 * admin console mutations alter auctions, lots, rosters, captains, or players.
 */
export function refreshLiveAuctionSessionFromDb(
  db: DatabaseSync,
  tournamentId: string
): void {
  const existing = db
    .prepare(`SELECT version, history_json FROM live_auction_sessions WHERE tournament_id = ?`)
    .get(tournamentId) as { version: number; history_json: string } | undefined;
  if (!existing) return;

  const ttsCount = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM tournament_teams WHERE tournament_id = ?`)
      .get(tournamentId) as { cnt: number }
  ).cnt;
  if (ttsCount < 2) return;

  const built = buildLiveAuctionStateFromDb(db, tournamentId);
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE live_auction_sessions
     SET auction_id = ?, team_alpha_id = ?, team_bravo_id = ?, auction_state_json = ?, version = ?, updated_at = ?
     WHERE tournament_id = ?`
  ).run(
    built.auctionId,
    built.teamAlphaId,
    built.teamBravoId,
    JSON.stringify(built.state),
    existing.version + 1,
    now,
    tournamentId
  );
}

function syncAuctionRelationalTables(
  db: DatabaseSync,
  tournamentId: string,
  auctionId: string,
  teamAlphaId: string,
  teamBravoId: string,
  nextState: AuctionState,
  now: string
): void {
  const ttAlpha = db
    .prepare(`SELECT * FROM tournament_teams WHERE tournament_id = ? AND team_id = ?`)
    .get(tournamentId, teamAlphaId) as any;
  const ttBravo = db
    .prepare(`SELECT * FROM tournament_teams WHERE tournament_id = ? AND team_id = ?`)
    .get(tournamentId, teamBravoId) as any;
  if (!ttAlpha || !ttBravo) return;

  // Validate budget & slot limits strictly inside SQLite transaction
  if (nextState.teams.alpha.spent > ttAlpha.budget_inr) {
    throw new Error(`Budget overrun rejected for ${nextState.teams.alpha.name}.`);
  }
  if (nextState.teams.bravo.spent > ttBravo.budget_inr) {
    throw new Error(`Budget overrun rejected for ${nextState.teams.bravo.name}.`);
  }

  // Ensure every player in nextState has an auction_lot row in SQLite
  for (const p of nextState.players) {
    const winningDbTeamId =
      p.status === 'SOLD' && p.soldTo
        ? p.soldTo === 'alpha'
          ? teamAlphaId
          : teamBravoId
        : null;
    const capId =
      winningDbTeamId === teamAlphaId
        ? ttAlpha.captain_player_id
        : winningDbTeamId === teamBravoId
        ? ttBravo.captain_player_id
        : null;

    const existingLot = db
      .prepare(`SELECT id FROM auction_lots WHERE auction_id = ? AND player_id = ?`)
      .get(auctionId, p.id) as { id: string } | undefined;

    const lotStatus = p.status === 'SOLD' ? 'SOLD' : 'AVAILABLE';
    const method = p.status === 'SOLD' ? p.soldMethod || 'NORMAL_SOLD' : null;
    const notes =
      p.status === 'SOLD'
        ? `${method} (${formatINR(p.soldPrice ?? p.basePrice)})`
        : '';

    if (existingLot) {
      db.prepare(
        `UPDATE auction_lots
         SET base_price_inr = ?, status = ?, winning_team_id = ?, purchased_by_captain_id = ?, purchase_price_inr = ?, method = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        p.basePrice,
        lotStatus,
        winningDbTeamId,
        capId,
        p.soldPrice ?? null,
        method,
        notes,
        now,
        existingLot.id
      );
    } else {
      db.prepare(
        `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        makeId('lot'),
        auctionId,
        tournamentId,
        p.id,
        p.basePrice,
        lotStatus,
        winningDbTeamId,
        capId,
        p.soldPrice ?? null,
        method,
        notes,
        now
      );
    }
  }

  // Regenerate DRAFTED rows in tournament_rosters atomically from SOLD lots (preserve CAPTAIN rows!)
  db.prepare(`DELETE FROM tournament_rosters WHERE tournament_id = ? AND role = 'DRAFTED'`).run(
    tournamentId
  );

  const insRoster = db.prepare(
    `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
     VALUES (?, ?, ?, ?, ?, 'DRAFTED', ?, ?, ?)`
  );

  for (const p of nextState.players) {
    if (p.status !== 'SOLD' || !p.soldTo) continue;
    const dbTeamId = p.soldTo === 'alpha' ? teamAlphaId : teamBravoId;
    const ttId = p.soldTo === 'alpha' ? ttAlpha.id : ttBravo.id;
    // Skip if player is already CAPTAIN in this tournament
    const isCaptain = db
      .prepare(
        `SELECT id FROM tournament_rosters WHERE tournament_id = ? AND player_id = ? AND role = 'CAPTAIN'`
      )
      .get(tournamentId, p.id);
    if (isCaptain) continue;

    insRoster.run(
      makeId('ros'),
      tournamentId,
      ttId,
      dbTeamId,
      p.id,
      p.basePrice,
      p.soldPrice ?? p.basePrice,
      now
    );
  }

  // Recompute spent_inr cleanly on tournament_teams
  db.prepare(`UPDATE tournament_teams SET spent_inr = ? WHERE id = ?`).run(
    nextState.teams.alpha.spent,
    ttAlpha.id
  );
  db.prepare(`UPDATE tournament_teams SET spent_inr = ? WHERE id = ?`).run(
    nextState.teams.bravo.spent,
    ttBravo.id
  );

  db.prepare(`UPDATE auctions SET status = ?, completed_at = ? WHERE id = ?`).run(
    nextState.status === 'COMPLETED' ? 'COMPLETED' : 'LIVE',
    nextState.status === 'COMPLETED' ? now : null,
    auctionId
  );
}

export class OptimisticConcurrencyError extends Error {
  status = 409;
}

export function executeLiveAuctionAction(
  db: DatabaseSync,
  tournamentId: string,
  payload: LiveAuctionActionPayload,
  actor: { id: string; displayName: string }
): { session: LiveAuctionSessionDTO; auditSummary?: string; completedNow: boolean } {
  let completedNow = false;
  let auditSummary: string | undefined;

  const session = withTransaction(db, () => {
    // Block active spin/bidding/purchase transitions until both teams have official captains & positive purses configured
    const GATED_ACTIONS = new Set<LiveAuctionActionPayload['type']>([
      'START_SPIN',
      'COMPLETE_SPIN',
      'ENTER_AUCTION',
      'QUICK_DRAW',
      'PLACE_BID',
      'FINALIZE_SALE',
      'FORCE_BUY_COIN_FLIP',
      'AUTO_COMPLETE_SQUAD',
      'SKIP_PLAYER',
    ]);
    if (GATED_ACTIONS.has(payload.type)) {
      const tts = db
        .prepare(`SELECT team_id, captain_player_id, budget_inr FROM tournament_teams WHERE tournament_id = ?`)
        .all(tournamentId) as Array<{ team_id: string; captain_player_id: string | null; budget_inr: number }>;
      if (tts.length < 2 || tts.some((t) => !t.captain_player_id || t.budget_inr <= 0)) {
        throw new Error(
          'Auction is inactive until official captains and team purses are configured for both teams.'
        );
      }
    }

    // Ensure session row exists safely inside this outer transaction
    const current = ensureLiveAuctionSessionInTx(db, tournamentId);
    const aucStatusRow = db
      .prepare(`SELECT status FROM auctions WHERE id = ?`)
      .get(current.auctionId) as { status: string } | undefined;
    if (
      (current.state.status === 'COMPLETED' || aucStatusRow?.status === 'COMPLETED') &&
      payload.type !== 'DISMISS_AUTO_BATCH'
    ) {
      throw new Error(
        'Completed auction is finalized and read-only. Finalized transactions cannot be modified or reset.'
      );
    }

    if (
      payload.expectedVersion !== undefined &&
      payload.expectedVersion !== current.version
    ) {
      throw new OptimisticConcurrencyError(
        `Concurrent update detected (client v${payload.expectedVersion}, server v${current.version}). Refreshing latest server state.`
      );
    }

    const row = db
      .prepare(`SELECT * FROM live_auction_sessions WHERE tournament_id = ?`)
      .get(tournamentId) as any;
    const hist: StoredHistory = JSON.parse(row.history_json || '{"past":[],"future":[]}');
    const prevState = current.state;
    const now = new Date().toISOString();

    let nextState: AuctionState = prevState;
    let nextHist: StoredHistory = hist;
    let recordHist = false;
    let needsRelationalSync = false;

    const runEngine = (fn: (s: AuctionState) => ActionResult, shouldRecord: boolean) => {
      const res = fn(prevState);
      if (!res.ok) {
        throw new Error(res.error || 'Invalid auction action.');
      }
      nextState = res.state;
      recordHist = shouldRecord;
    };

    switch (payload.type) {
      case 'START_SPIN':
        runEngine((s) => startSpin(s), false);
        break;
      case 'COMPLETE_SPIN':
        runEngine((s) => completeSpin(s, payload.playerId), true);
        break;
      case 'ENTER_AUCTION':
        runEngine((s) => enterAuction(s), true);
        break;
      case 'QUICK_DRAW':
        runEngine((s) => quickDrawPlayer(s), true);
        break;
      case 'SELECT_INCREMENT':
        runEngine((s) => setGlobalBidIncrement(s, payload.increment), false);
        break;
      case 'PLACE_BID': {
        runEngine((s) => placeBid(s, payload.teamId, payload.incrementOverride), true);
        const latestBid = nextState.bidHistory[0];
        if (latestBid && nextState.activePlayerId) {
          const dbTeamId =
            payload.teamId === 'alpha' ? current.teamAlphaId : current.teamBravoId;
          const lot = db
            .prepare(`SELECT id FROM auction_lots WHERE auction_id = ? AND player_id = ?`)
            .get(current.auctionId, nextState.activePlayerId) as { id: string } | undefined;
          if (lot) {
            db.prepare(
              `INSERT INTO auction_bids (id, auction_id, tournament_id, lot_id, player_id, team_id, amount_inr, increment_used_inr, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              makeId('bid'),
              current.auctionId,
              tournamentId,
              lot.id,
              nextState.activePlayerId,
              dbTeamId,
              latestBid.amount,
              latestBid.incrementUsed,
              now
            );
          }
          db.prepare(
            `INSERT INTO auction_events (id, auction_id, tournament_id, event_type, summary, player_id, team_id, amount_inr, created_at)
             VALUES (?, ?, ?, 'BID', ?, ?, ?, ?, ?)`
          ).run(
            makeId('aev'),
            current.auctionId,
            tournamentId,
            `${latestBid.teamName} bid ${formatINR(latestBid.amount)}`,
            nextState.activePlayerId,
            dbTeamId,
            latestBid.amount,
            now
          );
        }
        break;
      }
      case 'FINALIZE_SALE': {
        runEngine((s) => finalizeBidSale(s), true);
        needsRelationalSync = true;
        if (nextState.lastSoldRecord) {
          auditSummary = `Sold ${nextState.lastSoldRecord.playerName} to ${nextState.lastSoldRecord.teamName} for ${formatINR(nextState.lastSoldRecord.price)} (${nextState.lastSoldRecord.method})`;
        }
        break;
      }
      case 'FORCE_BUY_COIN_FLIP': {
        runEngine((s) => executeForceBuyCoinFlip(s, payload.winnerId), true);
        needsRelationalSync = true;
        if (nextState.lastSoldRecord) {
          auditSummary = `Coin Flip Force Sold ${nextState.lastSoldRecord.playerName} to ${nextState.lastSoldRecord.teamName} for ${formatINR(nextState.lastSoldRecord.price)}`;
        }
        break;
      }
      case 'ACK_SALE':
        runEngine((s) => acknowledgeSaleAndProceed(s), true);
        needsRelationalSync = true;
        break;
      case 'AUTO_COMPLETE_SQUAD':
        runEngine((s) => autoCompleteRemainingSquad(s), true);
        needsRelationalSync = true;
        auditSummary = 'Auto-completed remaining squad slots at 1× base price';
        break;
      case 'PAUSE':
        runEngine((s) => pauseAuction(s), false);
        break;
      case 'RESUME':
        runEngine((s) => resumeAuction(s), false);
        break;
      case 'SKIP_PLAYER':
        runEngine((s) => skipActivePlayer(s), true);
        break;
      case 'DISMISS_AUTO_BATCH':
        nextState = dismissAutoAssignedBatch(prevState);
        break;
      case 'RELEASE_PLAYER':
        runEngine((s) => releasePlayerFromTeam(s, payload.playerId), true);
        needsRelationalSync = true;
        auditSummary = `Released player ${payload.playerId} back to available pool & refunded purse`;
        break;
      case 'REMOVE_PLAYER':
        runEngine((s) => removePlayerFromPool(s, payload.playerId), true);
        needsRelationalSync = true;
        auditSummary = `Removed player ${payload.playerId} from auction pool`;
        break;
      case 'SAVE_SETUP': {
        const check = validateConfiguration(
          payload.nextState.config,
          payload.nextState.teams,
          payload.nextState.players
        );
        if (!check.valid) throw new Error(check.errors[0]);
        nextState = payload.nextState;
        recordHist = true;
        needsRelationalSync = true;
        auditSummary = 'Saved live auction setup configuration';
        break;
      }
      case 'UPDATE_PLAYER': {
        nextState = {
          ...prevState,
          players: prevState.players.map((p) => {
            if (p.id !== payload.playerId) return p;
            return {
              ...p,
              name: payload.updates.name?.trim() || p.name,
              avatar: payload.updates.avatar !== undefined ? payload.updates.avatar : p.avatar,
            };
          }),
        };
        if (payload.updates.name || payload.updates.avatar !== undefined) {
          const pDb = db.prepare(`SELECT name, avatar FROM players WHERE id = ?`).get(payload.playerId) as any;
          if (pDb) {
            db.prepare(`UPDATE players SET name = ?, avatar = ?, updated_at = ? WHERE id = ?`).run(
              payload.updates.name?.trim() || pDb.name,
              payload.updates.avatar !== undefined ? payload.updates.avatar : pDb.avatar,
              now,
              payload.playerId
            );
          }
        }
        recordHist = true;
        auditSummary = `Updated player ${payload.playerId} details`;
        break;
      }
      case 'UPDATE_BRANDING':
        nextState = {
          ...prevState,
          tournamentTitle: payload.title,
          tournamentTagline: payload.tagline,
          config: { ...prevState.config, leagueName: payload.title, tagline: payload.tagline },
        };
        recordHist = true;
        break;
      case 'UPDATE_TEAM_INFO':
        nextState = {
          ...prevState,
          teams: {
            ...prevState.teams,
            [payload.teamId]: {
              ...prevState.teams[payload.teamId],
              name: payload.name,
              captain: payload.captain,
              ...(payload.captainAvatar !== undefined
                ? { captainAvatar: payload.captainAvatar }
                : {}),
            },
          },
        };
        recordHist = true;
        break;
      case 'RESET': {
        db.prepare(
          `UPDATE auction_lots SET status = 'AVAILABLE', winning_team_id = NULL, purchased_by_captain_id = NULL, purchase_price_inr = NULL, method = NULL, notes = '', updated_at = ? WHERE auction_id = ?`
        ).run(now, current.auctionId);
        db.prepare(`DELETE FROM auction_bids WHERE auction_id = ?`).run(current.auctionId);
        db.prepare(`DELETE FROM tournament_rosters WHERE tournament_id = ? AND role = 'DRAFTED'`).run(
          tournamentId
        );
        db.prepare(`UPDATE tournament_teams SET spent_inr = 0 WHERE tournament_id = ?`).run(
          tournamentId
        );
        const rebuilt = buildLiveAuctionStateFromDb(db, tournamentId);
        nextState = rebuilt.state;
        recordHist = true;
        auditSummary = `Reset live auction & drafted rosters for tournament ${tournamentId}`;
        break;
      }
      case 'UNDO':
        if (hist.past.length === 0) throw new Error('Nothing left to undo.');
        nextState = hist.past[hist.past.length - 1];
        nextHist = {
          past: hist.past.slice(0, -1),
          future: [prevState, ...hist.future.slice(0, 29)],
        };
        needsRelationalSync = true;
        auditSummary = 'Reverted last live auction action (Undo)';
        break;
      case 'REDO':
        if (hist.future.length === 0) throw new Error('Nothing to redo.');
        nextState = hist.future[0];
        nextHist = {
          past: [...hist.past.slice(-29), prevState],
          future: hist.future.slice(1),
        };
        needsRelationalSync = true;
        auditSummary = 'Re-applied live auction action (Redo)';
        break;
    }

    if (recordHist && nextState !== prevState) {
      nextHist = {
        past: [...hist.past.slice(-29), prevState],
        future: [],
      };
    }

    if (needsRelationalSync) {
      syncAuctionRelationalTables(
        db,
        tournamentId,
        current.auctionId,
        current.teamAlphaId,
        current.teamBravoId,
        nextState,
        now
      );
    }

    if (auditSummary) {
      db.prepare(
        `INSERT INTO auction_events (id, auction_id, tournament_id, event_type, summary, player_id, team_id, amount_inr, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`
      ).run(makeId('aev'), current.auctionId, tournamentId, payload.type, auditSummary, now);

      db.prepare(
        `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
         VALUES (?, ?, ?, ?, 'live_auction', ?, ?, NULL, NULL, NULL, ?)`
      ).run(makeId('audit'), actor.id, actor.displayName, `LIVE_${payload.type}`, tournamentId, auditSummary, now);
    }

    if (prevState.status !== 'COMPLETED' && nextState.status === 'COMPLETED') {
      completedNow = true;
    }

    const nextVersion = current.version + 1;
    db.prepare(
      `UPDATE live_auction_sessions SET auction_state_json = ?, history_json = ?, version = ?, updated_at = ? WHERE tournament_id = ?`
    ).run(
      JSON.stringify(nextState),
      JSON.stringify(nextHist),
      nextVersion,
      now,
      tournamentId
    );

    return {
      tournamentId,
      auctionId: current.auctionId,
      teamAlphaId: current.teamAlphaId,
      teamBravoId: current.teamBravoId,
      version: nextVersion,
      canUndo: nextHist.past.length > 0,
      canRedo: nextHist.future.length > 0,
      state: nextState,
      updatedAt: now,
    };
  });

  return { session, auditSummary, completedNow };
}
