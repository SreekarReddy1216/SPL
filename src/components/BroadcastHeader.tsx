import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { SoundControlsPanel } from './SoundControlsPanel';
import type { AuctionState, ScreenRoute, SoundSettings } from '../types/auction';

interface BroadcastHeaderProps {
  currentRoute: ScreenRoute;
  onNavigate: (route: ScreenRoute) => void;
  state: AuctionState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onToggleSound: () => void;
  onUpdateSoundSettings: (next: SoundSettings) => void;
  onToggleFullscreen: () => void;
  onOpenReset: () => void;
}

const NAV_ITEMS: { route: ScreenRoute; label: string }[] = [
  { route: 'home', label: 'Home' },
  { route: 'setup', label: 'Admin' },
  { route: 'rankings', label: 'Rankings' },
  { route: 'selection', label: 'Wheel' },
  { route: 'arena', label: 'Arena' },
  { route: 'rosters', label: 'Rosters' },
  { route: 'analytics', label: 'Analytics' },
  { route: 'game-analytics', label: 'Game Analytics' },
  { route: 'results', label: 'Results' },
];

function getMonogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
  }
  if (words.length === 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return title.slice(0, 2).toUpperCase() || 'SP';
}

export function BroadcastHeader({
  currentRoute,
  onNavigate,
  state,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onToggleSound,
  onUpdateSoundSettings,
  onToggleFullscreen,
  onOpenReset,
}: BroadcastHeaderProps) {
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);

  const totalPlayers = state.players.length;
  const soldCount = state.players.filter((p) => p.status === 'SOLD').length;
  const isLive =
    !state.isPaused &&
    (state.status === 'ACTIVE_BIDDING' ||
      state.status === 'PLAYER_REVEAL' ||
      state.status === 'SPINNING');
  const isResults = currentRoute === 'results' || state.status === 'COMPLETED';

  const subtitle = state.isPaused
    ? 'Auction Paused'
    : currentRoute === 'arena'
      ? 'Control Room'
      : 'Official Squad Draft';
  const statusLabel = state.isPaused ? 'PAUSED' : state.status.replace(/_/g, ' ');
  const monogram = getMonogram(state.tournamentTitle);
  const muted = state.soundSettings.muted || state.soundMuted;

  return (
    <header className="sticky top-0 z-40 bg-surface-secondary/95 backdrop-blur-sm border-b border-outline-strong">
      <div className="max-w-7xl mx-auto px-gutter-md lg:px-gutter-lg h-16 flex items-center justify-between gap-gutter-sm">
        <motion.button
          type="button"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => onNavigate('home')}
          className="flex items-center gap-gutter-sm shrink-0 text-left focus-visible:outline-2 focus-visible:outline-primary rounded-sm"
        >
          <div className="w-9 h-9 bg-primary text-on-primary rounded-sm flex items-center justify-center font-headline text-headline-sm uppercase shadow-sm">
            <span>{monogram}</span>
          </div>
          <div className="flex flex-col">
            <span className="font-headline text-headline-sm uppercase leading-none text-on-surface whitespace-nowrap">
              {state.tournamentTitle}
            </span>
            <span
              className={`font-label text-label-sm uppercase leading-none whitespace-nowrap ${
                state.isPaused ? 'text-gold' : 'text-on-surface-muted'
              }`}
            >
              {subtitle}
            </span>
          </div>
        </motion.button>

        <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5">
          {NAV_ITEMS.map((item) => {
            const active = currentRoute === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => onNavigate(item.route)}
                className={`relative px-2.5 xl:px-3 py-gutter-sm rounded-sm font-label text-label-sm uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors duration-state-change ${
                  active ? 'text-on-primary' : 'text-on-surface-muted hover:text-on-surface hover:bg-surface-card'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="desktop-nav-active"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 bg-primary rounded-sm"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-gutter-xs shrink-0">
          {state.isPaused ? (
            <span
              role="status"
              className="hidden xl:inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-gold-container border border-gold text-on-gold-container font-label text-label-sm uppercase tracking-wider whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full bg-gold" />
              <span>PAUSED</span>
            </span>
          ) : isLive ? (
            <span
              role="status"
              title={`Current auction state: ${statusLabel}`}
              className="hidden xl:inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-secondary text-on-secondary font-label text-label-sm uppercase tracking-wider whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full bg-on-secondary animate-pulse" />
              <span>{statusLabel}</span>
            </span>
          ) : (
            <span
              role="status"
              title={`Current auction state: ${statusLabel}`}
              className="hidden xl:inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-surface-card border border-outline-strong text-on-surface font-label text-label-sm uppercase tracking-wider whitespace-nowrap"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isResults ? 'bg-gold' : 'bg-primary'
                }`}
              />
              <span>{statusLabel}</span>
            </span>
          )}

          <motion.span
            key={`${soldCount}-${totalPlayers}`}
            initial={{ scale: 1.12, opacity: 0.75 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="hidden sm:inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-surface-card border border-outline text-on-surface font-mono text-mono-sm tabular-nums whitespace-nowrap"
          >
            {soldCount}/{totalPlayers} SOLD
          </motion.span>

          <div className="flex items-center gap-gutter-xs">
            <motion.button
              type="button"
              whileHover={canUndo ? { scale: 1.06 } : undefined}
              whileTap={canUndo ? { scale: 0.94 } : undefined}
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo last action (Ctrl+Z)"
              aria-label="Undo last action"
              className="inline-flex items-center justify-center w-9 h-9 bg-surface-card text-on-surface rounded-sm border border-outline-strong hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md">undo</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={canRedo ? { scale: 1.06 } : undefined}
              whileTap={canRedo ? { scale: 0.94 } : undefined}
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo last undone action (Ctrl+Y)"
              aria-label="Redo last undone action"
              className="inline-flex items-center justify-center w-9 h-9 bg-surface-card text-on-surface rounded-sm border border-outline-strong hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md">redo</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              onClick={onOpenReset}
              title="Reset Auction (requires confirmation)"
              aria-label="Reset auction"
              className="inline-flex items-center justify-center w-9 h-9 bg-surface-card text-on-surface-muted hover:text-on-surface rounded-sm border border-outline-strong hover:border-secondary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md">restart_alt</span>
            </motion.button>
          </div>

          <div className="relative flex items-center gap-1">
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              onClick={onToggleSound}
              title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
              aria-label="Toggle sound"
              className={`inline-flex items-center justify-center w-9 h-9 bg-surface-card rounded-sm border transition-colors duration-state-change ${
                muted
                  ? 'border-error/70 text-error'
                  : 'border-outline-strong text-on-surface hover:border-primary'
              }`}
            >
              <span className="material-symbols-outlined text-title-md">
                {muted ? 'volume_off' : 'volume_up'}
              </span>
            </motion.button>

            <button
              type="button"
              onClick={() => setAudioMenuOpen((v) => !v)}
              title="Audio volume & individual sound cue settings"
              aria-label="Sound settings"
              aria-expanded={audioMenuOpen}
              className="inline-flex items-center justify-center w-7 h-9 bg-surface-card text-on-surface-muted hover:text-on-surface rounded-sm border border-outline-strong hover:border-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-body-md">tune</span>
            </button>

            <AnimatePresence>
              {audioMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  className="absolute right-0 top-11 z-50 w-80 bg-surface-card border-2 border-outline-strong rounded-sm p-gutter-md shadow-2xl"
                >
                  <div className="flex items-center justify-between border-b border-outline pb-2 mb-3">
                    <span className="font-headline text-headline-sm uppercase text-on-surface">
                      Audio &amp; Sound Cues
                    </span>
                    <button
                      type="button"
                      onClick={() => setAudioMenuOpen(false)}
                      aria-label="Close audio settings"
                      className="text-on-surface-muted hover:text-on-surface"
                    >
                      <span className="material-symbols-outlined text-body-lg">close</span>
                    </button>
                  </div>
                  <SoundControlsPanel
                    compact
                    settings={state.soundSettings}
                    onChange={onUpdateSoundSettings}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <motion.button
            type="button"
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={onToggleFullscreen}
            title="Toggle Fullscreen Mode"
            aria-label="Toggle fullscreen"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 bg-surface-card text-on-surface rounded-sm border border-outline-strong hover:border-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-title-md">fullscreen</span>
          </motion.button>
        </div>
      </div>

      <nav
        aria-label="Mobile"
        className="lg:hidden flex items-center gap-gutter-xs overflow-x-auto px-gutter-md py-gutter-sm border-t border-outline bg-surface"
      >
        {NAV_ITEMS.map((item) => {
          const active = currentRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onNavigate(item.route)}
              className={`shrink-0 px-gutter-sm py-gutter-xs rounded-sm font-label text-label-sm uppercase whitespace-nowrap transition-colors duration-state-change ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-card text-on-surface-muted'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
