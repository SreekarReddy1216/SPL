import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Crown,
  Flame,
  Shield,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { AdvancedAnalyticsSummary } from '../../engine/gameAnalyticsEngine';
import type {
  GameAnalyticsState,
  GameTeamId,
  MatchSummaryCard,
  PlayerAggregatedStats,
  TeamAggregatedStats,
} from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface AdvancedAnalyticsWorkspaceProps {
  state: GameAnalyticsState;
  playerStats: PlayerAggregatedStats[];
  teamStats: Record<GameTeamId, TeamAggregatedStats>;
  summaries: MatchSummaryCard[];
  advanced: AdvancedAnalyticsSummary;
}

type MetricFocus = 'ALL' | 'ELIMS' | 'DAMAGE' | 'RATINGS' | 'TEAM';

export function AdvancedAnalyticsWorkspace({
  state,
  playerStats,
  teamStats,
  summaries,
  advanced,
}: AdvancedAnalyticsWorkspaceProps) {
  const [matchFilter, setMatchFilter] = useState<'ALL' | string>('ALL');
  const [teamFilter, setTeamFilter] = useState<'ALL' | GameTeamId>('ALL');
  const [playerFilter, setPlayerFilter] = useState<'ALL' | string>('ALL');
  const [metricFocus, setMetricFocus] = useState<MetricFocus>('ALL');

  const completedMatches = useMemo(
    () => state.matches.filter((m) => m.status === 'COMPLETED' && m.published),
    [state.matches]
  );

  // Scoped per-player numbers honoring Match / Team / Player filters
  const scopedPlayers = useMemo(() => {
    const selectedMatch =
      matchFilter === 'ALL' ? null : completedMatches.find((m) => m.id === matchFilter) ?? null;

    return playerStats
      .filter((p) => (teamFilter === 'ALL' ? true : p.player.teamId === teamFilter))
      .filter((p) => (playerFilter === 'ALL' ? true : p.player.id === playerFilter))
      .map((p) => {
        if (!selectedMatch) {
          return {
            player: p.player,
            elims: p.totalEliminations,
            dmgDealt: p.totalDamageDealt,
            dmgTaken: p.totalDamageTaken,
            rating: p.avgRating,
            ratingCategory: p.ratingCategory,
          };
        }
        const log = p.matchLogs.find((l) => l.matchId === selectedMatch.id);
        return {
          player: p.player,
          elims: log?.eliminations ?? null,
          dmgDealt: log?.damageDealt ?? null,
          dmgTaken: log?.damageTaken ?? null,
          rating: log?.rating.effectiveScore ?? null,
          ratingCategory: log?.rating.category ?? 'Pending',
        };
      });
  }, [playerStats, matchFilter, teamFilter, playerFilter, completedMatches]);

  const maxElim = Math.max(10, ...scopedPlayers.map((p) => p.elims ?? 0));
  const dmgEntries = scopedPlayers.filter((p) => p.dmgDealt !== null);
  const maxDmg = Math.max(1000, ...scopedPlayers.map((p) => Math.max(p.dmgDealt ?? 0, p.dmgTaken ?? 0)));

  const showSection = (key: Exclude<MetricFocus, 'ALL'>) =>
    metricFocus === 'ALL' || metricFocus === key;

  return (
    <section id="ga-advanced" className="space-y-5">
      {/* Header & Interactive Filter Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
            ADVANCED ANALYTICS WORKSPACE
          </p>
          <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
            DEEP TELEMETRY, DISTRIBUTIONS & RATINGS
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={matchFilter}
            onChange={(e) => setMatchFilter(e.target.value)}
            aria-label="Filter analytics by match"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="ALL">Match: All Completed ({completedMatches.length})</option>
            {completedMatches.map((m) => (
              <option key={m.id} value={m.id}>
                Match {m.matchNumber}
              </option>
            ))}
          </select>

          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value as 'ALL' | GameTeamId)}
            aria-label="Filter analytics by team"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="ALL">Team: Both Franchises</option>
            <option value="ace">Team Ace</option>
            <option value="intrepid">INTREPID ESPORTS</option>
          </select>

          <select
            value={playerFilter}
            onChange={(e) => setPlayerFilter(e.target.value)}
            aria-label="Filter analytics by player"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="ALL">Player: All 10</option>
            {state.players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.ign})
              </option>
            ))}
          </select>

          <div className="inline-flex rounded border border-outline-strong bg-surface-card p-0.5">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'ELIMS', label: 'Elims' },
                { id: 'DAMAGE', label: 'Damage' },
                { id: 'RATINGS', label: 'Ratings' },
                { id: 'TEAM', label: 'Team' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMetricFocus(tab.id)}
                className={`rounded px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition ${
                  metricFocus === tab.id
                    ? 'bg-white/15 text-white'
                    : 'text-on-surface-muted hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1. ELIMINATION ANALYTICS */}
      {showSection('ELIMS') && (
        <div className="rounded-sm border border-outline bg-surface-card p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-outline pb-3">
            <div>
              <h3 className="flex items-center gap-2 font-headline text-xl font-bold uppercase text-white">
                <BarChart3 className="h-4 w-4 text-primary" /> Elimination Analytics — Player Distribution
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Cumulative eliminations per player ({matchFilter === 'ALL' ? `${advanced.elimSampleMatches} completed matches` : `Match ${matchFilter.replace('match_', '')}`}). Hover bars for exact values.
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[10px] uppercase">
              <span className="text-ace">■ TEAM ACE</span>
              <span className="text-intrepid">■ INTREPID</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {[...scopedPlayers]
              .sort((a, b) => (b.elims ?? -1) - (a.elims ?? -1))
              .map((row) => {
                const isAce = row.player.teamId === 'ace';
                const pct = row.elims !== null ? Math.max(4, Math.round((row.elims / maxElim) * 100)) : 0;
                return (
                  <div
                    key={row.player.id}
                    className="grid grid-cols-12 items-center gap-3 text-xs"
                    title={`${row.player.name} (${row.player.ign}): ${row.elims ?? 'N/A'} Eliminations`}
                  >
                    <div className="col-span-4 flex items-center gap-2 sm:col-span-3">
                      <ResilientImage
                        src={row.player.avatar}
                        alt={row.player.name}
                        className="h-6 w-6 rounded-sm object-cover"
                      />
                      <span className="truncate font-sans font-bold text-white">
                        {row.player.name}
                      </span>
                    </div>
                    <div className="col-span-6 h-3 overflow-hidden rounded-sm bg-white/10 sm:col-span-7">
                      {row.elims !== null && (
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full transition-all ${isAce ? 'bg-ace' : 'bg-intrepid'}`}
                        />
                      )}
                    </div>
                    <div className="col-span-2 text-right font-mono font-bold text-white">
                      {row.elims ?? 'N/A'} E
                    </div>
                  </div>
                );
              })}
          </div>
          <div className="mt-3 flex justify-between font-mono text-[10px] text-on-surface-muted">
            <span>Y-Axis: Players (Sorted by Eliminations)</span>
            <span>X-Axis: Eliminations (0 to {maxElim})</span>
          </div>
        </div>
      )}

      {/* 2. DAMAGE ANALYTICS */}
      {showSection('DAMAGE') && (
        <div className="rounded-sm border border-outline bg-surface-card p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-outline pb-3">
            <div>
              <h3 className="flex items-center gap-2 font-headline text-xl font-bold uppercase text-white">
                <Zap className="h-4 w-4 text-sky-400" /> Damage Analytics — Dealt vs Damage Taken
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Direct combat output vs incoming pressure ({advanced.damageSampleMatches} complete-telemetry match
                {advanced.damageSampleMatches === 1 ? '' : 'es'} recorded; Match 2 damage remains N/A).
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[10px] uppercase">
              <span className="text-sky-400">■ DMG DEALT</span>
              <span className="text-amber-400">■ DMG TAKEN</span>
            </div>
          </div>

          {dmgEntries.length > 0 ? (
            <div className="space-y-3">
              {[...dmgEntries]
                .sort((a, b) => (b.dmgDealt ?? -1) - (a.dmgDealt ?? -1))
                .map((row) => {
                  const dealtPct =
                    row.dmgDealt !== null ? Math.round((row.dmgDealt / maxDmg) * 100) : 0;
                  const takenPct =
                    row.dmgTaken !== null ? Math.round((row.dmgTaken / maxDmg) * 100) : 0;
                  return (
                    <div
                      key={row.player.id}
                      className="space-y-1 rounded border border-white/5 bg-black/35 p-2.5"
                      title={`${row.player.name}: Dealt ${row.dmgDealt ?? 'N/A'} | Taken ${row.dmgTaken ?? 'N/A'}`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-sans font-bold text-white">
                          {row.player.name}{' '}
                          <span className="font-mono text-[10px] text-on-surface-muted">
                            ({state.teams[row.player.teamId].shortName})
                          </span>
                        </span>
                        <span className="font-mono text-[11px] text-white">
                          <span className="text-sky-300">
                            {row.dmgDealt?.toLocaleString('en-IN') ?? 'N/A'} Dealt
                          </span>{' '}
                          /{' '}
                          <span className="text-amber-300">
                            {row.dmgTaken?.toLocaleString('en-IN') ?? 'N/A'} Taken
                          </span>
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1">
                        <div className="h-2 w-full bg-white/5">
                          <div style={{ width: `${dealtPct}%` }} className="h-full bg-sky-400" />
                        </div>
                        <div className="h-1.5 w-full bg-white/5">
                          <div style={{ width: `${takenPct}%` }} className="h-full bg-amber-400" />
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="rounded border border-dashed border-outline-strong bg-black/40 p-6 text-center font-mono text-xs text-on-surface-muted">
              N/A — Damage telemetry has not yet been recorded for the selected filter.
            </div>
          )}
        </div>
      )}

      {/* 3. PLAYER PERFORMANCE & RATING ANALYTICS */}
      {showSection('RATINGS') && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: 'Highest Rated (Tournament)',
                icon: Award,
                player: advanced.highestRatedPlayer,
                stat:
                  advanced.highestRatedPlayer?.avgRating !== null &&
                  advanced.highestRatedPlayer?.avgRating !== undefined
                    ? `${advanced.highestRatedPlayer.avgRating.toFixed(1)} / 10 (${advanced.highestRatedPlayer.ratingCategory})`
                    : 'PENDING RATING',
                sub: `${advanced.ratedSampleMatches} rated match`,
              },
              {
                label: 'Best Single-Match Performance',
                icon: Flame,
                player: advanced.bestSingleMatchPerformance
                  ? playerStats.find(
                      (p) => p.player.id === advanced.bestSingleMatchPerformance?.player.id
                    ) ?? null
                  : null,
                stat: advanced.bestSingleMatchPerformance
                  ? `${advanced.bestSingleMatchPerformance.rating.toFixed(1)} / 10 in M${advanced.bestSingleMatchPerformance.matchNumber}`
                  : 'PENDING RATING',
                sub: advanced.bestSingleMatchPerformance
                  ? `${advanced.bestSingleMatchPerformance.eliminations ?? 'N/A'}E • ${advanced.bestSingleMatchPerformance.damageDealt?.toLocaleString('en-IN') ?? 'N/A'}D`
                  : 'Pending telemetry',
              },
              {
                label: 'Most Consistent Player',
                icon: Activity,
                player: advanced.mostConsistentPlayer,
                stat:
                  advanced.mostConsistentPlayer?.consistencyScore !== null &&
                  advanced.mostConsistentPlayer?.consistencyScore !== undefined
                    ? `${advanced.mostConsistentPlayer.consistencyScore}% (σ=${advanced.mostConsistentPlayer.elimStdDev?.toFixed(1)})`
                    : 'N/A',
                sub: 'Variance across completed matches',
              },
              {
                label: 'Most Improved Player',
                icon: TrendingUp,
                player: advanced.mostImprovedPlayer,
                stat:
                  advanced.mostImprovedPlayer?.improvementDelta !== null &&
                  advanced.mostImprovedPlayer?.improvementDelta !== undefined
                    ? `${advanced.mostImprovedPlayer.improvementDelta >= 0 ? '+' : ''}${advanced.mostImprovedPlayer.improvementDelta.toFixed(1)} Elims vs prior avg`
                    : 'N/A',
                sub: 'Latest match delta',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="rounded-sm border border-outline bg-surface-card p-4"
                >
                  <div className="flex items-center justify-between text-on-surface-muted">
                    <span className="font-mono text-[10px] uppercase tracking-wider">
                      {card.label}
                    </span>
                    <Icon className="h-4 w-4 text-primary" />
                  </div>
                  {card.player ? (
                    <div className="mt-3 flex items-center gap-3">
                      <ResilientImage
                        src={card.player.player.avatar}
                        alt={card.player.player.name}
                        className="h-12 w-12 rounded border border-outline-strong object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-headline text-xl font-bold uppercase text-white">
                          {card.player.player.name}
                        </div>
                        <div className="font-mono text-xs font-bold text-primary">{card.stat}</div>
                        <div className="font-mono text-[10px] text-on-surface-muted">{card.sub}</div>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 font-mono text-xs text-on-surface-muted">PENDING</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Rating Distribution + Official MVP Distribution */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-sm border border-outline bg-surface-card p-5">
              <h4 className="font-headline text-lg font-bold uppercase text-white">
                Player Rating Comparison ({matchFilter === 'ALL' ? 'Tournament Avg' : `Match ${matchFilter.replace('match_', '')}`})
              </h4>
              <p className="mb-3 font-body text-xs text-on-surface-muted">
                Ratings require {state.ratingConfig.minDataWeightPct}%+ telemetry coverage; Match 2 remains PENDING RATING until damage/survival stats arrive.
              </p>
              <div className="space-y-2">
                {[...scopedPlayers]
                  .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1))
                  .map((p) => (
                    <div
                      key={p.player.id}
                      className="flex items-center justify-between rounded border border-white/5 bg-black/35 px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <ResilientImage
                          src={p.player.avatar}
                          alt={p.player.name}
                          className="h-6 w-6 rounded-sm object-cover"
                        />
                        <span className="font-sans text-xs font-bold text-white">
                          {p.player.name}
                        </span>
                        <span className="font-mono text-[10px] text-on-surface-muted">
                          ({state.teams[p.player.teamId].shortName})
                        </span>
                      </div>
                      <RatingBadge score={p.rating} category={p.ratingCategory} />
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-sm border border-outline bg-surface-card p-5">
              <h4 className="flex items-center gap-2 font-headline text-lg font-bold uppercase text-white">
                <Crown className="h-4 w-4 text-gold" /> Official Match MVP Distribution
              </h4>
              <p className="mb-4 font-body text-xs text-on-surface-muted">
                Verified MVP awards across official completed matches
              </p>

              {advanced.mvpLeaderboard.length > 0 ? (
                <div className="space-y-3">
                  {advanced.mvpLeaderboard.map((entry) => (
                    <div
                      key={entry.player.id}
                      className="flex items-center justify-between rounded border border-gold/30 bg-gold/[0.06] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <ResilientImage
                          src={entry.player.avatar}
                          alt={entry.player.name}
                          className="h-10 w-10 rounded border border-gold/40 object-cover object-top"
                        />
                        <div>
                          <div className="font-headline text-lg font-bold uppercase text-white">
                            {entry.player.name}
                          </div>
                          <div className="font-mono text-[10px] text-on-surface-muted">
                            {entry.player.ign} • {entry.teamName}
                          </div>
                        </div>
                      </div>
                      <span className="rounded border border-gold/50 bg-gold/20 px-2.5 py-1 font-mono text-xs font-bold text-gold">
                        {entry.mvpCount} MVP
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-mono text-xs text-on-surface-muted">No MVP awards recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. TEAM ANALYTICS */}
      {showSection('TEAM') && (
        <div className="rounded-sm border border-outline bg-surface-card p-5">
          <div className="mb-4 flex items-center gap-2 border-b border-outline pb-3">
            <Shield className="h-4 w-4 text-primary" />
            <div>
              <h3 className="font-headline text-xl font-bold uppercase text-white">
                Team Franchise Analytics Summary
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Win rates, per-match scoring output, and average team performance ratings
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(['ace', 'intrepid'] as GameTeamId[]).map((id) => {
              const t = teamStats[id];
              const isAce = id === 'ace';
              return (
                <div
                  key={id}
                  className={`rounded border bg-black/40 p-4 ${
                    isAce ? 'border-ace/35' : 'border-intrepid/35'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h4
                      className={`font-headline text-xl font-bold uppercase ${
                        isAce ? 'text-ace' : 'text-intrepid'
                      }`}
                    >
                      {t.team.name}
                    </h4>
                    <span className="font-mono text-xs font-bold text-white">
                      {t.winRatePct !== null ? `${t.winRatePct.toFixed(0)}% Win Rate` : 'N/A'}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
                    <div>
                      <div className="text-[10px] text-on-surface-muted">RECORD</div>
                      <div className="font-bold text-white">
                        {t.wins}W – {t.losses}L
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">AVG ELIMS</div>
                      <div className="font-bold text-white">
                        {t.avgEliminationsPerMatch?.toFixed(1) ?? 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">AVG RATING</div>
                      <div className="font-bold text-white">
                        {t.avgRating !== null ? `${t.avgRating.toFixed(1)}/10` : 'PENDING'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">MVPs</div>
                      <div className="font-bold text-gold">{t.mvpCount}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 font-mono text-[10px] text-on-surface-muted">
            Completed matches analyzed: {summaries.filter((s) => s.match.status === 'COMPLETED' && s.match.published).length}/{state.totalMatches}
          </div>
        </div>
      )}
    </section>
  );
}
