import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  computePlayerValueAnalytics,
  computeTeamValueAnalytics,
  exportMarketAndRoiCSV,
  formatCroresShort,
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
  const [chartPlayerId, setChartPlayerId] = useState<string>(
    snapshot.players[0]?.id ?? 'player_sreekar'
  );
  const playerAnalytics = computePlayerValueAnalytics(snapshot, selectedTournamentId);
  const teamAnalytics = computeTeamValueAnalytics(snapshot, selectedTournamentId);
  const tournament = snapshot.tournaments.find((t) => t.id === selectedTournamentId);
  const valuationsForTour = snapshot.valuations.filter(
    (v) => v.tournamentId === selectedTournamentId
  );

  const selectedChartPlayer =
    snapshot.players.find((p) => p.id === chartPlayerId) ?? snapshot.players[0];
  const selectedPlayerTimeline = selectedChartPlayer
    ? [
        {
          label: 'Initial Base',
          priceInr: selectedChartPlayer.initialBasePriceInr,
          source: 'INITIAL',
        },
        ...[...snapshot.valuations]
          .filter((v) => v.playerId === selectedChartPlayer.id && v.status === 'APPROVED')
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((v, idx) => ({
            label: v.sourceType === 'MANUAL_OVERRIDE' ? `Override #${idx + 1}` : `Update #${idx + 1}`,
            priceInr: v.finalBasePriceInr ?? v.suggestedBasePriceInr,
            source: v.sourceType ?? 'AUTO_MATCH',
          })),
      ]
    : [];

  const maxChartPrice = Math.max(
    1,
    ...playerAnalytics.map((p) => Math.max(p.actualPurchasePriceInr ?? 0, p.currentBasePriceInr))
  );

  const risingPlayers = [...playerAnalytics]
    .filter((p) => p.trendDirection === 'RISING')
    .sort(
      (a, b) =>
        b.marketDeltaFromInitialInr - a.marketDeltaFromInitialInr ||
        (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
    );
  const fallingPlayers = [...playerAnalytics]
    .filter((p) => p.trendDirection === 'FALLING')
    .sort((a, b) => a.marketDeltaFromInitialInr - b.marketDeltaFromInitialInr);
  const mostValuablePlayers = [...playerAnalytics].sort(
    (a, b) =>
      b.currentBasePriceInr - a.currentBasePriceInr ||
      (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
  );
  const biggestMovers = [...playerAnalytics].sort(
    (a, b) => Math.abs(b.marketDeltaFromInitialInr) - Math.abs(a.marketDeltaFromInitialInr)
  );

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
    <div className="space-y-6">
      <SectionHeader
        eyebrow={`4-FACTOR AUTOMATED PLAYER MARKET • ${tournament?.season ?? ''}`}
        title="PLAYER VALUATIONS & PURCHASE VS CURRENT VALUE"
        subtitle="Scores & prices combine ONLY Eliminations (40%), Prior Performance & Tournaments (25%), Match MVPs (15%), and Declared Overall MVP (20%). Auction purchase prices stay immutable."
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

      {/* Active 4-Factor Model Status Bar */}
      <div className="broadcast-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-on-surface-muted">
          <span className="font-bold uppercase text-on-surface">ACTIVE ENGINE WEIGHTS:</span>
          <span>Kills {snapshot.rules.elimWeight}%</span>
          <span>•</span>
          <span>Prior Records {snapshot.rules.priorRecordWeight}%</span>
          <span>•</span>
          <span>Match MVPs {snapshot.rules.matchMvpWeight}%</span>
          <span>•</span>
          <span>
            Overall MVP {snapshot.rules.overallMvpWeight}% (
            {tournament?.overallMvpPlayerId
              ? `Awarded: ${snapshot.players.find((p) => p.id === tournament.overallMvpPlayerId)?.name ?? 'Declared'}`
              : 'Excluded until declared → Remaining normalized to 100%'}
            )
          </span>
        </div>
      </div>

      {/* Four Compact Market Signal Panels */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* TOP RISING PLAYERS */}
        <div
          className="broadcast-panel p-4"
          style={{ borderTopWidth: '2px', borderTopColor: '#22C55E' }}
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            TOP RISING PLAYERS
          </div>
          <div className="mt-2.5 space-y-1.5">
            {risingPlayers.length > 0 ? (
              risingPlayers.slice(0, 3).map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
                >
                  <span className="font-bold text-on-surface">{item.player.name}</span>
                  <span className="font-mono font-bold tabular-nums text-emerald-300">
                    {formatCroresShort(item.currentBasePriceInr)}
                    {item.marketDeltaFromInitialPct > 0
                      ? ` (+${item.marketDeltaFromInitialPct}%)`
                      : ''}
                  </span>
                </button>
              ))
            ) : (
              <div className="font-mono text-[11px] text-on-surface-muted">
                No upward price movements triggered yet.
              </div>
            )}
          </div>
        </div>

        {/* TOP FALLING PLAYERS */}
        <div
          className="broadcast-panel p-4"
          style={{ borderTopWidth: '2px', borderTopColor: '#EF4444' }}
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-red-300">
            TOP FALLING PLAYERS
          </div>
          <div className="mt-2.5 space-y-1.5">
            {fallingPlayers.length > 0 ? (
              fallingPlayers.slice(0, 3).map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
                >
                  <span className="font-bold text-on-surface">{item.player.name}</span>
                  <span className="font-mono font-bold tabular-nums text-red-300">
                    {formatCroresShort(item.currentBasePriceInr)} ({item.marketDeltaFromInitialPct}%)
                  </span>
                </button>
              ))
            ) : (
              <div className="font-mono text-[11px] text-on-surface-muted">
                No downward adjustments recorded in this window.
              </div>
            )}
          </div>
        </div>

        {/* MOST VALUABLE PLAYERS */}
        <div
          className="broadcast-panel p-4"
          style={{ borderTopWidth: '2px', borderTopColor: '#E5B84B' }}
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-gold">
            MOST VALUABLE PLAYERS
          </div>
          <div className="mt-2.5 space-y-1.5">
            {mostValuablePlayers.slice(0, 3).map((item, idx) => (
              <button
                key={item.player.id}
                type="button"
                onClick={() => onSelectPlayer(item.player.id)}
                className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
              >
                <span className="font-bold text-on-surface">
                  #{idx + 1} {item.player.name}
                </span>
                <span className="font-mono font-bold tabular-nums text-gold">
                  {formatCroresShort(item.currentBasePriceInr)}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* BIGGEST VALUATION CHANGES */}
        <div
          className="broadcast-panel p-4"
          style={{ borderTopWidth: '2px', borderTopColor: '#38BDF8' }}
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-sky-300">
            BIGGEST VALUATION CHANGES
          </div>
          <div className="mt-2.5 space-y-1.5">
            {biggestMovers.slice(0, 3).map((item) => (
              <button
                key={item.player.id}
                type="button"
                onClick={() => onSelectPlayer(item.player.id)}
                className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
              >
                <span className="font-bold text-on-surface">{item.player.name}</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    item.marketDeltaFromInitialInr > 0
                      ? 'text-emerald-300'
                      : item.marketDeltaFromInitialInr < 0
                        ? 'text-red-300'
                        : 'text-on-surface-muted'
                  }`}
                >
                  {item.marketDeltaFromInitialInr > 0 ? '+' : ''}
                  {formatCroresShort(item.marketDeltaFromInitialInr)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Team Expenditure vs Combined Squad Valuation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {teamAnalytics.map((tv) => {
          const isPositive = tv.squadValueDeltaInr >= 0;
          return (
            <div
              key={tv.team.id}
              className="broadcast-panel p-5"
              style={{ borderTopWidth: '2px', borderTopColor: tv.team.accentHex }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted">
                    FRANCHISE PORTFOLIO • CAPTAIN {tv.captain?.name ?? 'TBD'}
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectTeam?.(tv.team.id)}
                      className="font-headline text-2xl font-bold uppercase hover:underline"
                      style={{ color: tv.team.accentHex }}
                    >
                      {tv.team.name}
                    </button>
                  </div>
                </div>
                <span
                  className={`rounded-sm border px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                    isPositive
                      ? 'border-success/40 bg-success/10 text-emerald-300'
                      : 'border-error/40 bg-error/10 text-red-300'
                  }`}
                >
                  {isPositive ? '+' : ''}
                  {formatCroresShort(tv.squadValueDeltaInr)}
                  {tv.squadValueDeltaPct !== null &&
                    ` (${tv.squadValueDeltaPct >= 0 ? '+' : ''}${tv.squadValueDeltaPct}%)`}
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4">
                <div className="broadcast-subpanel p-2.5">
                  <div className="text-[10px] text-on-surface-muted">AUCTION CAP</div>
                  <div className="mt-0.5 text-sm font-bold text-on-surface">
                    {formatCroresShort(tv.auctionBudgetInr)}
                  </div>
                </div>
                <div className="broadcast-subpanel p-2.5">
                  <div className="text-[10px] text-on-surface-muted">ACTUAL PAID</div>
                  <div className="mt-0.5 text-sm font-bold text-on-surface">
                    {formatCroresShort(tv.totalSpentInr)}
                  </div>
                </div>
                <div className="broadcast-subpanel p-2.5">
                  <div className="text-[10px] text-on-surface-muted">PURSE LEFT</div>
                  <div className="mt-0.5 text-sm font-bold text-sky-300">
                    {formatCroresShort(tv.remainingBudgetInr)}
                  </div>
                </div>
                <div className="broadcast-subpanel p-2.5">
                  <div className="text-[10px] text-on-surface-muted">SQUAD VALUE</div>
                  <div className="mt-0.5 text-sm font-bold text-gold">
                    {formatCroresShort(tv.combinedCurrentValuationInr)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Purchase Price vs Current Market Valuation Split Bars */}
      <div className="broadcast-panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
          <div>
            <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
              Auction Purchase Price vs Current Market Valuation
            </h3>
            <p className="font-body text-xs text-on-surface-muted">
              Compares immutable auction purchase cost against live automated market base value.
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-[10px] uppercase">
            <span className="text-sky-400">■ PURCHASE PRICE</span>
            <span className="text-gold">■ CURRENT MARKET</span>
          </div>
        </div>

        <div className="space-y-2">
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
                className="block w-full rounded-sm border border-outline bg-surface-secondary p-2.5 text-left transition-colors hover:border-outline-strong"
              >
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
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
                      Paid:{' '}
                      {item.role === 'CAPTAIN'
                        ? 'Captain'
                        : formatCroresShort(item.actualPurchasePriceInr)}
                    </span>{' '}
                    <span className="text-outline-strong">|</span>{' '}
                    <span className="font-bold text-gold">
                      Market: {formatCroresShort(item.currentBasePriceInr)}
                    </span>
                    {item.valuationDeltaPct !== null && (
                      <span
                        className={`ml-2 font-bold ${
                          item.valuationDeltaPct > 0
                            ? 'text-emerald-400'
                            : item.valuationDeltaPct < 0
                              ? 'text-red-400'
                              : 'text-on-surface-muted'
                        }`}
                      >
                        (
                        {item.valuationDeltaPct >= 0
                          ? `+${item.valuationDeltaPct}%`
                          : `${item.valuationDeltaPct}%`}
                        )
                      </span>
                    )}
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
      </div>

      {/* Player Valuation Ledger */}
      <div className="broadcast-panel overflow-hidden">
        <div className="border-b border-outline bg-surface-secondary px-4 py-3">
          <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
            Player Valuation Ledger &amp; ROI Breakdown
          </h3>
        </div>

        {/* Mobile Cards */}
        <div className="grid grid-cols-1 gap-2.5 p-3 md:hidden">
          {playerAnalytics.map((item) => {
            const latestVal = valuationsForTour.find((v) => v.playerId === item.player.id);
            return (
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
                <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-outline pt-2 font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="text-[9px] text-on-surface-muted">PAID</div>
                    <div className="text-sky-300">
                      {item.role === 'CAPTAIN'
                        ? 'Captain'
                        : formatCroresShort(item.actualPurchasePriceInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-on-surface-muted">MARKET</div>
                    <div className="font-bold text-gold">
                      {formatCroresShort(item.currentBasePriceInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-on-surface-muted">ROI %</div>
                    <div
                      className={
                        item.valuationDeltaPct !== null && item.valuationDeltaPct < 0
                          ? 'font-bold text-red-400'
                          : 'font-bold text-emerald-400'
                      }
                    >
                      {item.valuationDeltaPct !== null
                        ? `${item.valuationDeltaPct >= 0 ? '+' : ''}${item.valuationDeltaPct}%`
                        : '—'}
                    </div>
                  </div>
                </div>
                {latestVal && (
                  <div className="mt-2 flex items-center justify-between font-mono text-[10px]">
                    <TrendPill trend={item.trendDirection} deltaPct={item.marketDeltaFromInitialPct} />
                    <span className="text-on-surface-muted">
                      {formatCroresShort(
                        latestVal.finalBasePriceInr ?? latestVal.suggestedBasePriceInr
                      )}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                <th className="px-3 py-2.5">Player</th>
                <th className="px-2 py-2.5 text-right">Auction Base</th>
                <th className="px-2 py-2.5 text-right">Purchase Price</th>
                <th className="px-2 py-2.5 text-right">Current Market</th>
                <th className="px-2 py-2.5 text-right">ROI Delta</th>
                <th className="px-2 py-2.5 text-right">Elims / MVPs</th>
                <th className="px-2 py-2.5 text-right">Perf Score</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {playerAnalytics.map((item) => {
                const latestVal = valuationsForTour.find((v) => v.playerId === item.player.id);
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
                        {item.player.ign}
                        {item.performanceScore !== null ? ` • Score ${item.performanceScore}/100` : ''}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right text-on-surface-muted">
                      {formatCroresShort(item.auctionBasePriceInr)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-sky-300">
                      {item.role === 'CAPTAIN'
                        ? 'Captain'
                        : formatCroresShort(item.actualPurchasePriceInr)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-gold">
                      {formatCroresShort(item.currentBasePriceInr)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold">
                      {item.valuationDeltaPct !== null ? (
                        <span
                          className={
                            item.valuationDeltaPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }
                        >
                          {item.valuationDeltaPct >= 0
                            ? `+${item.valuationDeltaPct}%`
                            : `${item.valuationDeltaPct}%`}
                        </span>
                      ) : (
                        <span className="text-on-surface-muted">—</span>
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
      </div>

      {/* Historical Player Market Price Chart (Clean SVG Polyline + Area) */}
      {selectedChartPlayer && (
        <div className="broadcast-panel p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-3">
            <div>
              <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
                Historical Player Market Price Chart
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Chronological progression from Original Auction Base Price through every automated match revaluation &amp; override.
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
              const W = 680;
              const H = 170;
              const padX = 48;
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
                <div className="space-y-3">
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${W} ${H}`}
                      className="h-44 w-full min-w-[480px] select-none"
                      role="img"
                      aria-label={`Price history chart for ${selectedChartPlayer.name}`}
                    >
                      {/* Reference Gridlines */}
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
                </div>
              );
            })()
          ) : (
            <StatusNotice variant="empty" title="No Historical Data Available" />
          )}
        </div>
      )}

      {/* Permanent Market Valuation Audit History */}
      <div className="broadcast-panel p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2.5">
          <div>
            <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
              Permanent Market Valuation History ({tournament?.season})
            </h3>
            <p className="font-body text-xs text-on-surface-muted">
              Immutable ledger of automated match valuations, superseded corrections, and admin overrides.
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold text-on-surface-muted">
            {valuationsForTour.length} RECORDS
          </span>
        </div>

        {valuationsForTour.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {valuationsForTour.map((v) => {
              const pl = snapshot.players.find((p) => p.id === v.playerId);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectPlayer(v.playerId)}
                  className="broadcast-subpanel flex flex-col gap-1.5 p-3 text-left transition-colors hover:border-outline-strong"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-sans text-sm font-bold text-on-surface">{pl?.name}</span>
                      <TrendPill trend={v.trendDirection} />
                    </div>
                    <StatusPill status={v.status} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
                    <span className="text-on-surface-muted">
                      {formatCroresShort(v.oldBasePriceInr)} →{' '}
                      <strong className="text-gold">
                        {formatCroresShort(v.finalBasePriceInr ?? v.suggestedBasePriceInr)}
                      </strong>{' '}
                      ({v.changePct >= 0 ? `+${v.changePct}%` : `${v.changePct}%`})
                    </span>
                    <span className="text-[10px] text-on-surface-muted">
                      Score {v.breakdown.performanceScore}/100
                      {v.reviewedBy ? ` • ${v.reviewedBy}` : ''}
                    </span>
                  </div>
                  <div className="font-body text-[11px] text-on-surface-muted">{v.reason}</div>
                </button>
              );
            })}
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
    </div>
  );
}
