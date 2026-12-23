export type UserRole = 'ADMIN' | 'VIEWER';

export type TournamentStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'ARCHIVED';
export type AuctionSessionStatus = 'PENDING' | 'LIVE' | 'COMPLETED';
export type LotStatus = 'AVAILABLE' | 'SOLD' | 'UNSOLD' | 'WITHDRAWN';
export type LeagueMatchStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'POSTPONED' | 'NOT_PLAYED';
export type ValuationStatus = 'PENDING' | 'HOLD' | 'APPROVED' | 'REJECTED' | 'SUPERSEDED';
export type ValuationSourceType = 'AUTO_MATCH' | 'AUTO_RECALC' | 'MANUAL_OVERRIDE' | 'LEGACY';
export type MarketTrend = 'RISING' | 'STABLE' | 'FALLING';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export type LeagueTierLabel =
  | 'ELITE'
  | 'DIAMOND'
  | 'PLATINUM'
  | 'GOLD'
  | 'BRONZE'
  | 'PRO'
  | 'UNDERGODS'
  | 'CAPTAIN';

export interface LeaguePlayer {
  id: string;
  name: string;
  ign: string;
  avatar: string;
  tierLabel: LeagueTierLabel;
  initialBasePriceInr: number;
  season1FinalMarketInr?: number | null;
  currentBasePriceInr: number;
  activeTeamId?: string | null;
  rosterStatus?: 'FREE_AGENT' | 'ASSIGNED' | 'CAPTAIN';
  isActiveCaptain?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeagueTeam {
  id: string;
  name: string;
  shortName: string;
  accentHex: string;
  logo?: string;
}

export interface TournamentRecord {
  id: string;
  name: string;
  season: string;
  game: string;
  format: string;
  startDate: string;
  endDate: string;
  status: TournamentStatus;
  published: boolean;
  winsToChampionship: number;
  totalMatches: number;
  defaultPurseInr: number;
  maxDraftedPerTeam: number;
  championTeamId: string | null;
  overallMvpPlayerId: string | null;
  createdAt: string;
}

export interface TournamentTeamRecord {
  id: string;
  tournamentId: string;
  teamId: string;
  captainPlayerId: string | null;
  budgetInr: number;
  spentInr: number;
}

export interface CaptainHistoryRecord {
  id: string;
  tournamentId: string;
  teamId: string;
  playerId: string;
  assignedAt: string;
  notes: string;
  status?: 'ACTIVE' | 'HISTORICAL';
  releasedAt?: string | null;
}

export interface AuctionSessionRecord {
  id: string;
  tournamentId: string;
  name: string;
  status: AuctionSessionStatus;
  createdAt: string;
  completedAt: string | null;
}

export interface AuctionLotRecord {
  id: string;
  auctionId: string;
  tournamentId: string;
  playerId: string;
  basePriceInr: number;
  status: LotStatus;
  winningTeamId: string | null;
  purchasedByCaptainId: string | null;
  purchasePriceInr: number | null;
  method: string | null;
  notes: string;
  updatedAt: string;
}

export interface AuctionBidRecord {
  id: string;
  auctionId: string;
  tournamentId: string;
  lotId: string;
  playerId: string;
  teamId: string;
  amountInr: number;
  incrementUsedInr: number;
  createdAt: string;
}

export interface AuctionEventRecord {
  id: string;
  auctionId: string;
  tournamentId: string;
  eventType: string;
  summary: string;
  playerId: string | null;
  teamId: string | null;
  amountInr: number | null;
  createdAt: string;
}

export interface TournamentRosterRecord {
  id: string;
  tournamentId: string;
  tournamentTeamId: string;
  teamId: string;
  playerId: string;
  role: 'CAPTAIN' | 'DRAFTED';
  auctionBasePriceInr: number;
  purchasePriceInr: number;
  acquiredAt: string;
}

export interface MatchPerformanceRecord {
  id: string;
  matchId: string;
  tournamentId: string;
  playerId: string;
  teamId: string;
  eliminations: number | null;
  damageDealt: number | null;
  damageTaken: number | null;
  timesEliminated: number | null;
  assists: number | null;
  survivalTimeSeconds: number | null;
  placementContribution: number | null;
  matchRating: number | null;
  ratingStatus: 'RATED' | 'PENDING' | 'OVERRIDDEN';
  recordedAt: string;
}

export interface LeagueMatchRecord {
  id: string;
  tournamentId: string;
  matchNumber: number;
  day: number;
  scheduledAt: string;
  format: string;
  status: LeagueMatchStatus;
  published: boolean;
  teamAId: string;
  teamBId: string;
  winnerTeamId: string | null;
  notes: string;
  screenshots: string[];
  mvpPlayerIds: string[];
  performances: MatchPerformanceRecord[];
}

export interface ValuationRuleRecord {
  id: string;
  minChangePct: number;
  maxChangePct: number;
  elimWeight: number;
  priorRecordWeight: number;
  matchMvpWeight: number;
  overallMvpWeight: number;
  minMatchesFullWeight: number;
  smoothingFactor: number;
  stepInr: number;
  minFloorInr: number;
  maxCapInr: number;
  updatedAt: string;
}

export interface ValuationBreakdown {
  performanceScore: number; // 0..100 normalized weighted score across active factors
  tournamentMedianScore?: number; // Median performance score across all eligible players
  valuationAnchorInr?: number; // Immutable tournament anchor (purchase price or captain base)
  previousMarketPriceInr?: number; // Player market price immediately prior to this recalculation
  formulaVersion?: string; // e.g. 'relative-exp2-v2.0'
  triggerEvent?: string; // Match ID or trigger event label
  factorScores: {
    eliminationsScore: number | null; // 0..100
    priorRecordScore: number | null; // 0..100 (null if no prior match/tournament records)
    matchMvpScore: number | null; // 0..100 (null if no Match MVPs awarded yet)
    overallMvpScore: number | null; // 0..100 (null until Overall Tournament MVP officially declared)
  };
  effectiveWeightsPct: {
    eliminations: number;
    priorRecord: number;
    matchMvp: number;
    overallMvp: number;
  };
  overallMvpApplied: boolean;
  matchesPlayed: number;
  priorMatchesCount: number;
  totalEliminations: number;
  avgElims: number | null;
  mvps: number;
  isOverallTournamentMvp: boolean;
  sampleDampener: number;
  smoothingFactor: number;
}

export interface PlayerValuationRecord {
  id: string;
  playerId: string;
  tournamentId: string;
  matchId: string | null;
  oldBasePriceInr: number;
  valuationAnchorInr?: number;
  previousMarketPriceInr?: number;
  tournamentMedianScore?: number;
  formulaVersion?: string;
  triggerEvent?: string;
  suggestedBasePriceInr: number;
  finalBasePriceInr: number | null;
  changePct: number;
  performanceIndex: number;
  trendDirection: MarketTrend;
  sourceType?: ValuationSourceType;
  breakdown: ValuationBreakdown;
  status: ValuationStatus;
  reason: string;
  reviewedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  reason: string | null;
  createdAt: string;
}

export interface PlayerValueAnalyticsItem {
  player: LeaguePlayer;
  tournamentId: string;
  teamId: string | null;
  teamName: string | null;
  role: 'CAPTAIN' | 'DRAFTED' | null;
  previousTournamentBasePriceInr: number | null;
  auctionBasePriceInr: number | null;
  actualPurchasePriceInr: number | null;
  currentBasePriceInr: number;
  matchesPlayed: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  avgRating: number | null;
  mvpCount: number;
  valuationDeltaInr: number | null; // currentBasePrice - actualPurchasePrice
  valuationDeltaPct: number | null;
  marketDeltaFromInitialInr: number;
  marketDeltaFromInitialPct: number;
  trendDirection: MarketTrend;
  performanceScore: number | null;
  pendingValuationCount: number;
  holdValuationCount: number;
}

export interface TeamValueAnalyticsItem {
  team: LeagueTeam;
  tournamentTeam: TournamentTeamRecord;
  captain: LeaguePlayer | null;
  draftedCount: number;
  auctionBudgetInr: number;
  totalSpentInr: number;
  remainingBudgetInr: number;
  combinedCurrentValuationInr: number;
  squadValueDeltaInr: number; // combinedCurrentValuation - totalSpent
  squadValueDeltaPct: number | null;
  wins: number;
  losses: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  avgRating: number | null;
  mvpCount: number;
}

export interface TournamentLeaderboardRow {
  rank: number;
  player: LeaguePlayer;
  teamId: string | null;
  teamName: string;
  role: 'CAPTAIN' | 'DRAFTED' | null;
  basePriceInr: number;
  auctionPriceInr: number | null;
  currentMarketInr: number;
  marketDeltaPct: number;
  matchesPlayed: number;
  totalEliminations: number | null;
  totalDamageDealt: number | null;
  avgRating: number | null;
  mvpCount: number;
}

export interface CanonicalFinancialSummary {
  startingPoolInr: number;
  totalSpentInr: number;
  remainingPoolInr: number;
  soldCount: number;
  totalLots: number;
  averagePurchasePriceInr: number;
  highestPurchase: {
    playerId: string;
    playerName: string;
    avatar: string;
    teamId: string | null;
    teamName: string | null;
    priceInr: number;
  } | null;
  methodCounts: {
    normalSold: number;
    autoSold1x: number;
    forceBuy2x: number;
  };
  tierBreakdown: Array<{
    tierLabel: string;
    totalCount: number;
    soldCount: number;
    totalSpendInr: number;
    avgPriceInr: number;
  }>;
}

export interface Season2OpeningConversionRecord {
  id: string;
  tournamentId: string;
  playerId: string;
  formulaVersion: string;
  sourceMarketPriceInr: number;
  medianMarketPriceInr: number;
  unroundedCompressedInr: number;
  compressedOpeningInr: number;
  assignedTier: string;
  createdAt: string;
}

export interface CanonicalTournamentComputed {
  tournamentId: string;
  seriesScore: {
    teamAId: string | null;
    teamBId: string | null;
    teamAWins: number;
    teamBWins: number;
    completedMatches: number;
    postponedMatches: number;
    upcomingMatches: number;
    remainingMatches: number;
    totalEliminations: number;
    totalDamageDealt: number | null;
  };
  financialSummary: CanonicalFinancialSummary;
  teams: TeamValueAnalyticsItem[];
  players: PlayerValueAnalyticsItem[];
  leaderboard: TournamentLeaderboardRow[];
}

export interface LeagueSnapshot {
  backendConnected: boolean;
  serverTime: string;
  activeTournamentId: string;
  rules: ValuationRuleRecord;
  players: LeaguePlayer[];
  teams: LeagueTeam[];
  tournaments: TournamentRecord[];
  tournamentTeams: TournamentTeamRecord[];
  captainHistory: CaptainHistoryRecord[];
  auctions: AuctionSessionRecord[];
  auctionLots: AuctionLotRecord[];
  auctionBids: AuctionBidRecord[];
  auctionEvents: AuctionEventRecord[];
  rosters: TournamentRosterRecord[];
  matches: LeagueMatchRecord[];
  valuations: PlayerValuationRecord[];
  season2Conversions?: Season2OpeningConversionRecord[];
  auditLogs: AuditLogRecord[];
  computedByTournament?: Record<string, CanonicalTournamentComputed>;
  allTimeLeaderboard?: TournamentLeaderboardRow[];
}
