import type { DatabaseSync } from 'node:sqlite';
import {
  SEASON_2_FORMULA_VERSION,
  SEASON_2_MAX_DRAFTED_PER_TEAM,
  SEASON_2_PURSE_PER_TEAM_INR,
  computeSeason2EconomyConversion,
} from '../src/engine/season2Economy';
import { computeNormalizedMatchRatings } from './valuationEngine';
import { syncAutoPublishedValuations } from './autoValuationSync';

export interface IgnMatchCandidate {
  id: string;
  name: string;
  ign: string;
}

export interface IgnResolutionResult {
  matched: boolean;
  inputIgn: string;
  playerId: string | null;
  playerName: string | null;
  canonicalIgn: string | null;
  matchType: 'exact' | 'case_insensitive' | 'verified_alias' | 'verified_name' | 'unmatched';
}

export interface ImportedScreenshotPlayerRow {
  inputIgn: string;
  eliminations: number | null;
  assists: number | null;
  survivalTimeSeconds?: number | null;
  timesEliminated?: number | null;
  damageDealt: number | null;
  damageTaken?: number | null;
}

export interface DeduplicatedImportRows<T extends ImportedScreenshotPlayerRow> {
  rows: T[];
  duplicateIgnsIgnored: string[];
}

/**
 * Deduplicates overlapping screenshot rows (e.g., players appearing across two
 * scoreboard screenshots with identical statistics) using case-insensitive IGN keys.
 * Throws if the same IGN appears with conflicting statistics to prevent silent corruption.
 */
export function deduplicateScreenshotRows<T extends ImportedScreenshotPlayerRow>(
  rows: readonly T[]
): DeduplicatedImportRows<T> {
  const byKey = new Map<string, T>();
  const duplicateIgnsIgnored: string[] = [];

  for (const row of rows) {
    const key = normalizeIgnKey(row.inputIgn);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, row);
      continue;
    }
    const identical =
      prev.eliminations === row.eliminations &&
      (prev.assists ?? null) === (row.assists ?? null) &&
      (prev.survivalTimeSeconds ?? null) === (row.survivalTimeSeconds ?? null) &&
      (prev.timesEliminated ?? null) === (row.timesEliminated ?? null) &&
      (prev.damageDealt ?? null) === (row.damageDealt ?? null) &&
      (prev.damageTaken ?? null) === (row.damageTaken ?? null);
    if (!identical) {
      throw new Error(`Conflicting duplicate screenshot stats detected for IGN "${row.inputIgn}".`);
    }
    duplicateIgnsIgnored.push(row.inputIgn);
  }

  return {
    rows: Array.from(byKey.values()),
    duplicateIgnsIgnored,
  };
}

/**
 * Verified Season 1 IGN aliases documented across official tournament sheets and
 * BGMI condensed-font scoreboard OCR transcriptions. Never guesses across unrelated players.
 */
export const VERIFIED_SEASON1_IGN_ALIASES: Record<string, string> = {
  ogxvansh: 'player_vansh', // Legacy Season 1 spelling / Season 2 IGN for Vansh ('OGxVanSH')
  'og vansh': 'player_vansh', // Legacy Season 1 spelling for Vansh
  taxunbid: 'player_arpit', // BGMI scoreboard font OCR variant of Arpit's 'TAxUNB10'
  taxunb10: 'player_arpit',
  'shadryx playz': 'player_sreekar', // Season 1 IGN for Sreekar (Season 2: 'TAxDusTieFTR')
  taxdustieftr: 'player_sreekar',
  'daddy prashu': 'player_prashanth', // Season 1 IGN for Prashanth (Season 2: 'TAxKanna3351t')
  taxkanna3351t: 'player_prashanth',
};

export function normalizeIgnKey(ign: string): string {
  return String(ign ?? '').trim().toLowerCase();
}

export function resolvePlayerByIgn(
  players: IgnMatchCandidate[],
  rawIgn: string
): IgnResolutionResult {
  const cleaned = String(rawIgn ?? '').trim();
  const key = normalizeIgnKey(cleaned);

  // 1. Exact IGN match (trimmed)
  const exact = players.find((p) => p.ign.trim() === cleaned);
  if (exact) {
    return {
      matched: true,
      inputIgn: rawIgn,
      playerId: exact.id,
      playerName: exact.name,
      canonicalIgn: exact.ign,
      matchType: 'exact',
    };
  }

  // 2. Case-insensitive exact IGN match
  const ci = players.find((p) => normalizeIgnKey(p.ign) === key);
  if (ci) {
    return {
      matched: true,
      inputIgn: rawIgn,
      playerId: ci.id,
      playerName: ci.name,
      canonicalIgn: ci.ign,
      matchType: 'case_insensitive',
    };
  }

  // 3. Explicitly verified tournament IGN alias
  const aliasTargetId = VERIFIED_SEASON1_IGN_ALIASES[key];
  if (aliasTargetId) {
    const aliasPlayer = players.find((p) => p.id === aliasTargetId);
    if (aliasPlayer) {
      return {
        matched: true,
        inputIgn: rawIgn,
        playerId: aliasPlayer.id,
        playerName: aliasPlayer.name,
        canonicalIgn: aliasPlayer.ign,
        matchType: 'verified_alias',
      };
    }
  }

  return {
    matched: false,
    inputIgn: rawIgn,
    playerId: null,
    playerName: null,
    canonicalIgn: null,
    matchType: 'unmatched',
  };
}

/**
 * Resolves either screenshot BGMI IGN or organizer-supplied verified player name
 * (used when screenshot rows are supplemented by organizer name-based tallies).
 */
export function resolvePlayerByIgnOrName(
  players: IgnMatchCandidate[],
  rawIdentifier: string
): IgnResolutionResult {
  const byIgn = resolvePlayerByIgn(players, rawIdentifier);
  if (byIgn.matched) return byIgn;

  const key = normalizeIgnKey(rawIdentifier);
  const byName = players.find((p) => normalizeIgnKey(p.name) === key);
  if (byName) {
    return {
      matched: true,
      inputIgn: rawIdentifier,
      playerId: byName.id,
      playerName: byName.name,
      canonicalIgn: byName.ign,
      matchType: 'verified_name',
    };
  }

  return byIgn;
}

export const SEASON1_MATCH3_NOTES =
  'Team Ace won Match 3 (Rank 1: Team Ace — 10 wins; Rank 2: INTREPID ESPORTS — 9 wins), taking a 2–1 series lead. Official Match MVP: Sreekar (Shadryx Playz) — 20 eliminations.';

export const SEASON1_MATCH3_SCREENSHOT_ROWS: readonly ImportedScreenshotPlayerRow[] = [
  { inputIgn: 'OGxVanSH', eliminations: 16, assists: 15, survivalTimeSeconds: 2050, damageDealt: 3795 },
  { inputIgn: 'Daddy Prashu', eliminations: 2, assists: 9, survivalTimeSeconds: 1914, damageDealt: 677 },
  { inputIgn: 'Shadryx Playz', eliminations: 20, assists: 4, survivalTimeSeconds: 1777, damageDealt: 2509 },
  { inputIgn: 'TAxUNBID', eliminations: 4, assists: 10, survivalTimeSeconds: 1928, damageDealt: 1962 },
  { inputIgn: 'TAxKabooM', eliminations: 13, assists: 12, survivalTimeSeconds: 1988, damageDealt: 2914 },
  { inputIgn: 'TAxAjuu', eliminations: 8, assists: 14, survivalTimeSeconds: 1980, damageDealt: 2333 },
  { inputIgn: 'Daddy Manish', eliminations: 7, assists: 9, survivalTimeSeconds: 1677, damageDealt: 2015 },
  { inputIgn: 'TAxAnKuR', eliminations: 12, assists: 11, survivalTimeSeconds: 1894, damageDealt: 2832 },
  { inputIgn: 'CoolHarshOP', eliminations: 12, assists: 9, survivalTimeSeconds: 1755, damageDealt: 2927 },
  { inputIgn: 'TAxDeepxMETA', eliminations: 9, assists: 9, survivalTimeSeconds: 1912, damageDealt: 1865 },
] as const;

export interface Match3ImportSummary {
  applied: boolean;
  matchedCount: number;
  unmatchedIgns: string[];
  resolutions: IgnResolutionResult[];
  valuationsUpdated: number;
}

/**
 * Resolves all 10 Match 3 BGMI screenshot entries via exact/alias IGN matching
 * without duplicating players or inventing unavailable stats/MVPs, records Match 3
 * as COMPLETED (Team Ace victory, 2–1 series lead), and recalculates 4-factor
 * relative market valuations.
 */
