import { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AdminWorkspace } from '../components/gameAnalytics/AdminWorkspace';
import { AdvancedAnalyticsWorkspace } from '../components/gameAnalytics/AdvancedAnalyticsWorkspace';
import { LeaderboardsSection } from '../components/gameAnalytics/LeaderboardsSection';
import { MatchCentreSection } from '../components/gameAnalytics/MatchCentreSection';
import { MatchHistorySection } from '../components/gameAnalytics/MatchHistorySection';
import { PlayerStatsSection } from '../components/gameAnalytics/PlayerStatsSection';
import { SeriesOverviewSection } from '../components/gameAnalytics/SeriesOverviewSection';
import { TeamComparisonSection } from '../components/gameAnalytics/TeamComparisonSection';
import {
  computeAdvancedAnalytics,
  computeLeaderboard,
  computeMatchSummaries,
  computePlayerStats,
  computeSeriesOverview,
  computeTeamComparison,
  exportLeaderboardCSV,
  exportMatchesCSV,
  exportPlayerStatsCSV,
  exportTeamAnalyticsCSV,
} from '../engine/gameAnalyticsEngine';
import type { GameAnalyticsState } from '../types/gameAnalytics';

interface GameAnalyticsPageProps {
  state: GameAnalyticsState;
  onUpdateState: (next: GameAnalyticsState) => void;
  onResetAll: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PUBLIC_NAV_ITEMS = [
  { id: 'ga-overview', label: 'Overview' },
  { id: 'ga-matches', label: 'Match Centre' },
  { id: 'ga-players', label: 'Players' },
  { id: 'ga-leaderboards', label: 'Leaderboards' },
  { id: 'ga-teams', label: 'Team Comparison' },
  { id: 'ga-advanced', label: 'Advanced Analytics' },
  { id: 'ga-history', label: 'Match History' },
];

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function GameAnalyticsPage({
  state,
  onUpdateState,
  onResetAll,
  onNotify,
}: GameAnalyticsPageProps) {
  const [activeNavId, setActiveNavId] = useState<string>('ga-overview');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [adminMode, setAdminMode] = useState<boolean>(false);

  const overview = useMemo(() => computeSeriesOverview(state), [state]);
  const summaries = useMemo(() => computeMatchSummaries(state), [state]);
  const playerStats = useMemo(() => computePlayerStats(state), [state]);
  const overallLeaderboard = useMemo(
    () => computeLeaderboard(state, { scope: 'overall', sortBy: 'eliminations' }),
    [state]
  );
  const teamStats = useMemo(() => computeTeamComparison(state), [state]);
  const advanced = useMemo(() => computeAdvancedAnalytics(state), [state]);

  const scrollToSection = (id: string) => {
    setActiveNavId(id);
    if (adminMode) setAdminMode(false);
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  const handleSelectMatchAndScroll = (matchId: string | null) => {
    setSelectedMatchId(matchId);
    if (matchId) {
      scrollToSection('ga-matches');
    }
  };

  const handleDownloadCsv = (type: 'matches' | 'players' | 'leaderboard' | 'teams') => {
    if (type === 'matches') {
      triggerCsvDownload('team-ace-vs-intrepid-matches.csv', exportMatchesCSV(state));
    } else if (type === 'players') {
      triggerCsvDownload('team-ace-vs-intrepid-players.csv', exportPlayerStatsCSV(state));
    } else if (type === 'leaderboard') {
      triggerCsvDownload('team-ace-vs-intrepid-leaderboard.csv', exportLeaderboardCSV(state));
    } else {
      triggerCsvDownload('team-ace-vs-intrepid-teams.csv', exportTeamAnalyticsCSV(state));
    }
    onNotify('success', `Exported ${type} CSV report.`);
  };

  return (
    <div className="space-y-8 pb-14">
      {/* Compact Sticky Sub-Navigation (7 Public Sections + Separate Private Admin Toggle) */}
      <div className="sticky top-[57px] z-30 rounded-sm border border-outline bg-surface-secondary/95 px-3 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-3">
          <nav
            aria-label="Game Analytics Sections"
            className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0"
          >
            {PUBLIC_NAV_ITEMS.map((item) => {
              const isActive = !adminMode && activeNavId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`shrink-0 rounded-sm px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                    isActive
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-muted hover:bg-surface-card hover:text-on-surface'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Separate Organizer Admin Entry (Distinct from public navigation) */}
          <button
            type="button"
            onClick={() => setAdminMode((prev) => !prev)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors ${
              adminMode
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-strong bg-surface-card text-on-surface-muted hover:border-primary hover:text-on-surface'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{adminMode ? 'Close Admin' : 'Organizer Admin'}</span>
          </button>
        </div>
      </div>

      {adminMode ? (
        <AdminWorkspace
          state={state}
          onUpdateState={onUpdateState}
          onResetAll={onResetAll}
          onNotify={onNotify}
          onCloseAdmin={() => setAdminMode(false)}
        />
      ) : (
        <div className="space-y-12">
          {/* 1. Cinematic Broadcast Header & Tournament Overview */}
          <SeriesOverviewSection
            state={state}
            overview={overview}
            summaries={summaries}
            onSelectMatch={(matchId) => handleSelectMatchAndScroll(matchId)}
          />

          {/* 2. Match Centre & Expandable Detailed Scorecards */}
          <MatchCentreSection
            state={state}
            summaries={summaries}
            selectedMatchId={selectedMatchId}
            onSelectMatch={setSelectedMatchId}
          />

          {/* 3. Player Directory & Individual Profiles */}
          <PlayerStatsSection
            state={state}
            playerStats={playerStats}
            leaderboard={overallLeaderboard}
          />

          {/* 4. Player Leaderboards */}
          <LeaderboardsSection state={state} />

          {/* 5. Team Comparison */}
          <TeamComparisonSection
            state={state}
            teamStats={teamStats}
            summaries={summaries}
          />

          {/* 6. Advanced Analytics Workspace */}
          <AdvancedAnalyticsWorkspace
            state={state}
            playerStats={playerStats}
            teamStats={teamStats}
            summaries={summaries}
            advanced={advanced}
          />

          {/* 7. Match History & CSV Exports */}
          <MatchHistorySection
            state={state}
            summaries={summaries}
            onSelectMatch={(matchId) => handleSelectMatchAndScroll(matchId)}
            onDownloadCsv={handleDownloadCsv}
          />
        </div>
      )}
    </div>
  );
}
