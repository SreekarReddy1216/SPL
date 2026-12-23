import { useEffect, useState } from 'react';
import { Crown, Shield, X } from 'lucide-react';
import {
  computeCentralPlayerProfile,
  formatCroresShort,
} from '../../engine/leagueAnalytics';
import type { LeagueSnapshot } from '../../types/league';
import { ResilientImage } from '../ResilientImage';
import { classifyRating } from '../../engine/gameAnalyticsEngine';
import { RatingBadge } from '../gameAnalytics/RatingBadge';
import { StatusNotice, StatusPill, TrendPill } from '../ui/BroadcastPrimitives';

interface CentralPlayerModalProps {
  snapshot: LeagueSnapshot;
  playerId: string | null;
  onClose: () => void;
}

export function CentralPlayerModal({
  snapshot,
  playerId,
  onClose,
}: CentralPlayerModalProps) {
  const [tab, setTab] = useState<'matches' | 'auctions' | 'valuations'>('matches');

  useEffect(() => {
    if (!playerId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerId, onClose]);

  if (!playerId) return null;

  const profile = computeCentralPlayerProfile(snapshot, playerId);
  if (!profile) return null;

  const { player } = profile;
  const ratingCat = classifyRating(profile.avgRating);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${player.name} profile`}
    >
      <div
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-sm border border-outline-strong bg-surface-card p-5 shadow-2xl sm:p-6"
        style={{ borderTopWidth: '3px', borderTopColor: '#F05A28' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
          <div className="flex items-center gap-4">
            <ResilientImage
              src={player.avatar}
              alt={player.name}
              className="h-20 w-20 rounded-sm border border-outline-strong object-cover object-top sm:h-24 sm:w-24"
            />
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill status={player.tierLabel} />
                <StatusPill
                  status={`MARKET: ${formatCroresShort(player.currentBasePriceInr)}`}
                  tone="gold"
                />
                {profile.totalMvps > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold-container/50 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-gold">
                    <Crown className="h-2.5 w-2.5" /> {profile.totalMvps} MVP
                  </span>
                )}
              </div>
              <h3 className="mt-1.5 font-headline text-3xl font-bold uppercase text-on-surface sm:text-4xl">
                {player.name}
              </h3>
              <p className="font-mono text-xs text-on-surface-muted">
                IGN <strong className="text-on-surface">{player.ign}</strong> •{' '}
                {profile.totalTournaments} Tournament{profile.totalTournaments === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-sm border border-outline-strong bg-surface-secondary p-2 text-on-surface-muted transition-colors hover:border-primary hover:text-on-surface"
            aria-label="Close player profile"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 5 Distinct Price Lifecycle Cards + Conversion Audit */}
        {(() => {
          const s1Roster = profile.rosters.find((r) => r.tournamentId === 'tour_spl_s1') ?? null;
          const s2Roster = profile.rosters.find((r) => r.tournamentId === 'tour_spl_s2') ?? null;
          const s2Lot = profile.auctions.find((l) => l.tournamentId === 'tour_spl_s2') ?? null;
          const s1Val =
            profile.valuations.find((v) => v.tournamentId === 'tour_spl_s1' && v.status === 'APPROVED') ??
            profile.valuations[0];

          const s1OrigBase = s1Roster?.auctionBasePriceInr ?? player.initialBasePriceInr;
          const s1PaidPrice =
            s1Roster?.role === 'DRAFTED' && s1Roster.purchasePriceInr > 0
              ? s1Roster.purchasePriceInr
              : null;
          const s1FinalMarket =
            player.season1FinalMarketInr ??
            s1Val?.finalBasePriceInr ??
            s1Val?.suggestedBasePriceInr ??
            player.currentBasePriceInr;
          const s2OpeningBase = s2Lot?.basePriceInr ?? player.currentBasePriceInr;
          const s2PaidPrice =
            s2Roster?.role === 'DRAFTED' && s2Roster.purchasePriceInr > 0
              ? s2Roster.purchasePriceInr
              : s2Lot?.purchasePriceInr ?? null;

          const s1DeltaInr = s1FinalMarket - s1OrigBase;
          const s1DeltaPct =
            s1Val?.changePct ??
            (s1OrigBase > 0 ? Number(((s1DeltaInr / s1OrigBase) * 100).toFixed(2)) : 0);

          return (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="broadcast-subpanel p-3">
                <div className="font-mono text-[9px] uppercase text-on-surface-muted">
                  1. S1 ORIG BASE
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-on-surface-muted">
                  {formatCroresShort(s1OrigBase)}
                </div>
              </div>
              <div className="broadcast-subpanel p-3">
                <div className="font-mono text-[9px] uppercase text-on-surface-muted">
                  2. S1 WINNING BID
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-sky-300">
                  {s1PaidPrice !== null ? formatCroresShort(s1PaidPrice) : 'S1 Captain'}
                </div>
              </div>
              <div className="broadcast-subpanel p-3">
                <div className="font-mono text-[9px] uppercase text-on-surface-muted">
                  3. S1 FINAL MARKET ({s1Val ? `${s1Val.breakdown.performanceScore}/100` : 'S1'})
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1 font-mono text-base font-bold tabular-nums text-on-surface">
                  <span>{formatCroresShort(s1FinalMarket)}</span>
                  <span
                    className={`text-[10px] ${
                      s1DeltaInr > 0
                        ? 'text-emerald-400'
                        : s1DeltaInr < 0
                          ? 'text-red-400'
                          : 'text-on-surface-muted'
                    }`}
                  >
                    ({s1DeltaPct >= 0 ? '+' : ''}
                    {s1DeltaPct}%)
                  </span>
                </div>
              </div>
              <div className="broadcast-subpanel border border-gold/40 bg-gold/10 p-3">
                <div className="font-mono text-[9px] uppercase text-gold">
                  4. S2 OPENING BASE
                </div>
                <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-gold">
                  {formatCroresShort(s2OpeningBase)}
                </div>
              </div>
              <div className="broadcast-subpanel p-3">
                <div className="font-mono text-[9px] uppercase text-on-surface-muted">
                  5. S2 WINNING BID
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-300">
                  {s2PaidPrice !== null ? formatCroresShort(s2PaidPrice) : 'Pending'}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Career Summary KPIs */}
        <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="broadcast-subpanel p-3">
            <div className="font-mono text-[10px] uppercase text-on-surface-muted">AVG RATING</div>
            <div className="mt-1">
              <RatingBadge score={profile.avgRating} category={ratingCat} />
            </div>
          </div>
          <div className="broadcast-subpanel p-3">
            <div className="font-mono text-[10px] uppercase text-on-surface-muted">MATCHES</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-on-surface">
              {profile.totalMatchesPlayed}
            </div>
          </div>
          <div className="broadcast-subpanel p-3">
            <div className="font-mono text-[10px] uppercase text-on-surface-muted">TOTAL ELIMS</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-on-surface">
              {profile.totalEliminations ?? 'N/A'}
            </div>
          </div>
          <div className="broadcast-subpanel p-3">
            <div className="font-mono text-[10px] uppercase text-on-surface-muted">TOTAL DMG</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-on-surface">
              {profile.totalDamageDealt !== null
                ? profile.totalDamageDealt.toLocaleString('en-IN')
                : 'N/A'}
            </div>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="mt-5 flex flex-wrap gap-1.5 border-b border-outline pb-3 font-mono text-[11px] font-bold uppercase">
          <button
            type="button"
            onClick={() => setTab('matches')}
            className={`rounded-sm border px-3 py-1.5 transition-colors ${
              tab === 'matches'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline bg-surface-secondary text-on-surface-muted hover:text-on-surface'
            }`}
          >
            Match History ({profile.matchPerformances.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('auctions')}
            className={`rounded-sm border px-3 py-1.5 transition-colors ${
              tab === 'auctions'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline bg-surface-secondary text-on-surface-muted hover:text-on-surface'
            }`}
          >
            Auctions &amp; Rosters ({profile.rosters.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('valuations')}
            className={`rounded-sm border px-3 py-1.5 transition-colors ${
              tab === 'valuations'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline bg-surface-secondary text-on-surface-muted hover:text-on-surface'
            }`}
          >
            Valuation Ledger ({profile.valuations.length})
          </button>
        </div>

        {/* Tab Content */}
        <div className="mt-4">
          {tab === 'matches' && (
            <div className="space-y-4">
              {profile.matchPerformances.length > 0 && (
                <div className="broadcast-subpanel p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-headline text-sm font-bold uppercase text-on-surface">
                      Match-by-Match Eliminations &amp; Rating
                    </span>
                    <span className="font-mono text-[10px] text-on-surface-muted">
                      {profile.matchPerformances.length} completed matches
                    </span>
                  </div>
                  <div className="flex items-end gap-2 overflow-x-auto pb-1">
                    {profile.matchPerformances.map((m, i) => {
                      const maxE = Math.max(
                        12,
                        ...profile.matchPerformances.map((x) => x.eliminations ?? 0)
                      );
                      const hPct =
                        m.eliminations !== null
                          ? Math.max(12, Math.round((m.eliminations / maxE) * 100))
                          : 0;
                      return (
                        <div
                          key={i}
                          className="flex min-w-[54px] flex-col items-center gap-1 rounded-sm border border-outline bg-surface p-2 font-mono text-[10px] tabular-nums"
                        >
                          <span className="font-bold text-on-surface">
                            {m.eliminations ?? 'N/A'}E
                          </span>
                          <div className="flex h-14 w-3.5 items-end bg-surface-elevated">
                            <div style={{ height: `${hPct}%` }} className="w-full bg-primary" />
                          </div>
                          <span className="text-on-surface-muted">M{m.matchNumber}</span>
                          <span className="text-[9px] text-emerald-300">
                            {m.matchRating !== null ? m.matchRating.toFixed(1) : 'N/A'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {profile.matchPerformances.length > 0 ? (
                <div className="broadcast-table-wrap bg-surface-secondary">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                          <th className="px-3 py-2.5">Tournament</th>
                          <th className="px-2 py-2.5">Match</th>
                          <th className="px-2 py-2.5">Team</th>
                          <th className="px-2 py-2.5 text-right">Elims</th>
                          <th className="px-2 py-2.5 text-right">Dmg Dealt</th>
                          <th className="px-2 py-2.5 text-right">Deaths</th>
                          <th className="px-3 py-2.5 text-right">Rating</th>
                        </tr>
                      </thead>
                      <tbody>
                        {profile.matchPerformances.map((m, idx) => (
                          <tr
                            key={idx}
                            className="border-b border-outline/60 last:border-none"
                          >
                            <td className="px-3 py-2 font-sans text-xs text-on-surface">
                              {m.tournamentName}
                            </td>
                            <td className="px-2 py-2 font-bold text-on-surface">
                              M{m.matchNumber}{' '}
                              {m.isMvp && <Crown className="ml-1 inline h-3 w-3 text-gold" />}
                            </td>
                            <td className="px-2 py-2 uppercase text-on-surface-muted">
                              {snapshot.teams.find((t) => t.id === m.teamId)?.shortName ?? m.teamId}
                            </td>
                            <td className="px-2 py-2 text-right font-bold text-on-surface">
                              {m.eliminations ?? 'N/A'}
                            </td>
                            <td className="px-2 py-2 text-right text-on-surface">
                              {m.damageDealt !== null ? m.damageDealt.toLocaleString('en-IN') : 'N/A'}
                            </td>
                            <td className="px-2 py-2 text-right text-on-surface-muted">
                              {m.timesEliminated ?? 'N/A'}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <RatingBadge
                                score={m.matchRating}
                                category={classifyRating(m.matchRating)}
                                compact
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <StatusNotice
                  variant="empty"
                  compact
                  title="No Completed Match Telemetry"
                  description="Match records will display here after official scorecards are saved."
                />
              )}
            </div>
          )}

          {tab === 'auctions' && (
            <div className="space-y-4">
              {profile.captaincies.length > 0 && (
                <div className="rounded-sm border border-gold/35 bg-gold-container/25 p-3.5">
                  <h4 className="mb-2 flex items-center gap-1.5 font-headline text-base font-bold uppercase text-gold">
                    <Shield className="h-4 w-4" /> Captaincy History
                  </h4>
                  <div className="space-y-1 font-mono text-xs">
                    {profile.captaincies.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap justify-between gap-2 text-on-surface"
                      >
                        <span>
                          {c.tournamentName} — <strong>{c.teamName}</strong>
                        </span>
                        <span className="text-on-surface-muted">{c.notes}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="broadcast-table-wrap bg-surface-secondary">
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                        <th className="px-3 py-2.5">Tournament</th>
                        <th className="px-3 py-2.5">Team Rostered</th>
                        <th className="px-2 py-2.5">Role</th>
                        <th className="px-2 py-2.5 text-right">Base at Auction</th>
                        <th className="px-3 py-2.5 text-right">Actual Paid Price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.rosters.map((r) => (
                        <tr key={r.id} className="border-b border-outline/60 last:border-none">
                          <td className="px-3 py-2 font-sans text-xs text-on-surface">
                            {r.tournamentName} ({r.season})
                          </td>
                          <td className="px-3 py-2 font-bold text-on-surface">{r.teamName}</td>
                          <td className="px-2 py-2 text-on-surface-muted">{r.role}</td>
                          <td className="px-2 py-2 text-right text-on-surface-muted">
                            {formatCroresShort(r.auctionBasePriceInr)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-on-surface">
                            {r.role === 'CAPTAIN'
                              ? 'Retained (Captain)'
                              : formatCroresShort(r.purchasePriceInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'valuations' && (
            <div className="broadcast-table-wrap bg-surface-secondary">
              {profile.valuations.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                        <th className="px-3 py-2.5">Tournament</th>
                        <th className="px-2 py-2.5 text-right">Old Base</th>
                        <th className="px-2 py-2.5 text-right">New Market</th>
                        <th className="px-2 py-2.5 text-right">Delta %</th>
                        <th className="px-2 py-2.5">Status / Trend</th>
                        <th className="px-3 py-2.5">Reason / Breakdown</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.valuations.map((v) => (
                        <tr key={v.id} className="border-b border-outline/60 last:border-none">
                          <td className="px-3 py-2 font-sans text-xs text-on-surface">
                            {v.tournamentName}
                          </td>
                          <td className="px-2 py-2 text-right text-on-surface-muted">
                            {formatCroresShort(v.oldBasePriceInr)}
                          </td>
                          <td className="px-2 py-2 text-right font-bold text-gold">
                            {formatCroresShort(v.finalBasePriceInr ?? v.suggestedBasePriceInr)}
                          </td>
                          <td
                            className={`px-2 py-2 text-right font-bold ${
                              v.changePct > 0
                                ? 'text-emerald-400'
                                : v.changePct < 0
                                  ? 'text-red-400'
                                  : 'text-on-surface-muted'
                            }`}
                          >
                            {v.changePct >= 0 ? `+${v.changePct}%` : `${v.changePct}%`}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <StatusPill status={v.status} />
                                <TrendPill trend={v.trendDirection} />
                              </div>
                              {v.reviewedBy && (
                                <span className="text-[10px] text-on-surface-muted">
                                  {v.reviewedBy} ({v.reviewedAt?.slice(0, 10)})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-body text-xs text-on-surface-muted">
                            <div>{v.reason}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-on-surface-muted/80">
                              Score {v.breakdown.performanceScore}/100
                              {v.breakdown.tournamentMedianScore !== undefined
                                ? ` vs Med ${v.breakdown.tournamentMedianScore}`
                                : ''}
                              {' '}• {v.breakdown.matchesPlayed}M
                              {v.breakdown.totalEliminations > 0 ? ` • ${v.breakdown.totalEliminations}E` : ''}
                              {v.breakdown.avgElims !== null ? ` (${v.breakdown.avgElims}/M)` : ''}
                              {v.breakdown.mvps > 0 ? ` • ${v.breakdown.mvps} Match MVP` : ''}
                              {v.breakdown.isOverallTournamentMvp ? ' • Overall Tour MVP' : ''}
                              {v.formulaVersion ? ` • ${v.formulaVersion}` : ''}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-4">
                  <StatusNotice
                    variant="empty"
                    compact
                    title="No Valuation History Yet"
                    description="Match performances and overrides will populate this player's market ledger."
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