export function applySeason1Match3Result(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    triggerEvent?: string;
    syncValuations?: boolean;
  }
): Match3ImportSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Match 3 Official Result Import (v10)';
  const triggerEvent = options?.triggerEvent ?? 'MATCH_3_COMPLETED';

  const matchRow = db
    .prepare(`SELECT id, tournament_id, status FROM matches WHERE id = 'match_s1_3' AND tournament_id = 'tour_spl_s1'`)
    .get() as { id: string; tournament_id: string; status: string } | undefined;

  if (!matchRow) {
    return {
      applied: false,
      matchedCount: 0,
      unmatchedIgns: [],
      resolutions: [],
      valuationsUpdated: 0,
    };
  }

  const dbPlayers = db
    .prepare(
      `SELECT p.id, p.name, p.ign, r.team_id
       FROM players p
       JOIN tournament_rosters r ON r.player_id = p.id
       WHERE r.tournament_id = 'tour_spl_s1'`
    )
    .all() as Array<{ id: string; name: string; ign: string; team_id: string }>;

  const teamByPlayerId = new Map(dbPlayers.map((p) => [p.id, p.team_id]));
  const seenPlayerIds = new Set<string>();
  const resolutions: IgnResolutionResult[] = [];
  const unmatchedIgns: string[] = [];

  for (const row of SEASON1_MATCH3_SCREENSHOT_ROWS) {
    const res = resolvePlayerByIgn(dbPlayers, row.inputIgn);
    resolutions.push(res);
    if (!res.matched || !res.playerId) {
      unmatchedIgns.push(row.inputIgn);
      continue;
    }
    if (seenPlayerIds.has(res.playerId)) {
      throw new Error(`Duplicate IGN mapping resolved for player ${res.playerId} (${row.inputIgn}).`);
    }
    seenPlayerIds.add(res.playerId);
  }

  if (unmatchedIgns.length > 0) {
    throw new Error(`Unmatched Match 3 BGMI IGNs: ${unmatchedIgns.join(', ')}. Aborting import.`);
  }

  // Update match_s1_3 to COMPLETED with Team Ace as official winner (no Match 3 MVP invented)
  db.prepare(
    `UPDATE matches
     SET status = 'COMPLETED',
         published = 1,
         winner_team_id = 'ace',
         scheduled_at = 'Rescheduled • Day 2',
         notes = ?
     WHERE id = 'match_s1_3' AND tournament_id = 'tour_spl_s1'`
  ).run(SEASON1_MATCH3_NOTES);

  // Idempotent replace for match_s1_3 only (never modifies Match 1 or Match 2)
  db.prepare(`DELETE FROM match_player_performances WHERE match_id = 'match_s1_3'`).run();
  db.prepare(`DELETE FROM mvp_awards WHERE match_id = 'match_s1_3'`).run();
  db.prepare(
    `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at)
     VALUES ('mvp_s1_3_sreekar', 'match_s1_3', 'tour_spl_s1', 'player_sreekar', ?)`
  ).run(now);

  const perfInputs = SEASON1_MATCH3_SCREENSHOT_ROWS.map((row, idx) => {
    const res = resolutions[idx];
    const playerId = res.playerId!;
    const teamId = teamByPlayerId.get(playerId)!;
    return {
      playerId,
      teamId,
      eliminations: row.eliminations,
      damageDealt: row.damageDealt,
      damageTaken: null,
      timesEliminated: null,
      assists: row.assists ?? null,
      survivalTimeSeconds: row.survivalTimeSeconds ?? null,
      placementContribution: null,
    };
  });

  const ratings = computeNormalizedMatchRatings(perfInputs, 'ace', 'COMPLETED', true);
  const insPerf = db.prepare(
    `INSERT INTO match_player_performances (
      id, match_id, tournament_id, player_id, team_id,
      eliminations, damage_dealt, damage_taken, times_eliminated,
      assists, survival_time_seconds, placement_contribution,
      match_rating, rating_status, recorded_at
    ) VALUES (?, 'match_s1_3', 'tour_spl_s1', ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?, ?)`
  );

  for (const row of perfInputs) {
    const ratingObj = ratings[row.playerId] ?? { score: null, status: 'PENDING' };
    const perfId = `perf_m3_${row.playerId.replace(/^player_/, '')}`;
    insPerf.run(
      perfId,
      row.playerId,
      row.teamId,
      row.eliminations,
      row.damageDealt,
      row.assists,
      row.survivalTimeSeconds,
      ratingObj.score,
      ratingObj.status,
      now
    );
  }

  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: 'tour_spl_s1',
      matchId: 'match_s1_3',
      sourceType: 'AUTO_MATCH',
      actorUserId,
      actorName,
      now,
      triggerEvent,
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  const aliasNotes = resolutions
    .filter((r) => r.matchType === 'verified_alias')
    .map((r) => `${r.inputIgn} -> ${r.canonicalIgn} (${r.playerId})`)
    .join('; ');

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'MATCH_3_RESULT_RECORDED', 'match', 'match_s1_3', ?, ?, NULL, ?, ?)`
  ).run(
    `audit_m3_${Date.now().toString(36)}`,
    actorUserId,
    actorName,
    `Recorded Season 1 Match 3 as COMPLETED (Team Ace victory, 2–1 series lead; 10 player records imported).`,
    aliasNotes ? `Verified IGN aliases resolved: ${aliasNotes}. Unavailable fields (damageTaken, timesEliminated, Match 3 MVP) kept NULL.` : 'Exact IGN import.',
    JSON.stringify({
      winnerTeamId: 'ace',
      seriesScore: { ace: 2, intrepid: 1 },
      teamTotals: { aceElims: 55, intrepidElims: 48, aceDamage: 11857, intrepidDamage: 11972 },
      unmatchedIgns: [],
    }),
    now
  );

  return {
    applied: true,
    matchedCount: resolutions.length,
    unmatchedIgns: [],
    resolutions,
    valuationsUpdated,
  };
}

export const SEASON1_MATCH4_NOTES =
  'Team Ace won Match 4 (Screenshot lobby slots: Rank 1 Team 2 — 10 wins [Team Ace]; Rank 2 Team 1 — 9 wins [INTREPID ESPORTS]), taking a 3–1 series lead. Official Match MVP: Sreekar (Shadryx Playz) — 15 eliminations.';

export const SEASON1_MATCH4_SCREENSHOT_ROWS: readonly ImportedScreenshotPlayerRow[] = [
  { inputIgn: 'OGxVanSH', eliminations: 14, assists: 5, timesEliminated: 8, damageDealt: 4111, damageTaken: 2983 },
  { inputIgn: 'Daddy Prashu', eliminations: 7, assists: 10, timesEliminated: 7, damageDealt: 2016, damageTaken: 2107 },
  { inputIgn: 'Shadryx Playz', eliminations: 15, assists: 6, timesEliminated: 9, damageDealt: 3553, damageTaken: 2941 },
  { inputIgn: 'TAxUNBID', eliminations: 3, assists: 14, timesEliminated: 7, damageDealt: 2348, damageTaken: 1799 },
  { inputIgn: 'TAxKabooM', eliminations: 3, assists: 11, timesEliminated: 12, damageDealt: 1544, damageTaken: 3636 },
  { inputIgn: 'TAxAjuu', eliminations: 6, assists: 8, timesEliminated: 7, damageDealt: 1365, damageTaken: 2518 },
  { inputIgn: 'TAxAnKuR', eliminations: 11, assists: 15, timesEliminated: 7, damageDealt: 4154, damageTaken: 1777 },
  { inputIgn: 'Daddy Manish', eliminations: 7, assists: 9, timesEliminated: 11, damageDealt: 1997, damageTaken: 3304 },
  { inputIgn: 'CoolHarshOP', eliminations: 9, assists: 11, timesEliminated: 9, damageDealt: 3641, damageTaken: 3436 },
  { inputIgn: 'TAxDeepxMETA', eliminations: 10, assists: 10, timesEliminated: 8, damageDealt: 2299, damageTaken: 2544 },
] as const;

export interface Match4ImportSummary extends Match3ImportSummary {
  duplicateIgnsIgnored: string[];
}

/**
 * Resolves all Match 4 BGMI screenshot entries via exact/alias IGN matching against
 * existing Season 1 rosters (never guessing teams from screenshot Room Slot 1/2 labels),
 * deduplicates overlapping rows, records Match 4 as COMPLETED (Team Ace victory, 3–1 series lead),
 * preserves unavailable fields (survivalTimeSeconds = NULL, no Match 4 MVP), and recalculates
 * 4-factor relative market valuations excluding damage/assists/deaths.
 */
export function applySeason1Match4Result(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    triggerEvent?: string;
    syncValuations?: boolean;
    inputRows?: readonly ImportedScreenshotPlayerRow[];
  }
): Match4ImportSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Match 4 Official Result Import (v11)';
  const triggerEvent = options?.triggerEvent ?? 'MATCH_4_COMPLETED';

  const matchRow = db
    .prepare(`SELECT id, tournament_id, status FROM matches WHERE id = 'match_s1_4' AND tournament_id = 'tour_spl_s1'`)
    .get() as { id: string; tournament_id: string; status: string } | undefined;

  if (!matchRow) {
    return {
      applied: false,
      matchedCount: 0,
      unmatchedIgns: [],
      resolutions: [],
      valuationsUpdated: 0,
      duplicateIgnsIgnored: [],
    };
  }

  const { rows: uniqueRows, duplicateIgnsIgnored } = deduplicateScreenshotRows(
    options?.inputRows ?? SEASON1_MATCH4_SCREENSHOT_ROWS
  );

  const dbPlayers = db
    .prepare(
      `SELECT p.id, p.name, p.ign, r.team_id
       FROM players p
       JOIN tournament_rosters r ON r.player_id = p.id
       WHERE r.tournament_id = 'tour_spl_s1'`
    )
    .all() as Array<{ id: string; name: string; ign: string; team_id: string }>;

  const teamByPlayerId = new Map(dbPlayers.map((p) => [p.id, p.team_id]));
  const seenPlayerIds = new Set<string>();
  const resolutions: IgnResolutionResult[] = [];
  const unmatchedIgns: string[] = [];

  for (const row of uniqueRows) {
    const res = resolvePlayerByIgn(dbPlayers, row.inputIgn);
    resolutions.push(res);
    if (!res.matched || !res.playerId) {
      unmatchedIgns.push(row.inputIgn);
      continue;
    }
    if (seenPlayerIds.has(res.playerId)) {
      throw new Error(`Duplicate IGN mapping resolved for player ${res.playerId} (${row.inputIgn}).`);
    }
    seenPlayerIds.add(res.playerId);
  }

  if (unmatchedIgns.length > 0) {
    throw new Error(`Unmatched Match 4 BGMI IGNs: ${unmatchedIgns.join(', ')}. Aborting import.`);
  }

  // Update match_s1_4 to COMPLETED with Team Ace as verified winner (no Match 4 MVP invented)
  db.prepare(
    `UPDATE matches
     SET status = 'COMPLETED',
         published = 1,
         winner_team_id = 'ace',
         scheduled_at = 'Day 2 • Match 4',
         notes = ?
     WHERE id = 'match_s1_4' AND tournament_id = 'tour_spl_s1'`
  ).run(SEASON1_MATCH4_NOTES);

  // Idempotent replace for match_s1_4 only (preserves Match 1, Match 2, and Match 3)
  db.prepare(`DELETE FROM match_player_performances WHERE match_id = 'match_s1_4'`).run();
  db.prepare(`DELETE FROM mvp_awards WHERE match_id = 'match_s1_4'`).run();
  db.prepare(
    `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at)
     VALUES ('mvp_s1_4_sreekar', 'match_s1_4', 'tour_spl_s1', 'player_sreekar', ?)`
  ).run(now);

  const perfInputs = uniqueRows.map((row, idx) => {
    const res = resolutions[idx];
    const playerId = res.playerId!;
    const teamId = teamByPlayerId.get(playerId)!;
    return {
      playerId,
      teamId,
      eliminations: row.eliminations,
      damageDealt: row.damageDealt,
      damageTaken: row.damageTaken ?? null,
      timesEliminated: row.timesEliminated ?? null,
      assists: row.assists,
      survivalTimeSeconds: row.survivalTimeSeconds ?? null,
      placementContribution: null,
    };
  });

  const ratings = computeNormalizedMatchRatings(perfInputs, 'ace', 'COMPLETED', true);
  const insPerf = db.prepare(
    `INSERT INTO match_player_performances (
      id, match_id, tournament_id, player_id, team_id,
      eliminations, damage_dealt, damage_taken, times_eliminated,
      assists, survival_time_seconds, placement_contribution,
      match_rating, rating_status, recorded_at
    ) VALUES (?, 'match_s1_4', 'tour_spl_s1', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`
  );

  for (const row of perfInputs) {
    const ratingObj = ratings[row.playerId] ?? { score: null, status: 'PENDING' };
    const perfId = `perf_m4_${row.playerId.replace(/^player_/, '')}`;
    insPerf.run(
      perfId,
      row.playerId,
      row.teamId,
      row.eliminations,
      row.damageDealt,
      row.damageTaken,
      row.timesEliminated,
      row.assists,
      ratingObj.score,
      ratingObj.status,
      now
    );
  }

  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: 'tour_spl_s1',
      matchId: 'match_s1_4',
      sourceType: 'AUTO_MATCH',
      actorUserId,
      actorName,
      now,
      triggerEvent,
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  const aliasNotes = resolutions
    .filter((r) => r.matchType === 'verified_alias')
    .map((r) => `${r.inputIgn} -> ${r.canonicalIgn} (${r.playerId})`)
    .join('; ');

  const aceElims = perfInputs.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.eliminations ?? 0), 0);
  const intElims = perfInputs.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.eliminations ?? 0), 0);
  const aceDmg = perfInputs.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.damageDealt ?? 0), 0);
  const intDmg = perfInputs.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.damageDealt ?? 0), 0);

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'MATCH_4_RESULT_RECORDED', 'match', 'match_s1_4', ?, ?, NULL, ?, ?)`
  ).run(
    `audit_m4_${Date.now().toString(36)}`,
    actorUserId,
    actorName,
    `Recorded Season 1 Match 4 as COMPLETED (Team Ace victory, 3–1 series lead; 10 player records imported).`,
    `${aliasNotes ? `Verified IGN aliases resolved: ${aliasNotes}. ` : ''}Screenshot Rank 1 Team 2 (10 wins) mapped to Team Ace; Rank 2 Team 1 (9 wins) mapped to INTREPID ESPORTS via roster verification. Unavailable fields (survivalTimeSeconds, Match 4 MVP) kept NULL.`,
    JSON.stringify({
      winnerTeamId: 'ace',
      seriesScore: { ace: 3, intrepid: 1 },
      teamTotals: { aceElims, intElims, aceDamage: aceDmg, intDamage: intDmg },
      duplicateIgnsIgnored,
      unmatchedIgns: [],
    }),
    now
  );

  return {
    applied: true,
    matchedCount: resolutions.length,
    unmatchedIgns: [],
    resolutions,
    valuationsUpdated,
    duplicateIgnsIgnored,
  };
}

/**
 * Records Sreekar's official Match 3 and Match 4 MVP awards (bringing Sreekar to 3 Season 1 MVPs: M1, M3, M4;
 * preserving Harsh's Match 2 MVP) and recalculates 4-factor relative market valuations.
 */
