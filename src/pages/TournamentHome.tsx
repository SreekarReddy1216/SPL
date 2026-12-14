import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  HERO_STAGE_IMAGE,
  formatINR,
} from '../config/tournamentConfig';
import { computeFinancialSnapshot, getSlotsPerTeam } from '../engine/auctionEngine';
import { PhotoPicker } from '../components/PhotoPicker';
import { ResilientImage } from '../components/ResilientImage';
import type { AuctionState, Player, ScreenRoute } from '../types/auction';

interface TournamentHomeProps {
  state: AuctionState;
  onNavigate: (route: ScreenRoute) => void;
  onUpdateTournamentInfo: (title: string, tagline: string) => void;
  onUpdateTeamInfo: (
    teamId: 'alpha' | 'bravo',
    name: string,
    captain: string,
    captainAvatar?: string
  ) => void;
}

type EditTarget = 'tournament' | 'alpha' | 'bravo' | null;

function formatTierPriceSummary(players: Player[]): string {
  if (players.length === 0) return 'No players assigned';
  const prices = players.map((p) => p.basePrice);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const priceText =
    minPrice === maxPrice ? formatINR(minPrice) : `${formatINR(minPrice)} – ${formatINR(maxPrice)}`;
  return `Base: ${priceText} • 2× Coin Flip: ${
    minPrice === maxPrice
      ? formatINR(minPrice * 2)
      : `${formatINR(minPrice * 2)} – ${formatINR(maxPrice * 2)}`
  }`;
}

