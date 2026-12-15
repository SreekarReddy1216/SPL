import {
  CURRENT_PHOTO_VERSION,
  CURRENT_SCHEMA_VERSION,
  DEFAULT_GLOBAL_BID_INCREMENT,
  GLOBAL_BID_INCREMENTS_INR,
  HERO_STAGE_IMAGE,
  OFFICIAL_CONFIG,
  OFFICIAL_PLAYERS,
  OFFICIAL_STARTING_PURSE_INR,
  OFFICIAL_TEAMS,
  SUPPLIED_CAPTAIN_PORTRAITS,
  UPLOADED_PHOTOS,
  formatEventTime,
  formatINR,
  getPhotoObjectPositionClass,
  getTierFullLabel,
  getTierLabel,
  getTierName,
  inrToCroreInput,
  isValidGlobalIncrement,
  parseCroreInputToINR,
  STORAGE_KEY,
} from '../config/tournamentConfig';
import {
  deriveIdleStatus,
  getSlotsPerTeam,
  recomputeTeamFinances,
} from '../engine/auctionEngine';
import type { AuctionState, AuctionStatus, Player, SoundSettings, Team } from '../types/auction';

export {
  CURRENT_PHOTO_VERSION,
  CURRENT_SCHEMA_VERSION,
  DEFAULT_GLOBAL_BID_INCREMENT,
  GLOBAL_BID_INCREMENTS_INR,
  HERO_STAGE_IMAGE,
  OFFICIAL_STARTING_PURSE_INR as STARTING_PURSE,
  SUPPLIED_CAPTAIN_PORTRAITS,
  UPLOADED_PHOTOS,
  STORAGE_KEY,
  formatEventTime,
  formatINR,
  getPhotoObjectPositionClass,
  getSlotsPerTeam,
  getTierFullLabel,
  getTierLabel,
  getTierName,
  inrToCroreInput,
  parseCroreInputToINR,
};

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  muted: false,
  masterVolume: 75,
  cues: {
    wheelSpin: true,
    playerReveal: true,
    bidPlacement: true,
    soldConfirmation: true,
    coinFlip: true,
    auctionCompletion: true,
  },
};

export const DEFAULT_STATE: AuctionState = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  photoVersion: CURRENT_PHOTO_VERSION,
  tournamentTitle: OFFICIAL_CONFIG.leagueName,
  tournamentTagline: OFFICIAL_CONFIG.tagline,
  config: { ...OFFICIAL_CONFIG },
  adminEditUnlocked: false,
  adminPin: '',
  adminWarning: null,
  isPaused: false,
  status: 'READY',
  soundMuted: false,
  soundSettings: {
    muted: false,
    masterVolume: 75,
    cues: { ...DEFAULT_SOUND_SETTINGS.cues },
  },
  selectedIncrement: DEFAULT_GLOBAL_BID_INCREMENT,
  activePlayerId: null,
  currentBid: 0,
  highestBidder: null,
  bidHistory: [],
  purchaseHistory: [],
  eventLog: [],
  lastSoldRecord: null,
  autoAssignedBatch: [],
  teams: {
    alpha: { ...OFFICIAL_TEAMS.alpha, players: [] },
    bravo: { ...OFFICIAL_TEAMS.bravo, players: [] },
  },
  players: OFFICIAL_PLAYERS.map((p) => ({ ...p })),
};

export function cloneDefaultState(): AuctionState {
  return JSON.parse(JSON.stringify(DEFAULT_STATE)) as AuctionState;
}

const VALID_STATUSES: AuctionStatus[] = [
  'SETUP',
  'READY',
  'SPINNING',
  'PLAYER_REVEAL',
  'ACTIVE_BIDDING',
  'SOLD',
  'FORCE_SOLD',
  'NEXT_PLAYER',
  'COMPLETED',
];

function sanitizePlayer(raw: Partial<Player>, fallback?: Player): Player | null {
  const name = typeof raw.name === 'string' ? raw.name.trim() : fallback?.name;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : fallback?.id;
  if (!name || !id) return null;

  const tier: 1 | 2 | 3 =
    raw.tier === 1 || raw.tier === 2 || raw.tier === 3 ? raw.tier : (fallback?.tier ?? 3);
  const basePrice =
    typeof raw.basePrice === 'number' && Number.isSafeInteger(raw.basePrice) && raw.basePrice > 0
      ? raw.basePrice
      : (fallback?.basePrice ?? 50_000_000);

  const status =
    raw.status === 'AVAILABLE' || raw.status === 'ACTIVE' || raw.status === 'SOLD'
      ? raw.status
      : 'AVAILABLE';
  const soldTo =
    status === 'SOLD' && (raw.soldTo === 'alpha' || raw.soldTo === 'bravo') ? raw.soldTo : null;
  const soldPrice =
    status === 'SOLD' &&
    typeof raw.soldPrice === 'number' &&
    Number.isSafeInteger(raw.soldPrice) &&
    raw.soldPrice >= basePrice
      ? raw.soldPrice
      : null;

  const rawMethod = raw.soldMethod as string | null | undefined;
  const soldMethod =
    soldTo && soldPrice
      ? rawMethod === 'AUTO_SOLD_BASE_PRICE'
        ? ('AUTO_SOLD_BASE_PRICE' as const)
        : rawMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
          ? ('AUTO_ASSIGNED_ONLY_ELIGIBLE' as const)
          : rawMethod === 'FORCE_BUY_COIN_FLIP' || rawMethod === 'MANDATORY_ALLOCATION'
            ? ('FORCE_BUY_COIN_FLIP' as const)
            : ('NORMAL_SOLD' as const)
      : null;

  return {
    id,
    name,
    tier,
    tierLabel: getTierLabel(tier),
    basePrice,
    status: soldTo && soldPrice ? 'SOLD' : status === 'ACTIVE' ? 'ACTIVE' : 'AVAILABLE',
    soldTo: soldTo && soldPrice ? soldTo : null,
    soldPrice: soldTo && soldPrice ? soldPrice : null,
    soldMethod,
    avatar: typeof raw.avatar === 'string' ? raw.avatar : (fallback?.avatar ?? ''),
  };
}

