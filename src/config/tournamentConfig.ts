import type { AuctionConfig, GlobalBidIncrement, Player, Team } from '../types/auction';

export const STORAGE_KEY = 'bgmi_auction_league_v1';
export const CURRENT_SCHEMA_VERSION = 7;
export const CURRENT_PHOTO_VERSION = 7;

// Integer INR constants (no floating-point currency math)
export const ONE_LAKH_INR = 100_000;
export const ONE_CRORE_INR = 10_000_000;

export const OFFICIAL_STARTING_PURSE_INR = 100 * ONE_CRORE_INR; // ₹100,00,00,000
export const OFFICIAL_MAX_DRAFTED_PER_TEAM = 4;
export const OFFICIAL_CAPTAIN_SEPARATE = true;

// Global bidding increments (no tier-based increments)
export const GLOBAL_BID_INCREMENTS_INR: readonly GlobalBidIncrement[] = [
  50_000_000, // ₹5 Cr
  20_000_000, // ₹2 Cr
  10_000_000, // ₹1 Cr
] as const;

export const DEFAULT_GLOBAL_BID_INCREMENT: GlobalBidIncrement = 10_000_000; // ₹1 Cr

export function isValidGlobalIncrement(value: number): value is GlobalBidIncrement {
  return value === 50_000_000 || value === 20_000_000 || value === 10_000_000;
}

export const HERO_STAGE_IMAGE = '/assets/aistudio/image_960f7abb.png';

export const SUPPLIED_CAPTAIN_PORTRAITS = {
  alpha: '/assets/aistudio/Ajay_1b1dcda7.jpeg',
  bravo: '/assets/aistudio/Arpit_1c70a85f.jpeg',
} as const;

export interface UploadedPhotoOption {
  id: string;
  label: string;
  src: string;
  objectPositionClass: string;
}

export const UPLOADED_PHOTOS: UploadedPhotoOption[] = [
  {
    id: 'ankur',
    label: 'Ankur',
    src: '/assets/aistudio/Ankur_79b78d4c.jpeg',
    objectPositionClass: 'object-[50%_22%]',
  },
  {
    id: 'sreekar',
    label: 'Sreekar',
    src: '/assets/aistudio/WhatsApp_Image_2026-12-13_at_11.35.13_PM_2ead9b30.jpeg',
    objectPositionClass: 'object-[50%_26%]',
  },
  {
    id: 'sai',
    label: 'Sai',
    src: '/assets/aistudio/Sai_3c009faf.jpeg',
    objectPositionClass: 'object-[50%_22%]',
  },
  {
    id: 'harsh',
    label: 'Harsh',
    src: '/assets/aistudio/Harsh_15613f05.jpeg',
    objectPositionClass: 'object-[50%_22%]',
  },
  {
    id: 'vansh',
    label: 'Vansh',
    src: '/assets/aistudio/Vansh_5f974b7b.jpeg',
    objectPositionClass: 'object-[50%_20%]',
  },
  {
    id: 'manish',
    label: 'Manish',
    src: '/assets/aistudio/Manish_a2dabca9.jpeg',
    objectPositionClass: 'object-[50%_18%]',
  },
  {
    id: 'prashanth',
    label: 'Prashanth',
    src: '/assets/aistudio/Prashu_7963a921.jpeg',
    objectPositionClass: 'object-[50%_32%]',
  },
  {
    id: 'deepak',
    label: 'Deepak',
    src: '/assets/aistudio/Deepak_553bfc61.jpeg',
    objectPositionClass: 'object-top',
  },
  {
    id: 'ajay',
    label: 'Ajay',
    src: '/assets/aistudio/Ajay_1b1dcda7.jpeg',
    objectPositionClass: 'object-[50%_22%]',
  },
  {
    id: 'arpit',
    label: 'Arpit',
    src: '/assets/aistudio/Arpit_1c70a85f.jpeg',
    objectPositionClass: 'object-[50%_30%]',
  },
];

export function getPhotoObjectPositionClass(src: string): string {
  const match = UPLOADED_PHOTOS.find((photo) => photo.src === src);
  return match ? match.objectPositionClass : 'object-[50%_22%]';
}

export function getTierName(tier: 1 | 2 | 3): 'Elite' | 'Pro' | 'Undergods' {
  if (tier === 1) return 'Elite';
  if (tier === 2) return 'Pro';
  return 'Undergods';
}

export function getTierLabel(tier: 1 | 2 | 3): 'ELITE' | 'PRO' | 'UNDERGODS' {
  if (tier === 1) return 'ELITE';
  if (tier === 2) return 'PRO';
  return 'UNDERGODS';
}

export function getTierFullLabel(tier: 1 | 2 | 3): string {
  if (tier === 1) return 'Elite – Gold';
  if (tier === 2) return 'Pro – Silver';
  return 'Undergods – Bronze';
}

export const OFFICIAL_CONFIG: AuctionConfig = {
  leagueName: 'SheraaAss Premier League',
  tagline: 'BUILD YOUR SQUAD. OWN THE BATTLEGROUND.',
  startingPursePerTeam: OFFICIAL_STARTING_PURSE_INR,
  maxDraftedPerTeam: OFFICIAL_MAX_DRAFTED_PER_TEAM,
  captainSeparate: OFFICIAL_CAPTAIN_SEPARATE,
  compulsoryBuy: true,
};