export function applySreekarMatch3And4Mvps(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
  }
): { updatedValuations: number } {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 1 MVP Correction (v12)';

  const m3Exists = db.prepare(`SELECT id FROM matches WHERE id = 'match_s1_3'`).get();
  const m4Exists = db.prepare(`SELECT id FROM matches WHERE id = 'match_s1_4'`).get();
  if (!m3Exists || !m4Exists) {
    return { updatedValuations: 0 };
  }

  db.prepare(`UPDATE matches SET notes = ? WHERE id = 'match_s1_3'`).run(SEASON1_MATCH3_NOTES);
  db.prepare(`UPDATE matches SET notes = ? WHERE id = 'match_s1_4'`).run(SEASON1_MATCH4_NOTES);

  db.prepare(`DELETE FROM mvp_awards WHERE match_id IN ('match_s1_3', 'match_s1_4')`).run();
  const insMvp = db.prepare(
    `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at) VALUES (?, ?, 'tour_spl_s1', 'player_sreekar', ?)`
  );
  insMvp.run('mvp_s1_3_sreekar', 'match_s1_3', now);
  insMvp.run('mvp_s1_4_sreekar', 'match_s1_4', now);

  const syncRes = syncAutoPublishedValuations(db, {
    tournamentId: 'tour_spl_s1',
    matchId: 'match_s1_4',
    sourceType: 'AUTO_RECALC',
    actorUserId,
    actorName,
    now,
    triggerEvent: 'MIGRATION_V12_SREKAR_3_MVPS',
  });

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'MVP_AWARDS_UPDATED', 'tournament', 'tour_spl_s1', ?, ?, NULL, ?, ?)`
  ).run(
    `audit_sreekar_mvps_${Date.now().toString(36)}`,
    actorUserId,
    actorName,
    'Recorded official Match 3 & Match 4 MVP awards for Sreekar (3 total MVPs: Match 1, Match 3, Match 4).',
    'User update confirming Sreekar earned 3 Season 1 Match MVP awards (Match 2 MVP Harsh preserved).',
    JSON.stringify({ sreekarMvpMatches: ['match_s1_1', 'match_s1_3', 'match_s1_4'], sreekarTotalMvps: 3 }),
    now
  );

  return { updatedValuations: syncRes.updatedCount };
}

export const SEASON1_MATCH5_NOTES =
  'CHAMPIONSHIP CLINCHER: Team Ace won Match 5 to capture Season 1 (Best of 7, Final 4–1). Official Match MVP: Sai (TAxKaBooM) — 11 eliminations. Match 5 damage telemetry is unavailable (never estimated); Daddy Manish eliminations partially obscured in source screenshot (stored as N/A).';

export const SEASON1_MATCH5_SCREENSHOT_ROWS: readonly ImportedScreenshotPlayerRow[] = [
  // Team Ace (Screenshot rows)
  { inputIgn: 'TAxKabooM', eliminations: 11, assists: null, damageDealt: null },
  { inputIgn: 'Daddy Prashu', eliminations: 5, assists: null, damageDealt: null },
  { inputIgn: 'Shadryx Playz', eliminations: 9, assists: null, damageDealt: null },
  { inputIgn: 'TAxUNBID', eliminations: 9, assists: null, damageDealt: null },
  { inputIgn: 'OGxVanSH', eliminations: 10, assists: null, damageDealt: null },
  // INTREPID ESPORTS (Screenshot + organizer-supplied counts; Daddy Manish obscured -> null)
  { inputIgn: 'TAxAjuu', eliminations: 6, assists: null, damageDealt: null },
  { inputIgn: 'Deepak', eliminations: 4, assists: null, damageDealt: null },
  { inputIgn: 'Ankur', eliminations: 6, assists: null, damageDealt: null },
  { inputIgn: 'Harsh', eliminations: 7, assists: null, damageDealt: null },
  { inputIgn: 'Daddy Manish', eliminations: null, assists: null, damageDealt: null },
] as const;

export interface Match5ChampionshipSummary extends Match4ImportSummary {
  unavailableStatIgns: string[];
  matchesMarkedNotPlayed: number[];
}

/**
 * Finalizes Season 1 with Match 5 (Team Ace victory, 4–1 Best-of-7 Champions),
 * records Sai as Match 5 MVP (preserving Sreekar M1/M3/M4 and Harsh M2), marks
 * Matches 6 & 7 as NOT_PLAYED (and prunes excess M8/M9 slots from legacy Bo9 setup),
 * sets `tour_spl_s1` COMPLETED with championTeamId='ace' (never inventing Overall MVP),
 * keeps Match 5 damage & obscured Daddy Manish kills as NULL, and recalculates
 * the 4-factor market valuations.
 */
export function finalizeSeason1Match5AndChampionship(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    triggerEvent?: string;
    syncValuations?: boolean;
  }
): Match5ChampionshipSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 1 Championship Conclusion (v13)';
  const triggerEvent = options?.triggerEvent ?? 'MATCH_5_CHAMPIONSHIP_COMPLETED';

  const tourRow = db
    .prepare(`SELECT id FROM tournaments WHERE id = 'tour_spl_s1'`)
    .get() as { id: string } | undefined;
  const match5 = db
    .prepare(`SELECT id FROM matches WHERE id = 'match_s1_5' AND tournament_id = 'tour_spl_s1'`)
    .get() as { id: string } | undefined;

  if (!tourRow || !match5) {
    return {
      applied: false,
      matchedCount: 0,
      unmatchedIgns: [],
      resolutions: [],
      valuationsUpdated: 0,
      duplicateIgnsIgnored: [],
      unavailableStatIgns: [],
      matchesMarkedNotPlayed: [],
    };
  }

  const { rows: uniqueRows, duplicateIgnsIgnored } = deduplicateScreenshotRows(
    SEASON1_MATCH5_SCREENSHOT_ROWS
  );

  const dbPlayers = db
    .prepare(
      `SELECT p.id, p.name, p.ign, r.team_id
       FROM players p
       JOIN tournament_rosters r ON r.player_id = p.id
       WHERE r.tournament_id = 'tour_spl_s1'`
    )
    .all() as Array<{ id: string; name: string; ign: string; team_id: string }>;

  const teamByPlayerId = new Map(dbPlayers.map((p) => [p.id, p.team_id]));
  const seenPlayerIds = new Set<string>();
  const resolutions: IgnResolutionResult[] = [];
  const unmatchedIgns: string[] = [];
  const unavailableStatIgns: string[] = [];

  for (const row of uniqueRows) {
    const res = resolvePlayerByIgnOrName(dbPlayers, row.inputIgn);
    resolutions.push(res);
    if (!res.matched || !res.playerId) {
      unmatchedIgns.push(row.inputIgn);
      continue;
    }
    if (seenPlayerIds.has(res.playerId)) {
      throw new Error(`Duplicate identity resolved for player ${res.playerId} (${row.inputIgn}).`);
    }
    seenPlayerIds.add(res.playerId);
    if (row.eliminations === null) {
      unavailableStatIgns.push(row.inputIgn);
    }
  }

  if (unmatchedIgns.length > 0) {
    throw new Error(`Unmatched Match 5 player identifiers: ${unmatchedIgns.join(', ')}. Aborting import.`);
  }

  // 1. Conclude Tournament as Best of 7 COMPLETED with Team Ace as Champions (Overall MVP remains NULL if undeclared)
  db.prepare(
    `UPDATE tournaments
     SET status = 'COMPLETED',
         format = 'Best of 7 • First to 4 Wins',
         total_matches = 7,
         wins_to_championship = 4,
         champion_team_id = 'ace',
         end_date = '2026-12-16'
     WHERE id = 'tour_spl_s1'`
  ).run();

  // 2. Record Match 5 as COMPLETED (Team Ace victory, Official MVP: Sai; Damage strictly NULL)
  db.prepare(
    `UPDATE matches
     SET status = 'COMPLETED',
         published = 1,
         winner_team_id = 'ace',
         scheduled_at = 'Day 2 • Match 5 (Championship)',
         notes = ?
     WHERE id = 'match_s1_5' AND tournament_id = 'tour_spl_s1'`
  ).run(SEASON1_MATCH5_NOTES);

  db.prepare(`DELETE FROM match_player_performances WHERE match_id = 'match_s1_5'`).run();
  db.prepare(`DELETE FROM mvp_awards WHERE match_id = 'match_s1_5'`).run();
  db.prepare(
    `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at)
     VALUES ('mvp_s1_5_sai', 'match_s1_5', 'tour_spl_s1', 'player_sai', ?)`
  ).run(now);

  // Also ensure Matches 1..4 preserve exact official MVP awards (M1 Sreekar, M2 Harsh, M3 Sreekar, M4 Sreekar)
  const ensureMvp = db.prepare(
    `INSERT OR IGNORE INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at) VALUES (?, ?, 'tour_spl_s1', ?, ?)`
  );
  ensureMvp.run('mvp_s1_1_sreekar', 'match_s1_1', 'player_sreekar', now);
  ensureMvp.run('mvp_s1_2_harsh', 'match_s1_2', 'player_harsh', now);
  ensureMvp.run('mvp_s1_3_sreekar', 'match_s1_3', 'player_sreekar', now);
  ensureMvp.run('mvp_s1_4_sreekar', 'match_s1_4', 'player_sreekar', now);

  const perfInputs = uniqueRows.map((row, idx) => {
    const res = resolutions[idx];
    const playerId = res.playerId!;
    const teamId = teamByPlayerId.get(playerId)!;
    return {
      playerId,
      teamId,
      eliminations: row.eliminations,
      damageDealt: null,
      damageTaken: null,
      timesEliminated: null,
      assists: null,
      survivalTimeSeconds: null,
      placementContribution: null,
    };
  });

  const ratings = computeNormalizedMatchRatings(perfInputs, 'ace', 'COMPLETED', true);
  const insPerf = db.prepare(
    `INSERT INTO match_player_performances (
      id, match_id, tournament_id, player_id, team_id,
      eliminations, damage_dealt, damage_taken, times_eliminated,
      assists, survival_time_seconds, placement_contribution,
      match_rating, rating_status, recorded_at
    ) VALUES (?, 'match_s1_5', 'tour_spl_s1', ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)`
  );

  for (const row of perfInputs) {
    const ratingObj = ratings[row.playerId] ?? { score: null, status: 'PENDING' };
    const perfId = `perf_m5_${row.playerId.replace(/^player_/, '')}`;
    insPerf.run(perfId, row.playerId, row.teamId, row.eliminations, ratingObj.score, ratingObj.status, now);
  }

  // 3. Mark Matches 6 & 7 as NOT_PLAYED / NOT REQUIRED (never losses or forfeits), clear empty M8/M9 from legacy Bo9 layout
  for (const mNum of [6, 7]) {
    const mId = `match_s1_${mNum}`;
    db.prepare(`DELETE FROM match_player_performances WHERE match_id = ?`).run(mId);
    db.prepare(`DELETE FROM mvp_awards WHERE match_id = ?`).run(mId);
    db.prepare(
      `UPDATE matches
       SET status = 'NOT_PLAYED',
           published = 1,
           winner_team_id = NULL,
           scheduled_at = 'Not Required',
           notes = 'NOT PLAYED / NOT REQUIRED — Series decided 4–1 in Best of 7 after Match 5.'
       WHERE id = ? AND tournament_id = 'tour_spl_s1'`
    ).run(mId);
  }
  db.prepare(`DELETE FROM matches WHERE id IN ('match_s1_8', 'match_s1_9') AND tournament_id = 'tour_spl_s1'`).run();

  // 4. Recalculate 4-factor valuations (Damage, Assists, Survival strictly excluded)
  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: 'tour_spl_s1',
      matchId: 'match_s1_5',
      sourceType: 'AUTO_MATCH',
      actorUserId,
      actorName,
      now,
      triggerEvent,
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  const aceElims = perfInputs.filter((p) => p.teamId === 'ace').reduce((s, p) => s + (p.eliminations ?? 0), 0);
  const intElims = perfInputs.filter((p) => p.teamId === 'intrepid').reduce((s, p) => s + (p.eliminations ?? 0), 0);

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_1_CHAMPIONSHIP_COMPLETED', 'tournament', 'tour_spl_s1', ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s1_final_${Date.now().toString(36)}`,
    actorUserId,
    actorName,
    'Finalized SPL Season 1 (Best of 7): Team Ace Champions 4–1 vs INTREPID ESPORTS; Match 5 MVP Sai (11E); Matches 6–7 NOT_PLAYED.',
    'Match 5 damage unavailable (kept NULL). Daddy Manish Match 5 row obscured in screenshot (eliminations NULL/N/A). Overall Tournament MVP not declared (kept NULL).',
    JSON.stringify({
      format: 'Best of 7',
      championTeamId: 'ace',
      runnerUpTeamId: 'intrepid',
      seriesScore: { ace: 4, intrepid: 1 },
      match5Totals: { aceElims, intRecordedElims: intElims, damageDealt: null },
      matchesNotPlayed: [6, 7],
      unavailableStatIgns,
      unmatchedIgns: [],
    }),
    now
  );

  return {
    applied: true,
    matchedCount: resolutions.length,
    unmatchedIgns: [],
    resolutions,
    valuationsUpdated,
    duplicateIgnsIgnored,
    unavailableStatIgns,
    matchesMarkedNotPlayed: [6, 7],
  };
}

