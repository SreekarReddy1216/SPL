import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Maximize2,
  RotateCcw,
  Redo2,
  Shield,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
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

const PUBLIC_NAV_ITEMS: { route: ScreenRoute; label: string }[] = [
  { route: 'home', label: 'Overview' },
  { route: 'tournaments', label: 'Tournaments' },
  { route: 'auctions', label: 'Auctions' },
  { route: 'matches', label: 'Match Centre' },
  { route: 'players', label: 'Players' },
  { route: 'market', label: 'Market' },
  { route: 'analytics', label: 'Analytics' },
];

const ARENA_ROUTES: ScreenRoute[] = [
  'setup',
  'rankings',
  'selection',
  'arena',
  'rosters',
  'results',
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

  const isArenaContext = ARENA_ROUTES.includes(currentRoute);
  const totalPlayers = state.players.length;
  const soldCount = state.players.filter((p) => p.status === 'SOLD').length;
  const isLive =
    !state.isPaused &&
    (state.status === 'ACTIVE_BIDDING' ||
      state.status === 'PLAYER_REVEAL' ||
      state.status === 'SPINNING');

  const statusLabel = state.isPaused ? 'PAUSED' : state.status.replace(/_/g, ' ');
  const monogram = getMonogram(state.tournamentTitle);
  const muted = state.soundSettings.muted || state.soundMuted;

  return (
    <header className="sticky top-0 z-40 border-b border-outline-strong bg-surface-secondary/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 lg:px-6">
        {/* Brand Identity */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex min-w-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-primary/50 bg-primary text-on-primary font-headline text-lg font-extrabold uppercase tracking-wider">
            {monogram}
          </div>
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-headline text-lg font-bold uppercase leading-none tracking-wide text-on-surface max-w-[140px] sm:max-w-[200px] xl:max-w-none">
              {state.tournamentTitle}
            </span>
            <span className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.14em] text-on-surface-muted max-w-[140px] sm:max-w-[200px] xl:max-w-none">
              {isArenaContext
                ? state.isPaused
                  ? 'Auction Paused'
                  : 'Auction Control Room'
                : 'BGMI League Broadcast'}
            </span>
          </div>
        </button>

        {/* Desktop Primary Navigation */}
        <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5">
          {PUBLIC_NAV_ITEMS.map((item) => {
            const active = currentRoute === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => onNavigate(item.route)}
                className={`relative px-3 py-1.5 rounded-sm font-mono text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
                  active
                    ? 'text-on-surface'
                    : 'text-on-surface-muted hover:text-on-surface hover:bg-surface-card'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="desktop-nav-active"
                    transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                    className="absolute inset-x-1 bottom-0 h-[2px] bg-primary"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Utility & Operator Cluster */}
        <div className="flex shrink-0 items-center gap-1.5">
          {isArenaContext ? (
            <>
              <span
                role="status"
                title={`Current auction state: ${statusLabel}`}
                className={`hidden xl:inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
                  state.isPaused
                    ? 'border-gold/50 bg-gold-container text-on-gold-container'
                    : isLive
                      ? 'border-error/50 bg-intrepid-container text-on-intrepid-container'
                      : 'border-outline-strong bg-surface-card text-on-surface'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    state.isPaused
                      ? 'bg-gold'
                      : isLive
                        ? 'bg-error animate-pulse'
                        : 'bg-primary'
                  }`}
                />
                <span>{statusLabel}</span>
              </span>

              <span className="hidden sm:inline-flex items-center rounded-sm border border-outline bg-surface-card px-2 py-1 font-mono text-[10px] font-bold tabular-nums text-on-surface">
                {soldCount}/{totalPlayers} SOLD
              </span>

              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo last action (Ctrl+Z)"
                aria-label="Undo last action"
                className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-outline-strong bg-surface-card text-on-surface transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo last undone action (Ctrl+Y)"
                aria-label="Redo last undone action"
                className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-outline-strong bg-surface-card text-on-surface transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onOpenReset}
                title="Reset Auction (requires confirmation)"
                aria-label="Reset auction"
                className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-outline-strong bg-surface-card text-on-surface-muted transition-colors hover:border-error hover:text-on-surface"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('arena')}
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-sm border border-outline-strong bg-surface-card px-2.5 font-mono text-[10px] font-bold uppercase tracking-wider text-on-surface transition-colors hover:border-primary"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLive ? 'bg-error animate-pulse' : 'bg-emerald-400'
                }`}
              />
              <span>Live Arena</span>
            </button>
          )}

          {/* Audio Mute & Mixer */}
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleSound}
              title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
              aria-label="Toggle sound"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-sm border bg-surface-card transition-colors ${
                muted
                  ? 'border-error/60 text-error'
                  : 'border-outline-strong text-on-surface hover:border-primary'
              }`}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>

            {isArenaContext && (
              <button
                type="button"
                onClick={() => setAudioMenuOpen((v) => !v)}
                title="Audio volume & sound cue settings"
                aria-label="Sound settings"
                aria-expanded={audioMenuOpen}
                className="inline-flex h-8 w-7 items-center justify-center rounded-sm border border-outline-strong bg-surface-card text-on-surface-muted transition-colors hover:border-primary hover:text-on-surface"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}

            <AnimatePresence>
              {audioMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="absolute right-0 top-10 z-50 w-80 rounded-sm border border-outline-strong bg-surface-card p-4 shadow-2xl"
                >
                  <div className="mb-3 flex items-center justify-between border-b border-outline pb-2">
                    <span className="font-headline text-base font-bold uppercase text-on-surface">
                      Audio &amp; Sound Cues
                    </span>
                    <button
                      type="button"
                      onClick={() => setAudioMenuOpen(false)}
                      aria-label="Close audio settings"
                      className="text-on-surface-muted hover:text-on-surface"
                    >
                      <X className="h-4 w-4" />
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

          {isArenaContext && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title="Toggle Fullscreen Mode"
              aria-label="Toggle fullscreen"
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-sm border border-outline-strong bg-surface-card text-on-surface transition-colors hover:border-primary"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Separated Admin Workspace Action */}
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            title="Private League Admin Workspace (RBAC)"
            className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors ${
              currentRoute === 'admin'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-strong bg-surface-card text-on-surface-muted hover:border-primary hover:text-on-surface'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Admin</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Strip */}
      <nav
        aria-label="Mobile"
        className="lg:hidden flex items-center gap-1 overflow-x-auto border-t border-outline bg-surface px-4 py-1.5"
      >
        {PUBLIC_NAV_ITEMS.map((item) => {
          const active = currentRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onNavigate(item.route)}
              className={`shrink-0 rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-card text-on-surface-muted hover:text-on-surface'
              }`}
            >
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onNavigate('arena')}
          className={`shrink-0 rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
            isArenaContext
              ? 'border border-primary bg-primary/15 text-primary'
              : 'border border-outline bg-surface-card text-on-surface-muted'
          }`}
        >
          Arena
        </button>
      </nav>
    </header>
  );
}
