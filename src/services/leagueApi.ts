import staticLeagueSnapshotData from '../data/staticLeagueSnapshot.json';
import staticLiveSessionData from '../data/staticLiveSession.json';
import type { AuctionState, GlobalBidIncrement, TeamId } from '../types/auction';
import type { GameAnalyticsState, GameMatchStatus, GameTeamId } from '../types/gameAnalytics';
import type { LeagueSnapshot } from '../types/league';

export interface LiveAuctionSessionClient {
  tournamentId: string;
  auctionId: string;
  teamAlphaId: string;
  teamBravoId: string;
  version: number;
  canUndo: boolean;
  canRedo: boolean;
  state: AuctionState;
  updatedAt: string;
}

export type LiveAuctionActionClientPayload =
  | { type: 'START_SPIN'; expectedVersion?: number }
  | { type: 'COMPLETE_SPIN'; playerId: string; expectedVersion?: number }
  | { type: 'ENTER_AUCTION'; expectedVersion?: number }
  | { type: 'QUICK_DRAW'; expectedVersion?: number }
  | { type: 'SELECT_INCREMENT'; increment: GlobalBidIncrement; expectedVersion?: number }
  | { type: 'PLACE_BID'; teamId: TeamId; incrementOverride?: GlobalBidIncrement; expectedVersion?: number }
  | { type: 'FINALIZE_SALE'; expectedVersion?: number }
  | { type: 'FORCE_BUY_COIN_FLIP'; winnerId?: TeamId; expectedVersion?: number }
  | { type: 'ACK_SALE'; expectedVersion?: number }
  | { type: 'AUTO_COMPLETE_SQUAD'; expectedVersion?: number }
  | { type: 'PAUSE'; expectedVersion?: number }
  | { type: 'RESUME'; expectedVersion?: number }
  | { type: 'SKIP_PLAYER'; expectedVersion?: number }
  | { type: 'DISMISS_AUTO_BATCH'; expectedVersion?: number }
  | { type: 'RELEASE_PLAYER'; playerId: string; expectedVersion?: number }
  | { type: 'REMOVE_PLAYER'; playerId: string; expectedVersion?: number }
  | { type: 'SAVE_SETUP'; nextState: AuctionState; expectedVersion?: number }
  | { type: 'UPDATE_PLAYER'; playerId: string; updates: { name?: string; avatar?: string }; expectedVersion?: number }
  | { type: 'UPDATE_BRANDING'; title: string; tagline: string; expectedVersion?: number }
  | { type: 'UPDATE_TEAM_INFO'; teamId: TeamId; name: string; captain: string; captainAvatar?: string; expectedVersion?: number }
  | { type: 'RESET'; expectedVersion?: number }
  | { type: 'UNDO'; expectedVersion?: number }
  | { type: 'REDO'; expectedVersion?: number };

export const STATIC_DEMO_WRITE_ERROR =
  'Unavailable in Static Demo: persistent database actions are disabled in this database-free static deployment.';

export function getStaticLeagueSnapshot(): LeagueSnapshot {
  return staticLeagueSnapshotData as unknown as LeagueSnapshot;
}

export function getStaticLiveAuctionSession(tournamentId: string): LiveAuctionSessionClient | null {
  const session = staticLiveSessionData as unknown as LiveAuctionSessionClient;
  return session.tournamentId === tournamentId ? session : null;
}

export async function fetchLeagueSnapshot(): Promise<LeagueSnapshot> {
  return getStaticLeagueSnapshot();
}

export async function fetchLiveAuctionApi(
  tournamentId: string
): Promise<{ session: LiveAuctionSessionClient }> {
  const session = getStaticLiveAuctionSession(tournamentId);
  if (!session) {
    throw new Error(`No archived live session in static snapshot for ${tournamentId}`);
  }
  return { session };
}

export function subscribeLeagueRealtime(_onUpdate: (eventMsg: string) => void): () => void {
  // Database-free static deployment: no EventSource / SSE connections
  return () => { };
}

function rejectStaticWrite(): Promise<never> {
  return Promise.reject(new Error(STATIC_DEMO_WRITE_ERROR));
}

export const dispatchLiveAuctionActionApi = rejectStaticWrite;
export const updateMatchApi = rejectStaticWrite;
export const uploadMediaApi = rejectStaticWrite;

const DEFAULT_GAME_ANALYTICS_RATING_CONFIG = {
  algorithmVersion: 'v1.0',
  minDataWeightPct: 50,
  weights: {
    eliminations: 30,
    damageDealt: 25,
    survivalPlacement: 15,
    assistsContribution: 15,
    survivalEfficiency: 10,
    matchWin: 5,
  },
};

