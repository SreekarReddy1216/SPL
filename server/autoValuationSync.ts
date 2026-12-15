import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getLeagueSnapshot } from './db';
import { calculatePostMatchValuationProposals } from './valuationEngine';

function makeValId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Automatically computes and immediately publishes updated 4-factor BGMI player performance
 * scores and market valuations from completed, published matches in a tournament.
 *
 * Reliability guarantees:
 * - Zero approval queue: updates players.current_base_price_inr immediately.
 * - Never overwrites historical auction purchase prices or deletes prior valuation rows.
 * - Uses ONLY verified eliminations, prior performance/tournament records, Match MVPs,
 *   and (once officially declared) Overall Tournament MVP.
 * - Anchor-safe & idempotent on match edits or repeated recalculations.
 */
export function syncAutoPublishedValuations(
  db: DatabaseSync,
  params: {
    tournamentId: string;
    matchId: string | null;
    sourceType: 'AUTO_MATCH' | 'AUTO_RECALC';
    actorUserId: string;
    actorName: string;
    now?: string;
  }
): { updatedCount: number; supersededCount: number; unchangedCount: number } {
  const now = params.now ?? new Date().toISOString();
  const snap = getLeagueSnapshot(db, true);
  const currentTournament =
    snap.tournaments.find((t) => t.id === params.tournamentId) ?? null;
  const completed = snap.matches.filter(
    (m) => m.tournamentId === params.tournamentId && m.status === 'COMPLETED' && m.published
  );

  if (completed.length === 0) {
    return { updatedCount: 0, supersededCount: 0, unchangedCount: 0 };
  }

  const targetMatchId = params.matchId ?? completed[completed.length - 1].id;
  const targetMatch = completed.find((m) => m.id === targetMatchId);

  // If recalculating a match-triggered update, identify affected players strictly via eliminations/MVPs
  const affectedSet =
    targetMatch && params.sourceType === 'AUTO_MATCH'
      ? new Set([
          ...targetMatch.performances
            .filter((p) => p.eliminations !== null)
            .map((p) => p.playerId),
          ...targetMatch.mvpPlayerIds,
        ])
      : null;

  // Build anchor prices so repeated match saves / rule tweaks / Overall MVP toggles never double-compound
  const anchorPriceByPlayer: Record<string, number> = {};
  const activeEntryForMatchByPlayer = new Map<
    string,
    {
      id: string;
      old_base_price_inr: number;
      final_base_price_inr: number | null;
      performance_index: number;
      source_type: string;
    }
  >();

  if (params.sourceType === 'AUTO_MATCH') {
    const existingMatchRows = db
      .prepare(
        `SELECT id, player_id, old_base_price_inr, final_base_price_inr, performance_index, source_type
         FROM player_valuation_history
         WHERE tournament_id = ? AND match_id = ? AND status = 'APPROVED'
         ORDER BY created_at DESC`
      )
      .all(params.tournamentId, targetMatchId) as any[];

    for (const row of existingMatchRows) {
      if (!activeEntryForMatchByPlayer.has(row.player_id)) {
        activeEntryForMatchByPlayer.set(row.player_id, row);
        if (row.source_type === 'AUTO_MATCH') {
          anchorPriceByPlayer[row.player_id] = row.old_base_price_inr;
        }
      }
    }
  } else {
    // For AUTO_RECALC (e.g., Overall Tournament MVP declared or rule recalculation), anchor from latest non-superseded baseline
    const latestActiveRows = db
      .prepare(
        `SELECT id, player_id, old_base_price_inr, final_base_price_inr, performance_index, source_type
         FROM player_valuation_history
         WHERE tournament_id = ? AND status = 'APPROVED'
         ORDER BY created_at DESC`
      )
      .all(params.tournamentId) as any[];

    for (const row of latestActiveRows) {
      if (!activeEntryForMatchByPlayer.has(row.player_id)) {
        activeEntryForMatchByPlayer.set(row.player_id, row);
        // Reuse pre-adjustment old_base_price_inr when overriding an earlier AUTO_RECALC or AUTO_MATCH baseline (unless preceded by MANUAL_OVERRIDE)
        if (row.source_type === 'AUTO_RECALC' || row.source_type === 'AUTO_MATCH') {
          anchorPriceByPlayer[row.player_id] = row.old_base_price_inr;
        }
      }
    }
  }

  const proposals = calculatePostMatchValuationProposals(
    snap.players,
    completed,
    snap.rules,
    anchorPriceByPlayer,
    {
      currentTournament,
      allTournaments: snap.tournaments,
      allCompletedMatches: snap.matches,
    }
  );

  const insVal = db.prepare(
    `INSERT INTO player_valuation_history (
       id, player_id, tournament_id, match_id, old_base_price_inr, suggested_base_price_inr,
       final_base_price_inr, change_pct, performance_index, trend_direction, source_type,
       breakdown_json, status, reason, reviewed_by, created_at, reviewed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, 'Automated Valuation Engine', ?, ?)`
  );
  const supersedeStmt = db.prepare(
    `UPDATE player_valuation_history SET status = 'SUPERSEDED' WHERE id = ?`
  );
  const clearLegacyPendingStmt = db.prepare(
    `UPDATE player_valuation_history SET status = 'SUPERSEDED' WHERE tournament_id = ? AND player_id = ? AND status IN ('PENDING', 'HOLD')`
  );
  const updatePlayerPriceStmt = db.prepare(
    `UPDATE players SET current_base_price_inr = ?, updated_at = ? WHERE id = ?`
  );

  let updatedCount = 0;
  let supersededCount = 0;
  let unchangedCount = 0;

  for (const prop of proposals) {
    if (affectedSet && !affectedSet.has(prop.playerId)) {
      continue;
    }

    const activePrev = activeEntryForMatchByPlayer.get(prop.playerId);
    if (activePrev) {
      const samePrice = activePrev.final_base_price_inr === prop.suggestedBasePriceInr;
      const sameIdx = Math.abs(activePrev.performance_index - prop.performanceIndex) < 0.001;
      if (samePrice && sameIdx) {
        unchangedCount++;
        continue;
      }
      // Preserve historical record immutably by marking old active entry SUPERSEDED before inserting replacement
      if (
        params.sourceType === 'AUTO_MATCH' ||
        activePrev.source_type === 'AUTO_RECALC' ||
        activePrev.source_type === 'AUTO_MATCH'
      ) {
        supersedeStmt.run(activePrev.id);
        supersededCount++;
      }
    }

    clearLegacyPendingStmt.run(params.tournamentId, prop.playerId);

    const effectiveReason =
      activePrev && params.sourceType === 'AUTO_MATCH'
        ? `Match correction recalculation • ${prop.reason}`
        : prop.reason;

    insVal.run(
      makeValId('val_auto'),
      prop.playerId,
      params.tournamentId,
      targetMatchId,
      prop.oldBasePriceInr,
      prop.suggestedBasePriceInr,
      prop.suggestedBasePriceInr,
      prop.changePct,
      prop.performanceIndex,
      prop.trendDirection,
      params.sourceType,
      JSON.stringify(prop.breakdown),
      effectiveReason,
      now,
      now
    );

    updatePlayerPriceStmt.run(prop.suggestedBasePriceInr, now, prop.playerId);
    updatedCount++;
  }

  if (updatedCount > 0 || supersededCount > 0) {
    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
       VALUES (?, ?, ?, 'VALUATION_AUTO_PUBLISHED', 'tournament', ?, ?, ?, NULL, NULL, ?)`
    ).run(
      makeValId('audit'),
      params.actorUserId,
      params.actorName,
      params.tournamentId,
      `Auto-published 4-factor market valuations for ${updatedCount} player(s) (${supersededCount} superseded, ${unchangedCount} unchanged)`,
      `${params.sourceType} triggered by ${targetMatchId}`,
      now
    );
  }

  return { updatedCount, supersededCount, unchangedCount };
}
