import { useEffect } from 'react';
import { Crown, Shield, X } from 'lucide-react';
import { formatCroresShort, getCanonicalTournamentComputed } from '../../engine/leagueAnalytics';
import type { LeagueSnapshot } from '../../types/league';
import { ResilientImage } from '../ResilientImage';
import { StatusNotice, StatusPill } from '../ui/BroadcastPrimitives';

interface CentralTeamModalProps {
  snapshot: LeagueSnapshot;
  tournamentId: string;
  teamId: string | null;
  onClose: () => void;
  onSelectPlayer: (playerId: string) => void;
}

export function CentralTeamModal({
  snapshot,
  tournamentId,
  teamId,
  onClose,
  onSelectPlayer,
}: CentralTeamModalProps) {
  useEffect(() => {
    if (!teamId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [teamId, onClose]);

  if (!teamId) return null;

  const teamStats = getCanonicalTournamentComputed(snapshot, tournamentId).teams.find(
    (t) => t.team.id === teamId
  );
  const team = snapshot.teams.find((t) => t.id === teamId);
  if (!team) return null;

  const tournament = snapshot.tournaments.find((t) => t.id === tournamentId);
  const roster = snapshot.rosters.filter(
    (r) => r.tournamentId === tournamentId && r.teamId === teamId
  );
  const teamMatches = snapshot.matches
    .filter(
      (m) =>
        m.tournamentId === tournamentId &&
        m.published &&
        m.status === 'COMPLETED' &&
        (m.teamAId === teamId || m.teamBId === teamId)
    )
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const delta = teamStats?.squadValueDeltaInr ?? 0;
  const isGain = delta >= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${team.name} franchise profile`}
    >
      <div
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-sm border border-outline-strong bg-surface-card p-5 shadow-2xl sm:p-6"
        style={{ borderTopWidth: '3px', borderTopColor: team.accentHex }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
          <div>
            <span
              className="font-mono text-[10px] font-bold uppercase tracking-[0.2em]"
              style={{ color: team.accentHex }}
            >
              CENTRAL FRANCHISE PROFILE • {tournament?.season}
            </span>
            <h3 className="mt-1 font-headline text-3xl font-bold uppercase text-on-surface sm:text-4xl">
              {team.name}
            </h3>
            <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-xs text-on-surface-muted">
              <Shield className="h-3.5 w-3.5 text-gold" /> Captain:{' '}
              <strong className="text-on-surface">{teamStats?.captain?.name ?? 'TBD'}</strong> •
              Record:{' '}
              <strong className="text-on-surface">
                {teamStats?.wins ?? 0}W – {teamStats?.losses ?? 0}L
              </strong>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-sm border border-outline-strong bg-surface-secondary p-2 text-on-surface-muted transition-colors hover:border-primary hover:text-on-surface"
            aria-label="Close team profile"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Team Financial & Valuation KPIs */}
        {teamStats && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="broadcast-subpanel p-3">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">AUCTION CAP</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-on-surface">
                {formatCroresShort(teamStats.auctionBudgetInr)}
              </div>
            </div>
            <div className="broadcast-subpanel p-3">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">ACTUAL PAID</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                {formatCroresShort(teamStats.totalSpentInr)}
              </div>
            </div>
            <div className="broadcast-subpanel p-3">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">PURSE LEFT</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-on-surface">
                {formatCroresShort(teamStats.remainingBudgetInr)}
              </div>
            </div>
            <div className="broadcast-subpanel p-3">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">SQUAD VALUE</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-gold">
                {formatCroresShort(teamStats.combinedCurrentValuationInr)}
              </div>
            </div>
            <div className="broadcast-subpanel p-3">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">VALUE DELTA</div>
              <div
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  isGain ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {isGain ? '+' : ''}
                {formatCroresShort(delta)}
              </div>
            </div>
          </div>
        )}

        {/* Roster & Purchase Breakdown */}
        <div className="broadcast-subpanel mt-5 p-4">
          <h4 className="mb-3 font-headline text-lg font-bold uppercase text-on-surface">
            Roster &amp; Purchase Price vs Current Market Valuation
          </h4>
          {roster.length > 0 ? (
            <div className="space-y-2">
              {roster.map((row) => {
                const p = snapshot.players.find((x) => x.id === row.playerId);
                if (!p) return null;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectPlayer(p.id);
                    }}
                    className="flex w-full items-center justify-between rounded-sm border border-outline bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-outline-strong"
                  >
                    <div className="flex items-center gap-3">
                      <ResilientImage
                        src={p.avatar}
                        alt={p.name}
                        className="h-10 w-10 rounded-sm border border-outline-strong object-cover object-top"
                      />
                      <div>
                        <div className="flex items-center gap-1.5 font-sans text-sm font-bold text-on-surface">
                          {p.name}
                          {row.role === 'CAPTAIN' && <Crown className="h-3.5 w-3.5 text-gold" />}
                        </div>
                        <div className="font-mono text-[10px] text-on-surface-muted">
                          {p.ign} • {row.role}
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="text-sky-300">
                        Paid: {row.role === 'CAPTAIN' ? 'Captain' : formatCroresShort(row.purchasePriceInr)}
                      </div>
                      <div className="text-[10px] text-gold">
                        Market Now: {formatCroresShort(p.currentBasePriceInr)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <StatusNotice variant="empty" compact title="No Roster Assigned" />
          )}
        </div>

        {/* Team Match Results */}
        <div className="broadcast-subpanel mt-4 p-4">
          <h4 className="mb-3 font-headline text-lg font-bold uppercase text-on-surface">
            Completed Match Results ({teamMatches.length})
          </h4>
          {teamMatches.length > 0 ? (
            <div className="space-y-1.5 font-mono text-xs tabular-nums">
              {teamMatches.map((m) => {
                const won = m.winnerTeamId === teamId;
                const elims = m.performances
                  .filter((p) => p.teamId === teamId)
                  .reduce((s, p) => s + (p.eliminations ?? 0), 0);
                const dmgRows = m.performances.filter(
                  (p) => p.teamId === teamId && p.damageDealt !== null
                );
                const dmg =
                  dmgRows.length > 0
                    ? dmgRows.reduce((s, p) => s + (p.damageDealt ?? 0), 0)
                    : null;

                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-outline bg-surface px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-on-surface">Match {m.matchNumber}</span>
                      <StatusPill
                        status={won ? 'VICTORY' : 'DEFEAT'}
                        tone={won ? 'success' : 'danger'}
                      />
                    </div>
                    <div className="text-on-surface-muted">
                      <strong className="text-on-surface">{elims} Elims</strong> •{' '}
                      <span>{dmg !== null ? `${dmg.toLocaleString('en-IN')} Dmg` : 'Dmg N/A'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <StatusNotice
              variant="empty"
              compact
              title="No Completed Matches"
              description="No completed tournament matches recorded for this team yet."
            />
          )}
        </div>
      </div>
    </div>
  );
}
