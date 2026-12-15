import type {
  AdminAuditLogEntry,
  GameAnalyticsState,
  GameMatch,
  GamePlayer,
  PlayerMatchStats,
  RatingAlgorithmVersion,
  RatingConfig,
  RatingOverrideRecord,
  RatingWeights,
} from '../types/gameAnalytics';

export const GAME_ANALYTICS_STORAGE_KEY = 'sapl_game_analytics_v1';
export const GAME_ANALYTICS_SCHEMA_VERSION = 2;

export const DEFAULT_RATING_WEIGHTS: RatingWeights = {
  eliminations: 30,
  damageDealt: 25,
  survivalPlacement: 15,
  assistsContribution: 15,
  survivalEfficiency: 10,
  matchWin: 5,
};

export const DEFAULT_RATING_CONFIG: RatingConfig = {
  algorithmVersion: 'v1.0.0',
  minDataWeightPct: 50,
  weights: { ...DEFAULT_RATING_WEIGHTS },
};

export const OFFICIAL_TEAMS: GameAnalyticsState['teams'] = {
  ace: {
    id: 'ace',
    name: 'TEAM ACE',
    shortName: 'ACE',
    accentHex: '#A855F7',
  },
  intrepid: {
    id: 'intrepid',
    name: 'INTREPID ESPORTS',
    shortName: 'INTREPID',
    accentHex: '#EF4444',
  },
};

export const OFFICIAL_PLAYERS: GamePlayer[] = [
  {
    id: 'player_vansh',
    name: 'Vansh',
    ign: 'OG VANSH',
    teamId: 'ace',
    avatar: '/assets/aistudio/Vansh_5f974b7b.jpeg',
  },
  {
    id: 'player_prashanth',
    name: 'Prashanth',
    ign: 'Daddy Prashu',
    teamId: 'ace',
    avatar: '/assets/aistudio/Prashu_7963a921.jpeg',
  },
  {
    id: 'player_sreekar',
    name: 'Sreekar',
    ign: 'Shadryx Playz',
    teamId: 'ace',
    avatar: '/assets/aistudio/WhatsApp_Image_2026-12-13_at_11.35.13_PM_2ead9b30.jpeg',
  },
  {
    id: 'player_arpit',
    name: 'Arpit',
    ign: 'TAxUNB10',
    teamId: 'ace',
    avatar: '/assets/aistudio/Arpit_1c70a85f.jpeg',
  },
  {
    id: 'player_sai',
    name: 'Sai',
    ign: 'TAxKaBooM',
    teamId: 'ace',
    avatar: '/assets/aistudio/Sai_3c009faf.jpeg',
  },
  {
    id: 'player_ajay',
    name: 'Ajay',
    ign: 'TAxAjuu',
    teamId: 'intrepid',
    avatar: '/assets/aistudio/Ajay_1b1dcda7.jpeg',
  },
  {
    id: 'player_ankur',
    name: 'Ankur',
    ign: 'TAxAnKuR',
    teamId: 'intrepid',
    avatar: '/assets/aistudio/Ankur_79b78d4c.jpeg',
  },
  {
    id: 'player_manish',
    name: 'Manish',
    ign: 'Daddy Manish',
    teamId: 'intrepid',
    avatar: '/assets/aistudio/Manish_a2dabca9.jpeg',
  },
  {
    id: 'player_harsh',
    name: 'Harsh',
    ign: 'CoolharshOP',
    teamId: 'intrepid',
    avatar: '/assets/aistudio/Harsh_15613f05.jpeg',
  },
  {
    id: 'player_deepak',
    name: 'Deepak',
    ign: 'TAxDeepxMETA',
    teamId: 'intrepid',
    avatar: '/assets/aistudio/Deepak_553bfc61.jpeg',
  },
];

export function createEmptyPlayerStats(): PlayerMatchStats[] {
  return OFFICIAL_PLAYERS.map((p) => ({
    playerId: p.id,
    eliminations: null,
    damageDealt: null,
    timesEliminated: null,
    damageTaken: null,
    assists: null,
    survivalTimeSeconds: null,
    placementContribution: null,
  }));
}

function getDayForMatch(matchNumber: number): 1 | 2 | 3 {
  if (matchNumber <= 3) return 1;
  if (matchNumber <= 6) return 2;
  return 3;
}

