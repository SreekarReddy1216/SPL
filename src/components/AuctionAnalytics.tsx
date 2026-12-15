import { useState } from 'react';
import { motion } from 'motion/react';
import { formatINR, getTierName } from '../config/tournamentConfig';
import {
  buildAnalyticsJSON,
  buildResultsCSV,
  computeAuctionAnalytics,
  getPurchaseMethodLabel,
} from '../engine/auctionEngine';
import { ResilientImage } from './ResilientImage';
import type { AuctionState } from '../types/auction';

interface AuctionAnalyticsProps {
  state: AuctionState;
  compact?: boolean;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AuctionAnalytics({ state, compact = false, onNotify }: AuctionAnalyticsProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const analytics = computeAuctionAnalytics(state);
  const { financial: fin, teamBreakdown, tierBreakdown, mostExpensivePurchases } = analytics;

  const maxTierSpend = Math.max(1, ...tierBreakdown.map((t) => t.totalSpend));

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCSV = () => {
    const safeTitle = state.tournamentTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(buildResultsCSV(state), `${safeTitle || 'auction'}-results.csv`, 'text/csv;charset=utf-8;');
    onNotify?.('success', 'Exported auction CSV.');
  };

  const handleDownloadJSON = () => {
    const safeTitle = state.tournamentTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(
      buildAnalyticsJSON(state),
      `${safeTitle || 'auction'}-analytics.json`,
      'application/json;charset=utf-8;'
    );
    onNotify?.('success', 'Exported JSON analytics report.');
  };

  const handleCopySummary = () => {
    const lines = [
      `${state.tournamentTitle} — LIVE AUCTION ANALYTICS`,
      `Status: ${state.status}${state.isPaused ? ' (PAUSED)' : ''} | Sold: ${analytics.soldCount}/${analytics.totalPlayers}`,
      `Total League Spending: ${formatINR(fin.combinedSpending)} | Remaining Combined Purse: ${formatINR(fin.leagueRemainingBudget)}`,
      `Average Purchase: ${formatINR(analytics.averagePurchasePrice)} | Highest: ${
        analytics.highestPurchase
          ? `${analytics.highestPurchase.name} (${formatINR(analytics.highestPurchase.soldPrice ?? 0)})`
          : '—'
      }`,
      `Methods: ${analytics.methodCounts.normalSold} Normal Sold | ${analytics.methodCounts.coinFlip2x} Coin Flip 2× | ${analytics.methodCounts.autoSold1x} Auto Sold (1× Base)`,
      '',
      `${teamBreakdown.alpha.teamName}: Spent ${formatINR(teamBreakdown.alpha.spent)} (${teamBreakdown.alpha.utilizationPct}%) | Left ${formatINR(teamBreakdown.alpha.remainingPurse)} | Drafted ${teamBreakdown.alpha.draftedCount}/${teamBreakdown.alpha.maxDrafted}`,
      `${teamBreakdown.bravo.teamName}: Spent ${formatINR(teamBreakdown.bravo.spent)} (${teamBreakdown.bravo.utilizationPct}%) | Left ${formatINR(teamBreakdown.bravo.remainingPurse)} | Drafted ${teamBreakdown.bravo.draftedCount}/${teamBreakdown.bravo.maxDrafted}`,
    ].join('\n');

    try {
      void navigator.clipboard.writeText(lines);
    } catch {
      // ignore clipboard errors
    }
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 2200);
    onNotify?.('success', 'Analytics summary copied to clipboard.');
  };

