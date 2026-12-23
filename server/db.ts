import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildCanonicalTournamentComputed,
  computeTournamentLeaderboard,
} from '../src/engine/leagueAnalytics';
import type {
  AuctionBidRecord,
  AuctionEventRecord,
  AuctionLotRecord,
  AuctionSessionRecord,
  AuditLogRecord,
  CanonicalTournamentComputed,
  CaptainHistoryRecord,
  LeagueMatchRecord,
  LeaguePlayer,
  LeagueSnapshot,
  LeagueTeam,
  MatchPerformanceRecord,
  PlayerValuationRecord,
  Season2OpeningConversionRecord,
  TournamentRecord,
  TournamentRosterRecord,
  TournamentTeamRecord,
  ValuationRuleRecord,
} from '../src/types/league';
import { hashPassword } from './auth';
import { syncAutoPublishedValuations } from './autoValuationSync';
import {
  applySeason1Match3Result,
  applySeason1Match4Result,
  applySeason2EconomyOverhaul,
  applySeason2Match1And2Mvps,
  applySeason2Match1Result,
  applySeason2Match2Result,
  applySreekarMatch3And4Mvps,
  assignSeason2OfficialCaptainsAndUnlockAuction,
  closeSeasonOneAndPrepareSeasonTwo,
  finalizeSeason1Match5AndChampionship,
  reconcileSeason2AuctionFromScreenshots,
} from './matchImport';
import {
  calculatePostMatchValuationProposals,
  computeNormalizedMatchRatings,
  resolveTournamentValuationAnchors,
} from './valuationEngine';

const CR = 10_000_000; // ₹1 Crore = 10,000,000 INR
export const CURRENT_SCHEMA_VERSION = 22;

const SEASON1_SCREENSHOT_ALLOCATIONS = [
  { id: 'player_ankur', team: 'intrepid', base: 25 * CR, price: 44 * CR, method: 'NORMAL_SOLD' },
  { id: 'player_harsh', team: 'intrepid', base: 10 * CR, price: 22 * CR, method: 'NORMAL_SOLD' },
  { id: 'player_sreekar', team: 'ace', base: 20 * CR, price: 20 * CR, method: 'AUTO_SOLD_BASE_PRICE' },
  { id: 'player_manish', team: 'intrepid', base: 8 * CR, price: 17 * CR, method: 'NORMAL_SOLD' },
  { id: 'player_sai', team: 'ace', base: 15 * CR, price: 15 * CR, method: 'AUTO_SOLD_BASE_PRICE' },
  { id: 'player_vansh', team: 'ace', base: 10 * CR, price: 10 * CR, method: 'AUTO_SOLD_BASE_PRICE' },
  { id: 'player_deepak', team: 'intrepid', base: 5 * CR, price: 10 * CR, method: 'NORMAL_SOLD' },
  { id: 'player_prashanth', team: 'ace', base: 5 * CR, price: 7 * CR, method: 'NORMAL_SOLD' },
] as const;

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

