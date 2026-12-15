import { AlertCircle, BarChart3, TrendingUp } from 'lucide-react';
import type {
  GameAnalyticsState,
  GameTeamId,
  MatchSummaryCard,
  TeamAggregatedStats,
} from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';

interface TeamComparisonSectionProps {
  state: GameAnalyticsState;
  teamStats: Record<GameTeamId, TeamAggregatedStats>;
  summaries: MatchSummaryCard[];
}

export function TeamComparisonSection({
  state,
  teamStats,
  summaries,
}: TeamComparisonSectionProps) {
  const ace = teamStats.ace;
  const intrepid = teamStats.intrepid;

  const maxElimScale = Math.max(
    60,
    ...summaries.map((s) => Math.max(s.aceEliminations ?? 0, s.intrepidEliminations ?? 0))
  );

  // SVG line chart dimensions
  const svgW = 640;
  const svgH = 210;
  const padL = 42;
  const padR = 24;
  const padT = 22;
  const padB = 32;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;

  const xForIndex = (idx: number) => padL + (idx / 8) * innerW;
  const yForElim = (val: number) => padT + innerH - (val / maxElimScale) * innerH;

  const buildPolylinePoints = (teamId: GameTeamId) => {
    const pts: string[] = [];
    summaries.forEach((s, idx) => {
      if (s.match.status !== 'COMPLETED' || !s.match.published) return;
      const val = teamId === 'ace' ? s.aceEliminations : s.intrepidEliminations;
      if (val !== null) {
        pts.push(`${xForIndex(idx).toFixed(1)},${yForElim(val).toFixed(1)}`);
      }
    });
    return pts.join(' ');
  };

  const metricRows: {
    label: string;
    aceVal: string;
    intrepidVal: string;
    aceRaw: number | null;
    intrepidRaw: number | null;
    incompleteNote?: string;
  }[] = [
    {
      label: 'Series Match Wins',
      aceVal: String(ace.wins),
      intrepidVal: String(intrepid.wins),
      aceRaw: ace.wins,
      intrepidRaw: intrepid.wins,
    },
    {
      label: 'Total Eliminations',
      aceVal: ace.totalEliminations !== null ? String(ace.totalEliminations) : 'N/A',
      intrepidVal: intrepid.totalEliminations !== null ? String(intrepid.totalEliminations) : 'N/A',
      aceRaw: ace.totalEliminations,
      intrepidRaw: intrepid.totalEliminations,
    },
    {
      label: 'Average Eliminations / Match',
      aceVal:
        ace.avgEliminationsPerMatch !== null ? ace.avgEliminationsPerMatch.toFixed(1) : 'N/A',
      intrepidVal:
        intrepid.avgEliminationsPerMatch !== null
          ? intrepid.avgEliminationsPerMatch.toFixed(1)
          : 'N/A',
      aceRaw: ace.avgEliminationsPerMatch,
      intrepidRaw: intrepid.avgEliminationsPerMatch,
    },
    {
      label: 'Total Damage Dealt',
      aceVal:
        ace.totalDamageDealt !== null ? ace.totalDamageDealt.toLocaleString('en-IN') : 'N/A',
      intrepidVal:
        intrepid.totalDamageDealt !== null
          ? intrepid.totalDamageDealt.toLocaleString('en-IN')
          : 'N/A',
      aceRaw: ace.totalDamageDealt,
      intrepidRaw: intrepid.totalDamageDealt,
      incompleteNote:
        ace.damageSampleMatches < ace.matchesCompleted
          ? `Incomplete telemetry: ${ace.damageSampleMatches}/${ace.matchesCompleted} completed matches recorded`
          : undefined,
    },
    {
      label: 'Average Team Rating (/10)',
      aceVal: ace.avgRating !== null ? `${ace.avgRating.toFixed(1)} / 10` : 'PENDING',
      intrepidVal:
        intrepid.avgRating !== null ? `${intrepid.avgRating.toFixed(1)} / 10` : 'PENDING',
      aceRaw: ace.avgRating,
      intrepidRaw: intrepid.avgRating,
      incompleteNote: `Based on full-telemetry matches (${ace.damageSampleMatches}/${ace.matchesCompleted} rated)`,
    },
    {
      label: 'Official Match MVPs',
      aceVal: String(ace.mvpCount),
      intrepidVal: String(intrepid.mvpCount),
      aceRaw: ace.mvpCount,
      intrepidRaw: intrepid.mvpCount,
    },
  ];

  return (
    <section id="ga-teams" className="space-y-5">
      <div className="border-b border-outline pb-3">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
          HEAD-TO-HEAD COMPARISON • TEAM ACE VS INTREPID
        </p>
        <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
          TEAM COMPARISON ANALYTICS
        </h2>
      </div>

      {/* Horizontal Comparison Bars */}
      <div className="rounded-sm border border-outline bg-surface-card p-5">
        <div className="mb-4 flex items-center justify-between border-b border-outline pb-3">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 bg-ace" />
            <span className="font-headline text-xl font-bold uppercase text-ace">
              {state.teams.ace.name}
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-widest text-on-surface-muted">
            HEAD-TO-HEAD TELEMETRY
          </span>
          <div className="flex items-center gap-2">
            <span className="font-headline text-xl font-bold uppercase text-intrepid">
              {state.teams.intrepid.name}
            </span>
            <span className="h-3 w-3 bg-intrepid" />
          </div>
        </div>

        <div className="space-y-4">
          {metricRows.map((row) => {
            const total =
              row.aceRaw !== null && row.intrepidRaw !== null ? row.aceRaw + row.intrepidRaw : 0;
            const acePct = total > 0 && row.aceRaw !== null ? (row.aceRaw / total) * 100 : 50;
            const intPct = total > 0 ? 100 - acePct : 50;

            return (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-bold text-ace">{row.aceVal}</span>
                  <div className="text-center">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white">
                      {row.label}
                    </span>
                    {row.incompleteNote && (
                      <div className="flex items-center justify-center gap-1 text-[10px] text-amber-300/90">
                        <AlertCircle className="h-2.5 w-2.5" /> {row.incompleteNote}
                      </div>
                    )}
                  </div>
                  <span className="font-bold text-intrepid">{row.intrepidVal}</span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden bg-white/10">
                  <div style={{ width: `${acePct}%` }} className="bg-ace transition-all" />
                  <div style={{ width: `${intPct}%` }} className="bg-intrepid transition-all" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Grouped Bar Chart & Line Chart */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Grouped Bar Chart */}
        <div className="rounded-sm border border-outline bg-surface-card p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-headline text-lg font-bold uppercase text-white">
                <BarChart3 className="h-4 w-4 text-primary" /> Match-by-Match Eliminations
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Grouped team eliminations across Matches 1–9
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[10px] uppercase">
              <span className="text-ace">■ ACE</span>
              <span className="text-intrepid">■ INTREPID</span>
            </div>
          </div>

          <div className="grid grid-cols-9 items-end gap-2 rounded border border-outline bg-black/50 px-3 pb-3 pt-6">
            {summaries.map((s) => {
              const aceH =
                s.aceEliminations !== null
                  ? Math.max(8, Math.round((s.aceEliminations / maxElimScale) * 100))
                  : 0;
              const intH =
                s.intrepidEliminations !== null
                  ? Math.max(8, Math.round((s.intrepidEliminations / maxElimScale) * 100))
                  : 0;

              return (
                <div key={s.match.id} className="flex flex-col items-center gap-1.5">
                  <div className="flex h-36 w-full items-end justify-center gap-1">
                    {s.match.status === 'COMPLETED' && s.match.published ? (
                      <>
                        <div className="flex h-full w-3 flex-col justify-end">
                          <span className="mb-0.5 text-center font-mono text-[9px] text-ace">
                            {s.aceEliminations ?? ''}
                          </span>
                          <div
                            style={{ height: `${aceH}%` }}
                            className="w-full rounded-t-sm bg-ace"
                            title={`M${s.match.matchNumber} Team Ace: ${s.aceEliminations} Elims`}
                          />
                        </div>
                        <div className="flex h-full w-3 flex-col justify-end">
                          <span className="mb-0.5 text-center font-mono text-[9px] text-intrepid">
                            {s.intrepidEliminations ?? ''}
                          </span>
                          <div
                            style={{ height: `${intH}%` }}
                            className="w-full rounded-t-sm bg-intrepid"
                            title={`M${s.match.matchNumber} INTREPID: ${s.intrepidEliminations} Elims`}
                          />
                        </div>
                      </>
                    ) : (
                      <div
                        className={`h-6 w-5 rounded-sm border border-dashed ${
                          s.match.status === 'POSTPONED'
                            ? 'border-amber-400/50 bg-amber-500/10'
                            : 'border-outline-strong bg-white/5'
                        }`}
                        title={`Match ${s.match.matchNumber}: ${s.match.status}`}
                      />
                    )}
                  </div>
                  <span
                    className={`font-mono text-[10px] ${
                      s.match.status === 'POSTPONED' ? 'text-amber-300' : 'text-on-surface-muted'
                    }`}
                  >
                    M{s.match.matchNumber}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* SVG Line Chart */}
        <div className="rounded-sm border border-outline bg-surface-card p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-headline text-lg font-bold uppercase text-white">
                <TrendingUp className="h-4 w-4 text-primary" /> Series Elimination Trajectory
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Match-to-match momentum curve across completed series matches
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              Y: Eliminations • X: Match
            </span>
          </div>

          <div className="rounded border border-outline bg-black/50 p-2">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-48 w-full">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + innerH * (1 - frac);
                const labelVal = Math.round(maxElimScale * frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      fill="#A0A0A0"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {labelVal}
                    </text>
                  </g>
                );
              })}

              {summaries.map((s, idx) => (
                <text
                  key={s.match.id}
                  x={xForIndex(idx)}
                  y={svgH - 8}
                  textAnchor="middle"
                  fill={s.match.status === 'POSTPONED' ? '#FBBF24' : '#A0A0A0'}
                  fontSize="10"
                  fontFamily="monospace"
                >
                  M{s.match.matchNumber}
                </text>
              ))}

              <polyline
                fill="none"
                stroke="#A855F7"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={buildPolylinePoints('ace')}
              />
              <polyline
                fill="none"
                stroke="#EF4444"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={buildPolylinePoints('intrepid')}
              />

              {summaries.map((s, idx) => {
                if (s.match.status !== 'COMPLETED' || !s.match.published) return null;
                return (
                  <g key={`dots-${s.match.id}`}>
                    {s.aceEliminations !== null && (
                      <circle
                        cx={xForIndex(idx)}
                        cy={yForElim(s.aceEliminations)}
                        r="4.5"
                        fill="#A855F7"
                        stroke="#101010"
                        strokeWidth="1.5"
                      >
                        <title>{`M${s.match.matchNumber} Team Ace: ${s.aceEliminations}`}</title>
                      </circle>
                    )}
                    {s.intrepidEliminations !== null && (
                      <circle
                        cx={xForIndex(idx)}
                        cy={yForElim(s.intrepidEliminations)}
                        r="4.5"
                        fill="#EF4444"
                        stroke="#101010"
                        strokeWidth="1.5"
                      >
                        <title>{`M${s.match.matchNumber} INTREPID: ${s.intrepidEliminations}`}</title>
                      </circle>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      {/* Player Contribution Share */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {(['ace', 'intrepid'] as GameTeamId[]).map((teamId) => {
          const team = teamStats[teamId];
          const isAce = teamId === 'ace';
          return (
            <div
              key={teamId}
              className={`rounded-sm border bg-surface-card p-5 ${
                isAce ? 'border-ace/35' : 'border-intrepid/35'
              }`}
            >
              <div className="mb-4 flex items-center justify-between border-b border-outline pb-2.5">
                <h3
                  className={`font-headline text-xl font-bold uppercase tracking-wide ${
                    isAce ? 'text-ace' : 'text-intrepid'
                  }`}
                >
                  {team.team.name} — Player Contribution Share
                </h3>
                <span className="font-mono text-xs text-on-surface-muted">
                  {team.totalEliminations ?? 'N/A'} Total E
                </span>
              </div>

              <div className="space-y-3">
                {team.playerContributions.map((item) => {
                  const pct = item.elimSharePct ?? 0;
                  return (
                    <div key={item.player.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <ResilientImage
                            src={item.player.avatar}
                            alt={item.player.name}
                            className="h-6 w-6 rounded-sm object-cover"
                          />
                          <span className="font-sans font-bold text-white">
                            {item.player.name}
                          </span>
                          <span className="font-mono text-[10px] text-on-surface-muted">
                            ({item.player.ign})
                          </span>
                        </div>
                        <div className="font-mono text-xs text-white">
                          <span className="font-bold">{item.eliminations ?? 'N/A'} E</span>{' '}
                          <span className="text-on-surface-muted">
                            ({item.elimSharePct !== null ? `${item.elimSharePct.toFixed(1)}%` : 'N/A'})
                          </span>
                          {item.damageSharePct !== null && (
                            <span className="ml-2 text-on-surface-muted">
                              • Dmg {item.damageSharePct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden bg-white/10">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full ${isAce ? 'bg-ace' : 'bg-intrepid'}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
