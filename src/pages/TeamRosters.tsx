import { AnimatePresence, motion } from 'motion/react';
import { formatINR } from '../config/tournamentConfig';
import { computeFinancialSnapshot, getPurchaseMethodLabel, getSlotsPerTeam } from '../engine/auctionEngine';
import { ResilientImage } from '../components/ResilientImage';
import type { ActionResult, AuctionState, Player, ScreenRoute, TeamId } from '../types/auction';

interface TeamRostersProps {
  state: AuctionState;
  onNavigate: (route: ScreenRoute) => void;
  onReleasePlayer: (playerId: string) => ActionResult;
}

function SmallTierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  if (tier === 1) {
    return (
      <span className="px-gutter-xs py-0.5 rounded-sm bg-gold-container text-on-gold-container border border-gold font-label text-label-sm uppercase">
        Elite
      </span>
    );
  }
  if (tier === 2) {
    return (
      <span className="px-gutter-xs py-0.5 rounded-sm bg-silver-container text-on-silver-container border border-silver font-label text-label-sm uppercase">
        Pro
      </span>
    );
  }
  return (
    <span className="px-gutter-xs py-0.5 rounded-sm bg-bronze-container text-on-bronze-container border border-bronze font-label text-label-sm uppercase">
      Undergods
    </span>
  );
}

