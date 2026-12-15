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
  matchType: 'exact' | 'case_insensitive' | 'verified_alias' | 'unmatched';
}

export interface ImportedScreenshotPlayerRow {
  inputIgn: string;
  eliminations: number;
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
