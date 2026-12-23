import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { formatINR } from '../config/tournamentConfig';
import { isOneTeamFull } from '../engine/auctionEngine';
import type { AuctionPlayerProfile } from '../engine/auctionProfileEngine';
import { getSeason2TierMeta } from '../engine/season2Economy';
import { PlayerIntroReveal } from '../components/PlayerIntroReveal';
import { ResilientImage } from '../components/ResilientImage';
import { playWheelTick } from '../utils/sound';
import type { ActionResult, AuctionState, ScreenRoute } from '../types/auction';

interface RandomSelectionProps {
  state: AuctionState;
  lobbyProfiles?: AuctionPlayerProfile[];
  onNavigate: (route: ScreenRoute) => void;
  onStartSpin: () => ActionResult;
  onCompleteSpin: (playerId: string) => ActionResult;
  onEnterAuction: () => ActionResult;
  onAutoCompleteSquad: () => ActionResult;
  onToggleSound: () => void;
}

export function RandomSelection({
  state,
  lobbyProfiles,
  onNavigate,
  onStartSpin,
  onCompleteSpin,
  onEnterAuction,
  onAutoCompleteSquad,
  onToggleSound,
}: RandomSelectionProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const angleRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const spinLockRef = useRef(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [spotlightDismissed, setSpotlightDismissed] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const available = state.players.filter((p) => p.status === 'AVAILABLE');
  const activePlayer = state.players.find((p) => p.id === state.activePlayerId) ?? null;
  const fullCheck = isOneTeamFull(state);

  useEffect(() => {
    if (activePlayer) {
      setSpotlightDismissed(false);
    }
  }, [activePlayer?.id]);

  const drawWheel = useCallback(
    (angleRad: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = w / 2 - 6;
      ctx.clearRect(0, 0, w, h);

      if (state.players.length === 0) return;

      const slice = (Math.PI * 2) / state.players.length;

      state.players.forEach((p, i) => {
        const start = angleRad + i * slice;
        const end = start + slice;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, start, end);
        ctx.closePath();

        if (p.status === 'SOLD') {
          ctx.fillStyle = '#141414';
        } else if (p.status === 'ACTIVE') {
          ctx.fillStyle = '#F05A28';
        } else {
          ctx.fillStyle = i % 2 === 0 ? '#202020' : '#2A2A2A';
        }
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = p.status === 'ACTIVE' ? '#FFFFFF' : '#313030';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, r - 5, start + 0.02, end - 0.02);
        ctx.lineWidth = 8;
        ctx.strokeStyle =
          p.status === 'SOLD'
            ? '#2A2A2A'
            : p.tier === 1
              ? '#E5B84B'
              : p.tier === 2
                ? '#B8C0CC'
                : '#B9784E';
        ctx.stroke();

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(start + slice / 2);
        ctx.textAlign = 'right';
        ctx.fillStyle =
          p.status === 'SOLD' ? '#5A5A5A' : p.status === 'ACTIVE' ? '#101010' : '#FFFFFF';
        ctx.font = '700 18px "Sofia Sans Extra Condensed", sans-serif';
        ctx.fillText(p.name.toUpperCase() + (p.status === 'SOLD' ? ' (SOLD)' : ''), r - 22, 6);
        ctx.restore();
      });
    },
    [state.players]
  );

  useEffect(() => {
    drawWheel(angleRef.current);
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        drawWheel(angleRef.current);
      });
    }
  }, [drawWheel]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      spinLockRef.current = false;
    };
  }, []);

  const handleSpin = () => {
    if (
      state.isPaused ||
      spinLockRef.current ||
      isSpinning ||
      state.activePlayerId ||
      available.length === 0 ||
      fullCheck.oneFull
    ) {
      return;
    }

    const startRes = onStartSpin();
    if (!startRes.ok) return;

    spinLockRef.current = true;
    setIsSpinning(true);

    const chosen = available[Math.floor(Math.random() * available.length)];
    const chosenIdx = state.players.findIndex((p) => p.id === chosen.id);
    const slice = (Math.PI * 2) / state.players.length;

    const targetMod = -Math.PI / 2 - (chosenIdx * slice + slice / 2);
    const twoPi = Math.PI * 2;
    const startAngle = angleRef.current;
    const normalizedStart = ((startAngle % twoPi) + twoPi) % twoPi;
    const normalizedTarget = ((targetMod % twoPi) + twoPi) % twoPi;
    const delta = ((normalizedTarget - normalizedStart) % twoPi + twoPi) % twoPi;
    const extraSpins = prefersReducedMotion ? twoPi * 2 : twoPi * (7 + Math.floor(Math.random() * 3));
    const totalRotation = extraSpins + delta;

    const duration = prefersReducedMotion ? 900 : 4500;
    const startTime = performance.now();
    let lastTickSlice = -1;

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - t, 4);
      const nextAngle = startAngle + totalRotation * eased;
      angleRef.current = nextAngle;
      drawWheel(nextAngle);

      const tickSlice = Math.floor((((nextAngle % twoPi) + twoPi) % twoPi) / slice);
      if (tickSlice !== lastTickSlice) {
        lastTickSlice = tickSlice;
        playWheelTick(state.soundSettings, t);
      }

      if (t < 1) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        rafRef.current = null;
        spinLockRef.current = false;
        setIsSpinning(false);
        onCompleteSpin(chosen.id);
      }
    };

    rafRef.current = requestAnimationFrame(animate);
  };

  const handleProceedToArena = () => {
    const res = onEnterAuction();
    if (res.ok) {
      onNavigate('arena');
    }
  };

  const handleAutoAssignRemaining = () => {
    const res = onAutoCompleteSquad();
    if (res.ok) {
      onNavigate('arena');
    }
  };

  const totalPlayers = state.players.length;
  let spinButtonLabel = 'SPIN WHEEL';
  let spinDisabled = isSpinning || state.isPaused;
  if (state.isPaused) {
    spinButtonLabel = 'PAUSED BY ADMIN';
    spinDisabled = true;
  } else if (totalPlayers === 0) {
    spinButtonLabel = 'NO PLAYERS IN POOL';
    spinDisabled = true;
  } else if (state.status === 'COMPLETED' || (available.length === 0 && !activePlayer)) {
    spinButtonLabel = `ALL ${totalPlayers} PLAYERS ALLOCATED`;
    spinDisabled = true;
  } else if (fullCheck.oneFull && fullCheck.openTeamId) {
    spinButtonLabel = `AUTO-ASSIGN TO ${state.teams[fullCheck.openTeamId].name.toUpperCase()}`;
    spinDisabled = true;
  } else if (activePlayer) {
    spinButtonLabel = 'PLAYER REVEALED';
    spinDisabled = true;
  } else if (isSpinning) {
    spinButtonLabel = 'SPINNING...';
  }

  const activePlayerRank = activePlayer
    ? state.players.findIndex((p) => p.id === activePlayer.id) + 1
    : 1;
  const muted = state.soundSettings.muted || state.soundMuted;

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
      {/* Left: Random Wheel Stage */}
      <div className="lg:col-span-7 flex flex-col items-center gap-gutter-lg">
        {state.isPaused && (
          <div
            role="status"
            className="w-full bg-gold-container border-2 border-gold text-on-gold-container rounded-sm px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm"
          >
            <span className="font-label text-label-sm uppercase">
              Auction Paused — Resume inside Live Arena to continue spinning
            </span>
            <button
              type="button"
              onClick={() => onNavigate('arena')}
              className="px-gutter-sm py-1 bg-surface text-on-surface rounded-sm font-label text-[11px] uppercase shrink-0"
            >
              Live Arena
            </button>
          </div>
        )}

        <div className="text-center">
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            Random Draw • 4.5s Deceleration
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg uppercase text-on-surface">
            Player Selection Wheel
          </h1>
          <p className="font-body text-body-md text-on-surface-muted">
            {fullCheck.oneFull && fullCheck.openTeamId && fullCheck.fullTeamId
              ? `${state.teams[fullCheck.fullTeamId].name} is locked (4/4). Remaining players auto-assign to ${state.teams[fullCheck.openTeamId].name} at 1× base price.`
              : `Equal probability across ${available.length} remaining player${available.length === 1 ? '' : 's'}. Sold players are locked out.`}
          </p>
        </div>

        {/* Wheel Container */}
        <div className="relative flex flex-col items-center justify-center">
          <div className={`z-20 -mb-3 flex flex-col items-center ${isSpinning ? 'animate-pointer-tick' : ''}`}>
            <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-primary drop-shadow-[0_2px_6px_rgba(240,90,40,0.65)]" />
          </div>

          <div className="relative">
            {isSpinning && (
              <div
                aria-hidden="true"
                className="animate-wheel-halo absolute -inset-3 rounded-full border-2 border-primary/60 shadow-[0_0_40px_rgba(240,90,40,0.45)] pointer-events-none"
              />
            )}
            <div
              className={`relative p-gutter-sm rounded-full bg-surface-card border-2 transition-colors duration-200 ${
                isSpinning ? 'border-primary' : activePlayer ? 'border-gold' : 'border-outline-strong'
              }`}
            >
              <canvas
                ref={canvasRef}
                width={420}
                height={420}
                className="w-[290px] h-[290px] sm:w-[420px] sm:h-[420px] rounded-full block"
              />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <motion.div
                  animate={isSpinning ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                  transition={isSpinning ? { repeat: Infinity, duration: 0.65 } : { duration: 0.2 }}
                  className="w-16 h-16 rounded-full bg-surface border-2 border-primary flex items-center justify-center shadow-lg"
                >
                  <span className="font-headline text-headline-sm uppercase text-primary">SPL</span>
                </motion.div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-gutter-md">
          {fullCheck.oneFull && fullCheck.openTeamId && !activePlayer ? (
            <motion.button
              type="button"
              disabled={state.isPaused}
              whileHover={!state.isPaused ? { y: -2, scale: 1.02 } : undefined}
              whileTap={!state.isPaused ? { scale: 0.97 } : undefined}
              onClick={handleAutoAssignRemaining}
              className="stage-sheen inline-flex items-center justify-center gap-gutter-sm bg-gold text-on-gold px-gutter-xl py-gutter-md rounded-sm border-2 border-gold font-label text-label-lg uppercase tracking-wider font-bold whitespace-nowrap disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-title-md">bolt</span>
              <span>AUTO-ASSIGN REMAINING TO {state.teams[fullCheck.openTeamId].name.toUpperCase()} (1× BASE)</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              disabled={spinDisabled}
              whileHover={!spinDisabled ? { y: -2, scale: 1.03 } : undefined}
              whileTap={!spinDisabled ? { scale: 0.96 } : undefined}
              onClick={handleSpin}
              title="Spin the wheel to randomly select the next player"
              className="stage-sheen inline-flex items-center justify-center gap-gutter-sm bg-primary text-on-primary px-gutter-xl py-gutter-md rounded-sm border border-primary font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-state-change whitespace-nowrap"
            >
              <span className={`material-symbols-outlined text-title-md ${isSpinning ? 'animate-spin' : ''}`}>
                casino
              </span>
              <span>{spinButtonLabel}</span>
            </motion.button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            title={muted ? 'Unmute wheel sound effects' : 'Mute wheel sound effects'}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-md bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-title-md">
              {muted ? 'volume_off' : 'volume_up'}
            </span>
            <span>{muted ? 'Sound Off' : 'Sound On'}</span>
          </button>

          {state.status === 'COMPLETED' && (
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => onNavigate('results')}
              className="inline-flex items-center justify-center gap-gutter-sm bg-surface-card text-on-surface px-gutter-lg py-gutter-md rounded-sm border border-gold font-label text-label-lg uppercase tracking-wider hover:border-primary transition-colors duration-state-change whitespace-nowrap"
            >
              <span>VIEW FINAL RESULTS</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Right: Reveal Card & Pool Status */}
      <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
        <section
          className={`bg-surface-card border-2 ${
            activePlayer
              ? 'border-primary shadow-[0_0_28px_-6px_rgba(240,90,40,0.45)]'
              : 'border-outline-strong'
          } rounded-sm p-gutter-lg flex flex-col gap-gutter-md transition-all duration-200`}
        >
          <div className="flex items-center justify-between border-b border-outline pb-gutter-sm">
            <span className="font-label text-label-sm uppercase text-on-surface-muted">Next Up on Stage</span>
            {activePlayer ? (
              <motion.span
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                className="px-gutter-sm py-gutter-xs rounded-sm bg-primary text-on-primary font-label text-label-sm uppercase"
              >
                SELECTED
              </motion.span>
            ) : (
              <span className="px-gutter-sm py-gutter-xs rounded-sm bg-surface-elevated text-on-surface-muted font-label text-label-sm uppercase">
                {isSpinning ? 'Spinning...' : fullCheck.oneFull ? 'Auto-Completion Ready' : 'Awaiting Spin'}
              </span>
            )}
          </div>

          <AnimatePresence mode="wait">
            {!activePlayer ? (
              <motion.div
                key="awaiting"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="py-gutter-xl text-center flex flex-col items-center gap-gutter-sm"
              >
                <span
                  className={`material-symbols-outlined text-display-lg ${
                    isSpinning ? 'text-primary animate-spin' : 'text-on-surface-muted'
                  }`}
                >
                  {fullCheck.oneFull ? 'bolt' : 'sync'}
                </span>
                <p className="font-headline text-headline-md uppercase text-on-surface">
                  {available.length === 0
                    ? `All ${totalPlayers} Players Allocated`
                    : fullCheck.oneFull && fullCheck.openTeamId
                      ? `Only ${state.teams[fullCheck.openTeamId].name} Eligible`
                      : isSpinning
                        ? 'Drawing Next Contender...'
                        : 'Spin to Draw Next Player'}
                </p>
                <p className="font-body text-body-md text-on-surface-muted">
                  {available.length === 0
                    ? 'Both squads are complete. Proceed to Final Results.'
                    : fullCheck.oneFull && fullCheck.openTeamId
                      ? `No bidding or coin flip needed — click Auto-Assign to complete ${state.teams[fullCheck.openTeamId].name} at 1× base price.`
                      : 'Every available player has an equal chance of being selected.'}
                </p>
              </motion.div>
            ) : (
              <motion.div
                key={activePlayer.id}
                initial={{ opacity: 0, scale: 0.92, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                className="flex flex-col gap-gutter-md"
              >
                <div className="flex items-center gap-gutter-md">
                  <ResilientImage
                    src={activePlayer.avatar}
                    alt={activePlayer.name}
                    fallbackLabel={activePlayer.name}
                    className="w-24 h-28 rounded-sm object-cover border-2 border-primary shrink-0 shadow-lg text-headline-lg"
                  />
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <span
                      className={`inline-flex self-start items-center px-gutter-sm py-gutter-xs rounded-sm border font-label text-label-sm uppercase ${
                        getSeason2TierMeta(activePlayer.tierLabel).badgeClasses
                      }`}
                    >
                      {getSeason2TierMeta(activePlayer.tierLabel).displayLabel}
                    </span>
                    <h2 className="font-headline text-display-lg uppercase text-on-surface leading-none truncate">
                      {activePlayer.name.toUpperCase()}
                    </h2>
                    <span className="font-mono text-mono-md text-primary tabular-nums">
                      Base: {formatINR(activePlayer.basePrice)} • 2× Coin Flip: {formatINR(activePlayer.basePrice * 2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                  <button
                    type="button"
                    onClick={() => setSpotlightDismissed(false)}
                    className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary"
                  >
                    Replay Intro Reveal
                  </button>
                  <motion.button
                    type="button"
                    whileHover={{ y: -2, scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleProceedToArena}
                    className="stage-sheen inline-flex items-center justify-center gap-gutter-sm bg-primary text-on-primary px-gutter-lg py-gutter-sm rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container transition-colors duration-state-change"
                  >
                    <span className="material-symbols-outlined text-title-md">gavel</span>
                    <span>ENTER AUCTION</span>
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Remaining Pool List with Player Photos */}
        <section className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
            <h2 className="font-headline text-headline-sm uppercase text-on-surface">
              Player Pool ({available.length} Remaining)
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-muted">{totalPlayers} Total</span>
          </div>
          <div className="grid grid-cols-2 gap-gutter-xs">
            {state.players.map((p) => {
              const isSold = p.status === 'SOLD';
              const isAct = p.status === 'ACTIVE';
              const cls = isSold
                ? 'bg-surface border-outline text-on-surface-muted opacity-50'
                : isAct
                  ? 'bg-primary-container border-primary text-on-primary-container scale-[1.02]'
                  : 'bg-surface-card border-outline-strong text-on-surface';

              return (
                <div
                  key={p.id}
                  className={`px-gutter-sm py-gutter-xs border rounded-sm flex items-center justify-between gap-gutter-xs transition-all duration-200 ${cls}`}
                >
                  <div className="flex items-center gap-gutter-xs min-w-0">
                    <ResilientImage
                      src={p.avatar}
                      alt={p.name}
                      fallbackLabel={p.name}
                      className="w-7 h-7 rounded-sm object-cover shrink-0 border border-outline-strong"
                    />
                    <span className="font-headline text-headline-sm uppercase truncate">{p.name}</span>
                  </div>
                  <span className="font-label text-[10px] uppercase shrink-0">{p.status}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Cinematic Player Introduction Overlay */}
      <PlayerIntroReveal
        open={Boolean(activePlayer && state.status === 'PLAYER_REVEAL' && !spotlightDismissed)}
        player={activePlayer}
        profile={activePlayer ? lobbyProfiles?.find((p) => p.player.id === activePlayer.id) ?? null : null}
        playerRank={activePlayerRank}
        totalPlayers={totalPlayers}
        remainingPoolCount={available.length}
        auctionStatusLabel={state.isPaused ? 'PAUSED' : 'PLAYER REVEALED'}
        soundSettings={state.soundSettings}
        primaryButtonLabel="START BIDDING"
        onEnterAuction={handleProceedToArena}
        onDismiss={() => setSpotlightDismissed(true)}
      />
    </main>
  );
}
