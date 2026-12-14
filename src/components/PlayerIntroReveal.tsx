import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { formatINR, getTierFullLabel } from '../config/tournamentConfig';
import { playPlayerRevealCue } from '../utils/sound';
import { ResilientImage } from './ResilientImage';
import type { Player, SoundSettings } from '../types/auction';

interface PlayerIntroRevealProps {
  open: boolean;
  player: Player | null;
  playerRank: number;
  totalPlayers: number;
  remainingPoolCount: number;
  soundSettings: SoundSettings;
  primaryButtonLabel?: string;
  onEnterAuction: () => void;
  onDismiss: () => void;
}

export function PlayerIntroReveal({
  open,
  player,
  playerRank,
  totalPlayers,
  remainingPoolCount,
  soundSettings,
  primaryButtonLabel = 'ENTER AUCTION',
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

  const tierColors =
    player.tier === 1
      ? {
          border: 'border-gold',
          badge: 'bg-gold-container text-on-gold-container border-gold',
          glow: 'rgba(229, 184, 75, 0.55)',
          accent: 'text-gold',
        }
      : player.tier === 2
        ? {
            border: 'border-silver',
            badge: 'bg-silver-container text-on-silver-container border-silver',
            glow: 'rgba(184, 192, 204, 0.45)',
            accent: 'text-silver',
          }
        : {
            border: 'border-bronze',
            badge: 'bg-bronze-container text-on-bronze-container border-bronze',
            glow: 'rgba(185, 120, 78, 0.5)',
            accent: 'text-bronze',
          };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-surface/94 backdrop-blur-md p-gutter-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reveal-player-name"
        >
          {/* Dramatic Radial Stage Lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0"
            style={{
              background: `radial-gradient(circle at 50% 38%, ${tierColors.glow} 0%, rgba(16,16,16,0) 58%)`,
            }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 22 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            className={`relative max-w-lg w-full bg-surface-card border-2 ${tierColors.border} rounded-sm p-gutter-xl shadow-2xl flex flex-col items-center text-center gap-gutter-md overflow-hidden my-auto`}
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

            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06 }}
              className="flex items-center gap-gutter-xs flex-wrap justify-center"
            >
              <span className="px-gutter-md py-1 bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase tracking-widest">
                PLAYER INTRODUCTION
              </span>
              <span className="px-gutter-sm py-1 bg-surface-secondary border border-outline-strong text-on-surface-muted rounded-sm font-mono text-mono-sm tabular-nums">
                Rank #{playerRank} of {totalPlayers}
              </span>
            </motion.div>

            {/* Portrait Spotlight */}
            <motion.div
              initial={{ scale: 0.82, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.12, type: 'spring', stiffness: 300, damping: 22 }}
              className="relative"
            >
              <div
                aria-hidden="true"
                className={`absolute -inset-2 rounded-sm border ${tierColors.border} opacity-45 blur-[2px]`}
              />
              <ResilientImage
                src={player.avatar}
                alt={player.name}
                fallbackLabel={player.name}
                className={`relative w-44 h-56 sm:w-52 sm:h-64 rounded-sm object-cover border-2 ${tierColors.border} shadow-2xl text-display-xl`}
              />
            </motion.div>

            {/* Tier & Name */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.26 }}
              className="flex flex-col items-center gap-gutter-xs"
            >
              <span
                className={`px-gutter-sm py-1 rounded-sm border font-label text-label-sm uppercase ${tierColors.badge}`}
              >
                {getTierFullLabel(player.tier)}
              </span>

              <h2
                id="reveal-player-name"
                className="font-headline text-display-xl uppercase text-on-surface leading-none tracking-wide mt-1"
              >
                {player.name.toUpperCase()}
              </h2>
            </motion.div>

            {/* Details Grid */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="w-full grid grid-cols-3 gap-gutter-xs bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md"
            >
              <div>
                <span className="block font-label text-[11px] uppercase text-on-surface-muted">
                  Base Price
                </span>
                <span className="font-mono text-mono-md text-primary font-bold tabular-nums">
                  {formatINR(player.basePrice)}
                </span>
              </div>
              <div>
                <span className="block font-label text-[11px] uppercase text-on-surface-muted">
                  2× Coin Flip
                </span>
                <span className="font-mono text-mono-md text-gold font-bold tabular-nums">
                  {formatINR(player.basePrice * 2)}
                </span>
              </div>
              <div>
                <span className="block font-label text-[11px] uppercase text-on-surface-muted">
                  Pool Left
                </span>
                <span className="font-mono text-mono-md text-on-surface tabular-nums">
                  {remainingPoolCount} / {totalPlayers}
                </span>
              </div>
            </motion.div>

            <p className="font-mono text-mono-sm text-on-surface-muted">
              Bid Increments: +₹5 Cr • +₹2 Cr • +₹1 Cr
            </p>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.36 }}
              whileHover={{ y: -2, scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onEnterAuction}
              className="stage-sheen w-full inline-flex items-center justify-center gap-gutter-sm bg-primary text-on-primary px-gutter-xl py-gutter-md rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container transition-colors duration-state-change"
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
