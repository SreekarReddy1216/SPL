export type ScreenRoute =
  | 'home'
  | 'tournaments'
  | 'auctions'
  | 'matches'
  | 'players'
  | 'market'
  | 'analytics'
  | 'rankings'
  | 'selection'
  | 'arena'
  | 'rosters'
  | 'game-analytics'
  | 'results';

export type TeamId = 'alpha' | 'bravo';

export type PlayerStatus = 'AVAILABLE' | 'ACTIVE' | 'SOLD';

export type SoldMethod =
  | 'NORMAL_SOLD'
  | 'FORCE_BUY_COIN_FLIP'
  | 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
  | 'AUTO_SOLD_BASE_PRICE';

export type GlobalBidIncrement = 50_000_000 | 20_000_000 | 10_000_000;

export type AuctionStatus =
  | 'SETUP'
  | 'READY'
  | 'SPINNING'
  | 'PLAYER_REVEAL'
  | 'ACTIVE_BIDDING'
  | 'SOLD'
  | 'FORCE_SOLD'
  | 'NEXT_PLAYER'
  | 'COMPLETED';

export type AuctionTierLabel =
  | 'ELITE'
  | 'DIAMOND'
  | 'PLATINUM'
  | 'GOLD'
  | 'BRONZE'
  | 'PRO'
  | 'UNDERGODS';

export interface Player {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  tierLabel: AuctionTierLabel;
  basePrice: number; // integer INR
  status: PlayerStatus;
  soldTo: TeamId | null;
  soldPrice: number | null; // integer INR
  soldMethod: SoldMethod | null;
  avatar: string;
}

export interface Team {
  id: TeamId;
  name: string;
  captain: string;
  captainAvatar: string;
  logo?: string;
  startingPurse: number; // integer INR
  purse: number; // integer INR (remaining)
  spent: number; // integer INR
  players: string[];
}

export interface BidRecord {
  teamId: TeamId;
  teamName: string;
  amount: number; // integer INR
  incrementUsed: number; // 0 for opening bid, or 5Cr / 2Cr / 1Cr
  timestamp: string;
}

export interface PurchaseRecord {
  id: string;
  playerId: string;
  playerName: string;
  playerAvatar: string;
  tier: 1 | 2 | 3;
  basePrice: number; // integer INR
  teamId: TeamId;
  teamName: string;
  price: number; // integer INR
  remainingPurseAfter: number; // integer INR
  method: SoldMethod;
  reason: string;
  coinFlipResult?: string;
  bidIncrementHistory: BidRecord[];
  timestamp: string;
}

export interface EventLogEntry {
  time: string;
  text: string;
  type?: 'info' | 'bid' | 'sold' | 'force_sold' | 'auto_assigned' | 'error' | 'admin';
  playerId?: string;
  playerName?: string;
  playerAvatar?: string;
  teamId?: TeamId;
  amount?: number;
}

export interface LastSoldRecord {
  playerId: string;
  playerName: string;
  playerAvatar: string;
  tier: 1 | 2 | 3;
  basePrice: number;
  teamId: TeamId;
  teamName: string;
  price: number;
  remainingPurseAfter: number;
  method: SoldMethod;
  reason: string;
  coinFlipResult?: string;
  wasCoinFlip: boolean;
  bidIncrementHistory: BidRecord[];
}

export interface AuctionConfig {
  leagueName: string;
  tagline: string;
  startingPursePerTeam: number; // integer INR
  maxDraftedPerTeam: number;
  captainSeparate: boolean;
  compulsoryBuy: boolean;
}

export type SoundCueKey =
  | 'wheelSpin'
  | 'playerReveal'
  | 'bidPlacement'
  | 'soldConfirmation'
  | 'coinFlip'
  | 'auctionCompletion';

export type SoundCuesConfig = Record<SoundCueKey, boolean>;

export interface SoundSettings {
  muted: boolean;
  masterVolume: number; // 0-100
  cues: SoundCuesConfig;
}

export interface AuctionState {
  schemaVersion: number;
  photoVersion?: number;
  tournamentTitle: string;
  tournamentTagline: string;
  config: AuctionConfig;
  adminEditUnlocked: boolean;
  adminPin?: string;
  adminWarning?: string | null;
  isPaused: boolean;
  status: AuctionStatus;
  soundMuted: boolean;
  soundSettings: SoundSettings;
  selectedIncrement: GlobalBidIncrement;
  activePlayerId: string | null;
  currentBid: number;
  highestBidder: TeamId | null;
  bidHistory: BidRecord[];
  purchaseHistory: PurchaseRecord[];
  eventLog: EventLogEntry[];
  lastSoldRecord: LastSoldRecord | null;
  autoAssignedBatch: PurchaseRecord[];
  teams: {
    alpha: Team;
    bravo: Team;
  };
  players: Player[];
}

export interface ActionResult<T = AuctionState> {
  ok: boolean;
  state: T;
  error?: string;
  record?: LastSoldRecord;
}
