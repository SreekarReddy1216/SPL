import type { AuctionState, GlobalBidIncrement, TeamId } from '../types/auction';
import type { GameAnalyticsState, GameMatchStatus, GameTeamId } from '../types/gameAnalytics';
import type { AuthUser, LeagueSnapshot } from '../types/league';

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

const AUTH_TOKEN_KEY = 'sapl_admin_session_token';

export function getStoredAuthToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const auth = token !== undefined ? token : getStoredAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (auth) {
    headers['Authorization'] = `Bearer ${auth}`;
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : { error: await res.text() };

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed with HTTP ${res.status}`) as Error & {
      status?: number;
      payload?: any;
    };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export async function fetchLeagueSnapshot(): Promise<LeagueSnapshot> {
  return apiRequest<LeagueSnapshot>('/api/league/snapshot');
}

export function subscribeLeagueRealtime(onUpdate: (eventMsg: string) => void): () => void {
  if (typeof window === 'undefined') {
    return () => { };
  }

  let closed = false;
  let pollTimer: number | null = null;
  let consecutiveErrors = 0;

  const startFallbackPolling = () => {
    if (pollTimer !== null || closed) return;
    pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        onUpdate('Syncing latest league snapshot');
      }
    }, 10_000);
  };

  const stopFallbackPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      onUpdate('Refreshed active tab telemetry');
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  let source: EventSource | null = null;
  if (typeof EventSource !== 'undefined') {
    source = new EventSource('/api/events');
    source.onopen = () => {
      consecutiveErrors = 0;
      stopFallbackPolling();
    };
    source.onmessage = (ev) => {
      consecutiveErrors = 0;
      stopFallbackPolling();
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.type && parsed.type !== 'league:connected') {
          onUpdate(parsed.message || 'League updated');
        }
      } catch {
        // ignore malformed messages
      }
    };
    source.onerror = () => {
      consecutiveErrors += 1;
      // On serverless runtimes (e.g. Vercel) SSE closes between invocations; fall back gracefully to visibility-aware polling
      if (consecutiveErrors >= 2) {
        startFallbackPolling();
      }
    };
  } else {
    startFallbackPolling();
  }

  return () => {
    closed = true;
    stopFallbackPolling();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    source?.close();
  };
}

export async function loginAdmin(username: string, password: string): Promise<{ user: AuthUser; token: string }> {
  const res = await apiRequest<{ user: AuthUser; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredAuthToken(res.token);
  return res;
}

export async function logoutAdmin(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } finally {
    setStoredAuthToken(null);
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const res = await apiRequest<{ user: AuthUser | null }>('/api/auth/me');
    return res.user;
  } catch {
    return null;
  }
}

export async function createTeamApi(payload: any): Promise<{ teamId: string; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/teams', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateTeamApi(id: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/teams/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function createTournamentApi(payload: any): Promise<{ tournamentId: string; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/tournaments', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateTournamentApi(id: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/tournaments/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function assignCaptainApi(tournamentId: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/tournaments/${tournamentId}/captains`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function registerPlayerApi(payload: any): Promise<{ playerId: string; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/players', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updatePlayerApi(id: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/players/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function createAuctionApi(payload: any): Promise<{ auctionId: string; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/auctions', { method: 'POST', body: JSON.stringify(payload) });
}

export async function addAuctionLotApi(auctionId: string, payload: any): Promise<{ lotId: string; snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/auctions/${auctionId}/lots`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function transactAuctionLotApi(auctionId: string, lotId: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/auctions/${auctionId}/lots/${lotId}/transact`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function createMatchApi(payload: any): Promise<{ matchId: string; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/matches', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateMatchApi(matchId: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/matches/${matchId}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function updateValuationRulesApi(payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest('/api/valuation-rules', { method: 'PUT', body: JSON.stringify(payload) });
}

export async function reviewValuationApi(id: string, payload: any): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/valuations/${id}/review`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function recalculateValuationsApi(tournamentId?: string): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest('/api/valuations/recalculate', { method: 'POST', body: JSON.stringify({ tournamentId }) });
}

export async function setOverallTournamentMvpApi(
  tournamentId: string,
  playerId: string | null
): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/tournaments/${tournamentId}/overall-mvp`, {
    method: 'POST',
    body: JSON.stringify({ playerId }),
  });
}

export async function overridePlayerMarketPriceApi(
  playerId: string,
  payload: { overridePriceInr: number; reason: string; tournamentId?: string }
): Promise<{ snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/players/${playerId}/market-override`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function checkDbIntegrityApi(): Promise<any> {
  return apiRequest('/api/admin/db/integrity');
}

export async function fetchDbBackupBundleApi(): Promise<any> {
  return apiRequest('/api/admin/db/backup');
}

export async function restoreDbBackupBundleApi(bundle: unknown): Promise<{ report: any; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/admin/db/restore', { method: 'POST', body: JSON.stringify(bundle) });
}

export async function fetchLiveAuctionApi(tournamentId: string): Promise<{ session: LiveAuctionSessionClient }> {
  return apiRequest(`/api/tournaments/${tournamentId}/live-auction`);
}

export async function dispatchLiveAuctionActionApi(
  tournamentId: string,
  payload: LiveAuctionActionClientPayload
): Promise<{ session: LiveAuctionSessionClient; snapshot: LeagueSnapshot }> {
  return apiRequest(`/api/tournaments/${tournamentId}/live-auction/action`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadMediaApi(
  dataUrl: string,
  originalName?: string
): Promise<{ id: string; url: string; mimeType: string; sizeBytes: number; deduplicated?: boolean }> {
  return apiRequest('/api/media/upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, originalName }),
  });
}

export async function fetchDiskBackupsApi(): Promise<{
  backups: Array<{ filename: string; createdAt: string; reason: string; sizeBytes: number; schemaVersion: number }>;
}> {
  return apiRequest('/api/admin/db/backups');
}

export async function restoreDiskBackupFileApi(filename: string): Promise<{ report: any; snapshot: LeagueSnapshot }> {
  return apiRequest('/api/admin/db/restore-file', {
    method: 'POST',
    body: JSON.stringify({ filename }),
  });
}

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
 * Derives GameAnalyticsState strictly from authoritative SQLite LeagueSnapshot
 * with zero static seed fallbacks or stale hardcoded players.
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
    formatLabel: tour?.format || 'Best of 7',
    totalMatches: tour?.totalMatches || 7,
    winsToChampionship: tour?.winsToChampionship || 4,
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

  // Also include players who have recorded match telemetry in this tournament even if roster changed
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
          : m.status === 'NOT_PLAYED'
            ? 'NOT_PLAYED'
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
