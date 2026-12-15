import { useMemo, useState } from 'react';
import {
  Award,
  Crown,
  LayoutGrid,
  Search,
  Table as TableIcon,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  GameAnalyticsState,
  GameTeamId,
  LeaderboardEntry,
  PlayerAggregatedStats,
} from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface PlayerStatsSectionProps {
  state: GameAnalyticsState;
  playerStats: PlayerAggregatedStats[];
  leaderboard: LeaderboardEntry[];
}

type DirectorySort = 'eliminations' | 'damage' | 'avgRating' | 'mvps';

function MiniMetricBarChart({
  title,
  subtitle,
  data,
  maxScale,
  barClass,
  formatVal,
}: {
  title: string;
  subtitle: string;
  data: { matchNumber: number; value: number | null; statusLabel?: string }[];
  maxScale: number;
  barClass: string;
  formatVal: (v: number | null) => string;
}) {
  return (
    <div className="rounded border border-outline bg-surface p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h5 className="font-headline text-sm font-bold uppercase tracking-wider text-white">
          {title}
        </h5>
        <span className="font-mono text-[10px] text-on-surface-muted">{subtitle}</span>
      </div>
      <div className="grid grid-cols-9 items-end gap-1.5 pt-2">
        {data.map((d) => {
          const pct =
            d.value !== null && maxScale > 0
              ? Math.max(10, Math.round((d.value / maxScale) * 100))
              : 0;
          return (
            <div key={d.matchNumber} className="flex flex-col items-center gap-1">
              <span className="font-mono text-[10px] font-bold text-white">
                {formatVal(d.value)}
              </span>
              <div className="flex h-20 w-full items-end rounded-sm bg-white/5 p-0.5">
                {d.value !== null ? (
                  <div
                    style={{ height: `${pct}%` }}
                    className={`w-full rounded-sm ${barClass}`}
                    title={`Match ${d.matchNumber}: ${formatVal(d.value)}`}
                  />
                ) : (
                  <div
                    className="h-full w-full rounded-sm border border-dashed border-outline"
                    title={`Match ${d.matchNumber}: ${d.statusLabel ?? 'N/A'}`}
                  />
                )}
              </div>
              <span className="font-mono text-[9px] text-on-surface-muted">M{d.matchNumber}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PlayerStatsSection({
  state,
  playerStats,
  leaderboard,
}: PlayerStatsSectionProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [teamFilter, setTeamFilter] = useState<'ALL' | GameTeamId>('ALL');
  const [sortBy, setSortBy] = useState<DirectorySort>('eliminations');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  const rankMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of leaderboard) {
      map.set(row.player.id, row.rank);
    }
    return map;
  }, [leaderboard]);

  const filteredPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...playerStats]
      .filter((p) => (teamFilter === 'ALL' ? true : p.player.teamId === teamFilter))
      .filter(
        (p) =>
          !q ||
          p.player.name.toLowerCase().includes(q) ||
          p.player.ign.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (sortBy === 'avgRating') {
          const diff = (b.avgRating ?? -1) - (a.avgRating ?? -1);
          if (diff !== 0) return diff;
        } else if (sortBy === 'damage') {
          const diff = (b.totalDamageDealt ?? -1) - (a.totalDamageDealt ?? -1);
          if (diff !== 0) return diff;
        } else if (sortBy === 'mvps') {
          const diff = b.mvpCount - a.mvpCount;
          if (diff !== 0) return diff;
        }
        return (b.totalEliminations ?? -1) - (a.totalEliminations ?? -1);
      });
  }, [playerStats, teamFilter, sortBy, searchQuery]);

  const activePlayer = selectedPlayerId
    ? playerStats.find((p) => p.player.id === selectedPlayerId) ?? null
    : null;

  return (
    <section id="ga-players" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
            ROSTER DIRECTORY & PLAYER PROFILES • 10 PLAYERS
          </p>
          <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
            PLAYER DIRECTORY & MATCH RATINGS
          </h2>
        </div>

        {/* Search, Filter, Sort & View Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-outline-strong bg-surface-card p-0.5">
            {(['ALL', 'ace', 'intrepid'] as const).map((filterVal) => {
              const active = teamFilter === filterVal;
              const label =
                filterVal === 'ALL'
                  ? 'All'
                  : filterVal === 'ace'
                  ? 'Team Ace'
                  : 'INTREPID';
              return (
                <button
                  key={filterVal}
                  type="button"
                  onClick={() => setTeamFilter(filterVal)}
                  className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition ${
                    active
                      ? filterVal === 'ace'
                        ? 'bg-ace text-white'
                        : filterVal === 'intrepid'
                        ? 'bg-intrepid text-white'
                        : 'bg-white/15 text-white'
                      : 'text-on-surface-muted hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as DirectorySort)}
            aria-label="Sort players"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="eliminations">Sort: Eliminations</option>
            <option value="avgRating">Sort: Rating /10</option>
            <option value="damage">Sort: Damage</option>
            <option value="mvps">Sort: MVPs</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-on-surface-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name / IGN..."
              className="w-44 rounded border border-outline-strong bg-surface-card py-1.5 pl-8 pr-2.5 font-body text-xs text-white placeholder-on-surface-muted focus:border-white/40 focus:outline-none"
            />
          </div>

          <div className="inline-flex rounded border border-outline-strong bg-surface-card p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-label="Card view"
              className={`rounded p-1.5 transition ${
                viewMode === 'cards' ? 'bg-white/15 text-white' : 'text-on-surface-muted hover:text-white'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`rounded p-1.5 transition ${
                viewMode === 'table' ? 'bg-white/15 text-white' : 'text-on-surface-muted hover:text-white'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* CARD VIEW */}
      {viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {filteredPlayers.map((entry) => {
            const isAce = entry.player.teamId === 'ace';
            const rank = rankMap.get(entry.player.id) ?? 0;

            return (
              <button
                key={entry.player.id}
                type="button"
                onClick={() => setSelectedPlayerId(entry.player.id)}
                className={`group relative flex flex-col overflow-hidden rounded-sm border bg-surface-card text-left transition hover:-translate-y-0.5 ${
                  isAce
                    ? 'border-ace/35 hover:border-ace'
                    : 'border-intrepid/35 hover:border-intrepid'
                }`}
              >
                <div className={`h-1 w-full ${isAce ? 'bg-ace' : 'bg-intrepid'}`} />
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
                  <ResilientImage
                    src={entry.player.avatar}
                    alt={`${entry.player.name} (${entry.player.ign})`}
                    className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#16161A] via-transparent to-black/40" />
                  <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                    <span className="rounded border border-outline-strong bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      #{rank}
                    </span>
                    {entry.mvpCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded border border-gold/50 bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
                        <Crown className="h-2.5 w-2.5" /> {entry.mvpCount} MVP
                      </span>
                    )}
                  </div>
                  <div className="absolute bottom-2 right-2.5">
                    <RatingBadge score={entry.avgRating} category={entry.ratingCategory} compact />
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <div
                      className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                        isAce ? 'text-ace' : 'text-intrepid'
                      }`}
                    >
                      {state.teams[entry.player.teamId].name}
                    </div>
                    <h3 className="font-headline text-xl font-bold uppercase text-white">
                      {entry.player.name}
                    </h3>
                    <p className="font-mono text-[11px] text-on-surface-muted">{entry.player.ign}</p>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-outline pt-2.5 text-center font-mono">
                    <div>
                      <div className="text-[9px] uppercase text-on-surface-muted">ELIMS</div>
                      <div className="text-sm font-bold text-white">
                        {entry.totalEliminations ?? 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-on-surface-muted">AVG E</div>
                      <div className="text-sm font-bold text-white">
                        {entry.avgEliminations !== null ? entry.avgEliminations.toFixed(1) : 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-on-surface-muted">DMG</div>
                      <div className="text-xs font-bold text-white">
                        {entry.totalDamageDealt !== null
                          ? entry.totalDamageDealt.toLocaleString('en-IN')
                          : 'N/A'}
                      </div>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW */
        <div className="overflow-hidden rounded-sm border border-outline bg-surface-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-outline bg-black/50 text-[10px] uppercase tracking-wider text-on-surface-muted">
                  <th className="px-3 py-3">Rank</th>
                  <th className="px-3 py-3">Player & IGN</th>
                  <th className="px-3 py-3">Team</th>
                  <th className="px-2 py-3 text-right">M</th>
                  <th className="px-2 py-3 text-right">Elims</th>
                  <th className="px-2 py-3 text-right">Avg E</th>
                  <th className="px-2 py-3 text-right">Dmg Dealt</th>
                  <th className="px-2 py-3 text-right">Avg Dmg</th>
                  <th className="px-2 py-3 text-right">K/D</th>
                  <th className="px-3 py-3 text-right">Avg Rating</th>
                  <th className="px-3 py-3 text-right">MVP</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlayers.map((entry) => {
                  const isAce = entry.player.teamId === 'ace';
                  const rank = rankMap.get(entry.player.id) ?? 0;

                  return (
                    <tr
                      key={entry.player.id}
                      onClick={() => setSelectedPlayerId(entry.player.id)}
                      className="cursor-pointer border-b border-white/5 last:border-none hover:bg-white/[0.04]"
                    >
                      <td className="px-3 py-2.5 font-bold text-on-surface-muted">#{rank}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <ResilientImage
                            src={entry.player.avatar}
                            alt={entry.player.name}
                            className={`h-8 w-8 rounded border object-cover ${
                              isAce ? 'border-ace/50' : 'border-intrepid/50'
                            }`}
                          />
                          <div>
                            <div className="font-sans text-sm font-bold text-white">
                              {entry.player.name}
                            </div>
                            <div className="text-[10px] text-on-surface-muted">{entry.player.ign}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isAce
                              ? 'border-ace/40 bg-ace/15 text-ace'
                              : 'border-intrepid/40 bg-intrepid/15 text-intrepid'
                          }`}
                        >
                          {state.teams[entry.player.teamId].shortName}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right text-on-surface-muted">
                        {entry.matchesPlayed}
                      </td>
                      <td className="px-2 py-2.5 text-right text-sm font-bold text-white">
                        {entry.totalEliminations ?? 'N/A'}
                      </td>
                      <td className="px-2 py-2.5 text-right text-white/90">
                        {entry.avgEliminations !== null ? entry.avgEliminations.toFixed(1) : 'N/A'}
                      </td>
                      <td className="px-2 py-2.5 text-right text-white/90">
                        {entry.totalDamageDealt !== null
                          ? entry.totalDamageDealt.toLocaleString('en-IN')
                          : 'N/A'}
                      </td>
                      <td className="px-2 py-2.5 text-right text-on-surface-muted">
                        {entry.avgDamageDealt !== null
                          ? Math.round(entry.avgDamageDealt).toLocaleString('en-IN')
                          : 'N/A'}
                      </td>
                      <td className="px-2 py-2.5 text-right text-white/90">
                        {entry.kdRatio !== null ? entry.kdRatio.toFixed(2) : 'N/A'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <RatingBadge
                          score={entry.avgRating}
                          category={entry.ratingCategory}
                          compact
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {entry.mvpCount > 0 ? (
                          <span className="inline-flex items-center gap-1 font-bold text-gold">
                            <Crown className="h-3 w-3" /> {entry.mvpCount}
                          </span>
                        ) : (
                          <span className="text-on-surface-muted">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {filteredPlayers.length === 0 && (
        <div className="rounded border border-outline bg-surface-card p-8 text-center font-mono text-xs text-on-surface-muted">
          No players match your filter or search query.
        </div>
      )}

      {/* DETAILED INDIVIDUAL PLAYER PROFILE MODAL */}
      {activePlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setSelectedPlayerId(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-sm border border-outline-strong bg-surface-card p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
              <div className="flex items-center gap-4">
                <ResilientImage
                  src={activePlayer.player.avatar}
                  alt={activePlayer.player.name}
                  className={`h-24 w-24 rounded border-2 object-cover object-top ${
                    activePlayer.player.teamId === 'ace' ? 'border-ace' : 'border-intrepid'
                  }`}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        activePlayer.player.teamId === 'ace'
                          ? 'border-ace/40 bg-ace/20 text-ace'
                          : 'border-intrepid/40 bg-intrepid/20 text-intrepid'
                      }`}
                    >
                      {activePlayer.teamName}
                    </span>
                    <span className="rounded border border-outline-strong bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                      RANK #{rankMap.get(activePlayer.player.id) ?? '—'}
                    </span>
                    {activePlayer.mvpCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded border border-gold/40 bg-gold/15 px-2 py-0.5 font-mono text-[10px] font-bold text-gold">
                        <Crown className="h-3 w-3" /> {activePlayer.mvpCount} MVP AWARD
                        {activePlayer.mvpCount > 1 ? 'S' : ''}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 font-headline text-3xl font-bold uppercase text-white sm:text-4xl">
                    {activePlayer.player.name}
                  </h3>
                  <p className="inline-flex items-center gap-1.5 font-mono text-xs text-on-surface-muted">
                    <UserCheck className="h-3.5 w-3.5 text-primary" />
                    IGN: <span className="font-bold text-white">{activePlayer.player.ign}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedPlayerId(null)}
                className="rounded border border-outline-strong bg-white/5 p-2 text-on-surface-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tournament Stats & Rating Breakdown */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">TOURNAMENT RATING</div>
                <div className="mt-1.5">
                  <RatingBadge score={activePlayer.avgRating} category={activePlayer.ratingCategory} />
                </div>
                <div className="mt-1 font-mono text-[10px] text-on-surface-muted">
                  Rated in {activePlayer.matchesRated}/{activePlayer.matchesPlayed} matches
                </div>
              </div>

              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">RATING RANGE</div>
                <div className="mt-1 font-mono text-lg font-bold text-white">
                  {activePlayer.highestRating !== null
                    ? `${activePlayer.lowestRating?.toFixed(1)} – ${activePlayer.highestRating.toFixed(1)}`
                    : 'PENDING'}
                </div>
                <div className="font-mono text-[10px] text-on-surface-muted">
                  Trend:{' '}
                  {activePlayer.ratingTrend !== null
                    ? `${activePlayer.ratingTrend >= 0 ? '+' : ''}${activePlayer.ratingTrend.toFixed(1)}`
                    : 'Min 2 rated M'}
                </div>
              </div>

              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">ELIMINATIONS</div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">
                  {activePlayer.totalEliminations ?? 'N/A'}
                </div>
                <div className="font-mono text-[10px] text-on-surface-muted">
                  Avg: {activePlayer.avgEliminations?.toFixed(1) ?? 'N/A'} • Peak:{' '}
                  {activePlayer.highestEliminations ?? 'N/A'}
                </div>
              </div>

              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">
                  DAMAGE & BEST MATCH
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-white">
                  {activePlayer.totalDamageDealt !== null
                    ? activePlayer.totalDamageDealt.toLocaleString('en-IN')
                    : 'N/A'}
                </div>
                <div className="flex items-center gap-1 font-mono text-[10px] text-on-surface-muted">
                  <Award className="h-3 w-3 text-gold" /> Best: Match{' '}
                  {activePlayer.bestMatchNumber ?? 'N/A'}{' '}
                  {activePlayer.bestMatchRating !== null
                    ? `(${activePlayer.bestMatchRating.toFixed(1)})`
                    : ''}
                </div>
              </div>
            </div>

            {/* 4 PERFORMANCE CHARTS (Elims, Damage Dealt, Rating, Damage Taken) */}
            <div className="mt-5 grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <MiniMetricBarChart
                title="Eliminations Per Match"
                subtitle="M1 – M9"
                data={activePlayer.matchLogs.map((l) => ({
                  matchNumber: l.matchNumber,
                  value: l.eliminations,
                  statusLabel: l.status,
                }))}
                maxScale={Math.max(16, ...activePlayer.matchLogs.map((l) => l.eliminations ?? 0))}
                barClass={activePlayer.player.teamId === 'ace' ? 'bg-ace' : 'bg-intrepid'}
                formatVal={(v) => (v !== null ? String(v) : '—')}
              />

              <MiniMetricBarChart
                title="Performance Rating (/10) Per Match"
                subtitle="Completed & sufficient telemetry"
                data={activePlayer.matchLogs.map((l) => ({
                  matchNumber: l.matchNumber,
                  value: l.rating.effectiveScore,
                  statusLabel: l.rating.status,
                }))}
                maxScale={10}
                barClass="bg-emerald-400"
                formatVal={(v) => (v !== null ? v.toFixed(1) : '—')}
              />

              <MiniMetricBarChart
                title="Damage Dealt Per Match"
                subtitle="N/A when telemetry pending"
                data={activePlayer.matchLogs.map((l) => ({
                  matchNumber: l.matchNumber,
                  value: l.damageDealt,
                  statusLabel: l.status,
                }))}
                maxScale={Math.max(
                  4000,
                  ...activePlayer.matchLogs.map((l) => l.damageDealt ?? 0)
                )}
                barClass="bg-sky-400"
                formatVal={(v) => (v !== null ? String(v) : 'N/A')}
              />

              <MiniMetricBarChart
                title="Damage Taken Per Match"
                subtitle="N/A when telemetry pending"
                data={activePlayer.matchLogs.map((l) => ({
                  matchNumber: l.matchNumber,
                  value: l.damageTaken,
                  statusLabel: l.status,
                }))}
                maxScale={Math.max(
                  3500,
                  ...activePlayer.matchLogs.map((l) => l.damageTaken ?? 0)
                )}
                barClass="bg-amber-400"
                formatVal={(v) => (v !== null ? String(v) : 'N/A')}
              />
            </div>

            {/* Full Match-by-Match Tracking Table */}
            <div className="mt-5 overflow-hidden rounded border border-outline bg-surface">
              <div className="flex items-center justify-between border-b border-outline px-4 py-2.5">
                <h4 className="flex items-center gap-1.5 font-headline text-base font-bold uppercase text-white">
                  <TrendingUp className="h-4 w-4 text-primary" /> Match-by-Match Performance Log
                </h4>
                <span className="font-mono text-[10px] text-on-surface-muted">
                  Unplayed & postponed matches excluded from averages
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="border-b border-outline text-[10px] uppercase text-on-surface-muted">
                      <th className="px-3 py-2.5">Match</th>
                      <th className="px-3 py-2.5">Result</th>
                      <th className="px-2 py-2.5 text-right">Elims</th>
                      <th className="px-2 py-2.5 text-right">Dmg Dealt</th>
                      <th className="px-2 py-2.5 text-right">Deaths</th>
                      <th className="px-2 py-2.5 text-right">Dmg Taken</th>
                      <th className="px-2 py-2.5 text-right">Assists</th>
                      <th className="px-3 py-2.5 text-right">Rating /10</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePlayer.matchLogs.map((log) => (
                      <tr key={log.matchId} className="border-b border-white/5 last:border-none">
                        <td className="px-3 py-2 font-bold text-white">
                          M{log.matchNumber}{' '}
                          {log.isMvp && <Crown className="ml-1 inline h-3 w-3 text-gold" />}
                        </td>
                        <td className="px-3 py-2 text-on-surface-muted">
                          {log.status === 'COMPLETED' && log.published
                            ? log.winnerId === activePlayer.player.teamId
                              ? 'WIN'
                              : 'LOSS'
                            : log.status}
                        </td>
                        <td className="px-2 py-2 text-right font-bold text-white">
                          {log.eliminations ?? 'N/A'}
                        </td>
                        <td className="px-2 py-2 text-right text-white/90">
                          {log.damageDealt !== null ? log.damageDealt.toLocaleString('en-IN') : 'N/A'}
                        </td>
                        <td className="px-2 py-2 text-right text-on-surface-muted">
                          {log.timesEliminated ?? 'N/A'}
                        </td>
                        <td className="px-2 py-2 text-right text-on-surface-muted">
                          {log.damageTaken !== null ? log.damageTaken.toLocaleString('en-IN') : 'N/A'}
                        </td>
                        <td className="px-2 py-2 text-right text-on-surface-muted">
                          {log.assists ?? 'N/A'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <RatingBadge
                            score={log.rating.effectiveScore}
                            category={log.rating.category}
                            ratingObj={log.rating}
                            compact
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
