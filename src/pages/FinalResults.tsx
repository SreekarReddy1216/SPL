import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { formatINR, getTierName } from '../config/tournamentConfig';
import {
  buildResultsCSV,
  computeFinancialSnapshot,
  getPurchaseMethodLabel,
  getSlotsPerTeam,
} from '../engine/auctionEngine';
import { AuctionAnalytics } from '../components/AuctionAnalytics';
import { CelebrationBurst } from '../components/CelebrationBurst';
import { ResilientImage } from '../components/ResilientImage';
import type { AuctionState, Player, TeamId } from '../types/auction';

interface FinalResultsProps {
  state: AuctionState;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function FinalResults({ state, onNotify }: FinalResultsProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [exportText, setExportText] = useState('');
  const [copied, setCopied] = useState(false);

  const fin = computeFinancialSnapshot(state);
  const slotsPerTeam = getSlotsPerTeam(state);
  const soldPlayers = state.players.filter((p) => p.status === 'SOLD');
  const normalCount = soldPlayers.filter((p) => p.soldMethod === 'NORMAL_SOLD').length;
  const forceCount = soldPlayers.filter((p) => p.soldMethod === 'FORCE_BUY_COIN_FLIP').length;
  const auto2xCount = soldPlayers.filter(
    (p) => p.soldMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
  ).length;
  const autoBaseCount = soldPlayers.filter((p) => p.soldMethod === 'AUTO_SOLD_BASE_PRICE').length;

  const topPlayer =
    soldPlayers.length > 0
      ? soldPlayers.reduce((a, b) => ((b.soldPrice ?? 0) > (a.soldPrice ?? 0) ? b : a), soldPlayers[0])
      : null;

  const lowestPlayer =
    soldPlayers.length > 0
      ? soldPlayers.reduce((a, b) => ((b.soldPrice ?? 0) < (a.soldPrice ?? 0) ? b : a), soldPlayers[0])
      : null;

  const handleDownloadCSV = () => {
    const csv = buildResultsCSV(state);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeTitle = state.tournamentTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${safeTitle || 'auction'}-results.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('success', 'CSV results exported successfully.');
  };

  const handleOpenExport = () => {
    const lines = [
      `${state.tournamentTitle} — FINAL AUCTION RESULTS`,
      `Status: ${state.status} | Combined Spent: ${formatINR(fin.combinedSpending)} | Remaining Budget: ${formatINR(fin.leagueRemainingBudget)}`,
      `Normal Sold: ${normalCount} | Force Sold (Coin Flip 2×): ${forceCount} | Auto Sold (1× Base): ${autoBaseCount}${auto2xCount > 0 ? ` | Only-Eligible (2×): ${auto2xCount}` : ''}`,
      '',
      `${state.teams.alpha.name} (Captain: ${state.teams.alpha.captain})`,
      `Spent: ${formatINR(fin.alphaSpent)} | Remaining: ${formatINR(fin.alphaPurse)}`,
      ...state.teams.alpha.players.map((id) => {
        const p = state.players.find((pl) => pl.id === id);
        return p
          ? `- ${p.name} (${getTierName(p.tier)}): ${formatINR(p.soldPrice ?? 0)} [${getPurchaseMethodLabel(p.soldMethod)}]`
          : '';
      }),
      '',
      `${state.teams.bravo.name} (Captain: ${state.teams.bravo.captain})`,
      `Spent: ${formatINR(fin.bravoSpent)} | Remaining: ${formatINR(fin.bravoPurse)}`,
      ...state.teams.bravo.players.map((id) => {
        const p = state.players.find((pl) => pl.id === id);
        return p
          ? `- ${p.name} (${getTierName(p.tier)}): ${formatINR(p.soldPrice ?? 0)} [${getPurchaseMethodLabel(p.soldMethod)}]`
          : '';
      }),
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

    setExportText(lines.join('\n'));
    setCopied(false);
    setExportOpen(true);
  };

  const handleCopyExport = () => {
    try {
      void navigator.clipboard.writeText(exportText);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
  };

  const renderTeamSummary = (key: TeamId) => {
    const team = state.teams[key];
    const isAlpha = key === 'alpha';
    const spent = isAlpha ? fin.alphaSpent : fin.bravoSpent;
    const purse = isAlpha ? fin.alphaPurse : fin.bravoPurse;

    const drafted = team.players
      .map((id) => state.players.find((p) => p.id === id))
      .filter((p): p is Player => Boolean(p));

    const t1 = drafted.filter((p) => p.tier === 1).length;
    const t2 = drafted.filter((p) => p.tier === 2).length;
    const t3 = drafted.filter((p) => p.tier === 3).length;

    return (
      <motion.article
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: isAlpha ? 0.14 : 0.2, ease: [0.16, 1, 0.3, 1] }}
        className={`bg-surface-card border-2 ${
          isAlpha ? 'border-team-alpha' : 'border-team-bravo'
        } rounded-sm p-gutter-lg flex flex-col gap-gutter-md`}
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <ResilientImage
              src={team.captainAvatar}
              alt={team.captain}
              fallbackLabel={team.captain}
              className={`w-12 h-12 rounded-sm object-cover border ${
                isAlpha ? 'border-team-alpha' : 'border-team-bravo'
              } shrink-0`}
            />
            <div>
              <h2 className="font-headline text-headline-lg uppercase text-on-surface">{team.name}</h2>
              <p className="font-body text-body-md text-on-surface-muted">
                Captain: <span className="text-on-surface font-semibold">{team.captain}</span>
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted">
              Spent / Remaining
            </span>
            <span className="font-mono text-mono-md text-on-surface tabular-nums">
              {formatINR(spent)} / {formatINR(purse)}
            </span>
          </div>
        </div>
        <div
          className={`font-label text-label-sm uppercase ${
            isAlpha ? 'text-on-team-alpha-container' : 'text-team-bravo'
          }`}
        >
          {drafted.length}/{slotsPerTeam} Drafted ({drafted.length + 1} Total Squad) • {t1} Elite • {t2} Pro • {t3} Undergods
        </div>
        <ul className="flex flex-col gap-gutter-xs">
          {drafted.length === 0 ? (
            <li className="text-on-surface-muted font-body text-body-md">No players drafted yet.</li>
          ) : (
            drafted.map((p, idx) => {
              const isForce2x =
                p.soldMethod === 'FORCE_BUY_COIN_FLIP' ||
                p.soldMethod === 'AUTO_ASSIGNED_ONLY_ELIGIBLE';
              const isAuto1x = p.soldMethod === 'AUTO_SOLD_BASE_PRICE';
              return (
                <motion.li
                  key={p.id}
                  initial={{ opacity: 0, x: isAlpha ? -8 : 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.22, delay: idx * 0.04 }}
                  className="px-gutter-sm py-gutter-sm bg-surface-secondary border border-outline rounded-sm flex items-center justify-between gap-gutter-sm"
                >
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <ResilientImage
                      src={p.avatar}
                      alt={p.name}
                      fallbackLabel={p.name}
                      className="w-10 h-10 rounded-sm object-cover border border-outline-strong shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="block font-headline text-headline-sm uppercase text-on-surface truncate">
                        {p.name}{' '}
                        <span className="text-on-surface-muted font-label text-label-sm">
                          ({getTierName(p.tier)})
                        </span>
                      </span>
                      <span
                        className={`block font-label text-[11px] uppercase ${
                          isForce2x ? 'text-gold' : isAuto1x ? 'text-primary' : 'text-success'
                        }`}
                      >
                        {getPurchaseMethodLabel(p.soldMethod)}
                        {isForce2x ? ` (2× Base ${formatINR(p.basePrice)})` : isAuto1x ? ` (1× Base ${formatINR(p.basePrice)})` : ''}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-mono-md text-on-surface tabular-nums shrink-0">
                    {formatINR(p.soldPrice ?? 0)}
                  </span>
                </motion.li>
              );
            })
          )}
        </ul>
      </motion.article>
    );
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-xl">
      {/* Header */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden bg-surface-secondary border border-gold rounded-sm p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md"
      >
        {state.status === 'COMPLETED' && <CelebrationBurst accentColor="#E5B84B" count={16} />}

        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2 mb-gutter-xs">
            <span className="px-gutter-sm py-gutter-xs bg-gold-container text-on-gold-container border border-gold rounded-sm font-label text-label-sm uppercase tracking-wider inline-block">
              Tournament Draft Summary
            </span>
            {state.status === 'COMPLETED' && (
              <span className="px-gutter-sm py-gutter-xs bg-emerald-500/15 text-emerald-300 border border-emerald-400/50 rounded-sm font-mono text-[10px] font-bold uppercase tracking-wider inline-block">
                FINALIZED • READ-ONLY RECORD
              </span>
            )}
          </div>
          <h1 className="font-headline text-display-xl-mobile md:text-display-xl uppercase text-on-surface leading-none">
            FINAL SQUADS &amp; RESULTS
          </h1>
          <p className="font-body text-body-lg text-on-surface-muted mt-gutter-xs">
            {normalCount} Normal Sold • {forceCount} Coin Flip (2×) • {autoBaseCount} Auto Sold (1× Base) • {soldPlayers.length}/{state.players.length} Total Drafted
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-gutter-sm">
          <motion.button
            type="button"
            whileHover={{ y: -2, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleDownloadCSV}
            className="stage-sheen inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-title-md">download</span>
            <span>Download CSV</span>
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -2, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleOpenExport}
            className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-surface-card border border-outline-strong text-on-surface rounded-sm font-label text-label-lg uppercase tracking-wider hover:border-primary whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-title-md">ios_share</span>
            <span>Summary Text</span>
          </motion.button>
        </div>
      </motion.section>

      {/* Key Auction Stats */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <motion.article
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-surface-card border border-gold rounded-sm p-gutter-md flex items-center gap-gutter-sm"
        >
          {topPlayer && (
            <ResilientImage
              src={topPlayer.avatar}
              alt={topPlayer.name}
              fallbackLabel={topPlayer.name}
              className="w-14 h-16 rounded-sm object-cover border border-gold shrink-0"
            />
          )}
          <div className="min-w-0">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted">
              Highest Purchase
            </span>
            <span className="block font-headline text-headline-md uppercase text-gold truncate">
              {topPlayer && topPlayer.soldTo
                ? `${topPlayer.name} (${state.teams[topPlayer.soldTo].name})`
                : '—'}
            </span>
            <span className="font-mono text-mono-md text-on-surface tabular-nums">
              {topPlayer?.soldPrice ? formatINR(topPlayer.soldPrice) : '₹0'}
            </span>
          </div>
        </motion.article>

        <motion.article
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex items-center gap-gutter-sm"
        >
          {lowestPlayer && (
            <ResilientImage
              src={lowestPlayer.avatar}
              alt={lowestPlayer.name}
              fallbackLabel={lowestPlayer.name}
              className="w-14 h-16 rounded-sm object-cover border border-outline-strong shrink-0"
            />
          )}
          <div className="min-w-0">
            <span className="block font-label text-label-sm uppercase text-on-surface-muted">
              Lowest Purchase
            </span>
            <span className="block font-headline text-headline-md uppercase text-on-surface truncate">
              {lowestPlayer && lowestPlayer.soldTo
                ? `${lowestPlayer.name} (${state.teams[lowestPlayer.soldTo].name})`
                : '—'}
            </span>
            <span className="font-mono text-mono-md text-on-surface tabular-nums">
              {lowestPlayer?.soldPrice ? formatINR(lowestPlayer.soldPrice) : '₹0'}
            </span>
          </div>
        </motion.article>

        <motion.article
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col justify-center gap-1"
        >
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Total League Spending
          </span>
          <span className="font-mono text-mono-lg text-primary tabular-nums">
            {formatINR(fin.combinedSpending)}
          </span>
          <span className="font-body text-body-md text-on-surface-muted">
            Out of {formatINR(fin.combinedStartingBudget)} total
          </span>
        </motion.article>

        <motion.article
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col justify-center gap-1"
        >
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Remaining League Budget
          </span>
          <span className="font-mono text-mono-lg text-success tabular-nums">
            {formatINR(fin.leagueRemainingBudget)}
          </span>
          <span className="font-body text-body-md text-on-surface-muted">
            {formatINR(fin.alphaPurse)} + {formatINR(fin.bravoPurse)}
          </span>
        </motion.article>
      </section>

      {/* Live Auction Analytics & Charts */}
      <AuctionAnalytics state={state} onNotify={onNotify} />

      {/* Final Rosters Side by Side */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
        {renderTeamSummary('alpha')}
        {renderTeamSummary('bravo')}
      </section>

      {/* Full Purchase Transaction Ledger */}
      <section className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
          <h2 className="font-headline text-headline-md uppercase text-on-surface">
            Transparent Transaction Ledger ({state.purchaseHistory.length})
          </h2>
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            NORMAL SOLD • FORCE SOLD — COIN FLIP • AUTO SOLD — BASE PRICE
          </span>
        </div>

        {state.purchaseHistory.length === 0 ? (
          <p className="font-body text-body-md text-on-surface-muted">
            No completed player purchases recorded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            {state.purchaseHistory.map((tx) => {
              const isForce2x =
                tx.method === 'FORCE_BUY_COIN_FLIP' ||
                tx.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE';
              const isAuto1x = tx.method === 'AUTO_SOLD_BASE_PRICE';
              return (
                <div
                  key={tx.id}
                  className="bg-surface-card border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-xs"
                >
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <ResilientImage
                        src={tx.playerAvatar}
                        alt={tx.playerName}
                        fallbackLabel={tx.playerName}
                        className="w-12 h-14 rounded-sm object-cover border border-outline-strong shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-headline text-headline-md uppercase text-on-surface">
                            {tx.playerName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-sm font-label text-[10px] uppercase ${
                              isAuto1x || tx.method === 'AUTO_ASSIGNED_ONLY_ELIGIBLE'
                                ? 'bg-primary-container text-on-primary-container border border-primary'
                                : tx.method === 'FORCE_BUY_COIN_FLIP'
                                  ? 'bg-gold-container text-on-gold-container border border-gold'
                                  : 'bg-success/20 text-success border border-success/50'
                            }`}
                          >
                            {getPurchaseMethodLabel(tx.method)}
                          </span>
                        </div>
                        <span className="block font-body text-body-md text-on-surface-muted">
                          Team:{' '}
                          <strong className={tx.teamId === 'alpha' ? 'text-team-alpha' : 'text-team-bravo'}>
                            {tx.teamName}
                          </strong>{' '}
                          • [{tx.timestamp}]
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block font-mono text-mono-md text-on-surface font-bold tabular-nums">
                        {formatINR(tx.price)}
                      </span>
                      <span className="block font-mono text-[11px] text-on-surface-muted tabular-nums">
                        Purse Left: {formatINR(tx.remainingPurseAfter)}
                      </span>
                    </div>
                  </div>

                  {isForce2x ? (
                    <div className="bg-surface-secondary border border-outline rounded-sm px-2.5 py-1.5 font-mono text-[11px] text-on-surface-muted">
                      Base: {formatINR(tx.basePrice)} → 2× Price: {formatINR(tx.price)} •{' '}
                      {tx.coinFlipResult || getPurchaseMethodLabel(tx.method)} • Reason: {tx.reason}
                    </div>
                  ) : isAuto1x ? (
                    <div className="bg-surface-secondary border border-outline rounded-sm px-2.5 py-1.5 font-mono text-[11px] text-on-surface-muted">
                      Base: {formatINR(tx.basePrice)} → 1× Auto Sold: {formatINR(tx.price)} •{' '}
                      {tx.coinFlipResult || 'Auto-assigned (1× Base Price)'} • {tx.reason}
                    </div>
                  ) : (
                    <div className="bg-surface-secondary border border-outline rounded-sm px-2.5 py-1.5 font-mono text-[11px] text-on-surface-muted">
                      Bid History:{' '}
                      {tx.bidIncrementHistory.length === 0
                        ? formatINR(tx.price)
                        : tx.bidIncrementHistory
                            .map(
                              (b) =>
                                `${b.teamName} ${formatINR(b.amount)}${
                                  b.incrementUsed > 0 ? ` (+${formatINR(b.incrementUsed)})` : ' (Open)'
                                }`
                            )
                            .join(' → ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Complete Event Log */}
      <section className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <h2 className="font-headline text-headline-md uppercase text-on-surface border-b border-outline pb-gutter-sm">
          Complete Auction Activity Log
        </h2>
        <ul className="max-h-64 overflow-y-auto flex flex-col gap-gutter-xs font-body text-body-md text-on-surface-muted">
          {state.eventLog.length === 0 ? (
            <li>No auction events recorded yet.</li>
          ) : (
            state.eventLog.map((ev, i) => (
              <li
                key={`${ev.time}-${i}`}
                className="border-b border-outline pb-gutter-xs flex items-center gap-gutter-xs"
              >
                {ev.playerAvatar && (
                  <ResilientImage
                    src={ev.playerAvatar}
                    alt={ev.playerName || ''}
                    fallbackLabel={ev.playerName || 'SP'}
                    loading="lazy"
                    className="w-6 h-6 rounded-sm object-cover shrink-0 border border-outline-strong"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-mono-sm text-on-surface-muted mr-gutter-xs">
                    [{ev.time}]
                  </span>
                  <span className="text-on-surface/90">{ev.text}</span>
                </div>
              </li>
            ))
          )}
        </ul>
      </section>

      {/* Export Summary Modal */}
      <AnimatePresence>
        {exportOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/80 backdrop-blur-[2px] p-gutter-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-dialog-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="bg-surface-card text-on-surface border border-outline-strong rounded-sm p-gutter-lg max-w-xl w-full shadow-2xl"
            >
              <header className="border-b border-outline pb-gutter-sm mb-gutter-md flex items-center justify-between">
                <h2 id="export-dialog-title" className="font-headline text-headline-md uppercase text-on-surface">
                  Export Results Summary
                </h2>
                <button
                  type="button"
                  onClick={() => setExportOpen(false)}
                  aria-label="Close"
                  className="text-on-surface-muted hover:text-on-surface"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </header>
              <textarea
                readOnly
                rows={12}
                value={exportText}
                aria-label="Exported auction summary"
                className="w-full bg-surface border border-outline-strong rounded-sm p-gutter-md font-mono text-mono-sm text-on-surface mb-gutter-md focus:outline-none"
              />
              <footer className="flex items-center justify-between gap-gutter-sm">
                {copied ? (
                  <span className="font-label text-label-sm uppercase text-success">Copied to clipboard</span>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-gutter-sm ml-auto">
                  <button
                    type="button"
                    onClick={handleDownloadCSV}
                    className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong text-on-surface rounded-sm font-label text-label-lg uppercase"
                  >
                    Download CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyExport}
                    className="px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
                  >
                    Copy Summary
                  </button>
                </div>
              </footer>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
