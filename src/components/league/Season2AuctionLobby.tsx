import { useMemo, useState } from 'react';
import {
  Crown,
  Filter,
  Gavel,
  Search,
  Shield,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  buildAuctionLobbyProfiles,
  type AuctionPlayerProfile,
} from '../../engine/auctionProfileEngine';
import {
  formatCroresShort,
  formatTournamentDate,
  getCanonicalTournamentComputed,
} from '../../engine/leagueAnalytics';
import type { AuctionState } from '../../types/auction';
import type { LeagueSnapshot } from '../../types/league';
import { getSeason2TierMeta } from '../../engine/season2Economy';
import { DEFAULT_SOUND_SETTINGS } from '../../data/defaultState';
import { PlayerIntroReveal } from '../PlayerIntroReveal';
import { ResilientImage } from '../ResilientImage';
import { StatusNotice, StatusPill } from '../ui/BroadcastPrimitives';

interface Season2AuctionLobbyProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  liveAuctionState?: AuctionState | null;
  onSelectPlayerModal: (playerId: string) => void;
  onSelectTeam?: (teamId: string) => void;
  onOpenInteractiveArena: () => void;
}

type SortKey =
  | 'rating_desc'
  | 'elims_desc'
  | 'kpm_desc'
  | 'mvp_desc'
  | 'base_asc'
  | 'base_desc';