/**
 * Derives GameAnalyticsState strictly from the bundled static LeagueSnapshot
 * with zero invented statistics or network requests.
 */
export function leagueSnapshotToGameAnalyticsState(
  snapshot: LeagueSnapshot,
  tournamentId: string
): GameAnalyticsState {
  const tour =
    snapshot.tournaments.find((t) => t.id === tournamentId) ?? snapshot.tournaments[0];
  const aceTeam = snapshot.teams.find((t) => t.id === 'ace');
  const intrepidTeam = snapshot.teams.find((t) => t.id === 'intrepid');

  const emptyState: GameAnalyticsState = {
    schemaVersion: 2,
    tournamentName: tour?.name ?? 'SheraaAss Premier League',
    gameTitle: tour?.game || 'BGMI',
    formatLabel: tour?.format || 'Best of 9',
    totalMatches: tour?.totalMatches || 9,
    winsToChampionship: tour?.winsToChampionship || 5,
    teams: {
      ace: aceTeam
        ? { id: 'ace', name: aceTeam.name, shortName: aceTeam.shortName, accentHex: aceTeam.accentHex, logo: aceTeam.logo }
        : { id: 'ace', name: 'TEAM ACE', shortName: 'ACE', accentHex: '#A855F7' },
      intrepid: intrepidTeam
        ? { id: 'intrepid', name: intrepidTeam.name, shortName: intrepidTeam.shortName, accentHex: intrepidTeam.accentHex, logo: intrepidTeam.logo }
        : { id: 'intrepid', name: 'INTREPID ESPORTS', shortName: 'INTREPID', accentHex: '#EF4444' },
    },
    players: [],
    matches: [],
    ratingConfig: DEFAULT_GAME_ANALYTICS_RATING_CONFIG,
    ratingVersions: [],
    ratingOverrides: [],
    auditLogs: [],
  };

  if (!tour) return emptyState;

  const rosterByPlayer = new Map<string, { teamId: GameTeamId; role: string }>();
  for (const r of snapshot.rosters.filter((x) => x.tournamentId === tour.id)) {
    if (r.teamId === 'ace' || r.teamId === 'intrepid') {
      rosterByPlayer.set(r.playerId, { teamId: r.teamId, role: r.role });
    }
  }

  const tourMatches = snapshot.matches
    .filter((m) => m.tournamentId === tour.id)
    .sort((a, b) => a.matchNumber - b.matchNumber);

  for (const m of tourMatches) {
    for (const pf of m.performances) {
      if (!rosterByPlayer.has(pf.playerId) && (pf.teamId === 'ace' || pf.teamId === 'intrepid')) {
        rosterByPlayer.set(pf.playerId, { teamId: pf.teamId, role: 'PLAYER' });
      }
    }
  }

  const players = snapshot.players
    .filter((p) => rosterByPlayer.has(p.id))
    .map((p) => {
      const info = rosterByPlayer.get(p.id)!;
      return {
        id: p.id,
        name: p.name,
        ign: p.ign,
        teamId: info.teamId,
        avatar: p.avatar,
        role: info.role === 'CAPTAIN' ? 'Team Captain' : 'Drafted Starter',
      };
    });

  const matches = tourMatches.map((m) => {
    const status: GameMatchStatus =
      m.status === 'COMPLETED'
        ? 'COMPLETED'
        : m.status === 'POSTPONED'
          ? 'POSTPONED'
          : 'UPCOMING';
    const day = (Math.min(3, Math.max(1, Number(m.day) || 1)) as 1 | 2 | 3);
    const winnerId: GameTeamId | null =
      m.winnerTeamId === 'ace' || m.winnerTeamId === 'intrepid' ? m.winnerTeamId : null;

    return {
      id: m.id,
      matchNumber: m.matchNumber,
      day,
      scheduledDayLabel: m.scheduledAt || `Day ${day}`,
      status,
      published: m.published,
      winnerId,
      mvpPlayerIds: m.mvpPlayerIds ?? [],
      date: m.scheduledAt || '',
      notes: m.notes || '',
      screenshots: m.screenshots ?? [],
      playerStats: players.map((pl) => {
        const perf = m.performances.find((pf) => pf.playerId === pl.id);
        return {
          playerId: pl.id,
          eliminations: perf?.eliminations ?? null,
          damageDealt: perf?.damageDealt ?? null,
          timesEliminated: perf?.timesEliminated ?? null,
          damageTaken: perf?.damageTaken ?? null,
          assists: perf?.assists ?? null,
          survivalTimeSeconds: perf?.survivalTimeSeconds ?? null,
          placementContribution: perf?.placementContribution ?? null,
        };
      }),
    };
  });

  return {
    ...emptyState,
    players,
    matches,
  };
}