export const OFFICIAL_TEAMS: { alpha: Team; bravo: Team } = {
  alpha: {
    id: 'alpha',
    name: 'Team Ajay',
    captain: 'Ajay',
    captainAvatar: SUPPLIED_CAPTAIN_PORTRAITS.alpha,
    startingPurse: OFFICIAL_STARTING_PURSE_INR,
    purse: OFFICIAL_STARTING_PURSE_INR,
    spent: 0,
    players: [],
  },
  bravo: {
    id: 'bravo',
    name: 'Team Arpit',
    captain: 'Arpit',
    captainAvatar: SUPPLIED_CAPTAIN_PORTRAITS.bravo,
    startingPurse: OFFICIAL_STARTING_PURSE_INR,
    purse: OFFICIAL_STARTING_PURSE_INR,
    spent: 0,
    players: [],
  },
};

export const OFFICIAL_PLAYERS: Player[] = [
  {
    id: 'p1',
    name: 'Ankur',
    tier: 1,
    tierLabel: 'ELITE',
    basePrice: 25 * ONE_CRORE_INR, // ₹25 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Ankur_79b78d4c.jpeg',
  },
  {
    id: 'p2',
    name: 'Sreekar',
    tier: 1,
    tierLabel: 'ELITE',
    basePrice: 20 * ONE_CRORE_INR, // ₹20 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/WhatsApp_Image_2026-12-13_at_11.35.13_PM_2ead9b30.jpeg',
  },
  {
    id: 'p3',
    name: 'Sai',
    tier: 2,
    tierLabel: 'PRO',
    basePrice: 15 * ONE_CRORE_INR, // ₹15 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Sai_3c009faf.jpeg',
  },
  {
    id: 'p4',
    name: 'Harsh',
    tier: 2,
    tierLabel: 'PRO',
    basePrice: 10 * ONE_CRORE_INR, // ₹10 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Harsh_15613f05.jpeg',
  },
  {
    id: 'p5',
    name: 'Vansh',
    tier: 2,
    tierLabel: 'PRO',
    basePrice: 10 * ONE_CRORE_INR, // ₹10 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Vansh_5f974b7b.jpeg',
  },
  {
    id: 'p6',
    name: 'Manish',
    tier: 3,
    tierLabel: 'UNDERGODS',
    basePrice: 8 * ONE_CRORE_INR, // ₹8 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Manish_a2dabca9.jpeg',
  },
  {
    id: 'p7',
    name: 'Prashanth',
    tier: 3,
    tierLabel: 'UNDERGODS',
    basePrice: 5 * ONE_CRORE_INR, // ₹5 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Prashu_7963a921.jpeg',
  },
  {
    id: 'p8',
    name: 'Deepak',
    tier: 3,
    tierLabel: 'UNDERGODS',
    basePrice: 5 * ONE_CRORE_INR, // ₹5 Cr
    status: 'AVAILABLE',
    soldTo: null,
    soldPrice: null,
    soldMethod: null,
    avatar: '/assets/aistudio/Deepak_553bfc61.jpeg',
  },
];

/**
 * Formats integer INR cleanly without floating-point drift.
 * Uses integer division & remainder for Crores and Lakhs.
 */
export function formatINR(amount: number): string {
  const n = Math.trunc(Number(amount));
  if (!Number.isFinite(n) || n === 0) return '₹0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);

  if (abs >= ONE_CRORE_INR) {
    const hundredths = Math.round((abs * 100) / ONE_CRORE_INR);
    const whole = Math.floor(hundredths / 100);
    const frac = hundredths % 100;
    if (frac === 0) return `${sign}₹${whole} Cr`;
    if (frac % 10 === 0) return `${sign}₹${whole}.${Math.floor(frac / 10)} Cr`;
    return `${sign}₹${whole}.${String(frac).padStart(2, '0')} Cr`;
  }

  if (abs >= ONE_CRORE_INR / 10) {
    const hundredths = Math.round((abs * 100) / ONE_CRORE_INR);
    const whole = Math.floor(hundredths / 100);
    const frac = hundredths % 100;
    return `${sign}₹${whole}.${String(frac).padStart(2, '0')} Cr`;
  }

  if (abs >= ONE_LAKH_INR) {
    const hundredths = Math.round((abs * 100) / ONE_LAKH_INR);
    const whole = Math.floor(hundredths / 100);
    const frac = hundredths % 100;
    if (frac === 0) return `${sign}₹${whole} L`;
    if (frac % 10 === 0) return `${sign}₹${whole}.${Math.floor(frac / 10)} L`;
    return `${sign}₹${whole}.${String(frac).padStart(2, '0')} L`;
  }

  return `${sign}₹${abs.toLocaleString('en-IN')}`;
}

export function inrToCroreInput(amount: number): string {
  const n = Math.trunc(amount);
  const hundredths = Math.round((n * 100) / ONE_CRORE_INR);
  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export function parseCroreInputToINR(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [wholeStr, fracStr = ''] = trimmed.split('.');
  const whole = Number.parseInt(wholeStr, 10);
  const frac = Number.parseInt(fracStr.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null;
  const total = whole * ONE_CRORE_INR + frac * ONE_LAKH_INR;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

export function formatEventTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