export interface SeasonClosureAndPrepSummary {
  applied: boolean;
  valuationsUpdated: number;
  releasedPlayerCount: number;
  historicalCaptainCount: number;
  season2Id: string;
  season2AuctionId: string;
  season2LotCount: number;
}

/**
 * Official SPL Season 1 Closure + Season 2 Preparation:
 * 1. Marks Season 1 COMPLETED (Champions: Team Ace 4–1 vs INTREPID, Overall MVP: Sreekar per official trophy poster).
 * 2. Recalculates every Season 1 player's final market value anchored strictly on their ORIGINAL pre-auction base price (`X`),
 *    never overwriting historical Season 1 auction purchase prices.
 * 3. Closes active rosters: releases all players to FREE AGENT, clears active captain flags, marks old captain history rows HISTORICAL,
 *    while preserving all Season 1 historical rosters and auction lots untouched.
 * 4. Creates Season 2 (`tour_spl_s2`) as UPCOMING / NOT STARTED with empty rosters, unselected captains (`NULL`), pending schedule (`0` matches),
 *    and an unstarted PENDING auction (`auc_spl_s2`) whose 10 lots carry forward Season 1 final market values as Season 2 opening base prices.
 */
export function closeSeasonOneAndPrepareSeasonTwo(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
  }
): SeasonClosureAndPrepSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 1 Closure & Season 2 Prep (v14)';

  const s1 = db
    .prepare(`SELECT id FROM tournaments WHERE id = 'tour_spl_s1'`)
    .get() as { id: string } | undefined;

  if (!s1) {
    return {
      applied: false,
      valuationsUpdated: 0,
      releasedPlayerCount: 0,
      historicalCaptainCount: 0,
      season2Id: 'tour_spl_s2',
      season2AuctionId: 'auc_spl_s2',
      season2LotCount: 0,
    };
  }

  // 1. Conclude Season 1 with official Champion (Team Ace 4–1) & Season 1 MVP (Sreekar)
  db.prepare(
    `UPDATE tournaments
     SET status = 'COMPLETED',
         format = 'Best of 7 • First to 4 Wins',
         total_matches = 7,
         wins_to_championship = 4,
         champion_team_id = 'ace',
         overall_mvp_player_id = 'player_sreekar',
         end_date = '2026-12-16'
     WHERE id = 'tour_spl_s1'`
  ).run();

  // 2. Recalculate Season 1 final market prices using ORIGINAL pre-auction base price (`X`)
  // Supersede earlier purchase-anchored auto valuations while preserving complete audit history
  db.prepare(
    `UPDATE player_valuation_history
     SET status = 'SUPERSEDED'
     WHERE tournament_id = 'tour_spl_s1'
       AND status = 'APPROVED'
       AND source_type IN ('AUTO_MATCH', 'AUTO_RECALC')`
  ).run();

  const valSync = syncAutoPublishedValuations(db, {
    tournamentId: 'tour_spl_s1',
    matchId: 'match_s1_5',
    sourceType: 'AUTO_RECALC',
    actorUserId,
    actorName,
    now,
    triggerEvent: 'SEASON_1_FINAL_CLOSURE_ORIGINAL_BASE',
  });

  // 3. Release every player to FREE AGENT & mark old captain roles HISTORICAL (without deleting Season 1 history!)
  const releaseRes = db
    .prepare(
      `UPDATE players
       SET active_team_id = NULL,
           roster_status = 'FREE_AGENT',
           is_active_captain = 0,
           updated_at = ?`
    )
    .run(now);

  const histCapRes = db
    .prepare(
      `UPDATE captain_history
       SET status = 'HISTORICAL',
           released_at = COALESCE(released_at, ?)
       WHERE tournament_id = 'tour_spl_s1'`
    )
    .run(now);

  // 4. Create or update Season 2 (`tour_spl_s2`) idempotently — UPCOMING, 16 Jan 2027, Best of 7, NOT STARTED, empty rosters, TBD captains
  const s2Id = 'tour_spl_s2';
  const existingS2 = db.prepare(`SELECT id FROM tournaments WHERE id = ?`).get(s2Id);
  if (!existingS2) {
    db.prepare(
      `INSERT INTO tournaments (
        id, name, season, game, format, start_date, end_date, status, published,
        wins_to_championship, total_matches, default_purse_inr, max_drafted_per_team,
        champion_team_id, overall_mvp_player_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'UPCOMING', 1, 4, 7, 1000000000, 4, NULL, NULL, '2026-12-16T00:00:00.000Z')`
    ).run(
      s2Id,
      'SheraaAss Premier League – Season 2',
      'Season 2',
      'BGMI',
      'Best of 7',
      '2027-01-16',
      'TBD'
    );
  } else {
    db.prepare(
      `UPDATE tournaments
       SET name = ?,
           format = ?,
           start_date = ?,
           end_date = ?,
           status = 'UPCOMING',
           published = 1,
           wins_to_championship = 4,
           total_matches = 7,
           champion_team_id = NULL,
           overall_mvp_player_id = NULL
       WHERE id = ? AND status IN ('UPCOMING')`
    ).run(
      'SheraaAss Premier League – Season 2',
      'Best of 7',
      '2027-01-16',
      'TBD',
      s2Id
    );
  }

  // Ensure Season 2 franchise entries exist with NO active captains assigned (TO BE SELECTED) & 0 spent
  const insS2Team = db.prepare(
    `INSERT OR IGNORE INTO tournament_teams (id, tournament_id, team_id, captain_player_id, budget_inr, spent_inr)
     VALUES (?, ?, ?, NULL, 1000000000, 0)`
  );
  insS2Team.run('tt_s2_ace', s2Id, 'ace');
  insS2Team.run('tt_s2_intrepid', s2Id, 'intrepid');

  // Ensure Season 2 active rosters and match schedule remain empty / pending
  db.prepare(`DELETE FROM tournament_rosters WHERE tournament_id = ?`).run(s2Id);

  // 5. Initialize Season 2 Opening Auction (`PENDING` / NOT STARTED) carrying forward Season 1 Final Market Prices
  const aucS2Id = 'auc_spl_s2';
  const existingAuc = db.prepare(`SELECT id FROM auctions WHERE id = ?`).get(aucS2Id);
  if (!existingAuc) {
    db.prepare(
      `INSERT INTO auctions (id, tournament_id, name, status, created_at, completed_at)
       VALUES (?, ?, 'Season 2 Player Auction (Not Started)', 'PENDING', '2026-12-16T00:00:00.000Z', NULL)`
    ).run(aucS2Id, s2Id);
  }

  const allPlayers = db
    .prepare(`SELECT id, current_base_price_inr FROM players ORDER BY current_base_price_inr DESC, name ASC`)
    .all() as Array<{ id: string; current_base_price_inr: number }>;

  const upsertS2Lot = db.prepare(
    `INSERT INTO auction_lots (
      id, auction_id, tournament_id, player_id, base_price_inr, status,
      winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, ?, ?)
    ON CONFLICT(auction_id, player_id) DO UPDATE SET
      base_price_inr = excluded.base_price_inr,
      notes = excluded.notes,
      updated_at = excluded.updated_at
    WHERE status = 'AVAILABLE'`
  );

  for (const p of allPlayers) {
    upsertS2Lot.run(
      `lot_s2_${p.id}`,
      aucS2Id,
      s2Id,
      p.id,
      p.current_base_price_inr,
      'Season 2 opening base price carried forward from Season 1 final market valuation (Original Base Anchor).',
      now
    );
  }

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_1_CLOSED_AND_SEASON_2_PREPARED', 'tournament', 'tour_spl_s1', ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s1_close_s2_${Date.now().toString(36)}`,
    actorUserId,
    actorName,
    'Closed Season 1 (Team Ace 4–1, MVP Sreekar), revalued players from Original Base Price, released all 10 players to FREE AGENT, archived captain history, and created UPCOMING Season 2.',
    'Complete Season 1 wrap-up and Season 2 pre-auction preparation preserving all historical records.',
    JSON.stringify({
      season1Status: 'COMPLETED',
      overallMvpPlayerId: 'player_sreekar',
      valuationAnchor: 'INITIAL_BASE_PRICE',
      valuationsUpdated: valSync.updatedCount,
      releasedFreeAgents: Number(releaseRes.changes ?? 0),
      historicalCaptainsArchived: Number(histCapRes.changes ?? 0),
      season2Id: s2Id,
      season2Status: 'UPCOMING',
      season2AuctionStatus: 'PENDING',
      season2LotsPrepared: allPlayers.length,
    }),
    now
  );

  // If Season 2 Square-Root Compression Economy v1 has already been initialized, re-synchronize Season 2 idempotently
  const hasSqrtConversions = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM auction_opening_conversions
       WHERE tournament_id = 'tour_spl_s2' AND formula_version = ?`
    )
    .get(SEASON_2_FORMULA_VERSION) as { cnt?: number } | undefined;
  if ((hasSqrtConversions?.cnt ?? 0) > 0) {
    applySeason2EconomyOverhaul(db, {
      actorUserId,
      actorName,
      now,
    });
  }

  return {
    applied: true,
    valuationsUpdated: valSync.updatedCount,
    releasedPlayerCount: Number(releaseRes.changes ?? 0),
    historicalCaptainCount: Number(histCapRes.changes ?? 0),
    season2Id: s2Id,
    season2AuctionId: aucS2Id,
    season2LotCount: allPlayers.length,
  };
}

export interface Season2EconomyOverhaulSummary {
  applied: boolean;
  alreadyConverted: boolean;
  formulaVersion: string;
  medianMarketPriceInr: number;
  teamPurseInr: number;
  totalPurseInr: number;
  releasedPlayerCount: number;
  convertedLotsCount: number;
}

/**
 * Authoritative Season 2 Economy Overhaul (Migration v17):
 * - Preserves 100% of Season 1 original bases, winning bids, final market values, rosters & captains.
 * - Reads Season 1 final market values from immutable `tour_spl_s1` APPROVED valuations
 *   (or `players.season1_final_market_inr`), computes M = median(P_old), and applies
 *   P_new = sqrt(P_old * M) rounded to nearest ₹1 Lakh (₹0.01 Cr).
 * - Assigns descriptive 5-tier classification (ELITE, DIAMOND, PLATINUM, GOLD, BRONZE)
 *   using nearest-band rule without altering calculated opening prices.
 * - Configures Season 2 purse at ₹70 Cr/team (₹140 Cr combined), 4 drafted slots/team, captain separate.
 * - Stores formula version & inputs in `auction_opening_conversions`; completely idempotent.
 */
export function applySeason2EconomyOverhaul(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
  }
): Season2EconomyOverhaulSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Economy Overhaul (v17)';
  const s2Id = 'tour_spl_s2';
  const aucS2Id = 'auc_spl_s2';

  const playersRows = db
    .prepare(`SELECT id, name, current_base_price_inr, season1_final_market_inr FROM players ORDER BY name ASC`)
    .all() as Array<{
      id: string;
      name: string;
      current_base_price_inr: number;
      season1_final_market_inr: number | null;
    }>;

  if (playersRows.length === 0) {
    return {
      applied: false,
      alreadyConverted: false,
      formulaVersion: SEASON_2_FORMULA_VERSION,
      medianMarketPriceInr: 0,
      teamPurseInr: SEASON_2_PURSE_PER_TEAM_INR,
      totalPurseInr: SEASON_2_PURSE_PER_TEAM_INR * 2,
      releasedPlayerCount: 0,
      convertedLotsCount: 0,
    };
  }

  // Ensure Season 1 Final Market Price is preserved verbatim on each player
  const s1ValQuery = db.prepare(
    `SELECT COALESCE(final_base_price_inr, suggested_base_price_inr) AS s1_market
     FROM player_valuation_history
     WHERE tournament_id = 'tour_spl_s1' AND player_id = ? AND status = 'APPROVED'
     ORDER BY created_at DESC LIMIT 1`
  );

  const inputs = playersRows.map((p) => {
    const valRow = s1ValQuery.get(p.id) as { s1_market: number } | undefined;
    const s1FinalMarketInr =
      p.season1_final_market_inr && p.season1_final_market_inr > 0
        ? p.season1_final_market_inr
        : valRow?.s1_market && valRow.s1_market > 0
          ? valRow.s1_market
          : p.current_base_price_inr;
    return {
      playerId: p.id,
      playerName: p.name,
      s1FinalMarketInr,
    };
  });

  // Check if conversion already stored idempotently for all players
  const existingConv = db
    .prepare(
      `SELECT * FROM auction_opening_conversions
       WHERE tournament_id = ? AND formula_version = ?`
    )
    .all(s2Id, SEASON_2_FORMULA_VERSION) as Array<{
      id: string;
      player_id: string;
      source_market_price_inr: number;
      median_market_price_inr: number;
      unrounded_compressed_inr: number;
      compressed_opening_inr: number;
      assigned_tier: string;
    }>;

  const existingByPlayer = new Map(existingConv.map((c) => [c.player_id, c]));
  const alreadyConverted =
    existingConv.length >= inputs.length &&
    inputs.every((i) => existingByPlayer.has(i.playerId));

  const computed = computeSeason2EconomyConversion(inputs);
  const medianInr = alreadyConverted
    ? existingConv[0]!.median_market_price_inr
    : computed.medianMarketPriceInr;

  const insConv = db.prepare(
    `INSERT OR IGNORE INTO auction_opening_conversions (
       id, tournament_id, player_id, formula_version,
       source_market_price_inr, median_market_price_inr, unrounded_compressed_inr,
       compressed_opening_inr, assigned_tier, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const updPlayer = db.prepare(
    `UPDATE players
     SET season1_final_market_inr = ?,
         current_base_price_inr = ?,
         tier_label = ?,
         active_team_id = NULL,
         roster_status = 'FREE_AGENT',
         is_active_captain = 0,
         updated_at = ?
     WHERE id = ?`
  );

  // Ensure Season 2 tournament and teams exist with official ₹70 Cr / team purse (₹140 Cr total)
  db.prepare(
    `INSERT OR IGNORE INTO tournaments (
      id, name, season, game, format, start_date, end_date, status, published,
      wins_to_championship, total_matches, default_purse_inr, max_drafted_per_team,
      champion_team_id, overall_mvp_player_id, created_at
    ) VALUES (?, 'SheraaAss Premier League – Season 2', 'Season 2', 'BGMI', 'Best of 7', '2027-01-16', 'TBD', 'UPCOMING', 1, 4, 7, ?, ?, NULL, NULL, '2026-12-16T00:00:00.000Z')`
  ).run(s2Id, SEASON_2_PURSE_PER_TEAM_INR, SEASON_2_MAX_DRAFTED_PER_TEAM);

  db.prepare(
    `UPDATE tournaments
     SET default_purse_inr = ?,
         max_drafted_per_team = ?
     WHERE id = ? AND status = 'UPCOMING'`
  ).run(SEASON_2_PURSE_PER_TEAM_INR, SEASON_2_MAX_DRAFTED_PER_TEAM, s2Id);

  const ensureTeamS2 = db.prepare(
    `INSERT OR IGNORE INTO tournament_teams (id, tournament_id, team_id, captain_player_id, budget_inr, spent_inr)
     VALUES (?, ?, ?, NULL, ?, 0)`
  );
  ensureTeamS2.run('tt_s2_ace', s2Id, 'ace', SEASON_2_PURSE_PER_TEAM_INR);
  ensureTeamS2.run('tt_s2_intrepid', s2Id, 'intrepid', SEASON_2_PURSE_PER_TEAM_INR);

  db.prepare(
    `UPDATE tournament_teams
     SET budget_inr = ?
     WHERE tournament_id = ? AND spent_inr = 0`
  ).run(SEASON_2_PURSE_PER_TEAM_INR, s2Id);

  db.prepare(
    `INSERT OR IGNORE INTO auctions (id, tournament_id, name, status, created_at, completed_at)
     VALUES (?, ?, 'Season 2 Player Auction (Not Started)', 'PENDING', '2026-12-16T00:00:00.000Z', NULL)`
  ).run(aucS2Id, s2Id);

  const upsertS2Lot = db.prepare(
    `INSERT INTO auction_lots (
       id, auction_id, tournament_id, player_id, base_price_inr, status,
       winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at
     ) VALUES (?, ?, ?, ?, ?, 'AVAILABLE', NULL, NULL, NULL, NULL, ?, ?)
     ON CONFLICT(auction_id, player_id) DO UPDATE SET
       base_price_inr = excluded.base_price_inr,
       notes = excluded.notes,
       updated_at = excluded.updated_at
     WHERE status = 'AVAILABLE'`
  );

  // Check if Season 2 auction is still unstarted before touching current player prices / lots
  const s2AucRow = db
    .prepare(`SELECT status FROM auctions WHERE id = ?`)
    .get(aucS2Id) as { status: string } | undefined;
  const s2MatchesCount = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM matches WHERE tournament_id = ?`)
      .get(s2Id) as { cnt: number }
  ).cnt;
  const s2Unstarted = (!s2AucRow || s2AucRow.status === 'PENDING') && s2MatchesCount === 0;

  let convertedLotsCount = 0;
  for (const conv of computed.conversions) {
    const stored = existingByPlayer.get(conv.playerId);
    const s1Market = stored ? stored.source_market_price_inr : conv.s1FinalMarketInr;
    const s2Opening = stored ? stored.compressed_opening_inr : conv.compressedOpeningInr;
    const s2Tier = stored ? stored.assigned_tier : conv.assignedTier;

    if (!stored) {
      insConv.run(
        `conv_s2_${conv.playerId}`,
        s2Id,
        conv.playerId,
        SEASON_2_FORMULA_VERSION,
        conv.s1FinalMarketInr,
        conv.medianMarketPriceInr,
        conv.unroundedCompressedInr,
        conv.compressedOpeningInr,
        conv.assignedTier,
        now
      );
    }

    if (s2Unstarted) {
      updPlayer.run(s1Market, s2Opening, s2Tier, now, conv.playerId);
      upsertS2Lot.run(
        `lot_s2_${conv.playerId}`,
        aucS2Id,
        s2Id,
        conv.playerId,
        s2Opening,
        `Season 2 opening base (${SEASON_2_FORMULA_VERSION}): sqrt(${(s1Market / 1e7).toFixed(2)} Cr × ${(medianInr / 1e7).toFixed(3)} Cr) = ${(s2Opening / 1e7).toFixed(2)} Cr [${s2Tier}]`,
        now
      );
      convertedLotsCount++;
    } else {
      db.prepare(`UPDATE players SET season1_final_market_inr = ? WHERE id = ?`).run(
        s1Market,
        conv.playerId
      );
    }
  }

  if (s2Unstarted) {
    // Clear any cached PENDING live_auction_sessions snapshot for Season 2 so it rebuilds with ₹70 Cr purse & sqrt prices
    db.prepare(`DELETE FROM live_auction_sessions WHERE tournament_id = ?`).run(s2Id);
  }

  if (!alreadyConverted) {
    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
       VALUES (?, ?, ?, 'SEASON_2_ECONOMY_OVERHAUL_V1', 'tournament', ?, ?, ?, ?, ?, ?)`
    ).run(
      `audit_s2_econ_${Date.now().toString(36)}`,
      actorUserId,
      actorName,
      s2Id,
      `Applied Season 2 Square-Root Compression Economy (${SEASON_2_FORMULA_VERSION}): median ₹${(medianInr / 1e7).toFixed(3)} Cr, ₹70 Cr purse/team (₹140 Cr pool), 5-tier classification.`,
      'Official Season 2 auction economy overhaul preserving all Season 1 records.',
      JSON.stringify(inputs.map((i) => ({ playerId: i.playerId, s1FinalMarketCr: +(i.s1FinalMarketInr / 1e7).toFixed(2) }))),
      JSON.stringify(
        computed.conversions.map((c) => ({
          playerId: c.playerId,
          s1MarketCr: +(c.s1FinalMarketInr / 1e7).toFixed(2),
          s2OpenCr: c.compressedOpeningCr,
          tier: c.assignedTier,
        }))
      ),
      now
    );
  }

  return {
    applied: true,
    alreadyConverted,
    formulaVersion: SEASON_2_FORMULA_VERSION,
    medianMarketPriceInr: medianInr,
    teamPurseInr: SEASON_2_PURSE_PER_TEAM_INR,
    totalPurseInr: SEASON_2_PURSE_PER_TEAM_INR * 2,
    releasedPlayerCount: playersRows.length,
    convertedLotsCount,
  };
}

