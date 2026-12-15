import { createInitialGameAnalyticsState } from '../data/gameAnalyticsSeed';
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
const CR = 10_000_000;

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

/**
 * Fallback read-only snapshot used ONLY when the frontend is opened without a running backend API
 * (e.g., static preview deploy). Preserves exact verified Season 1 records.
 */
export function buildStaticFallbackSnapshot(): LeagueSnapshot {
  const ga = createInitialGameAnalyticsState();
  const now = '2026-12-14T12:00:00.000Z';
  const baseByPlayer: Record<string, { tier: 'ELITE' | 'PRO' | 'UNDERGODS' | 'CAPTAIN'; base: number; final: number; method: string; role: 'CAPTAIN' | 'DRAFTED' }> = {
    player_vansh: { tier: 'PRO', base: 10 * CR, final: 10 * CR, method: 'AUTO_SOLD_BASE_PRICE', role: 'DRAFTED' },
    player_prashanth: { tier: 'UNDERGODS', base: 5 * CR, final: 7 * CR, method: 'NORMAL_SOLD', role: 'DRAFTED' },
    player_sreekar: { tier: 'ELITE', base: 20 * CR, final: 20 * CR, method: 'AUTO_SOLD_BASE_PRICE', role: 'DRAFTED' },
    player_arpit: { tier: 'CAPTAIN', base: 15 * CR, final: 0, method: '', role: 'CAPTAIN' },
    player_sai: { tier: 'PRO', base: 15 * CR, final: 15 * CR, method: 'AUTO_SOLD_BASE_PRICE', role: 'DRAFTED' },
    player_ajay: { tier: 'CAPTAIN', base: 15 * CR, final: 0, method: '', role: 'CAPTAIN' },
    player_ankur: { tier: 'ELITE', base: 25 * CR, final: 44 * CR, method: 'NORMAL_SOLD', role: 'DRAFTED' },
    player_manish: { tier: 'UNDERGODS', base: 8 * CR, final: 17 * CR, method: 'NORMAL_SOLD', role: 'DRAFTED' },
    player_harsh: { tier: 'PRO', base: 10 * CR, final: 22 * CR, method: 'NORMAL_SOLD', role: 'DRAFTED' },
    player_deepak: { tier: 'UNDERGODS', base: 5 * CR, final: 10 * CR, method: 'NORMAL_SOLD', role: 'DRAFTED' },
  };

  const tourId = 'tour_spl_s1';
  const auctionId = 'auc_spl_s1';

  return {
    backendConnected: false,
    serverTime: new Date().toISOString(),
    activeTournamentId: tourId,
    rules: {
      id: 'default_rules',
      minChangePct: -20,
      maxChangePct: 35,
      elimWeight: 40,
      priorRecordWeight: 25,
      matchMvpWeight: 15,
      overallMvpWeight: 20,
      minMatchesFullWeight: 4,
      smoothingFactor: 0.65,
      stepInr: 5_000_000,
      minFloorInr: 5 * CR,
      maxCapInr: 60 * CR,
      updatedAt: now,
    },
    players: ga.players.map((p) => ({
      id: p.id,
      name: p.name,
      ign: p.ign,
      avatar: p.avatar,
      tierLabel: baseByPlayer[p.id].tier,
      initialBasePriceInr: baseByPlayer[p.id].base,
      currentBasePriceInr: baseByPlayer[p.id].base,
      createdAt: now,
      updatedAt: now,
    })),
    teams: [
      { id: 'ace', name: 'TEAM ACE', shortName: 'ACE', accentHex: '#A855F7' },
      { id: 'intrepid', name: 'INTREPID ESPORTS', shortName: 'INTREPID', accentHex: '#EF4444' },
    ],
    tournaments: [
      {
        id: tourId,
        name: 'SheraaAss Premier League — Team Ace vs INTREPID ESPORTS',
        season: 'Season 1',
        game: 'BGMI',
        format: 'Best of 9 • First to 5 Wins',
        startDate: '2026-12-13',
        endDate: '2026-12-15',
        status: 'LIVE',
        published: true,
        winsToChampionship: 5,
        totalMatches: 9,
        defaultPurseInr: 100 * CR,
        maxDraftedPerTeam: 4,
        championTeamId: null,
        overallMvpPlayerId: null,
        createdAt: now,
      },
    ],
    tournamentTeams: [
      { id: 'tt_s1_ace', tournamentId: tourId, teamId: 'ace', captainPlayerId: 'player_arpit', budgetInr: 100 * CR, spentInr: 52 * CR },
      { id: 'tt_s1_intrepid', tournamentId: tourId, teamId: 'intrepid', captainPlayerId: 'player_ajay', budgetInr: 100 * CR, spentInr: 93 * CR },
    ],
    captainHistory: [
      { id: 'ch_s1_ace', tournamentId: tourId, teamId: 'ace', playerId: 'player_arpit', assignedAt: now, notes: 'Season 1 Captain' },
      { id: 'ch_s1_int', tournamentId: tourId, teamId: 'intrepid', playerId: 'player_ajay', assignedAt: now, notes: 'Season 1 Captain' },
    ],
    auctions: [{ id: auctionId, tournamentId: tourId, name: 'Season 1 Main Player Auction', status: 'COMPLETED', createdAt: now, completedAt: now }],
    auctionLots: ga.players
      .filter((p) => baseByPlayer[p.id].role === 'DRAFTED')
      .map((p) => ({
        id: `lot_s1_${p.id}`,
        auctionId,
        tournamentId: tourId,
        playerId: p.id,
        basePriceInr: baseByPlayer[p.id].base,
        status: 'SOLD' as const,
        winningTeamId: p.teamId,
        purchasedByCaptainId: p.teamId === 'ace' ? 'player_arpit' : 'player_ajay',
        purchasePriceInr: baseByPlayer[p.id].final,
        method: baseByPlayer[p.id].method,
        notes: 'Verified Season 1 auction screenshot outcome',
        updatedAt: now,
      })),
    rosters: ga.players.map((p) => ({
      id: `ros_s1_${p.id}`,
      tournamentId: tourId,
      tournamentTeamId: p.teamId === 'ace' ? 'tt_s1_ace' : 'tt_s1_intrepid',
      teamId: p.teamId,
      playerId: p.id,
      role: baseByPlayer[p.id].role,
      auctionBasePriceInr: baseByPlayer[p.id].base,
      purchasePriceInr: baseByPlayer[p.id].role === 'CAPTAIN' ? 0 : baseByPlayer[p.id].final,
      acquiredAt: now,
    })),
    matches: ga.matches.map((m) => ({
      id: m.id,
      tournamentId: tourId,
      matchNumber: m.matchNumber,
      day: m.day,
      scheduledAt: m.date,
      format: 'BGMI Classic',
      status: m.status,
      published: m.published,
      teamAId: 'ace',
      teamBId: 'intrepid',
      winnerTeamId: m.winnerId,
      notes: m.notes,
      screenshots: m.screenshots,
      mvpPlayerIds: m.mvpPlayerIds,
      performances: m.playerStats.map((ps) => {
        const pl = ga.players.find((x) => x.id === ps.playerId)!;
        return {
          id: `perf_${m.id}_${ps.playerId}`,
          matchId: m.id,
          tournamentId: tourId,
          playerId: ps.playerId,
          teamId: pl.teamId,
          eliminations: ps.eliminations,
          damageDealt: ps.damageDealt,
          damageTaken: ps.damageTaken,
          timesEliminated: ps.timesEliminated,
          assists: ps.assists,
          survivalTimeSeconds: ps.survivalTimeSeconds,
          placementContribution: ps.placementContribution,
          matchRating: null,
          ratingStatus: 'PENDING' as const,
          recordedAt: now,
        };
      }),
    })),
    valuations: [],
    auditLogs: [],
    auctionBids: [],
    auctionEvents: [],
  };
}