export function TeamRosters({ state, onNavigate, onReleasePlayer }: TeamRostersProps) {
  const fin = computeFinancialSnapshot(state);
  const slotsPerTeam = getSlotsPerTeam(state);
  const squadCap = slotsPerTeam + (state.config.captainSeparate ? 1 : 0);

  const renderTeamPanel = (teamKey: TeamId) => {
    const team = state.teams[teamKey];
    const isAlpha = teamKey === 'alpha';
    const spent = isAlpha ? fin.alphaSpent : fin.bravoSpent;
    const purse = isAlpha ? fin.alphaPurse : fin.bravoPurse;
    const startPurse = isAlpha ? fin.alphaStartingPurse : fin.bravoStartingPurse;
    const pctLeft = startPurse > 0 ? Math.round((purse / startPurse) * 100) : 0;
    const barClass = pctLeft > 50 ? 'bg-success' : pctLeft > 25 ? 'bg-gold' : 'bg-error';

    const drafted = team.players
      .map((id) => state.players.find((p) => p.id === id))
      .filter((p): p is Player => Boolean(p));

    const t1 = drafted.filter((p) => p.tier === 1);
    const t2 = drafted.filter((p) => p.tier === 2);
    const t3 = drafted.filter((p) => p.tier === 3);

    const t1Spend = t1.reduce((s, p) => s + (p.soldPrice ?? 0), 0);
    const t2Spend = t2.reduce((s, p) => s + (p.soldPrice ?? 0), 0);
    const t3Spend = t3.reduce((s, p) => s + (p.soldPrice ?? 0), 0);

    return (
      <motion.section
        initial={{ opacity: 0, x: isAlpha ? -14 : 14 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className={`bg-surface-card border-2 ${
          isAlpha ? 'border-team-alpha' : 'border-team-bravo'
        } rounded-sm p-gutter-lg flex flex-col gap-gutter-md`}
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-outline pb-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <ResilientImage
              src={team.logo || team.captainAvatar}
              alt={team.name}
              fallbackLabel={team.name}
              className={`w-14 h-14 rounded-sm border ${
                isAlpha ? 'border-team-alpha' : 'border-team-bravo'
              } object-cover shrink-0`}
            />
            <div>
              <h2 className="font-headline text-headline-lg uppercase text-on-surface leading-none">
                {team.name}
              </h2>
              <span
                className={`font-label text-label-sm uppercase ${
                  isAlpha ? 'text-on-team-alpha-container' : 'text-team-bravo'
                }`}
              >
                {t1.length} Elite • {t2.length} Pro • {t3.length} Undergods
              </span>
            </div>
          </div>
          <div className="text-right">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted">
              Remaining Purse
            </span>
            <span className="font-mono text-mono-md text-on-surface tabular-nums">
              {formatINR(purse)}
            </span>
          </div>
        </div>

        {/* Captain Card */}
        <div
          className={`bg-surface-secondary border ${
            isAlpha ? 'border-team-alpha' : 'border-team-bravo'
          } rounded-sm p-gutter-md flex items-center justify-between gap-gutter-sm`}
        >
          <div className="flex items-center gap-gutter-sm">
            <ResilientImage
              src={team.captainAvatar}
              alt={team.captain}
              fallbackLabel={team.captain}
              className={`w-14 h-14 rounded-sm object-cover border ${
                isAlpha ? 'border-team-alpha' : 'border-team-bravo'
              } shrink-0`}
            />
            <div className="flex items-center gap-gutter-sm flex-wrap">
              <span
                className={`px-gutter-sm py-gutter-xs ${
                  isAlpha ? 'bg-team-alpha text-on-team-alpha' : 'bg-team-bravo text-on-team-bravo'
                } rounded-sm font-label text-label-sm uppercase`}
              >
                CAPTAIN (NON-AUCTION)
              </span>
              <span className="font-headline text-headline-md uppercase text-on-surface">
                {team.captain}
              </span>
            </div>
          </div>
          <span className="font-mono text-mono-sm text-on-surface-muted shrink-0">
            Slot 0 / {squadCap}
          </span>
        </div>

        {/* Spending Breakdown */}
        <div className="bg-surface-secondary border border-outline rounded-sm p-gutter-sm flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between font-label text-label-sm uppercase">
            <span className="text-on-surface-muted">Remaining Purse ({pctLeft}% left)</span>
            <span className="font-mono text-on-surface tabular-nums">
              Spent {formatINR(spent)} / {formatINR(startPurse)}
            </span>
          </div>
          <div className="w-full h-2.5 bg-surface rounded-sm overflow-hidden border border-outline">
            <div className={`h-full ${barClass}`} style={{ width: `${pctLeft}%` }} />
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-mono-sm text-on-surface-muted">
            <span>Elite: {formatINR(t1Spend)}</span>
            <span>Pro: {formatINR(t2Spend)}</span>
            <span>Undergods: {formatINR(t3Spend)}</span>
          </div>
        </div>

        {/* Purchased Slots */}
        <div>
          <div className="flex items-center justify-between mb-gutter-sm">
            <span className="font-label text-label-sm uppercase text-on-surface-muted">
              Drafted Players ({drafted.length} / {slotsPerTeam} Slots)
            </span>
            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
              Total Squad: {drafted.length + 1} / {squadCap}
            </span>
          </div>
          <div className="flex flex-col gap-gutter-sm">
            <AnimatePresence mode="popLayout">
              {Array.from({ length: slotsPerTeam }).map((_, slotIdx) => {
                const p = drafted[slotIdx];
                if (p) {
                  const isSpecial =
    p.soldMethod === 'FORCE_BUY_COIN_FLIP' ||
    p.soldMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE' ||
    p.soldMethod === 'AUTO_SOLD_BASE_PRICE';
                  return (
                    <motion.article
                      key={p.id}
                      layout
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.94 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      whileHover={{ x: 2 }}
                      className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-sm flex items-center justify-between gap-gutter-md"
                    >
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <ResilientImage
                          src={p.avatar}
                          alt={p.name}
                          fallbackLabel={p.name}
                          className="w-12 h-14 rounded-sm object-cover border border-outline-strong shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-gutter-xs flex-wrap">
                            <span className="font-headline text-headline-sm uppercase text-on-surface truncate">
                              {p.name}
                            </span>
                            <SmallTierBadge tier={p.tier} />
                          </div>
                          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                            Base: {formatINR(p.basePrice)} •{' '}
                            <span className={isSpecial ? 'text-gold' : 'text-success'}>
                              {getPurchaseMethodLabel(p.soldMethod)}
                            </span>
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-gutter-sm shrink-0">
                        <div className="text-right">
                          <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                            Price
                          </span>
                          <span className="font-mono text-mono-md text-on-surface tabular-nums">
                            {p.soldPrice ? formatINR(p.soldPrice) : '—'}
                          </span>
                        </div>
                        {state.adminEditUnlocked && state.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => onReleasePlayer(p.id)}
                            title={`Release ${p.name} from ${team.name} and refund purse`}
                            aria-label={`Release ${p.name} from ${team.name}`}
                            className="px-gutter-sm py-gutter-xs bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface-muted hover:text-on-secondary hover:bg-secondary hover:border-secondary transition-colors duration-state-change"
                          >
                            Release
                          </button>
                        )}
                      </div>
                    </motion.article>
                  );
                }
                return (
                  <div
                    key={`open-${teamKey}-${slotIdx}`}
                    className="bg-surface/40 border border-outline border-dashed rounded-sm p-gutter-md flex items-center justify-between text-on-surface-muted"
                  >
                    <span className="font-label text-label-sm uppercase">
                      Draft Slot {slotIdx + 1} — Open
                    </span>
                    <span className="font-mono text-mono-sm">Awaiting Auction</span>
                  </div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      </motion.section>
    );
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md border-b border-outline-strong pb-gutter-md">
        <div>
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            {squadCap}-Player Franchise Lineups ({slotsPerTeam} Drafted + 1 Captain)
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg uppercase text-on-surface">
            Team Rosters
          </h1>
          <p className="font-body text-body-md text-on-surface-muted">
            Side-by-side franchise rosters with captain cards, player portraits, spending breakdown, and remaining purse.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {state.status === 'COMPLETED' && (
            <span className="rounded-sm border border-emerald-400/45 bg-emerald-500/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              FINALIZED • READ-ONLY
            </span>
          )}
          <motion.button
            type="button"
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate(state.status === 'COMPLETED' ? 'results' : 'arena')}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-lg">
              {state.status === 'COMPLETED' ? 'emoji_events' : 'gavel'}
            </span>
            <span>{state.status === 'COMPLETED' ? 'Auction Results' : 'Live Arena'}</span>
          </motion.button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">
        {renderTeamPanel('alpha')}
        {renderTeamPanel('bravo')}
      </div>
    </main>
  );
}
