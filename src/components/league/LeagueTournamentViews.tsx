import { useMemo, useState } from 'react';
import { Crown, Search, Trophy } from 'lucide-react';
import { classifyRating } from '../../engine/gameAnalyticsEngine';
import {
  computeTournamentLeaderboard,
  formatCroresShort,
  formatTournamentDate,
  getCanonicalTournamentComputed,
} from '../../engine/leagueAnalytics';
import type { LeagueMatchRecord, LeagueSnapshot } from '../../types/league';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from '../gameAnalytics/RatingBadge';
import {
  SectionHeader,
  StatusNotice,
  StatusPill,
  TrendPill,
} from '../ui/BroadcastPrimitives';

interface LeagueTournamentViewsProps {
  section: 'home' | 'matches' | 'players' | 'analytics';
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  onSelectPlayer: (playerId: string) => void;
  onSelectTeam?: (teamId: string) => void;
  onSelectTournament?: (tournamentId: string) => void;
  onNavigateTab: (tab: string) => void;
}

export function LeagueTournamentViews({
  section,
  snapshot,
  selectedTournamentId,
  onSelectPlayer,
  onSelectTeam,
  onSelectTournament,
  onNavigateTab,
}: LeagueTournamentViewsProps) {
  const tourMatches = useMemo(
    () =>
      snapshot.matches
        .filter((m) => m.tournamentId === selectedTournamentId)
        .sort((a, b) => a.matchNumber - b.matchNumber),
    [snapshot.matches, selectedTournamentId]
  );

  const defaultSelectedMatchId = useMemo(() => {
    const completed = tourMatches.filter((m) => m.status === 'COMPLETED' && m.published);
    return completed[completed.length - 1]?.id ?? tourMatches[0]?.id ?? null;
  }, [tourMatches]);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(defaultSelectedMatchId);
  const [lbScopeTour, setLbScopeTour] = useState<'TOURNAMENT' | 'ALL_TIME'>('TOURNAMENT');
  const [lbSort, setLbSort] = useState<'eliminations' | 'damage' | 'avgRating' | 'mvps'>('eliminations');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const tournament =
    snapshot.tournaments.find((t) => t.id === selectedTournamentId) ?? snapshot.tournaments[0];

  const canonical = useMemo(
    () => getCanonicalTournamentComputed(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );

  const teamAnalytics = canonical.teams;
  const playerAnalytics = canonical.players;
  const { seriesScore, financialSummary } = canonical;

  const completedMatches = tourMatches.filter((m) => m.status === 'COMPLETED' && m.published);
  const teamA = teamAnalytics[0];
  const teamB = teamAnalytics[1];

  // --- SECTION: HOME / BROADCAST OVERVIEW ---
  if (section === 'home') {
    const champion = tournament?.championTeamId
      ? snapshot.teams.find((t) => t.id === tournament.championTeamId)
      : null;
    const upcomingTournament =
      snapshot.tournaments.find((t) => t.status === 'UPCOMING') ?? null;
    const freeAgentCount = snapshot.players.filter((p) => p.rosterStatus === 'FREE_AGENT').length;
    const upcomingTeams = upcomingTournament
      ? snapshot.tournamentTeams.filter((tt) => tt.tournamentId === upcomingTournament.id)
      : [];
    const upcomingCaptainsAssigned =
      upcomingTeams.length >= 2 && upcomingTeams.every((tt) => Boolean(tt.captainPlayerId));
    const upcomingCaptainSummary = upcomingCaptainsAssigned
      ? upcomingTeams
          .map((tt) => {
            const tm = snapshot.teams.find((t) => t.id === tt.teamId)?.shortName ?? tt.teamId;
            const cap = snapshot.players.find((p) => p.id === tt.captainPlayerId)?.name ?? 'TBD';
            return `${tm}: ${cap}`;
          })
          .join(' • ')
      : 'TO BE SELECTED';
    const upcomingAuctionStatus = upcomingTournament
      ? snapshot.auctions.find((a) => a.tournamentId === upcomingTournament.id)?.status ?? 'PENDING'
      : 'PENDING';

    const latestDone = completedMatches[completedMatches.length - 1] ?? null;
    const latestWinner = latestDone
      ? snapshot.teams.find((t) => t.id === latestDone.winnerTeamId)
      : null;

    const nextScheduled =
      tourMatches.find((m) => m.status === 'LIVE') ??
      tourMatches.find((m) => m.status === 'POSTPONED') ??
      tourMatches.find((m) => m.status === 'UPCOMING') ??
      null;

    const topPerformers = [...canonical.leaderboard].slice(0, 5);
    const topMarketMovers = [...playerAnalytics]
      .sort(
        (a, b) =>
          Math.abs(b.marketDeltaFromInitialInr) - Math.abs(a.marketDeltaFromInitialInr) ||
          (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
      )
      .slice(0, 4);

    const aceSpendPct =
      financialSummary.startingPoolInr > 0 && teamA
        ? (teamA.totalSpentInr / financialSummary.startingPoolInr) * 100
        : 0;
    const intSpendPct =
      financialSummary.startingPoolInr > 0 && teamB
        ? (teamB.totalSpentInr / financialSummary.startingPoolInr) * 100
        : 0;

    return (
      <div className="space-y-5">
        {/* 1. Broadcast Matchup Scoreboard + Series Timeline */}
        <section aria-label="Series Broadcast Scoreboard" className="broadcast-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span className="rounded-sm border border-gold/40 bg-gold-container/60 px-2 py-0.5 text-gold">
                {tournament?.game} • {tournament?.season}
              </span>
              <span className="rounded-sm border border-outline-strong bg-surface px-2 py-0.5 text-on-surface">
                {tournament?.format}
              </span>
              {champion && (
                <StatusPill status="SEASON COMPLETED" tone="gold" />
              )}
              {tournament?.status === 'LIVE' && (
                <StatusPill status="LIVE SERIES" tone="success" />
              )}
              {tournament?.status === 'UPCOMING' && (
                <StatusPill status="UPCOMING • NOT STARTED" tone="warning" />
              )}
              {seriesScore.postponedMatches > 0 && (
                <StatusPill status={`${seriesScore.postponedMatches} POSTPONED`} tone="warning" />
              )}
            </div>

            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-gold">
              {champion
                ? `SEASON 1 CHAMPIONS: ${champion.name} (${teamA?.wins ?? 4}–${teamB?.wins ?? 1})`
                : tournament?.status === 'UPCOMING'
                  ? `STARTS ${formatTournamentDate(tournament.startDate).toUpperCase()} • ${tournament.format.toUpperCase()}`
                  : `${seriesScore.completedMatches} / ${tournament?.totalMatches ?? 7} MATCHES COMPLETED`}
            </span>
          </div>

          <div className="p-4 sm:p-5">
            {champion && teamA && teamB && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-gold/45 bg-ace/10 px-4 py-3">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                    <Trophy className="h-3.5 w-3.5" /> SEASON 1 CHAMPIONS • BEST OF {tournament?.totalMatches ?? 7} COMPLETED
                  </div>
                  <div className="font-headline text-xl font-extrabold uppercase tracking-wide text-on-surface sm:text-2xl">
                    {champion.name} WON THE SERIES {teamA.wins}–{teamB.wins} VS {teamB.team.id === champion.id ? teamA.team.name : teamB.team.name} (RUNNER-UP)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('game-analytics');
                  }}
                  className="rounded-sm border border-gold/50 bg-gold/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-gold hover:bg-gold/25"
                >
                  Open Series Finale &amp; MVP Showcase →
                </button>
              </div>
            )}

            {champion && tournament?.status === 'COMPLETED' && (
              <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="overflow-hidden rounded-sm border border-gold/35 bg-black/50 lg:col-span-7">
                  <ResilientImage
                    src="/assets/champions/team-ace-s1-champions.jpg"
                    alt="Team Ace — SPL Season 1 Champions (4–1)"
                    className="h-auto w-full object-contain"
                  />
                </div>
                <div className="flex flex-col justify-between overflow-hidden rounded-sm border border-gold/40 bg-black/50 p-3 lg:col-span-5">
                  <div className="flex items-center justify-between border-b border-outline pb-2 font-mono text-[10px] font-bold uppercase tracking-widest">
                    <span className="text-gold">SEASON 1 MVP • SREEKAR</span>
                    <span className="text-on-surface-muted">75E • 15.0 AVG • 3 MVPs</span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-3">
                    <ResilientImage
                      src="/assets/champions/sreekar-s1-mvp.jpg"
                      alt="Sreekar — SPL Season 1 MVP"
                      className="w-40 shrink-0 rounded-sm border border-outline object-contain sm:w-44"
                    />
                    <div className="space-y-1.5 font-mono text-xs">
                      <div className="text-white">
                        <strong>75</strong> Total Kills
                      </div>
                      <div className="text-ace">
                        <strong>15.0</strong> Avg / Match
                      </div>
                      <div className="text-gold">
                        <strong>3×</strong> Match MVP (M1, M3, M4)
                      </div>
                      <div className="pt-1 text-[10px] text-on-surface-muted">
                        Next: {upcomingTournament ? `${upcomingTournament.season} (${formatTournamentDate(upcomingTournament.startDate)})` : 'Upcoming'} •{' '}
                        {freeAgentCount} Free Agents
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {upcomingTournament && tournament?.id !== upcomingTournament.id && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                <div className="space-y-0.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
                    UPCOMING NEXT TOURNAMENT • {upcomingTournament.status}
                  </div>
                  <div className="font-headline text-lg font-bold uppercase tracking-wide text-on-surface sm:text-xl">
                    {upcomingTournament.name} — Starts {formatTournamentDate(upcomingTournament.startDate)}
                  </div>
                  <div className="font-mono text-[11px] text-on-surface-muted">
                    {upcomingTournament.format} • Competition: NOT STARTED • Captains: {upcomingCaptainSummary} • Auction:{' '}
                    {upcomingAuctionStatus === 'COMPLETED'
                      ? 'COMPLETED (8/8 SOLD)'
                      : upcomingAuctionStatus === 'LIVE'
                      ? 'LIVE / UNLOCKED'
                      : 'NOT STARTED'}{' '}
                    • Rosters:{' '}
                    {upcomingAuctionStatus === 'COMPLETED'
                      ? 'COMPLETE (5/Team)'
                      : upcomingCaptainsAssigned
                      ? '2 Captains (4 Open Slots/Team)'
                      : 'Empty'}
                  </div>
                  <div className="font-mono text-[10px] text-on-surface-muted">
                    Auction time, match schedule, match times, and venue pending official announcement.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectTournament) {
                      onSelectTournament(upcomingTournament.id);
                    } else {
                      onNavigateTab('tournaments');
                    }
                  }}
                  className="rounded-sm border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-200 hover:bg-amber-500/25"
                >
                  View Season 2 Details →
                </button>
              </div>
            )}

            {tournament?.status === 'UPCOMING' && (
              <div className="mb-4 rounded-sm border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 pb-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
                    OFFICIAL PRE-TOURNAMENT SCHEDULE • NOT STARTED
                  </span>
                  <span className="font-mono text-[11px] font-bold text-on-surface">
                    Official Start Date: {formatTournamentDate(tournament.startDate)}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Format</div>
                    <div className="font-bold text-on-surface">{tournament.format}</div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Competition</div>
                    <div className="font-bold text-amber-300">NOT STARTED</div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Captains</div>
                    <div className="font-bold text-on-surface">{upcomingCaptainSummary}</div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Auction</div>
                    <div
                      className={
                        upcomingAuctionStatus === 'COMPLETED' || upcomingAuctionStatus === 'LIVE'
                          ? 'font-bold text-emerald-300'
                          : 'font-bold text-amber-300'
                      }
                    >
                      {upcomingAuctionStatus === 'COMPLETED'
                        ? 'COMPLETED (8/8 SOLD)'
                        : upcomingAuctionStatus === 'LIVE'
                        ? 'LIVE / READY'
                        : 'NOT STARTED'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Player Pool</div>
                    <div className="font-bold text-emerald-300">
                      {upcomingAuctionStatus === 'COMPLETED'
                        ? '8 DRAFTED + 2 CAPTAINS'
                        : `${freeAgentCount || snapshot.players.length} FREE AGENTS`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-on-surface-muted">Active Rosters</div>
                    <div className="font-bold text-on-surface">
                      {upcomingAuctionStatus === 'COMPLETED'
                        ? 'FINALIZED (4/4 DRAFTED)'
                        : upcomingCaptainsAssigned
                        ? '2 CAPTAINS (0/4 DRAFTED)'
                        : 'EMPTY (0/4)'}
                    </div>
                  </div>
                </div>
                <div className="mt-2 font-mono text-[10px] text-on-surface-muted">
                  Auction time, match times, venue, and fixtures remain pending official announcement. Season 1 champion archives are preserved separately.
                </div>
              </div>
            )}

            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-2.5">
              <h1 className="font-headline text-2xl font-extrabold uppercase tracking-wide text-on-surface sm:text-3xl">
                {tournament?.name}
              </h1>
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-on-surface-muted">
                FIRST TO {tournament?.winsToChampionship ?? 4} WINS
              </span>
            </div>

            {teamA && teamB ? (
              <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-11">
                <button
                  type="button"
                  onClick={() => onSelectTeam?.(teamA.team.id)}
                  className="group flex items-center justify-between gap-3 rounded-sm border border-outline bg-surface-secondary p-3.5 text-left transition-colors hover:border-outline-strong lg:col-span-4"
                  style={{ borderTopWidth: '2px', borderTopColor: teamA.team.accentHex }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {teamA.captain?.avatar && (
                      <ResilientImage
                        src={teamA.captain.avatar}
                        alt={teamA.captain.name}
                        className="h-11 w-11 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className="font-mono text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: teamA.team.accentHex }}
                      >
                        CAPTAIN{' '}
                        {teamA.captain?.name ??
                          (tournament?.status === 'UPCOMING' ? 'TO BE SELECTED' : 'TBD')}
                      </div>
                      <h2 className="truncate font-headline text-2xl font-bold uppercase text-on-surface group-hover:underline">
                        {teamA.team.name}
                      </h2>
                      <div className="font-mono text-[11px] tabular-nums text-on-surface-muted">
                        {teamA.totalEliminations ?? 0} Elims • {formatCroresShort(teamA.totalSpentInr)} Spent
                      </div>
                    </div>
                  </div>
                  <div
                    className="shrink-0 font-mono text-4xl font-bold tabular-nums"
                    style={{ color: teamA.team.accentHex }}
                  >
                    {teamA.wins}
                  </div>
                </button>

                <div className="flex flex-col items-center justify-center rounded-sm border border-outline bg-surface px-4 py-3 text-center lg:col-span-3">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-on-surface-muted">
                    SERIES SCORE
                  </span>
                  <div className="my-1 flex items-center gap-4 font-mono text-4xl font-bold tabular-nums sm:text-5xl">
                    <span style={{ color: teamA.team.accentHex }}>{teamA.wins}</span>
                    <span className="text-xl text-outline-strong">:</span>
                    <span style={{ color: teamB.team.accentHex }}>{teamB.wins}</span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider tabular-nums text-on-surface-muted">
                    {seriesScore.totalEliminations} COMBINED ELIMINATIONS
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectTeam?.(teamB.team.id)}
                  className="group flex items-center justify-between gap-3 rounded-sm border border-outline bg-surface-secondary p-3.5 text-left transition-colors hover:border-outline-strong lg:col-span-4"
                  style={{ borderTopWidth: '2px', borderTopColor: teamB.team.accentHex }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {teamB.captain?.avatar && (
                      <ResilientImage
                        src={teamB.captain.avatar}
                        alt={teamB.captain.name}
                        className="h-11 w-11 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className="font-mono text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: teamB.team.accentHex }}
                      >
                        CAPTAIN{' '}
                        {teamB.captain?.name ??
                          (tournament?.status === 'UPCOMING' ? 'TO BE SELECTED' : 'TBD')}
                      </div>
                      <h2 className="truncate font-headline text-2xl font-bold uppercase text-on-surface group-hover:underline">
                        {teamB.team.name}
                      </h2>
                      <div className="font-mono text-[11px] tabular-nums text-on-surface-muted">
                        {teamB.totalEliminations ?? 0} Elims • {formatCroresShort(teamB.totalSpentInr)} Spent
                      </div>
                    </div>
                  </div>
                  <div
                    className="shrink-0 font-mono text-4xl font-bold tabular-nums"
                    style={{ color: teamB.team.accentHex }}
                  >
                    {teamB.wins}
                  </div>
                </button>
              </div>
            ) : (
              <StatusNotice
                variant="empty"
                compact
                title="No Franchises Enrolled"
                description="Assign tournament teams and captains inside Admin Console."
              />
            )}

            {/* Segmented Match Rail */}
            <div className="mt-4 overflow-x-auto pb-1">
              <div
                className="grid min-w-[600px] gap-1.5"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, tourMatches.length)}, minmax(0, 1fr))` }}
              >
                {tourMatches.map((m) => {
                  const winner = snapshot.teams.find((t) => t.id === m.winnerTeamId);
                  const isClincher = Boolean(champion && m.status === 'COMPLETED' && latestDone?.id === m.id);
                  const borderColor =
                    isClincher
                      ? '#EAB308'
                      : m.status === 'COMPLETED' && winner
                        ? winner.accentHex
                        : m.status === 'POSTPONED'
                          ? '#F59E0B'
                          : '#262A35';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMatchId(m.id);
                        onNavigateTab('matches');
                      }}
                      className={`rounded-sm border border-outline bg-surface-secondary px-2.5 py-2 text-left transition-colors hover:border-outline-strong hover:bg-surface-elevated ${
                        m.status === 'NOT_PLAYED' ? 'opacity-65' : ''
                      }`}
                      style={{ borderTopWidth: '2px', borderTopColor: borderColor }}
                    >
                      <div className="font-headline text-sm font-bold uppercase text-on-surface">
                        M{m.matchNumber}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[9px] font-bold uppercase text-on-surface-muted">
                        {isClincher
                          ? `${winner?.shortName} • TITLE`
                          : m.status === 'COMPLETED' && winner
                            ? `${winner.shortName} WIN`
                            : m.status === 'NOT_PLAYED'
                              ? 'NOT PLAYED'
                              : m.status}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Purposeful Asymmetric Two-Column Operational Brief (No 4-box template!) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left (7 cols): Top-5 Leaderboard Strip + Fixture Ticker */}
          <div className="broadcast-panel flex flex-col justify-between overflow-hidden lg:col-span-7">
            <div className="flex items-center justify-between border-b border-outline bg-surface-secondary px-4 py-2.5">
              <span className="font-headline text-lg font-bold uppercase text-on-surface">
                Top Series Performers ({tournament?.season})
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('players')}
                className="font-mono text-[10px] font-bold uppercase text-primary hover:underline"
              >
                Full Leaderboard →
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                    <th className="px-3 py-2">#</th>
                    <th className="px-2 py-2">Player</th>
                    <th className="px-2 py-2 text-right">Elims</th>
                    <th className="px-2 py-2 text-right">MVPs</th>
                    <th className="px-3 py-2 text-right">Market Value</th>
                  </tr>
                </thead>
                <tbody>
                  {topPerformers.map((row) => {
                    const pa = playerAnalytics.find((p) => p.player.id === row.player.id);
                    return (
                      <tr
                        key={row.player.id}
                        onClick={() => onSelectPlayer(row.player.id)}
                        className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/50"
                      >
                        <td className="px-3 py-2 font-bold text-gold">#{row.rank}</td>
                        <td className="px-2 py-2">
                          <span className="font-sans font-bold text-on-surface">
                            {row.player.name}
                          </span>{' '}
                          <span className="text-[10px] text-on-surface-muted">
                            ({row.teamName})
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right font-bold text-on-surface">
                          {row.totalEliminations ?? 'N/A'}
                        </td>
                        <td className="px-2 py-2 text-right text-gold">{row.mvpCount}</td>
                        <td className="px-3 py-2 text-right">
                          <span className="font-bold text-on-surface">
                            {formatCroresShort(row.player.currentBasePriceInr)}
                          </span>{' '}
                          {pa && pa.performanceScore !== null && (
                            <span className="text-[10px] text-on-surface-muted">
                              ({pa.performanceScore}/100)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline bg-surface-secondary px-4 py-2.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (latestDone) setSelectedMatchId(latestDone.id);
                  onNavigateTab('matches');
                }}
                className="text-left text-on-surface-muted hover:text-on-surface"
              >
                <strong className="text-on-surface">Latest:</strong>{' '}
                {latestDone
                  ? `M${latestDone.matchNumber} — ${latestWinner?.name ?? 'Done'}`
                  : 'None'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (champion) {
                    onNavigateTab('game-analytics');
                  } else if (nextScheduled) {
                    setSelectedMatchId(nextScheduled.id);
                    onNavigateTab('matches');
                  } else {
                    onNavigateTab('matches');
                  }
                }}
                className="text-right text-on-surface-muted hover:text-on-surface"
              >
                <strong className={champion ? 'text-gold' : 'text-amber-300'}>
                  {champion ? 'Champion:' : tournament?.status === 'UPCOMING' ? 'Schedule:' : 'Next Fixture:'}
                </strong>{' '}
                {champion
                  ? `${champion.name} (4–1 Final)`
                  : nextScheduled
                    ? `M${nextScheduled.matchNumber} (${nextScheduled.status})`
                    : tournament?.status === 'UPCOMING'
                      ? `Starts ${formatTournamentDate(tournament.startDate)} • Pending`
                      : 'Series Concluded'}
              </button>
            </div>
          </div>

          {/* Right (5 cols): League Financial Allocation & Market Movers */}
          <div className="broadcast-panel flex flex-col justify-between p-4 lg:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-outline pb-2">
                <span className="font-headline text-lg font-bold uppercase text-on-surface">
                  Purse Allocation &amp; Market Tape
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('auctions')}
                  className="font-mono text-[10px] font-bold uppercase text-primary hover:underline"
                >
                  Auction &amp; Rosters →
                </button>
              </div>

              <div className="broadcast-subpanel p-3 font-mono text-xs tabular-nums">
                <div className="flex items-baseline justify-between">
                  <span className="text-[10px] uppercase text-on-surface-muted">
                    COMBINED LEAGUE SPEND ({financialSummary.soldCount}/{financialSummary.totalLots || financialSummary.soldCount} SOLD)
                  </span>
                  <span className="font-bold text-on-surface">
                    {formatCroresShort(financialSummary.totalSpentInr)} /{' '}
                    {formatCroresShort(financialSummary.startingPoolInr)}
                  </span>
                </div>
                <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-sm bg-surface">
                  <div
                    style={{ width: `${aceSpendPct}%`, backgroundColor: teamA?.team.accentHex ?? '#A855F7' }}
                    className="h-full"
                  />
                  <div
                    style={{ width: `${intSpendPct}%`, backgroundColor: teamB?.team.accentHex ?? '#EF4444' }}
                    className="h-full"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-on-surface-muted">
                  <span>
                    {teamA?.team.shortName}: {formatCroresShort(teamA?.totalSpentInr)}
                  </span>
                  <span className="text-emerald-300">
                    Left: {formatCroresShort(financialSummary.remainingPoolInr)}
                  </span>
                  <span>
                    {teamB?.team.shortName}: {formatCroresShort(teamB?.totalSpentInr)}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-on-surface-muted">
                <span>LIVE MARKET MOVERS (4-FACTOR ENGINE)</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('market')}
                  className="font-bold text-emerald-300 hover:underline"
                >
                  Open Market →
                </button>
              </div>
              {topMarketMovers.map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-3 py-1.5 text-left text-xs transition-colors hover:bg-surface-elevated"
                >
                  <span className="font-sans font-bold text-on-surface">{item.player.name}</span>
                  <span className="flex items-center gap-2 font-mono tabular-nums">
                    <span className="font-bold text-gold">
                      {formatCroresShort(item.currentBasePriceInr)}
                    </span>
                    <TrendPill
                      trend={item.trendDirection}
                      deltaPct={item.marketDeltaFromInitialPct}
                    />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- SECTION: MATCH CENTRE (Master-Detail Fixture Desk) ---
  if (section === 'matches') {
    const activeMatch =
      tourMatches.find((m) => m.id === selectedMatchId) ??
      tourMatches.find((m) => m.id === defaultSelectedMatchId) ??
      tourMatches[0] ??
      null;

    const getMatchStats = (m: LeagueMatchRecord) => {
      const aEl = m.performances
        .filter((p) => p.teamId === m.teamAId)
        .reduce((s, p) => s + (p.eliminations ?? 0), 0);
      const bEl = m.performances
        .filter((p) => p.teamId === m.teamBId)
        .reduce((s, p) => s + (p.eliminations ?? 0), 0);
      const hasDmg = m.performances.some((p) => p.damageDealt !== null);
      const totDmg = hasDmg ? m.performances.reduce((s, p) => s + (p.damageDealt ?? 0), 0) : null;
      return { aEl, bEl, totDmg };
    };

    return (
      <div className="space-y-5">
        <SectionHeader
          eyebrow={`MATCH CENTRE • ${tournament?.season ?? ''}`}
          title="FIXTURES & OFFICIAL SCORECARDS"
          subtitle="Select a match fixture from the schedule index to inspect team scoreboards, eliminations, MVP awards, and verified screenshots."
        />

        {tourMatches.length === 0 ? (
          <StatusNotice
            variant="empty"
            title={
              tournament?.status === 'UPCOMING'
                ? `${tournament.name} — Competition Not Started`
                : 'No Matches Scheduled'
            }
            description={
              tournament?.status === 'UPCOMING'
                ? `Official Start Date: ${formatTournamentDate(tournament.startDate)} • Format: ${tournament.format} • Captains: TO BE SELECTED • Auction: NOT STARTED • Active Rosters: EMPTY. Match fixtures, match times, and venue are pending official announcement.`
                : 'Fixtures for this tournament season have not been created yet.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Master Schedule Index (Left 4 cols on desktop, compact horizontal strip on mobile) */}
            <div className="flex gap-2 overflow-x-auto pb-1 lg:col-span-4 lg:flex-col lg:overflow-x-visible lg:pb-0">
              {tourMatches.map((m) => {
                const { aEl, bEl } = getMatchStats(m);
                const winner = snapshot.teams.find((t) => t.id === m.winnerTeamId);
                const teamObjA = snapshot.teams.find((t) => t.id === m.teamAId);
                const teamObjB = snapshot.teams.find((t) => t.id === m.teamBId);
                const isSelected = activeMatch?.id === m.id;
                const accent = winner
                  ? winner.accentHex
                  : m.status === 'POSTPONED'
                    ? '#F59E0B'
                    : '#262A35';

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`min-w-[190px] shrink-0 rounded-sm border p-3 text-left transition-colors lg:min-w-0 lg:w-full ${isSelected
                        ? 'border-primary bg-surface-elevated/60'
                        : 'border-outline bg-surface-card hover:border-outline-strong'
                      }`}
                    style={{ borderLeftWidth: '3px', borderLeftColor: accent }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-headline text-lg font-bold uppercase text-on-surface">
                        MATCH {m.matchNumber}
                      </span>
                      <StatusPill status={m.status} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-xs tabular-nums">
                      <span style={{ color: teamObjA?.accentHex }}>
                        {teamObjA?.shortName} {m.status === 'COMPLETED' ? aEl : '—'}
                      </span>
                      <span className="text-[10px] text-on-surface-muted">vs</span>
                      <span style={{ color: teamObjB?.accentHex }}>
                        {m.status === 'COMPLETED' ? bEl : '—'} {teamObjB?.shortName}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-on-surface-muted">
                      Day {m.day} • {winner ? `${winner.shortName} VICTORY` : m.scheduledAt}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Scorecard Stage (Right 8 cols) */}
            <div className="lg:col-span-8">
              {activeMatch && (() => {
                const { aEl, bEl, totDmg } = getMatchStats(activeMatch);
                const winner = snapshot.teams.find((t) => t.id === activeMatch.winnerTeamId);
                const teamObjA = snapshot.teams.find((t) => t.id === activeMatch.teamAId);
                const teamObjB = snapshot.teams.find((t) => t.id === activeMatch.teamBId);
                const mvps = activeMatch.mvpPlayerIds
                  .map((id) => snapshot.players.find((p) => p.id === id))
                  .filter(Boolean);

                return (
                  <div className="broadcast-panel-strong p-5">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-outline pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-headline text-2xl font-bold uppercase text-on-surface">
                            MATCH {activeMatch.matchNumber} SCORECARD
                          </h3>
                          <StatusPill status={activeMatch.status} />
                          {winner && (
                            <span
                              className="rounded-sm border px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-on-surface"
                              style={{ borderColor: winner.accentHex }}
                            >
                              WINNER: {winner.name}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-xs text-on-surface-muted">
                          Day {activeMatch.day} • {activeMatch.scheduledAt} •{' '}
                          {activeMatch.format}
                          {totDmg !== null ? ` • Combined Dmg ${totDmg.toLocaleString('en-IN')}` : ''}
                        </div>
                        {activeMatch.notes && (
                          <p className="mt-1.5 font-body text-xs text-on-surface-muted">
                            {activeMatch.notes}
                          </p>
                        )}
                      </div>

                      {mvps.length > 0 && (
                        <div className="rounded-sm border border-gold/40 bg-gold-container/40 px-3 py-1.5 text-right font-mono">
                          <div className="text-[9px] font-bold uppercase text-gold">
                            OFFICIAL MATCH MVP
                          </div>
                          <div className="flex items-center gap-1 text-xs font-bold text-on-surface">
                            <Crown className="h-3.5 w-3.5 text-gold" />
                            {mvps.map((p) => p!.name).join(', ')}
                          </div>
                        </div>
                      )}
                    </div>

                    {activeMatch.performances.length > 0 ? (
                      <div className="space-y-4">
                        {totDmg === null && activeMatch.status === 'COMPLETED' && (
                          <StatusNotice
                            variant="info"
                            compact
                            title={`Match ${activeMatch.matchNumber} Damage Telemetry Unavailable`}
                            description="Damage statistics for this match were not recorded and are shown as N/A (never estimated or invented)."
                          />
                        )}
                        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
                          <div
                            className="broadcast-subpanel flex items-center justify-between px-3 py-2"
                            style={{ borderLeftWidth: '3px', borderLeftColor: teamObjA?.accentHex }}
                          >
                            <span className="font-bold" style={{ color: teamObjA?.accentHex }}>
                              {teamObjA?.name}
                            </span>
                            <span className="text-base font-bold text-on-surface">{aEl} ELIMS</span>
                          </div>
                          <div
                            className="broadcast-subpanel flex items-center justify-between px-3 py-2"
                            style={{ borderLeftWidth: '3px', borderLeftColor: teamObjB?.accentHex }}
                          >
                            <span className="font-bold" style={{ color: teamObjB?.accentHex }}>
                              {teamObjB?.name}
                            </span>
                            <span className="text-base font-bold text-on-surface">{bEl} ELIMS</span>
                          </div>
                        </div>

                        {[activeMatch.teamAId, activeMatch.teamBId].map((tid) => {
                          const team = snapshot.teams.find((t) => t.id === tid);
                          const rows = activeMatch.performances.filter((p) => p.teamId === tid);
                          return (
                            <div key={tid} className="broadcast-table-wrap bg-surface-secondary">
                              <div
                                className="flex items-center justify-between border-b border-outline px-4 py-2"
                                style={{ borderLeftWidth: '3px', borderLeftColor: team?.accentHex }}
                              >
                                <span
                                  className="font-headline text-lg font-bold uppercase"
                                  style={{ color: team?.accentHex }}
                                >
                                  {team?.name}
                                </span>
                                <span className="font-mono text-[11px] font-bold tabular-nums text-on-surface-muted">
                                  {rows.reduce((s, r) => s + (r.eliminations ?? 0), 0)} ELIMS
                                </span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left font-mono text-xs tabular-nums">
                                  <thead>
                                    <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                                      <th className="px-3 py-2">Player</th>
                                      <th className="px-2 py-2 text-right">Elims</th>
                                      <th className="px-2 py-2 text-right">Dmg</th>
                                      <th className="px-2 py-2 text-right">Deaths</th>
                                      <th className="px-2 py-2 text-right">Taken</th>
                                      <th className="px-2 py-2 text-right">Assists</th>
                                      <th className="px-2 py-2 text-right">Surv</th>
                                      <th className="px-3 py-2 text-right">Rating</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {rows.map((row) => {
                                      const p = snapshot.players.find((x) => x.id === row.playerId);
                                      const isMvp = activeMatch.mvpPlayerIds.includes(row.playerId);
                                      return (
                                        <tr
                                          key={row.id}
                                          onClick={() => onSelectPlayer(row.playerId)}
                                          className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/60"
                                        >
                                          <td className="px-3 py-2 font-sans font-bold text-on-surface">
                                            {p?.name}{' '}
                                            {isMvp && (
                                              <Crown className="ml-1 inline h-3 w-3 text-gold" />
                                            )}
                                          </td>
                                          <td className="px-2 py-2 text-right font-bold text-on-surface">
                                            {row.eliminations ?? 'N/A'}
                                          </td>
                                          <td className="px-2 py-2 text-right">
                                            {row.damageDealt !== null
                                              ? row.damageDealt.toLocaleString('en-IN')
                                              : 'N/A'}
                                          </td>
                                          <td className="px-2 py-2 text-right text-on-surface-muted">
                                            {row.timesEliminated ?? 'N/A'}
                                          </td>
                                          <td className="px-2 py-2 text-right text-on-surface-muted">
                                            {row.damageTaken !== null
                                              ? row.damageTaken.toLocaleString('en-IN')
                                              : 'N/A'}
                                          </td>
                                          <td className="px-2 py-2 text-right text-on-surface-muted">
                                            {row.assists ?? 'N/A'}
                                          </td>
                                          <td className="px-2 py-2 text-right text-on-surface-muted">
                                            {row.survivalTimeSeconds !== null
                                              ? `${row.survivalTimeSeconds}s`
                                              : 'N/A'}
                                          </td>
                                          <td className="px-3 py-2 text-right">
                                            <RatingBadge
                                              score={row.matchRating}
                                              category={classifyRating(row.matchRating)}
                                              compact
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : activeMatch.status === 'NOT_PLAYED' ? (
                      <StatusNotice
                        variant="info"
                        title={`Match ${activeMatch.matchNumber} Not Played / Not Required`}
                        description={`Series concluded in ${tournament?.format ?? 'Best of 7'} after Match 5 (${tournament?.championTeamId ? snapshot.teams.find((t) => t.id === tournament.championTeamId)?.name ?? 'Winner' : 'Champion'} won 4–1). This fixture is not counted as a loss, forfeit, or stat entry.`}
                      />
                    ) : (
                      <StatusNotice
                        variant="empty"
                        title="Pending Match Telemetry"
                        description="Detailed player statistics will appear here once the match completes and results are saved."
                      />
                    )}

                    {activeMatch.screenshots && activeMatch.screenshots.length > 0 && (
                      <div className="mt-4 border-t border-outline pt-4">
                        <div className="mb-2 font-mono text-[10px] font-bold uppercase tracking-widest text-on-surface-muted">
                          VERIFIED SCORECARD EVIDENCE ({activeMatch.screenshots.length})
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {activeMatch.screenshots.map((src, i) => (
                            <img
                              key={i}
                              src={src}
                              alt={`Match ${activeMatch.matchNumber} screenshot ${i + 1}`}
                              className="max-h-60 w-full rounded-sm border border-outline bg-surface object-contain"
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- SECTION: PLAYERS & LEADERBOARDS ---
  if (section === 'players') {
    const lbRows = computeTournamentLeaderboard(
      snapshot,
      lbScopeTour === 'TOURNAMENT' ? selectedTournamentId : 'ALL',
      lbSort,
      teamFilter
    ).filter((r) => {
      const q = search.trim().toLowerCase();
      return !q || r.player.name.toLowerCase().includes(q) || r.player.ign.toLowerCase().includes(q);
    });

    const topElim = [...lbRows].sort((a, b) => (b.totalEliminations ?? -1) - (a.totalEliminations ?? -1))[0];
    const topMvp = [...lbRows].sort((a, b) => b.mvpCount - a.mvpCount)[0];
    const topValue = [...lbRows].sort(
      (a, b) => b.player.currentBasePriceInr - a.player.currentBasePriceInr
    )[0];

    return (
      <div className="space-y-4">
        <SectionHeader
          eyebrow={`ROSTERS & LEADERBOARD • ${lbScopeTour === 'TOURNAMENT' ? tournament?.season : 'ALL-TIME'}`}
          title="PLAYERS & PERFORMANCE RANKINGS"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-sm border border-outline-strong bg-surface-secondary p-0.5">
                <button
                  type="button"
                  onClick={() => setLbScopeTour('TOURNAMENT')}
                  className={`rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors ${lbScopeTour === 'TOURNAMENT'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                >
                  {tournament?.season}
                </button>
                <button
                  type="button"
                  onClick={() => setLbScopeTour('ALL_TIME')}
                  className={`rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors ${lbScopeTour === 'ALL_TIME'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                >
                  All-Time
                </button>
              </div>

              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                aria-label="Filter by team"
                className="broadcast-input px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase"
              >
                <option value="ALL">All Teams</option>
                {snapshot.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                value={lbSort}
                onChange={(e) => setLbSort(e.target.value as any)}
                aria-label="Sort players"
                className="broadcast-input px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase"
              >
                <option value="eliminations">Sort: Eliminations</option>
                <option value="avgRating">Sort: Rating /10</option>
                <option value="damage">Sort: Damage</option>
                <option value="mvps">Sort: MVPs</option>
              </select>

              <div className="relative w-full sm:w-44">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-on-surface-muted" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Player or IGN..."
                  className="broadcast-input w-full py-1.5 pl-8 pr-2.5 font-body text-xs"
                />
              </div>
            </div>
          }
        />

        {/* Compact inline leader ticker bar (replaces card grid repetition) */}
        {lbRows.length > 0 && (
          <div className="broadcast-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 font-mono text-xs tabular-nums">
            <div>
              <span className="text-[10px] uppercase text-on-surface-muted">KILL LEADER: </span>
              <strong className="text-on-surface">{topElim?.player.name}</strong>{' '}
              <span className="text-primary">({topElim?.totalEliminations ?? 'N/A'}E)</span>
            </div>
            <div>
              <span className="text-[10px] uppercase text-on-surface-muted">MATCH MVPs: </span>
              <strong className="text-on-surface">{topMvp?.player.name}</strong>{' '}
              <span className="text-gold">({topMvp?.mvpCount ?? 0})</span>
            </div>
            <div>
              <span className="text-[10px] uppercase text-on-surface-muted">
                {selectedTournamentId === 'tour_spl_s2' ? 'TOP S2 OPENING BASE: ' : 'TOP MARKET VALUE: '}
              </span>
              <strong className="text-on-surface">{topValue?.player.name}</strong>{' '}
              <span className="text-emerald-300">
                ({formatCroresShort(topValue?.currentMarketInr)})
              </span>
            </div>
          </div>
        )}

        {lbRows.length === 0 ? (
          <StatusNotice
            variant="empty"
            title="No Matching Players Found"
            description="Adjust the team filter or search query to inspect league players."
            action={
              <button
                type="button"
                onClick={() => {
                  setTeamFilter('ALL');
                  setSearch('');
                }}
                className="rounded-sm border border-outline-strong bg-surface-card px-3 py-1 font-mono text-[10px] font-bold uppercase text-on-surface hover:border-primary"
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <>
            {/* Mobile Row Stack */}
            <div className="divide-y divide-outline rounded-sm border border-outline bg-surface-card md:hidden">
              {lbRows.map((row) => (
                <button
                  key={row.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(row.player.id)}
                  className="block w-full p-3.5 text-left transition-colors hover:bg-surface-elevated/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="font-mono text-xs font-bold tabular-nums text-gold">
                        #{row.rank}
                      </span>
                      <ResilientImage
                        src={row.player.avatar}
                        alt={row.player.name}
                        className="h-9 w-9 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-sans text-sm font-bold text-on-surface">
                          {row.player.name}
                        </div>
                        <div className="truncate font-mono text-[10px] text-on-surface-muted">
                          {row.player.ign} • {row.teamName}
                          {row.player.rosterStatus === 'FREE_AGENT' ? ' • FREE AGENT' : ''}
                        </div>
                      </div>
                    </div>
                    <RatingBadge
                      score={row.avgRating}
                      category={classifyRating(row.avgRating)}
                      compact
                    />
                  </div>

                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-outline/60 pt-2 font-mono text-[10px] tabular-nums">
                    <div>
                      <span className="block text-[9px] text-on-surface-muted">BASE</span>
                      <strong className="text-on-surface-muted">{formatCroresShort(row.basePriceInr)}</strong>
                    </div>
                    <div>
                      <span className="block text-[9px] text-on-surface-muted">AUCTION</span>
                      <strong className="text-sky-300">
                        {row.auctionPriceInr !== null ? formatCroresShort(row.auctionPriceInr) : row.role === 'CAPTAIN' ? 'Captain' : '—'}
                      </strong>
                    </div>
                    <div className="text-right">
                      <span className="block text-[9px] text-on-surface-muted">MARKET</span>
                      <strong className="text-gold">{formatCroresShort(row.currentMarketInr)}</strong>{' '}
                      <span
                        className={`font-bold ${row.marketDeltaPct > 0
                            ? 'text-emerald-400'
                            : row.marketDeltaPct < 0
                              ? 'text-red-400'
                              : 'text-on-surface-muted'
                          }`}
                      >
                        ({row.marketDeltaPct > 0 ? `+${row.marketDeltaPct}%` : `${row.marketDeltaPct}%`})
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-on-surface-muted">
                    <span>
                      Elims: <strong className="text-on-surface">{row.totalEliminations ?? 'N/A'}</strong>
                    </span>
                    <span>
                      Dmg: <strong className="text-on-surface">{row.totalDamageDealt ?? 'N/A'}</strong>
                    </span>
                    <span>
                      MVPs: <strong className="text-gold">{row.mvpCount}</strong>
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden broadcast-table-wrap md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-outline bg-surface-secondary text-[10px] uppercase text-on-surface-muted">
                      <th className="px-4 py-2.5">Rank</th>
                      <th className="px-3 py-2.5">Player</th>
                      <th className="px-3 py-2.5">Team</th>
                      <th className="px-2 py-2.5 text-right">Base Price</th>
                      <th className="px-2 py-2.5 text-right">Auction Price</th>
                      <th className="px-2 py-2.5 text-right">Current Market</th>
                      <th className="px-2 py-2.5 text-right">Change %</th>
                      <th className="px-2 py-2.5 text-right">Matches</th>
                      <th className="px-2 py-2.5 text-right">Elims</th>
                      <th className="px-2 py-2.5 text-right">Total Dmg</th>
                      <th className="px-3 py-2.5 text-right">Avg Rating</th>
                      <th className="px-4 py-2.5 text-right">MVP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lbRows.map((row) => (
                      <tr
                        key={row.player.id}
                        onClick={() => onSelectPlayer(row.player.id)}
                        className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/50"
                      >
                        <td className="px-4 py-2.5 font-bold text-gold">#{row.rank}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <ResilientImage
                              src={row.player.avatar}
                              alt={row.player.name}
                              className="h-8 w-8 rounded-sm border border-outline-strong object-cover object-top"
                            />
                            <div>
                              <div className="font-sans text-sm font-bold text-on-surface">
                                {row.player.name}
                              </div>
                              <div className="text-[10px] text-on-surface-muted">{row.player.ign}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-on-surface">
                          <span>{row.teamName}</span>
                          {row.player.rosterStatus === 'FREE_AGENT' && (
                            <span className="ml-1.5 inline-block rounded-sm border border-outline bg-surface-secondary px-1 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                              FREE AGENT
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right text-on-surface-muted">
                          {formatCroresShort(row.basePriceInr)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold text-sky-300">
                          {row.auctionPriceInr !== null
                            ? formatCroresShort(row.auctionPriceInr)
                            : row.role === 'CAPTAIN'
                              ? 'Captain'
                              : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-gold">
                          {formatCroresShort(row.currentMarketInr)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <span
                            className={`inline-block rounded-sm px-1.5 py-0.5 font-bold ${row.marketDeltaPct > 0
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : row.marketDeltaPct < 0
                                  ? 'bg-red-500/15 text-red-400'
                                  : 'bg-surface-secondary text-on-surface-muted'
                              }`}
                          >
                            {row.marketDeltaPct > 0
                              ? `+${row.marketDeltaPct}%`
                              : `${row.marketDeltaPct}%`}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right text-on-surface-muted">
                          {row.matchesPlayed}
                        </td>
                        <td className="px-2 py-2.5 text-right text-sm font-bold text-on-surface">
                          {row.totalEliminations ?? 'N/A'}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {row.totalDamageDealt !== null
                            ? row.totalDamageDealt.toLocaleString('en-IN')
                            : 'N/A'}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <RatingBadge
                            score={row.avgRating}
                            category={classifyRating(row.avgRating)}
                            compact
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-gold">
                          {row.mvpCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-outline bg-surface-secondary px-4 py-2 font-mono text-[10px] text-on-surface-muted">
                Click any player row to inspect their Central Profile (match logs, auction lots, captaincy, and 4-factor market ledger).
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // --- SECTION: TEAM & COMBAT ANALYTICS ---
  return (
    <div className="space-y-5">
      <div className="broadcast-panel overflow-hidden">
        <div className="border-b border-outline bg-surface-secondary px-4 py-2.5 font-headline text-lg font-bold uppercase text-on-surface">
          Franchise Combat &amp; Valuation Head-to-Head ({tournament?.season})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-outline bg-surface text-[10px] uppercase text-on-surface-muted">
                <th className="px-4 py-2.5">Franchise</th>
                <th className="px-3 py-2.5 text-right">W – L</th>
                <th className="px-3 py-2.5 text-right">Elims</th>
                <th className="px-3 py-2.5 text-right">Verified Dmg</th>
                <th className="px-3 py-2.5 text-right">MVPs</th>
                <th className="px-3 py-2.5 text-right">Paid</th>
                <th className="px-4 py-2.5 text-right">Current Squad Market</th>
              </tr>
            </thead>
            <tbody>
              {teamAnalytics.map((tv) => (
                <tr
                  key={tv.team.id}
                  onClick={() => onSelectTeam?.(tv.team.id)}
                  className="cursor-pointer border-b border-outline/60 last:border-none hover:bg-surface-elevated/40"
                >
                  <td
                    className="px-4 py-3 font-headline text-lg font-bold uppercase"
                    style={{
                      borderLeftWidth: '3px',
                      borderLeftColor: tv.team.accentHex,
                      color: tv.team.accentHex,
                    }}
                  >
                    {tv.team.name}{' '}
                    <span className="font-mono text-[10px] font-normal text-on-surface-muted">
                      (C: {tv.captain?.name ?? 'TBD'})
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-on-surface">
                    {tv.wins}W – {tv.losses}L
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-on-surface">
                    {tv.totalEliminations ?? 'N/A'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {tv.totalDamageDealt !== null
                      ? tv.totalDamageDealt.toLocaleString('en-IN')
                      : 'N/A'}
                  </td>
                  <td className="px-3 py-3 text-right text-gold">{tv.mvpCount}</td>
                  <td className="px-3 py-3 text-right text-sky-300">
                    {formatCroresShort(tv.totalSpentInr)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-gold">
                    {formatCroresShort(tv.combinedCurrentValuationInr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="broadcast-panel p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2.5">
          <h3 className="font-headline text-xl font-bold uppercase text-on-surface">
            Elimination Contribution Across Active Players
          </h3>
          <div className="flex items-center gap-3 font-mono text-[10px] uppercase">
            <span className="text-ace">■ TEAM ACE</span>
            <span className="text-intrepid">■ INTREPID</span>
          </div>
        </div>

        <div className="space-y-2">
          {[...playerAnalytics]
            .sort((a, b) => (b.totalEliminations ?? -1) - (a.totalEliminations ?? -1))
            .map((item) => {
              const maxE = Math.max(1, ...playerAnalytics.map((p) => p.totalEliminations ?? 0));
              const pct =
                item.totalEliminations !== null
                  ? Math.max(3, Math.round((item.totalEliminations / maxE) * 100))
                  : 0;
              return (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="grid w-full grid-cols-12 items-center gap-3 rounded-sm px-2 py-1 text-left text-xs transition-colors hover:bg-surface-elevated/50"
                >
                  <div className="col-span-5 min-w-0 truncate font-sans font-bold text-on-surface sm:col-span-3">
                    {item.player.name}{' '}
                    <span className="hidden font-mono text-[10px] font-normal text-on-surface-muted sm:inline">
                      ({item.teamName ?? 'Free Agent'})
                    </span>
                  </div>
                  <div className="col-span-5 h-2 bg-surface-secondary sm:col-span-7">
                    <div
                      style={{
                        width: `${pct}%`,
                        backgroundColor: item.teamId === 'ace' ? '#A855F7' : '#EF4444',
                      }}
                      className="h-full transition-all duration-300"
                    />
                  </div>
                  <div className="col-span-2 text-right font-mono font-bold tabular-nums text-on-surface">
                    {item.totalEliminations ?? 'N/A'} E
                  </div>
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
}