export async function fetchLeagueSnapshot(): Promise<LeagueSnapshot> {
  try {
    return await apiRequest<LeagueSnapshot>('/api/league/snapshot');
  } catch {
    return buildStaticFallbackSnapshot();
  }
}

export function subscribeLeagueRealtime(onUpdate: (eventMsg: string) => void): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => { };
  }
  const source = new EventSource('/api/events');
  source.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data);
      if (parsed.type && parsed.type !== 'league:connected') {
        onUpdate(parsed.message || 'League updated');
      }
    } catch {
      // ignore malformed messages
    }
  };
  return () => {
    source.close();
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

/**
 * Derives GameAnalyticsState directly from SQLite LeagueSnapshot so Match Centre,
 * Player Telemetry, Leaderboards, and Scorecards use the single backend source of truth.
 */
export function leagueSnapshotToGameAnalyticsState(
  snapshot: LeagueSnapshot,
  tournamentId: string
): GameAnalyticsState {
  const base = createInitialGameAnalyticsState();
  const tour =
    snapshot.tournaments.find((t) => t.id === tournamentId) ?? snapshot.tournaments[0];
  if (!tour) return base;

  const rosterTeamByPlayer = new Map<string, GameTeamId>();
  for (const r of snapshot.rosters.filter((x) => x.tournamentId === tour.id)) {
    if (r.teamId === 'ace' || r.teamId === 'intrepid') {
      rosterTeamByPlayer.set(r.playerId, r.teamId);
    }
  }
  const aceTeam = snapshot.teams.find((t) => t.id === 'ace');
  const intrepidTeam = snapshot.teams.find((t) => t.id === 'intrepid');

  const players = snapshot.players
    .filter((p) => rosterTeamByPlayer.has(p.id) || base.players.some((bp) => bp.id === p.id))
    .map((p) => {
      const seedPl = base.players.find((bp) => bp.id === p.id);
      const teamId: GameTeamId = rosterTeamByPlayer.get(p.id) ?? seedPl?.teamId ?? 'ace';
      return {
        id: p.id,
        name: p.name,
        ign: p.ign,
        teamId,
        avatar: p.avatar,
        role: seedPl?.role,
      };
    });

  const tourMatches = snapshot.matches
    .filter((m) => m.tournamentId === tour.id)
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const matches = tourMatches.map((m) => {
    const status: GameMatchStatus =
      m.status === 'COMPLETED'
        ? 'COMPLETED'
        : m.status === 'POSTPONED'
          ? 'POSTPONED'
          : 'UPCOMING';
    const day = (Math.min(3, Math.max(1, Number(m.day) || 1)) as 1 | 2 | 3);
    const seedMatch = base.matches.find((sm) => sm.matchNumber === m.matchNumber);
    const winnerId: GameTeamId | null =
      m.winnerTeamId === 'ace' || m.winnerTeamId === 'intrepid' ? m.winnerTeamId : null;

    return {
      id: m.id,
      matchNumber: m.matchNumber,
      day,
      scheduledDayLabel: m.scheduledAt || seedMatch?.scheduledDayLabel || `Day ${day}`,
      status,
      published: m.published,
      winnerId,
      mvpPlayerIds: m.mvpPlayerIds ?? [],
      date: m.scheduledAt || seedMatch?.date || '',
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
    ...base,
    tournamentName: tour.name,
    gameTitle: tour.game || 'BGMI',
    formatLabel: tour.format || `Best of ${tour.totalMatches}`,
    totalMatches: tour.totalMatches || 9,
    winsToChampionship: tour.winsToChampionship || 5,
    teams: {
      ace: aceTeam
        ? { ...base.teams.ace, name: aceTeam.name, shortName: aceTeam.shortName, accentHex: aceTeam.accentHex, logo: aceTeam.logo }
        : base.teams.ace,
      intrepid: intrepidTeam
        ? { ...base.teams.intrepid, name: intrepidTeam.name, shortName: intrepidTeam.shortName, accentHex: intrepidTeam.accentHex, logo: intrepidTeam.logo }
        : base.teams.intrepid,
    },
    players,
    matches: matches.length > 0 ? matches : base.matches,
  };
}
