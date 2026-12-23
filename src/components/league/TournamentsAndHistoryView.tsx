import { Eye, Layers, Trophy } from 'lucide-react';
import {
  formatCroresShort,
  formatTournamentDate,
  getCanonicalTournamentComputed,
} from '../../engine/leagueAnalytics';
import type { LeagueSnapshot } from '../../types/league';
import { SectionHeader, StatusNotice, StatusPill } from '../ui/BroadcastPrimitives';

interface TournamentsAndHistoryViewProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  onSelectTournament: (id: string) => void;
  onNavigateToSection: (route: string) => void;
}

function formatUpcomingSummary(snapshot: LeagueSnapshot, tournamentId: string): {
  text: string;
  isLiveAuction: boolean;
} {
  const tts = snapshot.tournamentTeams.filter((tt) => tt.tournamentId === tournamentId);
  const allCaps = tts.length >= 2 && tts.every((tt) => Boolean(tt.captainPlayerId));
  const capSummary = allCaps
    ? tts
        .map((tt) => {
          const tm = snapshot.teams.find((t) => t.id === tt.teamId)?.shortName ?? tt.teamId;
          const cap = snapshot.players.find((p) => p.id === tt.captainPlayerId)?.name ?? 'TBD';
          return `${tm}: ${cap}`;
        })
        .join(' & ')
    : 'TO BE SELECTED';
  const aucStatus =
    snapshot.auctions.find((a) => a.tournamentId === tournamentId)?.status ?? 'PENDING';
  const isLiveAuction = aucStatus === 'LIVE';
  const isCompletedAuction = aucStatus === 'COMPLETED';
  const auctionText = isCompletedAuction
    ? 'COMPLETED (8/8 SOLD)'
    : isLiveAuction
    ? 'LIVE / UNLOCKED'
    : 'NOT STARTED';
  const rosterStatus = isCompletedAuction
    ? 'COMPLETE (4/4 + Captains)'
    : allCaps
    ? '2 Captains (4 Draft Slots/Team)'
    : 'EMPTY';
  return {
    text: `Competition: NOT STARTED • Auction: ${auctionText} • Captains: ${capSummary} • Rosters: ${rosterStatus}`,
    isLiveAuction: isLiveAuction || isCompletedAuction,
  };
}

