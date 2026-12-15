import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Crown, Search } from 'lucide-react';
import { classifyRating } from '../../engine/gameAnalyticsEngine';
import {
  computePlayerValueAnalytics,
  computeTeamValueAnalytics,
  computeTournamentLeaderboard,
  formatCroresShort,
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
  onNavigateTab: (tab: string) => void;
}

export function LeagueTournamentViews({
  section,
  snapshot,
  selectedTournamentId,
  onSelectPlayer,
  onSelectTeam,
  onNavigateTab,
}: LeagueTournamentViewsProps) {
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [lbScopeTour, setLbScopeTour] = useState<'TOURNAMENT' | 'ALL_TIME'>('TOURNAMENT');
  const [lbSort, setLbSort] = useState<'eliminations' | 'damage' | 'avgRating' | 'mvps'>('eliminations');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const tournament =
    snapshot.tournaments.find((t) => t.id === selectedTournamentId) ?? snapshot.tournaments[0];
  const tourMatches = useMemo(
    () =>
      snapshot.matches
        .filter((m) => m.tournamentId === selectedTournamentId)
        .sort((a, b) => a.matchNumber - b.matchNumber),
    [snapshot.matches, selectedTournamentId]
  );

  const teamAnalytics = useMemo(
    () => computeTeamValueAnalytics(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );
  const playerAnalytics = useMemo(
    () => computePlayerValueAnalytics(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );

  const completedMatches = tourMatches.filter((m) => m.status === 'COMPLETED' && m.published);
  const postponedCount = tourMatches.filter((m) => m.status === 'POSTPONED').length;

  const teamA = teamAnalytics[0];
  const teamB = teamAnalytics[1];
  const totalElims = completedMatches.reduce(
    (sum, m) => sum + m.performances.reduce((s, p) => s + (p.eliminations ?? 0), 0),
    0
  );
  const mvpLeaders = [...playerAnalytics]
    .filter((p) => p.mvpCount > 0)
    .sort((a, b) => b.mvpCount - a.mvpCount || (b.avgRating ?? -1) - (a.avgRating ?? -1));

  // --- SECTION: HOME / TOURNAMENT OVERVIEW ---
  if (section === 'home') {
    const champion = tournament?.championTeamId
      ? snapshot.teams.find((t) => t.id === tournament.championTeamId)
      : null;

    const latestDone = completedMatches[completedMatches.length - 1] ?? null;
    const latestWinner = latestDone
      ? snapshot.teams.find((t) => t.id === latestDone.winnerTeamId)
      : null;

    const nextScheduled =
      tourMatches.find((m) => m.status === 'LIVE') ??
      tourMatches.find((m) => m.status === 'POSTPONED') ??
      tourMatches.find((m) => m.status === 'UPCOMING') ??
      null;

    const autoPublishedUpdates = snapshot.valuations.filter(
      (v) => v.tournamentId === selectedTournamentId && v.status === 'APPROVED'
    );
    const topMover = [...playerAnalytics].sort(
      (a, b) =>
        b.marketDeltaFromInitialInr - a.marketDeltaFromInitialInr ||
        (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
    )[0];

    return (
      <div className="space-y-5">
        {/* Broadcast Series Scoreboard */}
        <section aria-label="Series Broadcast Scoreboard" className="broadcast-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span className="rounded-sm border border-gold/40 bg-gold-container/60 px-2 py-0.5 text-gold">
                {tournament?.game} • {tournament?.season}
              </span>
              <span className="rounded-sm border border-outline-strong bg-surface px-2 py-0.5 text-on-surface">
                {tournament?.format}
              </span>
              {postponedCount > 0 && (
                <StatusPill status={`M3 POSTPONED`} tone="warning" />
              )}
            </div>

            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              {champion
                ? `CHAMPION: ${champion.name}`
                : `${completedMatches.length} / ${tournament?.totalMatches ?? 9} MATCHES COMPLETED`}
            </span>
          </div>

          <div className="p-4 sm:p-6">
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
              <h1 className="font-headline text-2xl font-extrabold uppercase tracking-wide text-on-surface sm:text-4xl">
                {tournament?.name}
              </h1>
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-on-surface-muted">
                LIVE SERIES STANDINGS • FIRST TO {tournament?.winsToChampionship ?? 5} WINS
              </span>
            </div>

            {teamA && teamB ? (
              <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-11">
                {/* Team A Block */}
                <button
                  type="button"
                  onClick={() => onSelectTeam?.(teamA.team.id)}
                  className="group relative flex items-center justify-between gap-3 rounded-sm border border-outline bg-surface-secondary p-4 text-left transition-colors hover:border-outline-strong lg:col-span-4"
                  style={{ borderTopWidth: '2px', borderTopColor: teamA.team.accentHex }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {teamA.captain?.avatar && (
                      <ResilientImage
                        src={teamA.captain.avatar}
                        alt={teamA.captain.name}
                        className="h-12 w-12 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className="font-mono text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: teamA.team.accentHex }}
                      >
                        CAPTAIN {teamA.captain?.name ?? 'TBD'}
                      </div>
                      <h2 className="truncate font-headline text-2xl font-bold uppercase text-on-surface group-hover:underline">
                        {teamA.team.name}
                      </h2>
                      <div className="mt-0.5 font-mono text-[11px] text-on-surface-muted tabular-nums">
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

                {/* Center Score Bug */}
                <div className="flex flex-col items-center justify-center rounded-sm border border-outline bg-surface px-4 py-3 text-center lg:col-span-3">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-on-surface-muted">
                    SERIES SCORE
                  </span>
                  <div className="my-1 flex items-center gap-4 font-mono text-4xl font-bold tabular-nums sm:text-5xl">
                    <span style={{ color: teamA.team.accentHex }}>{teamA.wins}</span>
                    <span className="text-xl text-outline-strong">:</span>
                    <span style={{ color: teamB.team.accentHex }}>{teamB.wins}</span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted tabular-nums">
                    {totalElims} COMBINED ELIMINATIONS
                  </span>
                </div>

                {/* Team B Block */}
                <button
                  type="button"
                  onClick={() => onSelectTeam?.(teamB.team.id)}
                  className="group relative flex items-center justify-between gap-3 rounded-sm border border-outline bg-surface-secondary p-4 text-left transition-colors hover:border-outline-strong lg:col-span-4"
                  style={{ borderTopWidth: '2px', borderTopColor: teamB.team.accentHex }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {teamB.captain?.avatar && (
                      <ResilientImage
                        src={teamB.captain.avatar}
                        alt={teamB.captain.name}
                        className="h-12 w-12 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className="font-mono text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: teamB.team.accentHex }}
                      >
                        CAPTAIN {teamB.captain?.name ?? 'TBD'}
                      </div>
                      <h2 className="truncate font-headline text-2xl font-bold uppercase text-on-surface group-hover:underline">
                        {teamB.team.name}
                      </h2>
                      <div className="mt-0.5 font-mono text-[11px] text-on-surface-muted tabular-nums">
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
                title="No Franchises Assigned"
                description="Assign tournament teams and captains inside Admin Console."
              />
            )}

            {/* 9-Match Segmented Progression Rail */}
            <div className="mt-4 overflow-x-auto pb-1">
              <div className="grid min-w-[640px] grid-cols-9 gap-1.5">
                {tourMatches.map((m) => {
                  const winner = snapshot.teams.find((t) => t.id === m.winnerTeamId);
                  const borderColor =
                    m.status === 'COMPLETED' && winner
                      ? winner.accentHex
                      : m.status === 'POSTPONED'
                        ? '#F59E0B'
                        : '#262A35';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setExpandedMatchId(m.id);
                        onNavigateTab('matches');
                      }}
                      className="rounded-sm border border-outline bg-surface-secondary px-2.5 py-2 text-left transition-colors hover:border-outline-strong hover:bg-surface-elevated"
                      style={{ borderTopWidth: '2px', borderTopColor: borderColor }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-headline text-sm font-bold uppercase text-on-surface">
                          M{m.matchNumber}
                        </span>
                        {m.status === 'COMPLETED' && winner && (
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: winner.accentHex }}
                          />
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[9px] font-bold uppercase text-on-surface-muted">
                        {m.status === 'COMPLETED' && winner ? `${winner.shortName} WIN` : m.status}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Four Balanced League Pulse Modules */}
        <section
          aria-label="Tournament Key Modules"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => {
              if (latestDone) setExpandedMatchId(latestDone.id);
              onNavigateTab('matches');
            }}
            className="broadcast-panel flex flex-col justify-between p-4 text-left transition-colors hover:border-outline-strong"
          >
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-on-surface-muted">
              <span>LATEST RESULT</span>
              <span className="text-primary">SCORECARD →</span>
            </div>
            {latestDone ? (
              <div className="mt-2.5">
                <div className="font-headline text-xl font-bold uppercase text-on-surface">
                  Match {latestDone.matchNumber}: {latestWinner?.name ?? 'Completed'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-on-surface-muted">
                  Winner {latestWinner?.shortName ?? '—'} • {latestDone.performances.reduce((s, p) => s + (p.eliminations ?? 0), 0)} Match Elims
                </div>
              </div>
            ) : (
              <div className="mt-2.5 font-mono text-xs text-on-surface-muted">
                No completed matches logged yet.
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (nextScheduled) setExpandedMatchId(nextScheduled.id);
              onNavigateTab('matches');
            }}
            className="broadcast-panel flex flex-col justify-between p-4 text-left transition-colors hover:border-outline-strong"
          >
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-on-surface-muted">
              <span>SCHEDULE QUEUE</span>
              {nextScheduled && <StatusPill status={nextScheduled.status} />}
            </div>
            {nextScheduled ? (
              <div className="mt-2.5">
                <div className="font-headline text-xl font-bold uppercase text-on-surface">
                  Match {nextScheduled.matchNumber}
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-on-surface-muted">
                  {nextScheduled.scheduledAt} • {nextScheduled.format}
                </div>
              </div>
            ) : (
              <div className="mt-2.5 font-mono text-xs text-on-surface-muted">
                All scheduled matches completed.
              </div>
            )}
          </button>

          <div className="broadcast-panel flex flex-col justify-between p-4">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-gold">
              <span>SERIES MVP LEADERS</span>
              <button
                type="button"
                onClick={() => onNavigateTab('players')}
                className="text-on-surface-muted hover:text-on-surface"
              >
                ALL PLAYERS →
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {mvpLeaders.slice(0, 2).map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(item.player.id)}
                  className="flex w-full items-center justify-between rounded-sm bg-surface-secondary px-2.5 py-1.5 text-left transition-colors hover:bg-surface-elevated"
                >
                  <span className="inline-flex items-center gap-1.5 font-sans text-xs font-bold text-on-surface">
                    <Crown className="h-3 w-3 text-gold" />
                    {item.player.name}
                  </span>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-gold">
                    {item.mvpCount} MVP • {item.totalEliminations ?? 0}E
                  </span>
                </button>
              ))}
              {mvpLeaders.length === 0 && (
                <div className="font-mono text-xs text-on-surface-muted">Pending Match MVPs</div>
              )}
            </div>
          </div>

          <div className="broadcast-panel flex flex-col justify-between p-4">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-on-surface-muted">
              <span>MARKET PULSE</span>
              <span className="text-emerald-300">{autoPublishedUpdates.length} UPDATES</span>
            </div>
            <div className="mt-2.5">
              {topMover ? (
                <button
                  type="button"
                  onClick={() => onSelectPlayer(topMover.player.id)}
                  className="flex w-full items-center justify-between text-left hover:underline"
                >
                  <span className="font-headline text-xl font-bold uppercase text-on-surface">
                    {topMover.player.name}
                  </span>
                  <TrendPill
                    trend={topMover.trendDirection}
                    deltaPct={topMover.marketDeltaFromInitialPct}
                  />
                </button>
              ) : (
                <div className="font-mono text-xs text-on-surface-muted">No valuations synced</div>
              )}
              <div className="mt-2 flex items-center gap-3 font-mono text-[10px] font-bold uppercase">
                <button
                  type="button"
                  onClick={() => onNavigateTab('market')}
                  className="text-emerald-300 hover:underline"
                >
                  Player Market →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('auctions')}
                  className="text-on-surface-muted hover:text-on-surface hover:underline"
                >
                  Auction &amp; Rosters →
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // --- SECTION: MATCH CENTRE ---
  if (section === 'matches') {
    const activeMatch = tourMatches.find((m) => m.id === expandedMatchId) ?? null;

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
          title="SCHEDULED, LIVE & COMPLETED MATCHES"
          subtitle="Select any match fixture to inspect team scoreboards, individual telemetry, MVP awards, and verified screenshots."
        />

        {tourMatches.length === 0 ? (
          <StatusNotice
            variant="empty"
            title="No Matches Scheduled"
            description="Fixtures for this tournament season have not been created yet."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tourMatches.map((m) => {
              const { aEl, bEl, totDmg } = getMatchStats(m);
              const winner = snapshot.teams.find((t) => t.id === m.winnerTeamId);
              const teamObjA = snapshot.teams.find((t) => t.id === m.teamAId);
              const teamObjB = snapshot.teams.find((t) => t.id === m.teamBId);
              const mvps = m.mvpPlayerIds
                .map((id) => snapshot.players.find((p) => p.id === id))
                .filter(Boolean);
              const isOpen = expandedMatchId === m.id;
              const topAccent = winner
                ? winner.accentHex
                : m.status === 'POSTPONED'
                  ? '#F59E0B'
                  : '#262A35';

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setExpandedMatchId(isOpen ? null : m.id)}
                  className={`broadcast-panel p-4 text-left transition-colors ${
                    isOpen ? 'border-primary bg-surface-elevated/40' : 'hover:border-outline-strong'
                  }`}
                  style={{ borderTopWidth: '2px', borderTopColor: topAccent }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase text-on-surface-muted">
                        Day {m.day} • {m.scheduledAt}
                      </div>
                      <h3 className="font-headline text-2xl font-bold uppercase text-on-surface">
                        MATCH {m.matchNumber}
                      </h3>
                    </div>
                    <StatusPill status={m.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-3 items-center rounded-sm border border-outline bg-surface px-2.5 py-2 text-center font-mono">
                    <div>
                      <div
                        className="text-[10px] font-bold uppercase"
                        style={{ color: teamObjA?.accentHex }}
                      >
                        {teamObjA?.shortName}
                      </div>
                      <div className="text-lg font-bold tabular-nums text-on-surface">
                        {m.status === 'COMPLETED' ? aEl : '—'}
                      </div>
                    </div>
                    <div className="text-[10px] font-bold uppercase text-on-surface-muted">
                      {winner ? `${winner.shortName} WIN` : m.status}
                    </div>
                    <div>
                      <div
                        className="text-[10px] font-bold uppercase"
                        style={{ color: teamObjB?.accentHex }}
                      >
                        {teamObjB?.shortName}
                      </div>
                      <div className="text-lg font-bold tabular-nums text-on-surface">
                        {m.status === 'COMPLETED' ? bEl : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] text-on-surface-muted tabular-nums">
                    <span>Dmg: {totDmg !== null ? totDmg.toLocaleString('en-IN') : 'N/A'}</span>
                    <span className="truncate text-gold">
                      {mvps.length > 0 ? `MVP: ${mvps.map((p) => p!.name).join(', ')}` : 'MVP: N/A'}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-outline pt-2 font-mono text-[10px] font-bold uppercase text-on-surface-muted">
                    <span>{isOpen ? 'Collapse Scorecard' : 'Inspect Scorecard'}</span>
                    {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {activeMatch && (
          <div className="broadcast-panel-strong p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-headline text-2xl font-bold uppercase text-on-surface">
                    MATCH {activeMatch.matchNumber} SCORECARD
                  </h3>
                  <StatusPill status={activeMatch.status} />
                </div>
                {activeMatch.notes && (
                  <p className="mt-1 font-body text-xs text-on-surface-muted">
                    {activeMatch.notes}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setExpandedMatchId(null)}
                className="rounded-sm border border-outline-strong bg-surface-secondary px-3 py-1 font-mono text-[11px] font-bold uppercase text-on-surface-muted hover:text-on-surface"
              >
                Close
              </button>
            </div>

            {activeMatch.performances.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {[activeMatch.teamAId, activeMatch.teamBId].map((tid) => {
                  const team = snapshot.teams.find((t) => t.id === tid);
                  const rows = activeMatch.performances.filter((p) => p.teamId === tid);
                  return (
                    <div key={tid} className="broadcast-table-wrap bg-surface-secondary">
                      <div
                        className="flex items-center justify-between border-b border-outline px-4 py-2.5"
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
                                    {isMvp && <Crown className="ml-1 inline h-3 w-3 text-gold" />}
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

    return (
      <div className="space-y-5">
        <SectionHeader
          eyebrow={`ROSTERS & LEADERBOARD • ${lbScopeTour === 'TOURNAMENT' ? tournament?.season : 'ALL-TIME'}`}
          title="PLAYERS & PERFORMANCE RANKINGS"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-sm border border-outline-strong bg-surface-secondary p-0.5">
                <button
                  type="button"
                  onClick={() => setLbScopeTour('TOURNAMENT')}
                  className={`rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors ${
                    lbScopeTour === 'TOURNAMENT'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  {tournament?.season}
                </button>
                <button
                  type="button"
                  onClick={() => setLbScopeTour('ALL_TIME')}
                  className={`rounded-sm px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors ${
                    lbScopeTour === 'ALL_TIME'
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
            {/* Mobile Card List */}
            <div className="grid grid-cols-1 gap-2.5 md:hidden">
              {lbRows.map((row) => (
                <button
                  key={row.player.id}
                  type="button"
                  onClick={() => onSelectPlayer(row.player.id)}
                  className="broadcast-panel p-3.5 text-left transition-colors hover:border-outline-strong"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="font-mono text-xs font-bold tabular-nums text-gold">
                        #{row.rank}
                      </span>
                      <ResilientImage
                        src={row.player.avatar}
                        alt={row.player.name}
                        className="h-10 w-10 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-sans text-sm font-bold text-on-surface">
                          {row.player.name}
                        </div>
                        <div className="truncate font-mono text-[10px] text-on-surface-muted">
                          {row.player.ign} • {row.teamName}
                        </div>
                      </div>
                    </div>
                    <RatingBadge
                      score={row.avgRating}
                      category={classifyRating(row.avgRating)}
                      compact
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-outline pt-2.5 text-center font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-[9px] text-on-surface-muted">MARKET</div>
                      <div className="font-bold text-gold">
                        {formatCroresShort(row.player.currentBasePriceInr)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">ELIMS</div>
                      <div className="font-bold text-on-surface">
                        {row.totalEliminations ?? 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">DMG</div>
                      <div className="text-[11px] font-bold text-on-surface">
                        {row.totalDamageDealt ?? 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-on-surface-muted">MVPs</div>
                      <div className="font-bold text-gold">{row.mvpCount}</div>
                    </div>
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
                      <th className="px-2 py-2.5 text-right">Market Base</th>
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
                        <td className="px-3 py-2.5 text-on-surface">{row.teamName}</td>
                        <td className="px-2 py-2.5 text-right font-bold text-gold">
                          {formatCroresShort(row.player.currentBasePriceInr)}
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
                Click any player row to inspect their Central Profile (match logs, auction lots, captaincy, and market ledger).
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
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {teamAnalytics.map((tv) => (
          <div
            key={tv.team.id}
            className="broadcast-panel p-5"
            style={{ borderTopWidth: '2px', borderTopColor: tv.team.accentHex }}
          >
            <div className="flex items-center justify-between border-b border-outline pb-2.5">
              <button
                type="button"
                onClick={() => onSelectTeam?.(tv.team.id)}
                className="font-headline text-2xl font-bold uppercase hover:underline"
                style={{ color: tv.team.accentHex }}
              >
                {tv.team.name}
              </button>
              <span className="font-mono text-[11px] uppercase text-on-surface-muted">
                CAPTAIN {tv.captain?.name ?? 'TBD'}
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
              <div className="broadcast-subpanel p-2.5">
                <div className="text-[10px] text-on-surface-muted">RECORD</div>
                <div className="mt-0.5 text-base font-bold text-on-surface">
                  {tv.wins}W – {tv.losses}L
                </div>
              </div>
              <div className="broadcast-subpanel p-2.5">
                <div className="text-[10px] text-on-surface-muted">ELIMINATIONS</div>
                <div className="mt-0.5 text-base font-bold text-on-surface">
                  {tv.totalEliminations ?? 'N/A'}
                </div>
              </div>
              <div className="broadcast-subpanel p-2.5">
                <div className="text-[10px] text-on-surface-muted">VERIFIED DMG</div>
                <div className="mt-0.5 text-base font-bold text-on-surface">
                  {tv.totalDamageDealt !== null
                    ? tv.totalDamageDealt.toLocaleString('en-IN')
                    : 'N/A'}
                </div>
              </div>
              <div className="broadcast-subpanel p-2.5">
                <div className="text-[10px] text-on-surface-muted">AVG RATING</div>
                <div className="mt-0.5 text-base font-bold text-on-surface">
                  {tv.avgRating !== null ? `${tv.avgRating}/10` : 'PENDING'}
                </div>
              </div>
            </div>
          </div>
        ))}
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
