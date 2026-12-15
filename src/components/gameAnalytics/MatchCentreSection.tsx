import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  FileText,
  Image as ImageIcon,
  Trophy,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { GameAnalyticsState, MatchSummaryCard } from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface MatchCentreSectionProps {
  state: GameAnalyticsState;
  summaries: MatchSummaryCard[];
  selectedMatchId: string | null;
  onSelectMatch: (matchId: string | null) => void;
}

export function MatchCentreSection({
  state,
  summaries,
  selectedMatchId,
  onSelectMatch,
}: MatchCentreSectionProps) {
  const activeSummary = selectedMatchId
    ? summaries.find((s) => s.match.id === selectedMatchId) ?? null
    : null;
  const completedSummaries = summaries.filter(
    (s) => s.match.status === 'COMPLETED' && s.match.published
  );
  const notPlayedCount = summaries.filter((s) => s.match.status === 'NOT_PLAYED').length;

  const handleCardToggle = (matchId: string) => {
    onSelectMatch(selectedMatchId === matchId ? null : matchId);
  };

  return (
    <section id="ga-matches" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-outline pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
            IN-GAME RESULTS • BEST OF {state.totalMatches} SERIES ({completedSummaries.length} PLAYED
            {notPlayedCount > 0 ? ` • ${notPlayedCount} NOT REQUIRED` : ''})
          </p>
          <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
            MATCH CENTRE &amp; IN-GAME RESULTS LEDGER
          </h2>
        </div>
        <p className="font-mono text-xs text-on-surface-muted">
          Select any match card to inspect full 10-player eliminations &amp; damage telemetry
        </p>
      </div>

      {/* Match Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {summaries.map((item) => {
          const { match } = item;
          const isCompleted = match.status === 'COMPLETED' && match.published;
          const isPostponed = match.status === 'POSTPONED';
          const isNotPlayed = match.status === 'NOT_PLAYED';
          const isAceWin = isCompleted && match.winnerId === 'ace';
          const isIntrepidWin = isCompleted && match.winnerId === 'intrepid';
          const isSelected = selectedMatchId === match.id;
          const isClincher = isCompleted && match.matchNumber === completedSummaries[completedSummaries.length - 1]?.match.matchNumber && completedSummaries.filter((c) => c.match.winnerId === match.winnerId).length >= state.winsToChampionship;

          let badgeClasses = 'border-outline-strong bg-white/5 text-on-surface-muted';
          let borderClasses = 'border-outline hover:border-white/25 bg-surface-card';
          let topStrip = 'bg-white/10';

          if (isAceWin) {
            badgeClasses = isClincher
              ? 'border-gold/60 bg-gold/15 text-gold'
              : 'border-ace/50 bg-ace/15 text-ace';
            borderClasses = isSelected
              ? 'border-ace bg-[#1A1523]'
              : isClincher
              ? 'border-gold/50 hover:border-gold bg-[#171322]'
              : 'border-ace/35 hover:border-ace/75 bg-surface-card';
            topStrip = isClincher ? 'bg-gold' : 'bg-ace';
          } else if (isIntrepidWin) {
            badgeClasses = 'border-intrepid/50 bg-intrepid/15 text-intrepid';
            borderClasses = isSelected
              ? 'border-intrepid bg-[#221518]'
              : 'border-intrepid/35 hover:border-intrepid/75 bg-surface-card';
            topStrip = 'bg-intrepid';
          } else if (isPostponed) {
            badgeClasses = 'border-amber-400/50 bg-amber-500/15 text-amber-300';
            borderClasses = isSelected
              ? 'border-amber-400 bg-[#211B11]'
              : 'border-amber-400/40 hover:border-amber-400/80 bg-surface-card';
            topStrip = 'bg-amber-400';
          } else if (isNotPlayed) {
            badgeClasses = 'border-outline bg-black/50 text-on-surface-muted';
            borderClasses = isSelected
              ? 'border-outline-strong bg-black/55'
              : 'border-outline/70 bg-black/35 opacity-80';
            topStrip = 'bg-white/10';
          } else if (isSelected) {
            borderClasses = 'border-white/40 bg-[#1D1D22]';
          }

          return (
            <button
              key={match.id}
              type="button"
              onClick={() => handleCardToggle(match.id)}
              className={`group relative overflow-hidden rounded-sm border p-4 text-left transition ${borderClasses}`}
            >
              <div className={`absolute inset-x-0 top-0 h-1 ${topStrip}`} />

              <div className="mt-1 flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-on-surface-muted">
                    {match.scheduledDayLabel}
                  </span>
                  <h3 className="font-headline text-2xl font-bold uppercase tracking-wide text-white">
                    MATCH {match.matchNumber}
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${badgeClasses}`}
                >
                  {isPostponed && <AlertTriangle className="h-3 w-3" />}
                  {!isCompleted && !isPostponed && <Clock className="h-3 w-3" />}
                  {isCompleted && <Trophy className="h-3 w-3" />}
                  {isClincher ? 'CHAMPIONSHIP WIN' : match.status.replace(/_/g, ' ')}
                </span>
              </div>

              {/* Ace vs INTREPID Strip */}
              <div className="mt-3.5 grid grid-cols-3 items-center rounded border border-outline bg-black/45 p-2.5 text-center">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase text-ace">TEAM ACE</div>
                  <div className="font-mono text-xl font-bold tabular-nums text-white">
                    {item.aceEliminations ?? 'N/A'}
                  </div>
                  <div className="font-mono text-[10px] text-on-surface-muted">
                    {isNotPlayed
                      ? 'Not Required'
                      : item.aceDamageDealt !== null
                      ? `${item.aceDamageDealt.toLocaleString('en-IN')} Dmg`
                      : isCompleted
                      ? 'Damage Unavailable'
                      : 'Dmg N/A'}
                  </div>
                </div>

                <div className="flex flex-col items-center">
                  <span className="font-mono text-[9px] uppercase text-on-surface-muted">WINNER</span>
                  {match.winnerId ? (
                    <span
                      className={`mt-1 rounded border px-2 py-0.5 font-headline text-xs font-bold uppercase ${
                        match.winnerId === 'ace'
                          ? 'border-ace/40 bg-ace/15 text-ace'
                          : 'border-intrepid/40 bg-intrepid/15 text-intrepid'
                      }`}
                    >
                      {state.teams[match.winnerId].shortName}
                    </span>
                  ) : (
                    <span className="mt-1 font-mono text-xs text-on-surface-muted">
                      {isPostponed ? 'TBD' : isNotPlayed ? 'NOT PLAYED' : '—'}
                    </span>
                  )}
                </div>

                <div>
                  <div className="font-mono text-[10px] font-bold uppercase text-intrepid">
                    INTREPID
                  </div>
                  <div className="font-mono text-xl font-bold tabular-nums text-white">
                    {item.intrepidEliminations ?? 'N/A'}
                  </div>
                  <div className="font-mono text-[10px] text-on-surface-muted">
                    {isNotPlayed
                      ? 'Not Required'
                      : item.intrepidDamageDealt !== null
                      ? `${item.intrepidDamageDealt.toLocaleString('en-IN')} Dmg`
                      : isCompleted
                      ? 'Damage Unavailable'
                      : 'Dmg N/A'}
                  </div>
                </div>
              </div>

              {/* Card Stats Footer */}
              <div className="mt-3 space-y-1 font-mono text-xs">
                <div className="flex items-center justify-between text-on-surface-muted">
                  <span>Total Elims / Damage:</span>
                  <span className="font-bold text-white">
                    {item.totalEliminations ?? 'N/A'} E /{' '}
                    {item.totalDamageDealt !== null
                      ? `${item.totalDamageDealt.toLocaleString('en-IN')} D`
                      : 'N/A'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-on-surface-muted">
                  <span>Match MVP:</span>
                  {item.mvpPlayers.length > 0 ? (
                    <span className="inline-flex items-center gap-1 font-bold text-gold">
                      <Crown className="h-3 w-3" />
                      {item.mvpPlayers.map((p) => `${p.name} (${p.ign})`).join(', ')}
                    </span>
                  ) : (
                    <span>N/A</span>
                  )}
                </div>
              </div>

              {isPostponed && match.notes && (
                <div className="mt-2.5 rounded border border-amber-400/25 bg-amber-500/10 px-2.5 py-1.5 font-body text-xs text-amber-200">
                  {match.notes}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-outline pt-2.5">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-white/80 group-hover:text-white">
                  {isNotPlayed
                    ? 'Not Played / Not Required'
                    : isSelected
                    ? 'Hide Detailed Scorecard'
                    : 'View Detailed Scorecard'}
                </span>
                {isSelected ? (
                  <ChevronUp className="h-4 w-4 text-white" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-on-surface-muted group-hover:text-white" />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* COMPLETE 5-MATCH PLAYER ELIMINATION LEDGER (Match-by-Match + Series Totals) */}
      {completedSummaries.length > 0 && (
        <div className="broadcast-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-secondary px-4 py-3">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-primary">
                IN-GAME RESULTS MATRIX • MATCH-BY-MATCH ELIMINATIONS
              </p>
              <h3 className="font-headline text-xl font-bold uppercase text-white">
                FINAL PLAYER ELIMINATION RANKINGS ACROSS {completedSummaries.length} COMPLETED MATCHES
              </h3>
            </div>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              Matches 6 &amp; 7 NOT PLAYED (excluded from all totals)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-outline bg-black/50 text-[10px] uppercase text-on-surface-muted">
                  <th className="px-3 py-2.5">Rank</th>
                  <th className="px-3 py-2.5">Player</th>
                  <th className="px-2 py-2.5">Team</th>
                  {completedSummaries.map((cs) => (
                    <th key={cs.match.id} className="px-2 py-2.5 text-right">
                      M{cs.match.matchNumber}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right text-white">Total E</th>
                  <th className="px-2 py-2.5 text-right">Dmg (M1/3/4)</th>
                  <th className="px-3 py-2.5 text-right text-gold">MVPs</th>
                </tr>
              </thead>
              <tbody>
                {[...state.players]
                  .map((player) => {
                    const perMatch = completedSummaries.map((cs) => ({
                      matchId: cs.match.id,
                      elims: cs.match.playerStats.find((s) => s.playerId === player.id)?.eliminations ?? null,
                      dmg: cs.match.playerStats.find((s) => s.playerId === player.id)?.damageDealt ?? null,
                      isMvp: cs.match.mvpPlayerIds.includes(player.id),
                    }));
                    const elims = perMatch.map((x) => x.elims).filter((v): v is number => v !== null);
                    const dmgs = perMatch.map((x) => x.dmg).filter((v): v is number => v !== null);
                    return {
                      player,
                      perMatch,
                      totalElims: elims.reduce((a, b) => a + b, 0),
                      totalDmg: dmgs.length > 0 ? dmgs.reduce((a, b) => a + b, 0) : null,
                      mvps: perMatch.filter((x) => x.isMvp).length,
                    };
                  })
                  .sort((a, b) => b.totalElims - a.totalElims || b.mvps - a.mvps)
                  .map((entry, idx) => (
                    <tr key={entry.player.id} className="border-b border-outline/60 last:border-none hover:bg-white/[0.02]">
                      <td className="px-3 py-2 font-bold text-on-surface-muted">#{idx + 1}</td>
                      <td className="px-3 py-2">
                        <div className="font-sans text-xs font-bold text-white">{entry.player.name}</div>
                        <div className="text-[10px] text-on-surface-muted">{entry.player.ign}</div>
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            entry.player.teamId === 'ace'
                              ? 'border-ace/40 bg-ace/15 text-ace'
                              : 'border-intrepid/40 bg-intrepid/15 text-intrepid'
                          }`}
                        >
                          {state.teams[entry.player.teamId].shortName}
                        </span>
                      </td>
                      {entry.perMatch.map((pm) => (
                        <td
                          key={pm.matchId}
                          className={`px-2 py-2 text-right ${
                            pm.isMvp ? 'font-bold text-gold' : pm.elims === null ? 'text-amber-300/90' : 'text-on-surface-muted'
                          }`}
                          title={pm.isMvp ? 'Official Match MVP' : pm.elims === null ? 'Unavailable / Obscured' : undefined}
                        >
                          {pm.elims ?? 'N/A'}
                          {pm.isMvp ? ' ★' : ''}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right text-sm font-bold text-white">
                        {entry.totalElims}
                      </td>
                      <td className="px-2 py-2 text-right text-on-surface-muted">
                        {entry.totalDmg !== null ? entry.totalDmg.toLocaleString('en-IN') : 'N/A'}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-gold">
                        {entry.mvps > 0 ? entry.mvps : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EXPANDABLE INLINE SCORECARD WORKSPACE */}
      <AnimatePresence>
        {activeSummary && (
          <motion.div
            key={activeSummary.match.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="rounded-sm border border-outline-strong bg-surface-card p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded border border-outline-strong bg-white/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-on-surface-muted">
                    {activeSummary.match.scheduledDayLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-on-surface-muted">
                    <Calendar className="h-3.5 w-3.5" />
                    {activeSummary.match.date || 'Scheduled'}
                  </span>
                  <span className="rounded border border-outline bg-black/50 px-2 py-0.5 font-mono text-[10px] text-on-surface-muted">
                    Rating Model {state.ratingConfig.algorithmVersion}
                  </span>
                </div>
                <h3 className="mt-1.5 font-headline text-3xl font-bold uppercase tracking-wide text-white">
                  MATCH {activeSummary.match.matchNumber} — OFFICIAL SCORECARD
                </h3>
              </div>

              <button
                type="button"
                onClick={() => onSelectMatch(null)}
                className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-white/5 px-3 py-1.5 font-mono text-xs uppercase text-on-surface-muted hover:text-white"
              >
                <X className="h-3.5 w-3.5" /> Close Scorecard
              </button>
            </div>

            {/* Match Summary Metrics */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">STATUS</div>
                <div className="mt-1 font-headline text-xl font-bold uppercase text-white">
                  {activeSummary.match.status}
                </div>
              </div>
              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">WINNER</div>
                <div
                  className={`mt-1 font-headline text-xl font-bold uppercase ${
                    activeSummary.match.winnerId === 'ace'
                      ? 'text-ace'
                      : activeSummary.match.winnerId === 'intrepid'
                      ? 'text-intrepid'
                      : 'text-on-surface-muted'
                  }`}
                >
                  {activeSummary.match.winnerId
                    ? state.teams[activeSummary.match.winnerId].name
                    : 'N/A'}
                </div>
              </div>
              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">ELIM SCORE</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                  {activeSummary.aceEliminations ?? 'N/A'} – {activeSummary.intrepidEliminations ?? 'N/A'}
                </div>
              </div>
              <div className="rounded border border-outline bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-on-surface-muted">TEAM AVG RATING</div>
                <div className="mt-1 font-mono text-sm font-bold text-white">
                  <span className="text-ace">
                    {activeSummary.aceAvgRating !== null ? activeSummary.aceAvgRating.toFixed(1) : 'PENDING'}
                  </span>{' '}
                  /{' '}
                  <span className="text-intrepid">
                    {activeSummary.intrepidAvgRating !== null
                      ? activeSummary.intrepidAvgRating.toFixed(1)
                      : 'PENDING'}
                  </span>
                </div>
              </div>
              <div className="rounded border border-gold/30 bg-black/45 p-3">
                <div className="font-mono text-[10px] uppercase text-gold">MATCH MVP</div>
                <div className="mt-1 font-headline text-lg font-bold uppercase text-white">
                  {activeSummary.mvpPlayers.length > 0
                    ? activeSummary.mvpPlayers.map((p) => p.name).join(', ')
                    : 'N/A'}
                </div>
              </div>
            </div>

            {activeSummary.match.notes && (
              <div className="mt-4 flex items-start gap-2 rounded border border-outline bg-black/40 p-3 font-body text-sm text-on-surface-muted">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{activeSummary.match.notes}</span>
              </div>
            )}

            {activeSummary.match.status === 'COMPLETED' && !activeSummary.hasCompleteDamage && (
              <div className="mt-3 flex items-start gap-2 rounded border border-amber-400/35 bg-amber-500/10 p-3 font-mono text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  Damage telemetry unavailable for Match {activeSummary.match.matchNumber} (displayed as N/A — never estimated or invented).
                </span>
              </div>
            )}

            {/* 10-Player Split Team Tables */}
            <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-2">
              {(['ace', 'intrepid'] as const).map((teamId) => {
                const team = state.teams[teamId];
                const teamPlayers = state.players.filter((p) => p.teamId === teamId);
                const teamElims =
                  teamId === 'ace'
                    ? activeSummary.aceEliminations
                    : activeSummary.intrepidEliminations;
                const teamDmg =
                  teamId === 'ace'
                    ? activeSummary.aceDamageDealt
                    : activeSummary.intrepidDamageDealt;

                return (
                  <div
                    key={teamId}
                    className={`overflow-hidden rounded border bg-surface ${
                      teamId === 'ace' ? 'border-ace/40' : 'border-intrepid/40'
                    }`}
                  >
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${
                        teamId === 'ace'
                          ? 'border-ace/30 bg-ace/10'
                          : 'border-intrepid/30 bg-intrepid/10'
                      }`}
                    >
                      <h4
                        className={`font-headline text-xl font-bold uppercase tracking-wider ${
                          teamId === 'ace' ? 'text-ace' : 'text-intrepid'
                        }`}
                      >
                        {team.name}
                      </h4>
                      <div className="font-mono text-xs font-bold text-white">
                        {teamElims ?? 'N/A'} Elims •{' '}
                        {teamDmg !== null ? `${teamDmg.toLocaleString('en-IN')} Dmg` : 'Dmg N/A'}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-xs">
                        <thead>
                          <tr className="border-b border-outline text-[10px] uppercase text-on-surface-muted">
                            <th className="px-3 py-2.5">Player</th>
                            <th className="px-2 py-2.5 text-right">Elims</th>
                            <th className="px-2 py-2.5 text-right">Dmg Dealt</th>
                            <th className="px-2 py-2.5 text-right">Deaths</th>
                            <th className="px-2 py-2.5 text-right">Dmg Taken</th>
                            <th className="px-2 py-2.5 text-right">Assists</th>
                            <th className="px-2 py-2.5 text-right">Survival</th>
                            <th className="px-3 py-2.5 text-right">Rating /10</th>
                          </tr>
                        </thead>
                        <tbody>
                          {teamPlayers.map((player) => {
                            const row = activeSummary.match.playerStats.find(
                              (r) => r.playerId === player.id
                            );
                            const isMvp = activeSummary.match.mvpPlayerIds.includes(player.id);
                            const rating = activeSummary.playerRatings[player.id];

                            return (
                              <tr
                                key={player.id}
                                className="border-b border-white/5 last:border-none hover:bg-white/[0.03]"
                              >
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center gap-2">
                                    <ResilientImage
                                      src={player.avatar}
                                      alt={player.name}
                                      className="h-8 w-8 rounded border border-outline object-cover"
                                    />
                                    <div>
                                      <div className="flex items-center gap-1 font-sans text-xs font-bold text-white">
                                        {player.name}
                                        {isMvp && (
                                          <span
                                            className="inline-flex items-center gap-0.5 rounded bg-gold/20 px-1 py-0.5 font-mono text-[9px] font-bold text-gold"
                                            title="Official Match MVP"
                                          >
                                            <Crown className="h-2.5 w-2.5" /> MVP
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-on-surface-muted">{player.ign}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-2 py-2.5 text-right font-bold tabular-nums text-white">
                                  {row?.eliminations ?? 'N/A'}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-white/90">
                                  {row?.damageDealt !== null && row?.damageDealt !== undefined
                                    ? row.damageDealt.toLocaleString('en-IN')
                                    : 'N/A'}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-on-surface-muted">
                                  {row?.timesEliminated ?? 'N/A'}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-on-surface-muted">
                                  {row?.damageTaken !== null && row?.damageTaken !== undefined
                                    ? row.damageTaken.toLocaleString('en-IN')
                                    : 'N/A'}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-on-surface-muted">
                                  {row?.assists ?? 'N/A'}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-on-surface-muted">
                                  {row?.survivalTimeSeconds !== null && row?.survivalTimeSeconds !== undefined
                                    ? `${row.survivalTimeSeconds}s`
                                    : 'N/A'}
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  {rating ? (
                                    <RatingBadge
                                      score={rating.effectiveScore}
                                      category={rating.category}
                                      ratingObj={rating}
                                      compact
                                    />
                                  ) : (
                                    <span className="text-on-surface-muted">PENDING</span>
                                  )}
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

            {activeSummary.match.screenshots.length > 0 && (
              <div className="mt-5">
                <h5 className="mb-2 flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-on-surface-muted">
                  <ImageIcon className="h-3.5 w-3.5" /> Official Match Screenshots
                </h5>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {activeSummary.match.screenshots.map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt={`Match ${activeSummary.match.matchNumber} screenshot ${i + 1}`}
                      className="max-h-64 w-full rounded border border-outline bg-black/60 object-contain"
                    />
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