function sanitizeTeam(raw: Partial<Team> | undefined, fallback: Team, defaultPurse: number): Team {
  const startingPurse =
    typeof raw?.startingPurse === 'number' &&
    Number.isSafeInteger(raw.startingPurse) &&
    raw.startingPurse > 0
      ? raw.startingPurse
      : defaultPurse;

  const rawName = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : fallback.name;
  const migratedName =
    rawName.toUpperCase() === 'TEAM ALPHA'
      ? 'Team Ajay'
      : rawName.toUpperCase() === 'TEAM BRAVO'
        ? 'Team Arpit'
        : rawName;

  const captain =
    typeof raw?.captain === 'string' && raw.captain.trim() ? raw.captain.trim() : fallback.captain;

  const captainAvatar =
    typeof raw?.captainAvatar === 'string' && raw.captainAvatar.trim()
      ? raw.captainAvatar
      : fallback.captainAvatar;

  return {
    id: fallback.id,
    name: migratedName,
    captain,
    captainAvatar,
    logo: typeof raw?.logo === 'string' && raw.logo.trim() ? raw.logo : undefined,
    startingPurse,
    purse: startingPurse,
    spent: 0,
    players: Array.isArray(raw?.players)
      ? raw.players.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

export function loadAuctionState(): AuctionState {
  const fallback = cloneDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<AuctionState> & { schemaVersion?: number };
    const prevVersion = parsed.schemaVersion ?? parsed.photoVersion ?? 1;

    if (prevVersion < 5) {
      return fallback;
    }

    const config = {
      ...fallback.config,
      ...(parsed.config ?? {}),
      leagueName:
        parsed.config?.leagueName?.trim() ||
        parsed.tournamentTitle?.trim() ||
        fallback.config.leagueName,
      tagline:
        parsed.config?.tagline?.trim() ||
        parsed.tournamentTagline?.trim() ||
        fallback.config.tagline,
      startingPursePerTeam:
        typeof parsed.config?.startingPursePerTeam === 'number' &&
        Number.isSafeInteger(parsed.config.startingPursePerTeam) &&
        parsed.config.startingPursePerTeam > 0
          ? parsed.config.startingPursePerTeam
          : fallback.config.startingPursePerTeam,
      maxDraftedPerTeam:
        typeof parsed.config?.maxDraftedPerTeam === 'number' &&
        Number.isSafeInteger(parsed.config.maxDraftedPerTeam) &&
        parsed.config.maxDraftedPerTeam > 0
          ? parsed.config.maxDraftedPerTeam
          : fallback.config.maxDraftedPerTeam,
      captainSeparate: true,
      compulsoryBuy: true,
    };

    const rawPlayers = Array.isArray(parsed.players) ? parsed.players : fallback.players;
    const sanitizedPlayers = rawPlayers
      .map((rp) => {
        const fb = fallback.players.find((p) => p.id === rp?.id);
        return sanitizePlayer(rp ?? {}, fb);
      })
      .filter((p): p is Player => Boolean(p));

    const players = sanitizedPlayers.length > 0 ? sanitizedPlayers : fallback.players;

    let activePlayerId =
      typeof parsed.activePlayerId === 'string' &&
      players.some((p) => p.id === parsed.activePlayerId && p.status === 'ACTIVE')
        ? parsed.activePlayerId
        : null;

    if (!activePlayerId) {
      const foundActive = players.find((p) => p.status === 'ACTIVE');
      if (foundActive) {
        activePlayerId = foundActive.id;
      }
    }

    const normalizedPlayers = players.map((p) =>
      p.status === 'ACTIVE' && p.id !== activePlayerId ? { ...p, status: 'AVAILABLE' as const } : p
    );

    const alpha = sanitizeTeam(parsed.teams?.alpha, fallback.teams.alpha, config.startingPursePerTeam);
    const bravo = sanitizeTeam(parsed.teams?.bravo, fallback.teams.bravo, config.startingPursePerTeam);
    const reconciledTeams = recomputeTeamFinances({ alpha, bravo }, normalizedPlayers);

    let nextStatus: AuctionStatus = fallback.status;
    const rawStatus = parsed.status as string | undefined;
    if (rawStatus === 'PLAYER_SELECTED') {
      nextStatus = activePlayerId ? 'PLAYER_REVEAL' : 'READY';
    } else if (rawStatus === 'AUCTION_ACTIVE') {
      nextStatus = activePlayerId ? 'ACTIVE_BIDDING' : 'READY';
    } else if (rawStatus === 'UNSOLD_ALLOCATION') {
      nextStatus = 'FORCE_SOLD';
    } else if (rawStatus && VALID_STATUSES.includes(rawStatus as AuctionStatus)) {
      nextStatus = rawStatus as AuctionStatus;
    }

    if (nextStatus === 'SPINNING') {
      nextStatus = deriveIdleStatus(normalizedPlayers, activePlayerId, config.maxDraftedPerTeam);
    }
    if ((nextStatus === 'PLAYER_REVEAL' || nextStatus === 'ACTIVE_BIDDING') && !activePlayerId) {
      nextStatus = deriveIdleStatus(normalizedPlayers, null, config.maxDraftedPerTeam);
    }
    if ((nextStatus === 'SOLD' || nextStatus === 'FORCE_SOLD') && !parsed.lastSoldRecord) {
      nextStatus = deriveIdleStatus(normalizedPlayers, activePlayerId, config.maxDraftedPerTeam);
    }

    const activePlayer = activePlayerId
      ? normalizedPlayers.find((p) => p.id === activePlayerId) ?? null
      : null;

    const highestBidder =
      activePlayer && (parsed.highestBidder === 'alpha' || parsed.highestBidder === 'bravo')
        ? parsed.highestBidder
        : null;

    const currentBid =
      activePlayer &&
      highestBidder &&
      typeof parsed.currentBid === 'number' &&
      Number.isSafeInteger(parsed.currentBid) &&
      parsed.currentBid >= activePlayer.basePrice
        ? parsed.currentBid
        : 0;

    const selectedIncrement =
      typeof parsed.selectedIncrement === 'number' &&
      isValidGlobalIncrement(parsed.selectedIncrement)
        ? parsed.selectedIncrement
        : DEFAULT_GLOBAL_BID_INCREMENT;

    const rawSoundSettings = parsed.soundSettings;
    const soundMuted = Boolean(rawSoundSettings?.muted ?? parsed.soundMuted);
    const soundSettings: SoundSettings = {
      muted: soundMuted,
      masterVolume:
        typeof rawSoundSettings?.masterVolume === 'number' &&
        Number.isFinite(rawSoundSettings.masterVolume)
          ? Math.max(0, Math.min(100, Math.round(rawSoundSettings.masterVolume)))
          : DEFAULT_SOUND_SETTINGS.masterVolume,
      cues: {
        wheelSpin: rawSoundSettings?.cues?.wheelSpin ?? true,
        playerReveal: rawSoundSettings?.cues?.playerReveal ?? true,
        bidPlacement: rawSoundSettings?.cues?.bidPlacement ?? true,
        soldConfirmation: rawSoundSettings?.cues?.soldConfirmation ?? true,
        coinFlip: rawSoundSettings?.cues?.coinFlip ?? true,
        auctionCompletion: rawSoundSettings?.cues?.auctionCompletion ?? true,
      },
    };

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      photoVersion: CURRENT_PHOTO_VERSION,
      tournamentTitle: config.leagueName,
      tournamentTagline: config.tagline,
      config,
      adminEditUnlocked: Boolean(parsed.adminEditUnlocked),
      adminPin: typeof parsed.adminPin === 'string' ? parsed.adminPin : '',
      adminWarning: typeof parsed.adminWarning === 'string' ? parsed.adminWarning : null,
      isPaused: Boolean(parsed.isPaused),
      status: nextStatus,
      soundMuted,
      soundSettings,
      selectedIncrement,
      activePlayerId,
      currentBid: highestBidder ? currentBid : 0,
      highestBidder: currentBid > 0 ? highestBidder : null,
      bidHistory:
        activePlayer && highestBidder && Array.isArray(parsed.bidHistory)
          ? parsed.bidHistory.map((b) => ({
              ...b,
              incrementUsed: typeof b.incrementUsed === 'number' ? b.incrementUsed : 0,
              timestamp: typeof b.timestamp === 'string' ? b.timestamp : '',
            }))
          : [],
      purchaseHistory: Array.isArray(parsed.purchaseHistory) ? parsed.purchaseHistory : [],
      eventLog: Array.isArray(parsed.eventLog) ? parsed.eventLog : [],
      lastSoldRecord: parsed.lastSoldRecord ?? null,
      autoAssignedBatch: Array.isArray(parsed.autoAssignedBatch) ? parsed.autoAssignedBatch : [],
      teams: reconciledTeams,
      players: normalizedPlayers,
    };
  } catch {
    return fallback;
  }
}

export function saveAuctionState(state: AuctionState): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Browser storage quota exceeded. Try using smaller player photos.'
        : 'Unable to persist auction state to local storage.';
    return { ok: false, error: message };
  }
}
