import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  exportMarketAndRoiCSV,
  formatCroresShort,
  getCanonicalTournamentComputed,
} from '../../engine/leagueAnalytics';
import type { LeagueSnapshot } from '../../types/league';
import { ResilientImage } from '../ResilientImage';
import {
  SectionHeader,
  StatusNotice,
  StatusPill,
  TrendPill,
} from '../ui/BroadcastPrimitives';

interface MarketAndValuationViewProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  onSelectPlayer: (playerId: string) => void;
  onSelectTeam?: (teamId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function MarketAndValuationView({
  snapshot,
  selectedTournamentId,
  onSelectPlayer,
  onSelectTeam,
  onNotify,
}: MarketAndValuationViewProps) {
  const canonical = useMemo(
    () => getCanonicalTournamentComputed(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );
  const playerAnalytics = canonical.players;
  const teamAnalytics = canonical.teams;

  const [chartPlayerId, setChartPlayerId] = useState<string>(
    playerAnalytics.find((p) => p.trendDirection === 'RISING')?.player.id ??
      snapshot.players[0]?.id ??
      'player_sreekar'
  );
  const [ledgerTab, setLedgerTab] = useState<'roi' | 'comparison' | 'audit'>('roi');

  const tournament = snapshot.tournaments.find((t) => t.id === selectedTournamentId);
  const valuationsForTour = snapshot.valuations.filter(
    (v) => v.tournamentId === selectedTournamentId
  );

  const selectedChartPlayer =
    snapshot.players.find((p) => p.id === chartPlayerId) ?? snapshot.players[0];
  const selectedChartLatestVal = selectedChartPlayer
    ? valuationsForTour.find(
        (v) => v.playerId === selectedChartPlayer.id && v.status === 'APPROVED'
      ) ?? null
    : null;

  const selectedChartPlayerAnalytics = playerAnalytics.find(
    (p) => p.player.id === selectedChartPlayer?.id
  );

  const selectedPlayerTimeline = selectedChartPlayer
    ? [
        {
          label: 'Opening Base',
          priceInr:
            selectedChartPlayerAnalytics?.auctionBasePriceInr ??
            selectedChartPlayer.initialBasePriceInr,
          source: 'BASE',
        },
        ...(selectedChartPlayerAnalytics?.actualPurchasePriceInr &&
        selectedChartPlayerAnalytics.actualPurchasePriceInr > 0
          ? [
              {
                label: 'Auction Paid',
                priceInr: selectedChartPlayerAnalytics.actualPurchasePriceInr,
                source: 'AUCTION',
              },
            ]
          : []),
        ...[...snapshot.valuations]
          .filter((v) => v.playerId === selectedChartPlayer.id && v.status === 'APPROVED')
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((v, idx) => ({
            label: v.sourceType === 'MANUAL_OVERRIDE' ? `Override #${idx + 1}` : `Market #${idx + 1}`,
            priceInr: v.finalBasePriceInr ?? v.suggestedBasePriceInr,
            source: v.sourceType ?? 'AUTO_MATCH',
          })),
      ]
    : [];

  const maxChartPrice = Math.max(
    1,
    ...playerAnalytics.map((p) => Math.max(p.actualPurchasePriceInr ?? 0, p.currentBasePriceInr))
  );

  const getEffectiveDeltaPct = (item: (typeof playerAnalytics)[number]) => {
    const val = valuationsForTour.find(
      (v) => v.playerId === item.player.id && v.status === 'APPROVED'
    );
    return item.valuationDeltaPct ?? val?.changePct ?? item.marketDeltaFromInitialPct;
  };

  const risingPlayers = [...playerAnalytics]
    .filter((p) => p.trendDirection === 'RISING')
    .sort(
      (a, b) =>
        getEffectiveDeltaPct(b) - getEffectiveDeltaPct(a) ||
        (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
    );
  const fallingPlayers = [...playerAnalytics]
    .filter((p) => p.trendDirection === 'FALLING')
    .sort((a, b) => getEffectiveDeltaPct(a) - getEffectiveDeltaPct(b));

  const handleExportRoi = () => {
    const csv = exportMarketAndRoiCSV(snapshot, selectedTournamentId);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sapl-market-roi-${selectedTournamentId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'Exported Purchase Price vs Valuation CSV.');
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow={`4-FACTOR AUTOMATED PLAYER MARKET • ${tournament?.season ?? ''}`}
        title="PLAYER VALUATIONS & MARKET TERMINAL"
        subtitle="Automated valuations combine ONLY Eliminations (40%), Prior Records (25%), Match MVPs (15%), and Declared Overall MVP (20%). Historical auction purchase prices remain immutable."
        actions={
          <button
            type="button"
            onClick={handleExportRoi}
            className="inline-flex items-center gap-1.5 rounded-sm border border-outline-strong bg-surface-card px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-on-surface transition-colors hover:border-primary"
          >
            <Download className="h-3.5 w-3.5 text-primary" /> Export Valuation ROI CSV
          </button>
        }
      />

      {/* Zone 1: Active 4-Factor Relative Formula & Weights Ticker */}
      <div className="broadcast-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-on-surface-muted">
          <span className="font-bold uppercase text-on-surface">RELATIVE ENGINE (v2):</span>
          <span className="text-gold">
            Median Benchmark:{' '}
            <strong>
              {valuationsForTour.find((v) => v.status === 'APPROVED')?.breakdown.tournamentMedianScore ??
                'N/A'}
            </strong>
          </span>
          <span>•</span>
          <span>Kills {snapshot.rules.elimWeight}%</span>
          <span>•</span>
          <span>Prior {snapshot.rules.priorRecordWeight}%</span>
          <span>•</span>
          <span>Match MVP {snapshot.rules.matchMvpWeight}%</span>
          <span>•</span>
          <span>
            Overall MVP {snapshot.rules.overallMvpWeight}% (
            {tournament?.overallMvpPlayerId
              ? `Awarded: ${snapshot.players.find((p) => p.id === tournament.overallMvpPlayerId)?.name ?? 'Declared'}`
              : 'Excluded → Normalized to 100%'}
            )
          </span>
        </div>
        <div className="text-[10px] text-on-surface-muted">
          Formula: <strong className="text-on-surface">Anchor × 2^((Score − Median) / 100)</strong>
        </div>
      </div>

      {/* Zone 2: 2-Column Market Stock Workspace (Chart & Factor Inspector | Movers & Team Portfolios) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left (7 cols): Interactive Price Trajectory + 4-Factor Inspector */}
        {selectedChartPlayer && (
          <div className="broadcast-panel flex flex-col justify-between p-4 sm:p-5 lg:col-span-7">
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
                <div>
                  <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
                    Player Price Trajectory &amp; Factor Breakdown
                  </h3>
                  <p className="font-body text-xs text-on-surface-muted">
                    Select any player to inspect chronological price changes and 4-factor contribution.
                  </p>
                </div>
                <select
                  value={selectedChartPlayer.id}
                  onChange={(e) => setChartPlayerId(e.target.value)}
                  aria-label="Select Player for Historical Price Chart"
                  className="broadcast-input px-3 py-1.5 font-mono text-xs font-bold"
                >
                  {snapshot.players.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.ign}) — {formatCroresShort(p.currentBasePriceInr)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedPlayerTimeline.length > 0 ? (
                (() => {
                  const prices = selectedPlayerTimeline.map((x) => x.priceInr);
                  const minP = Math.max(0, Math.min(...prices) - 20_000_000);
                  const maxP = Math.max(minP + 50_000_000, Math.max(...prices) + 20_000_000);
                  const W = 640;
                  const H = 165;
                  const padX = 52;
                  const padY = 24;
                  const innerW = W - padX * 2;
                  const innerH = H - padY * 2;

                  const coords = selectedPlayerTimeline.map((pt, i) => {
                    const x =
                      selectedPlayerTimeline.length === 1
                        ? padX + innerW / 2
                        : padX + (i / (selectedPlayerTimeline.length - 1)) * innerW;
                    const y = padY + innerH - ((pt.priceInr - minP) / (maxP - minP)) * innerH;
                    return { ...pt, x, y };
                  });

                  const polyPoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
                  const areaPoints =
                    coords.length > 1
                      ? `${coords[0].x},${padY + innerH} ${polyPoints} ${coords[coords.length - 1].x},${padY + innerH}`
                      : '';

                  return (
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="h-44 w-full min-w-[440px] select-none"
                        role="img"
                        aria-label={`Price history chart for ${selectedChartPlayer.name}`}
                      >
                        {[0, 0.5, 1].map((ratio, idx) => {
                          const gy = padY + innerH * (1 - ratio);
                          const valInr = minP + (maxP - minP) * ratio;
                          return (
                            <g key={idx}>
                              <line
                                x1={padX}
                                y1={gy}
                                x2={W - padX}
                                y2={gy}
                                stroke="#262A35"
                                strokeDasharray="3 3"
                              />
                              <text
                                x={padX - 8}
                                y={gy + 3}
                                textAnchor="end"
                                fill="#8E95A5"
                                fontSize="10"
                                fontFamily="Spline Sans Mono, monospace"
                              >
                                {formatCroresShort(Math.round(valInr))}
                              </text>
                            </g>
                          );
                        })}

                        {areaPoints && (
                          <polygon points={areaPoints} fill="rgba(229, 184, 75, 0.10)" />
                        )}

                        {coords.length > 1 && (
                          <polyline
                            fill="none"
                            stroke="#E5B84B"
                            strokeWidth="2.5"
                            points={polyPoints}
                          />
                        )}

                        {coords.map((pt, i) => (
                          <g key={`${pt.label}-${i}`}>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="5"
                              fill={
                                pt.source === 'MANUAL_OVERRIDE'
                                  ? '#F59E0B'
                                  : i === coords.length - 1
                                    ? '#22C55E'
                                    : '#E5B84B'
                              }
                              stroke="#0B0C0E"
                              strokeWidth="2"
                            />
                            <text
                              x={pt.x}
                              y={pt.y - 10}
                              textAnchor="middle"
                              fill="#F4F5F7"
                              fontSize="10"
                              fontWeight="700"
                              fontFamily="Spline Sans Mono, monospace"
                            >
                              {formatCroresShort(pt.priceInr)}
                            </text>
                            <text
                              x={pt.x}
                              y={H - 4}
                              textAnchor="middle"
                              fill="#8E95A5"
                              fontSize="9"
                              fontFamily="Spline Sans Mono, monospace"
                            >
                              {pt.label}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>
                  );
                })()
              ) : (
                <StatusNotice variant="empty" compact title="No Price History Yet" />
              )}
            </div>

            {selectedChartLatestVal && (
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-outline pt-3 font-mono text-[10px] sm:grid-cols-4">
                <div className="broadcast-subpanel p-2">
                  <div className="text-on-surface-muted">KILLS ({selectedChartLatestVal.breakdown.effectiveWeightsPct.eliminations}%)</div>
                  <div className="mt-0.5 text-sm font-bold text-on-surface">
                    {selectedChartLatestVal.breakdown.factorScores.eliminationsScore ?? 'N/A'}/100
                  </div>
                </div>
                <div className="broadcast-subpanel p-2">
                  <div className="text-on-surface-muted">PRIOR ({selectedChartLatestVal.breakdown.effectiveWeightsPct.priorRecord}%)</div>
                  <div className="mt-0.5 text-sm font-bold text-on-surface">
                    {selectedChartLatestVal.breakdown.factorScores.priorRecordScore ?? 'N/A'}/100
                  </div>
                </div>
                <div className="broadcast-subpanel p-2">
                  <div className="text-on-surface-muted">MATCH MVP ({selectedChartLatestVal.breakdown.effectiveWeightsPct.matchMvp}%)</div>
                  <div className="mt-0.5 text-sm font-bold text-on-surface">
                    {selectedChartLatestVal.breakdown.factorScores.matchMvpScore ?? 'N/A'}/100
                  </div>
                </div>
                <div className="broadcast-subpanel p-2">
                  <div className="text-on-surface-muted">OVERALL ({selectedChartLatestVal.breakdown.effectiveWeightsPct.overallMvp}%)</div>
                  <div className="mt-0.5 text-sm font-bold text-gold">
                    {selectedChartLatestVal.breakdown.overallMvpApplied
                      ? `${selectedChartLatestVal.breakdown.factorScores.overallMvpScore ?? 0}/100`
                      : 'Excluded'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Right (5 cols): Movers Tape + Franchise Portfolio Summaries */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Rising / Falling Tape */}
          <div className="broadcast-panel p-4">
            <div className="mb-2.5 flex items-center justify-between border-b border-outline pb-2">
              <span className="font-headline text-lg font-bold uppercase text-on-surface">
                Market Movers Tape
              </span>
              <span className="font-mono text-[10px] text-on-surface-muted">
                {risingPlayers.length} Rising • {fallingPlayers.length} Falling
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <div className="space-y-1">
                <div className="font-mono text-[9px] font-bold uppercase text-emerald-300">
                  TOP RISING
                </div>
                {risingPlayers.length > 0 ? (
                  risingPlayers.slice(0, 3).map((item) => (
                    <button
                      key={item.player.id}
                      type="button"
                      onClick={() => setChartPlayerId(item.player.id)}
                      className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
                    >
                      <span className="font-bold text-on-surface">{item.player.name}</span>
                      <span className="font-mono font-bold tabular-nums text-emerald-300">
                        {formatCroresShort(item.currentBasePriceInr)} (+{getEffectiveDeltaPct(item)}%)
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="font-mono text-[11px] text-on-surface-muted">No rising movers</div>
                )}
              </div>

              <div className="space-y-1 pt-1">
                <div className="font-mono text-[9px] font-bold uppercase text-red-300">
                  TOP FALLING
                </div>
                {fallingPlayers.length > 0 ? (
                  fallingPlayers.slice(0, 3).map((item) => (
                    <button
                      key={item.player.id}
                      type="button"
                      onClick={() => setChartPlayerId(item.player.id)}
                      className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
                    >
                      <span className="font-bold text-on-surface">{item.player.name}</span>
                      <span className="font-mono font-bold tabular-nums text-red-300">
                        {formatCroresShort(item.currentBasePriceInr)} ({getEffectiveDeltaPct(item)}%)
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="font-mono text-[11px] text-on-surface-muted">No downward movers</div>
                )}
              </div>
            </div>
          </div>

          {/* Franchise Portfolio Valuation Summary */}
          <div className="broadcast-panel p-4">
            <div className="mb-2.5 border-b border-outline pb-2 font-headline text-lg font-bold uppercase text-on-surface">
              Team Cost vs Current Squad Value
            </div>
            <div className="space-y-2.5">
              {teamAnalytics.map((tv) => {
                const isPositive = tv.squadValueDeltaInr >= 0;
                return (
                  <button
                    key={tv.team.id}
                    type="button"
                    onClick={() => onSelectTeam?.(tv.team.id)}
                    className="broadcast-subpanel block w-full p-3 text-left transition-colors hover:border-outline-strong"
                    style={{ borderLeftWidth: '3px', borderLeftColor: tv.team.accentHex }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-headline text-lg font-bold uppercase"
                        style={{ color: tv.team.accentHex }}
                      >
                        {tv.team.name}
                      </span>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          isPositive ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {formatCroresShort(tv.squadValueDeltaInr)}
                        {tv.squadValueDeltaPct !== null &&
                          ` (${tv.squadValueDeltaPct >= 0 ? '+' : ''}${tv.squadValueDeltaPct}%)`}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-on-surface-muted">
                      <span>Paid: {formatCroresShort(tv.totalSpentInr)}</span>
                      <span>Purse Left: {formatCroresShort(tv.remainingBudgetInr)}</span>
                      <span className="font-bold text-gold">
                        Squad Value: {formatCroresShort(tv.combinedCurrentValuationInr)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Zone 3: Tabbed Market Ledger / Comparison / Audit History */}
      <div className="broadcast-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-2.5">
          <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
            Market Data Terminal
          </h3>
          <div className="inline-flex rounded-sm border border-outline-strong bg-surface p-0.5 font-mono text-[10px] font-bold uppercase">
            <button
              type="button"
              onClick={() => setLedgerTab('roi')}
              className={`rounded-sm px-2.5 py-1 transition-colors ${
                ledgerTab === 'roi' ? 'bg-primary text-on-primary' : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Player ROI Matrix
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('comparison')}
              className={`rounded-sm px-2.5 py-1 transition-colors ${
                ledgerTab === 'comparison' ? 'bg-primary text-on-primary' : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Purchase vs Market Bars
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('audit')}
              className={`rounded-sm px-2.5 py-1 transition-colors ${
                ledgerTab === 'audit' ? 'bg-primary text-on-primary' : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Audit Ledger ({valuationsForTour.length})
            </button>
          </div>
        </div>

        {ledgerTab === 'roi' && (
          <>
            <div className="grid grid-cols-1 gap-2.5 p-3 md:hidden">
              {playerAnalytics.map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="broadcast-subpanel p-3 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-sans text-sm font-bold text-on-surface">
                        {item.player.name}
                      </div>
                      <div className="font-mono text-[10px] text-on-surface-muted">
                        {item.player.ign} • {item.teamName ?? 'Pool'}
                      </div>
                    </div>
                    <span className="rounded-sm border border-outline-strong bg-surface px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-on-surface">
                      {item.performanceScore !== null ? `${item.performanceScore}/100` : 'N/A'}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-outline pt-2 font-mono text-[10px] tabular-nums">
                    <div>
                      <div className="text-[9px] text-on-surface-muted">ORIG BASE</div>
                      <div className="text-on-surface-muted">{formatCroresShort(item.auctionBasePriceInr)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">MARKET</div>
                      <div className="font-bold text-gold">{formatCroresShort(item.currentBasePriceInr)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">S2 OPEN (√)</div>
                      {(() => {
                        const s2Conv = snapshot.season2Conversions?.find((c) => c.playerId === item.player.id);
                        return (
                          <div className="font-bold text-emerald-300">
                            {s2Conv ? formatCroresShort(s2Conv.compressedOpeningInr) : '—'}
                          </div>
                        );
                      })()}
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">Δ VS BASE</div>
                      {(() => {
                        const lv = valuationsForTour.find((v) => v.playerId === item.player.id);
                        const delta = lv ? lv.changePct : item.marketDeltaFromInitialPct;
                        return (
                          <div className={delta < 0 ? 'font-bold text-red-400' : delta > 0 ? 'font-bold text-emerald-400' : 'font-bold text-on-surface-muted'}>
                            {delta > 0 ? `+${delta}%` : `${delta}%`}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              {snapshot.season2Conversions && snapshot.season2Conversions.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-amber-500/5 px-4 py-2 font-mono text-[10px]">
                  <span className="font-bold text-amber-300">
                    SEASON 2 COMPRESSION FORMULA: P_new = √(P_old × M)
                  </span>
                  <span className="text-on-surface-muted">
                    Median (M): <strong className="text-on-surface">₹{(snapshot.season2Conversions[0].medianMarketPriceInr / 1e7).toFixed(3)} Cr</strong> • Version: <strong className="text-on-surface">{snapshot.season2Conversions[0].formulaVersion}</strong> • S1 Historical Market Values Preserved
                  </span>
                </div>
              )}
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                    <th className="px-3 py-2.5">Player</th>
                    <th className="px-2 py-2.5 text-right">Prev Base</th>
                    <th className="px-2 py-2.5 text-right">Orig Base (X)</th>
                    <th className="px-2 py-2.5 text-right">Auction Paid</th>
                    <th className="px-2 py-2.5 text-right">Market (P_old)</th>
                    <th className="px-2 py-2.5 text-right">S2 Open (√)</th>
                    <th className="px-2 py-2.5 text-right">Δ vs Orig Base</th>
                    <th className="px-2 py-2.5 text-right">Elims / MVPs</th>
                    <th className="px-2 py-2.5 text-right">Perf Score</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {playerAnalytics.map((item) => {
                    const latestVal = valuationsForTour.find((v) => v.playerId === item.player.id);
                    const s2Conv = snapshot.season2Conversions?.find((c) => c.playerId === item.player.id);
                    return (
                      <tr
                        key={item.player.id}
                        onClick={() => onSelectPlayer(item.player.id)}
                        className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/50"
                      >
                        <td className="px-3 py-2.5 font-sans font-bold text-on-surface">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{item.player.name}</span>
                            <TrendPill trend={item.trendDirection} />
                          </div>
                          <div className="font-mono text-[10px] font-normal text-on-surface-muted">
                            {item.player.ign} • {item.teamName ?? 'Pool'}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right text-on-surface-muted">
                          {item.previousTournamentBasePriceInr !== null
                            ? formatCroresShort(item.previousTournamentBasePriceInr)
                            : 'Debut'}
                        </td>
                        <td className="px-2 py-2.5 text-right text-on-surface-muted">
                          {formatCroresShort(item.auctionBasePriceInr)}
                        </td>
                        <td className="px-2 py-2.5 text-right text-sky-300">
                          {item.role === 'CAPTAIN' ? 'Captain' : formatCroresShort(item.actualPurchasePriceInr)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-gold">
                          {formatCroresShort(item.currentBasePriceInr)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-emerald-300">
                          {s2Conv ? formatCroresShort(s2Conv.compressedOpeningInr) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold">
                          {latestVal ? (
                            <span className={latestVal.changePct > 0 ? 'text-emerald-400' : latestVal.changePct < 0 ? 'text-red-400' : 'text-on-surface-muted'}>
                              {latestVal.changePct > 0 ? `+${latestVal.changePct}%` : `${latestVal.changePct}%`}
                            </span>
                          ) : item.marketDeltaFromInitialPct !== 0 ? (
                            <span className={item.marketDeltaFromInitialPct > 0 ? 'text-emerald-400' : 'text-red-400'}>
                              {item.marketDeltaFromInitialPct > 0 ? `+${item.marketDeltaFromInitialPct}%` : `${item.marketDeltaFromInitialPct}%`}
                            </span>
                          ) : (
                            <span className="text-on-surface-muted">0%</span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right text-on-surface">
                          {item.totalEliminations ?? 'N/A'}E • {item.mvpCount} MVP
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-on-surface">
                          {item.performanceScore !== null ? `${item.performanceScore}/100` : 'N/A'}
                        </td>
                        <td className="px-3 py-2.5">
                          {latestVal ? (
                            <StatusPill
                              status={`${latestVal.status}: ${formatCroresShort(
                                latestVal.finalBasePriceInr ?? latestVal.suggestedBasePriceInr
                              )}`}
                              tone={latestVal.status === 'APPROVED' ? 'success' : 'warning'}
                            />
                          ) : (
                            <span className="text-on-surface-muted">Initial Base</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {ledgerTab === 'comparison' && (
          <div className="space-y-2 p-4">
            <div className="mb-2 flex items-center justify-end gap-4 font-mono text-[10px] uppercase">
              <span className="text-sky-400">■ AUCTION PURCHASE PRICE</span>
              <span className="text-gold">■ CURRENT MARKET VALUE</span>
            </div>
            {playerAnalytics.map((item) => {
              const purchasePct =
                item.actualPurchasePriceInr !== null
                  ? Math.round((item.actualPurchasePriceInr / maxChartPrice) * 100)
                  : 0;
              const currentPct = Math.round((item.currentBasePriceInr / maxChartPrice) * 100);

              return (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="broadcast-subpanel block w-full p-2.5 text-left transition-colors hover:border-outline-strong"
                >
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <ResilientImage
                        src={item.player.avatar}
                        alt={item.player.name}
                        className="h-6 w-6 rounded-sm border border-outline object-cover object-top"
                      />
                      <span className="font-sans font-bold text-on-surface">{item.player.name}</span>
                      <span className="font-mono text-[10px] text-on-surface-muted">
                        ({item.teamName ?? 'Free Agent'} • {item.role ?? 'Pool'})
                      </span>
                    </div>
                    <div className="font-mono text-[11px] tabular-nums">
                      <span className="text-sky-300">
                        Paid: {item.role === 'CAPTAIN' ? 'Captain' : formatCroresShort(item.actualPurchasePriceInr)}
                      </span>{' '}
                      <span className="text-outline-strong">|</span>{' '}
                      <span className="font-bold text-gold">
                        Market: {formatCroresShort(item.currentBasePriceInr)}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {item.actualPurchasePriceInr !== null && (
                      <div className="h-1.5 w-full bg-surface">
                        <div style={{ width: `${purchasePct}%` }} className="h-full bg-sky-400" />
                      </div>
                    )}
                    <div className="h-1.5 w-full bg-surface">
                      <div style={{ width: `${currentPct}%` }} className="h-full bg-gold" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {ledgerTab === 'audit' && (
          <div className="p-4">
            {valuationsForTour.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                      <th className="px-3 py-2">Player</th>
                      <th className="px-2 py-2 text-right">Anchor (Paid/Base) → Market</th>
                      <th className="px-2 py-2">Trend / Status</th>
                      <th className="px-2 py-2">Score</th>
                      <th className="px-3 py-2">Factor Breakdown &amp; Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {valuationsForTour.map((v) => {
                      const pl = snapshot.players.find((p) => p.id === v.playerId);
                      return (
                        <tr
                          key={v.id}
                          onClick={() => onSelectPlayer(v.playerId)}
                          className={`cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/40 ${
                            v.status === 'SUPERSEDED' ? 'opacity-55' : ''
                          }`}
                        >
                          <td className="px-3 py-2 font-sans font-bold text-on-surface">{pl?.name}</td>
                          <td className="px-2 py-2 text-right">
                            {formatCroresShort(v.oldBasePriceInr)} →{' '}
                            <strong className="text-gold">
                              {formatCroresShort(v.finalBasePriceInr ?? v.suggestedBasePriceInr)}
                            </strong>{' '}
                            ({v.changePct >= 0 ? `+${v.changePct}%` : `${v.changePct}%`})
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap items-center gap-1">
                              <TrendPill trend={v.trendDirection} />
                              <StatusPill status={v.status} />
                            </div>
                          </td>
                          <td className="px-2 py-2 font-bold text-on-surface">
                            <div>{v.breakdown.performanceScore}/100</div>
                            {v.breakdown.tournamentMedianScore !== undefined && (
                              <div className="text-[10px] font-normal text-on-surface-muted">
                                Med {v.breakdown.tournamentMedianScore}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-body text-xs text-on-surface-muted">
                            <div>{v.reason}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-on-surface-muted/75">
                              {v.formulaVersion ?? v.breakdown.formulaVersion ?? 'relative'} •{' '}
                              {v.triggerEvent ?? v.matchId ?? v.tournamentId}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <StatusNotice
                variant="empty"
                compact
                title="No Valuation History Entries"
                description="Complete a published match or trigger recalculation to record valuation snapshots."
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
