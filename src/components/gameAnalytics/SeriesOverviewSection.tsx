import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Crown,
  Flame,
  Shield,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type {
  GameAnalyticsState,
  MatchSummaryCard,
  SeriesOverview,
} from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface SeriesOverviewSectionProps {
  state: GameAnalyticsState;
  overview: SeriesOverview;
  summaries: MatchSummaryCard[];
  onSelectMatch: (matchId: string) => void;
}

function CountUpNumber({ value, suffix = '' }: { value: number | null; suffix?: string }) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(value ?? 0);

  useEffect(() => {
    if (value === null) return;
    if (prefersReduced) {
      setDisplay(value);
      return;
    }
    const start = 0;
    const duration = 550;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + (value - start) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, prefersReduced]);

  if (value === null) return <>N/A</>;
  return (
    <>
      {display.toLocaleString('en-IN')}
      {suffix}
    </>
  );
}

export function SeriesOverviewSection({
  state,
  overview,
  summaries,
  onSelectMatch,
}: SeriesOverviewSectionProps) {
  const prefersReduced = useReducedMotion();
  const aceProgressPct = Math.min(100, (overview.aceWins / overview.winsToChampionship) * 100);
  const intrepidProgressPct = Math.min(
    100,
    (overview.intrepidWins / overview.winsToChampionship) * 100
  );
  const overallProgressPct = Math.round(
    (overview.completedMatches / overview.totalMatches) * 100
  );

  const completedSummaries = summaries.filter(
    (s) => s.match.status === 'COMPLETED' && s.match.published
  );
  const clincherMatch =
    overview.championTeamId && completedSummaries.length > 0
      ? completedSummaries[completedSummaries.length - 1]
      : null;
  const runnerUpTeam =
    overview.championTeamId === 'ace'
      ? state.teams.intrepid
      : overview.championTeamId === 'intrepid'
      ? state.teams.ace
      : null;

  return (
    <section id="ga-overview" className="space-y-5">
      {/* CHAMPIONSHIP CONCLUSION BANNER (Rendered once Champion is crowned) */}
      {overview.championTeamId && (
        <div
          className="broadcast-panel relative overflow-hidden border-ace/50 bg-[#120F1B] p-5 sm:p-6"
          style={{ borderTopWidth: '3px', borderTopColor: state.teams[overview.championTeamId].accentHex }}
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded border border-gold/60 bg-gold/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-gold">
                  <Trophy className="h-3.5 w-3.5" /> SEASON 1 CHAMPIONS
                </span>
                <span className="rounded border border-outline-strong bg-white/5 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                  BEST OF {overview.totalMatches} • SERIES COMPLETED
                </span>
              </div>
              <h2 className="font-headline text-3xl font-extrabold uppercase tracking-wide text-white sm:text-4xl">
                {state.teams[overview.championTeamId].name} CLINCH SEASON 1 CHAMPIONSHIP
              </h2>
              <p className="max-w-2xl font-body text-sm text-on-surface-muted">
                <strong className="text-white">{state.teams[overview.championTeamId].name}</strong>{' '}
                defeated{' '}
                <strong className="text-white">{runnerUpTeam?.name}</strong> (Runner-Up){' '}
                <strong className="font-mono text-white">
                  {overview.aceWins}–{overview.intrepidWins}
                </strong>{' '}
                across {overview.completedMatches} completed matches in the Best of {overview.totalMatches}{' '}
                championship series. Remaining unplayed fixtures (Matches 6 &amp; 7) marked NOT PLAYED / NOT REQUIRED.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-4 rounded-sm border border-outline-strong bg-black/55 px-5 py-3.5">
              <div className="text-center">
                <div className="font-mono text-[10px] uppercase tracking-widest text-on-surface-muted">
                  FINAL SERIES SCORE
                </div>
                <div className="font-mono text-4xl font-extrabold tabular-nums">
                  <span className="text-ace">{overview.aceWins}</span>
                  <span className="mx-2 text-white/30">–</span>
                  <span className="text-intrepid">{overview.intrepidWins}</span>
                </div>
                <div className="font-mono text-[10px] uppercase text-gold">
                  TEAM ACE CHAMPIONS
                </div>
              </div>
              {runnerUpTeam && (
                <div className="border-l border-outline pl-4 font-mono">
                  <div className="text-[10px] uppercase tracking-widest text-on-surface-muted">
                    RUNNER-UP
                  </div>
                  <div className="mt-0.5 font-headline text-xl font-bold uppercase text-intrepid">
                    {runnerUpTeam.name}
                  </div>
                  <div className="text-[11px] text-on-surface-muted">
                    1 Match Win • {overview.intrepidTotalEliminations ?? 0} Elims
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Match 5 Clincher Highlight + All 5 Official Match MVPs */}
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-outline pt-4 lg:grid-cols-12">
            {clincherMatch && (
              <button
                type="button"
                onClick={() => onSelectMatch(clincherMatch.match.id)}
                className="flex flex-col justify-between rounded-sm border border-gold/45 bg-black/45 p-4 text-left transition hover:border-gold lg:col-span-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-gold">
                    <Crown className="h-3.5 w-3.5" /> CHAMPIONSHIP CLINCHER • MATCH {clincherMatch.match.matchNumber}
                  </span>
                  <span className="rounded border border-ace/50 bg-ace/15 px-2 py-0.5 font-mono text-[10px] font-bold text-ace">
                    TEAM ACE WIN
                  </span>
                </div>
                <div className="mt-2 font-headline text-2xl font-bold uppercase text-white">
                  Match {clincherMatch.match.matchNumber} Sealed the Title ({overview.aceWins}–{overview.intrepidWins})
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-xs text-on-surface-muted">
                  <span>
                    Team Ace: <strong className="text-ace">{clincherMatch.aceEliminations ?? 'N/A'} E</strong>
                  </span>
                  <span>•</span>
                  <span>
                    INTREPID: <strong className="text-intrepid">{clincherMatch.intrepidEliminations ?? 'N/A'} E</strong>
                  </span>
                  {clincherMatch.mvpPlayers[0] && (
                    <>
                      <span>•</span>
                      <span className="text-gold">
                        MVP: <strong>{clincherMatch.mvpPlayers[0].name}</strong>
                      </span>
                    </>
                  )}
                </div>
              </button>
            )}

            <div className="rounded-sm border border-outline bg-black/45 p-4 lg:col-span-7">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase tracking-widest text-gold">
                <span>OFFICIAL MATCH MVP AWARDS ({completedSummaries.length} COMPLETED MATCHES)</span>
                <span className="text-gold">SEASON 1 MVP: SREEKAR (75E • 15.0 AVG • 3 MVPs)</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {completedSummaries.map((item) => {
                  const mvp = item.mvpPlayers[0];
                  const mvpStat = mvp
                    ? item.match.playerStats.find((s) => s.playerId === mvp.id)
                    : null;
                  return (
                    <button
                      key={item.match.id}
                      type="button"
                      onClick={() => onSelectMatch(item.match.id)}
                      className="rounded border border-outline bg-surface-card p-2 text-left transition hover:border-gold/50"
                    >
                      <div className="font-mono text-[10px] font-bold uppercase text-on-surface-muted">
                        M{item.match.matchNumber} MVP
                      </div>
                      {mvp ? (
                        <div className="mt-1 flex items-center gap-1.5">
                          <ResilientImage
                            src={mvp.avatar}
                            alt={mvp.name}
                            className="h-7 w-7 shrink-0 rounded border border-gold/40 object-cover"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-sans text-xs font-bold text-white">
                              {mvp.name}
                            </div>
                            <div className="font-mono text-[10px] text-gold">
                              {mvpStat?.eliminations !== null && mvpStat?.eliminations !== undefined
                                ? `${mvpStat.eliminations}E`
                                : 'MVP'}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-1 font-mono text-[11px] text-on-surface-muted">N/A</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Official Season 1 Champions & Season 1 MVP Showcase Photography */}
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-outline pt-5 lg:grid-cols-12">
            <div className="overflow-hidden rounded-sm border border-gold/35 bg-black/55 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-2.5 font-mono text-[10px] font-bold uppercase tracking-widest">
                <span className="text-gold">SEASON 1 CHAMPIONS • TEAM ACE (4–1)</span>
                <span className="text-on-surface-muted">BEST OF 7 • RUNNER-UP: INTREPID ESPORTS</span>
              </div>
              <div className="bg-black p-2">
                <ResilientImage
                  src="/assets/champions/team-ace-s1-champions.jpg"
                  alt="SPL Season 1 Champions — Team Ace 4–1 INTREPID Esports"
                  className="h-auto w-full rounded-sm object-contain"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between overflow-hidden rounded-sm border border-gold/45 bg-black/55 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-2.5 font-mono text-[10px] font-bold uppercase tracking-widest">
                <span className="inline-flex items-center gap-1.5 text-gold">
                  <Crown className="h-3.5 w-3.5" /> SEASON 1 MVP • SREEKAR
                </span>
                <span className="text-ace">SHADRYX PLAYZ</span>
              </div>
              <div className="grid grid-cols-1 items-center gap-3 p-3 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <ResilientImage
                    src="/assets/champions/sreekar-s1-mvp.jpg"
                    alt="SPL Season 1 MVP — Sreekar (75 Eliminations, 15.0 Avg, 3 Match MVPs)"
                    className="h-auto w-full rounded-sm border border-outline object-contain"
                  />
                </div>
                <div className="space-y-2.5 font-mono sm:col-span-6">
                  <div className="rounded border border-gold/35 bg-surface-card p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">TOTAL ELIMINATIONS</div>
                    <div className="font-headline text-2xl font-bold text-white">75</div>
                  </div>
                  <div className="rounded border border-outline bg-surface-card p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">AVERAGE ELIMS / MATCH</div>
                    <div className="font-headline text-2xl font-bold text-ace">15.0 (5M)</div>
                  </div>
                  <div className="rounded border border-gold/35 bg-surface-card p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">MATCH MVP TITLES</div>
                    <div className="font-headline text-xl font-bold text-gold">3 AWARDS</div>
                    <div className="text-[10px] text-on-surface-muted">Match 1 • Match 3 • Match 4</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BROADCAST SERIES HEADER */}
      <div className="broadcast-panel overflow-hidden">
        {/* Top Broadcast Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline bg-surface-secondary px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded border border-gold/50 bg-gold/10 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
              <Trophy className="h-3 w-3" /> {state.gameTitle} CHAMPIONSHIP SERIES
            </span>
            <span className="rounded border border-outline-strong bg-white/5 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-white">
              BEST OF {overview.totalMatches}
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-wider text-on-surface-muted sm:inline">
              First to {overview.winsToChampionship} Wins • {overview.completedMatches} Matches Played
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {overview.postponedMatches > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <AlertTriangle className="h-3 w-3" /> MATCH POSTPONED
              </span>
            )}
            {overview.championTeamId ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded border px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                  overview.championTeamId === 'ace'
                    ? 'border-ace bg-ace/20 text-ace'
                    : 'border-intrepid bg-intrepid/20 text-intrepid'
                }`}
              >
                <Crown className="h-3 w-3" /> {state.teams[overview.championTeamId].name} CHAMPIONS • COMPLETED
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                {overview.completedMatches}/{overview.totalMatches} COMPLETED
              </span>
            )}
          </div>
        </div>

        {/* Center Broadcast Matchup */}
        <div className="p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
            <h1 className="font-headline text-2xl font-bold uppercase tracking-wide text-on-surface sm:text-4xl">
              {state.tournamentName}
            </h1>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-on-surface-muted">
              OFFICIAL SERIES TELEMETRY
            </p>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-11">
            {/* TEAM ACE */}
            <div
              className="flex flex-col justify-between rounded-sm border border-outline bg-surface-secondary p-4 lg:col-span-4"
              style={{ borderTopWidth: '2px', borderTopColor: '#A855F7' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded border-2 border-ace bg-ace/20 font-headline text-2xl font-bold tracking-wider text-ace">
                    ACE
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-ace">
                      TEAM ACE • PURPLE
                    </div>
                    <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white">
                      {state.teams.ace.name}
                    </h2>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-4xl font-bold tabular-nums text-ace">
                    {overview.aceWins}
                  </div>
                  <div className="font-mono text-[10px] uppercase text-on-surface-muted">
                    {overview.aceTotalEliminations ?? 0} ELIMS
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex justify-between font-mono text-[10px] uppercase text-on-surface-muted">
                  <span>CHAMPIONSHIP PROGRESS</span>
                  <span className="text-white">
                    {overview.aceWins} / {overview.winsToChampionship} WINS
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${aceProgressPct}%` }}
                    transition={{ duration: prefersReduced ? 0 : 0.6 }}
                    className="h-full bg-ace"
                  />
                </div>
              </div>
            </div>

            {/* CENTRAL VS SCOREBOARD */}
            <div className="flex flex-col items-center justify-center rounded border border-outline-strong bg-black/70 px-4 py-4 text-center lg:col-span-3">
              <span className="rounded border border-outline-strong bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
                VS • SERIES SCORE
              </span>
              <div className="my-2 flex items-center gap-4 font-mono text-5xl font-bold tabular-nums">
                <span className="text-ace">{overview.aceWins}</span>
                <span className="text-2xl text-white/30">–</span>
                <span className="text-intrepid">{overview.intrepidWins}</span>
              </div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-white/80">
                {overview.championTeamId
                  ? `SERIES COMPLETED • ${overview.completedMatches} PLAYED (${overview.notPlayedMatches ?? 0} NOT REQUIRED)`
                  : `${overview.completedMatches} OF ${overview.totalMatches} PLAYED • ${overview.remainingMatches} LEFT`}
              </div>
              <div className="mt-2.5 w-full max-w-[180px]">
                <div className="mb-1 flex justify-between font-mono text-[9px] uppercase text-on-surface-muted">
                  <span>{overview.championTeamId ? 'CHAMPIONSHIP STATUS' : 'SERIES COMPLETION'}</span>
                  <span>{overview.championTeamId ? 'FINAL' : `${overallProgressPct}%`}</span>
                </div>
                <div className="h-1.5 w-full bg-white/10">
                  <div
                    style={{ width: `${overview.championTeamId ? 100 : overallProgressPct}%` }}
                    className={`h-full transition-all ${overview.championTeamId ? 'bg-ace' : 'bg-white/75'}`}
                  />
                </div>
              </div>
            </div>

            {/* INTREPID ESPORTS */}
            <div
              className="flex flex-col justify-between rounded-sm border border-outline bg-surface-secondary p-4 lg:col-span-4"
              style={{ borderTopWidth: '2px', borderTopColor: '#EF4444' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded border-2 border-intrepid bg-intrepid/20 font-headline text-2xl font-bold tracking-wider text-intrepid">
                    INT
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-intrepid">
                      INTREPID ESPORTS • RED
                    </div>
                    <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white">
                      {state.teams.intrepid.name}
                    </h2>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-4xl font-bold tabular-nums text-intrepid">
                    {overview.intrepidWins}
                  </div>
                  <div className="font-mono text-[10px] uppercase text-on-surface-muted">
                    {overview.intrepidTotalEliminations ?? 0} ELIMS
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex justify-between font-mono text-[10px] uppercase text-on-surface-muted">
                  <span>CHAMPIONSHIP PROGRESS</span>
                  <span className="text-white">
                    {overview.intrepidWins} / {overview.winsToChampionship} WINS
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${intrepidProgressPct}%` }}
                    transition={{ duration: prefersReduced ? 0 : 0.6 }}
                    className="h-full bg-intrepid"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Horizontal 9-Match Series Timeline */}
          <div className="mt-5 rounded border border-outline bg-black/55 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-white/70" />
                <h3 className="font-headline text-base font-bold uppercase tracking-wider text-white">
                  Best of {overview.totalMatches} Series Timeline ({overview.completedMatches} Official Results)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase text-on-surface-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-ace" /> Team Ace Win
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-intrepid" /> INTREPID Win
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-white/20" /> Not Played / Not Required
                </span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div
                className="grid min-w-[640px] gap-2"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, summaries.length)}, minmax(0, 1fr))` }}
              >
                {summaries.map((item) => {
                  const { match } = item;
                  const isAce = match.status === 'COMPLETED' && match.published && match.winnerId === 'ace';
                  const isIntrepid =
                    match.status === 'COMPLETED' && match.published && match.winnerId === 'intrepid';
                  const isPostponed = match.status === 'POSTPONED';
                  const isNotPlayed = match.status === 'NOT_PLAYED';
                  const isClincher = Boolean(clincherMatch && clincherMatch.match.id === match.id);

                  let cardStyle =
                    'border-outline bg-[#18181B] hover:border-white/30 text-on-surface-muted';
                  let statusLabel = 'UPCOMING';
                  let topStrip = 'bg-white/15';

                  if (isAce) {
                    cardStyle = isClincher
                      ? 'border-gold/75 bg-ace/20 hover:border-gold text-white'
                      : 'border-ace/60 bg-ace/15 hover:border-ace text-white';
                    statusLabel = isClincher ? 'CHAMPIONS' : 'ACE WIN';
                    topStrip = isClincher ? 'bg-gold' : 'bg-ace';
                  } else if (isIntrepid) {
                    cardStyle = 'border-intrepid/60 bg-intrepid/15 hover:border-intrepid text-white';
                    statusLabel = 'INTREPID WIN';
                    topStrip = 'bg-intrepid';
                  } else if (isPostponed) {
                    cardStyle =
                      'border-amber-400/60 bg-amber-500/15 hover:border-amber-300 text-amber-200';
                    statusLabel = 'POSTPONED';
                    topStrip = 'bg-amber-400';
                  } else if (isNotPlayed) {
                    cardStyle = 'border-outline/70 bg-black/35 text-on-surface-muted opacity-75';
                    statusLabel = 'NOT PLAYED';
                    topStrip = 'bg-white/10';
                  }

                  return (
                    <button
                      key={match.id}
                      type="button"
                      onClick={() => onSelectMatch(match.id)}
                      className={`group relative overflow-hidden rounded border p-2.5 text-left transition ${cardStyle}`}
                    >
                      <div className={`absolute inset-x-0 top-0 h-1 ${topStrip}`} />
                      <div className="mt-1 flex items-center justify-between">
                        <span className="font-headline text-base font-bold uppercase tracking-wide">
                          M{match.matchNumber}
                        </span>
                        {isPostponed && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                        {isClincher && <Crown className="h-3.5 w-3.5 text-gold" />}
                      </div>
                      <div className="mt-1 font-mono text-[10px] font-bold uppercase">
                        {statusLabel}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-on-surface-muted">
                        {match.status === 'COMPLETED'
                          ? `${item.aceEliminations ?? 0}–${item.intrepidEliminations ?? 0} E`
                          : isNotPlayed
                          ? 'Not Required'
                          : `Day ${match.day}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* BROADCAST KPI DASHBOARD */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Combined Eliminations */}
        <div className="rounded-sm border border-outline bg-surface-card p-4">
          <div className="flex items-center justify-between text-on-surface-muted">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
              TOTAL ELIMINATIONS
            </span>
            <Swords className="h-4 w-4 text-white/70" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
            <CountUpNumber value={overview.totalEliminations} />
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-outline pt-2 font-mono text-[11px]">
            <span className="text-ace">
              ACE: <strong>{overview.aceTotalEliminations ?? 0}</strong>
            </span>
            <span className="text-intrepid">
              INTREPID: <strong>{overview.intrepidTotalEliminations ?? 0}</strong>
            </span>
          </div>
        </div>

        {/* Damage Sample & Match Progress */}
        <div className="rounded-sm border border-outline bg-surface-card p-4">
          <div className="flex items-center justify-between text-on-surface-muted">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
              TOTAL DAMAGE DEALT
            </span>
            <Flame className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
            <CountUpNumber value={overview.totalDamageDealt} />
          </div>
          <div className="mt-2 border-t border-outline pt-2 font-mono text-[11px] text-on-surface-muted">
            Recorded in{' '}
            <span className="text-white">
              {overview.damageSampleMatches}/{overview.completedMatches}
            </span>{' '}
            completed matches
          </div>
        </div>

        {/* Official MVP Leaders */}
        <div className="rounded-sm border border-gold/35 bg-surface-card p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-gold">
              OFFICIAL MVP LEADERS
            </span>
            <Crown className="h-4 w-4 text-gold" />
          </div>
          {overview.mvpLeaders.length > 0 ? (
            <div className="mt-2.5 space-y-2">
              {overview.mvpLeaders.slice(0, 2).map((entry) => (
                <div key={entry.player.id} className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <ResilientImage
                      src={entry.player.avatar}
                      alt={entry.player.name}
                      className="h-8 w-8 shrink-0 rounded border border-gold/40 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-headline text-base font-bold uppercase text-white">
                        {entry.player.name}
                      </div>
                      <div className="truncate font-mono text-[10px] text-on-surface-muted">
                        {entry.player.ign}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-gold/40 bg-gold/15 px-2 py-0.5 font-mono text-[11px] font-bold text-gold">
                    {entry.mvpCount} MVP
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 font-mono text-xs text-on-surface-muted">N/A — Pending Match Data</p>
          )}
        </div>

        {/* Highest-Rated Players */}
        <div className="rounded-sm border border-outline bg-surface-card p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-300">
              HIGHEST-RATED PLAYERS
            </span>
            <Award className="h-4 w-4 text-emerald-300" />
          </div>
          {overview.highestRatedPlayers.length > 0 ? (
            <div className="mt-2.5 space-y-1.5">
              {overview.highestRatedPlayers.slice(0, 2).map((entry, idx) => (
                <div key={entry.player.id} className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[10px] font-bold text-on-surface-muted">
                      #{idx + 1}
                    </span>
                    <ResilientImage
                      src={entry.player.avatar}
                      alt={entry.player.name}
                      className="h-7 w-7 shrink-0 rounded border border-outline-strong object-cover"
                    />
                    <span className="truncate font-sans text-xs font-bold text-white">
                      {entry.player.name}
                    </span>
                  </div>
                  <RatingBadge score={entry.avgRating} category={entry.ratingCategory} compact />
                </div>
              ))}
              <div className="flex items-center gap-1 pt-0.5 font-mono text-[10px] text-on-surface-muted">
                <Sparkles className="h-3 w-3 text-emerald-400" /> Rated from full-telemetry matches only
              </div>
            </div>
          ) : (
            <p className="mt-3 font-mono text-xs text-on-surface-muted">PENDING RATING</p>
          )}
        </div>
      </div>
    </section>
  );
}