export function createLeagueDatabase(dbPath?: string): DatabaseSync {
  const targetPath =
    dbPath ||
    process.env.SAPL_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'sapl_league.sqlite');

  const existedBefore = targetPath !== ':memory:' && fs.existsSync(targetPath);
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec('PRAGMA cache_size = -16000;');

  initializeSchema(db);
  applyVersionedMigrations(db, existedBefore ? targetPath : undefined);
  seedSeasonOneIfEmpty(db);
  return db;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'VIEWER')),
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'VIEWER')),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ign TEXT NOT NULL UNIQUE,
      avatar TEXT NOT NULL,
      tier_label TEXT NOT NULL CHECK (tier_label IN ('ELITE', 'DIAMOND', 'PLATINUM', 'GOLD', 'BRONZE', 'PRO', 'UNDERGODS', 'CAPTAIN')),
      initial_base_price_inr INTEGER NOT NULL CHECK (initial_base_price_inr >= 0),
      season1_final_market_inr INTEGER,
      current_base_price_inr INTEGER NOT NULL CHECK (current_base_price_inr >= 0),
      active_team_id TEXT,
      roster_status TEXT NOT NULL DEFAULT 'FREE_AGENT' CHECK (roster_status IN ('FREE_AGENT', 'ASSIGNED', 'CAPTAIN')),
      is_active_captain INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      short_name TEXT NOT NULL,
      accent_hex TEXT NOT NULL,
      logo TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      season TEXT NOT NULL,
      game TEXT NOT NULL,
      format TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'COMPLETED', 'ARCHIVED')),
      published INTEGER NOT NULL DEFAULT 1,
      wins_to_championship INTEGER NOT NULL DEFAULT 5,
      total_matches INTEGER NOT NULL DEFAULT 9,
      default_purse_inr INTEGER NOT NULL DEFAULT 1000000000,
      max_drafted_per_team INTEGER NOT NULL DEFAULT 4,
      champion_team_id TEXT,
      overall_mvp_player_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (champion_team_id) REFERENCES teams(id) ON DELETE SET NULL,
      FOREIGN KEY (overall_mvp_player_id) REFERENCES players(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tournament_teams (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      captain_player_id TEXT,
      budget_inr INTEGER NOT NULL CHECK (budget_inr >= 0),
      spent_inr INTEGER NOT NULL DEFAULT 0 CHECK (spent_inr >= 0),
      UNIQUE (tournament_id, team_id),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (captain_player_id) REFERENCES players(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS captain_history (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'HISTORICAL')),
      released_at TEXT,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS auctions (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'LIVE', 'COMPLETED')),
      created_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS auction_lots (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      base_price_inr INTEGER NOT NULL CHECK (base_price_inr >= 0),
      status TEXT NOT NULL CHECK (status IN ('AVAILABLE', 'SOLD', 'UNSOLD', 'WITHDRAWN')),
      winning_team_id TEXT,
      purchased_by_captain_id TEXT,
      purchase_price_inr INTEGER,
      method TEXT,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE (auction_id, player_id),
      FOREIGN KEY (auction_id) REFERENCES auctions(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
      FOREIGN KEY (winning_team_id) REFERENCES teams(id) ON DELETE SET NULL,
      FOREIGN KEY (purchased_by_captain_id) REFERENCES players(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tournament_rosters (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      tournament_team_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('CAPTAIN', 'DRAFTED')),
      auction_base_price_inr INTEGER NOT NULL CHECK (auction_base_price_inr >= 0),
      purchase_price_inr INTEGER NOT NULL CHECK (purchase_price_inr >= 0),
      acquired_at TEXT NOT NULL,
      UNIQUE (tournament_id, player_id),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_team_id) REFERENCES tournament_teams(id) ON DELETE CASCADE,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      match_number INTEGER NOT NULL,
      day INTEGER NOT NULL,
      scheduled_at TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'BGMI Match',
      status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'COMPLETED', 'POSTPONED', 'NOT_PLAYED')),
      published INTEGER NOT NULL DEFAULT 1,
      team_a_id TEXT NOT NULL,
      team_b_id TEXT NOT NULL,
      winner_team_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      screenshots_json TEXT NOT NULL DEFAULT '[]',
      UNIQUE (tournament_id, match_number),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (team_a_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (team_b_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (winner_team_id) REFERENCES teams(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS match_player_performances (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      eliminations INTEGER,
      damage_dealt INTEGER,
      damage_taken INTEGER,
      times_eliminated INTEGER,
      assists INTEGER,
      survival_time_seconds INTEGER,
      placement_contribution INTEGER,
      match_rating REAL,
      rating_status TEXT NOT NULL CHECK (rating_status IN ('RATED', 'PENDING', 'OVERRIDDEN')),
      recorded_at TEXT NOT NULL DEFAULT '2026-12-14T12:00:00.000Z',
      UNIQUE (match_id, player_id),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS mvp_awards (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      awarded_at TEXT NOT NULL,
      UNIQUE (match_id, player_id),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS valuation_rules (
      id TEXT PRIMARY KEY,
      min_change_pct REAL NOT NULL,
      max_change_pct REAL NOT NULL,
      elim_weight REAL NOT NULL DEFAULT 40,
      prior_record_weight REAL NOT NULL DEFAULT 25,
      match_mvp_weight REAL NOT NULL DEFAULT 15,
      overall_mvp_weight REAL NOT NULL DEFAULT 20,
      damage_weight REAL NOT NULL DEFAULT 0,
      rating_weight REAL NOT NULL DEFAULT 0,
      consistency_weight REAL NOT NULL DEFAULT 0,
      survival_weight REAL NOT NULL DEFAULT 0,
      damage_taken_weight REAL NOT NULL DEFAULT 0,
      trend_weight REAL NOT NULL DEFAULT 0,
      recent_form_weight_pct REAL NOT NULL DEFAULT 0,
      smoothing_factor REAL NOT NULL DEFAULT 0.65,
      mvp_bonus_pct REAL NOT NULL DEFAULT 0,
      min_matches_full_weight INTEGER NOT NULL DEFAULT 4,
      step_inr INTEGER NOT NULL,
      min_floor_inr INTEGER NOT NULL,
      max_cap_inr INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS player_valuation_history (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      match_id TEXT,
      old_base_price_inr INTEGER NOT NULL,
      suggested_base_price_inr INTEGER NOT NULL,
      final_base_price_inr INTEGER,
      change_pct REAL NOT NULL,
      performance_index REAL NOT NULL,
      trend_direction TEXT NOT NULL DEFAULT 'STABLE',
      source_type TEXT NOT NULL DEFAULT 'AUTO_MATCH',
      breakdown_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'HOLD', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
      reason TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS auction_opening_conversions (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      formula_version TEXT NOT NULL,
      source_market_price_inr INTEGER NOT NULL,
      median_market_price_inr REAL NOT NULL,
      unrounded_compressed_inr REAL NOT NULL,
      compressed_opening_inr INTEGER NOT NULL,
      assigned_tier TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (tournament_id, player_id, formula_version),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      reason TEXT,
      before_json TEXT,
      after_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tt_tournament ON tournament_teams(tournament_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_lots_auction ON auction_lots(auction_id);
    CREATE INDEX IF NOT EXISTS idx_lots_player ON auction_lots(player_id);
    CREATE INDEX IF NOT EXISTS idx_lots_tour_status ON auction_lots(tournament_id, status);
    CREATE INDEX IF NOT EXISTS idx_rosters_tournament ON tournament_rosters(tournament_id);
    CREATE INDEX IF NOT EXISTS idx_rosters_tour_team ON tournament_rosters(tournament_id, team_id);
    CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);
    CREATE INDEX IF NOT EXISTS idx_perf_match ON match_player_performances(match_id);
    CREATE INDEX IF NOT EXISTS idx_perf_player_tour ON match_player_performances(player_id, tournament_id);
    CREATE INDEX IF NOT EXISTS idx_mvps_match ON mvp_awards(match_id);
    CREATE INDEX IF NOT EXISTS idx_val_player_tour ON player_valuation_history(player_id, tournament_id);
    CREATE INDEX IF NOT EXISTS idx_val_status_created ON player_valuation_history(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auction_bids (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      lot_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
      increment_used_inr INTEGER NOT NULL CHECK (increment_used_inr >= 0),
      created_at TEXT NOT NULL,
      FOREIGN KEY (auction_id) REFERENCES auctions(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (lot_id) REFERENCES auction_lots(id) ON DELETE CASCADE,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS auction_events (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL,
      tournament_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      player_id TEXT,
      team_id TEXT,
      amount_inr INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (auction_id) REFERENCES auctions(id) ON DELETE CASCADE,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_auction_sessions (
      tournament_id TEXT PRIMARY KEY,
      auction_id TEXT,
      team_alpha_id TEXT NOT NULL,
      team_bravo_id TEXT NOT NULL,
      auction_state_json TEXT NOT NULL,
      history_json TEXT NOT NULL DEFAULT '[]',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
      FOREIGN KEY (auction_id) REFERENCES auctions(id) ON DELETE SET NULL,
      FOREIGN KEY (team_alpha_id) REFERENCES teams(id) ON DELETE RESTRICT,
      FOREIGN KEY (team_bravo_id) REFERENCES teams(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      data_base64 TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bids_auction ON auction_bids(auction_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_bids_tour_created ON auction_bids(tournament_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_auction ON auction_events(auction_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_tour_created ON auction_events(tournament_id, created_at DESC);
  `);
}

export function getAppliedMigrations(
  db: DatabaseSync
): { version: number; name: string; appliedAt: string }[] {
  return (
    db
      .prepare(`SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC`)
      .all() as any[]
  ).map((r) => ({
    version: r.version,
    name: r.name,
    appliedAt: r.applied_at,
  }));
}

export function applyVersionedMigrations(db: DatabaseSync, sourceDbFilePath?: string): void {
  const migrations: { version: number; name: string; up: () => void }[] = [
    {
      version: 1,
      name: 'initial_relational_league_schema',
      up: () => {
        // Core schema initialized idempotently in initializeSchema
      },
    },
    {
      version: 2,
      name: 'add_match_format_and_perf_recorded_at',
      up: () => {
        const matchCols = (db.prepare(`PRAGMA table_info(matches)`).all() as any[]).map(
          (c) => c.name
        );
        if (!matchCols.includes('format')) {
          db.exec(`ALTER TABLE matches ADD COLUMN format TEXT NOT NULL DEFAULT 'BGMI Match'`);
        }
        const perfCols = (
          db.prepare(`PRAGMA table_info(match_player_performances)`).all() as any[]
        ).map((c) => c.name);
        if (!perfCols.includes('recorded_at')) {
          db.exec(
            `ALTER TABLE match_player_performances ADD COLUMN recorded_at TEXT NOT NULL DEFAULT '2026-12-14T12:00:00.000Z'`
          );
        }
      },
    },
    {
      version: 3,
      name: 'enable_versioned_migrations_and_backup_integrity',
      up: () => {
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status);
          CREATE INDEX IF NOT EXISTS idx_lots_status ON auction_lots(status);
        `);
      },
    },
    {
      version: 4,
      name: 'unify_live_auction_bids_events_and_media_storage',
      up: () => {
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_bids_auction ON auction_bids(auction_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_events_auction ON auction_events(auction_id, created_at DESC);
        `);
      },
    },
    {
      version: 5,
      name: 'reconcile_season1_screenshot_purchase_prices',
      up: () => {
        const s1Tour = db.prepare(`SELECT id FROM tournaments WHERE id = 'tour_spl_s1'`).get();
        if (!s1Tour) return;

        let reconciledLots = 0;
        for (const rec of SEASON1_SCREENSHOT_ALLOCATIONS) {
          const lot = db
            .prepare(`SELECT id, method, purchase_price_inr FROM auction_lots WHERE auction_id = 'auc_spl_s1' AND player_id = ?`)
            .get(rec.id) as { id: string; method: string | null; purchase_price_inr: number | null } | undefined;

          if (!lot || lot.method === 'CORRECTION') continue;

          if (lot.method === 'SEASON_1_RECORD' || lot.purchase_price_inr !== rec.price || lot.method !== rec.method) {
            db.prepare(
              `UPDATE auction_lots
               SET base_price_inr = ?, winning_team_id = ?, purchase_price_inr = ?, method = ?, notes = ?
               WHERE id = ?`
            ).run(
              rec.base,
              rec.team,
              rec.price,
              rec.method,
              'Reconciled from verified Season 1 Live Auction Analytics screenshot',
              lot.id
            );

            db.prepare(
              `UPDATE tournament_rosters
               SET auction_base_price_inr = ?, purchase_price_inr = ?, team_id = ?
               WHERE tournament_id = 'tour_spl_s1' AND player_id = ? AND role = 'DRAFTED'`
            ).run(rec.base, rec.price, rec.team, rec.id);

            const aev = db
              .prepare(`SELECT id FROM auction_events WHERE id = ?`)
              .get(`aev_git_${rec.id}`);
            if (aev) {
              db.prepare(
                `UPDATE auction_events
                 SET summary = ?, team_id = ?, amount_inr = ?
                 WHERE id = ?`
              ).run(
                `Screenshot-verified outcome: ${rec.method} (${Math.round(rec.price / CR)} Cr, Base ${Math.round(rec.base / CR)} Cr; intermediate bids unrecorded)`,
                rec.team,
                rec.price,
                `aev_git_${rec.id}`
              );
            }
            reconciledLots++;
          }
        }

        // Recompute Season 1 team spent totals strictly from DRAFTED roster purchase prices
        for (const tid of ['ace', 'intrepid'] as const) {
          const spentRow = db
            .prepare(
              `SELECT COALESCE(SUM(purchase_price_inr), 0) AS total
               FROM tournament_rosters
               WHERE tournament_id = 'tour_spl_s1' AND team_id = ? AND role = 'DRAFTED'`
            )
            .get(tid) as { total: number };
          db.prepare(
            `UPDATE tournament_teams SET spent_inr = ? WHERE tournament_id = 'tour_spl_s1' AND team_id = ?`
          ).run(spentRow.total, tid);
        }

        if (reconciledLots > 0) {
          // Clear cached Season 1 live snapshot so live_auction_sessions rebuilds cleanly from updated auction_lots
          db.prepare(`DELETE FROM live_auction_sessions WHERE tournament_id = 'tour_spl_s1'`).run();
          db.prepare(
            `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
             VALUES (?, 'system', 'Screenshot Forensic Recovery', 'SCREENSHOT_PRICE_RECONCILED', 'auction', 'auc_spl_s1', ?, ?, ?, ?, ?)`
          ).run(
            `audit_screenshot_rec_${Date.now()}`,
            `Reconciled ${reconciledLots} Season 1 drafted lots to verified auction screenshot totals (₹145 Cr total: INT ₹93 Cr, Ace ₹52 Cr, Remaining ₹55 Cr; base prices preserved)`,
            'Historical Season 1 Live Auction Analytics screenshot evidence (no intermediate bids fabricated)',
            JSON.stringify({ totalSpentInr: 98 * CR, aceSpentInr: 50 * CR, intrepidSpentInr: 48 * CR }),
            JSON.stringify({ totalSpentInr: 145 * CR, aceSpentInr: 52 * CR, intrepidSpentInr: 93 * CR, remainingInr: 55 * CR }),
            new Date().toISOString()
          );
        }
      },
    },
    {
      version: 6,
      name: 'upgrade_market_valuation_system_v6',
      up: () => {
        const vrCols = (db.prepare(`PRAGMA table_info(valuation_rules)`).all() as any[]).map(
          (c) => c.name
        );
        if (!vrCols.includes('survival_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN survival_weight REAL NOT NULL DEFAULT 10`);
        }
        if (!vrCols.includes('damage_taken_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN damage_taken_weight REAL NOT NULL DEFAULT 10`);
        }
        if (!vrCols.includes('trend_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN trend_weight REAL NOT NULL DEFAULT 10`);
        }
        if (!vrCols.includes('min_matches_full_weight')) {
          db.exec(
            `ALTER TABLE valuation_rules ADD COLUMN min_matches_full_weight INTEGER NOT NULL DEFAULT 4`
          );
        }
        if (!vrCols.includes('recent_form_weight_pct')) {
          db.exec(
            `ALTER TABLE valuation_rules ADD COLUMN recent_form_weight_pct REAL NOT NULL DEFAULT 40`
          );
        }
        if (!vrCols.includes('smoothing_factor')) {
          db.exec(
            `ALTER TABLE valuation_rules ADD COLUMN smoothing_factor REAL NOT NULL DEFAULT 0.65`
          );
        }

        const pvhInfo = db
          .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'player_valuation_history'`)
          .get() as { sql?: string } | undefined;
        const pvhCols = (
          db.prepare(`PRAGMA table_info(player_valuation_history)`).all() as any[]
        ).map((c) => c.name);
        const needsTableUpgrade =
          !pvhInfo?.sql?.includes("'SUPERSEDED'") ||
          !pvhCols.includes('trend_direction') ||
          !pvhCols.includes('source_type') ||
          !pvhCols.includes('breakdown_json');

        if (needsTableUpgrade) {
          db.exec(`
            CREATE TABLE player_valuation_history_v6 (
              id TEXT PRIMARY KEY,
              player_id TEXT NOT NULL,
              tournament_id TEXT NOT NULL,
              match_id TEXT,
              old_base_price_inr INTEGER NOT NULL,
              suggested_base_price_inr INTEGER NOT NULL,
              final_base_price_inr INTEGER,
              change_pct REAL NOT NULL,
              performance_index REAL NOT NULL,
              trend_direction TEXT NOT NULL DEFAULT 'STABLE',
              source_type TEXT NOT NULL DEFAULT 'AUTO_MATCH',
              breakdown_json TEXT NOT NULL DEFAULT '{}',
              status TEXT NOT NULL CHECK (status IN ('PENDING', 'HOLD', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
              reason TEXT NOT NULL DEFAULT '',
              reviewed_by TEXT,
              created_at TEXT NOT NULL,
              reviewed_at TEXT,
              FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
              FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
              FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE SET NULL
            );
          `);
          const trendExpr = pvhCols.includes('trend_direction') ? 'trend_direction' : `'STABLE'`;
          const srcExpr = pvhCols.includes('source_type') ? 'source_type' : `'LEGACY'`;
          const bkExpr = pvhCols.includes('breakdown_json') ? 'breakdown_json' : `'{}'`;
          db.exec(`
            INSERT INTO player_valuation_history_v6 (
              id, player_id, tournament_id, match_id, old_base_price_inr, suggested_base_price_inr,
              final_base_price_inr, change_pct, performance_index, trend_direction, source_type, breakdown_json,
              status, reason, reviewed_by, created_at, reviewed_at
            )
            SELECT
              id, player_id, tournament_id, match_id, old_base_price_inr, suggested_base_price_inr,
              final_base_price_inr, change_pct, performance_index, ${trendExpr}, ${srcExpr}, ${bkExpr},
              status, reason, reviewed_by, created_at, reviewed_at
            FROM player_valuation_history;
            DROP TABLE player_valuation_history;
            ALTER TABLE player_valuation_history_v6 RENAME TO player_valuation_history;
            CREATE INDEX IF NOT EXISTS idx_val_player_tour ON player_valuation_history(player_id, tournament_id);
          `);
        }

        // Convert legacy unreviewed PENDING queue items seamlessly to automated published market values
        const hasPendingS1 = db
          .prepare(`SELECT COUNT(*) AS cnt FROM player_valuation_history WHERE tournament_id = 'tour_spl_s1' AND status = 'PENDING'`)
          .get() as { cnt: number };
        if (hasPendingS1.cnt > 0) {
          syncAutoPublishedValuations(db, {
            tournamentId: 'tour_spl_s1',
            matchId: 'match_s1_2',
            sourceType: 'AUTO_MATCH',
            actorUserId: 'system',
            actorName: 'Automated Valuation Engine',
          });
        }
      },
    },
    {
      version: 7,
      name: 'four_factor_bgmi_valuation_engine_v7',
      up: () => {
        const tourCols = (db.prepare(`PRAGMA table_info(tournaments)`).all() as any[]).map(
          (c) => c.name
        );
        if (!tourCols.includes('overall_mvp_player_id')) {
          db.exec(
            `ALTER TABLE tournaments ADD COLUMN overall_mvp_player_id TEXT REFERENCES players(id) ON DELETE SET NULL`
          );
        }

        const vrCols = (db.prepare(`PRAGMA table_info(valuation_rules)`).all() as any[]).map(
          (c) => c.name
        );
        if (!vrCols.includes('prior_record_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN prior_record_weight REAL NOT NULL DEFAULT 25`);
        }
        if (!vrCols.includes('match_mvp_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN match_mvp_weight REAL NOT NULL DEFAULT 15`);
        }
        if (!vrCols.includes('overall_mvp_weight')) {
          db.exec(`ALTER TABLE valuation_rules ADD COLUMN overall_mvp_weight REAL NOT NULL DEFAULT 20`);
        }

        // Enforce 4 official performance & valuation weights (40% Kills, 25% Prior Records, 15% Match MVP, 20% Overall MVP)
        db.exec(`
          UPDATE valuation_rules
          SET elim_weight = 40,
              prior_record_weight = 25,
              match_mvp_weight = 15,
              overall_mvp_weight = 20,
              damage_weight = 0,
              rating_weight = 0,
              consistency_weight = 0,
              survival_weight = 0,
              damage_taken_weight = 0,
              trend_weight = 0,
              recent_form_weight_pct = 0,
              mvp_bonus_pct = 0;
        `);

        // Upgrade active Season 1 automated valuations cleanly from legacy formula -> strict 4-factor formula
        const s1Completed = db
          .prepare(`SELECT COUNT(*) AS cnt FROM matches WHERE tournament_id = 'tour_spl_s1' AND status = 'COMPLETED' AND published = 1`)
          .get() as { cnt: number };

        if (s1Completed.cnt > 0) {
          db.prepare(
            `UPDATE player_valuation_history
             SET status = 'SUPERSEDED'
             WHERE tournament_id = 'tour_spl_s1' AND status = 'APPROVED' AND source_type != 'MANUAL_OVERRIDE'`
          ).run();

          db.prepare(
            `UPDATE players
             SET current_base_price_inr = initial_base_price_inr
             WHERE id NOT IN (
               SELECT player_id FROM player_valuation_history WHERE status = 'APPROVED' AND source_type = 'MANUAL_OVERRIDE'
             )`
          ).run();

          syncAutoPublishedValuations(db, {
            tournamentId: 'tour_spl_s1',
            matchId: 'match_s1_2',
            sourceType: 'AUTO_MATCH',
            actorUserId: 'system',
            actorName: '4-Factor Automated Engine Migration (v7)',
          });
        }
      },
    },
    {
      version: 8,
      name: 'repair_season1_purchase_anchored_valuations',
      up: () => {
        const s1Completed = db
          .prepare(`SELECT COUNT(*) AS cnt FROM matches WHERE tournament_id = 'tour_spl_s1' AND status = 'COMPLETED' AND published = 1`)
          .get() as { cnt: number };
        if (s1Completed.cnt === 0) return;

        // Reconcile historical Season 1 valuations cleanly against verified winning auction purchase prices
        // (₹44, 22, 20, 17, 15, 10, 10, 7 Cr = ₹145 Cr total; captains retain ₹15 Cr opening rule)
        db.prepare(
          `UPDATE player_valuation_history
           SET status = 'SUPERSEDED'
           WHERE tournament_id = 'tour_spl_s1' AND status = 'APPROVED' AND source_type != 'MANUAL_OVERRIDE'`
        ).run();

        syncAutoPublishedValuations(db, {
          tournamentId: 'tour_spl_s1',
          matchId: 'match_s1_2',
          sourceType: 'AUTO_RECALC',
          actorUserId: 'system',
          actorName: 'Purchase-Price Anchor Reconciliation (v8)',
        });
      },
    },
    {
      version: 9,
      name: 'apply_relative_exponential_valuation_model_v2',
      up: () => {
        const s1Completed = db
          .prepare(`SELECT COUNT(*) AS cnt FROM matches WHERE tournament_id = 'tour_spl_s1' AND status = 'COMPLETED' AND published = 1`)
          .get() as { cnt: number };
        if (s1Completed.cnt === 0) return;

        // Mark earlier fixed-cap valuations SUPERSEDED without removing audit history
        db.prepare(
          `UPDATE player_valuation_history
           SET status = 'SUPERSEDED'
           WHERE tournament_id = 'tour_spl_s1' AND status = 'APPROVED' AND source_type != 'MANUAL_OVERRIDE'`
        ).run();

        // Reset players without manual override back to fixed anchor prior to clean relative recomputation
        syncAutoPublishedValuations(db, {
          tournamentId: 'tour_spl_s1',
          matchId: 'match_s1_2',
          sourceType: 'AUTO_MATCH',
          actorUserId: 'system',
          actorName: 'Relative Exponential Model (v9)',
          triggerEvent: 'MIGRATION_V9_RELATIVE_EXP2',
        });
      },
    },
    {
      version: 10,
      name: 'record_season1_match3_official_result',
      up: () => {
        const match3 = db
          .prepare(`SELECT id, status FROM matches WHERE id = 'match_s1_3' AND tournament_id = 'tour_spl_s1'`)
          .get() as { id: string; status: string } | undefined;
        if (!match3) return;
        const perfCount = (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM match_player_performances WHERE match_id = 'match_s1_3'`)
            .get() as { cnt: number }
        ).cnt;
        if (match3.status === 'COMPLETED' && perfCount === 10) return;

        applySeason1Match3Result(db, {
          actorUserId: 'system',
          actorName: 'Match 3 Official Result Import (v10)',
          triggerEvent: 'MIGRATION_V10_MATCH_3_COMPLETED',
          syncValuations: true,
        });
      },
    },
    {
      version: 11,
      name: 'record_season1_match4_official_result',
      up: () => {
        const match4 = db
          .prepare(`SELECT id, status FROM matches WHERE id = 'match_s1_4' AND tournament_id = 'tour_spl_s1'`)
          .get() as { id: string; status: string } | undefined;
        if (!match4) return;
        const perfCount = (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM match_player_performances WHERE match_id = 'match_s1_4'`)
            .get() as { cnt: number }
        ).cnt;
        if (match4.status === 'COMPLETED' && perfCount === 10) return;

        applySeason1Match4Result(db, {
          actorUserId: 'system',
          actorName: 'Match 4 Official Result Import (v11)',
          triggerEvent: 'MIGRATION_V11_MATCH_4_COMPLETED',
          syncValuations: true,
        });
      },
    },
    {
      version: 12,
      name: 'record_sreekar_match3_and_match4_mvps',
      up: () => {
        applySreekarMatch3And4Mvps(db, {
          actorUserId: 'system',
          actorName: 'Season 1 MVP Correction (v12)',
        });
      },
    },
    {
      version: 13,
      name: 'finalize_season1_match5_and_bo7_championship',
      up: () => {
        finalizeSeason1Match5AndChampionship(db, {
          actorUserId: 'system',
          actorName: 'Season 1 Championship Conclusion (v13)',
          triggerEvent: 'MIGRATION_V13_MATCH_5_CHAMPIONSHIP',
          syncValuations: true,
        });
      },
    },
    {
      version: 14,
      name: 'close_season1_revalue_and_prepare_season2',
      up: () => {
        const pCols = (db.prepare(`PRAGMA table_info(players)`).all() as any[]).map((c) => c.name);
        if (!pCols.includes('active_team_id')) {
          db.exec(`ALTER TABLE players ADD COLUMN active_team_id TEXT`);
        }
        if (!pCols.includes('roster_status')) {
          db.exec(`ALTER TABLE players ADD COLUMN roster_status TEXT NOT NULL DEFAULT 'FREE_AGENT'`);
        }
        if (!pCols.includes('is_active_captain')) {
          db.exec(`ALTER TABLE players ADD COLUMN is_active_captain INTEGER NOT NULL DEFAULT 0`);
        }
        const chCols = (db.prepare(`PRAGMA table_info(captain_history)`).all() as any[]).map((c) => c.name);
        if (!chCols.includes('status')) {
          db.exec(`ALTER TABLE captain_history ADD COLUMN status TEXT NOT NULL DEFAULT 'HISTORICAL'`);
        }
        if (!chCols.includes('released_at')) {
          db.exec(`ALTER TABLE captain_history ADD COLUMN released_at TEXT`);
        }

        closeSeasonOneAndPrepareSeasonTwo(db, {
          actorUserId: 'system',
          actorName: 'Season 1 Closure & Season 2 Prep (v14)',
        });
      },
    },
    {
      version: 15,
      name: 'reclassify_ajay_arpit_undergods_5cr',
      up: () => {
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE players
           SET tier_label = 'UNDERGODS',
               initial_base_price_inr = ?,
               updated_at = ?
           WHERE id IN ('player_ajay', 'player_arpit')`
        ).run(5 * CR, now);

        db.prepare(
          `UPDATE tournament_rosters
           SET auction_base_price_inr = ?
           WHERE tournament_id = 'tour_spl_s1'
             AND player_id IN ('player_ajay', 'player_arpit')`
        ).run(5 * CR);

        closeSeasonOneAndPrepareSeasonTwo(db, {
          actorUserId: 'system',
          actorName: 'Ajay & Arpit Reclassified to Undergods ₹5 Cr Base (v15)',
          now,
        });
      },
    },
    {
      version: 16,
      name: 'schedule_season2_official_details',
      up: () => {
        const now = new Date().toISOString();
        closeSeasonOneAndPrepareSeasonTwo(db, {
          actorUserId: 'system',
          actorName: 'Season 2 Official Scheduling (16 Jan 2027, Best of 7) (v16)',
          now,
        });
      },
    },
    {
      version: 17,
      name: 'overhaul_season2_sqrt_economy_v1',
      up: () => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS auction_opening_conversions (
            id TEXT PRIMARY KEY,
            tournament_id TEXT NOT NULL,
            player_id TEXT NOT NULL,
            formula_version TEXT NOT NULL,
            source_market_price_inr INTEGER NOT NULL,
            median_market_price_inr REAL NOT NULL,
            unrounded_compressed_inr REAL NOT NULL,
            compressed_opening_inr INTEGER NOT NULL,
            assigned_tier TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE (tournament_id, player_id, formula_version),
            FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
            FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
          );
        `);
        const now = new Date().toISOString();
        applySeason2EconomyOverhaul(db, {
          actorUserId: 'system',
          actorName: 'Season 2 Economy Overhaul — Sqrt Compression + ₹70 Cr Purse + 5 Tiers (v17)',
          now,
        });
      },
    },
    {
      version: 18,
      name: 'assign_season2_captains_sai_deepak_unlock_auction',
      up: () => {
        const now = new Date().toISOString();
        assignSeason2OfficialCaptainsAndUnlockAuction(db, {
          actorUserId: 'system',
          actorName: 'Official Season 2 Captains Assigned (Sai [ACE], Deepak [INTREPID]) & Auction Unlocked (v18)',
          now,
        });
      },
    },
    {
      version: 19,
      name: 'reconcile_season2_auction_screenshots_108_49cr',
      up: () => {
        reconcileSeason2AuctionFromScreenshots(db, {
          actorUserId: 'system',
          actorName: 'Official Season 2 Auction Screenshot Reconciliation (₹108.49 Cr, 8/8 Sold) (v19)',
          now: '2026-12-16T09:38:14.000Z',
        });
      },
    },
    {
      version: 20,
      name: 'import_season2_match1_official_result',
      up: () => {
        applySeason2Match1Result(db, {
          actorUserId: 'system',
          actorName: 'Official Season 2 Match 1 Import (Team Ace 1–0, 49–47 Elims) (v20)',
          now: '2026-12-23T09:50:00.000Z',
        });
      },
    },
    {
      version: 21,
      name: 'import_season2_match2_official_result',
      up: () => {
        applySeason2Match2Result(db, {
          actorUserId: 'system',
          actorName: 'Official Season 2 Match 2 Import (Team Ace 2–0, 67–34 Kills, 23,272 Dmg) (v21)',
          now: '2026-12-23T10:15:00.000Z',
        });
      },
    },
    {
      version: 22,
      name: 'assign_season2_m1_sreekar_m2_harsh_mvps',
      up: () => {
        applySeason2Match1And2Mvps(db, {
          actorUserId: 'system',
          actorName: 'Official Season 2 MVPs (M1 Sreekar, M2 Harsh) (v22)',
          now: '2026-12-23T10:20:00.000Z',
        });
      },
    },
  ];

  const applied = new Set(getAppliedMigrations(db).map((m) => m.version));
  const pending = migrations.filter((m) => !applied.has(m.version));
  if (pending.length === 0) return;

  // Data-loss prevention guard: before migrating any existing database file, create a verified binary backup copy
  if (sourceDbFilePath && fs.existsSync(sourceDbFilePath)) {
    const existingRows = db
      .prepare(`SELECT (SELECT COUNT(*) FROM tournaments) + (SELECT COUNT(*) FROM players) AS cnt`)
      .get() as { cnt: number };
    if (existingRows.cnt > 0) {
      try {
        const bkDir = process.env.SAPL_BACKUP_DIR
          ? path.resolve(process.env.SAPL_BACKUP_DIR)
          : path.resolve(process.cwd(), 'data', 'backups');
        fs.mkdirSync(bkDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        fs.copyFileSync(
          sourceDbFilePath,
          path.join(bkDir, `pre_migration_${stamp}.sqlite`)
        );
      } catch (err) {
        console.warn('Pre-migration SQLite snapshot warning:', err);
      }
    }
  }

  // Upgrade matches CHECK constraint to allow 'NOT_PLAYED' outside foreign-key cascades before transactions run
  const matchesSql = (
    db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'matches'`).get() as
      | { sql?: string }
      | undefined
  )?.sql;
  if (matchesSql && !matchesSql.includes("'NOT_PLAYED'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      withTransaction(db, () => {
        db.exec(`
          CREATE TABLE matches_v13 (
            id TEXT PRIMARY KEY,
            tournament_id TEXT NOT NULL,
            match_number INTEGER NOT NULL,
            day INTEGER NOT NULL,
            scheduled_at TEXT NOT NULL,
            format TEXT NOT NULL DEFAULT 'BGMI Match',
            status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'COMPLETED', 'POSTPONED', 'NOT_PLAYED')),
            published INTEGER NOT NULL DEFAULT 1,
            team_a_id TEXT NOT NULL,
            team_b_id TEXT NOT NULL,
            winner_team_id TEXT,
            notes TEXT NOT NULL DEFAULT '',
            screenshots_json TEXT NOT NULL DEFAULT '[]',
            UNIQUE (tournament_id, match_number),
            FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
            FOREIGN KEY (team_a_id) REFERENCES teams(id) ON DELETE RESTRICT,
            FOREIGN KEY (team_b_id) REFERENCES teams(id) ON DELETE RESTRICT,
            FOREIGN KEY (winner_team_id) REFERENCES teams(id) ON DELETE SET NULL
          );
          INSERT INTO matches_v13 (
            id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json
          )
          SELECT
            id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json
          FROM matches;
          DROP TABLE matches;
          ALTER TABLE matches_v13 RENAME TO matches;
          CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
    const fkIssues = db.prepare(`PRAGMA foreign_key_check`).all() as any[];
    if (fkIssues.length > 0) {
      throw new Error(`Foreign-key check failed after rebuilding matches table: ${JSON.stringify(fkIssues)}`);
    }
  }

  // Upgrade players CHECK constraint to support all 5 Season 2 tiers (ELITE, DIAMOND, PLATINUM, GOLD, BRONZE) + season1_final_market_inr
  const playersSql = (
    db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'players'`).get() as
      | { sql?: string }
      | undefined
  )?.sql;
  if (playersSql && !playersSql.includes("'DIAMOND'")) {
    const pCols = (db.prepare(`PRAGMA table_info(players)`).all() as any[]).map((c) => c.name);
    const hasS1Market = pCols.includes('season1_final_market_inr');
    const hasActiveTeam = pCols.includes('active_team_id');
    const hasRosterStatus = pCols.includes('roster_status');
    const hasActiveCap = pCols.includes('is_active_captain');
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      withTransaction(db, () => {
        db.exec(`
          CREATE TABLE players_v17 (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            ign TEXT NOT NULL UNIQUE,
            avatar TEXT NOT NULL,
            tier_label TEXT NOT NULL CHECK (tier_label IN ('ELITE', 'DIAMOND', 'PLATINUM', 'GOLD', 'BRONZE', 'PRO', 'UNDERGODS', 'CAPTAIN')),
            initial_base_price_inr INTEGER NOT NULL CHECK (initial_base_price_inr >= 0),
            season1_final_market_inr INTEGER,
            current_base_price_inr INTEGER NOT NULL CHECK (current_base_price_inr >= 0),
            active_team_id TEXT,
            roster_status TEXT NOT NULL DEFAULT 'FREE_AGENT' CHECK (roster_status IN ('FREE_AGENT', 'ASSIGNED', 'CAPTAIN')),
            is_active_captain INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO players_v17 (
            id, name, ign, avatar, tier_label, initial_base_price_inr, season1_final_market_inr, current_base_price_inr,
            active_team_id, roster_status, is_active_captain, created_at, updated_at
          )
          SELECT
            id, name, ign, avatar, tier_label, initial_base_price_inr,
            ${hasS1Market ? 'season1_final_market_inr' : 'NULL'},
            current_base_price_inr,
            ${hasActiveTeam ? 'active_team_id' : 'NULL'},
            ${hasRosterStatus ? 'roster_status' : "'FREE_AGENT'"},
            ${hasActiveCap ? 'is_active_captain' : '0'},
            created_at, updated_at
          FROM players;
          DROP TABLE players;
          ALTER TABLE players_v17 RENAME TO players;
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
    const fkIssuesPlayers = db.prepare(`PRAGMA foreign_key_check`).all() as any[];
    if (fkIssuesPlayers.length > 0) {
      throw new Error(`Foreign-key check failed after rebuilding players table: ${JSON.stringify(fkIssuesPlayers)}`);
    }
  }

  withTransaction(db, () => {
    const insertMig = db.prepare(
      `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`
    );
    for (const mig of pending) {
      mig.up();
      insertMig.run(mig.version, mig.name, new Date().toISOString());
    }
  });
}

function seedSeasonOneIfEmpty(db: DatabaseSync): void {
  const existingCounts = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM tournaments) AS t_cnt,
         (SELECT COUNT(*) FROM players) AS p_cnt,
         (SELECT COUNT(*) FROM matches) AS m_cnt`
    )
    .get() as { t_cnt: number; p_cnt: number; m_cnt: number };
  if (existingCounts.t_cnt > 0 || existingCounts.p_cnt > 0 || existingCounts.m_cnt > 0) {
    return;
  }

  const now = '2026-12-14T12:00:00.000Z';
  const adminPassword =
    process.env.ADMIN_PASSWORD || process.env.SAPL_ADMIN_PASSWORD || 'SAPL@2026';

  // Upgrade matches CHECK constraint to allow 'NOT_PLAYED' outside foreign-key cascades before transactions run
  const matchesSql = (
    db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'matches'`).get() as
      | { sql?: string }
      | undefined
  )?.sql;
  if (matchesSql && !matchesSql.includes("'NOT_PLAYED'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      withTransaction(db, () => {
        db.exec(`
          CREATE TABLE matches_v13 (
            id TEXT PRIMARY KEY,
            tournament_id TEXT NOT NULL,
            match_number INTEGER NOT NULL,
            day INTEGER NOT NULL,
            scheduled_at TEXT NOT NULL,
            format TEXT NOT NULL DEFAULT 'BGMI Match',
            status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'COMPLETED', 'POSTPONED', 'NOT_PLAYED')),
            published INTEGER NOT NULL DEFAULT 1,
            team_a_id TEXT NOT NULL,
            team_b_id TEXT NOT NULL,
            winner_team_id TEXT,
            notes TEXT NOT NULL DEFAULT '',
            screenshots_json TEXT NOT NULL DEFAULT '[]',
            UNIQUE (tournament_id, match_number),
            FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
            FOREIGN KEY (team_a_id) REFERENCES teams(id) ON DELETE RESTRICT,
            FOREIGN KEY (team_b_id) REFERENCES teams(id) ON DELETE RESTRICT,
            FOREIGN KEY (winner_team_id) REFERENCES teams(id) ON DELETE SET NULL
          );
          INSERT INTO matches_v13 (
            id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json
          )
          SELECT
            id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json
          FROM matches;
          DROP TABLE matches;
          ALTER TABLE matches_v13 RENAME TO matches;
          CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
    const fkIssues = db.prepare(`PRAGMA foreign_key_check`).all() as any[];
    if (fkIssues.length > 0) {
      throw new Error(`Foreign-key check failed after rebuilding matches table: ${JSON.stringify(fkIssues)}`);
    }
  }

  // Upgrade players CHECK constraint to support all 5 Season 2 tiers (ELITE, DIAMOND, PLATINUM, GOLD, BRONZE) + season1_final_market_inr
  const playersSql = (
    db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'players'`).get() as
      | { sql?: string }
      | undefined
  )?.sql;
  if (playersSql && !playersSql.includes("'DIAMOND'")) {
    const pCols = (db.prepare(`PRAGMA table_info(players)`).all() as any[]).map((c) => c.name);
    const hasS1Market = pCols.includes('season1_final_market_inr');
    const hasActiveTeam = pCols.includes('active_team_id');
    const hasRosterStatus = pCols.includes('roster_status');
    const hasActiveCap = pCols.includes('is_active_captain');
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      withTransaction(db, () => {
        db.exec(`
          CREATE TABLE players_v17 (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            ign TEXT NOT NULL UNIQUE,
            avatar TEXT NOT NULL,
            tier_label TEXT NOT NULL CHECK (tier_label IN ('ELITE', 'DIAMOND', 'PLATINUM', 'GOLD', 'BRONZE', 'PRO', 'UNDERGODS', 'CAPTAIN')),
            initial_base_price_inr INTEGER NOT NULL CHECK (initial_base_price_inr >= 0),
            season1_final_market_inr INTEGER,
            current_base_price_inr INTEGER NOT NULL CHECK (current_base_price_inr >= 0),
            active_team_id TEXT,
            roster_status TEXT NOT NULL DEFAULT 'FREE_AGENT' CHECK (roster_status IN ('FREE_AGENT', 'ASSIGNED', 'CAPTAIN')),
            is_active_captain INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO players_v17 (
            id, name, ign, avatar, tier_label, initial_base_price_inr, season1_final_market_inr, current_base_price_inr,
            active_team_id, roster_status, is_active_captain, created_at, updated_at
          )
          SELECT
            id, name, ign, avatar, tier_label, initial_base_price_inr,
            ${hasS1Market ? 'season1_final_market_inr' : 'NULL'},
            current_base_price_inr,
            ${hasActiveTeam ? 'active_team_id' : 'NULL'},
            ${hasRosterStatus ? 'roster_status' : "'FREE_AGENT'"},
            ${hasActiveCap ? 'is_active_captain' : '0'},
            created_at, updated_at
          FROM players;
          DROP TABLE players;
          ALTER TABLE players_v17 RENAME TO players;
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
    const fkIssuesPlayers = db.prepare(`PRAGMA foreign_key_check`).all() as any[];
    if (fkIssuesPlayers.length > 0) {
      throw new Error(`Foreign-key check failed after rebuilding players table: ${JSON.stringify(fkIssuesPlayers)}`);
    }
  }

  withTransaction(db, () => {
    // 1. Seed Users (RBAC)
    const insertUser = db.prepare(
      `INSERT INTO users (id, username, password_hash, role, display_name, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertUser.run('user_admin', 'admin', hashPassword(adminPassword), 'ADMIN', 'League Commissioner', now);
    insertUser.run('user_viewer', 'viewer', hashPassword('viewer'), 'VIEWER', 'Public Spectator', now);

    // 2. Valuation Rules (Official 4-Factor BGMI Engine: 40% Kills, 25% Prior, 15% Match MVP, 20% Tournament MVP)
    db.prepare(
      `INSERT INTO valuation_rules (id, min_change_pct, max_change_pct, elim_weight, prior_record_weight, match_mvp_weight, overall_mvp_weight, damage_weight, rating_weight, consistency_weight, survival_weight, damage_taken_weight, trend_weight, recent_form_weight_pct, smoothing_factor, mvp_bonus_pct, min_matches_full_weight, step_inr, min_floor_inr, max_cap_inr, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, ?, 0, ?, ?, ?, ?, ?)`
    ).run('default_rules', -20, 35, 40, 25, 15, 20, 0.65, 4, 5_000_000, 5 * CR, 60 * CR, now);

    // 3. Teams
    const insertTeam = db.prepare(
      `INSERT INTO teams (id, name, short_name, accent_hex, logo, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertTeam.run('ace', 'TEAM ACE', 'ACE', '#A855F7', null, now);
    insertTeam.run('intrepid', 'INTREPID ESPORTS', 'INTREPID', '#EF4444', null, now);

    // 4. Official 10 Players (permanent IDs, verified IGNs, real photos, official Season 1 base prices + screenshot-verified final purchase prices)
    const playersSeed = [
      { id: 'player_vansh', name: 'Vansh', ign: 'OG VANSH', avatar: '/assets/aistudio/Vansh_5f974b7b.jpeg', tier: 'PRO', base: 10 * CR, finalPrice: 10 * CR, method: 'AUTO_SOLD_BASE_PRICE', team: 'ace', role: 'DRAFTED' },
      { id: 'player_prashanth', name: 'Prashanth', ign: 'Daddy Prashu', avatar: '/assets/aistudio/Prashu_7963a921.jpeg', tier: 'UNDERGODS', base: 5 * CR, finalPrice: 7 * CR, method: 'NORMAL_SOLD', team: 'ace', role: 'DRAFTED' },
      { id: 'player_sreekar', name: 'Sreekar', ign: 'Shadryx Playz', avatar: '/assets/aistudio/WhatsApp_Image_2026-12-13_at_11.35.13_PM_2ead9b30.jpeg', tier: 'ELITE', base: 20 * CR, finalPrice: 20 * CR, method: 'AUTO_SOLD_BASE_PRICE', team: 'ace', role: 'DRAFTED' },
      { id: 'player_arpit', name: 'Arpit', ign: 'TAxUNB10', avatar: '/assets/aistudio/Arpit_1c70a85f.jpeg', tier: 'UNDERGODS', base: 5 * CR, finalPrice: 0, method: null, team: 'ace', role: 'CAPTAIN' },
      { id: 'player_sai', name: 'Sai', ign: 'TAxKaBooM', avatar: '/assets/aistudio/Sai_3c009faf.jpeg', tier: 'PRO', base: 15 * CR, finalPrice: 15 * CR, method: 'AUTO_SOLD_BASE_PRICE', team: 'ace', role: 'DRAFTED' },
      { id: 'player_ajay', name: 'Ajay', ign: 'TAxAjuu', avatar: '/assets/aistudio/Ajay_1b1dcda7.jpeg', tier: 'UNDERGODS', base: 5 * CR, finalPrice: 0, method: null, team: 'intrepid', role: 'CAPTAIN' },
      { id: 'player_ankur', name: 'Ankur', ign: 'TAxAnKuR', avatar: '/assets/aistudio/Ankur_79b78d4c.jpeg', tier: 'ELITE', base: 25 * CR, finalPrice: 44 * CR, method: 'NORMAL_SOLD', team: 'intrepid', role: 'DRAFTED' },
      { id: 'player_manish', name: 'Manish', ign: 'Daddy Manish', avatar: '/assets/aistudio/Manish_a2dabca9.jpeg', tier: 'UNDERGODS', base: 8 * CR, finalPrice: 17 * CR, method: 'NORMAL_SOLD', team: 'intrepid', role: 'DRAFTED' },
      { id: 'player_harsh', name: 'Harsh', ign: 'CoolharshOP', avatar: '/assets/aistudio/Harsh_15613f05.jpeg', tier: 'PRO', base: 10 * CR, finalPrice: 22 * CR, method: 'NORMAL_SOLD', team: 'intrepid', role: 'DRAFTED' },
      { id: 'player_deepak', name: 'Deepak', ign: 'TAxDeepxMETA', avatar: '/assets/aistudio/Deepak_553bfc61.jpeg', tier: 'UNDERGODS', base: 5 * CR, finalPrice: 10 * CR, method: 'NORMAL_SOLD', team: 'intrepid', role: 'DRAFTED' },
    ] as const;

    const insertPlayer = db.prepare(
      `INSERT INTO players (id, name, ign, avatar, tier_label, initial_base_price_inr, current_base_price_inr, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const p of playersSeed) {
      insertPlayer.run(p.id, p.name, p.ign, p.avatar, p.tier, p.base, p.base, now, now);
    }

    // 5. Season 1 Tournament
    const tourId = 'tour_spl_s1';
    db.prepare(
      `INSERT INTO tournaments (id, name, season, game, format, start_date, end_date, status, published, wins_to_championship, total_matches, default_purse_inr, max_drafted_per_team, champion_team_id, overall_mvp_player_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      tourId,
      'SheraaAss Premier League — Team Ace vs INTREPID ESPORTS',
      'Season 1',
      'BGMI',
      'Best of 7 • First to 4 Wins',
      '2026-12-13',
      '2026-12-16',
      'COMPLETED',
      1,
      4,
      7,
      100 * CR,
      4,
      'ace',
      'player_sreekar',
      now
    );

    // 6. Tournament Teams & Captains
    const aceSpent = 20 * CR + 15 * CR + 10 * CR + 7 * CR; // 52 Cr (screenshot-verified)
    const intSpent = 44 * CR + 22 * CR + 17 * CR + 10 * CR; // 93 Cr (screenshot-verified)

    const insertTourTeam = db.prepare(
      `INSERT INTO tournament_teams (id, tournament_id, team_id, captain_player_id, budget_inr, spent_inr) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertTourTeam.run('tt_s1_ace', tourId, 'ace', 'player_arpit', 100 * CR, aceSpent);
    insertTourTeam.run('tt_s1_intrepid', tourId, 'intrepid', 'player_ajay', 100 * CR, intSpent);

    const insertCapHist = db.prepare(
      `INSERT INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, notes) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertCapHist.run('ch_s1_ace', tourId, 'ace', 'player_arpit', now, 'Season 1 Founding Captain — Team Ace');
    insertCapHist.run('ch_s1_int', tourId, 'intrepid', 'player_ajay', now, 'Season 1 Founding Captain — INTREPID ESPORTS');

    // 7. Season 1 Auction Session & Confirmed Draft Lots + Auto-Generated Rosters
    const auctionId = 'auc_spl_s1';
    db.prepare(
      `INSERT INTO auctions (id, tournament_id, name, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(auctionId, tourId, 'Season 1 Main Player Auction', 'COMPLETED', now, now);

    const insertLot = db.prepare(
      `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertRoster = db.prepare(
      `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const p of playersSeed) {
      const ttId = p.team === 'ace' ? 'tt_s1_ace' : 'tt_s1_intrepid';
      const capId = p.team === 'ace' ? 'player_arpit' : 'player_ajay';
      if (p.role === 'DRAFTED') {
        insertLot.run(
          `lot_s1_${p.id}`,
          auctionId,
          tourId,
          p.id,
          p.base,
          'SOLD',
          p.team,
          capId,
          p.finalPrice,
          p.method,
          'Reconciled from verified Season 1 Live Auction Analytics screenshot',
          now
        );
        insertRoster.run(`ros_s1_${p.id}`, tourId, ttId, p.team, p.id, 'DRAFTED', p.base, p.finalPrice, now);
      } else {
        insertRoster.run(`ros_s1_${p.id}`, tourId, ttId, p.team, p.id, 'CAPTAIN', p.base, 0, now);
      }
    }

    // 8. Season 1 Official Matches 1..9 & Verified PlayerTelemetry
    const match1Stats = [
      { playerId: 'player_vansh', teamId: 'ace', eliminations: 8, damageDealt: 3304, timesEliminated: 11, damageTaken: 3046 },
      { playerId: 'player_prashanth', teamId: 'ace', eliminations: 13, damageDealt: 2330, timesEliminated: 11, damageTaken: 2046 },
      { playerId: 'player_sreekar', teamId: 'ace', eliminations: 16, damageDealt: 3718, timesEliminated: 9, damageTaken: 2977 },
      { playerId: 'player_arpit', teamId: 'ace', eliminations: 6, damageDealt: 1411, timesEliminated: 11, damageTaken: 2367 },
      { playerId: 'player_sai', teamId: 'ace', eliminations: 11, damageDealt: 2862, timesEliminated: 11, damageTaken: 2911 },
      { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 5, damageDealt: 1617, timesEliminated: 11, damageTaken: 2711 },
      { playerId: 'player_ankur', teamId: 'intrepid', eliminations: 13, damageDealt: 3408, timesEliminated: 12, damageTaken: 2124 },
      { playerId: 'player_manish', teamId: 'intrepid', eliminations: 11, damageDealt: 3075, timesEliminated: 11, damageTaken: 3101 },
      { playerId: 'player_harsh', teamId: 'intrepid', eliminations: 15, damageDealt: 3128, timesEliminated: 12, damageTaken: 2956 },
      { playerId: 'player_deepak', teamId: 'intrepid', eliminations: 8, damageDealt: 2055, timesEliminated: 10, damageTaken: 2895 },
    ].map((r) => ({ ...r, assists: null, survivalTimeSeconds: null, placementContribution: null }));

    const match2Stats = [
      { playerId: 'player_vansh', teamId: 'ace', eliminations: 15 },
      { playerId: 'player_prashanth', teamId: 'ace', eliminations: 6 },
      { playerId: 'player_sreekar', teamId: 'ace', eliminations: 15 },
      { playerId: 'player_arpit', teamId: 'ace', eliminations: 6 },
      { playerId: 'player_sai', teamId: 'ace', eliminations: 7 },
      { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 5 },
      { playerId: 'player_ankur', teamId: 'intrepid', eliminations: 16 },
      { playerId: 'player_manish', teamId: 'intrepid', eliminations: 11 },
      { playerId: 'player_harsh', teamId: 'intrepid', eliminations: 16 },
      { playerId: 'player_deepak', teamId: 'intrepid', eliminations: 9 },
    ].map((r) => ({
      ...r,
      damageDealt: null,
      timesEliminated: null,
      damageTaken: null,
      assists: null,
      survivalTimeSeconds: null,
      placementContribution: null,
    }));

    const insertMatch = db.prepare(
      `INSERT INTO matches (id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json)
       VALUES (?, ?, ?, ?, ?, 'BGMI Classic', ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPerf = db.prepare(
      `INSERT INTO match_player_performances (id, match_id, tournament_id, player_id, team_id, eliminations, damage_dealt, damage_taken, times_eliminated, assists, survival_time_seconds, placement_contribution, match_rating, rating_status, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMvp = db.prepare(
      `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at) VALUES (?, ?, ?, ?, ?)`
    );

    // Match 1
    insertMatch.run('match_s1_1', tourId, 1, 1, 'Day 1', 'COMPLETED', 1, 'ace', 'intrepid', 'ace', 'Opening match won by Team Ace. MVP: Sreekar (16E, 3,718 Dmg).', '[]');
    const m1Ratings = computeNormalizedMatchRatings(match1Stats, 'ace', 'COMPLETED', true);
    for (const row of match1Stats) {
      const r = m1Ratings[row.playerId];
      insertPerf.run(`perf_s1_1_${row.playerId}`, 'match_s1_1', tourId, row.playerId, row.teamId, row.eliminations, row.damageDealt, row.damageTaken, row.timesEliminated, null, null, null, r.score, r.status, now);
    }
    insertMvp.run('mvp_s1_1_sreekar', 'match_s1_1', tourId, 'player_sreekar', now);

    // Match 2
    insertMatch.run('match_s1_2', tourId, 2, 1, 'Day 1', 'COMPLETED', 1, 'ace', 'intrepid', 'intrepid', 'INTREPID ESPORTS leveled the series 1–1. Official Match MVP: Harsh (CoolharshOP) — 16 eliminations. Damage telemetry pending.', '[]');
    const m2Ratings = computeNormalizedMatchRatings(match2Stats, 'intrepid', 'COMPLETED', true);
    for (const row of match2Stats) {
      const r = m2Ratings[row.playerId];
      insertPerf.run(`perf_s1_2_${row.playerId}`, 'match_s1_2', tourId, row.playerId, row.teamId, row.eliminations, null, null, null, null, null, null, r.score, r.status, now);
    }
    insertMvp.run('mvp_s1_2_harsh', 'match_s1_2', tourId, 'player_harsh', now);

    // Match 3..7 placeholders updated via canonical Match 3, Match 4 & Match 5 importers
    insertMatch.run('match_s1_3', tourId, 3, 1, 'Rescheduled', 'POSTPONED', 1, 'ace', 'intrepid', null, 'Postponed due to internet issues; rescheduled for next day.', '[]');
    for (let n = 4; n <= 7; n++) {
      const day = n <= 6 ? 2 : 3;
      insertMatch.run(`match_s1_${n}`, tourId, n, day, `Day ${day}`, 'UPCOMING', 1, 'ace', 'intrepid', null, '', '[]');
    }

    // Apply verified Match 3, Match 4 & Match 5 Championship results (Team Ace 4–1 Champions; M6–M7 NOT_PLAYED)
    applySeason1Match3Result(db, {
      actorUserId: 'system',
      actorName: 'Season 1 Seed (Match 3)',
      now: '2026-12-15T12:00:00.000Z',
      triggerEvent: 'SEED_POST_MATCH_3',
      syncValuations: false,
    });
    applySeason1Match4Result(db, {
      actorUserId: 'system',
      actorName: 'Season 1 Seed (Match 4)',
      now: '2026-12-15T18:30:00.000Z',
      triggerEvent: 'SEED_POST_MATCH_4',
      syncValuations: false,
    });
    finalizeSeason1Match5AndChampionship(db, {
      actorUserId: 'system',
      actorName: 'Season 1 Seed (Match 5 Championship)',
      now: '2026-12-15T20:00:00.000Z',
      triggerEvent: 'SEED_POST_MATCH_5',
      syncValuations: false,
    });
    closeSeasonOneAndPrepareSeasonTwo(db, {
      actorUserId: 'system',
      actorName: 'Season 1 Seed Closure & Season 2 Prep',
      now: '2026-12-15T20:05:00.000Z',
    });
    applySeason2EconomyOverhaul(db, {
      actorUserId: 'system',
      actorName: 'Season 2 Economy Seed Overhaul (Sqrt Compression + ₹70 Cr Purse)',
      now: '2026-12-16T00:00:00.000Z',
    });
    assignSeason2OfficialCaptainsAndUnlockAuction(db, {
      actorUserId: 'system',
      actorName: 'Official Season 2 Captains Seeded (Sai [ACE], Deepak [INTREPID])',
      now: '2026-12-16T08:55:00.000Z',
    });
    reconcileSeason2AuctionFromScreenshots(db, {
      actorUserId: 'system',
      actorName: 'Official Season 2 Auction Screenshot Reconciliation (₹108.49 Cr, 8/8 Sold)',
      now: '2026-12-16T09:38:14.000Z',
    });
    applySeason2Match1Result(db, {
      actorUserId: 'system',
      actorName: 'Official Season 2 Match 1 Seed (Team Ace 1–0, 49–47 Elims)',
      now: '2026-12-23T09:50:00.000Z',
    });
    applySeason2Match2Result(db, {
      actorUserId: 'system',
      actorName: 'Official Season 2 Match 2 Seed (Team Ace 2–0, 67–34 Kills)',
      now: '2026-12-23T10:15:00.000Z',
    });
    applySeason2Match1And2Mvps(db, {
      actorUserId: 'system',
      actorName: 'Official Season 2 MVPs Seed (M1 Sreekar, M2 Harsh)',
      now: '2026-12-23T10:20:00.000Z',
    });

    // Historical initial valuation anchor check already synchronized by closeSeasonOneAndPrepareSeasonTwo; skip duplicate pre-closure loop
    if (false) {
    // 9. Automatically compute & publish Season 1 initial market valuations
    const snap = getLeagueSnapshot(db, true);
    const completedS1 = snap.matches.filter((m) => m.tournamentId === tourId && m.status === 'COMPLETED');
    const s1Anchors = resolveTournamentValuationAnchors({
      players: snap.players,
      tournamentId: tourId,
      rosters: snap.rosters,
      auctionLots: snap.auctionLots,
    });
    const proposals = calculatePostMatchValuationProposals(snap.players, completedS1, snap.rules, s1Anchors, {
      currentTournament: snap.tournaments.find((t) => t.id === tourId) ?? null,
      allTournaments: snap.tournaments,
      allCompletedMatches: snap.matches,
      rosters: snap.rosters,
      auctionLots: snap.auctionLots,
      triggerEvent: 'SEED_POST_MATCH_5',
    });
    const insertVal = db.prepare(
      `INSERT INTO player_valuation_history (id, player_id, tournament_id, match_id, old_base_price_inr, suggested_base_price_inr, final_base_price_inr, change_pct, performance_index, trend_direction, source_type, breakdown_json, status, reason, reviewed_by, created_at, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO_MATCH', ?, 'APPROVED', ?, 'Automated Valuation Engine', ?, ?)`
    );
    const updPlayerMarket = db.prepare(`UPDATE players SET current_base_price_inr = ?, updated_at = ? WHERE id = ?`);
    for (const prop of proposals) {
      insertVal.run(
        `val_s1_init_${prop.playerId}`,
        prop.playerId,
        tourId,
        'match_s1_5',
        prop.oldBasePriceInr,
        prop.suggestedBasePriceInr,
        prop.suggestedBasePriceInr,
        prop.changePct,
        prop.performanceIndex,
        prop.trendDirection,
        JSON.stringify(prop.breakdown),
        prop.reason,
        now,
        now
      );
      updPlayerMarket.run(prop.suggestedBasePriceInr, now, prop.playerId);
    }
    }

    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('audit_seed_1', 'system', 'Migration Engine', 'SEASON_1_SEEDED', 'tournament', tourId, 'Initialized Season 1 relational league database from verified records', 'Initial migration', null, null, now);
  });
}

export function getLeagueSnapshot(db: DatabaseSync, backendConnected = true): LeagueSnapshot {
  const rulesRow = db.prepare(`SELECT * FROM valuation_rules LIMIT 1`).get() as any;
  const rules: ValuationRuleRecord = {
    id: rulesRow.id,
    minChangePct: rulesRow.min_change_pct,
    maxChangePct: rulesRow.max_change_pct,
    elimWeight: rulesRow.elim_weight ?? 40,
    priorRecordWeight: rulesRow.prior_record_weight ?? 25,
    matchMvpWeight: rulesRow.match_mvp_weight ?? 15,
    overallMvpWeight: rulesRow.overall_mvp_weight ?? 20,
    minMatchesFullWeight: rulesRow.min_matches_full_weight ?? 4,
    smoothingFactor: rulesRow.smoothing_factor ?? 0.65,
    stepInr: rulesRow.step_inr,
    minFloorInr: rulesRow.min_floor_inr,
    maxCapInr: rulesRow.max_cap_inr,
    updatedAt: rulesRow.updated_at,
  };

  const players: LeaguePlayer[] = (db.prepare(`SELECT * FROM players ORDER BY name ASC`).all() as any[]).map((r) => ({
    id: r.id,
    name: r.name,
    ign: r.ign,
    avatar: r.avatar,
    tierLabel: r.tier_label,
    initialBasePriceInr: r.initial_base_price_inr,
    season1FinalMarketInr: r.season1_final_market_inr ?? null,
    currentBasePriceInr: r.current_base_price_inr,
    activeTeamId: r.active_team_id ?? null,
    rosterStatus: r.roster_status ?? 'FREE_AGENT',
    isActiveCaptain: Boolean(r.is_active_captain),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const teams: LeagueTeam[] = (db.prepare(`SELECT * FROM teams ORDER BY name ASC`).all() as any[]).map((r) => ({
    id: r.id,
    name: r.name,
    shortName: r.short_name,
    accentHex: r.accent_hex,
    logo: r.logo ?? undefined,
  }));

  const tournaments: TournamentRecord[] = (
    db.prepare(`SELECT * FROM tournaments ORDER BY created_at DESC`).all() as any[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    season: r.season,
    game: r.game,
    format: r.format,
    startDate: r.start_date,
    endDate: r.end_date,
    status: r.status,
    published: Boolean(r.published),
    winsToChampionship: r.wins_to_championship,
    totalMatches: r.total_matches,
    defaultPurseInr: r.default_purse_inr,
    maxDraftedPerTeam: r.max_drafted_per_team,
    championTeamId: r.champion_team_id,
    overallMvpPlayerId: r.overall_mvp_player_id ?? null,
    createdAt: r.created_at,
  }));

  const tournamentTeams: TournamentTeamRecord[] = (
    db.prepare(`SELECT * FROM tournament_teams`).all() as any[]
  ).map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    teamId: r.team_id,
    captainPlayerId: r.captain_player_id,
    budgetInr: r.budget_inr,
    spentInr: r.spent_inr,
  }));

  const captainHistory: CaptainHistoryRecord[] = (
    db.prepare(`SELECT * FROM captain_history ORDER BY assigned_at DESC`).all() as any[]
  ).map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    teamId: r.team_id,
    playerId: r.player_id,
    assignedAt: r.assigned_at,
    notes: r.notes,
    status: r.status === 'ACTIVE' ? 'ACTIVE' : 'HISTORICAL',
    releasedAt: r.released_at ?? null,
  }));

  const auctions: AuctionSessionRecord[] = (
    db.prepare(`SELECT * FROM auctions ORDER BY created_at DESC`).all() as any[]
  ).map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    name: r.name,
    status: r.status,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }));

  const auctionLots: AuctionLotRecord[] = (
    db.prepare(`SELECT * FROM auction_lots ORDER BY updated_at DESC`).all() as any[]
  ).map((r) => ({
    id: r.id,
    auctionId: r.auction_id,
    tournamentId: r.tournament_id,
    playerId: r.player_id,
    basePriceInr: r.base_price_inr,
    status: r.status,
    winningTeamId: r.winning_team_id,
    purchasedByCaptainId: r.purchased_by_captain_id,
    purchasePriceInr: r.purchase_price_inr,
    method: r.method,
    notes: r.notes,
    updatedAt: r.updated_at,
  }));

  const rosters: TournamentRosterRecord[] = (
    db.prepare(`SELECT * FROM tournament_rosters`).all() as any[]
  ).map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    tournamentTeamId: r.tournament_team_id,
    teamId: r.team_id,
    playerId: r.player_id,
    role: r.role,
    auctionBasePriceInr: r.auction_base_price_inr,
    purchasePriceInr: r.purchase_price_inr,
    acquiredAt: r.acquired_at,
  }));

  const allPerfs: MatchPerformanceRecord[] = (
    db.prepare(`SELECT * FROM match_player_performances`).all() as any[]
  ).map((r) => ({
    id: r.id,
    matchId: r.match_id,
    tournamentId: r.tournament_id,
    playerId: r.player_id,
    teamId: r.team_id,
    eliminations: r.eliminations,
    damageDealt: r.damage_dealt,
    damageTaken: r.damage_taken,
    timesEliminated: r.times_eliminated,
    assists: r.assists,
    survivalTimeSeconds: r.survival_time_seconds,
    placementContribution: r.placement_contribution,
    matchRating: r.match_rating,
    ratingStatus: r.rating_status,
    recordedAt: r.recorded_at ?? '2026-12-14T12:00:00.000Z',
  }));

  const allMvps = db.prepare(`SELECT match_id, player_id FROM mvp_awards`).all() as {
    match_id: string;
    player_id: string;
  }[];

  const perfsByMatch = new Map<string, MatchPerformanceRecord[]>();
  for (const pf of allPerfs) {
    const arr = perfsByMatch.get(pf.matchId);
    if (arr) arr.push(pf);
    else perfsByMatch.set(pf.matchId, [pf]);
  }

  const mvpsByMatch = new Map<string, string[]>();
  for (const mv of allMvps) {
    const arr = mvpsByMatch.get(mv.match_id);
    if (arr) arr.push(mv.player_id);
    else mvpsByMatch.set(mv.match_id, [mv.player_id]);
  }

  const matches: LeagueMatchRecord[] = (
    db.prepare(`SELECT * FROM matches ORDER BY tournament_id, match_number ASC`).all() as any[]
  ).map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    matchNumber: r.match_number,
    day: r.day,
    scheduledAt: r.scheduled_at,
    format: r.format || 'BGMI Match',
    status: r.status,
    published: Boolean(r.published),
    teamAId: r.team_a_id,
    teamBId: r.team_b_id,
    winnerTeamId: r.winner_team_id,
    notes: r.notes,
    screenshots: JSON.parse(r.screenshots_json || '[]'),
    mvpPlayerIds: mvpsByMatch.get(r.id) ?? [],
    performances: perfsByMatch.get(r.id) ?? [],
  }));

  const valuations: PlayerValuationRecord[] = (
    db.prepare(`SELECT * FROM player_valuation_history ORDER BY created_at DESC`).all() as any[]
  ).map((r) => {
    let parsedBreakdown: any = {};
    try {
      parsedBreakdown = JSON.parse(r.breakdown_json || '{}');
    } catch {
      parsedBreakdown = {};
    }
    const inferredTrend =
      r.trend_direction === 'RISING' || r.trend_direction === 'FALLING' || r.trend_direction === 'STABLE'
        ? r.trend_direction
        : r.suggested_base_price_inr > r.old_base_price_inr
          ? 'RISING'
          : r.suggested_base_price_inr < r.old_base_price_inr
            ? 'FALLING'
            : 'STABLE';
    return {
      id: r.id,
      playerId: r.player_id,
      tournamentId: r.tournament_id,
      matchId: r.match_id,
      oldBasePriceInr: r.old_base_price_inr,
      valuationAnchorInr: parsedBreakdown.valuationAnchorInr ?? r.old_base_price_inr,
      previousMarketPriceInr: parsedBreakdown.previousMarketPriceInr ?? r.old_base_price_inr,
      tournamentMedianScore: parsedBreakdown.tournamentMedianScore,
      formulaVersion: parsedBreakdown.formulaVersion ?? 'legacy',
      triggerEvent: parsedBreakdown.triggerEvent ?? r.match_id ?? r.tournament_id,
      suggestedBasePriceInr: r.suggested_base_price_inr,
      finalBasePriceInr: r.final_base_price_inr,
      changePct: r.change_pct,
      performanceIndex: r.performance_index,
      trendDirection: inferredTrend,
      sourceType: r.source_type ?? 'AUTO_MATCH',
      breakdown: {
        performanceScore: parsedBreakdown.performanceScore ?? Math.round((r.performance_index ?? 0.5) * 100),
        tournamentMedianScore: parsedBreakdown.tournamentMedianScore,
        valuationAnchorInr: parsedBreakdown.valuationAnchorInr ?? r.old_base_price_inr,
        previousMarketPriceInr: parsedBreakdown.previousMarketPriceInr ?? r.old_base_price_inr,
        formulaVersion: parsedBreakdown.formulaVersion ?? 'legacy',
        triggerEvent: parsedBreakdown.triggerEvent ?? r.match_id ?? r.tournament_id,
        factorScores: parsedBreakdown.factorScores ?? {
          eliminationsScore: null,
          priorRecordScore: null,
          matchMvpScore: null,
          overallMvpScore: null,
        },
        effectiveWeightsPct: parsedBreakdown.effectiveWeightsPct ?? {
          eliminations: rules.elimWeight,
          priorRecord: rules.priorRecordWeight,
          matchMvp: rules.matchMvpWeight,
          overallMvp: 0,
        },
        overallMvpApplied: Boolean(parsedBreakdown.overallMvpApplied),
        matchesPlayed: parsedBreakdown.matchesPlayed ?? 1,
        priorMatchesCount: parsedBreakdown.priorMatchesCount ?? 0,
        totalEliminations: parsedBreakdown.totalEliminations ?? 0,
        avgElims: parsedBreakdown.avgElims ?? null,
        mvps: parsedBreakdown.mvps ?? 0,
        isOverallTournamentMvp: Boolean(parsedBreakdown.isOverallTournamentMvp),
        sampleDampener: parsedBreakdown.sampleDampener ?? 1,
        smoothingFactor: parsedBreakdown.smoothingFactor ?? rules.smoothingFactor,
      },
      status: r.status,
      reason: r.reason,
      reviewedBy: r.reviewed_by,
      createdAt: r.created_at,
      reviewedAt: r.reviewed_at,
    };
  });

  const auditLogs: AuditLogRecord[] = (
    db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200`).all() as any[]
  ).map((r) => ({
    id: r.id,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    summary: r.summary,
    reason: r.reason,
    createdAt: r.created_at,
  }));

  const activeTournament =
    tournaments.find((t) => t.status === 'LIVE' && t.published) ??
    tournaments.find((t) => t.status === 'COMPLETED' && t.published) ??
    tournaments.find((t) => t.published) ??
    tournaments[0];

  const auctionBids: AuctionBidRecord[] = (
    db.prepare(`SELECT * FROM auction_bids ORDER BY created_at DESC LIMIT 300`).all() as any[]
  ).map((r) => ({
    id: r.id,
    auctionId: r.auction_id,
    tournamentId: r.tournament_id,
    lotId: r.lot_id,
    playerId: r.player_id,
    teamId: r.team_id,
    amountInr: r.amount_inr,
    incrementUsedInr: r.increment_used_inr,
    createdAt: r.created_at,
  }));

  const auctionEvents: AuctionEventRecord[] = (
    db.prepare(`SELECT * FROM auction_events ORDER BY created_at DESC LIMIT 300`).all() as any[]
  ).map((r) => ({
    id: r.id,
    auctionId: r.auction_id,
    tournamentId: r.tournament_id,
    eventType: r.event_type,
    summary: r.summary,
    playerId: r.player_id ?? null,
    teamId: r.team_id ?? null,
    amountInr: r.amount_inr ?? null,
    createdAt: r.created_at,
  }));

  const hasConvTable = Boolean(
    db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'auction_opening_conversions'`)
      .get()
  );
  const season2Conversions: Season2OpeningConversionRecord[] = hasConvTable
    ? (
        db
          .prepare(`SELECT * FROM auction_opening_conversions ORDER BY compressed_opening_inr DESC`)
          .all() as any[]
      ).map((r) => ({
        id: r.id,
        tournamentId: r.tournament_id,
        playerId: r.player_id,
        formulaVersion: r.formula_version,
        sourceMarketPriceInr: r.source_market_price_inr,
        medianMarketPriceInr: r.median_market_price_inr,
        unroundedCompressedInr: r.unrounded_compressed_inr,
        compressedOpeningInr: r.compressed_opening_inr,
        assignedTier: r.assigned_tier,
        createdAt: r.created_at,
      }))
    : [];

  const snapshot: LeagueSnapshot = {
    backendConnected,
    serverTime: new Date().toISOString(),
    activeTournamentId: activeTournament?.id ?? 'tour_spl_s1',
    rules,
    players,
    teams,
    tournaments,
    tournamentTeams,
    captainHistory,
    auctions,
    auctionLots,
    auctionBids,
    auctionEvents,
    rosters,
    matches,
    valuations,
    season2Conversions,
    auditLogs,
  };

  const computedByTournament: Record<string, CanonicalTournamentComputed> = {};
  for (const t of tournaments) {
    computedByTournament[t.id] = buildCanonicalTournamentComputed(snapshot, t.id);
  }
  snapshot.computedByTournament = computedByTournament;
  snapshot.allTimeLeaderboard = computeTournamentLeaderboard(snapshot, 'ALL', 'eliminations', 'ALL');

  return snapshot;
}
