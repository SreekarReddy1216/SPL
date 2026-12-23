import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express, { type Express } from 'express';
import {
  attachAuthMiddleware,
  createSessionForUser,
  requireAdminMiddleware,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth';
import {
  createDatabaseBackupBundle,
  listDiskBackups,
  readDiskBackupBundle,
  restoreDatabaseBackupBundle,
  runDatabaseIntegrityCheck,
  writeAutomaticBackup,
} from './backup';
import { syncAutoPublishedValuations } from './autoValuationSync';
import { getLeagueSnapshot, withTransaction } from './db';
import {
  OptimisticConcurrencyError,
  executeLiveAuctionAction,
  getOrInitLiveAuctionSession,
  refreshLiveAuctionSessionFromDb,
  type LiveAuctionActionPayload,
} from './liveAuctionBridge';
import {
  buildCanonicalTournamentComputed,
  computeTournamentLeaderboard,
} from '../src/engine/leagueAnalytics';
import type { CanonicalTournamentComputed, LeagueSnapshot } from '../src/types/league';
import { broadcastLeagueEvent, getRealtimeClientCount, subscribeEvents } from './realtime';
import { gzipCompressionMiddleware } from './compression';
import type { TursoSyncManager } from './tursoSync';
import { computeNormalizedMatchRatings } from './valuationEngine';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function writeAudit(
  db: DatabaseSync,
  req: AuthenticatedRequest,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  reason?: string | null,
  beforeObj?: unknown,
  afterObj?: unknown
) {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    makeId('audit'),
    req.authUser?.id ?? 'admin',
    req.authUser?.displayName ?? 'Administrator',
    action,
    entityType,
    entityId,
    summary,
    reason ?? null,
    beforeObj !== undefined ? JSON.stringify(beforeObj) : null,
    afterObj !== undefined ? JSON.stringify(afterObj) : null,
    new Date().toISOString()
  );
}

