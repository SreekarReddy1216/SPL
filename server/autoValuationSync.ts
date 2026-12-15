import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getLeagueSnapshot } from './db';
import {
  calculatePostMatchValuationProposals,
  resolveTournamentValuationAnchors,
  VALUATION_FORMULA_VERSION,
} from './valuationEngine';

function makeValId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Automatically computes and immediately publishes updated 4-factor relative BGMI player
 * market valuations (`Anchor * 2^((Score - TournamentMedian) / 100)`) across ALL eligible
 * players in the active tournament whenever a completed match is saved or corrected.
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
    triggerEvent?: string;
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
  const triggerEvent =
    params.triggerEvent ?? (params.sourceType === 'AUTO_RECALC' ? `RECALC:${targetMatchId}` : targetMatchId);

  // Immutable valuation anchor per player in this tournament (winning bid for drafted, base for captains)
  const anchorPriceByPlayer = resolveTournamentValuationAnchors({
    players: snap.players,
    tournamentId: params.tournamentId,
    rosters: snap.rosters,
    auctionLots: snap.auctionLots,
  });

  // Track each player's latest active APPROVED auto-valuation row in this tournament
  const activeEntryByPlayer = new Map<
    string,
    {
      id: string;
      match_id: string | null;
      old_base_price_inr: number;
      final_base_price_inr: number | null;
      performance_index: number;
      source_type: string;
      breakdown_json: string;
    }
  >();

  const latestActiveRows = db
    .prepare(
      `SELECT id, player_id, match_id, old_base_price_inr, final_base_price_inr, performance_index, source_type, breakdown_json
       FROM player_valuation_history
       WHERE tournament_id = ? AND status = 'APPROVED'
       ORDER BY created_at DESC`
    )
    .all(params.tournamentId) as any[];

  for (const row of latestActiveRows) {
    if (!activeEntryByPlayer.has(row.player_id)) {
      activeEntryByPlayer.set(row.player_id, row);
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
      rosters: snap.rosters,
      auctionLots: snap.auctionLots,
      triggerEvent,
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

  // Recalculate EVERY eligible player across the tournament when pool median or performance changes
  for (const prop of proposals) {
    const activePrev = activeEntryByPlayer.get(prop.playerId);
    if (activePrev) {
      let prevParsed: any = {};
      try {
        prevParsed = JSON.parse(activePrev.breakdown_json || '{}');
      } catch {
        prevParsed = {};
      }
      const sameAnchor = activePrev.old_base_price_inr === prop.oldBasePriceInr;
      const samePrice = activePrev.final_base_price_inr === prop.suggestedBasePriceInr;
      const sameScore =
        Math.abs((prevParsed.performanceScore ?? prop.performanceScore - 999) - prop.performanceScore) < 0.05;
      const sameMedian =
        Math.abs((prevParsed.tournamentMedianScore ?? -1) - prop.tournamentMedianScore) < 0.05;
      const sameFormula = prevParsed.formulaVersion === VALUATION_FORMULA_VERSION;

      if (sameAnchor && samePrice && sameScore && sameMedian && sameFormula) {
        unchangedCount++;
        continue;
      }

      if (activePrev.source_type === 'AUTO_RECALC' || activePrev.source_type === 'AUTO_MATCH') {
        supersedeStmt.run(activePrev.id);
        supersededCount++;
      }
    }

    clearLegacyPendingStmt.run(params.tournamentId, prop.playerId);

    const effectiveReason =
      activePrev && params.sourceType === 'AUTO_MATCH'
        ? `Match recalculation (${VALUATION_FORMULA_VERSION}) • ${prop.reason}`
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
      `Auto-published ${VALUATION_FORMULA_VERSION} market valuations for ${updatedCount} player(s) (${supersededCount} superseded, ${unchangedCount} unchanged)`,
      `${params.sourceType} triggered by ${triggerEvent}`,
      now
    );
  }

  return { updatedCount, supersededCount, unchangedCount };
}