function formatDurationSeconds(sec: number | null): string {
  if (sec === null) return 'N/A';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export function Season2AuctionLobby({
  snapshot,
  selectedTournamentId,
  liveAuctionState,
  onSelectPlayerModal,
  onSelectTeam,
  onOpenInteractiveArena,
}: Season2AuctionLobbyProps) {
  const tour =
    snapshot.tournaments.find((t) => t.id === selectedTournamentId) ?? snapshot.tournaments[0];
  const auctions = snapshot.auctions.filter((a) => a.tournamentId === selectedTournamentId);
  const primaryAuction = auctions[0] ?? null;

  const canonical = useMemo(
    () => getCanonicalTournamentComputed(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );

  const profiles = useMemo(
    () => buildAuctionLobbyProfiles(snapshot, selectedTournamentId),
    [snapshot, selectedTournamentId]
  );

  const captainProfiles = useMemo(
    () => profiles.filter((p) => p.isCaptainInTournament),
    [profiles]
  );
  const draftPoolProfiles = useMemo(
    () => profiles.filter((p) => !p.isCaptainInTournament),
    [profiles]
  );

  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(
    () => liveAuctionState?.activePlayerId ?? draftPoolProfiles[0]?.player.id ?? ''
  );
  const [introPreviewOpen, setIntroPreviewOpen] = useState(false);

  // Filters (Section 5)
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [ratingFilter, setRatingFilter] = useState<'ALL' | '80' | '50' | '35'>('ALL');
  const [elimRankFilter, setElimRankFilter] = useState<'ALL' | '3' | '5'>('ALL');
  const [kpmFilter, setKpmFilter] = useState<'ALL' | '12' | '9'>('ALL');
  const [kdFilter, setKdFilter] = useState<'ALL' | '1.2' | '1.0'>('ALL');
  const [mvpFilter, setMvpFilter] = useState<'ALL' | 'MATCH_MVP' | 'OVERALL_MVP'>('ALL');
  const [baseFilter, setBaseFilter] = useState<'ALL' | 'LOW_10' | 'MID_10_20' | 'HIGH_20'>('ALL');
  const [perfTrendFilter, setPerfTrendFilter] = useState<'ALL' | 'RISING' | 'FALLING'>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('rating_desc');

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = draftPoolProfiles.filter((p) => {
      if (
        q &&
        !p.player.name.toLowerCase().includes(q) &&
        !p.player.ign.toLowerCase().includes(q) &&
        !(p.previousTeam?.name.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      if (tierFilter !== 'ALL' && p.player.tierLabel !== tierFilter) return false;
      if (ratingFilter !== 'ALL' && p.ratings.overallRating < Number(ratingFilter)) return false;
      if (elimRankFilter !== 'ALL' && p.rankings.eliminationRank > Number(elimRankFilter)) return false;
      if (kpmFilter !== 'ALL' && (p.careerStats.kpm ?? 0) < Number(kpmFilter)) return false;
      if (kdFilter !== 'ALL' && (p.careerStats.kdRatio ?? -1) < Number(kdFilter)) return false;
      if (mvpFilter === 'MATCH_MVP' && p.careerStats.matchMvps === 0) return false;
      if (mvpFilter === 'OVERALL_MVP' && p.careerStats.overallTournamentMvps === 0) return false;
      if (baseFilter === 'LOW_10' && p.valuation.season2OpeningBaseInr > 100_000_000) return false;
      if (
        baseFilter === 'MID_10_20' &&
        (p.valuation.season2OpeningBaseInr <= 100_000_000 ||
          p.valuation.season2OpeningBaseInr > 200_000_000)
      ) {
        return false;
      }
      if (baseFilter === 'HIGH_20' && p.valuation.season2OpeningBaseInr <= 200_000_000) return false;
      if (perfTrendFilter === 'RISING' && p.valuation.trend !== 'RISING') return false;
      if (perfTrendFilter === 'FALLING' && p.valuation.trend !== 'FALLING') return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'elims_desc') {
        return (b.careerStats.totalElims ?? -1) - (a.careerStats.totalElims ?? -1);
      }
      if (sortBy === 'kpm_desc') {
        return (b.careerStats.kpm ?? -1) - (a.careerStats.kpm ?? -1);
      }
      if (sortBy === 'mvp_desc') {
        const diff =
          b.careerStats.matchMvps +
          b.careerStats.overallTournamentMvps * 2 -
          (a.careerStats.matchMvps + a.careerStats.overallTournamentMvps * 2);
        return diff !== 0 ? diff : b.ratings.overallRating - a.ratings.overallRating;
      }
      if (sortBy === 'base_asc') {
        return a.valuation.season2OpeningBaseInr - b.valuation.season2OpeningBaseInr;
      }
      if (sortBy === 'base_desc') {
        return b.valuation.season2OpeningBaseInr - a.valuation.season2OpeningBaseInr;
      }
      return b.ratings.overallRating - a.ratings.overallRating;
    });
  }, [
    draftPoolProfiles,
    search,
    tierFilter,
    ratingFilter,
    elimRankFilter,
    kpmFilter,
    kdFilter,
    mvpFilter,
    baseFilter,
    perfTrendFilter,
    sortBy,
  ]);

  const activeProfile: AuctionPlayerProfile | null =
    filteredProfiles.find((p) => p.player.id === selectedPlayerId) ??
    draftPoolProfiles.find((p) => p.player.id === selectedPlayerId) ??
    filteredProfiles[0] ??
    draftPoolProfiles[0] ??
    null;

  const freeAgents = draftPoolProfiles.filter((p) => p.player.rosterStatus === 'FREE_AGENT');
  const availableLots = draftPoolProfiles.filter((p) => p.lotStatus === 'AVAILABLE');
  const soldLots = draftPoolProfiles.filter((p) => p.lotStatus === 'SOLD');
  const unsoldLots = draftPoolProfiles.filter((p) => p.lotStatus === 'UNSOLD' || p.lotStatus === 'WITHDRAWN');

  const bothCaptainsAssigned =
    canonical.teams.length >= 2 &&
    canonical.teams.every((t) => Boolean(t.captain) && t.auctionBudgetInr > 0);

  const tournamentBids = snapshot.auctionBids.filter(
    (b) => b.tournamentId === selectedTournamentId
  );
  const activeLotBids = activeProfile
    ? tournamentBids.filter((b) => b.playerId === activeProfile.player.id)
    : [];

  const isSelectedCurrentlyOnStage =
    Boolean(liveAuctionState?.activePlayerId) &&
    liveAuctionState?.activePlayerId === activeProfile?.player.id &&
    (liveAuctionState?.status === 'ACTIVE_BIDDING' || liveAuctionState?.status === 'PLAYER_REVEAL');

  const clearFilters = () => {
    setSearch('');
    setTierFilter('ALL');
    setRatingFilter('ALL');
    setElimRankFilter('ALL');
    setKpmFilter('ALL');
    setKdFilter('ALL');
    setMvpFilter('ALL');
    setBaseFilter('ALL');
    setPerfTrendFilter('ALL');
    setSortBy('rating_desc');
  };

  const hasActiveFilter =
    search !== '' ||
    tierFilter !== 'ALL' ||
    ratingFilter !== 'ALL' ||
    elimRankFilter !== 'ALL' ||
    kpmFilter !== 'ALL' ||
    kdFilter !== 'ALL' ||
    mvpFilter !== 'ALL' ||
    baseFilter !== 'ALL' ||
    perfTrendFilter !== 'ALL';

  return (
    <div className="space-y-5">
      {/* 1. AUCTION LOBBY STATUS & READINESS BAR */}
      <div className="broadcast-panel-strong overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline bg-surface-secondary px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              status={
                bothCaptainsAssigned
                  ? primaryAuction?.status === 'COMPLETED'
                    ? 'AUCTION COMPLETED'
                    : 'AUCTION READY'
                  : 'AUCTION INACTIVE — NOT STARTED'
              }
              tone={bothCaptainsAssigned ? 'success' : 'warning'}
            />
            <span className="rounded-sm border border-outline bg-surface px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-on-surface">
              {tour?.name ?? 'SheraaAss Premier League – Season 2'}
            </span>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              {formatTournamentDate(tour?.startDate)} • {tour?.format ?? 'Best of 7'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="rounded-sm border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-300">
              {freeAgents.length} FREE AGENTS • {captainProfiles.length} CAPTAINS
            </span>
            <span className="rounded-sm border border-gold/40 bg-gold/10 px-2.5 py-1 font-bold text-gold">
              {availableLots.length} AVAILABLE • {soldLots.length} SOLD
            </span>
            <button
              type="button"
              onClick={onOpenInteractiveArena}
              disabled={!bothCaptainsAssigned}
              title={
                bothCaptainsAssigned
                  ? 'Launch Live Auction Arena for bidding'
                  : 'Auction remains inactive until both Season 2 captains and purses are officially configured'
              }
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1 font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Gavel className="h-3.5 w-3.5" />
              {bothCaptainsAssigned ? 'Enter Live Arena & Bid' : 'Awaiting Captains'}
            </button>
          </div>
        </div>

        {!bothCaptainsAssigned ? (
          <div className="border-b border-outline bg-amber-500/5 px-4 py-2.5 font-mono text-[11px] text-amber-200">
            <strong>Auction Lobby Guard Active:</strong> All {freeAgents.length} players are
            registered once in the Season 2 Free Agent pool at their finalized Season 1 market
            values. Live bidding and wheel selection remain locked until new Season 2 captains
            are officially selected.
          </div>
        ) : (
          <div className="border-b border-outline bg-emerald-500/5 px-4 py-2.5 font-mono text-[11px] text-emerald-200">
            <strong>Live Auction Ready:</strong> Captains assigned (TEAM ACE: <strong>Sai</strong> • INTREPID ESPORTS: <strong>Deepak</strong>). Remaining <strong>{draftPoolProfiles.length}</strong> Free Agents are open for bidding across ₹70 Cr purses each (₹140 Cr combined, 4 drafted slots/team).
          </div>
        )}

        {/* 2. TEAM PURSE & ROSTER SUMMARY STRIP */}
        <div className="grid grid-cols-1 divide-y divide-outline lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          {canonical.teams.map((tv) => {
            const slotsTotal = tour?.maxDraftedPerTeam ?? 4;
            const slotsAvailable = Math.max(0, slotsTotal - tv.draftedCount);
            return (
              <div
                key={tv.team.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                style={{ borderLeftWidth: '3px', borderLeftColor: tv.team.accentHex }}
              >
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectTeam?.(tv.team.id)}
                    className="font-headline text-xl font-bold uppercase hover:underline"
                    style={{ color: tv.team.accentHex }}
                  >
                    {tv.team.name}
                  </button>
                  <div className="font-mono text-[11px] text-on-surface-muted">
                    Captain:{' '}
                    <strong className={tv.captain ? 'text-on-surface' : 'text-amber-300'}>
                      {tv.captain?.name ?? 'TO BE SELECTED'}
                    </strong>{' '}
                    • Active Roster:{' '}
                    <strong className="text-on-surface">
                      {tv.draftedCount === 0 && !tv.captain ? 'EMPTY' : `${tv.draftedCount}/${slotsTotal} Drafted`}
                    </strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
                  <div className="text-right">
                    <div className="text-[9px] uppercase text-on-surface-muted">STARTING / LEFT</div>
                    <div className="text-base font-bold text-emerald-300">
                      {formatCroresShort(tv.auctionBudgetInr)} / {formatCroresShort(tv.remainingBudgetInr)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[9px] uppercase text-on-surface-muted">AVG / OPEN SLOT</div>
                    <div className="text-base font-bold text-gold">
                      {slotsAvailable > 0
                        ? formatCroresShort(Math.floor(tv.remainingBudgetInr / slotsAvailable))
                        : 'Full'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[9px] uppercase text-on-surface-muted">SLOTS OPEN</div>
                    <div className="text-base font-bold text-on-surface">
                      {slotsAvailable} / {slotsTotal}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. FILTER & SORT BAR + TWO-COLUMN AUCTION LOBBY (LEFT RAIL POOL / RIGHT STAGE PLAYER CARD) */}
      <div className="broadcast-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2.5">
          <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-on-surface">
            <Filter className="h-3.5 w-3.5 text-primary" />
            Player Pool Scout &amp; Captain Filters ({filteredProfiles.length} of {draftPoolProfiles.length} Draft Pool)
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-sm border border-outline-strong bg-surface-secondary px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-primary hover:border-primary"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
          <div className="relative col-span-2 sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-on-surface-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search IGN / player..."
              className="broadcast-input w-full py-1.5 pl-8 pr-2.5 font-mono text-xs"
            />
          </div>

          <select
            aria-label="Filter by Player Tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">Tier: All</option>
            <option value="ELITE">Elite (₹16–20 Cr)</option>
            <option value="DIAMOND">Diamond (₹12–15 Cr)</option>
            <option value="PLATINUM">Platinum (₹9–11 Cr)</option>
            <option value="GOLD">Gold (₹7–8 Cr)</option>
            <option value="BRONZE">Bronze (₹5–6 Cr)</option>
          </select>

          <select
            aria-label="Filter by Overall Rating"
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">Rating: Any /100</option>
            <option value="80">Rating 80+</option>
            <option value="50">Rating 50+</option>
            <option value="35">Rating 35+</option>
          </select>

          <select
            aria-label="Filter by Elimination Rank"
            value={elimRankFilter}
            onChange={(e) => setElimRankFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">Elim Rank: All</option>
            <option value="3">Top 3 Eliminators</option>
            <option value="5">Top 5 Eliminators</option>
          </select>

          <select
            aria-label="Sort Available Pool"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px] font-bold text-primary"
          >
            <option value="rating_desc">Sort: Highest Rating</option>
            <option value="elims_desc">Sort: Most Eliminations</option>
            <option value="kpm_desc">Sort: Highest KPM</option>
            <option value="mvp_desc">Sort: Most MVP Titles</option>
            <option value="base_asc">Sort: Lowest Base Price</option>
            <option value="base_desc">Sort: Highest Base Price</option>
          </select>

          <select
            aria-label="Filter by KPM"
            value={kpmFilter}
            onChange={(e) => setKpmFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">KPM: Any</option>
            <option value="12">KPM 12.0+</option>
            <option value="9">KPM 9.0+</option>
          </select>

          <select
            aria-label="Filter by K/D Ratio"
            value={kdFilter}
            onChange={(e) => setKdFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">K/D: Any</option>
            <option value="1.2">K/D 1.20+</option>
            <option value="1.0">K/D 1.00+</option>
          </select>

          <select
            aria-label="Filter by MVP Titles"
            value={mvpFilter}
            onChange={(e) => setMvpFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">MVPs: All</option>
            <option value="MATCH_MVP">Match MVP Winners</option>
            <option value="OVERALL_MVP">Overall Tournament MVP</option>
          </select>

          <select
            aria-label="Filter by Opening Base Price"
            value={baseFilter}
            onChange={(e) => setBaseFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">Opening Base: Any</option>
            <option value="LOW_10">≤ ₹10 Cr</option>
            <option value="MID_10_20">₹10 Cr – ₹20 Cr</option>
            <option value="HIGH_20">&gt; ₹20 Cr</option>
          </select>

          <select
            aria-label="Filter by Previous Tournament Performance"
            value={perfTrendFilter}
            onChange={(e) => setPerfTrendFilter(e.target.value as any)}
            className="broadcast-input px-2.5 py-1.5 font-mono text-[11px]"
          >
            <option value="ALL">S1 Trend: All</option>
            <option value="RISING">Rising vs S1 Base (+%)</option>
            <option value="FALLING">Falling vs S1 Base (-%)</option>
          </select>
        </div>
      </div>

      {/* MAIN TWO-COLUMN STAGE: AVAILABLE PLAYERS LIST + SELECTED PLAYER AUCTION CARD */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT RAIL (5 COLS): UNIQUE AVAILABLE FREE-AGENT PLAYER LIST */}
        <div className="broadcast-panel overflow-hidden lg:col-span-5">
          <div className="flex items-center justify-between border-b border-outline bg-surface-secondary px-4 py-2.5">
            <h3 className="font-headline text-lg font-bold uppercase text-on-surface">
              Available Player Pool ({filteredProfiles.length})
            </h3>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              Click to Scout
            </span>
          </div>

          {filteredProfiles.length === 0 ? (
            <div className="p-4">
              <StatusNotice
                variant="empty"
                compact
                title="No Matching Players"
                description="Adjust your scout filters or reset to inspect all 10 Free Agents."
              />
            </div>
          ) : (
            <div className="divide-y divide-outline/60">
              {filteredProfiles.map((p) => {
                const isSelected = activeProfile?.player.id === p.player.id;
                return (
                  <button
                    key={p.player.id}
                    type="button"
                    onClick={() => setSelectedPlayerId(p.player.id)}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-primary/15 border-l-2 border-l-primary'
                        : 'hover:bg-surface-elevated/45'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-6 shrink-0 font-mono text-xs font-bold text-gold">
                        #{p.rankings.overallCareerRank}
                      </span>
                      <ResilientImage
                        src={p.player.avatar}
                        alt={p.player.name}
                        className="h-10 w-10 shrink-0 rounded-sm border border-outline-strong object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-sans text-sm font-bold text-on-surface">
                            {p.player.ign}
                          </span>
                          <StatusPill status={p.player.tierLabel} />
                        </div>
                        <div className="truncate font-mono text-[10px] text-on-surface-muted">
                          {p.player.name} • Prev:{' '}
                          <span style={{ color: p.previousTeam?.accentHex ?? '#8E95A5' }}>
                            {p.previousTeam?.shortName ?? 'N/A'}
                          </span>{' '}
                          • {p.careerStats.totalElims ?? 0}E ({p.careerStats.kpm ?? 'N/A'} KPM)
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-gold">
                        {formatCroresShort(p.valuation.season2OpeningBaseInr)}
                      </div>
                      <div className="text-[10px] text-on-surface-muted">
                        Rtg {p.ratings.overallRating}/100
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT STAGE (7 COLS): PREMIUM SELECTED PLAYER AUCTION CARD */}
        <div className="lg:col-span-7">
          {activeProfile ? (
            <div className="broadcast-panel-strong overflow-hidden">
              {/* ZONE 1: PLAYER IDENTITY HERO */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline bg-surface-secondary p-4 sm:p-5">
                <div className="flex min-w-0 items-center gap-4">
                  <ResilientImage
                    src={activeProfile.player.avatar}
                    alt={activeProfile.player.name}
                    className="h-24 w-20 shrink-0 rounded-sm border-2 border-primary/60 object-cover object-top sm:h-28 sm:w-24"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill status={activeProfile.player.tierLabel} />
                      <StatusPill
                        status={
                          activeProfile.player.rosterStatus === 'FREE_AGENT'
                            ? 'FREE AGENT'
                            : activeProfile.player.rosterStatus ?? 'FREE AGENT'
                        }
                        tone="success"
                      />
                      <span className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
                        <Star className="h-2.5 w-2.5 fill-current" /> {activeProfile.ratings.starRating}
                      </span>
                    </div>
                    <h2 className="mt-1.5 truncate font-headline text-3xl font-extrabold uppercase tracking-wide text-on-surface">
                      {activeProfile.player.ign}
                    </h2>
                    <div className="font-mono text-xs text-on-surface-muted">
                      Player: <strong className="text-on-surface">{activeProfile.player.name}</strong> •{' '}
                      Previous Team:{' '}
                      <strong style={{ color: activeProfile.previousTeam?.accentHex ?? '#94A3B8' }}>
                        {activeProfile.previousTeam
                          ? `${activeProfile.previousTeam.name} (${activeProfile.previousTeam.role})`
                          : 'None'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums">
                  <div className="text-[10px] uppercase tracking-wider text-on-surface-muted">
                    S2 OPENING BASE PRICE
                  </div>
                  <div className="text-2xl font-extrabold text-gold sm:text-3xl">
                    {formatCroresShort(activeProfile.valuation.season2OpeningBaseInr)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIntroPreviewOpen(true)}
                      className="rounded-sm border border-gold/50 bg-gold/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-gold hover:bg-gold/20"
                    >
                      Intro Reveal Card
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectPlayerModal(activeProfile.player.id)}
                      className="font-mono text-[10px] font-bold uppercase text-primary hover:underline"
                    >
                      Career Ledger →
                    </button>
                  </div>
                </div>
              </div>

              {/* ZONE 2: CAREER & SEASON 1 PERFORMANCE TELEMETRY */}
              <div className="border-b border-outline p-4 sm:p-5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-muted">
                    CAREER &amp; SEASON 1 COMBAT TELEMETRY
                  </span>
                  <span className="font-mono text-[10px] text-amber-300">
                    Season 2 Stats: {activeProfile.currentTournamentStats.matchesPlayed} Matches Played (Starts at 0)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-4">
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">CAREER / S1 ELIMS</div>
                    <div className="mt-0.5 text-base font-bold text-on-surface">
                      {activeProfile.careerStats.totalElims ?? 'N/A'}{' '}
                      <span className="text-[11px] font-normal text-on-surface-muted">
                        / {activeProfile.season1Stats.totalElims ?? 'N/A'}
                      </span>
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">AVG KILLS / MATCH</div>
                    <div className="mt-0.5 text-base font-bold text-primary">
                      {activeProfile.careerStats.kpm ?? 'N/A'}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">
                      K/D RATIO ({activeProfile.careerStats.deathsMatchesCount}M)
                    </div>
                    <div className="mt-0.5 text-base font-bold text-on-surface">
                      {activeProfile.careerStats.kdRatio !== null
                        ? activeProfile.careerStats.kdRatio
                        : 'N/A'}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">MVP AWARDS</div>
                    <div className="mt-0.5 flex items-center gap-1 text-base font-bold text-gold">
                      <Crown className="h-3.5 w-3.5" />
                      {activeProfile.careerStats.matchMvps} Match
                      {activeProfile.careerStats.overallTournamentMvps > 0 &&
                        ` • ${activeProfile.careerStats.overallTournamentMvps} S1 MVP`}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">
                      DAMAGE ({activeProfile.careerStats.damageMatchesCount} TRACKED MATCHES)
                    </div>
                    <div className="mt-0.5 font-bold text-on-surface">
                      {activeProfile.careerStats.totalDamageDealt !== null
                        ? activeProfile.careerStats.totalDamageDealt.toLocaleString('en-IN')
                        : 'N/A'}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">
                      ASSISTS ({activeProfile.careerStats.assistsMatchesCount}M)
                    </div>
                    <div className="mt-0.5 font-bold text-on-surface">
                      {activeProfile.careerStats.totalAssists ?? 'N/A'}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">
                      SURVIVAL ({activeProfile.careerStats.survivalMatchesCount}M)
                    </div>
                    <div className="mt-0.5 font-bold text-on-surface">
                      {formatDurationSeconds(activeProfile.careerStats.totalSurvivalSeconds)}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-2.5">
                    <div className="text-[9px] uppercase text-on-surface-muted">DEATHS / FIRST DEATHS</div>
                    <div className="mt-0.5 font-bold text-on-surface">
                      {activeProfile.careerStats.timesEliminated ?? 'N/A'} •{' '}
                      <span className="text-on-surface-muted">1st: Not Tracked</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* ZONE 3: SYSTEM-GENERATED RATINGS (/100) + OFFICIAL RANKINGS */}
              <div className="grid grid-cols-1 divide-y divide-outline border-b border-outline md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="p-4 sm:p-5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-gold">
                      <Sparkles className="h-3 w-3" /> SYSTEM-GENERATED RATINGS (/100)
                    </span>
                    <span className="font-mono text-[10px] text-on-surface-muted">
                      4-Factor Valuation Preserved
                    </span>
                  </div>
                  <div className="space-y-2 font-mono text-xs tabular-nums">
                    {[
                      { label: 'Overall Rating', val: activeProfile.ratings.overallRating, accent: 'bg-gold' },
                      { label: 'Eliminator Rating', val: activeProfile.ratings.eliminatorRating, accent: 'bg-primary' },
                      { label: 'Consistency Rating', val: activeProfile.ratings.consistencyRating, accent: 'bg-emerald-400' },
                      { label: 'MVP Performance', val: activeProfile.ratings.mvpPerformanceRating, accent: 'bg-ace' },
                      { label: 'Historical Rating', val: activeProfile.ratings.historicalPerformanceRating, accent: 'bg-sky-400' },
                    ].map((bar) => (
                      <div key={bar.label}>
                        <div className="flex justify-between text-[11px]">
                          <span className="text-on-surface-muted">{bar.label}</span>
                          <span className="font-bold text-on-surface">
                            {bar.val !== null ? `${bar.val} / 100` : 'N/A'}
                          </span>
                        </div>
                        <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-sm bg-surface-secondary">
                          <div
                            className={`h-full ${bar.accent}`}
                            style={{ width: `${bar.val ?? 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 sm:p-5">
                  <div className="mb-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-on-surface-muted">
                    OFFICIAL PLAYER RANKINGS (10-PLAYER POOL)
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                    {[
                      { label: 'Overall Career', rank: `#${activeProfile.rankings.overallCareerRank}` },
                      { label: 'Season 1 Overall', rank: `#${activeProfile.rankings.season1OverallRank}` },
                      { label: 'Eliminations', rank: `#${activeProfile.rankings.eliminationRank}` },
                      { label: 'Kills Per Match', rank: `#${activeProfile.rankings.kpmRank}` },
                      { label: 'MVP Rank', rank: `#${activeProfile.rankings.mvpRank}` },
                      {
                        label: 'Team Contrib Share',
                        rank:
                          activeProfile.rankings.teamContributionRank !== null
                            ? `#${activeProfile.rankings.teamContributionRank} (${activeProfile.rankings.teamContributionPct}%)`
                            : 'N/A',
                      },
                    ].map((rk) => (
                      <div key={rk.label} className="broadcast-subpanel p-2">
                        <div className="text-[9px] uppercase text-on-surface-muted">{rk.label}</div>
                        <div className="mt-0.5 text-sm font-bold text-gold">{rk.rank}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ZONE 4: 3-PRICE VALUATION LIFECYCLE + LIVE AUCTION STATUS */}
              <div className="p-4 sm:p-5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="font-bold uppercase tracking-[0.18em] text-on-surface-muted">
                    VALUATION LIFECYCLE (FINALIZED S1 MARKET → S2 OPENING BASE)
                  </span>
                  <span className="text-on-surface-muted">
                    S1 Winning Bid (Historical Only):{' '}
                    <strong className="text-on-surface">
                      {activeProfile.valuation.historicalAuctionPaidInr !== null
                        ? formatCroresShort(activeProfile.valuation.historicalAuctionPaidInr)
                        : activeProfile.previousTeam?.role === 'CAPTAIN'
                          ? 'Season 1 Captain'
                          : 'N/A'}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-3">
                  <div className="broadcast-subpanel p-3">
                    <div className="text-[9px] uppercase text-on-surface-muted">1. S1 ORIGINAL BASE</div>
                    <div className="mt-1 text-lg font-bold text-on-surface-muted">
                      {formatCroresShort(activeProfile.valuation.season1OrigBaseInr)}
                    </div>
                  </div>
                  <div className="broadcast-subpanel p-3">
                    <div className="text-[9px] uppercase text-on-surface-muted">
                      2. S1 FINAL MARKET (SCORE {activeProfile.valuation.valuationScore})
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-lg font-bold text-on-surface">
                        {formatCroresShort(activeProfile.valuation.season1FinalMarketInr)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                          activeProfile.valuation.priceChangeFromS1BasePct > 0
                            ? 'text-emerald-400'
                            : activeProfile.valuation.priceChangeFromS1BasePct < 0
                              ? 'text-red-400'
                              : 'text-on-surface-muted'
                        }`}
                      >
                        {activeProfile.valuation.priceChangeFromS1BasePct > 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : activeProfile.valuation.priceChangeFromS1BasePct < 0 ? (
                          <TrendingDown className="h-3 w-3" />
                        ) : null}
                        {activeProfile.valuation.priceChangeFromS1BasePct > 0 ? '+' : ''}
                        {activeProfile.valuation.priceChangeFromS1BasePct}%
                      </span>
                    </div>
                  </div>
                  <div className="broadcast-subpanel border border-gold/40 bg-gold/10 p-3">
                    <div className="text-[9px] uppercase text-gold">
                      3. S2 OPENING ({activeProfile.valuation.formulaVersion ? 'SQRT √(P×M)' : 'CARRYOVER'})
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-lg font-extrabold text-gold">
                        {formatCroresShort(activeProfile.valuation.season2OpeningBaseInr)}
                      </span>
                      {activeProfile.valuation.compressionMedianInr && (
                        <span className="text-[10px] text-on-surface-muted">
                          M: {formatCroresShort(activeProfile.valuation.compressionMedianInr)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live Bid Status Box */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-outline bg-surface px-3.5 py-2.5 font-mono text-xs tabular-nums">
                  <div>
                    <span className="text-[10px] uppercase text-on-surface-muted">LOT STATUS:</span>{' '}
                    <strong className="text-on-surface">{activeProfile.lotStatus}</strong>
                    {activeProfile.winningTeam && (
                      <span className="ml-2" style={{ color: activeProfile.winningTeam.accentHex }}>
                        • Won by {activeProfile.winningTeam.name} (
                        {formatCroresShort(activeProfile.finalSoldPriceInr)})
                      </span>
                    )}
                  </div>
                  <div className="text-on-surface-muted">
                    Current Bid:{' '}
                    <strong className="text-on-surface">
                      {isSelectedCurrentlyOnStage && liveAuctionState && liveAuctionState.currentBid > 0
                        ? formatCroresShort(liveAuctionState.currentBid)
                        : `${activeLotBids.length} Bids`}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 4. DISTINCT SOLD / UNSOLD / LIVE BIDDING HISTORY SECTION */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="broadcast-panel overflow-hidden lg:col-span-6">
          <div className="flex items-center justify-between border-b border-outline bg-surface-secondary px-4 py-2.5">
            <h3 className="font-headline text-lg font-bold uppercase text-on-surface">
              Sold Players Ledger ({soldLots.length})
            </h3>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              Immutable Winning Bids
            </span>
          </div>
          {soldLots.length === 0 ? (
            <div className="p-4 font-mono text-xs text-on-surface-muted">
              No Season 2 auction sales yet. Purchases cannot begin before Season 2 captains are
              selected.
            </div>
          ) : (
            <div className="divide-y divide-outline/60">
              {soldLots.map((s) => (
                <div
                  key={s.player.id}
                  className="flex items-center justify-between px-4 py-2.5 font-mono text-xs"
                >
                  <div>
                    <strong className="font-sans text-sm text-on-surface">{s.player.ign}</strong>{' '}
                    <span className="text-on-surface-muted">({s.player.name})</span>
                    <div className="text-[10px]" style={{ color: s.winningTeam?.accentHex }}>
                      {s.winningTeam?.name ?? 'Team'}{' '}
                      {s.purchasedByCaptain && (
                        <span className="text-on-surface-muted">
                          • <Shield className="inline h-3 w-3 text-gold" /> C: {s.purchasedByCaptain.name}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-bold text-gold">
                    {formatCroresShort(s.finalSoldPriceInr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="broadcast-panel overflow-hidden lg:col-span-6">
          <div className="flex items-center justify-between border-b border-outline bg-surface-secondary px-4 py-2.5">
            <h3 className="font-headline text-lg font-bold uppercase text-on-surface">
              Unsold &amp; Live Bid Feed ({unsoldLots.length} Unsold • {tournamentBids.length} Bids)
            </h3>
            <span className="font-mono text-[10px] uppercase text-on-surface-muted">
              Audit Stream
            </span>
          </div>
          <div className="p-4 font-mono text-xs text-on-surface-muted">
            {unsoldLots.length === 0 && tournamentBids.length === 0
              ? 'No unsold lots or live bids yet. All 10 Season 2 players remain AVAILABLE in the Free Agent pool.'
              : tournamentBids.slice(0, 8).map((b) => {
                  const pl = snapshot.players.find((p) => p.id === b.playerId);
                  const tm = snapshot.teams.find((t) => t.id === b.teamId);
                  return (
                    <div
                      key={b.id}
                      className="flex items-center justify-between border-b border-outline/40 py-1.5 last:border-none"
                    >
                      <span>
                        <strong className="text-on-surface">{tm?.shortName ?? b.teamId}</strong> bid
                        on <strong>{pl?.ign ?? b.playerId}</strong>
                      </span>
                      <span className="font-bold text-gold">{formatCroresShort(b.amountInr)}</span>
                    </div>
                  );
                })}
          </div>
        </div>
      </div>

      {activeProfile && (
        <PlayerIntroReveal
          open={introPreviewOpen}
          player={{
            id: activeProfile.player.id,
            name: activeProfile.player.name,
            tier: getSeason2TierMeta(activeProfile.player.tierLabel).numericRank,
            tierLabel: (activeProfile.player.tierLabel === 'CAPTAIN' ? 'BRONZE' : activeProfile.player.tierLabel) as any,
            basePrice: activeProfile.valuation.season2OpeningBaseInr,
            status: activeProfile.lotStatus === 'SOLD' ? 'SOLD' : 'AVAILABLE',
            soldTo: null,
            soldPrice: activeProfile.finalSoldPriceInr,
            soldMethod: null,
            avatar: activeProfile.player.avatar,
          }}
          profile={activeProfile}
          playerRank={activeProfile.rankings.overallCareerRank}
          totalPlayers={draftPoolProfiles.length}
          remainingPoolCount={availableLots.length}
          auctionStatusLabel={bothCaptainsAssigned ? 'AUCTION LIVE — READY' : 'NOT STARTED (CAPTAINS PENDING)'}
          soundSettings={liveAuctionState?.soundSettings ?? DEFAULT_SOUND_SETTINGS}
          primaryButtonLabel={bothCaptainsAssigned ? 'START BIDDING' : 'RETURN TO LOBBY'}
          onEnterAuction={() => {
            setIntroPreviewOpen(false);
            if (bothCaptainsAssigned) onOpenInteractiveArena();
          }}
          onDismiss={() => setIntroPreviewOpen(false)}
        />
      )}
    </div>
  );
}