function recalculateTeamSpentInr(
  db: DatabaseSync,
  tournamentId: string,
  teamId: string
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(purchase_price_inr), 0) AS total
       FROM auction_lots
       WHERE tournament_id = ? AND winning_team_id = ? AND status = 'SOLD'`
    )
    .get(tournamentId, teamId) as { total: number };
  db.prepare(
    `UPDATE tournament_teams SET spent_inr = ? WHERE tournament_id = ? AND team_id = ?`
  ).run(row.total, tournamentId, teamId);
  return row.total;
}

export interface CreateAppOptions {
  tursoSync?: TursoSyncManager;
}

export function createApp(db: DatabaseSync, options: CreateAppOptions = {}): Express {
  const app = express();
  const tursoSync = options.tursoSync;

  app.use(gzipCompressionMiddleware());
  app.use(express.json({ limit: '20mb' }));

  if (tursoSync) {
    app.use('/api', async (req, res, next) => {
      if (req.path === '/health' || req.path === '/events') {
        next();
        return;
      }

      try {
        await tursoSync.syncBeforeRequest();
      } catch (err: any) {
        res.status(503).json({
          error: `Database connectivity error: ${err?.message ?? 'Unable to sync with Turso/libSQL.'}`,
        });
        return;
      }

      const origJson = res.json.bind(res);
      let handled = false;
      res.json = ((body: unknown) => {
        if (handled) {
          return origJson(body);
        }
        handled = true;

        if (res.statusCode >= 400) {
          tursoSync.discardPendingWrites();
          return origJson(body);
        }

        if (tursoSync.hasPendingWrites()) {
          void tursoSync.flushPendingWrites().then(
            () => origJson(body),
            (err: any) => {
              tursoSync.invalidateCache();
              res.status(503);
              return origJson({
                error: `Turso database commit failed: ${err?.message ?? 'Remote write error.'}`,
              });
            }
          );
          return res;
        }

        return origJson(body);
      }) as typeof res.json;

      next();
    });
  }

  app.use(attachAuthMiddleware(db));

  // Health & Real-Time Stream
  app.get('/api/health', async (_req, res) => {
    if (tursoSync) {
      try {
        const remote = await tursoSync.verifyRemoteHealth();
        res.json({
          ok: true,
          db: 'turso-libsql',
          mode: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-server',
          revision: remote.revision,
          clients: getRealtimeClientCount(),
          timestamp: new Date().toISOString(),
        });
      } catch (err: any) {
        res.status(503).json({
          ok: false,
          db: 'turso-libsql',
          mode: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-server',
          error: err?.message ?? 'Turso health check failed.',
          timestamp: new Date().toISOString(),
        });
      }
      return;
    }

    res.json({
      ok: true,
      db: 'sqlite',
      mode: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-server',
      clients: getRealtimeClientCount(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/events', (_req, res) => {
    subscribeEvents(res);
  });

  // Authentication Routes
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const userRow = db
      .prepare(`SELECT id, username, password_hash, role, display_name FROM users WHERE username = ?`)
      .get(username.trim()) as
      | {
        id: string;
        username: string;
        password_hash: string;
        role: 'ADMIN' | 'VIEWER';
        display_name: string;
      }
      | undefined;

    const envAdminPwd = (process.env.ADMIN_PASSWORD || process.env.SAPL_ADMIN_PASSWORD || '').trim();
    const matchesEnvAdmin =
      Boolean(envAdminPwd) &&
      userRow?.role === 'ADMIN' &&
      password.length === envAdminPwd.length &&
      crypto.timingSafeEqual(Buffer.from(password, 'utf8'), Buffer.from(envAdminPwd, 'utf8'));

    if (!userRow || (!verifyPassword(password, userRow.password_hash) && !matchesEnvAdmin)) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const user = {
      id: userRow.id,
      username: userRow.username,
      displayName: userRow.display_name,
      role: userRow.role,
    };
    const { token, expiresAt } = createSessionForUser(db, user);
    res.json({ user, token, expiresAt });
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    if (req.authToken) {
      db.prepare(`DELETE FROM sessions WHERE token = ?`).run(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser ?? null });
  });

  // Public Read-Only League Snapshot (filters private/unpublished data for non-admins)
  app.get('/api/league/snapshot', (req: AuthenticatedRequest, res) => {
    const full = getLeagueSnapshot(db, true);
    const isAdmin = req.authUser?.role === 'ADMIN';

    if (isAdmin) {
      res.json(full);
      return;
    }

    const publishedTournamentIds = new Set(
      full.tournaments.filter((t) => t.published).map((t) => t.id)
    );

    const activeTour =
      full.tournaments.find((t) => t.published && t.status === 'LIVE') ??
      full.tournaments.find((t) => t.published && t.status === 'COMPLETED') ??
      full.tournaments.find((t) => t.published) ??
      full.tournaments[0];

    const publicSnap: LeagueSnapshot = {
      ...full,
      activeTournamentId: activeTour?.id ?? full.activeTournamentId,
      tournaments: full.tournaments.filter((t) => t.published),
      tournamentTeams: full.tournamentTeams.filter((tt) =>
        publishedTournamentIds.has(tt.tournamentId)
      ),
      captainHistory: full.captainHistory.filter((c) =>
        publishedTournamentIds.has(c.tournamentId)
      ),
      auctions: full.auctions.filter((a) => publishedTournamentIds.has(a.tournamentId)),
      auctionLots: full.auctionLots.filter((l) => publishedTournamentIds.has(l.tournamentId)),
      rosters: full.rosters.filter((r) => publishedTournamentIds.has(r.tournamentId)),
      matches: full.matches.filter(
        (m) => m.published && publishedTournamentIds.has(m.tournamentId)
      ),
      valuations: full.valuations.filter((v) => publishedTournamentIds.has(v.tournamentId)),
      auditLogs: [], // Private admin audit trail hidden from public viewers
    };

    const pubComputed: Record<string, CanonicalTournamentComputed> = {};
    for (const t of publicSnap.tournaments) {
      pubComputed[t.id] = buildCanonicalTournamentComputed(publicSnap, t.id);
    }
    publicSnap.computedByTournament = pubComputed;
    publicSnap.allTimeLeaderboard = computeTournamentLeaderboard(publicSnap, 'ALL', 'eliminations', 'ALL');

    res.json(publicSnap);
  });

  // --- ADMIN ROUTES (Enforced on Backend by RBAC) ---

  // 1. Create Tournament
  app.post('/api/tournaments', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const {
      name,
      season,
      game = 'BGMI',
      format = 'Best of 9 • First to 5 Wins',
      startDate,
      endDate,
      status = 'UPCOMING',
      published = true,
      winsToChampionship = 5,
      totalMatches = 9,
      defaultPurseInr = 1_000_000_000,
      maxDraftedPerTeam = 4,
      teamAssignments,
    } = req.body ?? {};

    if (!name || !season || typeof name !== 'string' || typeof season !== 'string') {
      res.status(400).json({ error: 'Tournament name and season are required.' });
      return;
    }

    const assignments: { teamId: string; captainPlayerId: string | null; budgetInr?: number }[] =
      Array.isArray(teamAssignments) && teamAssignments.length === 2
        ? teamAssignments
        : [
          { teamId: 'ace', captainPlayerId: 'player_arpit', budgetInr: defaultPurseInr },
          { teamId: 'intrepid', captainPlayerId: 'player_ajay', budgetInr: defaultPurseInr },
        ];

    if (assignments[0].teamId === assignments[1].teamId) {
      res.status(400).json({ error: 'Two distinct teams are required.' });
      return;
    }
    if (
      assignments[0].captainPlayerId &&
      assignments[0].captainPlayerId === assignments[1].captainPlayerId
    ) {
      res.status(400).json({ error: 'The same player cannot captain both teams.' });
      return;
    }

    const tourId = makeId('tour');
    const now = new Date().toISOString();

    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO tournaments (id, name, season, game, format, start_date, end_date, status, published, wins_to_championship, total_matches, default_purse_inr, max_drafted_per_team, champion_team_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          tourId,
          name.trim(),
          season.trim(),
          String(game),
          String(format),
          String(startDate || now.slice(0, 10)),
          String(endDate || now.slice(0, 10)),
          status,
          published ? 1 : 0,
          Number(winsToChampionship),
          Number(totalMatches),
          Number(defaultPurseInr),
          Number(maxDraftedPerTeam),
          null,
          now
        );

        for (const a of assignments) {
          const ttId = makeId('tt');
          const budget = Number(a.budgetInr ?? defaultPurseInr);
          db.prepare(
            `INSERT INTO tournament_teams (id, tournament_id, team_id, captain_player_id, budget_inr, spent_inr)
             VALUES (?, ?, ?, ?, ?, 0)`
          ).run(ttId, tourId, a.teamId, a.captainPlayerId ?? null, budget);

          if (a.captainPlayerId) {
            db.prepare(
              `INSERT INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, notes)
               VALUES (?, ?, ?, ?, ?, ?)`
            ).run(makeId('ch'), tourId, a.teamId, a.captainPlayerId, now, `Initial captain for ${season}`);

            const p = db
              .prepare(`SELECT current_base_price_inr FROM players WHERE id = ?`)
              .get(a.captainPlayerId) as { current_base_price_inr: number } | undefined;

            db.prepare(
              `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
               VALUES (?, ?, ?, ?, ?, 'CAPTAIN', ?, 0, ?)`
            ).run(
              makeId('ros'),
              tourId,
              ttId,
              a.teamId,
              a.captainPlayerId,
              p?.current_base_price_inr ?? 0,
              now
            );
          }
        }

        // Initialize match schedule slots
        const count = Math.max(1, Math.min(20, Number(totalMatches) || 9));
        for (let n = 1; n <= count; n++) {
          const day = Math.ceil(n / 3);
          db.prepare(
            `INSERT INTO matches (id, tournament_id, match_number, day, scheduled_at, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json)
             VALUES (?, ?, ?, ?, ?, 'UPCOMING', 1, ?, ?, NULL, '', '[]')`
          ).run(makeId('match'), tourId, n, day, `Day ${day}`, assignments[0].teamId, assignments[1].teamId);
        }

        writeAudit(
          db,
          req,
          'TOURNAMENT_CREATED',
          'tournament',
          tourId,
          `Created ${name.trim()} (${season.trim()})`,
          'Admin created new tournament'
        );
      });

      broadcastLeagueEvent({
        type: 'tournament:changed',
        tournamentId: tourId,
        message: `New tournament created: ${name.trim()}`,
      });
      res.status(201).json({ tournamentId: tourId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to create tournament.' });
    }
  });

  // 2. Edit / Archive / Publish Tournament
  app.put('/api/tournaments/:id', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const {
      name = existing.name,
      season = existing.season,
      game = existing.game,
      format = existing.format,
      startDate = existing.start_date,
      endDate = existing.end_date,
      status = existing.status,
      published = Boolean(existing.published),
      overallMvpPlayerId = existing.overall_mvp_player_id,
    } = req.body ?? {};

    if (overallMvpPlayerId !== null && overallMvpPlayerId !== undefined) {
      const mvpExists = db
        .prepare(`SELECT id FROM players WHERE id = ?`)
        .get(String(overallMvpPlayerId));
      if (!mvpExists) {
        res.status(400).json({ error: 'Selected Overall Tournament MVP player does not exist.' });
        return;
      }
    }

    const normalizedOverallMvpId =
      overallMvpPlayerId === null || overallMvpPlayerId === '' ? null : String(overallMvpPlayerId);
    const overallMvpChanged = normalizedOverallMvpId !== (existing.overall_mvp_player_id ?? null);
    const now = new Date().toISOString();

    withTransaction(db, () => {
      db.prepare(
        `UPDATE tournaments SET name = ?, season = ?, game = ?, format = ?, start_date = ?, end_date = ?, status = ?, published = ?, overall_mvp_player_id = ? WHERE id = ?`
      ).run(
        name,
        season,
        game,
        format,
        startDate,
        endDate,
        status,
        published ? 1 : 0,
        normalizedOverallMvpId,
        id
      );

      if (overallMvpChanged) {
        const latestDone = db
          .prepare(
            `SELECT id FROM matches WHERE tournament_id = ? AND status = 'COMPLETED' AND published = 1 ORDER BY match_number DESC LIMIT 1`
          )
          .get(id) as { id: string } | undefined;
        if (latestDone) {
          syncAutoPublishedValuations(db, {
            tournamentId: id,
            matchId: latestDone.id,
            sourceType: 'AUTO_RECALC',
            actorUserId: req.authUser?.id ?? 'user_admin',
            actorName: req.authUser?.displayName ?? 'League Commissioner',
            now,
          });
        }
      }

      writeAudit(
        db,
        req,
        'TOURNAMENT_UPDATED',
        'tournament',
        id,
        `Updated tournament ${name} (${status}, ${published ? 'Published' : 'Hidden'}${overallMvpChanged ? `, Overall MVP: ${normalizedOverallMvpId ?? 'Cleared'}` : ''})`
      );
    });

    broadcastLeagueEvent({
      type: 'tournament:changed',
      tournamentId: id,
      message: overallMvpChanged
        ? `Tournament Overall MVP updated & valuations recalculated: ${name}`
        : `Tournament updated: ${name}`,
    });
    res.json({ snapshot: getLeagueSnapshot(db) });
  });

  // Dedicated endpoint to officially declare or clear Overall Tournament MVP (triggers 20% factor immediately)
  app.post(
    '/api/tournaments/:id/overall-mvp',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const existing = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Tournament not found.' });
        return;
      }

      const rawMvp = req.body?.playerId ?? null;
      const nextMvpId = rawMvp === null || rawMvp === '' ? null : String(rawMvp);
      let mvpPlayerName = 'Undeclared (Excluded)';

      if (nextMvpId !== null) {
        const pl = db.prepare(`SELECT id, name FROM players WHERE id = ?`).get(nextMvpId) as
          | { id: string; name: string }
          | undefined;
        if (!pl) {
          res.status(404).json({ error: 'Selected Overall Tournament MVP player not found.' });
          return;
        }
        mvpPlayerName = pl.name;
      }

      const now = new Date().toISOString();
      withTransaction(db, () => {
        db.prepare(`UPDATE tournaments SET overall_mvp_player_id = ? WHERE id = ?`).run(
          nextMvpId,
          id
        );

        const latestDone = db
          .prepare(
            `SELECT id FROM matches WHERE tournament_id = ? AND status = 'COMPLETED' AND published = 1 ORDER BY match_number DESC LIMIT 1`
          )
          .get(id) as { id: string } | undefined;

        if (latestDone) {
          syncAutoPublishedValuations(db, {
            tournamentId: id,
            matchId: latestDone.id,
            sourceType: 'AUTO_RECALC',
            actorUserId: req.authUser?.id ?? 'user_admin',
            actorName: req.authUser?.displayName ?? 'League Commissioner',
            now,
          });
        }

        writeAudit(
          db,
          req,
          'TOURNAMENT_OVERALL_MVP_UPDATED',
          'tournament',
          id,
          nextMvpId
            ? `Officially declared Overall Tournament MVP: ${mvpPlayerName} (20% valuation factor active)`
            : 'Cleared Overall Tournament MVP declaration (20% factor excluded & remaining weights normalized)'
        );
      });

      broadcastLeagueEvent({
        type: 'valuation:updated',
        tournamentId: id,
        message: nextMvpId
          ? `Overall Tournament MVP declared (${mvpPlayerName}) — market valuations updated`
          : 'Overall Tournament MVP cleared — weights re-normalized',
      });
      res.json({ snapshot: getLeagueSnapshot(db) });
    }
  );

  // 3. Assign or Change Captain for a Specific Tournament (Historical tournaments remain untouched)
  app.post(
    '/api/tournaments/:id/captains',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { teamId, playerId, budgetInr, reason = 'Captain updated for tournament' } = req.body ?? {};

      const tt = db
        .prepare(`SELECT * FROM tournament_teams WHERE tournament_id = ? AND team_id = ?`)
        .get(id, teamId) as any;
      if (!tt) {
        res.status(404).json({ error: 'Team is not enrolled in this tournament.' });
        return;
      }

      const player = db.prepare(`SELECT * FROM players WHERE id = ?`).get(playerId) as any;
      if (!player) {
        res.status(404).json({ error: 'Selected player does not exist.' });
        return;
      }

      const otherCaptain = db
        .prepare(
          `SELECT * FROM tournament_teams WHERE tournament_id = ? AND team_id != ? AND captain_player_id = ?`
        )
        .get(id, teamId, playerId);
      if (otherCaptain) {
        res.status(400).json({ error: `${player.name} is already captain of the opposing team in this tournament.` });
        return;
      }

      const now = new Date().toISOString();

      try {
        withTransaction(db, () => {
          const nextBudget = budgetInr !== undefined ? Number(budgetInr) : tt.budget_inr;
          if (nextBudget < tt.spent_inr) {
            throw new Error(`Budget cannot be reduced below already spent amount (${tt.spent_inr}).`);
          }

          db.prepare(
            `UPDATE tournament_teams SET captain_player_id = ?, budget_inr = ? WHERE id = ?`
          ).run(playerId, nextBudget, tt.id);

          // If this tournament has a pending/live auction, remove newly designated captain from AVAILABLE lots
          // and restore previous unstarted captain back to AVAILABLE free-agent draft pool cleanly
          const pendingAuc = db
            .prepare(`SELECT id FROM auctions WHERE tournament_id = ? AND status IN ('PENDING', 'LIVE') ORDER BY created_at DESC LIMIT 1`)
            .get(id) as { id: string } | undefined;
          if (pendingAuc) {
            if (tt.captain_player_id && tt.captain_player_id !== playerId) {
              const prevCap = db.prepare(`SELECT current_base_price_inr FROM players WHERE id = ?`).get(tt.captain_player_id) as { current_base_price_inr: number } | undefined;
              if (prevCap) {
                db.prepare(
                  `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
                   VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, 'Restored from previous captaincy slot', ?)
                   ON CONFLICT(auction_id, player_id) DO NOTHING`
                ).run(makeId('lot'), pendingAuc.id, id, tt.captain_player_id, prevCap.current_base_price_inr, now);
              }
            }
            db.prepare(
              `DELETE FROM auction_lots WHERE auction_id = ? AND player_id = ? AND status = 'AVAILABLE'`
            ).run(pendingAuc.id, playerId);
          }

          // Remove previous CAPTAIN roster row for this team in THIS tournament only
          db.prepare(
            `DELETE FROM tournament_rosters WHERE tournament_id = ? AND tournament_team_id = ? AND role = 'CAPTAIN'`
          ).run(id, tt.id);

          // If player was previously drafted in this tournament, replace with CAPTAIN cleanly
          db.prepare(
            `DELETE FROM tournament_rosters WHERE tournament_id = ? AND player_id = ?`
          ).run(id, playerId);

          db.prepare(
            `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
             VALUES (?, ?, ?, ?, ?, 'CAPTAIN', ?, 0, ?)`
          ).run(makeId('ros'), id, tt.id, teamId, playerId, player.current_base_price_inr, now);

          db.prepare(
            `INSERT INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, notes, status, released_at)
             VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', NULL)`
          ).run(makeId('ch'), id, teamId, playerId, now, reason);

          const tourRow = db.prepare(`SELECT status FROM tournaments WHERE id = ?`).get(id) as
            | { status: string }
            | undefined;
          if (tourRow && tourRow.status !== 'COMPLETED') {
            if (tt.captain_player_id && tt.captain_player_id !== playerId) {
              db.prepare(
                `UPDATE players SET active_team_id = NULL, roster_status = 'FREE_AGENT', is_active_captain = 0, updated_at = ? WHERE id = ?`
              ).run(now, tt.captain_player_id);
              db.prepare(
                `UPDATE captain_history SET status = 'HISTORICAL', released_at = COALESCE(released_at, ?)
                 WHERE tournament_id = ? AND team_id = ? AND player_id = ?`
              ).run(now, id, teamId, tt.captain_player_id);
            }
            db.prepare(
              `UPDATE players SET active_team_id = ?, roster_status = 'CAPTAIN', is_active_captain = 1, updated_at = ? WHERE id = ?`
            ).run(teamId, now, playerId);

            // Unlock auction automatically once both teams have official captains
            const allTts = db
              .prepare(`SELECT captain_player_id FROM tournament_teams WHERE tournament_id = ?`)
              .all(id) as Array<{ captain_player_id: string | null }>;
            if (allTts.length >= 2 && allTts.every((t) => Boolean(t.captain_player_id))) {
              db.prepare(
                `UPDATE auctions SET status = 'LIVE' WHERE tournament_id = ? AND status = 'PENDING'`
              ).run(id);
            }
          }

          writeAudit(
            db,
            req,
            'CAPTAIN_ASSIGNED',
            'tournament_team',
            tt.id,
            `Assigned ${player.name} as captain of ${teamId.toUpperCase()} in tournament ${id}`,
            reason
          );
          refreshLiveAuctionSessionFromDb(db, id);
        });

        broadcastLeagueEvent({
          type: 'tournament:changed',
          tournamentId: id,
          message: `Captain updated for ${teamId.toUpperCase()}`,
        });
        res.json({ snapshot: getLeagueSnapshot(db) });
      } catch (err: any) {
        res.status(400).json({ error: err?.message ?? 'Failed to assign captain.' });
      }
    }
  );

  // 4. Register / Edit Global League Players
  app.post('/api/players', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const {
      name,
      ign,
      avatar = '',
      tierLabel = 'PRO',
      basePriceInr = 100_000_000,
    } = req.body ?? {};
    if (!name || !ign) {
      res.status(400).json({ error: 'Player name and IGN are required.' });
      return;
    }

    const playerId = makeId('player');
    const now = new Date().toISOString();
    const base = Math.max(0, Math.round(Number(basePriceInr)));

    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO players (id, name, ign, avatar, tier_label, initial_base_price_inr, current_base_price_inr, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(playerId, name.trim(), ign.trim(), avatar, tierLabel, base, base, now, now);

        writeAudit(db, req, 'PLAYER_REGISTERED', 'player', playerId, `Registered player ${name.trim()} (${ign.trim()})`);
      });

      broadcastLeagueEvent({ type: 'player:updated', message: `Registered player ${name.trim()}` });
      res.status(201).json({ playerId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to register player (IGN must be unique).' });
    }
  });

  app.put('/api/players/:id', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare(`SELECT * FROM players WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const {
      name = existing.name,
      ign = existing.ign,
      avatar = existing.avatar,
      tierLabel = existing.tier_label,
    } = req.body ?? {};

    try {
      withTransaction(db, () => {
        db.prepare(
          `UPDATE players SET name = ?, ign = ?, avatar = ?, tier_label = ?, updated_at = ? WHERE id = ?`
        ).run(name.trim(), ign.trim(), avatar, tierLabel, new Date().toISOString(), id);

        writeAudit(db, req, 'PLAYER_UPDATED', 'player', id, `Updated profile for ${name.trim()} (${ign.trim()})`);
        const liveTours = db
          .prepare(`SELECT DISTINCT tournament_id FROM live_auction_sessions`)
          .all() as { tournament_id: string }[];
        for (const lt of liveTours) {
          refreshLiveAuctionSessionFromDb(db, lt.tournament_id);
        }
      });
      broadcastLeagueEvent({ type: 'player:updated', message: `Updated ${name.trim()}` });
      res.json({ snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to update player.' });
    }
  });

  // 4.5 Create & Edit Participating Franchises / Teams
  app.post('/api/teams', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { name, shortName, accentHex = '#3B82F6', logo = null } = req.body ?? {};
    if (!name || !shortName) {
      res.status(400).json({ error: 'Team name and shortName are required.' });
      return;
    }
    const teamId = makeId('team');
    const now = new Date().toISOString();
    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO teams (id, name, short_name, accent_hex, logo, created_at) VALUES (?, ?, ?, ?, ?, ?)`
        ).run(teamId, String(name).trim(), String(shortName).trim().toUpperCase(), String(accentHex), logo, now);

        writeAudit(db, req, 'TEAM_CREATED', 'team', teamId, `Created team ${String(name).trim()}`);
      });
      broadcastLeagueEvent({ type: 'league:updated', message: `Team created: ${String(name).trim()}` });
      res.status(201).json({ teamId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to create team (name must be unique).' });
    }
  });

  app.put('/api/teams/:id', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare(`SELECT * FROM teams WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Team not found.' });
      return;
    }
    const {
      name = existing.name,
      shortName = existing.short_name,
      accentHex = existing.accent_hex,
      logo = existing.logo,
    } = req.body ?? {};
    try {
      withTransaction(db, () => {
        db.prepare(
          `UPDATE teams SET name = ?, short_name = ?, accent_hex = ?, logo = ? WHERE id = ?`
        ).run(String(name).trim(), String(shortName).trim().toUpperCase(), String(accentHex), logo, id);
        writeAudit(db, req, 'TEAM_UPDATED', 'team', id, `Updated team ${String(name).trim()}`);
        const liveTours = db
          .prepare(`SELECT DISTINCT tournament_id FROM live_auction_sessions`)
          .all() as { tournament_id: string }[];
        for (const lt of liveTours) {
          refreshLiveAuctionSessionFromDb(db, lt.tournament_id);
        }
      });
      broadcastLeagueEvent({ type: 'league:updated', message: `Updated team ${String(name).trim()}` });
      res.json({ snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to update team.' });
    }
  });

  // 5. Auction Management & ACID Transactions
  app.post('/api/auctions', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { tournamentId, name, playerIds } = req.body ?? {};
    const tour = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(tournamentId) as any;
    if (!tour) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const auctionId = makeId('auc');
    const now = new Date().toISOString();

    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO auctions (id, tournament_id, name, status, created_at, completed_at) VALUES (?, ?, ?, 'LIVE', ?, NULL)`
        ).run(auctionId, tournamentId, String(name || `${tour.season} Auction`), now);

        // Exclude captains already locked for this tournament
        const captainIds = new Set(
          (
            db
              .prepare(`SELECT captain_player_id FROM tournament_teams WHERE tournament_id = ? AND captain_player_id IS NOT NULL`)
              .all(tournamentId) as { captain_player_id: string }[]
          ).map((r) => r.captain_player_id)
        );

        const allPlayers = db.prepare(`SELECT * FROM players`).all() as any[];
        const selected = Array.isArray(playerIds) && playerIds.length > 0
          ? allPlayers.filter((p) => playerIds.includes(p.id) && !captainIds.has(p.id))
          : allPlayers.filter((p) => !captainIds.has(p.id));

        const insertLot = db.prepare(
          `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
           VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, '', ?)`
        );
        for (const p of selected) {
          insertLot.run(makeId('lot'), auctionId, tournamentId, p.id, p.current_base_price_inr, now);
        }

        writeAudit(
          db,
          req,
          'AUCTION_CREATED',
          'auction',
          auctionId,
          `Created auction session "${name || tour.season}" with ${selected.length} player lots`
        );
        refreshLiveAuctionSessionFromDb(db, tournamentId);
      });

      broadcastLeagueEvent({
        type: 'auction:tx',
        tournamentId,
        message: 'New auction session created',
      });
      res.status(201).json({ auctionId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to create auction session.' });
    }
  });

  app.post('/api/auctions/:id/lots', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { playerId, basePriceInr } = req.body ?? {};
    const auction = db.prepare(`SELECT * FROM auctions WHERE id = ?`).get(id) as any;
    if (!auction) {
      res.status(404).json({ error: 'Auction session not found.' });
      return;
    }
    if (auction.status === 'COMPLETED') {
      res.status(400).json({
        error: 'Completed auction is finalized and read-only. New lots cannot be added.',
      });
      return;
    }
    const player = db.prepare(`SELECT * FROM players WHERE id = ?`).get(playerId) as any;
    if (!player) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const price = basePriceInr !== undefined ? Math.max(0, Math.round(Number(basePriceInr))) : player.current_base_price_inr;
    const lotId = makeId('lot');

    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
           VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, '', ?)`
        ).run(lotId, id, auction.tournament_id, playerId, price, new Date().toISOString());

        writeAudit(db, req, 'LOT_ADDED', 'auction_lot', lotId, `Added ${player.name} to auction at base ${price}`);
        refreshLiveAuctionSessionFromDb(db, auction.tournament_id);
      });
      broadcastLeagueEvent({ type: 'auction:tx', tournamentId: auction.tournament_id, message: `Added lot ${player.name}` });
      res.status(201).json({ lotId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Player is already in this auction.' });
    }
  });

  app.post(
    '/api/auctions/:auctionId/lots/:lotId/transact',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const { auctionId, lotId } = req.params;
      const {
        status,
        winningTeamId = null,
        purchasePriceInr = null,
        method = 'MANUAL_ADMIN',
        reason = 'Auction lot processed',
        allowCorrection = false,
      } = req.body ?? {};

      const now = new Date().toISOString();

      try {
        withTransaction(db, () => {
          const lot = db
            .prepare(`SELECT * FROM auction_lots WHERE id = ? AND auction_id = ?`)
            .get(lotId, auctionId) as any;
          if (!lot) throw new Error('Auction lot not found.');

          const parentAuction = db
            .prepare(`SELECT status FROM auctions WHERE id = ?`)
            .get(auctionId) as { status: string } | undefined;
          if (parentAuction?.status === 'COMPLETED') {
            throw new Error(
              'Completed auction is finalized and read-only. Finalized transactions cannot be modified.'
            );
          }

          const tournament = db
            .prepare(`SELECT * FROM tournaments WHERE id = ?`)
            .get(lot.tournament_id) as any;
          const player = db.prepare(`SELECT * FROM players WHERE id = ?`).get(lot.player_id) as any;

          if (lot.status === 'SOLD' && !allowCorrection) {
            throw new Error(
              `${player.name} is already SOLD in this auction. Enable correction mode with a reason to modify.`
            );
          }

          if (status === 'SOLD') {
            if (!winningTeamId) throw new Error('Winning team is required for a SOLD transaction.');
            const price = Number(purchasePriceInr);
            if (!Number.isFinite(price) || price < 0) {
              throw new Error('Valid non-negative purchase price is required.');
            }

            const tt = db
              .prepare(`SELECT * FROM tournament_teams WHERE tournament_id = ? AND team_id = ?`)
              .get(lot.tournament_id, winningTeamId) as any;
            if (!tt) throw new Error('Winning team is not part of this tournament.');

            // Compute current spent excluding THIS lot (in case correcting an existing lot)
            const otherSpentRow = db
              .prepare(
                `SELECT COALESCE(SUM(purchase_price_inr), 0) AS total
                 FROM auction_lots
                 WHERE tournament_id = ? AND winning_team_id = ? AND status = 'SOLD' AND id != ?`
              )
              .get(lot.tournament_id, winningTeamId, lot.id) as { total: number };

            if (otherSpentRow.total + price > tt.budget_inr) {
              throw new Error(
                `Budget overrun blocked: remaining purse (${tt.budget_inr - otherSpentRow.total}) is less than ${price}.`
              );
            }

            const draftedCountRow = db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM tournament_rosters
                 WHERE tournament_id = ? AND team_id = ? AND role = 'DRAFTED' AND player_id != ?`
              )
              .get(lot.tournament_id, winningTeamId, lot.player_id) as { cnt: number };

            if (draftedCountRow.cnt >= tournament.max_drafted_per_team) {
              throw new Error(
                `Roster limit reached: team already has ${tournament.max_drafted_per_team} drafted players.`
              );
            }

            db.prepare(
              `UPDATE auction_lots
               SET status = 'SOLD', winning_team_id = ?, purchased_by_captain_id = ?, purchase_price_inr = ?, method = ?, notes = ?, updated_at = ?
               WHERE id = ?`
            ).run(winningTeamId, tt.captain_player_id, Math.round(price), method, reason, now, lot.id);

            // Regenerate / upsert official roster entry for this tournament
            db.prepare(
              `DELETE FROM tournament_rosters WHERE tournament_id = ? AND player_id = ?`
            ).run(lot.tournament_id, lot.player_id);

            db.prepare(
              `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
               VALUES (?, ?, ?, ?, ?, 'DRAFTED', ?, ?, ?)`
            ).run(
              makeId('ros'),
              lot.tournament_id,
              tt.id,
              winningTeamId,
              lot.player_id,
              lot.base_price_inr,
              Math.round(price),
              now
            );
          } else if (status === 'UNSOLD' || status === 'WITHDRAWN' || status === 'AVAILABLE') {
            db.prepare(
              `UPDATE auction_lots
               SET status = ?, winning_team_id = NULL, purchased_by_captain_id = NULL, purchase_price_inr = NULL, method = ?, notes = ?, updated_at = ?
               WHERE id = ?`
            ).run(status, method, reason, now, lot.id);

            db.prepare(
              `DELETE FROM tournament_rosters WHERE tournament_id = ? AND player_id = ? AND role = 'DRAFTED'`
            ).run(lot.tournament_id, lot.player_id);
          } else {
            throw new Error(`Invalid lot status "${status}".`);
          }

          // Recompute spent_inr cleanly for all tournament teams
          const enrolledTeams = db
            .prepare(`SELECT team_id FROM tournament_teams WHERE tournament_id = ?`)
            .all(lot.tournament_id) as { team_id: string }[];
          for (const t of enrolledTeams) {
            recalculateTeamSpentInr(db, lot.tournament_id, t.team_id);
          }

          // Auto-complete auction session when no AVAILABLE lots remain
          const remainingAvail = db
            .prepare(`SELECT COUNT(*) AS cnt FROM auction_lots WHERE auction_id = ? AND status = 'AVAILABLE'`)
            .get(auctionId) as { cnt: number };
          db.prepare(`UPDATE auctions SET status = ?, completed_at = ? WHERE id = ?`).run(
            remainingAvail.cnt === 0 ? 'COMPLETED' : 'LIVE',
            remainingAvail.cnt === 0 ? now : null,
            auctionId
          );

          writeAudit(
            db,
            req,
            allowCorrection ? 'AUCTION_TX_CORRECTED' : 'AUCTION_TX_RECORDED',
            'auction_lot',
            lot.id,
            `${player.name} marked ${status}${winningTeamId ? ` -> ${winningTeamId.toUpperCase()} for ${purchasePriceInr}` : ''}`,
            reason
          );
          refreshLiveAuctionSessionFromDb(db, lot.tournament_id);
        });

        broadcastLeagueEvent({
          type: 'auction:tx',
          message: 'Auction transaction committed & roster updated',
        });
        res.json({ snapshot: getLeagueSnapshot(db) });
      } catch (err: any) {
        res.status(400).json({ error: err?.message ?? 'Auction transaction rejected.' });
      }
    }
  );

  // 6. Match Creation & Result + Performance Entry + Dynamic Valuation Trigger
  app.post('/api/matches', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const {
      tournamentId,
      matchNumber,
      day = 1,
      scheduledAt = 'Scheduled',
      format = 'BGMI Match',
      teamAId = 'ace',
      teamBId = 'intrepid',
    } = req.body ?? {};
    const tour = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(tournamentId) as any;
    if (!tour) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const matchId = makeId('match');
    try {
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO matches (id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes, screenshots_json)
           VALUES (?, ?, ?, ?, ?, ?, 'UPCOMING', 1, ?, ?, NULL, '', '[]')`
        ).run(
          matchId,
          tournamentId,
          Number(matchNumber),
          Number(day),
          String(scheduledAt),
          String(format),
          teamAId,
          teamBId
        );

        writeAudit(db, req, 'MATCH_CREATED', 'match', matchId, `Scheduled Match #${matchNumber} (${format}) for ${tour.name}`);
      });

      broadcastLeagueEvent({ type: 'match:saved', tournamentId, message: `Scheduled Match ${matchNumber}` });
      res.status(201).json({ matchId, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to schedule match.' });
    }
  });

  app.put('/api/matches/:id', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(id) as any;
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const {
      status = match.status,
      published = Boolean(match.published),
      winnerTeamId = null,
      mvpPlayerIds = [],
      scheduledAt = match.scheduled_at,
      format = match.format || 'BGMI Match',
      teamAId = match.team_a_id,
      teamBId = match.team_b_id,
      notes = '',
      screenshots = [],
      performances = [],
      generateValuations = true,
    } = req.body ?? {};

    const now = new Date().toISOString();

    try {
      withTransaction(db, () => {
        if (status === 'COMPLETED') {
          if (!winnerTeamId) {
            throw new Error('Completed match requires a declared winnerTeamId.');
          }
          if (!Array.isArray(performances) || performances.length === 0) {
            throw new Error('Completed match requires player performance records.');
          }
        }

        db.prepare(
          `UPDATE matches SET status = ?, published = ?, winner_team_id = ?, scheduled_at = ?, format = ?, team_a_id = ?, team_b_id = ?, notes = ?, screenshots_json = ? WHERE id = ?`
        ).run(
          status,
          published ? 1 : 0,
          status === 'COMPLETED' ? winnerTeamId : null,
          String(scheduledAt),
          String(format),
          String(teamAId),
          String(teamBId),
          String(notes),
          JSON.stringify(Array.isArray(screenshots) ? screenshots.slice(0, 6) : []),
          id
        );

        // Replace performances & MVPs cleanly without duplicates
        db.prepare(`DELETE FROM match_player_performances WHERE match_id = ?`).run(id);
        db.prepare(`DELETE FROM mvp_awards WHERE match_id = ?`).run(id);

        if (Array.isArray(performances) && performances.length > 0 && status !== 'UPCOMING' && status !== 'NOT_PLAYED') {
          const normInput = performances.map((p: any) => ({
            playerId: String(p.playerId),
            teamId: String(p.teamId),
            eliminations: p.eliminations === null || p.eliminations === undefined || p.eliminations === '' ? null : Number(p.eliminations),
            damageDealt: p.damageDealt === null || p.damageDealt === undefined || p.damageDealt === '' ? null : Number(p.damageDealt),
            damageTaken: p.damageTaken === null || p.damageTaken === undefined || p.damageTaken === '' ? null : Number(p.damageTaken),
            timesEliminated: p.timesEliminated === null || p.timesEliminated === undefined || p.timesEliminated === '' ? null : Number(p.timesEliminated),
            assists: p.assists === null || p.assists === undefined || p.assists === '' ? null : Number(p.assists),
            survivalTimeSeconds: p.survivalTimeSeconds === null || p.survivalTimeSeconds === undefined || p.survivalTimeSeconds === '' ? null : Number(p.survivalTimeSeconds),
            placementContribution: p.placementContribution === null || p.placementContribution === undefined || p.placementContribution === '' ? null : Number(p.placementContribution),
          }));

          const ratings = computeNormalizedMatchRatings(
            normInput,
            winnerTeamId,
            status,
            Boolean(published)
          );

          const insPerf = db.prepare(
            `INSERT INTO match_player_performances (id, match_id, tournament_id, player_id, team_id, eliminations, damage_dealt, damage_taken, times_eliminated, assists, survival_time_seconds, placement_contribution, match_rating, rating_status, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );

          for (const row of normInput) {
            const ratingObj = ratings[row.playerId] ?? { score: null, status: 'PENDING' };
            insPerf.run(
              makeId('perf'),
              id,
              match.tournament_id,
              row.playerId,
              row.teamId,
              row.eliminations,
              row.damageDealt,
              row.damageTaken,
              row.timesEliminated,
              row.assists,
              row.survivalTimeSeconds,
              row.placementContribution,
              ratingObj.score,
              ratingObj.status,
              now
            );
          }
        }

        if (status === 'COMPLETED' && Array.isArray(mvpPlayerIds)) {
          const insMvp = db.prepare(
            `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at) VALUES (?, ?, ?, ?, ?)`
          );
          for (const pid of new Set<string>(mvpPlayerIds)) {
            insMvp.run(makeId('mvp'), id, match.tournament_id, pid, now);
          }
        }

        // Check tournament championship status
        const tour = db
          .prepare(`SELECT wins_to_championship FROM tournaments WHERE id = ?`)
          .get(match.tournament_id) as { wins_to_championship: number };
        const winCounts = db
          .prepare(
            `SELECT winner_team_id, COUNT(*) AS wins
             FROM matches
             WHERE tournament_id = ? AND status = 'COMPLETED' AND published = 1 AND winner_team_id IS NOT NULL
             GROUP BY winner_team_id`
          )
          .all(match.tournament_id) as { winner_team_id: string; wins: number }[];
        const champ = winCounts.find((w) => w.wins >= tour.wins_to_championship);
        if (champ) {
          db.prepare(
            `UPDATE tournaments SET champion_team_id = ?, status = 'COMPLETED' WHERE id = ?`
          ).run(champ.winner_team_id, match.tournament_id);
        } else {
          db.prepare(`UPDATE tournaments SET champion_team_id = NULL WHERE id = ?`).run(
            match.tournament_id
          );
        }

        // Automatically calculate & publish updated player performance and market valuations immediately
        if (status === 'COMPLETED' && published && generateValuations) {
          syncAutoPublishedValuations(db, {
            tournamentId: match.tournament_id,
            matchId: id,
            sourceType: 'AUTO_MATCH',
            actorUserId: req.authUser?.id ?? 'user_admin',
            actorName: req.authUser?.displayName ?? 'League Commissioner',
            now,
          });
        }

        writeAudit(
          db,
          req,
          'MATCH_SAVED',
          'match',
          id,
          `Saved Match #${match.match_number} (${status}${winnerTeamId ? `, Winner: ${winnerTeamId}` : ''})`
        );
      });

      if (status === 'COMPLETED' && published) {
        try {
          writeAutomaticBackup(db, `match_${match.match_number}_completed`);
        } catch (bkErr) {
          console.warn('Auto-backup after match completion skipped:', bkErr);
        }
      }

      broadcastLeagueEvent({
        type: 'match:saved',
        tournamentId: match.tournament_id,
        message: `Match ${match.match_number} updated & valuation proposals recalculated`,
      });
      res.json({ snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to save match.' });
    }
  });

  // 7. Valuation Rules & Approval Workflow (Preserves Historical Purchase Prices!)
  app.put('/api/valuation-rules', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const body = req.body ?? {};
    const now = new Date().toISOString();

    try {
      withTransaction(db, () => {
        const existing = db.prepare(`SELECT * FROM valuation_rules LIMIT 1`).get() as any;
        const minChange = Number(body.minChangePct ?? existing.min_change_pct);
        const maxChange = Number(body.maxChangePct ?? existing.max_change_pct);
        const minFloor = Number(body.minFloorInr ?? existing.min_floor_inr);
        const maxCap = Number(body.maxCapInr ?? existing.max_cap_inr);
        const stepInr = Number(body.stepInr ?? existing.step_inr);
        const elimWeight = Number(body.elimWeight ?? existing.elim_weight ?? 40);
        const priorRecordWeight = Number(body.priorRecordWeight ?? existing.prior_record_weight ?? 25);
        const matchMvpWeight = Number(body.matchMvpWeight ?? existing.match_mvp_weight ?? 15);
        const overallMvpWeight = Number(body.overallMvpWeight ?? existing.overall_mvp_weight ?? 20);
        const minMatchesFullWeight = Math.max(
          1,
          Math.round(Number(body.minMatchesFullWeight ?? existing.min_matches_full_weight ?? 4))
        );
        const smoothingFactor = Math.max(
          0.1,
          Math.min(1, Number(body.smoothingFactor ?? existing.smoothing_factor ?? 0.65))
        );
        if (
          elimWeight < 0 ||
          priorRecordWeight < 0 ||
          matchMvpWeight < 0 ||
          overallMvpWeight < 0 ||
          elimWeight + priorRecordWeight + matchMvpWeight + overallMvpWeight <= 0
        ) {
          throw new Error('The four performance weights must be non-negative and sum to > 0.');
        }
        if (minChange > maxChange) {
          throw new Error('Minimum change % cannot exceed maximum change %.');
        }
        if (minFloor > maxCap) {
          throw new Error('Minimum floor price cannot exceed maximum cap price.');
        }
        if (stepInr < 1_000_000) {
          throw new Error('Price step increment must be at least ₹10 Lakh (1,000,000 INR).');
        }
        db.prepare(
          `UPDATE valuation_rules
           SET min_change_pct = ?, max_change_pct = ?, elim_weight = ?, prior_record_weight = ?, match_mvp_weight = ?, overall_mvp_weight = ?, damage_weight = 0, rating_weight = 0, consistency_weight = 0, survival_weight = 0, damage_taken_weight = 0, trend_weight = 0, recent_form_weight_pct = 0, mvp_bonus_pct = 0, smoothing_factor = ?, min_matches_full_weight = ?, step_inr = ?, min_floor_inr = ?, max_cap_inr = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          minChange,
          maxChange,
          elimWeight,
          priorRecordWeight,
          matchMvpWeight,
          overallMvpWeight,
          smoothingFactor,
          minMatchesFullWeight,
          stepInr,
          minFloor,
          maxCap,
          now,
          existing.id
        );
        writeAudit(
          db,
          req,
          'VALUATION_RULES_UPDATED',
          'valuation_rules',
          existing.id,
          `Updated 4-factor valuation weights (${elimWeight}% Kills / ${priorRecordWeight}% Prior / ${matchMvpWeight}% Match MVP / ${overallMvpWeight}% Overall MVP)`
        );
      });

      broadcastLeagueEvent({ type: 'valuation:updated', message: 'Valuation formula rules updated' });
      res.json({ snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Invalid valuation rule configuration.' });
    }
  });

  app.post('/api/valuations/:id/review', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { decision, overridePriceInr, reason } = req.body ?? {};

    if (decision !== 'APPROVED' && decision !== 'REJECTED' && decision !== 'HOLD') {
      res.status(400).json({ error: 'Decision must be APPROVED, HOLD, or REJECTED.' });
      return;
    }

    const rowCheck = db.prepare(`SELECT * FROM player_valuation_history WHERE id = ?`).get(id) as any;
    if (!rowCheck) {
      res.status(404).json({ error: 'Valuation record not found.' });
      return;
    }

    const now = new Date().toISOString();

    try {
      withTransaction(db, () => {
        const row = db.prepare(`SELECT * FROM player_valuation_history WHERE id = ?`).get(id) as any;
        if (row.status === 'APPROVED' || row.status === 'REJECTED') {
          const conflictErr = new Error(
            `Valuation already finalized (${row.status}) by ${row.reviewed_by ?? 'Admin'}. Concurrent duplicate review rejected.`
          ) as Error & { statusCode?: number };
          conflictErr.statusCode = 409;
          throw conflictErr;
        }
        const player = db.prepare(`SELECT * FROM players WHERE id = ?`).get(row.player_id) as any;

        if (decision === 'HOLD') {
          const holdReason = reason && String(reason).trim().length > 0 ? String(reason).trim() : `On Hold (${row.reason})`;
          db.prepare(
            `UPDATE player_valuation_history
             SET status = 'HOLD', reason = ?, reviewed_by = ?, reviewed_at = ?
             WHERE id = ?`
          ).run(holdReason, req.authUser?.displayName ?? 'Admin', now, id);

          writeAudit(
            db,
            req,
            'VALUATION_HELD',
            'player_valuation_history',
            id,
            `Placed valuation suggestion for ${player.name} ON HOLD (market price unchanged at ${row.old_base_price_inr})`,
            holdReason
          );
        } else if (decision === 'APPROVED') {
          const finalPrice =
            overridePriceInr !== undefined && overridePriceInr !== null
              ? Math.max(0, Math.round(Number(overridePriceInr)))
              : row.suggested_base_price_inr;

          const effectiveChangePct =
            row.old_base_price_inr > 0
              ? Number(
                (((finalPrice - row.old_base_price_inr) / row.old_base_price_inr) * 100).toFixed(1)
              )
              : 0;

          if (
            overridePriceInr !== undefined &&
            overridePriceInr !== row.suggested_base_price_inr &&
            (!reason || String(reason).trim().length < 3)
          ) {
            throw new Error('A written reason is required when manually overriding a suggested price.');
          }

          const effectiveTrend =
            finalPrice > row.old_base_price_inr
              ? 'RISING'
              : finalPrice < row.old_base_price_inr
                ? 'FALLING'
                : 'STABLE';

          db.prepare(
            `UPDATE player_valuation_history
             SET status = 'APPROVED', final_base_price_inr = ?, change_pct = ?, trend_direction = ?, reason = ?, reviewed_by = ?, reviewed_at = ?
             WHERE id = ?`
          ).run(
            finalPrice,
            effectiveChangePct,
            effectiveTrend,
            reason ? String(reason).trim() : row.reason,
            req.authUser?.displayName ?? 'Admin',
            now,
            id
          );

          // Update ONLY future auction current_base_price_inr. NEVER alter historical purchase_price_inr!
          db.prepare(
            `UPDATE players SET current_base_price_inr = ?, updated_at = ? WHERE id = ?`
          ).run(finalPrice, now, row.player_id);

          writeAudit(
            db,
            req,
            'VALUATION_APPROVED',
            'player_valuation_history',
            id,
            `Approved base price for ${player.name}: ${row.old_base_price_inr} -> ${finalPrice} (${effectiveChangePct >= 0 ? '+' : ''}${effectiveChangePct}%)`,
            reason ? String(reason).trim() : row.reason
          );
        } else {
          if (!reason || String(reason).trim().length < 3) {
            throw new Error('A written reason (minimum 3 characters) is required when rejecting a valuation recommendation.');
          }
          db.prepare(
            `UPDATE player_valuation_history
             SET status = 'REJECTED', final_base_price_inr = ?, reason = ?, reviewed_by = ?, reviewed_at = ?
             WHERE id = ?`
          ).run(
            row.old_base_price_inr,
            String(reason).trim(),
            req.authUser?.displayName ?? 'Admin',
            now,
            id
          );

          writeAudit(
            db,
            req,
            'VALUATION_REJECTED',
            'player_valuation_history',
            id,
            `Rejected suggested price change for ${player.name}`,
            String(reason).trim()
          );
        }
      });

      broadcastLeagueEvent({
        type: 'valuation:updated',
        tournamentId: rowCheck.tournament_id,
        message: `Player valuation ${decision.toLowerCase()}`,
      });
      res.json({ snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(err?.statusCode ?? 400).json({ error: err?.message ?? 'Failed to review valuation.' });
    }
  });

  app.post(
    '/api/players/:id/market-override',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { overridePriceInr, reason, tournamentId } = req.body ?? {};
      const player = db.prepare(`SELECT * FROM players WHERE id = ?`).get(id) as any;
      if (!player) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }

      const newPrice = Math.round(Number(overridePriceInr));
      if (!Number.isFinite(newPrice) || newPrice <= 0) {
        res.status(400).json({ error: 'Override market value must be a valid positive INR amount.' });
        return;
      }
      if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
        res.status(400).json({ error: 'A mandatory written reason (minimum 3 characters) is required for manual market overrides.' });
        return;
      }

      const snap = getLeagueSnapshot(db, true);
      const targetTourId =
        typeof tournamentId === 'string' && snap.tournaments.some((t) => t.id === tournamentId)
          ? tournamentId
          : snap.activeTournamentId;
      const oldPrice = player.current_base_price_inr;
      const changePct =
        oldPrice > 0 ? Number((((newPrice - oldPrice) / oldPrice) * 100).toFixed(1)) : 0;
      const trend =
        newPrice > oldPrice ? 'RISING' : newPrice < oldPrice ? 'FALLING' : 'STABLE';
      const now = new Date().toISOString();

      try {
        withTransaction(db, () => {
          const rules = snap.rules;
          if (newPrice < rules.minFloorInr || newPrice > rules.maxCapInr) {
            throw new Error(
              `Manual market override (${newPrice}) must stay within configured floor (${rules.minFloorInr}) and cap (${rules.maxCapInr}).`
            );
          }

          db.prepare(
            `UPDATE players SET current_base_price_inr = ?, updated_at = ? WHERE id = ?`
          ).run(newPrice, now, id);

          db.prepare(
            `INSERT INTO player_valuation_history (
               id, player_id, tournament_id, match_id, old_base_price_inr, suggested_base_price_inr,
               final_base_price_inr, change_pct, performance_index, trend_direction, source_type,
               breakdown_json, status, reason, reviewed_by, created_at, reviewed_at
             ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 0.5, ?, 'MANUAL_OVERRIDE', ?, 'APPROVED', ?, ?, ?, ?)`
          ).run(
            makeId('val_ovr'),
            id,
            targetTourId,
            oldPrice,
            newPrice,
            newPrice,
            changePct,
            trend,
            JSON.stringify({
              performanceScore: 50,
              factorScores: {
                eliminationsScore: null,
                priorRecordScore: null,
                matchMvpScore: null,
                overallMvpScore: null,
              },
              effectiveWeightsPct: {
                eliminations: rules.elimWeight,
                priorRecord: rules.priorRecordWeight,
                matchMvp: rules.matchMvpWeight,
                overallMvp: 0,
              },
              overallMvpApplied: false,
              matchesPlayed: 0,
              priorMatchesCount: 0,
              totalEliminations: 0,
              avgElims: null,
              mvps: 0,
              isOverallTournamentMvp: false,
              sampleDampener: 1,
              smoothingFactor: rules.smoothingFactor,
            }),
            `Manual Override: ${reason.trim()}`,
            req.authUser?.displayName ?? 'League Commissioner',
            now,
            now
          );

          writeAudit(
            db,
            req,
            'VALUATION_MANUAL_OVERRIDE',
            'player',
            id,
            `Manually updated ${player.name} market valuation: ${oldPrice} -> ${newPrice} (${changePct >= 0 ? '+' : ''}${changePct}%)`,
            reason.trim(),
            { currentBasePriceInr: oldPrice },
            { currentBasePriceInr: newPrice }
          );
        });

        broadcastLeagueEvent({
          type: 'valuation:updated',
          tournamentId: targetTourId,
          message: `Manual market valuation override saved for ${player.name}`,
        });
        res.json({ snapshot: getLeagueSnapshot(db) });
      } catch (err: any) {
        res.status(400).json({ error: err?.message ?? 'Failed to apply market override.' });
      }
    }
  );

  app.post(
    '/api/valuations/recalculate',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const { tournamentId } = req.body ?? {};
      const snap = getLeagueSnapshot(db, true);
      const targetTourId = tournamentId || snap.activeTournamentId;
      const completed = snap.matches.filter(
        (m) => m.tournamentId === targetTourId && m.status === 'COMPLETED' && m.published
      );
      if (completed.length === 0) {
        res.status(400).json({ error: 'No completed matches in this tournament to base valuations on.' });
        return;
      }

      const now = new Date().toISOString();
      const summary = withTransaction(db, () =>
        syncAutoPublishedValuations(db, {
          tournamentId: targetTourId,
          matchId: completed[completed.length - 1].id,
          sourceType: 'AUTO_RECALC',
          actorUserId: req.authUser?.id ?? 'user_admin',
          actorName: req.authUser?.displayName ?? 'League Commissioner',
          now,
        })
      );

      broadcastLeagueEvent({
        type: 'valuation:updated',
        tournamentId: targetTourId,
        message: `Auto-published updated player market values (${summary.updatedCount} updated)`,
      });
      res.json({ snapshot: getLeagueSnapshot(db), summary });
    }
  );

  // 8. Media Asset Storage (SQLite BLOB-backed player photos & match screenshots)
  app.get('/api/media/:id', (req, res) => {
    const row = db
      .prepare(`SELECT mime_type, data_base64 FROM media_assets WHERE id = ?`)
      .get(req.params.id) as { mime_type: string; data_base64: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    const buf = Buffer.from(row.data_base64, 'base64');
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  });

  app.post('/api/media/upload', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    const { dataUrl, originalName = null } = req.body ?? {};
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'dataUrl image payload is required.' });
      return;
    }
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(
      dataUrl.trim()
    );
    if (!match) {
      res.status(400).json({ error: 'Only base64 JPG, PNG, WebP, or GIF images are supported.' });
      return;
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Data = match[2];
    const sizeBytes = Buffer.byteLength(base64Data, 'base64');
    if (sizeBytes === 0 || sizeBytes > 6 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be between 1 byte and 6 MB.' });
      return;
    }

    const sha256 = crypto.createHash('sha256').update(base64Data).digest('hex');
    const existing = db
      .prepare(`SELECT id, mime_type, size_bytes FROM media_assets WHERE sha256 = ? LIMIT 1`)
      .get(sha256) as { id: string; mime_type: string; size_bytes: number } | undefined;
    if (existing) {
      res.json({
        id: existing.id,
        url: `/api/media/${existing.id}`,
        mimeType: existing.mime_type,
        sizeBytes: existing.size_bytes,
        deduplicated: true,
      });
      return;
    }

    const mediaId = makeId('media');
    const now = new Date().toISOString();
    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO media_assets (id, mime_type, size_bytes, data_base64, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        mediaId,
        mimeType,
        sizeBytes,
        base64Data,
        sha256,
        now
      );
      writeAudit(
        db,
        req,
        'MEDIA_UPLOADED',
        'media_asset',
        mediaId,
        `Uploaded ${mimeType} (${Math.round(sizeBytes / 1024)} KB${typeof originalName === 'string' && originalName ? `, ${originalName.slice(0, 64)}` : ''}) into SQLite media_assets`
      );
    });

    res.status(201).json({
      id: mediaId,
      url: `/api/media/${mediaId}`,
      mimeType,
      sizeBytes,
      deduplicated: false,
    });
  });

  // 9. Unified Live Interactive Auction Engine (SQLite-Persisted + Optimistic Concurrency)
  app.get('/api/tournaments/:id/live-auction', (req, res) => {
    try {
      const session = getOrInitLiveAuctionSession(db, req.params.id);
      res.json({ session });
    } catch (err: any) {
      const status = err?.message?.includes('not found') ? 404 : 400;
      res.status(status).json({ error: err?.message ?? 'Unable to load live auction state.' });
    }
  });

  app.post(
    '/api/tournaments/:id/live-auction/action',
    requireAdminMiddleware,
    (req: AuthenticatedRequest, res) => {
      const payload = (req.body ?? {}) as LiveAuctionActionPayload;
      if (!payload || typeof payload.type !== 'string') {
        res.status(400).json({ error: 'Auction action type is required.' });
        return;
      }

      try {
        const result = executeLiveAuctionAction(db, req.params.id, payload, {
          id: req.authUser?.id ?? 'user_admin',
          displayName: req.authUser?.displayName ?? 'League Commissioner',
        });

        if (result.completedNow) {
          try {
            writeAutomaticBackup(db, `auction_${req.params.id}_completed`);
          } catch (bkErr) {
            console.warn('Auto-backup after auction completion skipped:', bkErr);
          }
        }

        broadcastLeagueEvent({
          type: 'auction:tx',
          tournamentId: req.params.id,
          message: result.auditSummary ?? `Live auction action: ${payload.type}`,
        });

        res.json({
          session: result.session,
          snapshot: getLeagueSnapshot(db),
        });
      } catch (err: any) {
        if (err instanceof OptimisticConcurrencyError) {
          const latest = getOrInitLiveAuctionSession(db, req.params.id);
          res.status(409).json({
            error: err.message,
            currentVersion: latest.version,
            session: latest,
          });
          return;
        }
        res.status(400).json({ error: err?.message ?? 'Live auction action rejected.' });
      }
    }
  );

  // 10. Admin-Only Database Backup, Recovery, Integrity Checks & Migrations
  app.get('/api/admin/db/integrity', requireAdminMiddleware, (_req, res) => {
    try {
      const report = runDatabaseIntegrityCheck(db);
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? 'Integrity check failed.' });
    }
  });

  app.get('/api/admin/db/backups', requireAdminMiddleware, (_req, res) => {
    try {
      res.json({ backups: listDiskBackups() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? 'Failed to list automatic backups.' });
    }
  });

  app.get('/api/admin/db/backup', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    try {
      const bundle = createDatabaseBackupBundle(
        db,
        req.authUser?.displayName ?? 'Administrator'
      );
      try {
        writeAutomaticBackup(db, 'manual_export');
      } catch (bkErr) {
        console.warn('Auto-backup snapshot during manual export skipped:', bkErr);
      }
      withTransaction(db, () => {
        writeAudit(
          db,
          req,
          'DATABASE_BACKUP_EXPORTED',
          'database',
          'sqlite',
          `Exported verified SQLite backup (schema v${bundle.schemaVersion}, sha256=${bundle.sha256.slice(0, 12)})`
        );
      });
      res.json(bundle);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? 'Failed to export database backup.' });
    }
  });

  app.post('/api/admin/db/restore', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    try {
      try {
        writeAutomaticBackup(db, 'pre_restore_checkpoint');
      } catch (bkErr) {
        console.warn('Pre-restore auto-backup skipped:', bkErr);
      }
      const report = restoreDatabaseBackupBundle(db, req.body, {
        id: req.authUser?.id ?? 'user_admin',
        displayName: req.authUser?.displayName ?? 'League Commissioner',
      });
      broadcastLeagueEvent({
        type: 'league:updated',
        message: 'Database restored from verified admin backup',
      });
      res.json({ report, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Database restore rejected.' });
    }
  });

  app.post('/api/admin/db/restore-file', requireAdminMiddleware, (req: AuthenticatedRequest, res) => {
    try {
      const { filename } = req.body ?? {};
      if (typeof filename !== 'string' || !filename.trim()) {
        res.status(400).json({ error: 'Backup filename is required.' });
        return;
      }
      try {
        writeAutomaticBackup(db, 'pre_restore_checkpoint');
      } catch (bkErr) {
        console.warn('Pre-restore auto-backup skipped:', bkErr);
      }
      const bundle = readDiskBackupBundle(filename.trim());
      const report = restoreDatabaseBackupBundle(db, bundle, {
        id: req.authUser?.id ?? 'user_admin',
        displayName: req.authUser?.displayName ?? 'League Commissioner',
      });
      broadcastLeagueEvent({
        type: 'league:updated',
        message: `Database restored from disk backup ${filename}`,
      });
      res.json({ report, snapshot: getLeagueSnapshot(db) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? 'Failed to restore disk backup.' });
    }
  });

  return app;
}
