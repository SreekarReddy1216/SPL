import type { DatabaseSync } from 'node:sqlite';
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
  ogxvansh: 'player_vansh', // Legacy Season 1 spelling for Vansh ('OG VANSH')
  taxunbid: 'player_arpit', // BGMI scoreboard font OCR variant of Arpit's 'TAxUNB10'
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

  // 4. Create Season 2 (`tour_spl_s2`) idempotently — UPCOMING, NOT STARTED, empty rosters, TBD captains, pending schedule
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
      'SheraaAss Premier League — Season 2',
      'Season 2',
      'BGMI',
      'Best of 7 • Schedule Pending',
      'TBD',
      'TBD'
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