export function TournamentHome({
  state,
  onNavigate,
  onUpdateTournamentInfo,
  onUpdateTeamInfo,
}: TournamentHomeProps) {
  const [editTarget, setEditTarget] = useState<EditTarget>(null);
  const [field1, setField1] = useState('');
  const [field2, setField2] = useState('');
  const [captainAvatarDraft, setCaptainAvatarDraft] = useState('');

  const fin = computeFinancialSnapshot(state);
  const totalPlayers = state.players.length;
  const slotsPerTeam = getSlotsPerTeam(state);
  const squadCap = slotsPerTeam + (state.config.captainSeparate ? 1 : 0);
  const soldCount = state.players.filter((p) => p.status === 'SOLD').length;
  const availCount = state.players.filter((p) => p.status === 'AVAILABLE').length;
  const progressPct = totalPlayers > 0 ? Math.round((soldCount / totalPlayers) * 100) : 0;

  const tier1Players = state.players.filter((p) => p.tier === 1);
  const tier2Players = state.players.filter((p) => p.tier === 2);
  const undergods = state.players.filter((p) => p.tier === 3);

  let startLabel = 'START AUCTION';
  if (state.status === 'COMPLETED') {
    startLabel = 'VIEW FINAL RESULTS';
  } else if (state.status === 'ACTIVE_BIDDING' && state.activePlayerId) {
    startLabel = 'RESUME LIVE ARENA';
  } else if (state.status === 'PLAYER_REVEAL' && state.activePlayerId) {
    startLabel = 'VIEW PLAYER REVEAL';
  } else if (state.status === 'SOLD' || state.status === 'FORCE_SOLD') {
    startLabel = 'CONTINUE IN ARENA';
  } else if (soldCount > 0) {
    startLabel = 'CONTINUE AUCTION';
  }

  const handleStartAuction = () => {
    if (state.status === 'COMPLETED') {
      onNavigate('results');
    } else if (
      (state.status === 'ACTIVE_BIDDING' ||
        state.status === 'SOLD' ||
        state.status === 'FORCE_SOLD') &&
      (state.activePlayerId || state.lastSoldRecord)
    ) {
      onNavigate('arena');
    } else {
      onNavigate('selection');
    }
  };

  const openEdit = (target: Exclude<EditTarget, null>) => {
    setEditTarget(target);
    if (target === 'tournament') {
      setField1(state.tournamentTitle);
      setField2(state.tournamentTagline);
      setCaptainAvatarDraft('');
    } else if (target === 'alpha') {
      setField1(state.teams.alpha.name);
      setField2(state.teams.alpha.captain);
      setCaptainAvatarDraft(state.teams.alpha.captainAvatar);
    } else {
      setField1(state.teams.bravo.name);
      setField2(state.teams.bravo.captain);
      setCaptainAvatarDraft(state.teams.bravo.captainAvatar);
    }
  };

  const handleSubmitEdit = (e: FormEvent) => {
    e.preventDefault();
    const v1 = field1.trim();
    const v2 = field2.trim();
    if (!v1 || !v2 || !editTarget) return;

    if (editTarget === 'tournament') {
      onUpdateTournamentInfo(v1, v2.toUpperCase());
    } else {
      onUpdateTeamInfo(editTarget, v1, v2, captainAvatarDraft);
    }
    setEditTarget(null);
  };

  return (
    <main className="flex-1">
      {/* Hero Broadcast Stage */}
      <section className="relative border-b border-outline-strong bg-surface-secondary overflow-hidden">
        <ResilientImage
          src={HERO_STAGE_IMAGE}
          alt="Esports tournament stage"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-surface via-surface/90 to-surface/65" />

        <div className="relative max-w-7xl mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl lg:py-section grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 flex flex-col gap-gutter-md"
          >
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="px-gutter-sm py-gutter-xs bg-primary-container text-on-primary-container border border-primary font-label text-label-sm uppercase tracking-wider rounded-sm">
                Official BGMI Draft • 2× Coin Flip No-Bid Rule
              </span>
              <span className="px-gutter-sm py-gutter-xs bg-surface-card border border-outline-strong text-on-surface font-mono text-mono-sm uppercase rounded-sm">
                STATE: {state.status.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm">
                <h1 className="font-headline text-display-xl-mobile md:text-display-xl uppercase text-on-surface tracking-wide text-balance">
                  {state.tournamentTitle}
                </h1>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => openEdit('tournament')}
                  title="Edit tournament branding"
                  aria-label="Edit tournament title and tagline"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-surface-card border border-outline-strong text-on-surface-muted hover:text-on-surface hover:border-primary transition-colors duration-state-change shrink-0"
                >
                  <span className="material-symbols-outlined text-body-lg">edit</span>
                </motion.button>
              </div>
              <p className="font-title text-title-md uppercase tracking-widest text-primary">
                {state.tournamentTagline}
              </p>
            </div>

            <p className="font-body text-body-lg text-on-surface-muted max-w-prose text-pretty">
              {state.teams.alpha.name} and {state.teams.bravo.name} compete with{' '}
              {formatINR(state.config.startingPursePerTeam)} each using global increments (₹5 Cr | ₹2 Cr | ₹1 Cr). Unbid players trigger a fair 50/50 coin flip at 2× base price.
            </p>

            {/* Auction Progress Bar */}
            <div className="bg-surface-card/90 border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-xs max-w-xl">
              <div className="flex items-center justify-between font-label text-label-sm uppercase">
                <span className="text-on-surface-muted">Auction Progress</span>
                <span className="font-mono text-on-surface tabular-nums">
                  {soldCount} Sold • {availCount} Remaining ({progressPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-surface rounded-sm overflow-hidden border border-outline">
                <motion.div
                  className="h-full bg-primary"
                  initial={false}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={handleStartAuction}
                className="stage-sheen inline-flex items-center justify-center gap-gutter-sm bg-primary text-on-primary px-gutter-xl py-gutter-md rounded-sm border border-primary font-label text-label-lg uppercase tracking-wider transition-colors duration-state-change hover:bg-primary-container hover:text-on-primary-container whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  play_arrow
                </span>
                <span>{startLabel}</span>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('rankings')}
                className="inline-flex items-center justify-center gap-gutter-sm bg-surface-card text-on-surface px-gutter-lg py-gutter-md rounded-sm border border-outline-strong font-label text-label-lg uppercase tracking-wider transition-colors duration-state-change hover:border-primary hover:bg-surface-elevated whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  leaderboard
                </span>
                <span>PLAYER RANKINGS</span>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('setup')}
                className="inline-flex items-center justify-center gap-gutter-sm bg-surface-card text-on-surface px-gutter-lg py-gutter-md rounded-sm border border-outline-strong font-label text-label-lg uppercase tracking-wider transition-colors duration-state-change hover:border-primary hover:bg-surface-elevated whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  tune
                </span>
                <span>ADMIN SETUP</span>
              </motion.button>
            </div>
          </motion.div>

          {/* Key Tournament Metrics */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-gutter-sm">
            {[
              {
                label: 'Combined League Budget',
                value: formatINR(fin.combinedStartingBudget),
                valueClass: 'font-mono text-mono-lg text-on-surface tabular-nums',
                sub: `${formatINR(state.config.startingPursePerTeam)} per team`,
              },
              {
                label: 'Combined Spending',
                value: formatINR(fin.combinedSpending),
                valueClass: 'font-mono text-mono-lg text-primary tabular-nums',
                sub: `${formatINR(fin.leagueRemainingBudget)} remaining`,
              },
              {
                label: 'Global Bid Increments',
                value: '₹5 / ₹2 / ₹1 Cr',
                valueClass: 'font-mono text-mono-md text-gold tabular-nums',
                sub: 'Selectable every bid',
              },
              {
                label: 'Squad Format',
                value: `${slotsPerTeam} + 1`,
                valueClass: 'font-mono text-mono-lg text-on-surface tabular-nums',
                sub: `${squadCap} players incl. Captain`,
              },
            ].map((metric, idx) => (
              <motion.div
                key={metric.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.06 * idx, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ y: -2 }}
                className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-xs transition-colors duration-state-change hover:border-primary/60"
              >
                <span className="font-label text-label-sm uppercase text-on-surface-muted">{metric.label}</span>
                <span className={metric.valueClass}>{metric.value}</span>
                <span className="font-body text-body-md text-on-surface-muted">{metric.sub}</span>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Two Captain / Team Panels */}
      <section className="max-w-7xl mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm mb-gutter-lg">
          <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg uppercase text-on-surface">
            Competing Franchises &amp; Budgets
          </h2>
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Captains are separate from the {slotsPerTeam} drafted slots
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg items-stretch">
          {(
            [
              {
                key: 'alpha' as const,
                badge: 'Squad 01 • Blue',
                border: 'border-team-alpha',
                badgeBg: 'bg-team-alpha-container text-on-team-alpha-container',
                hoverShadow: 'hover:shadow-[0_10px_28px_-10px_rgba(46,124,246,0.45)]',
                purse: fin.alphaPurse,
                spent: fin.alphaSpent,
                startPurse: fin.alphaStartingPurse,
                xInit: -14,
              },
              {
                key: 'bravo' as const,
                badge: 'Squad 02 • Orange',
                border: 'border-team-bravo',
                badgeBg: 'bg-team-bravo-container text-on-team-bravo-container',
                hoverShadow: 'hover:shadow-[0_10px_28px_-10px_rgba(240,90,40,0.45)]',
                purse: fin.bravoPurse,
                spent: fin.bravoSpent,
                startPurse: fin.bravoStartingPurse,
                xInit: 14,
              },
            ] as const
          ).map((cfg) => {
            const team = state.teams[cfg.key];
            const pctLeft = cfg.startPurse > 0 ? Math.round((cfg.purse / cfg.startPurse) * 100) : 0;
            const barClass =
              pctLeft > 50 ? 'bg-success' : pctLeft > 25 ? 'bg-gold' : 'bg-error';

            return (
              <motion.article
                key={cfg.key}
                initial={{ opacity: 0, x: cfg.xInit }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.32, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ y: -3 }}
                className={`stage-sheen bg-surface-card border-2 ${cfg.border} rounded-sm p-gutter-lg flex flex-col justify-between gap-gutter-md transition-shadow duration-200 ${cfg.hoverShadow}`}
              >
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="flex items-center gap-gutter-md">
                    <ResilientImage
                      src={team.captainAvatar}
                      alt={team.captain}
                      fallbackLabel={team.captain}
                      className={`w-20 h-20 rounded-sm border-2 ${cfg.border} object-cover shrink-0`}
                    />
                    <div>
                      <div className="flex items-center gap-gutter-xs mb-gutter-xs">
                        {team.logo && (
                          <ResilientImage
                            src={team.logo}
                            alt={`${team.name} crest`}
                            fallbackLabel={team.name}
                            className="w-6 h-6 rounded-sm object-cover border border-outline-strong"
                          />
                        )}
                        <span className={`inline-block px-gutter-sm py-0.5 ${cfg.badgeBg} font-label text-label-sm uppercase rounded-sm`}>
                          {cfg.badge}
                        </span>
                      </div>
                      <h3 className="font-headline text-headline-md uppercase text-on-surface">
                        {team.name}
                      </h3>
                      <p className="font-body text-body-md text-on-surface-muted">
                        Captain: <span className="text-on-surface font-semibold">{team.captain}</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(cfg.key)}
                    className={`px-gutter-sm py-gutter-xs bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface-muted hover:text-on-surface hover:${cfg.border} transition-colors duration-state-change`}
                  >
                    Edit
                  </button>
                </div>

                {/* Purse utilization bar */}
                <div className="flex flex-col gap-1">
                  <div className="w-full h-2.5 bg-surface rounded-sm overflow-hidden border border-outline">
                    <div className={`h-full ${barClass}`} style={{ width: `${pctLeft}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-gutter-sm pt-gutter-sm border-t border-outline">
                  <div>
                    <span className="block font-label text-label-sm uppercase text-on-surface-muted">Remaining Purse</span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {formatINR(cfg.purse)}
                    </span>
                  </div>
                  <div>
                    <span className="block font-label text-label-sm uppercase text-on-surface-muted">Spent</span>
                    <span className="font-mono text-mono-md text-primary tabular-nums">
                      {formatINR(cfg.spent)}
                    </span>
                  </div>
                  <div>
                    <span className="block font-label text-label-sm uppercase text-on-surface-muted">Players</span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {team.players.length}/{slotsPerTeam} ({team.players.length + 1}/{squadCap})
                    </span>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      </section>

      {/* Player Tier Distribution (Category & Base Price only) */}
      <section className="max-w-7xl mx-auto px-gutter-md lg:px-gutter-lg pb-gutter-xl">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm mb-gutter-lg">
          <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg uppercase text-on-surface">
            Player Tiers &amp; Base Prices
          </h2>
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            Global Bid Options for All Tiers: +₹5 Cr / +₹2 Cr / +₹1 Cr
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
          {(
            [
              {
                tier: 1 as const,
                title: 'Elite – Gold',
                players: tier1Players,
                border: 'border-gold',
                badge: 'bg-gold-container text-on-gold-container border-gold',
                text: 'text-gold',
                shadow: 'hover:shadow-[0_10px_24px_-10px_rgba(229,184,75,0.35)]',
              },
              {
                tier: 2 as const,
                title: 'Pro – Silver',
                players: tier2Players,
                border: 'border-silver',
                badge: 'bg-silver-container text-on-silver-container border-silver',
                text: 'text-silver',
                shadow: 'hover:shadow-[0_10px_24px_-10px_rgba(184,192,204,0.3)]',
              },
              {
                tier: 3 as const,
                title: 'Undergods – Bronze',
                players: undergods,
                border: 'border-bronze',
                badge: 'bg-bronze-container text-on-bronze-container border-bronze',
                text: 'text-bronze',
                shadow: 'hover:shadow-[0_10px_24px_-10px_rgba(185,120,78,0.35)]',
              },
            ] as const
          ).map((card, idx) => (
            <motion.article
              key={card.tier}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.14 + idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
              whileHover={{ y: -3 }}
              className={`stage-sheen bg-surface-card border ${card.border} rounded-sm p-gutter-lg flex flex-col justify-between gap-gutter-md transition-shadow duration-200 ${card.shadow}`}
            >
              <div className="flex items-center justify-between">
                <span className={`px-gutter-sm py-gutter-xs border rounded-sm font-label text-label-sm uppercase ${card.badge}`}>
                  {card.title}
                </span>
                <span className={`font-mono text-mono-md tabular-nums ${card.text}`}>
                  {card.players.length} {card.players.length === 1 ? 'Player' : 'Players'}
                </span>
              </div>

              <div className="flex flex-wrap gap-gutter-xs">
                {card.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-gutter-xs bg-surface-secondary border border-outline rounded-sm px-2 py-1"
                  >
                    <ResilientImage
                      src={p.avatar}
                      alt={p.name}
                      fallbackLabel={p.name}
                      loading="lazy"
                      className="w-7 h-7 rounded-sm object-cover shrink-0"
                    />
                    <span className="font-headline text-headline-sm uppercase text-on-surface">
                      {p.name}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                      {formatINR(p.basePrice)}
                    </span>
                  </div>
                ))}
              </div>

              <p className="font-mono text-mono-sm text-on-surface-muted border-t border-outline pt-gutter-xs">
                {formatTierPriceSummary(card.players)}
              </p>
            </motion.article>
          ))}
        </div>
      </section>

      {/* Quick Edit Dialog */}
      <AnimatePresence>
        {editTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/80 backdrop-blur-[2px] p-gutter-md overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-edit-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="bg-surface-card text-on-surface border border-outline-strong rounded-sm p-gutter-lg max-w-md w-full my-auto shadow-2xl"
            >
              <header className="border-b border-outline pb-gutter-sm mb-gutter-md flex items-center justify-between">
                <h2 id="dialog-edit-title" className="font-headline text-headline-md uppercase text-on-surface">
                  {editTarget === 'tournament'
                    ? 'Edit Tournament Info'
                    : `Edit ${state.teams[editTarget].name}`}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  aria-label="Close"
                  className="text-on-surface-muted hover:text-on-surface"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </header>
              <form onSubmit={handleSubmitEdit} className="flex flex-col gap-gutter-md">
                <div>
                  <label
                    htmlFor="input-field-1"
                    className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs"
                  >
                    {editTarget === 'tournament' ? 'League Name' : 'Team Name'}
                  </label>
                  <input
                    id="input-field-1"
                    type="text"
                    required
                    value={field1}
                    onChange={(e) => setField1(e.target.value)}
                    className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="input-field-2"
                    className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs"
                  >
                    {editTarget === 'tournament' ? 'Tagline / Subtitle' : 'Captain Name'}
                  </label>
                  <input
                    id="input-field-2"
                    type="text"
                    required
                    value={field2}
                    onChange={(e) => setField2(e.target.value)}
                    className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md focus:border-primary focus:outline-none"
                  />
                </div>
                {editTarget !== 'tournament' && (
                  <PhotoPicker
                    label="Captain Portrait"
                    value={captainAvatarDraft}
                    fallbackLabel={field2}
                    onChange={setCaptainAvatarDraft}
                  />
                )}
                <footer className="flex items-center justify-end gap-gutter-sm pt-gutter-sm">
                  <button
                    type="button"
                    onClick={() => setEditTarget(null)}
                    className="px-gutter-md py-gutter-sm bg-surface-elevated text-on-surface border border-outline-strong rounded-sm font-label text-label-lg uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
                  >
                    Save Changes
                  </button>
                </footer>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