export function TournamentsAndHistoryView({
  snapshot,
  selectedTournamentId,
  onSelectTournament,
  onNavigateToSection,
}: TournamentsAndHistoryViewProps) {
  const selectedTour =
    snapshot.tournaments.find((t) => t.id === selectedTournamentId) ?? snapshot.tournaments[0];
  const selectedComputed = selectedTour
    ? getCanonicalTournamentComputed(snapshot, selectedTour.id)
    : null;

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="MULTI-SEASON ARCHIVE & ACTIVE SEASONS"
        title="TOURNAMENTS & CHAMPIONSHIP REGISTRY"
        subtitle="Compare seasons side-by-side and switch active tournament context without mixing historical rosters or auction totals."
      />

      {snapshot.tournaments.length === 0 ? (
        <StatusNotice
          variant="empty"
          title="No Tournaments Registered"
          description="Create a tournament season from the League Admin Workspace."
        />
      ) : (
        <>
          {/* Mobile Season Cards */}
          <div className="space-y-3 md:hidden">
            {snapshot.tournaments.map((tour) => {
              const comp = getCanonicalTournamentComputed(snapshot, tour.id);
              const champion = tour.championTeamId
                ? snapshot.teams.find((t) => t.id === tour.championTeamId)
                : null;
              const isSelected = tour.id === selectedTournamentId;
              return (
                <div
                  key={tour.id}
                  className={`broadcast-panel p-4 ${isSelected ? 'border-primary' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold uppercase text-on-surface">
                      {tour.season}
                    </span>
                    <StatusPill status={tour.status} />
                  </div>
                  <div className="mt-1 font-headline text-xl font-bold uppercase text-on-surface">
                    {tour.name}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-on-surface-muted tabular-nums">
                    Starts {formatTournamentDate(tour.startDate)} • {tour.format}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-on-surface-muted tabular-nums">
                    {tour.status === 'UPCOMING'
                      ? formatUpcomingSummary(snapshot, tour.id).text
                      : `${comp.seriesScore.completedMatches}/${tour.totalMatches} Matches • ${comp.seriesScore.totalEliminations} Elims • Spend ${formatCroresShort(comp.financialSummary.totalSpentInr)}`}
                  </div>
                  {champion && (
                    <div className="mt-1 font-mono text-xs text-gold">
                      Champion: {champion.name}
                    </div>
                  )}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTournament(tour.id);
                        onNavigateToSection('home');
                      }}
                      className="rounded-sm border border-outline-strong bg-surface-secondary px-3 py-1 font-mono text-[10px] font-bold uppercase text-on-surface"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTournament(tour.id);
                        onNavigateToSection('auctions');
                      }}
                      className="rounded-sm border border-outline bg-surface px-3 py-1 font-mono text-[10px] font-bold uppercase text-on-surface-muted"
                    >
                      Rosters
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Multi-Season Registry Table (Replaces repetitive card grid!) */}
          <div className="hidden broadcast-table-wrap md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-outline bg-surface-secondary text-[10px] uppercase text-on-surface-muted">
                    <th className="px-4 py-2.5">Season</th>
                    <th className="px-3 py-2.5">Tournament Title &amp; Schedule</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="px-2 py-2.5 text-right">Matches</th>
                    <th className="px-2 py-2.5 text-right">Elims</th>
                    <th className="px-2 py-2.5 text-right">Auction Spend</th>
                    <th className="px-3 py-2.5">Champion / Leader</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.tournaments.map((tour) => {
                    const isSelected = tour.id === selectedTournamentId;
                    const comp = getCanonicalTournamentComputed(snapshot, tour.id);
                    const champion = tour.championTeamId
                      ? snapshot.teams.find((t) => t.id === tour.championTeamId)
                      : null;

                    return (
                      <tr
                        key={tour.id}
                        className={`border-b border-outline/60 last:border-none ${
                          isSelected ? 'bg-surface-elevated/45' : 'hover:bg-surface-elevated/30'
                        }`}
                      >
                        <td className="px-4 py-3 font-bold text-on-surface">
                          <div>{tour.season}</div>
                          {isSelected && <StatusPill status="VIEWING" tone="accent" />}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-sans text-sm font-bold text-on-surface">
                            {tour.name}
                          </div>
                          <div className="text-[10px] text-on-surface-muted">
                            Start: {formatTournamentDate(tour.startDate)} • End: {formatTournamentDate(tour.endDate)} • {tour.format}
                          </div>
                          {tour.status === 'UPCOMING' && (() => {
                            const summary = formatUpcomingSummary(snapshot, tour.id);
                            return (
                              <div
                                className={`mt-0.5 text-[10px] font-bold ${
                                  summary.isLiveAuction ? 'text-emerald-300' : 'text-amber-300'
                                }`}
                              >
                                {summary.text}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-2 py-3">
                          <StatusPill
                            status={tour.status}
                            tone={
                              tour.status === 'LIVE'
                                ? 'success'
                                : tour.status === 'COMPLETED'
                                  ? 'gold'
                                  : tour.status === 'ARCHIVED'
                                    ? 'neutral'
                                    : 'warning'
                            }
                          />
                        </td>
                        <td className="px-2 py-3 text-right font-bold text-on-surface">
                          {comp.seriesScore.completedMatches}/{tour.totalMatches}
                        </td>
                        <td className="px-2 py-3 text-right text-on-surface">
                          {comp.seriesScore.totalEliminations}
                        </td>
                        <td className="px-2 py-3 text-right font-bold text-gold">
                          {formatCroresShort(comp.financialSummary.totalSpentInr)}
                        </td>
                        <td className="px-3 py-3">
                          {champion ? (
                            <span className="inline-flex items-center gap-1 font-bold text-gold">
                              <Trophy className="h-3.5 w-3.5" /> {champion.name}
                            </span>
                          ) : (
                            <span className="text-on-surface-muted">
                              {comp.seriesScore.teamAWins} – {comp.seriesScore.teamBWins} Series
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectTournament(tour.id);
                                onNavigateToSection('home');
                              }}
                              className="inline-flex items-center gap-1 rounded-sm border border-outline-strong bg-surface-secondary px-2.5 py-1 text-[10px] font-bold uppercase text-on-surface hover:border-primary"
                            >
                              <Eye className="h-3 w-3" /> Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectTournament(tour.id);
                                onNavigateToSection('auctions');
                              }}
                              className="inline-flex items-center gap-1 rounded-sm border border-outline bg-surface px-2.5 py-1 text-[10px] font-bold uppercase text-on-surface-muted hover:text-on-surface"
                            >
                              <Layers className="h-3 w-3" /> Rosters
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Active Season Captains & Franchise Record Strip */}
          {selectedTour && selectedComputed && (
            <div className="broadcast-panel p-4">
              <div className="mb-3 flex items-center justify-between border-b border-outline pb-2">
                <span className="font-headline text-lg font-bold uppercase text-on-surface">
                  {selectedTour.season} Franchise Assignments &amp; Captained Records
                </span>
                <span className="font-mono text-[10px] uppercase text-on-surface-muted">
                  Overall MVP:{' '}
                  <strong className="text-gold">
                    {selectedTour.overallMvpPlayerId
                      ? snapshot.players.find((p) => p.id === selectedTour.overallMvpPlayerId)?.name ?? 'Declared'
                      : 'Pending Declaration'}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {selectedComputed.teams.map((tv) => (
                  <div
                    key={tv.tournamentTeam.id}
                    className="broadcast-subpanel flex items-center justify-between px-4 py-3 font-mono text-xs tabular-nums"
                    style={{ borderLeftWidth: '3px', borderLeftColor: tv.team.accentHex }}
                  >
                    <div>
                      <div
                        className="font-headline text-xl font-bold uppercase"
                        style={{ color: tv.team.accentHex }}
                      >
                        {tv.team.name}
                      </div>
                      <div className="text-[11px] text-on-surface-muted">
                        Captain:{' '}
                        <strong className="text-on-surface">
                          {tv.captain?.name ??
                            (selectedTour.status === 'UPCOMING' ? 'TO BE SELECTED' : 'TBD')}
                        </strong>{' '}
                        • Spent {formatCroresShort(tv.totalSpentInr)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-on-surface">
                        {tv.wins}W – {tv.losses}L
                      </div>
                      <div className="text-[10px] text-on-surface-muted">
                        {tv.totalEliminations ?? 0} Elims • {tv.mvpCount} MVP
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
