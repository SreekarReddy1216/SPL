export type GameTeamId = 'ace' | 'intrepid';

export type GameMatchStatus = 'COMPLETED' | 'POSTPONED' | 'UPCOMING' | 'NOT_PLAYED';

export type RatingCategory =
  | 'Elite'
  | 'Excellent'
  | 'Good'
  | 'Average'
  | 'Needs Improvement'
  | 'Pending';

export interface GameTeam {
  id: GameTeamId;
  name: string;
  shortName: string;
  accentHex: string;
  logo?: string;
}

export interface GamePlayer {
  id: string;
  name: string;
  ign: string;
  teamId: GameTeamId;
  avatar: string;
  role?: string;
}

/**
 * Null indicates telemetry has not yet been recorded (must render as "N/A", never 0).
 */
export interface PlayerMatchStats {
  playerId: string;
  eliminations: number | null;
  damageDealt: number | null;
  timesEliminated: number | null;
  damageTaken: number | null;
  assists: number | null;
  survivalTimeSeconds: number | null;
  placementContribution: number | null;
}

export interface GameMatch {
  id: string;
  matchNumber: number; // 1..9
  day: 1 | 2 | 3;
  scheduledDayLabel: string;
  status: GameMatchStatus;
  published: boolean;
  winnerId: GameTeamId | null;
  mvpPlayerIds: string[];
  date: string;
  notes: string;
  screenshots: string[];
  playerStats: PlayerMatchStats[];
}

export interface RatingWeights {
  eliminations: number; // default 30
  damageDealt: number; // default 25
  survivalPlacement: number; // default 15
  assistsContribution: number; // default 15
  survivalEfficiency: number; // default 10
  matchWin: number; // default 5
}

export interface RatingConfig {
  algorithmVersion: string;
  minDataWeightPct: number; // minimum active weight % required to publish rating (default 50)
  weights: RatingWeights;
}

export interface RatingAlgorithmVersion {
  version: string;
  createdAt: string;
  note: string;
  minDataWeightPct: number;
  weights: RatingWeights;
}

export interface RatingOverrideRecord {
  matchId: string;
  playerId: string;
  overrideRating: number; // 0.0 - 10.0
  reason: string;
  updatedAt: string;
  algorithmVersionAtOverride: string;
}

export interface AdminAuditLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'MATCH_SAVED'
    | 'MATCH_STATUS_CHANGED'
    | 'MATCH_CLEARED'
    | 'PLAYER_UPDATED'
    | 'RATING_CONFIG_UPDATED'
    | 'RATING_OVERRIDE_SET'
    | 'RATING_OVERRIDE_CLEARED'
    | 'SEED_RESTORED';
  targetId: string;
  summary: string;
  reason?: string;
}

export interface MatchPlayerRating {
  matchId: string;
  playerId: string;
  status: 'RATED' | 'PENDING' | 'OVERRIDDEN';
  calculatedScore: number | null; // 0.0 - 10.0 rounded to 1 decimal
  effectiveScore: number | null; // override or calculated
  category: RatingCategory;
  activeWeightPct: number; // % of weights backed by non-null match data
  isOverridden: boolean;
  overrideReason: string | null;
  algorithmVersion: string;
}

export interface GameAnalyticsState {
  schemaVersion: number;
  tournamentName: string;
  gameTitle: string;
  formatLabel: string;
  totalMatches: number;
  winsToChampionship: number;
  teams: {
    ace: GameTeam;
    intrepid: GameTeam;
  };
  players: GamePlayer[];
  matches: GameMatch[];
  ratingConfig: RatingConfig;
  ratingVersions: RatingAlgorithmVersion[];
  ratingOverrides: RatingOverrideRecord[];
  auditLogs: AdminAuditLogEntry[];
}

export interface PlayerMatchLogEntry {
  matchId: string;
  matchNumber: number;
  status: GameMatchStatus;
  published: boolean;
  winnerId: GameTeamId | null;
  isMvp: boolean;
  eliminations: number | null;
  damageDealt: number | null;
  timesEliminated: number | null;
  damageTaken: number | null;
  assists: number | null;
  survivalTimeSeconds: number | null;
  placementContribution: number | null;
  rating: MatchPlayerRating;
}

export interface PlayerAggregatedStats {
  player: GamePlayer;
  teamName: string;
  matchesPlayed: number;
  matchesRated: number;
  elimSampleCount: number;
  damageDealtSampleCount: number;
  damageTakenSampleCount: number;
  timesEliminatedSampleCount: number;
  kdSampleCount: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  totalDamageTaken: number | null;
  totalTimesEliminated: number | null;
  totalAssists: number | null;
  avgEliminations: number | null;
  avgDamageDealt: number | null;
  kdRatio: number | null;
  mvpCount: number;
  highestEliminations: number | null;
  highestDamageDealt: number | null;
  avgRating: number | null;
  ratingCategory: RatingCategory;
  highestRating: number | null;
  lowestRating: number | null;
  bestMatchNumber: number | null;
  bestMatchRating: number | null;
  ratingTrend: number | null; // latest rated match minus earlier avg rated match
  consistencyScore: number | null;
  elimStdDev: number | null;
  improvementDelta: number | null;
  matchLogs: PlayerMatchLogEntry[];
}

export interface LeaderboardEntry {
  rank: number;
  player: GamePlayer;
  teamName: string;
  matchesPlayed: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  avgEliminations: number | null;
  avgDamageDealt: number | null;
  avgRating: number | null;
  ratingCategory: RatingCategory;
  kdRatio: number | null;
  mvpCount: number;
}

export interface MatchSummaryCard {
  match: GameMatch;
  aceEliminations: number | null;
  intrepidEliminations: number | null;
  totalEliminations: number | null;
  aceDamageDealt: number | null;
  intrepidDamageDealt: number | null;
  totalDamageDealt: number | null;
  aceAvgRating: number | null;
  intrepidAvgRating: number | null;
  hasCompleteDamage: boolean;
  topElimPerformers: { player: GamePlayer; eliminations: number }[];
  mvpPlayers: GamePlayer[];
  playerRatings: Record<string, MatchPlayerRating>;
}

export interface TeamAggregatedStats {
  team: GameTeam;
  wins: number;
  losses: number;
  winRatePct: number | null;
  matchesCompleted: number;
  totalEliminations: number | null;
  elimSampleMatches: number;
  avgEliminationsPerMatch: number | null;
  totalDamageDealt: number | null;
  totalDamageTaken: number | null;
  damageSampleMatches: number;
  avgDamagePerMatch: number | null;
  avgRating: number | null;
  ratedPlayerSamples: number;
  mvpCount: number;
  playerContributions: {
    player: GamePlayer;
    eliminations: number | null;
    elimSharePct: number | null;
    damageDealt: number | null;
    damageSharePct: number | null;
    avgRating: number | null;
  }[];
}

export interface SeriesOverview {
  aceWins: number;
  intrepidWins: number;
  completedMatches: number;
  postponedMatches: number;
  upcomingMatches: number;
  notPlayedMatches?: number;
  remainingMatches: number;
  totalMatches: number;
  winsToChampionship: number;
  championTeamId: GameTeamId | null;
  totalEliminations: number | null;
  aceTotalEliminations: number | null;
  intrepidTotalEliminations: number | null;
  totalDamageDealt: number | null;
  damageSampleMatches: number;
  mvpLeaders: PlayerAggregatedStats[];
  highestRatedPlayers: PlayerAggregatedStats[];
  highestElimPlayer: PlayerAggregatedStats | null;
  highestDamagePlayer: PlayerAggregatedStats | null;
}
