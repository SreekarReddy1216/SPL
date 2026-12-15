import { AlertTriangle, Clock, Crown, Download, History } from 'lucide-react';
import type { GameAnalyticsState, MatchSummaryCard } from '../../types/gameAnalytics';

interface MatchHistorySectionProps {
  state: GameAnalyticsState;
  summaries: MatchSummaryCard[];
  onSelectMatch: (matchId: string) => void;
  onDownloadCsv: (type: 'matches' | 'players' | 'leaderboard' | 'teams') => void;
}

export function MatchHistorySection({
  state,
  summaries,
  onSelectMatch,
  onDownloadCsv,
}: MatchHistorySectionProps) {
  const historyItems = [...summaries]
    .filter((s) => s.match.status === 'COMPLETED' || s.match.status === 'POSTPONED')
    .sort((a, b) => b.match.matchNumber - a.match.matchNumber);

  return (
    <section id="ga-history" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-outline pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-on-surface-muted">
            CHRONOLOGICAL TOURNAMENT FEED & EXPORTS
          </p>
          <h2 className="flex items-center gap-2 font-headline text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">
            <History className="h-5 w-5 text-primary" /> MATCH HISTORY & CSV EXPORTS
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onDownloadCsv('matches')}
            className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-white hover:border-white/40"
          >
            <Download className="h-3 w-3 text-primary" /> Matches CSV
          </button>
          <button
            type="button"
            onClick={() => onDownloadCsv('players')}
            className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-white hover:border-white/40"
          >
            <Download className="h-3 w-3 text-primary" /> Players CSV
          </button>
          <button
            type="button"
            onClick={() => onDownloadCsv('leaderboard')}
            className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-white hover:border-white/40"
          >
            <Download className="h-3 w-3 text-primary" /> Leaderboard CSV
          </button>
          <button
            type="button"
            onClick={() => onDownloadCsv('teams')}
            className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-white hover:border-white/40"
          >
            <Download className="h-3 w-3 text-primary" /> Teams CSV
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {historyItems.map((item) => {
          const isPostponed = item.match.status === 'POSTPONED';
          const isAce = item.match.winnerId === 'ace';

          return (
            <button
              key={item.match.id}
              type="button"
              onClick={() => onSelectMatch(item.match.id)}
              className="flex w-full flex-col justify-between gap-3 rounded-sm border border-outline bg-surface-card p-4 text-left transition hover:border-white/30 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-headline text-xl font-bold uppercase text-white">
                    Match {item.match.matchNumber}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      isPostponed
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                        : isAce
                        ? 'border-ace/50 bg-ace/15 text-ace'
                        : 'border-intrepid/50 bg-intrepid/15 text-intrepid'
                    }`}
                  >
                    {isPostponed && <AlertTriangle className="h-3 w-3" />}
                    {isPostponed
                      ? 'POSTPONED'
                      : item.match.winnerId
                      ? `${state.teams[item.match.winnerId].name} WON`
                      : 'COMPLETED'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-on-surface-muted">
                    <Clock className="h-3 w-3" /> {item.match.date || `Day ${item.match.day}`}
                  </span>
                </div>
                {item.match.notes && (
                  <p className="font-body text-sm text-on-surface-muted">{item.match.notes}</p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-5 font-mono text-xs">
                {item.match.status === 'COMPLETED' ? (
                  <>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">ELIMS (ACE – INT)</div>
                      <div className="text-sm font-bold text-white">
                        {item.aceEliminations ?? 'N/A'} – {item.intrepidEliminations ?? 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">DAMAGE</div>
                      <div className="text-sm font-bold text-white">
                        {item.totalDamageDealt !== null
                          ? item.totalDamageDealt.toLocaleString('en-IN')
                          : 'N/A'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-on-surface-muted">MVP</div>
                      <div className="flex items-center gap-1 font-bold text-gold">
                        {item.mvpPlayers.length > 0 ? (
                          <>
                            <Crown className="h-3 w-3" />
                            {item.mvpPlayers.map((p) => p.name).join(', ')}
                          </>
                        ) : (
                          <span className="text-on-surface-muted">N/A</span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <span className="font-mono text-xs font-bold uppercase text-amber-300">
                    Rescheduled
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
