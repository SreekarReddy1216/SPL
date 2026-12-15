import { Archive, Calendar, Eye, Layers, Trophy } from 'lucide-react';
import type { LeagueSnapshot } from '../../types/league';
import { SectionHeader, StatusNotice, StatusPill } from '../ui/BroadcastPrimitives';

interface TournamentsAndHistoryViewProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  onSelectTournament: (id: string) => void;
  onNavigateToSection: (route: string) => void;
}

export function TournamentsAndHistoryView({
  snapshot,
  selectedTournamentId,
  onSelectTournament,
  onNavigateToSection,
}: TournamentsAndHistoryViewProps) {
  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="MULTI-SEASON ARCHIVE & ACTIVE SEASONS"
        title="TOURNAMENTS & CHAMPIONSHIP HISTORY"
        subtitle="Inspect historical auctions, captaincy assignments, and match results across every season without altering archival data."
      />

      {snapshot.tournaments.length === 0 ? (
        <StatusNotice
          variant="empty"
          title="No Tournaments Registered"
          description="Create a tournament season from the League Admin Workspace."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {snapshot.tournaments.map((tour) => {
            const isSelected = tour.id === selectedTournamentId;
            const teamsInTour = snapshot.tournamentTeams.filter(
              (tt) => tt.tournamentId === tour.id
            );
            const matchesInTour = snapshot.matches.filter((m) => m.tournamentId === tour.id);
            const completedCount = matchesInTour.filter((m) => m.status === 'COMPLETED').length;
            const champion = tour.championTeamId
              ? snapshot.teams.find((t) => t.id === tour.championTeamId)
              : null;

            return (
              <div
                key={tour.id}
                className={`broadcast-panel p-5 transition-colors ${
                  isSelected ? 'border-primary' : 'hover:border-outline-strong'
                }`}
                style={{
                  borderTopWidth: '2px',
                  borderTopColor: isSelected ? '#F05A28' : '#262A35',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-sm border border-outline-strong bg-surface px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-on-surface">
                        {tour.season}
                      </span>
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
                      {isSelected && <StatusPill status="ACTIVE VIEW" tone="accent" />}
                    </div>
                    <h3 className="mt-2 font-headline text-2xl font-bold uppercase text-on-surface">
                      {tour.name}
                    </h3>
                    <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-on-surface-muted">
                      <Calendar className="h-3 w-3" /> {tour.startDate} – {tour.endDate} •{' '}
                      {tour.game} • {tour.format}
                    </p>
                  </div>

                  {champion && (
                    <div className="rounded-sm border border-gold/40 bg-gold-container/50 px-3 py-1.5 text-right">
                      <div className="font-mono text-[9px] uppercase text-gold">CHAMPION</div>
                      <div className="flex items-center gap-1 font-headline text-base font-bold uppercase text-on-surface">
                        <Trophy className="h-3.5 w-3.5 text-gold" /> {champion.name}
                      </div>
                    </div>
                  )}
                </div>

                {/* Team Wins & Captains Snapshot */}
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {teamsInTour.map((tt) => {
                    const team = snapshot.teams.find((t) => t.id === tt.teamId);
                    const cap = snapshot.players.find((p) => p.id === tt.captainPlayerId);
                    const wins = matchesInTour.filter(
                      (m) => m.status === 'COMPLETED' && m.winnerTeamId === tt.teamId
                    ).length;

                    return (
                      <div
                        key={tt.id}
                        className="broadcast-subpanel flex items-center justify-between px-3 py-2"
                        style={{ borderLeftWidth: '2px', borderLeftColor: team?.accentHex || '#262A35' }}
                      >
                        <div>
                          <div
                            className="font-headline text-base font-bold uppercase"
                            style={{ color: team?.accentHex || '#F4F5F7' }}
                          >
                            {team?.name ?? tt.teamId}
                          </div>
                          <div className="font-mono text-[10px] text-on-surface-muted">
                            Captain: <span className="text-on-surface">{cap?.name ?? 'TBD'}</span>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-lg font-bold text-on-surface">{wins}W</div>
                          <div className="text-[9px] text-on-surface-muted">MATCHES</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-3">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-on-surface-muted">
                    {tour.status === 'ARCHIVED' && <Archive className="h-3 w-3" />}
                    {completedCount} / {tour.totalMatches} Matches Completed
                  </span>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTournament(tour.id);
                        onNavigateToSection('home');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-outline-strong bg-surface-elevated px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-on-surface transition-colors hover:border-primary"
                    >
                      <Eye className="h-3.5 w-3.5" /> Inspect Season
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTournament(tour.id);
                        onNavigateToSection('auctions');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-outline bg-surface px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-on-surface-muted transition-colors hover:border-outline-strong hover:text-on-surface"
                    >
                      <Layers className="h-3.5 w-3.5" /> Auction &amp; Rosters
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