export interface Season2CaptainAssignmentSummary {
  applied: boolean;
  aceCaptainId: string;
  intrepidCaptainId: string;
  draftPoolCount: number;
  auctionStatus: string;
}

/**
 * Assigns official Season 2 team captains (`Sai` -> TEAM ACE, `Deepak` -> INTREPID ESPORTS),
 * marks them as CAPTAIN without generating auction purchase prices, keeps the remaining 8 players
 * as FREE AGENT available draft lots, removes the captains from the Season 2 draft pool,
 * preserves all Season 1 historical records & captaincy archives untouched, and unlocks `auc_spl_s2` (`LIVE`).
 */
export function assignSeason2OfficialCaptainsAndUnlockAuction(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
  }
): Season2CaptainAssignmentSummary {
  const now = options?.now ?? new Date().toISOString();
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Captain Selection (v18)';
  const s2Id = 'tour_spl_s2';
  const aucS2Id = 'auc_spl_s2';
  const aceCapId = 'player_sai';
  const intCapId = 'player_deepak';

  const s2 = db.prepare(`SELECT id FROM tournaments WHERE id = ?`).get(s2Id) as { id: string } | undefined;
  const sai = db.prepare(`SELECT id, current_base_price_inr FROM players WHERE id = ?`).get(aceCapId) as
    | { id: string; current_base_price_inr: number }
    | undefined;
  const deepak = db.prepare(`SELECT id, current_base_price_inr FROM players WHERE id = ?`).get(intCapId) as
    | { id: string; current_base_price_inr: number }
    | undefined;

  if (!s2 || !sai || !deepak) {
    return {
      applied: false,
      aceCaptainId: aceCapId,
      intrepidCaptainId: intCapId,
      draftPoolCount: 0,
      auctionStatus: 'PENDING',
    };
  }

  // 1. Set official Season 2 captains on tournament_teams (budget ₹70 Cr each preserved)
  db.prepare(
    `UPDATE tournament_teams
     SET captain_player_id = ?, budget_inr = ?
     WHERE tournament_id = ? AND team_id = 'ace'`
  ).run(aceCapId, SEASON_2_PURSE_PER_TEAM_INR, s2Id);

  db.prepare(
    `UPDATE tournament_teams
     SET captain_player_id = ?, budget_inr = ?
     WHERE tournament_id = ? AND team_id = 'intrepid'`
  ).run(intCapId, SEASON_2_PURSE_PER_TEAM_INR, s2Id);

  // 2. Update active player statuses: 2 CAPTAINs + remaining players stay FREE_AGENT (unless drafted in S2)
  db.prepare(
    `UPDATE players
     SET active_team_id = NULL,
         roster_status = 'FREE_AGENT',
         is_active_captain = 0,
         updated_at = ?
     WHERE id NOT IN (?, ?)`
  ).run(now, aceCapId, intCapId);

  db.prepare(
    `UPDATE players
     SET active_team_id = 'ace',
         roster_status = 'CAPTAIN',
         is_active_captain = 1,
         updated_at = ?
     WHERE id = ?`
  ).run(now, aceCapId);

  db.prepare(
    `UPDATE players
     SET active_team_id = 'intrepid',
         roster_status = 'CAPTAIN',
         is_active_captain = 1,
         updated_at = ?
     WHERE id = ?`
  ).run(now, intCapId);

  // 3. Record active Season 2 captaincy history (Season 1 rows stay HISTORICAL & untouched)
  db.prepare(
    `DELETE FROM captain_history WHERE tournament_id = ?`
  ).run(s2Id);
  db.prepare(
    `INSERT INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, notes, status, released_at)
     VALUES ('ch_s2_ace', ?, 'ace', ?, ?, 'Official Season 2 Captain — TEAM ACE', 'ACTIVE', NULL)`
  ).run(s2Id, aceCapId, now);
  db.prepare(
    `INSERT INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, notes, status, released_at)
     VALUES ('ch_s2_int', ?, 'intrepid', ?, ?, 'Official Season 2 Captain — INTREPID ESPORTS', 'ACTIVE', NULL)`
  ).run(s2Id, intCapId, now);

  // 4. Create Season 2 CAPTAIN roster entries with 0 purchase price (separate from 4 drafted slots)
  db.prepare(
    `DELETE FROM tournament_rosters WHERE tournament_id = ? AND role = 'CAPTAIN'`
  ).run(s2Id);
  db.prepare(
    `DELETE FROM tournament_rosters WHERE tournament_id = ? AND player_id IN (?, ?)`
  ).run(s2Id, aceCapId, intCapId);
  db.prepare(
    `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
     VALUES ('ros_s2_player_sai', ?, 'tt_s2_ace', 'ace', ?, 'CAPTAIN', ?, 0, ?)`
  ).run(s2Id, aceCapId, sai.current_base_price_inr, now);
  db.prepare(
    `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
     VALUES ('ros_s2_player_deepak', ?, 'tt_s2_intrepid', 'intrepid', ?, 'CAPTAIN', ?, 0, ?)`
  ).run(s2Id, intCapId, deepak.current_base_price_inr, now);

  // 5. Remove official captains from Season 2 AVAILABLE auction lots so 8 draftable Free Agents remain
  db.prepare(
    `DELETE FROM auction_lots
     WHERE auction_id = ? AND player_id IN (?, ?) AND status = 'AVAILABLE'`
  ).run(aucS2Id, aceCapId, intCapId);

  // 6. Unlock Season 2 Auction (`LIVE` if previously `PENDING`) & reset cached pre-captain live session
  db.prepare(
    `UPDATE auctions
     SET status = 'LIVE'
     WHERE id = ? AND status = 'PENDING'`
  ).run(aucS2Id);

  const s2BidsCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM auction_bids WHERE tournament_id = ?`).get(s2Id) as { cnt: number }
  ).cnt;
  if (s2BidsCount === 0) {
    db.prepare(`DELETE FROM live_auction_sessions WHERE tournament_id = ?`).run(s2Id);
  }

  const remainingLotsCount = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM auction_lots WHERE auction_id = ?`)
      .get(aucS2Id) as { cnt: number }
  ).cnt;
  const aucStatusRow = db
    .prepare(`SELECT status FROM auctions WHERE id = ?`)
    .get(aucS2Id) as { status: string } | undefined;

  db.prepare(
    `INSERT OR REPLACE INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_2_CAPTAINS_ASSIGNED_AUCTION_UNLOCKED', 'tournament', ?, ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s2_caps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId,
    actorName,
    s2Id,
    `Assigned Season 2 captains (TEAM ACE: Sai, INTREPID ESPORTS: Deepak) and unlocked Season 2 Live Auction (${remainingLotsCount} draftable Free Agents).`,
    'Official captain selection preceding Season 2 auction bidding.',
    JSON.stringify({
      aceCaptainId: aceCapId,
      intrepidCaptainId: intCapId,
      draftPoolCount: remainingLotsCount,
      auctionStatus: aucStatusRow?.status ?? 'LIVE',
      pursePerTeamCr: SEASON_2_PURSE_PER_TEAM_INR / 1e7,
    }),
    now
  );

  return {
    applied: true,
    aceCaptainId: aceCapId,
    intrepidCaptainId: intCapId,
    draftPoolCount: remainingLotsCount,
    auctionStatus: aucStatusRow?.status ?? 'LIVE',
  };
}

export interface Season2ScreenshotReconciliationSummary {
  applied: boolean;
  totalSpentInr: number;
  intrepidSpentInr: number;
  aceSpentInr: number;
  soldCount: number;
}

const SEASON2_SCREENSHOT_SALES: ReadonlyArray<{
  playerId: string;
  teamId: 'ace' | 'intrepid';
  captainId: string;
  basePriceInr: number;
  purchasePriceInr: number;
  method: 'NORMAL_SOLD' | 'AUTO_SOLD_BASE_PRICE';
  note: string;
}> = [
  {
    playerId: 'player_sreekar',
    teamId: 'ace',
    captainId: 'player_sai',
    basePriceInr: 170_800_000,
    purchasePriceInr: 280_800_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: TEAM ACE (₹28.08 Cr)',
  },
  {
    playerId: 'player_ankur',
    teamId: 'intrepid',
    captainId: 'player_deepak',
    basePriceInr: 158_200_000,
    purchasePriceInr: 218_200_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: INTREPID ESPORTS (₹21.82 Cr)',
  },
  {
    playerId: 'player_vansh',
    teamId: 'intrepid',
    captainId: 'player_deepak',
    basePriceInr: 101_100_000,
    purchasePriceInr: 151_100_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: INTREPID ESPORTS (₹15.11 Cr)',
  },
  {
    playerId: 'player_harsh',
    teamId: 'ace',
    captainId: 'player_sai',
    basePriceInr: 102_700_000,
    purchasePriceInr: 122_700_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: TEAM ACE (₹12.27 Cr)',
  },
  {
    playerId: 'player_prashanth',
    teamId: 'intrepid',
    captainId: 'player_deepak',
    basePriceInr: 66_000_000,
    purchasePriceInr: 96_000_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: INTREPID ESPORTS (₹9.60 Cr)',
  },
  {
    playerId: 'player_manish',
    teamId: 'ace',
    captainId: 'player_sai',
    basePriceInr: 86_000_000,
    purchasePriceInr: 86_000_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: TEAM ACE (₹8.60 Cr)',
  },
  {
    playerId: 'player_ajay',
    teamId: 'intrepid',
    captainId: 'player_deepak',
    basePriceInr: 65_300_000,
    purchasePriceInr: 65_300_000,
    method: 'NORMAL_SOLD',
    note: 'Verified Season 2 Auction Screenshot: INTREPID ESPORTS (₹6.53 Cr)',
  },
  {
    playerId: 'player_arpit',
    teamId: 'ace',
    captainId: 'player_sai',
    basePriceInr: 64_800_000,
    purchasePriceInr: 64_800_000,
    method: 'AUTO_SOLD_BASE_PRICE',
    note: 'Auto-assigned to TEAM ACE (1× Base ₹6.48 Cr)',
  },
];

/**
 * Reconciles the verified Season 2 live auction screenshots (8/8 sold, ₹108.49 Cr total:
 * INTREPID ₹53.06 Cr, TEAM ACE ₹55.43 Cr, ₹31.51 Cr remaining) into SQLite without
 * altering Season 1 records or fabricating unverified intermediate bids.
 */
export function reconcileSeason2AuctionFromScreenshots(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
  }
): Season2ScreenshotReconciliationSummary {
  const s2Id = 'tour_spl_s2';
  const aucS2Id = 'auc_spl_s2';
  const now = options?.now ?? '2026-12-16T09:38:14.000Z';
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Auction Screenshot Reconciliation (v19)';

  const s2 = db.prepare(`SELECT id FROM tournaments WHERE id = ?`).get(s2Id) as { id: string } | undefined;
  const ttAce = db
    .prepare(`SELECT id FROM tournament_teams WHERE tournament_id = ? AND team_id = 'ace'`)
    .get(s2Id) as { id: string } | undefined;
  const ttInt = db
    .prepare(`SELECT id FROM tournament_teams WHERE tournament_id = ? AND team_id = 'intrepid'`)
    .get(s2Id) as { id: string } | undefined;

  if (!s2 || !ttAce || !ttInt) {
    return {
      applied: false,
      totalSpentInr: 0,
      intrepidSpentInr: 0,
      aceSpentInr: 0,
      soldCount: 0,
    };
  }

  // Ensure captains are assigned properly first
  db.prepare(
    `UPDATE tournament_teams SET captain_player_id = 'player_sai', budget_inr = ?, spent_inr = 554300000 WHERE id = ?`
  ).run(SEASON_2_PURSE_PER_TEAM_INR, ttAce.id);
  db.prepare(
    `UPDATE tournament_teams SET captain_player_id = 'player_deepak', budget_inr = ?, spent_inr = 530600000 WHERE id = ?`
  ).run(SEASON_2_PURSE_PER_TEAM_INR, ttInt.id);

  // Ensure auc_spl_s2 exists & is COMPLETED
  db.prepare(
    `INSERT INTO auctions (id, tournament_id, name, status, created_at, completed_at)
     VALUES (?, ?, 'Season 2 Player Auction', 'COMPLETED', ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = 'Season 2 Player Auction', status = 'COMPLETED', completed_at = excluded.completed_at`
  ).run(aucS2Id, s2Id, '2026-12-16T00:00:00.000Z', now);

  // Rebuild auction_lots for auc_spl_s2 cleanly (8 verified draft lots, no captains)
  db.prepare(`DELETE FROM auction_lots WHERE auction_id = ?`).run(aucS2Id);
  const insLot = db.prepare(
    `INSERT INTO auction_lots (id, auction_id, tournament_id, player_id, base_price_inr, status, winning_team_id, purchased_by_captain_id, purchase_price_inr, method, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, 'SOLD', ?, ?, ?, ?, ?, ?)`
  );

  // Rebuild tournament_rosters for tour_spl_s2 cleanly (2 Captains + 8 Drafted)
  db.prepare(`DELETE FROM tournament_rosters WHERE tournament_id = ?`).run(s2Id);
  const insRoster = db.prepare(
    `INSERT INTO tournament_rosters (id, tournament_id, tournament_team_id, team_id, player_id, role, auction_base_price_inr, purchase_price_inr, acquired_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const saiRow = db
    .prepare(`SELECT current_base_price_inr FROM players WHERE id = 'player_sai'`)
    .get() as { current_base_price_inr: number } | undefined;
  const deepakRow = db
    .prepare(`SELECT current_base_price_inr FROM players WHERE id = 'player_deepak'`)
    .get() as { current_base_price_inr: number } | undefined;

  insRoster.run(
    'ros_s2_cap_ace',
    s2Id,
    ttAce.id,
    'ace',
    'player_sai',
    'CAPTAIN',
    saiRow?.current_base_price_inr ?? 119_600_000,
    0,
    now
  );
  insRoster.run(
    'ros_s2_cap_int',
    s2Id,
    ttInt.id,
    'intrepid',
    'player_deepak',
    'CAPTAIN',
    deepakRow?.current_base_price_inr ?? 67_300_000,
    0,
    now
  );

  db.prepare(
    `UPDATE players SET active_team_id = 'ace', roster_status = 'CAPTAIN', is_active_captain = 1, updated_at = ? WHERE id = 'player_sai'`
  ).run(now);
  db.prepare(
    `UPDATE players SET active_team_id = 'intrepid', roster_status = 'CAPTAIN', is_active_captain = 1, updated_at = ? WHERE id = 'player_deepak'`
  ).run(now);

  for (const sale of SEASON2_SCREENSHOT_SALES) {
    const ttId = sale.teamId === 'ace' ? ttAce.id : ttInt.id;
    insLot.run(
      `lot_s2_${sale.playerId}`,
      aucS2Id,
      s2Id,
      sale.playerId,
      sale.basePriceInr,
      sale.teamId,
      sale.captainId,
      sale.purchasePriceInr,
      sale.method,
      sale.note,
      now
    );
    insRoster.run(
      `ros_s2_${sale.playerId}`,
      s2Id,
      ttId,
      sale.teamId,
      sale.playerId,
      'DRAFTED',
      sale.basePriceInr,
      sale.purchasePriceInr,
      now
    );
    db.prepare(
      `UPDATE players SET active_team_id = ?, roster_status = 'ASSIGNED', is_active_captain = 0, updated_at = ? WHERE id = ?`
    ).run(sale.teamId, now, sale.playerId);
  }

  // Ensure Season 2 captain history ACTIVE
  db.prepare(
    `INSERT OR REPLACE INTO captain_history (id, tournament_id, team_id, player_id, assigned_at, released_at, status, notes)
     VALUES
       ('ch_s2_ace', ?, 'ace', 'player_sai', ?, NULL, 'ACTIVE', 'Season 2 Captain — TEAM ACE'),
       ('ch_s2_int', ?, 'intrepid', 'player_deepak', ?, NULL, 'ACTIVE', 'Season 2 Captain — INTREPID ESPORTS')`
  ).run(s2Id, '2026-12-16T08:55:00.000Z', s2Id, '2026-12-16T08:55:00.000Z');

  // Clear cached live_auction_sessions for tour_spl_s2 so COMPLETED state rebuilds cleanly from lots & rosters
  db.prepare(`DELETE FROM live_auction_sessions WHERE tournament_id = ?`).run(s2Id);

  db.prepare(
    `INSERT OR REPLACE INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_2_AUCTION_SCREENSHOT_RECONCILED', 'auction', ?, ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s2_reconcile_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId,
    actorName,
    aucS2Id,
    'Reconciled official Season 2 Live Auction screenshots (8/8 sold: ₹108.49 Cr total, INTREPID ₹53.06 Cr, TEAM ACE ₹55.43 Cr, ₹31.51 Cr left).',
    'Verified live broadcast screenshot reconciliation after client-only session.',
    JSON.stringify({
      totalSpentInr: 1_084_900_000,
      intrepidSpentInr: 530_600_000,
      aceSpentInr: 554_300_000,
      remainingCombinedInr: 315_100_000,
      soldCount: 8,
    }),
    now
  );

  return {
    applied: true,
    totalSpentInr: 1_084_900_000,
    intrepidSpentInr: 530_600_000,
    aceSpentInr: 554_300_000,
    soldCount: 8,
  };
}

export interface Season2Match1ResultSummary {
  applied: boolean;
  tournamentStatus: string;
  matchStatus: string;
  winnerTeamId: string;
  aceEliminations: number;
  intrepidEliminations: number;
  totalEliminations: number;
  matchedCount: number;
  unmatchedIgns: string[];
  valuationsUpdated: number;
}

const SEASON2_OFFICIAL_IGNS: ReadonlyArray<{ playerId: string; ign: string }> = [
  { playerId: 'player_sai', ign: 'TAxKabooM' },
  { playerId: 'player_harsh', ign: 'CoolHarshOP' },
  { playerId: 'player_sreekar', ign: 'TAxDusTieFTR' },
  { playerId: 'player_arpit', ign: 'TAxUNB10' },
  { playerId: 'player_manish', ign: 'Daddy Manish' },
  { playerId: 'player_vansh', ign: 'OGxVanSH' },
  { playerId: 'player_ankur', ign: 'TAxAnKuR' },
  { playerId: 'player_deepak', ign: 'TAxDeepxMETA' },
  { playerId: 'player_ajay', ign: 'TAxAjuu' },
  { playerId: 'player_prashanth', ign: 'TAxKanna3351t' },
];

const SEASON2_MATCH1_PLAYER_ROWS: ReadonlyArray<{
  inputIgn: string;
  expectedTeamId: 'ace' | 'intrepid';
  eliminations: number;
}> = [
  { inputIgn: 'TAxKabooM', expectedTeamId: 'ace', eliminations: 15 },
  { inputIgn: 'CoolHarshOP', expectedTeamId: 'ace', eliminations: 5 },
  { inputIgn: 'TAxDusTieFTR', expectedTeamId: 'ace', eliminations: 16 },
  { inputIgn: 'TAxUNB10', expectedTeamId: 'ace', eliminations: 5 },
  { inputIgn: 'Daddy Manish', expectedTeamId: 'ace', eliminations: 8 },
  { inputIgn: 'OGxVanSH', expectedTeamId: 'intrepid', eliminations: 13 },
  { inputIgn: 'TAxAnKuR', expectedTeamId: 'intrepid', eliminations: 13 },
  { inputIgn: 'TAxDeepxMETA', expectedTeamId: 'intrepid', eliminations: 13 },
  { inputIgn: 'TAxAjuu', expectedTeamId: 'intrepid', eliminations: 5 },
  { inputIgn: 'TAxKanna3351t', expectedTeamId: 'intrepid', eliminations: 3 },
];

const SEASON2_MATCH1_NOTES =
  'Official Season 2 Match 1: TEAM ACE defeated INTREPID ESPORTS 49–47 eliminations (96 combined; Leaderboard Rank #1 ACE [9 wins] vs Rank #2 INTREPID [8 wins]). Match MVP pending official announcement; unavailable telemetry omitted.';

/**
 * Records official SPL Season 2 Match 1 result (Team Ace 1–0 INTREPID ESPORTS; 49 vs 47 eliminations;
 * Rank #1 vs #2; 9 vs 8 in-game wins; no Match MVP assigned; unavailable stats strictly NULL),
 * updates Season 2 IGNs while preserving aliases & Season 1 / Season 2 auction history, and triggers
 * 4-factor relative valuation recalculation anchored on Season 2 purchase prices.
 */
export function applySeason2Match1Result(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    syncValuations?: boolean;
  }
): Season2Match1ResultSummary {
  const s2Id = 'tour_spl_s2';
  const m1Id = 'match_s2_m1';
  const now = options?.now ?? '2026-12-23T09:50:00.000Z';
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Match 1 Official Import (v20)';

  const s2 = db.prepare(`SELECT id FROM tournaments WHERE id = ?`).get(s2Id) as { id: string } | undefined;
  if (!s2) {
    return {
      applied: false,
      tournamentStatus: 'MISSING',
      matchStatus: 'MISSING',
      winnerTeamId: 'ace',
      aceEliminations: 0,
      intrepidEliminations: 0,
      totalEliminations: 0,
      matchedCount: 0,
      unmatchedIgns: [],
      valuationsUpdated: 0,
    };
  }

  // 1. Update official Season 2 IGNs cleanly on existing players (preserving Season 1 aliases in map)
  const updIgn = db.prepare(`UPDATE players SET ign = ?, updated_at = ? WHERE id = ?`);
  for (const row of SEASON2_OFFICIAL_IGNS) {
    updIgn.run(row.ign, now, row.playerId);
  }

  const allPlayers = db
    .prepare(`SELECT id, name, ign FROM players`)
    .all() as unknown as IgnMatchCandidate[];

  const resolutions: IgnResolutionResult[] = [];
  const unmatchedIgns: string[] = [];
  const seenPlayerIds = new Set<string>();
  const resolvedRows: Array<{ playerId: string; teamId: 'ace' | 'intrepid'; eliminations: number }> = [];

  for (const row of SEASON2_MATCH1_PLAYER_ROWS) {
    const res = resolvePlayerByIgn(allPlayers, row.inputIgn);
    resolutions.push(res);
    if (!res.matched || !res.playerId) {
      unmatchedIgns.push(row.inputIgn);
      continue;
    }
    if (seenPlayerIds.has(res.playerId)) {
      throw new Error(`Duplicate Match 1 player mapping for ${row.inputIgn}.`);
    }
    seenPlayerIds.add(res.playerId);
    resolvedRows.push({
      playerId: res.playerId,
      teamId: row.expectedTeamId,
      eliminations: row.eliminations,
    });
  }

  if (unmatchedIgns.length > 0) {
    throw new Error(`Unmatched Season 2 Match 1 player IGNs: ${unmatchedIgns.join(', ')}.`);
  }

  // 2. Mark Season 2 LIVE (Team Ace leads Best of 7 1–0)
  db.prepare(
    `UPDATE tournaments
     SET status = 'LIVE',
         format = 'Best of 7 • First to 4 Wins',
         total_matches = 7,
         wins_to_championship = 4
     WHERE id = ? AND status != 'COMPLETED'`
  ).run(s2Id);

  // 3. Upsert Match 1 COMPLETED (Team Ace 49–47 vs Intrepid Esports, Rank 1 vs 2, wins 9 vs 8, no MVP)
  db.prepare(
    `INSERT INTO matches (id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes)
     VALUES (?, ?, 1, 1, 'Day 1 • Match 1 (23 Dec)', 'Best of 7', 'COMPLETED', 1, 'ace', 'intrepid', 'ace', ?)
     ON CONFLICT(id) DO UPDATE SET
       status = 'COMPLETED',
       published = 1,
       winner_team_id = 'ace',
       scheduled_at = excluded.scheduled_at,
       format = 'Best of 7',
       notes = excluded.notes`
  ).run(m1Id, s2Id, SEASON2_MATCH1_NOTES);

  // Ensure Matches 2..7 exist as UPCOMING slots in Best of 7 without overwriting any later saved matches
  const insUpcoming = db.prepare(
    `INSERT OR IGNORE INTO matches (id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes)
     VALUES (?, ?, ?, ?, 'Pending Schedule', 'Best of 7', 'UPCOMING', 1, 'ace', 'intrepid', NULL, 'Scheduled Season 2 Best of 7 fixture (pending).')`
  );
  for (let mNum = 2; mNum <= 7; mNum++) {
    const day = mNum <= 3 ? 1 : mNum <= 5 ? 2 : 3;
    insUpcoming.run(`match_s2_m${mNum}`, s2Id, mNum, day);
  }

  // 4. Persist exact Match 1 eliminations (idempotent, NO fabricated damage/assists/survival/K-D, NO MVP)
  db.prepare(`DELETE FROM match_player_performances WHERE match_id = ?`).run(m1Id);
  db.prepare(`DELETE FROM mvp_awards WHERE match_id = ?`).run(m1Id);

  const perfInputs = resolvedRows.map((r) => ({
    playerId: r.playerId,
    teamId: r.teamId,
    eliminations: r.eliminations,
    damageDealt: null,
    damageTaken: null,
    timesEliminated: null,
    assists: null,
    survivalTimeSeconds: null,
    placementContribution: null,
  }));

  const ratings = computeNormalizedMatchRatings(perfInputs, 'ace', 'COMPLETED', true);
  const insPerf = db.prepare(
    `INSERT INTO match_player_performances (
      id, match_id, tournament_id, player_id, team_id,
      eliminations, damage_dealt, damage_taken, times_eliminated,
      assists, survival_time_seconds, placement_contribution,
      match_rating, rating_status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)`
  );

  for (const r of perfInputs) {
    const ratingObj = ratings[r.playerId] ?? { score: null, status: 'PENDING' };
    const perfId = `perf_s2_m1_${r.playerId.replace(/^player_/, '')}`;
    insPerf.run(perfId, m1Id, s2Id, r.playerId, r.teamId, r.eliminations, ratingObj.score, ratingObj.status, now);
  }

  // 5. Trigger 4-factor Season 2 valuation recalculation anchored on Season 2 purchase prices
  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: s2Id,
      matchId: m1Id,
      sourceType: 'AUTO_MATCH',
      actorUserId,
      actorName,
      now,
      triggerEvent: m1Id,
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  // 6. Audit record
  db.prepare(
    `INSERT OR REPLACE INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_2_MATCH_1_COMPLETED', 'match', ?, ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s2_m1_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId,
    actorName,
    m1Id,
    'Recorded SPL Season 2 Match 1: TEAM ACE 1–0 INTREPID ESPORTS (49–47 eliminations, 96 total, 9–8 in-game wins, MVP undeclared).',
    'Official Season 2 Match 1 import.',
    JSON.stringify({
      winnerTeamId: 'ace',
      aceEliminations: 49,
      intrepidEliminations: 47,
      totalEliminations: 96,
      rank1: { teamId: 'ace', wins: 9 },
      rank2: { teamId: 'intrepid', wins: 8 },
      mvpAwarded: null,
      valuationsUpdated,
    }),
    now
  );

  return {
    applied: true,
    tournamentStatus: 'LIVE',
    matchStatus: 'COMPLETED',
    winnerTeamId: 'ace',
    aceEliminations: 49,
    intrepidEliminations: 47,
    totalEliminations: 96,
    matchedCount: resolvedRows.length,
    unmatchedIgns,
    valuationsUpdated,
  };
}

export interface Season2Match2ResultSummary {
  applied: boolean;
  tournamentStatus: string;
  matchStatus: string;
  winnerTeamId: string;
  aceEliminations: number;
  intrepidEliminations: number;
  totalEliminations: number;
  aceDamage: number;
  intrepidDamage: number;
  totalDamage: number;
  matchedCount: number;
  valuationsUpdated: number;
}

const SEASON2_MATCH2_PLAYER_ROWS: ReadonlyArray<{
  playerId: string;
  teamId: 'ace' | 'intrepid';
  eliminations: number;
  assists: number;
  timesEliminated: number;
  damageDealt: number;
}> = [
  { playerId: 'player_sai', teamId: 'ace', eliminations: 13, assists: 13, timesEliminated: 7, damageDealt: 2569 },
  { playerId: 'player_harsh', teamId: 'ace', eliminations: 21, assists: 8, timesEliminated: 7, damageDealt: 3480 },
  { playerId: 'player_sreekar', teamId: 'ace', eliminations: 9, assists: 9, timesEliminated: 8, damageDealt: 2496 },
  { playerId: 'player_arpit', teamId: 'ace', eliminations: 5, assists: 11, timesEliminated: 7, damageDealt: 1289 },
  { playerId: 'player_manish', teamId: 'ace', eliminations: 19, assists: 14, timesEliminated: 6, damageDealt: 4014 },
  { playerId: 'player_vansh', teamId: 'intrepid', eliminations: 10, assists: 2, timesEliminated: 13, damageDealt: 2240 },
  { playerId: 'player_ankur', teamId: 'intrepid', eliminations: 11, assists: 3, timesEliminated: 14, damageDealt: 3379 },
  { playerId: 'player_deepak', teamId: 'intrepid', eliminations: 6, assists: 5, timesEliminated: 13, damageDealt: 1257 },
  { playerId: 'player_ajay', teamId: 'intrepid', eliminations: 4, assists: 3, timesEliminated: 14, damageDealt: 997 },
  { playerId: 'player_prashanth', teamId: 'intrepid', eliminations: 3, assists: 5, timesEliminated: 13, damageDealt: 1551 },
];

const SEASON2_MATCH2_NOTES =
  'Official Season 2 Match 2: TEAM ACE defeated INTREPID ESPORTS 67–34 eliminations (101 combined), 55–18 assists, 13,848–9,424 damage (23,272 combined), in-game wins 13–6. Series score: Team Ace 2–0 Intrepid Esports. Match MVP pending official announcement.';

/**
 * Records official SPL Season 2 Match 2 result idempotently without modifying Match 1,
 * Season 1 history, or Season 2 auctions, and recalculates 4-factor valuations.
 */
export function applySeason2Match2Result(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    syncValuations?: boolean;
  }
): Season2Match2ResultSummary {
  const s2Id = 'tour_spl_s2';
  const m2Id = 'match_s2_m2';
  const now = options?.now ?? '2026-12-23T10:15:00.000Z';
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Match 2 Official Import (v21)';

  const s2 = db.prepare(`SELECT id FROM tournaments WHERE id = ?`).get(s2Id) as { id: string } | undefined;
  if (!s2) {
    return {
      applied: false,
      tournamentStatus: 'MISSING',
      matchStatus: 'MISSING',
      winnerTeamId: 'ace',
      aceEliminations: 0,
      intrepidEliminations: 0,
      totalEliminations: 0,
      aceDamage: 0,
      intrepidDamage: 0,
      totalDamage: 0,
      matchedCount: 0,
      valuationsUpdated: 0,
    };
  }

  // Validate exact verified totals before committing
  const aceRows = SEASON2_MATCH2_PLAYER_ROWS.filter((r) => r.teamId === 'ace');
  const intRows = SEASON2_MATCH2_PLAYER_ROWS.filter((r) => r.teamId === 'intrepid');
  const aceElims = aceRows.reduce((s, r) => s + r.eliminations, 0);
  const intElims = intRows.reduce((s, r) => s + r.eliminations, 0);
  const aceDmg = aceRows.reduce((s, r) => s + r.damageDealt, 0);
  const intDmg = intRows.reduce((s, r) => s + r.damageDealt, 0);

  if (aceElims !== 67 || intElims !== 34 || aceDmg !== 13848 || intDmg !== 9424) {
    throw new Error('Season 2 Match 2 totals mismatch detected before persistence.');
  }

  // Ensure Match 2 is marked COMPLETED (winner: Team Ace; series now 2–0)
  db.prepare(
    `INSERT INTO matches (id, tournament_id, match_number, day, scheduled_at, format, status, published, team_a_id, team_b_id, winner_team_id, notes)
     VALUES (?, ?, 2, 1, 'Day 1 • Match 2 (23 Dec)', 'Best of 7', 'COMPLETED', 1, 'ace', 'intrepid', 'ace', ?)
     ON CONFLICT(id) DO UPDATE SET
       status = 'COMPLETED',
       published = 1,
       winner_team_id = 'ace',
       scheduled_at = excluded.scheduled_at,
       format = 'Best of 7',
       notes = excluded.notes`
  ).run(m2Id, s2Id, SEASON2_MATCH2_NOTES);

  db.prepare(
    `UPDATE tournaments
     SET status = 'LIVE',
         format = 'Best of 7 • First to 4 Wins',
         total_matches = 7,
         wins_to_championship = 4
     WHERE id = ? AND status != 'COMPLETED'`
  ).run(s2Id);

  // Idempotently replace ONLY Match 2 performances (never touching Match 1 or MVP awards)
  db.prepare(`DELETE FROM match_player_performances WHERE match_id = ?`).run(m2Id);
  db.prepare(`DELETE FROM mvp_awards WHERE match_id = ?`).run(m2Id);

  const perfInputs = SEASON2_MATCH2_PLAYER_ROWS.map((r) => ({
    playerId: r.playerId,
    teamId: r.teamId,
    eliminations: r.eliminations,
    damageDealt: r.damageDealt,
    damageTaken: null,
    timesEliminated: r.timesEliminated,
    assists: r.assists,
    survivalTimeSeconds: null,
    placementContribution: null,
  }));

  const ratings = computeNormalizedMatchRatings(perfInputs, 'ace', 'COMPLETED', true);
  const insPerf = db.prepare(
    `INSERT INTO match_player_performances (
      id, match_id, tournament_id, player_id, team_id,
      eliminations, damage_dealt, damage_taken, times_eliminated,
      assists, survival_time_seconds, placement_contribution,
      match_rating, rating_status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?, ?, ?)`
  );

  for (const r of perfInputs) {
    const ratingObj = ratings[r.playerId] ?? { score: null, status: 'PENDING' };
    const perfId = `perf_s2_m2_${r.playerId.replace(/^player_/, '')}`;
    insPerf.run(
      perfId,
      m2Id,
      s2Id,
      r.playerId,
      r.teamId,
      r.eliminations,
      r.damageDealt,
      r.timesEliminated,
      r.assists,
      ratingObj.score,
      ratingObj.status,
      now
    );
  }

  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: s2Id,
      matchId: m2Id,
      sourceType: 'AUTO_MATCH',
      actorUserId,
      actorName,
      now,
      triggerEvent: m2Id,
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  db.prepare(
    `INSERT OR REPLACE INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_2_MATCH_2_COMPLETED', 'match', ?, ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s2_m2_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId,
    actorName,
    m2Id,
    'Recorded SPL Season 2 Match 2: TEAM ACE 2–0 INTREPID ESPORTS (67–34 kills, 101 total; 13,848–9,424 dmg, 23,272 total; 13–6 wins, MVP undeclared).',
    'Official Season 2 Match 2 import.',
    JSON.stringify({
      winnerTeamId: 'ace',
      aceEliminations: aceElims,
      intrepidEliminations: intElims,
      totalEliminations: aceElims + intElims,
      aceDamage: aceDmg,
      intrepidDamage: intDmg,
      totalDamage: aceDmg + intDmg,
      inGameWins: { ace: 13, intrepid: 6 },
      mvpAwarded: null,
      valuationsUpdated,
    }),
    now
  );

  return {
    applied: true,
    tournamentStatus: 'LIVE',
    matchStatus: 'COMPLETED',
    winnerTeamId: 'ace',
    aceEliminations: aceElims,
    intrepidEliminations: intElims,
    totalEliminations: aceElims + intElims,
    aceDamage: aceDmg,
    intrepidDamage: intDmg,
    totalDamage: aceDmg + intDmg,
    matchedCount: perfInputs.length,
    valuationsUpdated,
  };
}

export interface Season2MvpsSummary {
  applied: boolean;
  match1MvpId: string;
  match2MvpId: string;
  valuationsUpdated: number;
}

/**
 * Records official SPL Season 2 Match MVPs (Match 1: Sreekar, Match 2: Harsh) idempotently,
 * preserves all Match 1 & Match 2 eliminations/telemetry and Season 1 history, and recalculates
 * 4-factor market valuations with Match MVP factor (15%) active.
 */
export function applySeason2Match1And2Mvps(
  db: DatabaseSync,
  options?: {
    actorUserId?: string;
    actorName?: string;
    now?: string;
    syncValuations?: boolean;
  }
): Season2MvpsSummary {
  const s2Id = 'tour_spl_s2';
  const m1Id = 'match_s2_m1';
  const m2Id = 'match_s2_m2';
  const now = options?.now ?? '2026-12-23T10:20:00.000Z';
  const actorUserId = options?.actorUserId ?? 'system';
  const actorName = options?.actorName ?? 'Season 2 Match 1 & 2 MVP Awards (v22)';

  const m1 = db.prepare(`SELECT id FROM matches WHERE id = ? AND tournament_id = ?`).get(m1Id, s2Id);
  const m2 = db.prepare(`SELECT id FROM matches WHERE id = ? AND tournament_id = ?`).get(m2Id, s2Id);
  if (!m1 || !m2) {
    return {
      applied: false,
      match1MvpId: 'player_sreekar',
      match2MvpId: 'player_harsh',
      valuationsUpdated: 0,
    };
  }

  db.prepare(`DELETE FROM mvp_awards WHERE match_id IN (?, ?)`).run(m1Id, m2Id);
  const insMvp = db.prepare(
    `INSERT INTO mvp_awards (id, match_id, tournament_id, player_id, awarded_at) VALUES (?, ?, ?, ?, ?)`
  );
  insMvp.run('mvp_s2_m1_sreekar', m1Id, s2Id, 'player_sreekar', now);
  insMvp.run('mvp_s2_m2_harsh', m2Id, s2Id, 'player_harsh', now);

  db.prepare(`UPDATE matches SET notes = ? WHERE id = ?`).run(
    'Official Season 2 Match 1: TEAM ACE defeated INTREPID ESPORTS 49–47 eliminations (96 combined; Rank #1 ACE [9 wins] vs Rank #2 INTREPID [8 wins]). Official Match 1 MVP: Sreekar (TAxDusTieFTR).',
    m1Id
  );
  db.prepare(`UPDATE matches SET notes = ? WHERE id = ?`).run(
    'Official Season 2 Match 2: TEAM ACE defeated INTREPID ESPORTS 67–34 eliminations (101 combined), 55–18 assists, 13,848–9,424 damage (23,272 combined), in-game wins 13–6. Series score: Team Ace 2–0. Official Match 2 MVP: Harsh (CoolHarshOP).',
    m2Id
  );

  let valuationsUpdated = 0;
  if (options?.syncValuations !== false) {
    const syncRes = syncAutoPublishedValuations(db, {
      tournamentId: s2Id,
      matchId: m2Id,
      sourceType: 'AUTO_RECALC',
      actorUserId,
      actorName,
      now,
      triggerEvent: 'S2_M1_M2_MVPS',
    });
    valuationsUpdated = syncRes.updatedCount;
  }

  db.prepare(
    `INSERT OR REPLACE INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
     VALUES (?, ?, ?, 'SEASON_2_M1_M2_MVPS_ASSIGNED', 'tournament', ?, ?, ?, NULL, ?, ?)`
  ).run(
    `audit_s2_mvps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId,
    actorName,
    s2Id,
    'Assigned Official SPL Season 2 Match MVP awards: Match 1 MVP = Sreekar, Match 2 MVP = Harsh; recalculated 4-factor valuations.',
    'Official Season 2 Match 1 & Match 2 MVP announcement.',
    JSON.stringify({
      match1MvpId: 'player_sreekar',
      match2MvpId: 'player_harsh',
      valuationsUpdated,
    }),
    now
  );

  return {
    applied: true,
    match1MvpId: 'player_sreekar',
    match2MvpId: 'player_harsh',
    valuationsUpdated,
  };
}