export function createSeedMatches(): GameMatch[] {
  const match1Stats: PlayerMatchStats[] = [
    { playerId: 'player_vansh', eliminations: 8, damageDealt: 3304, timesEliminated: 11, damageTaken: 3046, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_prashanth', eliminations: 13, damageDealt: 2330, timesEliminated: 11, damageTaken: 2046, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sreekar', eliminations: 16, damageDealt: 3718, timesEliminated: 9, damageTaken: 2977, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_arpit', eliminations: 6, damageDealt: 1411, timesEliminated: 11, damageTaken: 2367, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sai', eliminations: 11, damageDealt: 2862, timesEliminated: 11, damageTaken: 2911, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ajay', eliminations: 5, damageDealt: 1617, timesEliminated: 11, damageTaken: 2711, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ankur', eliminations: 13, damageDealt: 3408, timesEliminated: 12, damageTaken: 2124, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_manish', eliminations: 11, damageDealt: 3075, timesEliminated: 11, damageTaken: 3101, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_harsh', eliminations: 15, damageDealt: 3128, timesEliminated: 12, damageTaken: 2956, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_deepak', eliminations: 8, damageDealt: 2055, timesEliminated: 10, damageTaken: 2895, assists: null, survivalTimeSeconds: null, placementContribution: null },
  ];

  const match2Stats: PlayerMatchStats[] = [
    { playerId: 'player_vansh', eliminations: 15, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_prashanth', eliminations: 6, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sreekar', eliminations: 15, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_arpit', eliminations: 6, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sai', eliminations: 7, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ajay', eliminations: 5, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ankur', eliminations: 16, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_manish', eliminations: 11, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_harsh', eliminations: 16, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_deepak', eliminations: 9, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
  ];

  const match3Stats: PlayerMatchStats[] = [
    { playerId: 'player_vansh', eliminations: 16, damageDealt: 3795, timesEliminated: null, damageTaken: null, assists: 15, survivalTimeSeconds: 2050, placementContribution: null },
    { playerId: 'player_prashanth', eliminations: 2, damageDealt: 677, timesEliminated: null, damageTaken: null, assists: 9, survivalTimeSeconds: 1914, placementContribution: null },
    { playerId: 'player_sreekar', eliminations: 20, damageDealt: 2509, timesEliminated: null, damageTaken: null, assists: 4, survivalTimeSeconds: 1777, placementContribution: null },
    { playerId: 'player_arpit', eliminations: 4, damageDealt: 1962, timesEliminated: null, damageTaken: null, assists: 10, survivalTimeSeconds: 1928, placementContribution: null },
    { playerId: 'player_sai', eliminations: 13, damageDealt: 2914, timesEliminated: null, damageTaken: null, assists: 12, survivalTimeSeconds: 1988, placementContribution: null },
    { playerId: 'player_ajay', eliminations: 8, damageDealt: 2333, timesEliminated: null, damageTaken: null, assists: 14, survivalTimeSeconds: 1980, placementContribution: null },
    { playerId: 'player_manish', eliminations: 7, damageDealt: 2015, timesEliminated: null, damageTaken: null, assists: 9, survivalTimeSeconds: 1677, placementContribution: null },
    { playerId: 'player_ankur', eliminations: 12, damageDealt: 2832, timesEliminated: null, damageTaken: null, assists: 11, survivalTimeSeconds: 1894, placementContribution: null },
    { playerId: 'player_harsh', eliminations: 12, damageDealt: 2927, timesEliminated: null, damageTaken: null, assists: 9, survivalTimeSeconds: 1755, placementContribution: null },
    { playerId: 'player_deepak', eliminations: 9, damageDealt: 1865, timesEliminated: null, damageTaken: null, assists: 9, survivalTimeSeconds: 1912, placementContribution: null },
  ];

  const match4Stats: PlayerMatchStats[] = [
    { playerId: 'player_vansh', eliminations: 14, damageDealt: 4111, timesEliminated: 8, damageTaken: 2983, assists: 5, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_prashanth', eliminations: 7, damageDealt: 2016, timesEliminated: 7, damageTaken: 2107, assists: 10, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sreekar', eliminations: 15, damageDealt: 3553, timesEliminated: 9, damageTaken: 2941, assists: 6, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_arpit', eliminations: 3, damageDealt: 2348, timesEliminated: 7, damageTaken: 1799, assists: 14, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sai', eliminations: 3, damageDealt: 1544, timesEliminated: 12, damageTaken: 3636, assists: 11, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ajay', eliminations: 6, damageDealt: 1365, timesEliminated: 7, damageTaken: 2518, assists: 8, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ankur', eliminations: 11, damageDealt: 4154, timesEliminated: 7, damageTaken: 1777, assists: 15, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_manish', eliminations: 7, damageDealt: 1997, timesEliminated: 11, damageTaken: 3304, assists: 9, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_harsh', eliminations: 9, damageDealt: 3641, timesEliminated: 9, damageTaken: 3436, assists: 11, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_deepak', eliminations: 10, damageDealt: 2299, timesEliminated: 8, damageTaken: 2544, assists: 10, survivalTimeSeconds: null, placementContribution: null },
  ];

  const match5Stats: PlayerMatchStats[] = [
    { playerId: 'player_vansh', eliminations: 10, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_prashanth', eliminations: 5, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sreekar', eliminations: 9, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_arpit', eliminations: 9, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_sai', eliminations: 11, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ajay', eliminations: 6, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_ankur', eliminations: 6, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_manish', eliminations: null, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_harsh', eliminations: 7, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
    { playerId: 'player_deepak', eliminations: 4, damageDealt: null, timesEliminated: null, damageTaken: null, assists: null, survivalTimeSeconds: null, placementContribution: null },
  ];

  const matches: GameMatch[] = [
    {
      id: 'match_1',
      matchNumber: 1,
      day: 1,
      scheduledDayLabel: 'Day 1 • Match 1',
      status: 'COMPLETED',
      published: true,
      winnerId: 'ace',
      mvpPlayerIds: ['player_sreekar'],
      date: 'Day 1',
      notes: 'Opening match of the series. Sreekar dominated with 16 eliminations and 3,718 damage.',
      screenshots: [],
      playerStats: match1Stats,
    },
    {
      id: 'match_2',
      matchNumber: 2,
      day: 1,
      scheduledDayLabel: 'Day 1 • Match 2',
      status: 'COMPLETED',
      published: true,
      winnerId: 'intrepid',
      mvpPlayerIds: ['player_harsh'],
      date: 'Day 1',
      notes: 'INTREPID ESPORTS leveled the series 1–1. Official Match MVP: Harsh (CoolharshOP) — 16 eliminations. Damage telemetry pending.',
      screenshots: [],
      playerStats: match2Stats,
    },
    {
      id: 'match_3',
      matchNumber: 3,
      day: 1,
      scheduledDayLabel: 'Rescheduled • Day 2',
      status: 'COMPLETED',
      published: true,
      winnerId: 'ace',
      mvpPlayerIds: ['player_sreekar'],
      date: 'Rescheduled • Day 2',
      notes: 'Team Ace won Match 3 (Rank 1: Team Ace — 10 wins; Rank 2: INTREPID ESPORTS — 9 wins), taking a 2–1 series lead. Official Match MVP: Sreekar (Shadryx Playz) — 20 eliminations.',
      screenshots: [],
      playerStats: match3Stats,
    },
    {
      id: 'match_4',
      matchNumber: 4,
      day: 2,
      scheduledDayLabel: 'Day 2 • Match 4',
      status: 'COMPLETED',
      published: true,
      winnerId: 'ace',
      mvpPlayerIds: ['player_sreekar'],
      date: 'Day 2 • Match 4',
      notes: 'Team Ace won Match 4 (Screenshot lobby slots: Rank 1 Team 2 — 10 wins [Team Ace]; Rank 2 Team 1 — 9 wins [INTREPID ESPORTS]), taking a 3–1 series lead. Official Match MVP: Sreekar (Shadryx Playz) — 15 eliminations.',
      screenshots: [],
      playerStats: match4Stats,
    },
    {
      id: 'match_5',
      matchNumber: 5,
      day: 2,
      scheduledDayLabel: 'Day 2 • Match 5 (Championship)',
      status: 'COMPLETED',
      published: true,
      winnerId: 'ace',
      mvpPlayerIds: ['player_sai'],
      date: 'Day 2 • Match 5',
      notes: 'CHAMPIONSHIP CLINCHER: Team Ace won Match 5 to capture Season 1 (Best of 7, Final 4–1). Official Match MVP: Sai (TAxKaBooM) — 11 eliminations. Match 5 damage telemetry is unavailable; Daddy Manish eliminations obscured in screenshot (stored as N/A).',
      screenshots: [],
      playerStats: match5Stats,
    },
  ];

  for (let n = 6; n <= 7; n++) {
    const day = getDayForMatch(n);
    matches.push({
      id: `match_${n}`,
      matchNumber: n,
      day,
      scheduledDayLabel: `Not Required • Match ${n}`,
      status: 'NOT_PLAYED',
      published: true,
      winnerId: null,
      mvpPlayerIds: [],
      date: 'Not Required',
      notes: 'NOT PLAYED / NOT REQUIRED — Series decided 4–1 in Best of 7 after Match 5.',
      screenshots: [],
      playerStats: createEmptyPlayerStats(),
    });
  }

  return matches;
}

export function createInitialGameAnalyticsState(): GameAnalyticsState {
  const initialVersion: RatingAlgorithmVersion = {
    version: DEFAULT_RATING_CONFIG.algorithmVersion,
    createdAt: '2026-12-14T00:00:00.000Z',
    note: 'Official SAPL weighted normalization model (30/25/15/15/10/5, min 50% active weight)',
    minDataWeightPct: DEFAULT_RATING_CONFIG.minDataWeightPct,
    weights: { ...DEFAULT_RATING_WEIGHTS },
  };

  return {
    schemaVersion: GAME_ANALYTICS_SCHEMA_VERSION,
    tournamentName: 'Team Ace vs INTREPID ESPORTS',
    gameTitle: 'BGMI',
    formatLabel: 'Best of 7 • First to 4 Wins',
    totalMatches: 7,
    winsToChampionship: 4,
    teams: structuredClone(OFFICIAL_TEAMS),
    players: structuredClone(OFFICIAL_PLAYERS),
    matches: createSeedMatches(),
    ratingConfig: structuredClone(DEFAULT_RATING_CONFIG),
    ratingVersions: [initialVersion],
    ratingOverrides: [],
    auditLogs: [],
  };
}

function sanitizeNullableMetric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

/**
 * Validates and migrates restored analytics state safely from schema v1 or v2,
 * ensuring permanent IDs, no duplicate player rows, exact official IGNs on v1->v2 migration,
 * and Harsh's verified Match 2 MVP record.
 */
export function normalizeGameAnalyticsState(raw: unknown): GameAnalyticsState {
  const fallback = createInitialGameAnalyticsState();
  if (!raw || typeof raw !== 'object') return fallback;

  const candidate = raw as Partial<GameAnalyticsState>;
  if (!Array.isArray(candidate.matches) || (candidate.matches.length !== 7 && candidate.matches.length !== 9)) {
    return fallback;
  }

  const isLegacyV1 = (candidate.schemaVersion ?? 1) < 2;
  const officialPlayerIds = new Set(OFFICIAL_PLAYERS.map((p) => p.id));

  // Preserve custom admin player edits (avatar/name/IGN) while syncing v1 IGN updates cleanly
  const players: GamePlayer[] = OFFICIAL_PLAYERS.map((seedPlayer) => {
    const existing = Array.isArray(candidate.players)
      ? candidate.players.find((p) => p && p.id === seedPlayer.id)
      : undefined;
    if (!existing) return seedPlayer;

    return {
      ...seedPlayer,
      name:
        typeof existing.name === 'string' && existing.name.trim().length > 0
          ? existing.name.trim()
          : seedPlayer.name,
      ign: isLegacyV1
        ? seedPlayer.ign
        : typeof existing.ign === 'string' && existing.ign.trim().length > 0
        ? existing.ign.trim()
        : seedPlayer.ign,
      avatar:
        typeof existing.avatar === 'string' && existing.avatar.length > 0
          ? existing.avatar
          : seedPlayer.avatar,
    };
  });

  const normalizedMatches: GameMatch[] = fallback.matches.map((seedMatch) => {
    const found = candidate.matches?.find(
      (m) => m && (m.id === seedMatch.id || m.matchNumber === seedMatch.matchNumber)
    );
    if (!found) return seedMatch;

    const status =
      found.status === 'COMPLETED' ||
      found.status === 'POSTPONED' ||
      found.status === 'UPCOMING' ||
      found.status === 'NOT_PLAYED'
        ? found.status
        : seedMatch.status;

    const published = typeof found.published === 'boolean' ? found.published : true;

    const winnerId =
      status === 'COMPLETED' && (found.winnerId === 'ace' || found.winnerId === 'intrepid')
        ? found.winnerId
        : null;

    const dedupedStatsMap = new Map<string, PlayerMatchStats>();
    if (Array.isArray(found.playerStats)) {
      for (const row of found.playerStats) {
        if (row && typeof row.playerId === 'string' && officialPlayerIds.has(row.playerId)) {
          dedupedStatsMap.set(row.playerId, {
            playerId: row.playerId,
            eliminations: sanitizeNullableMetric(row.eliminations),
            damageDealt: sanitizeNullableMetric(row.damageDealt),
            timesEliminated: sanitizeNullableMetric(row.timesEliminated),
            damageTaken: sanitizeNullableMetric(row.damageTaken),
            assists: sanitizeNullableMetric(row.assists),
            survivalTimeSeconds: sanitizeNullableMetric(row.survivalTimeSeconds),
            placementContribution: sanitizeNullableMetric(row.placementContribution),
          });
        }
      }
    }

    const playerStats: PlayerMatchStats[] = OFFICIAL_PLAYERS.map((p) => {
      return (
        dedupedStatsMap.get(p.id) ?? {
          playerId: p.id,
          eliminations: null,
          damageDealt: null,
          timesEliminated: null,
          damageTaken: null,
          assists: null,
          survivalTimeSeconds: null,
          placementContribution: null,
        }
      );
    });

    let mvpPlayerIds = Array.isArray(found.mvpPlayerIds)
      ? Array.from(
          new Set(
            found.mvpPlayerIds.filter((id): id is string => typeof id === 'string' && officialPlayerIds.has(id))
          )
        )
      : [];

    // Migrate Match 2 empty v1 MVP cleanly to Harsh (CoolharshOP)
    if (isLegacyV1 && seedMatch.id === 'match_2' && mvpPlayerIds.length === 0 && status === 'COMPLETED') {
      mvpPlayerIds = ['player_harsh'];
    }

    const screenshots = Array.isArray(found.screenshots)
      ? found.screenshots.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, 6)
      : [];

    return {
      ...seedMatch,
      status,
      published,
      winnerId,
      mvpPlayerIds: status === 'COMPLETED' ? mvpPlayerIds : [],
      date: typeof found.date === 'string' ? found.date : seedMatch.date,
      notes:
        isLegacyV1 && seedMatch.id === 'match_2'
          ? seedMatch.notes
          : typeof found.notes === 'string'
          ? found.notes
          : seedMatch.notes,
      screenshots,
      playerStats,
    };
  });

  normalizedMatches.sort((a, b) => a.matchNumber - b.matchNumber);

  // Validate RatingConfig
  const rawWeights = candidate.ratingConfig?.weights;
  const ratingConfig: RatingConfig =
    rawWeights &&
    typeof rawWeights.eliminations === 'number' &&
    typeof rawWeights.damageDealt === 'number'
      ? {
          algorithmVersion: candidate.ratingConfig?.algorithmVersion || DEFAULT_RATING_CONFIG.algorithmVersion,
          minDataWeightPct:
            typeof candidate.ratingConfig?.minDataWeightPct === 'number'
              ? Math.max(10, Math.min(100, candidate.ratingConfig.minDataWeightPct))
              : DEFAULT_RATING_CONFIG.minDataWeightPct,
          weights: {
            eliminations: Math.max(0, rawWeights.eliminations),
            damageDealt: Math.max(0, rawWeights.damageDealt),
            survivalPlacement: Math.max(0, rawWeights.survivalPlacement ?? 15),
            assistsContribution: Math.max(0, rawWeights.assistsContribution ?? 15),
            survivalEfficiency: Math.max(0, rawWeights.survivalEfficiency ?? 10),
            matchWin: Math.max(0, rawWeights.matchWin ?? 5),
          },
        }
      : fallback.ratingConfig;

  const ratingVersions: RatingAlgorithmVersion[] =
    Array.isArray(candidate.ratingVersions) && candidate.ratingVersions.length > 0
      ? candidate.ratingVersions
      : fallback.ratingVersions;

  const validMatchIds = new Set(normalizedMatches.map((m) => m.id));
  const ratingOverrides: RatingOverrideRecord[] = Array.isArray(candidate.ratingOverrides)
    ? candidate.ratingOverrides.filter(
        (o) =>
          o &&
          validMatchIds.has(o.matchId) &&
          officialPlayerIds.has(o.playerId) &&
          typeof o.overrideRating === 'number' &&
          o.overrideRating >= 0 &&
          o.overrideRating <= 10 &&
          typeof o.reason === 'string' &&
          o.reason.trim().length > 0
      )
    : [];

  const auditLogs: AdminAuditLogEntry[] = Array.isArray(candidate.auditLogs)
    ? candidate.auditLogs.slice(-100)
    : [];

  return {
    ...fallback,
    players,
    matches: normalizedMatches,
    ratingConfig,
    ratingVersions,
    ratingOverrides,
    auditLogs,
  };
}

export function loadGameAnalyticsState(): GameAnalyticsState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createInitialGameAnalyticsState();
    }
    const raw = window.localStorage.getItem(GAME_ANALYTICS_STORAGE_KEY);
    if (!raw) return createInitialGameAnalyticsState();
    return normalizeGameAnalyticsState(JSON.parse(raw));
  } catch {
    return createInitialGameAnalyticsState();
  }
}

export function saveGameAnalyticsState(state: GameAnalyticsState): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return false;
    }
    window.localStorage.setItem(
      GAME_ANALYTICS_STORAGE_KEY,
      JSON.stringify(normalizeGameAnalyticsState(state))
    );
    return true;
  } catch {
    return false;
  }
}
