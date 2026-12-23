import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { formatINR } from '../config/tournamentConfig';
import type { AuctionPlayerProfile } from '../engine/auctionProfileEngine';
import { formatCroresShort } from '../engine/leagueAnalytics';
import { getSeason2TierMeta } from '../engine/season2Economy';
import { playPlayerRevealCue } from '../utils/sound';
import { ResilientImage } from './ResilientImage';
import type { Player, SoundSettings } from '../types/auction';

interface PlayerIntroRevealProps {
  open: boolean;
  player: Player | null;
  profile?: AuctionPlayerProfile | null;
  playerRank: number;
  totalPlayers: number;
  remainingPoolCount: number;
  auctionStatusLabel?: string;
  soundSettings: SoundSettings;
  primaryButtonLabel?: string;
  onEnterAuction: () => void;
  onDismiss: () => void;
}

export function PlayerIntroReveal({
  open,
  player,
  profile,
  playerRank,
  totalPlayers,
  remainingPoolCount,
  auctionStatusLabel = 'READY FOR BIDDING',
  soundSettings,
  primaryButtonLabel = 'START BIDDING',
  onEnterAuction,
  onDismiss,
}: PlayerIntroRevealProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (open && player) {
      playPlayerRevealCue(soundSettings);
    }
  }, [open, player?.id]);

  if (!player) return null;

  const tierMeta = getSeason2TierMeta(player.tierLabel);
  const openingPriceInr = profile?.valuation.season2OpeningBaseInr ?? player.basePrice;
  const s1MarketInr = profile?.valuation.season1FinalMarketInr ?? null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-surface/95 p-gutter-md backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reveal-player-name"
        >
          {/* Dramatic Radial Stage Lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0"
            style={{
              background: `radial-gradient(circle at 50% 34%, ${tierMeta.glowRgba} 0%, rgba(16,16,16,0) 60%)`,
            }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            className={`relative my-auto flex w-full max-w-2xl flex-col gap-gutter-md overflow-hidden rounded-sm border-2 ${tierMeta.borderClass} bg-surface-card p-gutter-lg shadow-2xl sm:p-gutter-xl`}
          >
            {/* Animated esports light sweep */}
            {!prefersReducedMotion && (
              <motion.div
                aria-hidden="true"
                initial={{ x: '-130%', skewX: -18 }}
                animate={{ x: '230%', skewX: -18 }}
                transition={{ duration: 1.15, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent"
              />
            )}

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Minimize player introduction"
              title="Minimize intro"
              className="absolute top-3 right-3 z-10 text-on-surface-muted hover:text-on-surface"
            >
              <span className="material-symbols-outlined">close</span>
            </button>

            {/* Top Broadcast Status & Pool Position Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pr-7">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-sm bg-primary px-2.5 py-0.5 font-label text-[10px] uppercase tracking-widest text-on-primary">
                  PLAYER INTRODUCTION
                </span>
                <span
                  className={`rounded-sm border px-2 py-0.5 font-label text-[10px] uppercase ${tierMeta.badgeClasses}`}
                >
                  {tierMeta.displayLabel}
                </span>
                <span className="rounded-sm border border-outline-strong bg-surface-secondary px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
                  {auctionStatusLabel}
                </span>
              </div>

              <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
                Pool Lot #{playerRank}/{totalPlayers} • {remainingPoolCount} Remaining
              </span>
            </div>

            {/* Hero Stage: Photo Left + Identity, Ratings & Rankings Right */}
            <div className="grid grid-cols-1 items-center gap-gutter-lg sm:grid-cols-12">
              <motion.div
                initial={{ scale: 0.86, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.08, type: 'spring', stiffness: 300, damping: 22 }}
                className="relative mx-auto sm:col-span-5"
              >
                <div
                  aria-hidden="true"
                  className={`absolute -inset-2 rounded-sm border ${tierMeta.borderClass} opacity-40 blur-[2px]`}
                />
                <ResilientImage
                  src={player.avatar}
                  alt={profile?.player.name ?? player.name}
                  fallbackLabel={player.name}
                  className={`relative h-56 w-44 rounded-sm border-2 ${tierMeta.borderClass} object-cover object-top shadow-2xl sm:h-64 sm:w-52`}
                />
              </motion.div>

              <div className="flex flex-col gap-3 text-center sm:col-span-7 sm:text-left">
                <div>
                  <div className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-on-surface-muted">
                    {profile?.player.ign ?? player.name}
                  </div>
                  <h2
                    id="reveal-player-name"
                    className="mt-0.5 font-headline text-4xl font-extrabold uppercase leading-none tracking-wide text-on-surface sm:text-5xl"
                  >
                    {(profile?.player.name ?? player.name).toUpperCase()}
                  </h2>
                  {profile?.previousTeam && (
                    <div className="mt-1 font-mono text-[11px] text-on-surface-muted">
                      Prev: <strong style={{ color: profile.previousTeam.accentHex }}>{profile.previousTeam.name}</strong> • Status: <strong className="text-emerald-300">FREE AGENT</strong>
                    </div>
                  )}
                </div>

                {/* Overall Rating & Ranks */}
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div className="rounded-sm border border-gold/40 bg-gold-container/25 p-2 text-center">
                    <div className="text-[9px] uppercase text-on-surface-muted">RATING</div>
                    <div className="mt-0.5 text-base font-extrabold text-gold">
                      {profile ? `${profile.ratings.overallRating}/100` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-sm border border-outline bg-surface-secondary p-2 text-center">
                    <div className="text-[9px] uppercase text-on-surface-muted">OVERALL</div>
                    <div className="mt-0.5 text-base font-extrabold text-on-surface">
                      {profile ? `#${profile.rankings.overallCareerRank}` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-sm border border-outline bg-surface-secondary p-2 text-center">
                    <div className="text-[9px] uppercase text-on-surface-muted">S1 ELIMS</div>
                    <div className="mt-0.5 text-base font-extrabold text-primary">
                      {profile ? `#${profile.rankings.eliminationRank}` : 'N/A'}
                    </div>
                  </div>
                </div>

                {/* Combat Stats Strip */}
                <div className="grid grid-cols-4 gap-1.5 rounded-sm border border-outline bg-surface-secondary p-2.5 font-mono text-xs tabular-nums">
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">ELIMS</div>
                    <div className="font-bold text-on-surface">
                      {profile?.careerStats.totalElims ?? 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">KPM</div>
                    <div className="font-bold text-on-surface">
                      {profile?.careerStats.kpm ?? 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">K/D RATIO</div>
                    <div className="font-bold text-on-surface">
                      {profile?.careerStats.kdRatio !== null && profile?.careerStats.kdRatio !== undefined
                        ? profile.careerStats.kdRatio
                        : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">MATCH MVPS</div>
                    <div className="font-bold text-gold">
                      {profile ? profile.careerStats.matchMvps : 'N/A'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Valuation Comparison Strip */}
            <div className="grid grid-cols-1 gap-2 rounded-sm border border-outline-strong bg-surface-secondary p-3 font-mono text-xs tabular-nums sm:grid-cols-3">
              <div>
                <div className="text-[9px] uppercase text-on-surface-muted">S1 FINAL MARKET VALUE</div>
                <div className="mt-0.5 text-base font-bold text-on-surface">
                  {s1MarketInr !== null ? formatCroresShort(s1MarketInr) : 'N/A'}
                </div>
              </div>
              <div className="border-outline sm:border-l sm:pl-3">
                <div className="text-[9px] uppercase text-gold">S2 OPENING BASE PRICE</div>
                <div className="mt-0.5 text-lg font-extrabold text-gold">
                  {formatINR(openingPriceInr)}
                </div>
              </div>
              <div className="border-outline sm:border-l sm:pl-3">
                <div className="text-[9px] uppercase text-on-surface-muted">BID INCREMENTS / 2× FORCE</div>
                <div className="mt-0.5 font-bold text-on-surface">
                  +₹1 / +₹2 / +₹5 Cr • {formatINR(openingPriceInr * 2)}
                </div>
              </div>
            </div>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              whileHover={{ y: -2, scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              onClick={onEnterAuction}
              className="stage-sheen inline-flex w-full items-center justify-center gap-gutter-sm rounded-sm bg-primary px-gutter-xl py-gutter-md font-label text-label-lg uppercase tracking-wider text-on-primary transition-colors duration-state-change hover:bg-primary-container hover:text-on-primary-container"
            >
              <span className="material-symbols-outlined text-title-md">gavel</span>
              <span>{primaryButtonLabel}</span>
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
