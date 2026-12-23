export const SEASON_2_PURSE_PER_TEAM_INR = 700_000_000; // ₹70 Cr
export const SEASON_2_TOTAL_PURSE_INR = 1_400_000_000; // ₹140 Cr
export const SEASON_2_MAX_DRAFTED_PER_TEAM = 4;
export const SEASON_2_FORMULA_VERSION = 'SQRT_MEDIAN_COMPRESSION_V1';

export type Season2TierLabel = 'ELITE' | 'DIAMOND' | 'PLATINUM' | 'GOLD' | 'BRONZE';

export interface Season2TierBand {
  tier: Season2TierLabel;
  displayLabel: string;
  bandLabel: string;
  minCr: number;
  maxCr: number;
  numericRank: 1 | 2 | 3; // For backward-compatible numeric slot in AuctionState (1=Top, 2=Mid, 3=Lower)
  badgeClasses: string;
  borderClass: string;
  glowRgba: string;
  textClass: string;
}

/**
 * Descriptive Season 2 Auction Tier Bands (nearest-band classification rule;
 * calculated prices are NEVER adjusted to fit a band):
 * - ELITE:    ₹16–20 Cr  (midpoint boundary vs DIAMOND at ₹15.50 Cr)
 * - DIAMOND:  ₹12–15 Cr  (midpoint boundaries: ₹11.50 Cr – <₹15.50 Cr)
 * - PLATINUM: ₹9–11 Cr   (midpoint boundaries: ₹8.50 Cr  – <₹11.50 Cr)
 * - GOLD:     ₹7–8 Cr    (midpoint boundaries: ₹6.50 Cr  – <₹8.50 Cr)
 * - BRONZE:   ₹5–6 Cr    (<₹6.50 Cr)
 */
export const SEASON_2_TIER_BANDS: readonly Season2TierBand[] = [
  {
    tier: 'ELITE',
    displayLabel: 'ELITE (₹16–20 Cr)',
    bandLabel: '₹16–20 Cr',
    minCr: 16,
    maxCr: 20,
    numericRank: 1,
    badgeClasses: 'bg-gold-container text-on-gold-container border-gold',
    borderClass: 'border-gold',
    glowRgba: 'rgba(229, 184, 75, 0.55)',
    textClass: 'text-gold',
  },
  {
    tier: 'DIAMOND',
    displayLabel: 'DIAMOND (₹12–15 Cr)',
    bandLabel: '₹12–15 Cr',
    minCr: 12,
    maxCr: 15,
    numericRank: 1,
    badgeClasses: 'bg-sky-500/15 text-sky-300 border-sky-400/50',
    borderClass: 'border-sky-400',
    glowRgba: 'rgba(56, 189, 248, 0.45)',
    textClass: 'text-sky-300',
  },
  {
    tier: 'PLATINUM',
    displayLabel: 'PLATINUM (₹9–11 Cr)',
    bandLabel: '₹9–11 Cr',
    minCr: 9,
    maxCr: 11,
    numericRank: 2,
    badgeClasses: 'bg-silver-container text-on-silver-container border-silver',
    borderClass: 'border-silver',
    glowRgba: 'rgba(184, 192, 204, 0.45)',
    textClass: 'text-silver',
  },
  {
    tier: 'GOLD',
    displayLabel: 'GOLD (₹7–8 Cr)',
    bandLabel: '₹7–8 Cr',
    minCr: 7,
    maxCr: 8,
    numericRank: 2,
    badgeClasses: 'bg-amber-500/15 text-amber-300 border-amber-400/50',
    borderClass: 'border-amber-400',
    glowRgba: 'rgba(251, 191, 36, 0.45)',
    textClass: 'text-amber-300',
  },
  {
    tier: 'BRONZE',
    displayLabel: 'BRONZE (₹5–6 Cr)',
    bandLabel: '₹5–6 Cr',
    minCr: 5,
    maxCr: 6,
    numericRank: 3,
    badgeClasses: 'bg-bronze-container text-on-bronze-container border-bronze',
    borderClass: 'border-bronze',
    glowRgba: 'rgba(185, 120, 78, 0.50)',
    textClass: 'text-bronze',
  },
] as const;

export function distanceToBand(priceCr: number, minCr: number, maxCr: number): number {
  if (priceCr < minCr) return minCr - priceCr;
  if (priceCr > maxCr) return priceCr - maxCr;
  return 0;
}

/**
 * Documented Nearest-Tier Rule:
 * Maps calculated Season 2 opening price (`openingBaseInr`, never modified) to
 * whichever descriptive reference band has the smallest Euclidean distance `[minCr, maxCr]`.
 * Ties favor the higher tier.
 */
export function classifySeason2Tier(openingBaseInr: number): Season2TierLabel {
  const safeCr = Math.max(0, openingBaseInr) / 10_000_000;
  let bestTier: Season2TierLabel = 'BRONZE';
  let bestDist = Infinity;

  for (const band of SEASON_2_TIER_BANDS) {
    const dist = distanceToBand(safeCr, band.minCr, band.maxCr);
    if (dist < bestDist - 1e-9) {
      bestDist = dist;
      bestTier = band.tier;
    }
  }
  return bestTier;
}

