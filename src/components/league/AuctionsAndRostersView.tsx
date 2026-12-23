import { useMemo } from 'react';
import { Award, Crown, Gavel, Lock, Shield } from 'lucide-react';
import {
  formatCroresShort,
  formatTournamentDate,
  getCanonicalTournamentComputed,
} from '../../engine/leagueAnalytics';
import { computeFinancialSnapshot } from '../../engine/auctionEngine';
import { AuctionAnalytics } from '../AuctionAnalytics';
import type { AuctionState } from '../../types/auction';
import type { LeagueSnapshot } from '../../types/league';
import { ResilientImage } from '../ResilientImage';
import { Season2AuctionLobby } from './Season2AuctionLobby';
import { SectionHeader, StatusNotice, StatusPill } from '../ui/BroadcastPrimitives';

interface AuctionsAndRostersViewProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  liveAuctionState?: AuctionState | null;
  onSelectPlayer: (playerId: string) => void;
  onSelectTeam?: (teamId: string) => void;
  onOpenInteractiveArena: () => void;
  onOpenResults?: () => void;
}

export function AuctionsAndRostersView({
  snapshot,
  selectedTournamentId,
  liveAuctionState,
  onSelectPlayer,
  onSelectTeam,
  onOpenInteractiveArena,
  onOpenResults,
}: AuctionsAndRostersViewProps) {
  const tour = snapshot.tournaments.find((t) => t.id === selectedTournamentId);
  const auctions = snapshot.auctions.filter((a) => a.tournamentId === selectedTournamentId);
  const lots = snapshot.auctionLots.filter((l) => l.tournamentId === selectedTournamentId);
  const rosters = snapshot.rosters.filter((r) => r.tournamentId === selectedTournamentId);

  const canonical = useMemo(
    () => getCanonicalTournamentComputed(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );
  const { financialSummary, teams: teamAnalytics } = canonical;

  const isAuctionCompleted =
    tour?.status === 'COMPLETED' ||
    (auctions.length > 0 && auctions.every((a) => a.status === 'COMPLETED')) ||
    (lots.length > 0 && lots.every((l) => l.status === 'SOLD'));

  const soldLotsSorted = useMemo(
    () =>
      [...lots]
        .filter((l) => l.status === 'SOLD' && l.purchasePriceInr !== null)
        .sort((a, b) => (b.purchasePriceInr ?? 0) - (a.purchasePriceInr ?? 0)),
    [lots]
  );
  const highestLot = soldLotsSorted[0] ?? null;
  const lowestLot = soldLotsSorted[soldLotsSorted.length - 1] ?? null;

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow={`AUCTION TRANSACTIONS & OFFICIAL ROSTERS • ${tour?.season ?? ''}`}
        title={isAuctionCompleted ? 'OFFICIAL AUCTION RESULTS & SQUADS' : 'DRAFT ROOM & OFFICIAL SQUAD SHEETS'}
        subtitle={
          isAuctionCompleted
            ? 'Finalized read-only auction transactions, team purses, player tiers, and official squad rosters.'
            : 'Immutable season auction records connected directly to franchise budgets and active squad assignments.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isAuctionCompleted && onOpenResults && (
              <button
                type="button"
                onClick={onOpenResults}
                className="inline-flex items-center gap-2 rounded-sm border border-gold/60 bg-gold-container px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider text-on-gold-container transition-opacity hover:opacity-90"
              >
                <Award className="h-3.5 w-3.5" /> Official Results Page
              </button>
            )}
            <button
              type="button"
              onClick={onOpenInteractiveArena}
              className="inline-flex items-center gap-2 rounded-sm border border-primary/50 bg-primary px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90"
            >
              <Gavel className="h-3.5 w-3.5" />{' '}
              {isAuctionCompleted ? 'Inspect Auction Archive' : 'Open Live Auction Arena & Wheel'}
            </button>
          </div>
        }
      />

      {/* Unified League Purse Summary Bar (Matches Analytics & Profiles identically) */}
      {isAuctionCompleted ? (
        <StatusNotice
          variant="info"
          compact
          title={`${tour?.name ?? 'Tournament'} — AUCTION FINALIZED & LOCKED (READ-ONLY • ${financialSummary.soldCount}/${financialSummary.totalLots || financialSummary.soldCount} SOLD)`}
          description={`Total Spending: ${formatCroresShort(financialSummary.totalSpentInr)} • Remaining Purse: ${formatCroresShort(financialSummary.remainingPoolInr)} • ${tour?.status === 'UPCOMING' ? `Competition starts ${formatTournamentDate(tour.startDate)} • ` : ''}Finalized transactions are locked against edits.`}
        />
      ) : tour?.status === 'UPCOMING' ? (
        <StatusNotice
          variant="info"
          compact
          title={`${tour.name} — Auction: READY / IN PROGRESS (${formatTournamentDate(tour.startDate)} • ${tour.format})`}
          description="Official squads and financial summaries update automatically from SQLite as bids and sales complete."
        />
      ) : null}

      {!isAuctionCompleted ? (
        <Season2AuctionLobby
          snapshot={snapshot}
          selectedTournamentId={selectedTournamentId}
          liveAuctionState={liveAuctionState}
          onSelectPlayerModal={onSelectPlayer}
          onSelectTeam={onSelectTeam}
          onOpenInteractiveArena={onOpenInteractiveArena}
        />
      ) : (
        <>
          <div className="broadcast-panel grid grid-cols-2 gap-3 p-4 font-mono text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <div className="text-[10px] uppercase text-on-surface-muted">COMBINED POOL</div>
          <div className="mt-0.5 text-lg font-bold text-on-surface">
            {formatCroresShort(financialSummary.startingPoolInr)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-on-surface-muted">TOTAL SPENT</div>
          <div className="mt-0.5 text-lg font-bold text-primary">
            {formatCroresShort(financialSummary.totalSpentInr)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-on-surface-muted">PURSE REMAINING</div>
          <div className="mt-0.5 text-lg font-bold text-emerald-300">
            {formatCroresShort(financialSummary.remainingPoolInr)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-on-surface-muted">PLAYERS DRAFTED</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-lg font-bold text-on-surface">
            <span>{financialSummary.soldCount} / {financialSummary.totalLots || financialSummary.soldCount}</span>
            <Lock className="h-3.5 w-3.5 text-gold" />
          </div>
        </div>
        {highestLot && (
          <div>
            <div className="text-[10px] uppercase text-on-surface-muted">HIGHEST PURCHASE</div>
            <div className="mt-0.5 text-sm font-bold text-gold truncate">
              {snapshot.players.find((p) => p.id === highestLot.playerId)?.name ?? highestLot.playerId}
            </div>
            <div className="font-bold text-on-surface">
              {formatCroresShort(highestLot.purchasePriceInr ?? 0)}
            </div>
          </div>
        )}
        {lowestLot && (
          <div>
            <div className="text-[10px] uppercase text-on-surface-muted">LOWEST PURCHASE</div>
            <div className="mt-0.5 text-sm font-bold text-on-surface truncate">
              {snapshot.players.find((p) => p.id === lowestLot.playerId)?.name ?? lowestLot.playerId}
            </div>
            <div className="font-bold text-on-surface-muted">
              {formatCroresShort(lowestLot.purchasePriceInr ?? 0)}
            </div>
          </div>
        )}
      </div>

      {liveAuctionState &&
        liveAuctionState.players.length > 0 &&
        computeFinancialSnapshot(liveAuctionState).combinedSpending === financialSummary.totalSpentInr && (
          <AuctionAnalytics state={liveAuctionState} />
        )}

      {/* Auto-Generated Team Rosters */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {teamAnalytics.map((tv) => {
          const team = tv.team;
          const tt = tv.tournamentTeam;
          const teamRoster = rosters.filter((r) => r.tournamentTeamId === tt.id);
          const captainRow = teamRoster.find((r) => r.role === 'CAPTAIN');
          const draftedRows = teamRoster.filter((r) => r.role === 'DRAFTED');
          const captainPlayer = snapshot.players.find(
            (p) => p.id === (captainRow?.playerId ?? tt.captainPlayerId)
          );

          return (
            <div
              key={tt.id}
              className="broadcast-panel overflow-hidden"
              style={{ borderTopWidth: '2px', borderTopColor: team.accentHex }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline bg-surface-secondary px-4 py-3">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted">
                    OFFICIAL SQUAD ({draftedRows.length}/{tour?.maxDraftedPerTeam ?? 4} DRAFTED + CAPTAIN)
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectTeam?.(team.id)}
                      className="font-headline text-2xl font-bold uppercase hover:underline"
                      style={{ color: team.accentHex }}
                    >
                      {team.name}
                    </button>
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums">
                  <div className="text-on-surface">
                    Spent: <strong>{formatCroresShort(tv.totalSpentInr)}</strong> /{' '}
                    {formatCroresShort(tv.auctionBudgetInr)}
                  </div>
                  <div className="text-emerald-300">
                    Remaining Purse: <strong>{formatCroresShort(tv.remainingBudgetInr)}</strong>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-outline/60">
                {captainPlayer && (
                  <button
                    type="button"
                    onClick={() => onSelectPlayer(captainPlayer.id)}
                    className="flex w-full items-center justify-between bg-gold-container/20 px-4 py-2.5 text-left transition-colors hover:bg-gold-container/35"
                  >
                    <div className="flex items-center gap-3">
                      <ResilientImage
                        src={captainPlayer.avatar}
                        alt={captainPlayer.name}
                        className="h-9 w-9 rounded-sm border border-gold/50 object-cover object-top"
                      />
                      <div>
                        <div className="flex items-center gap-1.5 font-sans text-sm font-bold text-on-surface">
                          <Crown className="h-3.5 w-3.5 text-gold" /> {captainPlayer.name}
                        </div>
                        <div className="font-mono text-[10px] text-on-surface-muted">
                          {captainPlayer.ign} • DESIGNATED CAPTAIN
                        </div>
                      </div>
                    </div>
                    <StatusPill status="CAPTAIN" tone="gold" />
                  </button>
                )}

                {draftedRows.map((row) => {
                  const p = snapshot.players.find((x) => x.id === row.playerId);
                  if (!p) return null;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => onSelectPlayer(p.id)}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-surface-elevated/40"
                    >
                      <div className="flex items-center gap-3">
                        <ResilientImage
                          src={p.avatar}
                          alt={p.name}
                          className="h-9 w-9 rounded-sm border border-outline-strong object-cover object-top"
                        />
                        <div>
                          <div className="font-sans text-sm font-bold text-on-surface">
                            {p.name}
                          </div>
                          <div className="font-mono text-[10px] text-on-surface-muted">
                            {p.ign}
                          </div>
                        </div>
                      </div>

                      <div className="text-right font-mono text-xs tabular-nums">
                        <div className="font-bold text-on-surface">
                          Paid: {formatCroresShort(row.purchasePriceInr)}
                        </div>
                        <div className="text-[10px] text-on-surface-muted">
                          Base: {formatCroresShort(row.auctionBasePriceInr)} • Market:{' '}
                          <span className="text-gold">{formatCroresShort(p.currentBasePriceInr)}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}

                {draftedRows.length === 0 && !captainPlayer && (
                  <div className="p-4">
                    <StatusNotice
                      variant="empty"
                      compact
                      title={tour?.status === 'UPCOMING' ? 'Captain & Roster Pending' : 'No Players Assigned'}
                      description={
                        tour?.status === 'UPCOMING'
                          ? 'Active roster is empty and captain is TO BE SELECTED. Season 2 auction has not started yet.'
                          : 'No active drafted players or captain assigned to this squad.'
                      }
                    />
                  </div>
                )}
                {draftedRows.length === 0 && captainPlayer && (
                  <div className="p-4">
                    <StatusNotice
                      variant="empty"
                      compact
                      title="No Drafted Players Yet"
                      description="Launch Live Auction Arena to run captain bidding and populate this roster."
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Auction Session Transaction Ledger */}
      <div className="broadcast-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-3">
          <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
            Auction Transaction History (
            {auctions.map((a) => a.name).join(', ') || 'Pending Session'})
          </h3>
          <span className="font-mono text-[11px] font-bold tabular-nums text-on-surface-muted">
            {lots.filter((l) => l.status === 'SOLD').length} SOLD •{' '}
            {lots.filter((l) => l.status === 'AVAILABLE').length} AVAILABLE
          </span>
        </div>

        {lots.length > 0 ? (
          <>
            <div className="grid grid-cols-1 gap-2.5 p-3 md:hidden">
              {lots.map((lot) => {
                const p = snapshot.players.find((x) => x.id === lot.playerId);
                const team = snapshot.teams.find((t) => t.id === lot.winningTeamId);
                const cap = snapshot.players.find((x) => x.id === lot.purchasedByCaptainId);
                return (
                  <button
                    key={lot.id}
                    type="button"
                    onClick={() => p && onSelectPlayer(p.id)}
                    className="broadcast-subpanel p-3 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-sans text-sm font-bold text-on-surface">
                          {p?.name ?? lot.playerId}
                        </div>
                        <div className="font-mono text-[10px] text-on-surface-muted">{p?.ign}</div>
                      </div>
                      <StatusPill status={lot.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-2 font-mono text-[11px] tabular-nums">
                      <span style={{ color: team?.accentHex || '#8E95A5' }}>
                        {team?.name ?? 'Unassigned'} {cap ? `(C: ${cap.name})` : ''}
                      </span>
                      <span className="font-bold text-on-surface">
                        {lot.purchasePriceInr !== null
                          ? formatCroresShort(lot.purchasePriceInr)
                          : formatCroresShort(lot.basePriceInr)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                    <th className="px-3 py-2.5">Player</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="px-2 py-2.5">Winning Team</th>
                    <th className="px-2 py-2.5">Purchased By</th>
                    <th className="px-2 py-2.5 text-right">Auction Base</th>
                    <th className="px-2 py-2.5 text-right">Purchase Price</th>
                    <th className="px-3 py-2.5">Notes / Method</th>
                  </tr>
                </thead>
                <tbody>
                  {lots.map((lot) => {
                    const p = snapshot.players.find((x) => x.id === lot.playerId);
                    const team = snapshot.teams.find((t) => t.id === lot.winningTeamId);
                    const cap = snapshot.players.find((x) => x.id === lot.purchasedByCaptainId);
                    return (
                      <tr
                        key={lot.id}
                        onClick={() => p && onSelectPlayer(p.id)}
                        className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/50"
                      >
                        <td className="px-3 py-2 font-sans font-bold text-on-surface">
                          {p?.name ?? lot.playerId}{' '}
                          <span className="font-mono text-[10px] font-normal text-on-surface-muted">
                            ({p?.ign})
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          <StatusPill status={lot.status} />
                        </td>
                        <td
                          className="px-2 py-2 font-bold"
                          style={{ color: team?.accentHex || '#8E95A5' }}
                        >
                          {team?.name ?? '—'}
                        </td>
                        <td className="px-2 py-2 text-on-surface-muted">
                          {cap ? (
                            <span className="inline-flex items-center gap-1">
                              <Shield className="h-3 w-3 text-gold" /> {cap.name}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2 py-2 text-right text-on-surface-muted">
                          {formatCroresShort(lot.basePriceInr)}
                        </td>
                        <td className="px-2 py-2 text-right font-bold text-on-surface">
                          {lot.purchasePriceInr !== null
                            ? formatCroresShort(lot.purchasePriceInr)
                            : '—'}
                        </td>
                        <td className="px-3 py-2 font-body text-xs text-on-surface-muted">
                          {lot.notes || lot.method || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="p-4">
            <StatusNotice
              variant="empty"
              compact
              title="No Auction Lots Registered"
              description="This tournament season has no auction lots configured yet."
            />
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
