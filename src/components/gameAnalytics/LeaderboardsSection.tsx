import { useMemo, useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import {
  computeLeaderboard,
  type LeaderboardScope,
  type LeaderboardSortKey,
} from '../../engine/gameAnalyticsEngine';
import type { GameAnalyticsState } from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface LeaderboardsSectionProps {
  state: GameAnalyticsState;
}

export function LeaderboardsSection({ state }: LeaderboardsSectionProps) {
  const [scope, setScope] = useState<LeaderboardScope>('overall');
  const [sortBy, setSortBy] = useState<LeaderboardSortKey>('eliminations');

  const rows = useMemo(
    () => computeLeaderboard(state, { scope, sortBy }),
    [state, scope, sortBy]
  );

  const completedMatches = state.matches.filter((m) => m.status === 'COMPLETED' && m.published);

  return (
    <section id="ga-leaderboards" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
            OFFICIAL TOURNAMENT STANDINGS • TIED RANKING ENABLED
          </p>
          <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
            PLAYER LEADERBOARDS
          </h2>
        </div>

        {/* Scope & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-outline-strong bg-surface-card p-0.5">
            {(
              [
                { id: 'overall', label: 'Overall' },
                { id: 'ace', label: 'Team Ace' },
                { id: 'intrepid', label: 'INTREPID' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition ${
                  scope === opt.id
                    ? opt.id === 'ace'
                      ? 'bg-ace text-white'
                      : opt.id === 'intrepid'
                      ? 'bg-intrepid text-white'
                      : 'bg-white/15 text-white'
                    : 'text-on-surface-muted hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={scope.startsWith('match_') ? scope : ''}
            onChange={(e) => setScope(e.target.value || 'overall')}
            aria-label="Filter leaderboard by individual match"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="">All Completed Matches</option>
            {completedMatches.map((m) => (
              <option key={m.id} value={m.id}>
                Match {m.matchNumber} Only
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as LeaderboardSortKey)}
            aria-label="Sort leaderboard"
            className="rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-white focus:border-white/40 focus:outline-none"
          >
            <option value="eliminations">Sort: Eliminations</option>
            <option value="avgRating">Sort: Avg Rating /10</option>
            <option value="damage">Sort: Total Damage</option>
            <option value="avgEliminations">Sort: Avg Elims</option>
            <option value="mvps">Sort: MVP Awards</option>
          </select>
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="overflow-hidden rounded-sm border border-outline bg-surface-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-outline bg-black/55 text-[10px] uppercase tracking-wider text-on-surface-muted">
                <th className="px-4 py-3">Rank</th>
                <th className="px-3 py-3">Player</th>
                <th className="px-3 py-3">Team</th>
                <th className="px-2 py-3 text-right">Played</th>
                <th className="px-2 py-3 text-right">Elims</th>
                <th className="px-2 py-3 text-right">Total Dmg</th>
                <th className="px-2 py-3 text-right">Avg Elims</th>
                <th className="px-2 py-3 text-right">Avg Dmg</th>
                <th className="px-3 py-3 text-right">Avg Rating /10</th>
                <th className="px-4 py-3 text-right">MVP Awards</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isAce = row.player.teamId === 'ace';
                const podiumStyle =
                  row.rank === 1
                    ? 'border-l-2 border-l-gold bg-gold/[0.06]'
                    : row.rank === 2
                    ? 'border-l-2 border-l-slate-300 bg-slate-300/[0.04]'
                    : row.rank === 3
                    ? 'border-l-2 border-l-amber-600 bg-amber-600/[0.04]'
                    : 'hover:bg-white/[0.03]';

                const rankBadge =
                  row.rank === 1
                    ? 'border-gold/60 bg-gold/20 text-gold'
                    : row.rank === 2
                    ? 'border-slate-300/50 bg-slate-300/15 text-slate-200'
                    : row.rank === 3
                    ? 'border-amber-600/50 bg-amber-600/15 text-amber-300'
                    : 'border-outline bg-white/5 text-on-surface-muted';

                return (
                  <tr
                    key={row.player.id}
                    className={`border-b border-white/5 last:border-none transition ${podiumStyle}`}
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded border text-xs font-bold ${rankBadge}`}
                      >
                        {row.rank === 1 && <Trophy className="mr-0.5 h-3 w-3" />}
                        {row.rank}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <ResilientImage
                          src={row.player.avatar}
                          alt={row.player.name}
                          className="h-8 w-8 rounded border border-outline-strong object-cover object-top"
                        />
                        <div>
                          <div className="font-sans text-sm font-bold text-white">
                            {row.player.name}
                          </div>
                          <div className="text-[10px] text-on-surface-muted">{row.player.ign}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isAce
                            ? 'border-ace/40 bg-ace/15 text-ace'
                            : 'border-intrepid/40 bg-intrepid/15 text-intrepid'
                        }`}
                      >
                        {state.teams[row.player.teamId].shortName}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-right text-on-surface-muted">{row.matchesPlayed}</td>
                    <td className="px-2 py-3 text-right text-sm font-bold tabular-nums text-white">
                      {row.totalEliminations ?? 'N/A'}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums text-white/90">
                      {row.totalDamageDealt !== null
                        ? row.totalDamageDealt.toLocaleString('en-IN')
                        : 'N/A'}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums text-white/90">
                      {row.avgEliminations !== null ? row.avgEliminations.toFixed(1) : 'N/A'}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums text-on-surface-muted">
                      {row.avgDamageDealt !== null
                        ? Math.round(row.avgDamageDealt).toLocaleString('en-IN')
                        : 'N/A'}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <RatingBadge score={row.avgRating} category={row.ratingCategory} compact />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {row.mvpCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded border border-gold/40 bg-gold/15 px-2 py-0.5 font-bold text-gold">
                          <Crown className="h-3 w-3" /> {row.mvpCount}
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
    </section>
  );
}
