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

  return (
    <section id="ga-overview" className="space-y-5">
      {/* CINEMATIC ESPORTS BROADCAST HEADER */}
      <div className="relative overflow-hidden rounded-md border border-white/15 bg-[#0D0D10]">
        {/* Broadcast Atmospheric Lighting & Grid Lines */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(125deg, rgba(168,85,247,0.16) 0%, rgba(13,13,16,0.92) 48%, rgba(239,68,68,0.16) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
        {!prefersReduced && (
          <motion.div
            aria-hidden="true"
            animate={{ opacity: [0.18, 0.35, 0.18], x: [-20, 20, -20] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -top-24 left-1/3 h-64 w-96 rounded-full bg-white/10 blur-3xl"
          />
        )}

        {/* Top Broadcast Bar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/50 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded border border-gold/50 bg-gold/10 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
              <Trophy className="h-3 w-3" /> {state.gameTitle} CHAMPIONSHIP SERIES
            </span>
            <span className="rounded border border-white/15 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-white">
              BEST OF {overview.totalMatches}
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-wider text-[#A0A0A0] sm:inline">
              3 Days • 3 Matches/Day • First to {overview.winsToChampionship} Wins
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {overview.postponedMatches > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <AlertTriangle className="h-3 w-3" /> MATCH 3 POSTPONED (NET ISSUES)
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
                <Crown className="h-3 w-3" /> {state.teams[overview.championTeamId].name} CHAMPION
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
        <div className="relative z-10 p-5 sm:p-7">
          <div className="mb-5 text-center">
            <h1 className="font-headline text-3xl font-bold uppercase tracking-wider text-white sm:text-5xl">
              {state.tournamentName}
            </h1>
            <p className="mt-1 font-mono text-xs uppercase tracking-[0.22em] text-[#A0A0A0]">
              OFFICIAL TOURNAMENT ANALYTICS & TELEMETRY PLATFORM
            </p>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-11">
            {/* TEAM ACE */}
            <div className="flex flex-col justify-between rounded border border-ace/40 bg-[#14111A]/90 p-4 lg:col-span-4">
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
                  <div className="font-mono text-[10px] uppercase text-[#A0A0A0]">
                    {overview.aceTotalEliminations ?? 0} ELIMS
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex justify-between font-mono text-[10px] uppercase text-[#A0A0A0]">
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
            <div className="flex flex-col items-center justify-center rounded border border-white/15 bg-black/70 px-4 py-4 text-center lg:col-span-3">
              <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[#A0A0A0]">
                VS • SERIES SCORE
              </span>
              <div className="my-2 flex items-center gap-4 font-mono text-5xl font-bold tabular-nums">
                <span className="text-ace">{overview.aceWins}</span>
                <span className="text-2xl text-white/30">–</span>
                <span className="text-intrepid">{overview.intrepidWins}</span>
              </div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-white/80">
                {overview.completedMatches} OF {overview.totalMatches} PLAYED • {overview.remainingMatches} LEFT
              </div>
              <div className="mt-2.5 w-full max-w-[180px]">
                <div className="mb-1 flex justify-between font-mono text-[9px] uppercase text-[#A0A0A0]">
                  <span>SERIES COMPLETION</span>
                  <span>{overallProgressPct}%</span>
                </div>
                <div className="h-1.5 w-full bg-white/10">
                  <div
                    style={{ width: `${overallProgressPct}%` }}
                    className="h-full bg-white/75 transition-all"
                  />
                </div>
              </div>
            </div>

            {/* INTREPID ESPORTS */}
            <div className="flex flex-col justify-between rounded border border-intrepid/40 bg-[#1A1112]/90 p-4 lg:col-span-4">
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
                  <div className="font-mono text-[10px] uppercase text-[#A0A0A0]">
                    {overview.intrepidTotalEliminations ?? 0} ELIMS
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex justify-between font-mono text-[10px] uppercase text-[#A0A0A0]">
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
          <div className="mt-5 rounded border border-white/10 bg-black/55 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-white/70" />
                <h3 className="font-headline text-base font-bold uppercase tracking-wider text-white">
                  Best of 9 Timeline (Official Completed Results Only)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase text-[#A0A0A0]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-ace" /> Team Ace Win
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-intrepid" /> INTREPID Win
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-amber-400" /> Postponed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 bg-white/20" /> Upcoming
                </span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="grid min-w-[680px] grid-cols-9 gap-2">
                {summaries.map((item) => {
                  const { match } = item;
                  const isAce = match.status === 'COMPLETED' && match.published && match.winnerId === 'ace';
                  const isIntrepid =
                    match.status === 'COMPLETED' && match.published && match.winnerId === 'intrepid';
                  const isPostponed = match.status === 'POSTPONED';

                  let cardStyle =
                    'border-white/10 bg-[#18181B] hover:border-white/30 text-[#A0A0A0]';
                  let statusLabel = 'UPCOMING';
                  let topStrip = 'bg-white/15';

                  if (isAce) {
                    cardStyle = 'border-ace/60 bg-ace/15 hover:border-ace text-white';
                    statusLabel = 'ACE WIN';
                    topStrip = 'bg-ace';
                  } else if (isIntrepid) {
                    cardStyle = 'border-intrepid/60 bg-intrepid/15 hover:border-intrepid text-white';
                    statusLabel = 'INTREPID WIN';
                    topStrip = 'bg-intrepid';
                  } else if (isPostponed) {
                    cardStyle =
                      'border-amber-400/60 bg-amber-500/15 hover:border-amber-300 text-amber-200';
                    statusLabel = 'POSTPONED';
                    topStrip = 'bg-amber-400';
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
                      </div>
                      <div className="mt-1 font-mono text-[10px] font-bold uppercase">
                        {statusLabel}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-[#A0A0A0]">
                        {match.status === 'COMPLETED'
                          ? `${item.aceEliminations ?? 0}–${item.intrepidEliminations ?? 0} E`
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
        <div className="rounded-md border border-white/10 bg-[#16161A] p-4">
          <div className="flex items-center justify-between text-[#A0A0A0]">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
              TOTAL ELIMINATIONS
            </span>
            <Swords className="h-4 w-4 text-white/70" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
            <CountUpNumber value={overview.totalEliminations} />
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2 font-mono text-[11px]">
            <span className="text-ace">
              ACE: <strong>{overview.aceTotalEliminations ?? 0}</strong>
            </span>
            <span className="text-intrepid">
              INTREPID: <strong>{overview.intrepidTotalEliminations ?? 0}</strong>
            </span>
          </div>
        </div>

        {/* Damage Sample & Match Progress */}
        <div className="rounded-md border border-white/10 bg-[#16161A] p-4">
          <div className="flex items-center justify-between text-[#A0A0A0]">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
              TOTAL DAMAGE DEALT
            </span>
            <Flame className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
            <CountUpNumber value={overview.totalDamageDealt} />
          </div>
          <div className="mt-2 border-t border-white/10 pt-2 font-mono text-[11px] text-[#A0A0A0]">
            Recorded in{' '}
            <span className="text-white">
              {overview.damageSampleMatches}/{overview.completedMatches}
            </span>{' '}
            completed matches
          </div>
        </div>

        {/* Official MVP Leaders */}
        <div className="rounded-md border border-gold/35 bg-[#16161A] p-4">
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
                      <div className="truncate font-mono text-[10px] text-[#A0A0A0]">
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
            <p className="mt-3 font-mono text-xs text-[#A0A0A0]">N/A — Pending Match Data</p>
          )}
        </div>

        {/* Highest-Rated Players */}
        <div className="rounded-md border border-white/10 bg-[#16161A] p-4">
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
                    <span className="font-mono text-[10px] font-bold text-[#A0A0A0]">
                      #{idx + 1}
                    </span>
                    <ResilientImage
                      src={entry.player.avatar}
                      alt={entry.player.name}
                      className="h-7 w-7 shrink-0 rounded border border-white/15 object-cover"
                    />
                    <span className="truncate font-sans text-xs font-bold text-white">
                      {entry.player.name}
                    </span>
                  </div>
                  <RatingBadge score={entry.avgRating} category={entry.ratingCategory} compact />
                </div>
              ))}
              <div className="flex items-center gap-1 pt-0.5 font-mono text-[10px] text-[#A0A0A0]">
                <Sparkles className="h-3 w-3 text-emerald-400" /> Rated from full-telemetry matches only
              </div>
            </div>
          ) : (
            <p className="mt-3 font-mono text-xs text-[#A0A0A0]">PENDING RATING</p>
          )}
        </div>
      </div>
    </section>
  );
}