export function getSeason2TierMeta(tierLabel: string): {
  tier: string;
  displayLabel: string;
  numericRank: 1 | 2 | 3;
  badgeClasses: string;
  borderClass: string;
  glowRgba: string;
  textClass: string;
} {
  const normalized = String(tierLabel || '').toUpperCase();
  const s2Match = SEASON_2_TIER_BANDS.find((b) => b.tier === normalized);
  if (s2Match) return s2Match;

  if (normalized === 'PRO') {
    return {
      tier: 'PRO',
      displayLabel: 'Pro – Silver',
      numericRank: 2,
      badgeClasses: 'bg-silver-container text-on-silver-container border-silver',
      borderClass: 'border-silver',
      glowRgba: 'rgba(184, 192, 204, 0.45)',
      textClass: 'text-silver',
    };
  }
  return {
    tier: normalized || 'UNDERGODS',
    displayLabel: normalized === 'CAPTAIN' ? 'Team Captain' : 'Undergods – Bronze',
    numericRank: 3,
    badgeClasses: 'bg-bronze-container text-on-bronze-container border-bronze',
    borderClass: 'border-bronze',
    glowRgba: 'rgba(185, 120, 78, 0.50)',
    textClass: 'text-bronze',
  };
}

/**
 * Calculates the exact mathematical median across an odd or even pool of eligible prices.
 * Preserves full unrounded intermediate precision (exact average of two middle elements when even).
 */
export function computePoolMedianInr(pricesInr: number[]): number {
  const clean = pricesInr
    .map((p) => Number(p))
    .filter((p) => Number.isFinite(p) && p >= 0)
    .sort((a, b) => a - b);

  if (clean.length === 0) return 0;
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 1) {
    return clean[mid];
  }
  return (clean[mid - 1] + clean[mid]) / 2;
}

/**
 * Authoritative Season 2 Square-Root Compression Formula:
 *   P_new = sqrt(P_old * M)
 *
 * - Uses full unrounded intermediate arithmetic (`P_old` * `M`).
 * - Rounds ONLY the final stored/displayed price to nearest ₹1 Lakh (`100_000` INR = ₹0.01 Cr = 2 decimal places).
 * - Guarantees non-negative integer INR output.
 */
export function computeSqrtCompressedPriceInr(
  s1FinalMarketInr: number,
  medianInr: number
): {
  unroundedInr: number;
  roundedInr: number;
  openingCr: number;
} {
  const safeOld = Math.max(0, Number(s1FinalMarketInr) || 0);
  const safeMedian = Math.max(0, Number(medianInr) || 0);
  const unroundedInr = Math.sqrt(safeOld * safeMedian);
  const stepInr = 100_000; // ₹1 Lakh = ₹0.01 Cr (exact 2 decimal places in Crores)
  const roundedInr = Math.max(0, Math.round(unroundedInr / stepInr) * stepInr);
  const openingCr = Number((roundedInr / 10_000_000).toFixed(2));
  return {
    unroundedInr,
    roundedInr,
    openingCr,
  };
}

export interface Season2PlayerConversionInput {
  playerId: string;
  playerName: string;
  s1FinalMarketInr: number;
}

export interface Season2PlayerConversionResult {
  playerId: string;
  playerName: string;
  s1FinalMarketInr: number;
  medianMarketPriceInr: number;
  unroundedCompressedInr: number;
  compressedOpeningInr: number;
  compressedOpeningCr: number;
  deltaVsS1MarketInr: number;
  deltaVsS1MarketPct: number;
  assignedTier: Season2TierLabel;
  formulaVersion: string;
}

export function computeSeason2EconomyConversion(
  inputs: Season2PlayerConversionInput[]
): {
  formulaVersion: string;
  medianMarketPriceInr: number;
  medianMarketPriceCr: number;
  conversions: Season2PlayerConversionResult[];
} {
  const medianMarketPriceInr = computePoolMedianInr(
    inputs.map((i) => i.s1FinalMarketInr)
  );
  const medianMarketPriceCr = Number((medianMarketPriceInr / 10_000_000).toFixed(4));

  const conversions = inputs.map((item) => {
    const { unroundedInr, roundedInr, openingCr } = computeSqrtCompressedPriceInr(
      item.s1FinalMarketInr,
      medianMarketPriceInr
    );
    const deltaVsS1MarketInr = roundedInr - Math.round(item.s1FinalMarketInr);
    const deltaVsS1MarketPct =
      item.s1FinalMarketInr > 0
        ? Number(((deltaVsS1MarketInr / item.s1FinalMarketInr) * 100).toFixed(2))
        : 0;
    const assignedTier = classifySeason2Tier(roundedInr);

    return {
      playerId: item.playerId,
      playerName: item.playerName,
      s1FinalMarketInr: Math.round(item.s1FinalMarketInr),
      medianMarketPriceInr,
      unroundedCompressedInr: unroundedInr,
      compressedOpeningInr: roundedInr,
      compressedOpeningCr: openingCr,
      deltaVsS1MarketInr,
      deltaVsS1MarketPct,
      assignedTier,
      formulaVersion: SEASON_2_FORMULA_VERSION,
    };
  });

  return {
    formulaVersion: SEASON_2_FORMULA_VERSION,
    medianMarketPriceInr,
    medianMarketPriceCr,
    conversions,
  };
}