  return (
    <section aria-label="Live Auction Analytics" className="flex flex-col gap-gutter-lg">
      {/* Header + Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
        <div>
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            Real-Time Financial Intelligence
          </span>
          <h2 className="font-headline text-headline-lg uppercase text-on-surface leading-none">
            Live Auction Analytics
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-gutter-sm py-1.5 bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-md">content_copy</span>
            <span>{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJSON}
            className="inline-flex items-center gap-1.5 px-gutter-sm py-1.5 bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-md">data_object</span>
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCSV}
            className="inline-flex items-center gap-1.5 px-gutter-sm py-1.5 bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase hover:bg-primary-container hover:text-on-primary-container transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-md">download</span>
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Total League Spending
          </span>
          <span className="font-mono text-mono-lg text-primary tabular-nums">
            {formatINR(fin.combinedSpending)}
          </span>
          <span className="font-body text-body-md text-on-surface-muted">
            {analytics.soldCount} of {analytics.totalPlayers} players sold
          </span>
        </div>

        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Remaining Combined Purse
          </span>
          <span className="font-mono text-mono-lg text-success tabular-nums">
            {formatINR(fin.leagueRemainingBudget)}
          </span>
          <span className="font-body text-body-md text-on-surface-muted">
            Out of {formatINR(fin.combinedStartingBudget)} pool
          </span>
        </div>

        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Average Purchase Price
          </span>
          <span className="font-mono text-mono-lg text-on-surface tabular-nums">
            {formatINR(analytics.averagePurchasePrice)}
          </span>
          <span className="font-body text-body-md text-on-surface-muted">
            {analytics.methodCounts.normalSold} Normal • {analytics.methodCounts.autoSold1x} Auto 1× •{' '}
            {analytics.methodCounts.coinFlip2x + analytics.methodCounts.autoAssigned2x} 2× Forced
          </span>
        </div>

        <div className="bg-surface-card border border-gold rounded-sm p-gutter-md flex items-center gap-gutter-sm">
          {analytics.highestPurchase && (
            <ResilientImage
              src={analytics.highestPurchase.avatar}
              alt={analytics.highestPurchase.name}
              fallbackLabel={analytics.highestPurchase.name}
              className="w-12 h-14 rounded-sm object-cover border border-gold shrink-0"
            />
          )}
          <div className="min-w-0">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted">
              Highest Purchase
            </span>
            <span className="block font-headline text-headline-md uppercase text-gold truncate">
              {analytics.highestPurchase
                ? `${analytics.highestPurchase.name} (${
                    analytics.highestPurchase.soldTo
                      ? state.teams[analytics.highestPurchase.soldTo].name
                      : ''
                  })`
                : 'No sales yet'}
            </span>
            <span className="font-mono text-mono-md text-on-surface tabular-nums">
              {analytics.highestPurchase?.soldPrice
                ? formatINR(analytics.highestPurchase.soldPrice)
                : '₹0'}
            </span>
          </div>
        </div>
      </div>

      {/* Charts Grid: Team Budget Comparison + Tier Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
        {/* Team-Wise Spending & Budget Utilization Chart */}
        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
            <h3 className="font-headline text-headline-md uppercase text-on-surface">
              Team Budget Utilization &amp; Spend
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-muted">
              Normal vs 2× Forced
            </span>
          </div>

          <div className="flex flex-col gap-gutter-md">
            {([teamBreakdown.alpha, teamBreakdown.bravo] as const).map((t) => {
              const upperName = t.teamName.toUpperCase();
              const accentHex = upperName.includes('ACE')
                ? '#A855F7'
                : upperName.includes('INTREPID')
                  ? '#EF4444'
                  : t.teamId === 'alpha'
                    ? '#2E7CF6'
                    : '#F05A28';
              const normalPct = t.startingPurse > 0 ? (t.normalSoldSpend / t.startingPurse) * 100 : 0;
              const forcedPct = t.startingPurse > 0 ? (t.forced2xSpend / t.startingPurse) * 100 : 0;

              return (
                <div key={t.teamId} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span
                      className="font-headline text-headline-sm uppercase"
                      style={{ color: accentHex }}
                    >
                      {t.teamName} ({t.draftedCount}/{t.maxDrafted} Drafted)
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      Spent {formatINR(t.spent)} ({t.utilizationPct}%) • Left {formatINR(t.remainingPurse)}
                    </span>
                  </div>

                  {/* Stacked Utilization Bar */}
                  <div className="w-full h-5 bg-surface border border-outline rounded-sm overflow-hidden flex">
                    <motion.div
                      initial={false}
                      animate={{ width: `${normalPct}%` }}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                      title={`Normal Sold Spend: ${formatINR(t.normalSoldSpend)}`}
                      className="h-full"
                      style={{ backgroundColor: accentHex }}
                    />
                    <motion.div
                      initial={false}
                      animate={{ width: `${forcedPct}%` }}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                      title={`2× Forced Spend: ${formatINR(t.forced2xSpend)}`}
                      className="h-full bg-gold"
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-[11px] text-on-surface-muted tabular-nums">
                    <span>Normal: {formatINR(t.normalSoldSpend)}</span>
                    <span>2× Forced: {formatINR(t.forced2xSpend)}</span>
                    <span>Remaining: {formatINR(t.remainingPurse)}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Squad Composition Matrix */}
          <div className="border-t border-outline pt-gutter-sm">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
              Squad Composition by Tier (Captain Separate)
            </span>
            <div className="grid grid-cols-2 gap-gutter-sm">
              {([teamBreakdown.alpha, teamBreakdown.bravo] as const).map((t) => (
                <div
                  key={`comp-${t.teamId}`}
                  className="bg-surface-secondary border border-outline rounded-sm p-gutter-sm flex flex-col gap-1"
                >
                  <span className="font-label text-label-sm uppercase text-on-surface">
                    {t.teamName} (+ Capt. {t.captain})
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="text-gold">{t.tierCounts[1]} Elite</span>
                    <span className="text-silver">{t.tierCounts[2]} Pro</span>
                    <span className="text-bronze">{t.tierCounts[3]} Undergods</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Players Sold & Spend by Tier Chart */}
        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
            <h3 className="font-headline text-headline-md uppercase text-on-surface">
              Players Sold &amp; Spend by Tier
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-muted">
              Elite • Pro • Undergods
            </span>
          </div>

          <div className="flex flex-col gap-gutter-md">
            {tierBreakdown.map((tier) => {
              const soldPct = tier.totalCount > 0 ? (tier.soldCount / tier.totalCount) * 100 : 0;
              const spendPct =
                fin.combinedSpending > 0 ? (tier.totalSpend / maxTierSpend) * 100 : 0;
              const barColor =
                tier.tier === 1 ? 'bg-gold' : tier.tier === 2 ? 'bg-silver' : 'bg-bronze';
              const textColor =
                tier.tier === 1 ? 'text-gold' : tier.tier === 2 ? 'text-silver' : 'text-bronze';

              return (
                <div key={tier.tier} className="bg-surface-secondary border border-outline rounded-sm p-gutter-sm flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-headline text-headline-sm uppercase ${textColor}`}>
                      Tier {tier.tier} — {tier.tierName}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {tier.soldCount}/{tier.totalCount} Sold • {formatINR(tier.totalSpend)}
                    </span>
                  </div>

                  {/* Dual Visual Bars: Count Sold & Spend */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <span className="block font-label text-[10px] uppercase text-on-surface-muted mb-0.5">
                        Sold Ratio ({Math.round(soldPct)}%)
                      </span>
                      <div className="w-full h-2.5 bg-surface border border-outline rounded-sm overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{ width: `${soldPct}%` }}
                          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                          className={`h-full ${barColor}`}
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block font-label text-[10px] uppercase text-on-surface-muted mb-0.5">
                        Avg Price: {formatINR(tier.avgSoldPrice)}
                      </span>
                      <div className="w-full h-2.5 bg-surface border border-outline rounded-sm overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{ width: `${spendPct}%` }}
                          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                          className="h-full bg-primary"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Most Expensive Purchases Leaderboard */}
      {!compact && (
        <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
            <h3 className="font-headline text-headline-md uppercase text-on-surface">
              Most Expensive Purchases
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-muted">
              Sorted High → Low
            </span>
          </div>

          {mostExpensivePurchases.length === 0 ? (
            <p className="font-body text-body-md text-on-surface-muted">
              No player purchases completed yet. Rankings populate live after the first sale.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
              {mostExpensivePurchases.map((p, idx) => {
                const team = p.soldTo ? state.teams[p.soldTo] : null;
                return (
                  <div
                    key={p.id}
                    className="bg-surface-secondary border border-outline rounded-sm p-gutter-sm flex items-center justify-between gap-gutter-sm"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span className="font-mono text-mono-md text-on-surface-muted w-6 text-center shrink-0">
                        #{idx + 1}
                      </span>
                      <ResilientImage
                        src={p.avatar}
                        alt={p.name}
                        fallbackLabel={p.name}
                        className="w-11 h-12 rounded-sm object-cover border border-outline-strong shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="block font-headline text-headline-sm uppercase text-on-surface truncate">
                          {p.name} ({getTierName(p.tier)})
                        </span>
                        <span className="block font-body text-body-md text-on-surface-muted truncate">
                          <span
                            style={{
                              color: team?.name.toUpperCase().includes('ACE')
                                ? '#A855F7'
                                : team?.name.toUpperCase().includes('INTREPID')
                                  ? '#EF4444'
                                  : p.soldTo === 'alpha'
                                    ? '#2E7CF6'
                                    : '#F05A28',
                            }}
                          >
                            {team?.name}
                          </span>{' '}
                          • {getPurchaseMethodLabel(p.soldMethod)}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block font-mono text-mono-md text-gold font-bold tabular-nums">
                        {formatINR(p.soldPrice ?? 0)}
                      </span>
                      <span className="block font-mono text-[11px] text-on-surface-muted tabular-nums">
                        Base {formatINR(p.basePrice)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
