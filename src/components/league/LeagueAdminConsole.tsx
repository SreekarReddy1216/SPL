import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Crown,
  Download,
  FileText,
  Gavel,
  LayoutDashboard,
  Lock,
  LogOut,
  PauseCircle,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  TrendingDown,
  TrendingUp,
  Trophy,
  Unlock,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  exportAuctionTransactionsCSV,
  exportMarketAndRoiCSV,
  exportMatchScorecardsCSV,
  exportRostersCSV,
  exportTeamInvestmentCSV,
  exportTournamentSummaryCSV,
  exportValuationHistoryCSV,
  formatCroresShort,
} from '../../engine/leagueAnalytics';
import {
  addAuctionLotApi,
  assignCaptainApi,
  checkDbIntegrityApi,
  createAuctionApi,
  createMatchApi,
  createTeamApi,
  createTournamentApi,
  fetchDbBackupBundleApi,
  fetchDiskBackupsApi,
  loginAdmin,
  logoutAdmin,
  overridePlayerMarketPriceApi,
  recalculateValuationsApi,
  registerPlayerApi,
  restoreDbBackupBundleApi,
  restoreDiskBackupFileApi,
  setOverallTournamentMvpApi,
  transactAuctionLotApi,
  updateMatchApi,
  updatePlayerApi,
  updateTournamentApi,
  updateValuationRulesApi,
  uploadMediaApi,
} from '../../services/leagueApi';
import { ResilientImage } from '../ResilientImage';
import type {
  AuthUser,
  LeagueSnapshot,
  LeagueTeam,
  TournamentStatus,
} from '../../types/league';

interface LeagueAdminConsoleProps {
  snapshot: LeagueSnapshot;
  selectedTournamentId: string;
  onSelectTournament: (id: string) => void;
  authUser: AuthUser | null;
  onAuthChange: (user: AuthUser | null) => void;
  onSnapshotUpdate: (next: LeagueSnapshot) => void;
  onOpenInteractiveArena: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type AdminSection =
  | 'dashboard'
  | 'tournaments'
  | 'captains'
  | 'auctions'
  | 'rosters'
  | 'matches'
  | 'valuations'
  | 'audit';

const CR = 10_000_000;

async function resizeFileToDataUrl(file: File, maxDim = 640): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height / width) * maxDim);
            width = maxDim;
          } else {
            width = Math.round((width / height) * maxDim);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', 0.85));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function downloadCsvReport(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function LeagueAdminConsole({
  snapshot,
  selectedTournamentId,
  onSelectTournament,
  authUser,
  onAuthChange,
  onSnapshotUpdate,
  onOpenInteractiveArena,
  onNotify,
}: LeagueAdminConsoleProps) {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  // Tournament Creation Form
  const [tourName, setTourName] = useState('');
  const [tourSeason, setTourSeason] = useState('Season 2');
  const [tourFormat, setTourFormat] = useState('Best of 9 • First to 5 Wins');
  const [tourStart, setTourStart] = useState('2026-12-20');
  const [tourEnd, setTourEnd] = useState('2026-12-22');
  const [tourPurseCr, setTourPurseCr] = useState('100');
  const [capAce, setCapAce] = useState('player_sreekar');
  const [capInt, setCapInt] = useState('player_harsh');

  // Player Registration & Profile Editing Form
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerIgn, setNewPlayerIgn] = useState('');
  const [newPlayerBaseCr, setNewPlayerBaseCr] = useState('10');
  const [editPlayerId, setEditPlayerId] = useState(snapshot.players[0]?.id ?? '');
  const [editPlayerName, setEditPlayerName] = useState('');
  const [editPlayerIgn, setEditPlayerIgn] = useState('');
  const [editPlayerAvatar, setEditPlayerAvatar] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamShort, setNewTeamShort] = useState('');
  const [newTeamHex, setNewTeamHex] = useState('#3B82F6');

  // Auction Control Form
  const [newAuctionName, setNewAuctionName] = useState('');
  const [selectedAuctionId, setSelectedAuctionId] = useState<string>('');
  const [addLotPlayerId, setAddLotPlayerId] = useState<string>('');
  const [txTeamByLot, setTxTeamByLot] = useState<Record<string, string>>({});
  const [txPriceCrByLot, setTxPriceCrByLot] = useState<Record<string, string>>({});
  const [txReasonByLot, setTxReasonByLot] = useState<Record<string, string>>({});

  // Match Entry Form
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [matchStatus, setMatchStatus] = useState<'UPCOMING' | 'LIVE' | 'COMPLETED' | 'POSTPONED' | 'NOT_PLAYED'>('COMPLETED');
  const [matchPublished, setMatchPublished] = useState(true);
  const [matchScheduledAt, setMatchScheduledAt] = useState('');
  const [matchFormat, setMatchFormat] = useState('BGMI Classic');
  const [matchWinner, setMatchWinner] = useState<string>('ace');
  const [matchMvpIds, setMatchMvpIds] = useState<string[]>([]);
  const [matchNotes, setMatchNotes] = useState('');
  const [matchScreenshots, setMatchScreenshots] = useState<string[]>([]);
  const [perfDraft, setPerfDraft] = useState<
    Record<
      string,
      {
        teamId: string;
        eliminations: string;
        damageDealt: string;
        timesEliminated: string;
        damageTaken: string;
        assists: string;
      }
    >
  >({});

  // Valuation Formula & Override Inputs (4-Factor Engine ONLY)
  const [ruleMinPct, setRuleMinPct] = useState(String(snapshot.rules.minChangePct));
  const [ruleMaxPct, setRuleMaxPct] = useState(String(snapshot.rules.maxChangePct));
  const [ruleElimWt, setRuleElimWt] = useState(String(snapshot.rules.elimWeight));
  const [rulePriorWt, setRulePriorWt] = useState(String(snapshot.rules.priorRecordWeight));
  const [ruleMatchMvpWt, setRuleMatchMvpWt] = useState(String(snapshot.rules.matchMvpWeight));
  const [ruleOverallMvpWt, setRuleOverallMvpWt] = useState(String(snapshot.rules.overallMvpWeight));
  const [ruleSmoothing, setRuleSmoothing] = useState(String(snapshot.rules.smoothingFactor ?? 0.65));
  const [ruleMinMatches, setRuleMinMatches] = useState(String(snapshot.rules.minMatchesFullWeight ?? 4));
  const [ruleStepCr, setRuleStepCr] = useState(String(snapshot.rules.stepInr / CR));
  const [ruleFloorCr, setRuleFloorCr] = useState(String(snapshot.rules.minFloorInr / CR));
  const [ruleCapCr, setRuleCapCr] = useState(String(snapshot.rules.maxCapInr / CR));
  const [manualOverridePlayerId, setManualOverridePlayerId] = useState(snapshot.players[0]?.id ?? '');
  const [manualOverrideCr, setManualOverrideCr] = useState('');
  const [manualOverrideReason, setManualOverrideReason] = useState('');
  const [integrityReport, setIntegrityReport] = useState<any>(null);
  const [pendingRestoreBundle, setPendingRestoreBundle] = useState<any>(null);
  const [diskBackups, setDiskBackups] = useState<
    Array<{ filename: string; createdAt: string; reason: string; sizeBytes: number; schemaVersion: number }>
  >([]);

  const currentTour =
    snapshot.tournaments.find((t) => t.id === selectedTournamentId) ?? snapshot.tournaments[0];
  const tourTeams = snapshot.tournamentTeams.filter(
    (tt) => tt.tournamentId === selectedTournamentId
  );
  const tourAuctions = snapshot.auctions.filter(
    (a) => a.tournamentId === selectedTournamentId
  );
  const activeAuction =
    tourAuctions.find((a) => a.id === selectedAuctionId) ?? tourAuctions[0] ?? null;
  const activeLots = activeAuction
    ? snapshot.auctionLots.filter((l) => l.auctionId === activeAuction.id)
    : [];
  const tourMatches = snapshot.matches
    .filter((m) => m.tournamentId === selectedTournamentId)
    .sort((a, b) => a.matchNumber - b.matchNumber);
  const selectedMatch =
    tourMatches.find((m) => m.id === selectedMatchId) ?? tourMatches[0] ?? null;

  useEffect(() => {
    setRuleMinPct(String(snapshot.rules.minChangePct));
    setRuleMaxPct(String(snapshot.rules.maxChangePct));
    setRuleElimWt(String(snapshot.rules.elimWeight));
    setRulePriorWt(String(snapshot.rules.priorRecordWeight));
    setRuleMatchMvpWt(String(snapshot.rules.matchMvpWeight));
    setRuleOverallMvpWt(String(snapshot.rules.overallMvpWeight));
    setRuleSmoothing(String(snapshot.rules.smoothingFactor ?? 0.65));
    setRuleMinMatches(String(snapshot.rules.minMatchesFullWeight ?? 4));
    setRuleStepCr(String(snapshot.rules.stepInr / CR));
    setRuleFloorCr(String(snapshot.rules.minFloorInr / CR));
    setRuleCapCr(String(snapshot.rules.maxCapInr / CR));
  }, [snapshot.rules]);

  useEffect(() => {
    const p = snapshot.players.find((x) => x.id === editPlayerId) ?? snapshot.players[0];
    if (p) {
      setEditPlayerName(p.name);
      setEditPlayerIgn(p.ign);
      setEditPlayerAvatar(p.avatar);
    }
  }, [editPlayerId, snapshot.players]);

  useEffect(() => {
    if (!selectedMatch) return;
    setMatchStatus(selectedMatch.status);
    setMatchPublished(selectedMatch.published);
    setMatchScheduledAt(selectedMatch.scheduledAt);
    setMatchFormat(selectedMatch.format || 'BGMI Classic');
    setMatchWinner(selectedMatch.winnerTeamId ?? 'ace');
    setMatchMvpIds(selectedMatch.mvpPlayerIds);
    setMatchNotes(selectedMatch.notes);
    setMatchScreenshots(selectedMatch.screenshots);

    const nextDraft: typeof perfDraft = {};
    const tourRoster = snapshot.rosters.filter(
      (r) => r.tournamentId === selectedTournamentId
    );
    for (const p of snapshot.players) {
      const existing = selectedMatch.performances.find((x) => x.playerId === p.id);
      const rosterTeam = tourRoster.find((r) => r.playerId === p.id)?.teamId ?? 'ace';
      nextDraft[p.id] = {
        teamId: existing?.teamId ?? rosterTeam,
        eliminations: existing?.eliminations !== null && existing?.eliminations !== undefined ? String(existing.eliminations) : '',
        damageDealt: existing?.damageDealt !== null && existing?.damageDealt !== undefined ? String(existing.damageDealt) : '',
        timesEliminated: existing?.timesEliminated !== null && existing?.timesEliminated !== undefined ? String(existing.timesEliminated) : '',
        damageTaken: existing?.damageTaken !== null && existing?.damageTaken !== undefined ? String(existing.damageTaken) : '',
        assists: existing?.assists !== null && existing?.assists !== undefined ? String(existing.assists) : '',
      };
    }
    setPerfDraft(nextDraft);
  }, [selectedMatch, selectedTournamentId, snapshot.players, snapshot.rosters]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await loginAdmin(username, password);
      onAuthChange(res.user);
      setPassword('');
      onNotify('success', `Authenticated as ${res.user.displayName} (${res.user.role}).`);
    } catch (err: any) {
      onNotify('error', err?.message ?? 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    onAuthChange(null);
    onNotify('info', 'Signed out of Admin Workspace.');
  };

  if (!snapshot.backendConnected) {
    return (
      <div className="broadcast-panel-strong border-amber-400/40 p-6 text-center">
        <Lock className="mx-auto mb-2 h-7 w-7 text-amber-400" />
        <h2 className="font-headline text-2xl font-bold uppercase text-on-surface">
          Backend Database Required for Admin Operations
        </h2>
        <p className="mx-auto mt-2 max-w-xl font-body text-sm text-on-surface-muted">
          Admin mutations, ACID SQLite transactions, and RBAC authentication require running the full-stack server (`npm run server` alongside `npm run dev`, or `npm start`). Read-only public analytics are still active.
        </p>
      </div>
    );
  }

  if (!authUser || authUser.role !== 'ADMIN') {
    return (
      <div
        className="mx-auto max-w-md broadcast-panel-strong p-6 shadow-2xl"
        style={{ borderTopWidth: '3px', borderTopColor: '#F05A28' }}
      >
        <div className="mb-5 flex items-center gap-3 border-b border-outline pb-4">
          <div className="rounded-sm border border-primary/45 bg-primary/15 p-2.5 text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
              BACKEND RBAC PROTECTED
            </span>
            <h2 className="font-headline text-2xl font-bold uppercase text-on-surface">
              ADMINISTRATOR SIGN IN
            </h2>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-3.5">
          <div>
            <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-on-surface-muted">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="broadcast-input w-full px-3 py-2 font-mono text-xs"
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-on-surface-muted">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter admin password..."
              className="broadcast-input w-full px-3 py-2 font-mono text-xs"
              required
            />
          </div>
          <p className="font-mono text-[10px] text-on-surface-muted">
            Default seeded credentials: <span className="text-on-surface">admin</span> /{' '}
            <span className="text-on-surface">SAPL@2026</span>
          </p>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-sm bg-primary py-2.5 font-headline text-base font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Unlock className="h-4 w-4" /> {busy ? 'Authenticating...' : 'Authenticate Admin'}
          </button>
        </form>
      </div>
    );
  }

  const publishedValuationsCount = snapshot.valuations.filter(
    (v) => v.tournamentId === selectedTournamentId && v.status === 'APPROVED'
  ).length;

  const adminTabs: { id: AdminSection; label: string; icon: any; badge?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tournaments', label: 'Tournaments', icon: Trophy },
    { id: 'captains', label: 'Captains & Teams', icon: Shield },
    { id: 'auctions', label: 'Auction Control', icon: Gavel },
    { id: 'rosters', label: 'Rosters', icon: Users },
    { id: 'matches', label: 'Matches & Stats', icon: ClipboardList },
    { id: 'valuations', label: 'Market Valuation', icon: TrendingUp },
    { id: 'audit', label: 'Reports & Audit', icon: FileText },
  ];

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await createTournamentApi({
        name: tourName,
        season: tourSeason,
        format: tourFormat,
        startDate: tourStart,
        endDate: tourEnd,
        status: 'LIVE',
        published: true,
        defaultPurseInr: Math.round(Number(tourPurseCr) * CR),
        teamAssignments: [
          { teamId: 'ace', captainPlayerId: capAce, budgetInr: Math.round(Number(tourPurseCr) * CR) },
          { teamId: 'intrepid', captainPlayerId: capInt, budgetInr: Math.round(Number(tourPurseCr) * CR) },
        ],
      });
      onSnapshotUpdate(res.snapshot);
      onSelectTournament(res.tournamentId);
      setTourName('');
      onNotify('success', `Created ${tourSeason} tournament cleanly without affecting Season 1.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleUpdateTournamentStatus = async (id: string, status: TournamentStatus, published: boolean) => {
    try {
      const res = await updateTournamentApi(id, { status, published });
      onSnapshotUpdate(res.snapshot);
      onNotify('success', `Tournament status updated to ${status}.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleAssignCaptain = async (teamId: string, playerId: string) => {
    try {
      const res = await assignCaptainApi(selectedTournamentId, {
        teamId,
        playerId,
        reason: `Assigned ${playerId} as ${teamId} captain`,
      });
      onSnapshotUpdate(res.snapshot);
      onNotify('success', `Updated ${teamId.toUpperCase()} captain for ${currentTour?.season}.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleRegisterPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await registerPlayerApi({
        name: newPlayerName,
        ign: newPlayerIgn,
        basePriceInr: Math.round(Number(newPlayerBaseCr) * CR),
      });
      onSnapshotUpdate(res.snapshot);
      setNewPlayerName('');
      setNewPlayerIgn('');
      onNotify('success', `Registered ${newPlayerName} in central league player database.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleCreateAuction = async () => {
    try {
      const res = await createAuctionApi({
        tournamentId: selectedTournamentId,
        name: newAuctionName || `${currentTour?.season} Main Auction`,
      });
      onSnapshotUpdate(res.snapshot);
      setSelectedAuctionId(res.auctionId);
      setNewAuctionName('');
      onNotify('success', 'Created auction session populated with non-captain player base prices.');
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleTransactLot = async (lotId: string, defaultBaseInr: number, nextStatus: 'SOLD' | 'UNSOLD' | 'WITHDRAWN', allowCorrection = false) => {
    if (!activeAuction) return;
    const teamId = txTeamByLot[lotId] || 'ace';
    const priceInr = txPriceCrByLot[lotId] ? Math.round(Number(txPriceCrByLot[lotId]) * CR) : defaultBaseInr;
    const reason = txReasonByLot[lotId] || 'Confirmed via Admin Auction Control';
    try {
      const res = await transactAuctionLotApi(activeAuction.id, lotId, {
        status: nextStatus,
        winningTeamId: nextStatus === 'SOLD' ? teamId : null,
        purchasePriceInr: nextStatus === 'SOLD' ? priceInr : null,
        reason,
        allowCorrection,
      });
      onSnapshotUpdate(res.snapshot);
      onNotify('success', `Auction lot ${nextStatus}; official roster & purse updated.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  const handleSaveMatch = async () => {
    if (!selectedMatch) return;
    const performances = Object.entries(perfDraft).map(([playerId, vals]) => ({
      playerId,
      teamId: vals.teamId,
      eliminations: vals.eliminations === '' ? null : Number(vals.eliminations),
      damageDealt: vals.damageDealt === '' ? null : Number(vals.damageDealt),
      timesEliminated: vals.timesEliminated === '' ? null : Number(vals.timesEliminated),
      damageTaken: vals.damageTaken === '' ? null : Number(vals.damageTaken),
      assists: vals.assists === '' ? null : Number(vals.assists),
    }));

    try {
      const res = await updateMatchApi(selectedMatch.id, {
        status: matchStatus,
        published: matchPublished,
        scheduledAt: matchScheduledAt,
        format: matchFormat,
        winnerTeamId: matchStatus === 'COMPLETED' ? matchWinner : null,
        mvpPlayerIds: matchStatus === 'COMPLETED' ? matchMvpIds : [],
        notes: matchNotes,
        screenshots: matchScreenshots,
        performances,
        generateValuations: true,
      });
      onSnapshotUpdate(res.snapshot);
      onNotify('success', `Match ${selectedMatch.matchNumber} committed! Standings & valuation suggestions updated.`);
    } catch (err: any) {
      onNotify('error', err.message);
    }
  };

  return (
    <div
      className="broadcast-panel-strong space-y-5 p-4 sm:p-6"
      style={{ borderTopWidth: '3px', borderTopColor: '#F05A28' }}
    >
      {/* Admin Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline pb-4">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
            AUTHENTICATED AS {authUser.displayName.toUpperCase()} ({authUser.role})
          </span>
          <h2 className="font-headline text-2xl font-bold uppercase tracking-wide text-on-surface sm:text-3xl">
            LEAGUE OPERATIONS WORKSPACE
          </h2>
        </div>

        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <select
            value={selectedTournamentId}
            onChange={(e) => onSelectTournament(e.target.value)}
            aria-label="Active Admin Tournament Context"
            className="broadcast-input min-w-0 max-w-full flex-1 truncate px-3 py-1.5 font-mono text-xs font-bold sm:w-auto sm:flex-initial"
          >
            {snapshot.tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.season}: {t.name.slice(0, 32)} ({t.status})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-outline-strong bg-surface-secondary px-3 py-1.5 font-mono text-xs text-on-surface-muted transition-colors hover:border-primary hover:text-on-surface"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {/* 8 Admin Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-outline pb-3 sm:flex-wrap">
        {adminTabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-3 py-2 font-mono text-[11px] font-bold uppercase whitespace-nowrap transition-colors ${
                active
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline bg-surface-secondary text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
              {t.badge !== undefined && t.badge > 0 && (
                <span className="rounded-sm bg-gold px-1.5 py-0.5 text-[9px] text-on-gold">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. DASHBOARD */}
      {section === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="broadcast-subpanel p-4">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">TOURNAMENTS</div>
              <div className="mt-1 font-mono text-3xl font-bold tabular-nums text-on-surface">
                {snapshot.tournaments.length}
              </div>
              <div className="font-mono text-[11px] text-on-surface-muted">
                Active: {currentTour?.season}
              </div>
            </div>
            <div className="broadcast-subpanel p-4">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">PLAYERS IN POOL</div>
              <div className="mt-1 font-mono text-3xl font-bold tabular-nums text-on-surface">
                {snapshot.players.length}
              </div>
              <div className="font-mono text-[11px] text-on-surface-muted">
                {snapshot.rosters.filter((r) => r.tournamentId === selectedTournamentId).length} Rostered Here
              </div>
            </div>
            <div className="broadcast-subpanel p-4">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">AUTO MARKET VALUATIONS</div>
              <div className="mt-1 font-mono text-3xl font-bold tabular-nums text-emerald-300">
                {publishedValuationsCount}
              </div>
              <button
                type="button"
                onClick={() => setSection('valuations')}
                className="font-mono text-[11px] font-bold text-primary hover:underline"
              >
                Formula &amp; Overrides →
              </button>
            </div>
            <div className="broadcast-subpanel p-4">
              <div className="font-mono text-[10px] uppercase text-on-surface-muted">AUDIT EVENTS</div>
              <div className="mt-1 font-mono text-3xl font-bold tabular-nums text-on-surface">
                {snapshot.auditLogs.length}
              </div>
              <div className="font-mono text-[11px] text-emerald-300">
                SQLite WAL + Real-Time SSE
              </div>
            </div>
          </div>

          <div className="broadcast-subpanel p-4 font-mono text-xs text-on-surface-muted">
            <strong className="text-on-surface">Automated League Cycle:</strong> Create Tournament → Assign Captains → Run Auction (Updates Purse &amp; Auto-Generates Rosters) → Play Matches &amp; Save Telemetry → Automated Performance Scoring &amp; Instant Market Price Publication → Carry Forward Updated Market Values.
          </div>
        </div>
      )}

      {/* 2. TOURNAMENT MANAGEMENT */}
      {section === 'tournaments' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateTournament}
            className="space-y-3 rounded border border-outline bg-surface-secondary p-4 lg:col-span-5"
          >
            <h3 className="flex items-center gap-1.5 font-headline text-xl font-bold uppercase text-white">
              <Plus className="h-4 w-4 text-primary" /> Create Next Tournament
            </h3>
            <input
              type="text"
              value={tourName}
              onChange={(e) => setTourName(e.target.value)}
              placeholder="e.g. SheraaAss Premier League — Season 2"
              className="w-full rounded border border-outline-strong bg-black px-3 py-2 text-xs text-white"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={tourSeason}
                onChange={(e) => setTourSeason(e.target.value)}
                placeholder="Season 2"
                className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                required
              />
              <input
                type="number"
                value={tourPurseCr}
                onChange={(e) => setTourPurseCr(e.target.value)}
                placeholder="Purse Cr"
                className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                required
              />
            </div>
            <input
              type="text"
              value={tourFormat}
              onChange={(e) => setTourFormat(e.target.value)}
              className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={tourStart} onChange={(e) => setTourStart(e.target.value)} className="rounded border border-outline-strong bg-black px-2 py-1.5 font-mono text-xs text-white" />
              <input type="date" value={tourEnd} onChange={(e) => setTourEnd(e.target.value)} className="rounded border border-outline-strong bg-black px-2 py-1.5 font-mono text-xs text-white" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={capAce} onChange={(e) => setCapAce(e.target.value)} className="rounded border border-outline-strong bg-black px-2 py-1.5 font-mono text-xs text-white">
                {snapshot.players.map((p) => (
                  <option key={p.id} value={p.id}>Ace Cap: {p.name}</option>
                ))}
              </select>
              <select value={capInt} onChange={(e) => setCapInt(e.target.value)} className="rounded border border-outline-strong bg-black px-2 py-1.5 font-mono text-xs text-white">
                {snapshot.players.map((p) => (
                  <option key={p.id} value={p.id}>Intrepid Cap: {p.name}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full rounded bg-primary py-2 font-headline text-sm font-bold uppercase text-white">
              Create Tournament
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {snapshot.tournaments.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-outline bg-surface-secondary p-4">
                <div>
                  <div className="font-mono text-[10px] text-primary">{t.season} • {t.status}</div>
                  <div className="font-headline text-xl font-bold uppercase text-white">{t.name}</div>
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  <button type="button" onClick={() => handleUpdateTournamentStatus(t.id, 'LIVE', true)} className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-emerald-300">Set LIVE</button>
                  <button type="button" onClick={() => handleUpdateTournamentStatus(t.id, 'COMPLETED', true)} className="rounded border border-gold/40 bg-gold/15 px-2.5 py-1 text-gold">Complete</button>
                  <button type="button" onClick={() => handleUpdateTournamentStatus(t.id, 'ARCHIVED', t.published)} className="rounded border border-outline-strong bg-white/5 px-2.5 py-1 text-on-surface-muted">Archive</button>
                  <button type="button" onClick={() => handleUpdateTournamentStatus(t.id, t.status, !t.published)} className="rounded border border-outline-strong bg-black px-2.5 py-1 text-white">{t.published ? 'Unpublish' : 'Publish'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. CAPTAIN & TEAM MANAGEMENT */}
      {section === 'captains' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {tourTeams.map((tt) => {
              const team: LeagueTeam | undefined = snapshot.teams.find((t) => t.id === tt.teamId);
              return (
                <div key={tt.id} className="rounded border border-outline bg-surface-secondary p-4">
                  <div className="font-headline text-2xl font-bold uppercase" style={{ color: team?.accentHex }}>
                    {team?.name} — {currentTour?.season}
                  </div>
                  <p className="mb-3 font-mono text-xs text-on-surface-muted">
                    Changing captain updates ONLY {currentTour?.season}. Prior tournaments remain intact.
                  </p>
                  <select
                    value={tt.captainPlayerId ?? ''}
                    onChange={(e) => handleAssignCaptain(tt.teamId, e.target.value)}
                    className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                  >
                    {snapshot.players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.ign})
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>

          <div className="rounded border border-outline bg-surface-secondary p-4">
            <h3 className="mb-2 font-headline text-lg font-bold uppercase text-white">
              Captain History Across All Tournaments
            </h3>
            <div className="space-y-1.5 font-mono text-xs">
              {snapshot.captainHistory.map((c) => {
                const tour = snapshot.tournaments.find((t) => t.id === c.tournamentId);
                const pl = snapshot.players.find((p) => p.id === c.playerId);
                const tm = snapshot.teams.find((t) => t.id === c.teamId);
                return (
                  <div key={c.id} className="flex flex-wrap justify-between border-b border-white/5 py-1.5 text-white">
                    <span>{tour?.season} • {tm?.name}: <strong>{pl?.name}</strong></span>
                    <span className="text-on-surface-muted">{c.notes}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Franchise Creation & Player Photo/Profile Editor */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded border border-outline bg-surface-secondary p-4">
              <h3 className="font-headline text-lg font-bold uppercase text-white">
                Register Participating Franchise
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input type="text" value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} placeholder="Team Name" className="col-span-2 rounded border border-outline-strong bg-black px-2.5 py-1.5 text-xs text-white" />
                <input type="text" value={newTeamShort} onChange={(e) => setNewTeamShort(e.target.value)} placeholder="TAG" className="rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-xs text-white" />
              </div>
              <div className="flex items-center gap-3">
                <input type="color" value={newTeamHex} onChange={(e) => setNewTeamHex(e.target.value)} className="h-8 w-12 rounded border border-outline-strong bg-black" />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await createTeamApi({ name: newTeamName, shortName: newTeamShort, accentHex: newTeamHex });
                      onSnapshotUpdate(res.snapshot);
                      setNewTeamName('');
                      setNewTeamShort('');
                      onNotify('success', 'Created participating franchise.');
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  className="rounded bg-primary px-4 py-1.5 font-mono text-xs font-bold uppercase text-white"
                >
                  + Create Team
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded border border-outline bg-surface-secondary p-4">
              <h3 className="font-headline text-lg font-bold uppercase text-white">
                Update Player Photo / IGN
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <ResilientImage src={editPlayerAvatar} alt={editPlayerName} className="h-12 w-12 rounded border border-outline-strong object-cover object-top" />
                <select value={editPlayerId} onChange={(e) => setEditPlayerId(e.target.value)} className="rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-xs text-white">
                  {snapshot.players.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.ign})</option>
                  ))}
                </select>
                <label className="cursor-pointer rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-[10px] text-white hover:border-primary">
                  <Upload className="mr-1 inline h-3 w-3 text-primary" /> Photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const dataUrl = await resizeFileToDataUrl(f, 480);
                        if (snapshot.backendConnected) {
                          const uploaded = await uploadMediaApi(dataUrl, f.name);
                          setEditPlayerAvatar(uploaded.url);
                          onNotify('info', 'Photo stored in SQLite media_assets — click Save Player Profile.');
                        } else {
                          setEditPlayerAvatar(dataUrl);
                        }
                      } catch (err: any) {
                        onNotify('error', err?.message || 'Failed to upload photo.');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={editPlayerName} onChange={(e) => setEditPlayerName(e.target.value)} placeholder="Name" className="rounded border border-outline-strong bg-black px-2.5 py-1.5 text-xs text-white" />
                <input type="text" value={editPlayerIgn} onChange={(e) => setEditPlayerIgn(e.target.value)} placeholder="IGN" className="rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-xs text-white" />
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await updatePlayerApi(editPlayerId, {
                      name: editPlayerName,
                      ign: editPlayerIgn,
                      avatar: editPlayerAvatar,
                    });
                    onSnapshotUpdate(res.snapshot);
                    onNotify('success', `Updated ${editPlayerName} profile across league.`);
                  } catch (err: any) {
                    onNotify('error', err.message);
                  }
                }}
                className="rounded bg-primary px-4 py-1.5 font-mono text-xs font-bold uppercase text-white"
              >
                Save Player Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. AUCTION CONTROL */}
      {section === 'auctions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-outline bg-surface-secondary p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newAuctionName}
                onChange={(e) => setNewAuctionName(e.target.value)}
                placeholder="New auction session name..."
                className="rounded border border-outline-strong bg-black px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleCreateAuction}
                className="rounded bg-primary px-4 py-1.5 font-mono text-xs font-bold uppercase text-white"
              >
                + Create Auction Session
              </button>
              {tourAuctions.length > 0 && (
                <select
                  value={activeAuction?.id ?? ''}
                  onChange={(e) => setSelectedAuctionId(e.target.value)}
                  className="rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-xs text-white"
                >
                  {tourAuctions.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.status})</option>
                  ))}
                </select>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenInteractiveArena}
              className="rounded border border-gold/50 bg-gold/10 px-3 py-1.5 font-mono text-xs font-bold uppercase text-gold"
            >
              Open Live Wheel Arena →
            </button>
          </div>

          {/* Register New Player Quickly */}
          <form onSubmit={handleRegisterPlayer} className="flex flex-wrap items-center gap-2 rounded border border-outline bg-surface-secondary p-3.5">
            <span className="font-mono text-[10px] font-bold uppercase text-on-surface-muted">Register New Player:</span>
            <input type="text" value={newPlayerName} onChange={(e) => setNewPlayerName(e.target.value)} placeholder="Name" className="rounded border border-outline-strong bg-black px-2.5 py-1.5 text-xs text-white" required />
            <input type="text" value={newPlayerIgn} onChange={(e) => setNewPlayerIgn(e.target.value)} placeholder="IGN" className="rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-xs text-white" required />
            <input type="number" value={newPlayerBaseCr} onChange={(e) => setNewPlayerBaseCr(e.target.value)} placeholder="Base Cr" className="w-24 rounded border border-outline-strong bg-black px-2.5 py-1.5 font-mono text-xs text-white" required />
            <button type="submit" className="rounded border border-outline-strong bg-white/10 px-3 py-1.5 font-mono text-xs font-bold uppercase text-white">+ Add Player</button>
            {activeAuction && (
              <div className="ml-auto flex items-center gap-2">
                <select value={addLotPlayerId} onChange={(e) => setAddLotPlayerId(e.target.value)} className="rounded border border-outline-strong bg-black px-2 py-1.5 font-mono text-xs text-white">
                  <option value="">Add existing player to auction...</option>
                  {snapshot.players.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({formatCroresShort(p.currentBasePriceInr)})</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!addLotPlayerId}
                  onClick={async () => {
                    if (!addLotPlayerId) return;
                    try {
                      const res = await addAuctionLotApi(activeAuction.id, { playerId: addLotPlayerId });
                      onSnapshotUpdate(res.snapshot);
                      setAddLotPlayerId('');
                      onNotify('success', 'Player added to auction at current market base price.');
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  className="rounded border border-primary/50 bg-primary/20 px-3 py-1.5 font-mono text-xs font-bold text-primary disabled:opacity-40"
                >
                  Add Lot
                </button>
              </div>
            )}
          </form>

          {/* Real-Time Budget Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {tourTeams.map((tt) => {
              const tm = snapshot.teams.find((t) => t.id === tt.teamId);
              return (
                <div key={tt.id} className="flex items-center justify-between rounded border border-outline bg-black/50 px-4 py-2.5 font-mono text-xs">
                  <span className="font-bold" style={{ color: tm?.accentHex }}>{tm?.name}</span>
                  <span className="text-white">
                    Remaining: <strong className="text-emerald-300">{formatCroresShort(tt.budgetInr - tt.spentInr)}</strong> / {formatCroresShort(tt.budgetInr)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Lots Control Table */}
          {activeAuction && (
            <div className="overflow-x-auto rounded border border-outline bg-surface-secondary">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-outline bg-black/50 text-[10px] uppercase text-on-surface-muted">
                    <th className="px-3 py-2.5">Player</th>
                    <th className="px-2 py-2.5">Base</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="px-2 py-2.5">Winning Team</th>
                    <th className="px-2 py-2.5">Price (Cr)</th>
                    <th className="px-2 py-2.5">Audit Reason</th>
                    <th className="px-3 py-2.5 text-right">Execute Transaction</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLots.map((lot) => {
                    const p = snapshot.players.find((x) => x.id === lot.playerId);
                    return (
                      <tr key={lot.id} className="border-b border-white/5 last:border-none">
                        <td className="px-3 py-2 font-sans font-bold text-white">{p?.name}</td>
                        <td className="px-2 py-2 text-gold">{formatCroresShort(lot.basePriceInr)}</td>
                        <td className="px-2 py-2">{lot.status}</td>
                        <td className="px-2 py-2">
                          <select
                            value={txTeamByLot[lot.id] || lot.winningTeamId || 'ace'}
                            onChange={(e) => setTxTeamByLot((s) => ({ ...s, [lot.id]: e.target.value }))}
                            className="rounded border border-outline-strong bg-black px-2 py-1 text-white"
                          >
                            {tourTeams.map((tt) => (
                              <option key={tt.teamId} value={tt.teamId}>{tt.teamId.toUpperCase()}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            step="0.5"
                            value={txPriceCrByLot[lot.id] ?? String((lot.purchasePriceInr ?? lot.basePriceInr) / CR)}
                            onChange={(e) => setTxPriceCrByLot((s) => ({ ...s, [lot.id]: e.target.value }))}
                            className="w-20 rounded border border-outline-strong bg-black px-2 py-1 text-white"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={txReasonByLot[lot.id] ?? ''}
                            onChange={(e) => setTxReasonByLot((s) => ({ ...s, [lot.id]: e.target.value }))}
                            placeholder="Reason..."
                            className="w-28 rounded border border-outline-strong bg-black px-2 py-1 text-white"
                          />
                        </td>
                        <td className="px-3 py-2 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleTransactLot(lot.id, lot.basePriceInr, 'SOLD', lot.status === 'SOLD')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-bold uppercase text-white"
                          >
                            {lot.status === 'SOLD' ? 'Correct SOLD' : 'Mark SOLD'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTransactLot(lot.id, lot.basePriceInr, 'UNSOLD', true)}
                            className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold uppercase text-amber-300"
                          >
                            Unsold
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. ROSTERS */}
      {section === 'rosters' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tourTeams.map((tt) => {
            const tm = snapshot.teams.find((t) => t.id === tt.teamId);
            const rows = snapshot.rosters.filter((r) => r.tournamentTeamId === tt.id);
            return (
              <div key={tt.id} className="rounded border border-outline bg-surface-secondary p-4">
                <div className="mb-3 flex justify-between border-b border-outline pb-2">
                  <span className="font-headline text-xl font-bold uppercase" style={{ color: tm?.accentHex }}>{tm?.name}</span>
                  <span className="font-mono text-xs text-white">Spent {formatCroresShort(tt.spentInr)} / {formatCroresShort(tt.budgetInr)}</span>
                </div>
                <div className="space-y-1.5 font-mono text-xs">
                  {rows.map((r) => {
                    const p = snapshot.players.find((x) => x.id === r.playerId);
                    return (
                      <div key={r.id} className="flex justify-between rounded bg-black/40 px-3 py-2 text-white">
                        <span>{p?.name} ({r.role})</span>
                        <span>{r.role === 'CAPTAIN' ? 'Captain' : formatCroresShort(r.purchasePriceInr)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 6. MATCH & PERFORMANCE ENTRY */}
      {section === 'matches' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {tourMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMatchId(m.id)}
                  className={`rounded border px-3 py-1 font-mono text-xs font-bold uppercase ${
                    selectedMatch?.id === m.id ? 'border-primary bg-primary text-white' : 'border-outline-strong bg-black text-on-surface-muted'
                  }`}
                >
                  M{m.matchNumber} ({m.status.slice(0, 4)})
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await createMatchApi({
                    tournamentId: selectedTournamentId,
                    matchNumber: tourMatches.length + 1,
                  });
                  onSnapshotUpdate(res.snapshot);
                  setSelectedMatchId(res.matchId);
                  onNotify('success', `Scheduled Match #${tourMatches.length + 1}.`);
                } catch (err: any) {
                  onNotify('error', err.message);
                }
              }}
              className="rounded border border-outline-strong bg-white/5 px-3 py-1 font-mono text-xs font-bold text-white"
            >
              + Add Match Slot
            </button>
          </div>

          {selectedMatch && (
            <div className="space-y-4 rounded border border-outline bg-surface-secondary p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <select value={matchStatus} onChange={(e) => setMatchStatus(e.target.value as any)} className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white">
                  <option value="UPCOMING">UPCOMING</option>
                  <option value="LIVE">LIVE</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="POSTPONED">POSTPONED</option>
                  <option value="NOT_PLAYED">NOT PLAYED</option>
                </select>
                <button
                  type="button"
                  onClick={() => setMatchPublished((p) => !p)}
                  className={`rounded border px-2 py-2 font-mono text-[10px] font-bold uppercase ${
                    matchPublished ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' : 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {matchPublished ? 'Published' : 'Unpublished'}
                </button>
                <select value={matchWinner} onChange={(e) => setMatchWinner(e.target.value)} disabled={matchStatus !== 'COMPLETED'} className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-40">
                  {tourTeams.map((tt) => (
                    <option key={tt.teamId} value={tt.teamId}>Winner: {tt.teamId.toUpperCase()}</option>
                  ))}
                </select>
                <input type="text" value={matchScheduledAt} onChange={(e) => setMatchScheduledAt(e.target.value)} placeholder="Schedule / Date" className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white" />
                <input type="text" value={matchFormat} onChange={(e) => setMatchFormat(e.target.value)} placeholder="Format" className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white" />
                <label className="flex cursor-pointer items-center justify-center gap-1 rounded border border-dashed border-white/25 bg-black px-2 py-2 font-mono text-[10px] text-on-surface-muted hover:text-white">
                  <Upload className="h-3.5 w-3.5 text-primary" /> Screenshot
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const dataUrl = await resizeFileToDataUrl(f, 900);
                        if (snapshot.backendConnected) {
                          const uploaded = await uploadMediaApi(dataUrl, f.name);
                          setMatchScreenshots((s) => [...s, uploaded.url].slice(0, 6));
                          onNotify('info', 'Match screenshot stored in SQLite media_assets.');
                        } else {
                          setMatchScreenshots((s) => [...s, dataUrl].slice(0, 6));
                        }
                      } catch (err: any) {
                        onNotify('error', err?.message || 'Failed to upload screenshot.');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <input type="text" value={matchNotes} onChange={(e) => setMatchNotes(e.target.value)} placeholder="Match notes / reschedule reason..." className="w-full rounded border border-outline-strong bg-black px-3 py-2 text-xs text-white" />
              {matchScreenshots.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {matchScreenshots.map((src, idx) => (
                    <div key={idx} className="relative">
                      <img src={src} alt={`M${selectedMatch.matchNumber}`} className="h-14 w-24 rounded border border-outline-strong object-cover" />
                      <button type="button" onClick={() => setMatchScreenshots((s) => s.filter((_, i) => i !== idx))} className="absolute -right-1 -top-1 rounded-full bg-red-600 p-0.5 text-white">
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto rounded border border-outline bg-black/50">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="border-b border-outline text-[10px] uppercase text-on-surface-muted">
                      <th className="px-2 py-2">Player</th>
                      <th className="px-2 py-2">Team</th>
                      <th className="px-2 py-2">Elims</th>
                      <th className="px-2 py-2">Dmg Dealt</th>
                      <th className="px-2 py-2">Deaths</th>
                      <th className="px-2 py-2">Dmg Taken</th>
                      <th className="px-2 py-2">Assists</th>
                      <th className="px-2 py-2 text-center">MVP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.players.map((p) => {
                      const row = perfDraft[p.id];
                      if (!row) return null;
                      const isMvp = matchMvpIds.includes(p.id);
                      return (
                        <tr key={p.id} className="border-b border-white/5 last:border-none">
                          <td className="px-2 py-1.5 font-sans font-bold text-white">{p.name}</td>
                          <td className="px-2 py-1.5">
                            <select
                              value={row.teamId}
                              onChange={(e) => setPerfDraft((d) => ({ ...d, [p.id]: { ...row, teamId: e.target.value } }))}
                              className="rounded border border-outline-strong bg-surface-card px-1.5 py-1 text-white"
                            >
                              {tourTeams.map((tt) => (
                                <option key={tt.teamId} value={tt.teamId}>{tt.teamId.toUpperCase()}</option>
                              ))}
                            </select>
                          </td>
                          {(['eliminations', 'damageDealt', 'timesEliminated', 'damageTaken', 'assists'] as const).map((field) => (
                            <td key={field} className="px-1.5 py-1.5">
                              <input
                                type="number"
                                min={0}
                                value={row[field]}
                                onChange={(e) => setPerfDraft((d) => ({ ...d, [p.id]: { ...row, [field]: e.target.value } }))}
                                placeholder="N/A"
                                className="w-16 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                              />
                            </td>
                          ))}
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setMatchMvpIds((ids) =>
                                  ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id]
                                )
                              }
                              className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                                isMvp ? 'border-gold bg-gold/20 text-gold' : 'border-outline-strong text-on-surface-muted'
                              }`}
                            >
                              <Crown className="inline h-3 w-3" /> {isMvp ? 'MVP' : 'Set'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={handleSaveMatch}
                className="rounded bg-primary px-5 py-2 font-headline text-base font-bold uppercase text-white"
              >
                Commit Match Result & Generate Base Price Suggestions
              </button>
            </div>
          )}
        </div>
      )}

      {/* 7. AUTOMATED MARKET VALUATION FORMULA, MANUAL OVERRIDE & AUDIT HISTORY */}
      {section === 'valuations' && (() => {
        const tourVals = snapshot.valuations.filter((v) => v.tournamentId === selectedTournamentId);
        const overrideTargetPlayer =
          snapshot.players.find((p) => p.id === manualOverridePlayerId) ?? snapshot.players[0];

        return (
          <div className="space-y-6">
            {/* Official Overall Tournament MVP Award (20% Valuation Factor) */}
            <div className="space-y-3 rounded-sm border border-gold/35 bg-surface-secondary p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2">
                <div>
                  <h3 className="font-headline text-lg font-bold uppercase text-white">
                    Official Overall Tournament MVP Award ({currentTour?.season})
                  </h3>
                  <p className="font-mono text-[10px] text-on-surface-muted">
                    Until officially declared, Overall Tournament MVP ({ruleOverallMvpWt}%) is excluded and remaining factors normalize proportionally to 100%. Declaring or clearing updates all market prices immediately.
                  </p>
                </div>
                <span
                  className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    currentTour?.overallMvpPlayerId
                      ? 'border-gold/50 bg-gold-container/50 text-gold'
                      : 'border-outline-strong bg-surface text-on-surface-muted'
                  }`}
                >
                  {currentTour?.overallMvpPlayerId ? 'FACTOR ACTIVE (20%)' : 'UNDECLARED — EXCLUDED'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={currentTour?.overallMvpPlayerId ?? ''}
                  onChange={async (e) => {
                    if (!currentTour) return;
                    const nextMvp = e.target.value || null;
                    try {
                      const res = await setOverallTournamentMvpApi(currentTour.id, nextMvp);
                      onSnapshotUpdate(res.snapshot);
                      onNotify(
                        'success',
                        nextMvp
                          ? 'Declared Overall Tournament MVP and recalculated 4-factor market valuations.'
                          : 'Cleared Overall Tournament MVP — weights proportionally normalized.'
                      );
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  aria-label="Official Overall Tournament MVP"
                  className="broadcast-input min-w-[260px] px-3 py-2 font-mono text-xs font-bold"
                >
                  <option value="">Undeclared — Exclude Overall MVP (Normalize 40/25/15)</option>
                  {snapshot.players.map((p) => (
                    <option key={p.id} value={p.id}>
                      Declare MVP: {p.name} ({p.ign})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Super Admin 4-Factor Formula & Limits Config */}
            <div className="space-y-3 rounded-sm border border-outline bg-surface-secondary p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2">
                <div>
                  <h3 className="font-headline text-lg font-bold uppercase text-white">
                    4-Factor BGMI Performance &amp; Market Formula
                  </h3>
                  <p className="font-mono text-[10px] text-on-surface-muted">
                    Uses ONLY Eliminations, Prior Perf/Tournaments, Match MVPs &amp; Declared Overall MVP. Zero damage, survival, placement or K/D factors.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await updateValuationRulesApi({
                          minChangePct: Number(ruleMinPct),
                          maxChangePct: Number(ruleMaxPct),
                          elimWeight: Number(ruleElimWt),
                          priorRecordWeight: Number(rulePriorWt),
                          matchMvpWeight: Number(ruleMatchMvpWt),
                          overallMvpWeight: Number(ruleOverallMvpWt),
                          smoothingFactor: Number(ruleSmoothing),
                          minMatchesFullWeight: Number(ruleMinMatches),
                          stepInr: Math.round(Number(ruleStepCr) * CR),
                          minFloorInr: Math.round(Number(ruleFloorCr) * CR),
                          maxCapInr: Math.round(Number(ruleCapCr) * CR),
                        });
                        onSnapshotUpdate(res.snapshot);
                        onNotify('success', '4-factor performance & valuation rules saved in SQLite.');
                      } catch (err: any) {
                        onNotify('error', err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-sm border border-outline-strong bg-white/10 px-3 py-1.5 font-mono text-xs font-bold uppercase text-white hover:border-primary"
                  >
                    <Sliders className="h-3.5 w-3.5" /> Save Formula Rules
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await recalculateValuationsApi(selectedTournamentId);
                        onSnapshotUpdate(res.snapshot);
                        onNotify('success', 'Recalculated & auto-published 4-factor player market values.');
                      } catch (err: any) {
                        onNotify('error', err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-sm bg-primary px-3.5 py-1.5 font-mono text-xs font-bold uppercase text-on-primary"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Recalculate &amp; Publish All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: 'Eliminations Wt %', val: ruleElimWt, set: setRuleElimWt },
                  { label: 'Prior Perf & Tours Wt %', val: rulePriorWt, set: setRulePriorWt },
                  { label: 'Match MVP Wt %', val: ruleMatchMvpWt, set: setRuleMatchMvpWt },
                  { label: 'Overall Tour MVP Wt %', val: ruleOverallMvpWt, set: setRuleOverallMvpWt },
                  { label: 'Min Chg %', val: ruleMinPct, set: setRuleMinPct },
                  { label: 'Max Chg %', val: ruleMaxPct, set: setRuleMaxPct },
                  { label: 'Smoothing (0.1–1)', val: ruleSmoothing, set: setRuleSmoothing },
                  { label: 'Full Wt Matches', val: ruleMinMatches, set: setRuleMinMatches },
                  { label: 'Step (Cr)', val: ruleStepCr, set: setRuleStepCr },
                  { label: 'Floor (Cr)', val: ruleFloorCr, set: setRuleFloorCr },
                  { label: 'Max Cap (Cr)', val: ruleCapCr, set: setRuleCapCr },
                ].map((f) => (
                  <div key={f.label}>
                    <label className="mb-1 block font-mono text-[10px] text-on-surface-muted">
                      {f.label}
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={f.val}
                      onChange={(e) => f.set(e.target.value)}
                      className="broadcast-input w-full px-2 py-1 font-mono text-xs"
                    />
                  </div>
                ))}
              </div>
              <div className="font-mono text-[10px] text-on-surface-muted">
                Active Factor Mix:{' '}
                <strong>
                  {ruleElimWt}% Kills / {rulePriorWt}% Prior Records / {ruleMatchMvpWt}% Match MVP /{' '}
                  {currentTour?.overallMvpPlayerId
                    ? `${ruleOverallMvpWt}% Overall MVP (Active)`
                    : `${ruleOverallMvpWt}% Overall MVP (Excluded → Normalized to 100%)`}
                </strong>{' '}
                • Historical Auction Purchase Prices remain strictly immutable.
              </div>
            </div>

            {/* Direct Admin Manual Override (Mandatory Reason + Permanent Audit Trail) */}
            <div className="space-y-3 rounded border border-amber-500/30 bg-surface-secondary p-4">
              <div>
                <h3 className="font-headline text-lg font-bold uppercase text-white">
                  Manual Player Market Value Override
                </h3>
                <p className="font-mono text-[10px] text-on-surface-muted">
                  Adjust any player&apos;s current market value immediately within configured floor/cap. Mandatory reason logged permanently in valuation history &amp; audit trail.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-on-surface-muted">Player</label>
                  <select
                    value={overrideTargetPlayer?.id ?? ''}
                    onChange={(e) => setManualOverridePlayerId(e.target.value)}
                    className="w-full rounded border border-outline-strong bg-black px-2.5 py-2 font-mono text-xs text-white"
                  >
                    {snapshot.players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — Now {formatCroresShort(p.currentBasePriceInr)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-on-surface-muted">
                    New Market Price (Cr)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={manualOverrideCr}
                    onChange={(e) => setManualOverrideCr(e.target.value)}
                    placeholder={overrideTargetPlayer ? String(overrideTargetPlayer.currentBasePriceInr / CR) : '20'}
                    className="w-full rounded border border-outline-strong bg-black px-2.5 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10px] text-on-surface-muted">
                    Mandatory Override Reason
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualOverrideReason}
                      onChange={(e) => setManualOverrideReason(e.target.value)}
                      placeholder="e.g. Role switch / tournament clutch impact adjustment..."
                      className="flex-1 rounded border border-outline-strong bg-black px-2.5 py-2 font-body text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!overrideTargetPlayer) return;
                        try {
                          const crVal = Number(manualOverrideCr);
                          const res = await overridePlayerMarketPriceApi(overrideTargetPlayer.id, {
                            overridePriceInr: Math.round(crVal * CR),
                            reason: manualOverrideReason,
                            tournamentId: selectedTournamentId,
                          });
                          onSnapshotUpdate(res.snapshot);
                          setManualOverrideCr('');
                          setManualOverrideReason('');
                          onNotify('success', `Published manual market override for ${overrideTargetPlayer.name}.`);
                        } catch (err: any) {
                          onNotify('error', err.message);
                        }
                      }}
                      className="shrink-0 rounded bg-amber-600 px-3.5 py-2 font-mono text-xs font-bold uppercase text-white hover:bg-amber-500"
                    >
                      Publish Override
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Published Market Prices & Immutable Audit Ledger */}
            <div className="rounded border border-outline bg-surface-secondary">
              <div className="border-b border-outline px-4 py-3 font-headline text-lg font-bold uppercase text-white">
                Permanent Automated &amp; Manual Market History ({tourVals.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="border-b border-outline bg-black/50 text-[10px] uppercase text-on-surface-muted">
                      <th className="px-3 py-2">Player</th>
                      <th className="px-2 py-2 text-right">Prev → Published</th>
                      <th className="px-2 py-2">Score / Trend</th>
                      <th className="px-2 py-2">Source / Status</th>
                      <th className="px-2 py-2">Timestamp</th>
                      <th className="px-3 py-2">Calculation / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tourVals.map((v) => {
                      const pl = snapshot.players.find((p) => p.id === v.playerId);
                      const isSuperseded = v.status === 'SUPERSEDED';
                      return (
                        <tr
                          key={v.id}
                          className={`border-b border-white/5 last:border-none ${isSuperseded ? 'opacity-50' : ''}`}
                        >
                          <td className="px-3 py-2 font-sans font-bold text-white">{pl?.name}</td>
                          <td className="px-2 py-2 text-right">
                            {formatCroresShort(v.oldBasePriceInr)} →{' '}
                            <strong className="text-gold">
                              {formatCroresShort(v.finalBasePriceInr ?? v.suggestedBasePriceInr)}
                            </strong>{' '}
                            <span className={v.changePct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                              ({v.changePct >= 0 ? `+${v.changePct}%` : `${v.changePct}%`})
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            <span className="text-white">{v.breakdown.performanceScore}/100</span>{' '}
                            <span
                              className={
                                v.trendDirection === 'RISING'
                                  ? 'text-emerald-400'
                                  : v.trendDirection === 'FALLING'
                                    ? 'text-red-400'
                                    : 'text-on-surface-muted'
                              }
                            >
                              • {v.trendDirection}
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                v.status === 'SUPERSEDED'
                                  ? 'border-outline-strong bg-white/5 text-on-surface-muted'
                                  : v.sourceType === 'MANUAL_OVERRIDE'
                                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                                    : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {v.status === 'SUPERSEDED' ? 'SUPERSEDED' : v.sourceType ?? 'AUTO_MATCH'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-on-surface-muted">
                            {(v.reviewedAt ?? v.createdAt).slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="px-3 py-2 font-body text-xs text-on-surface-muted">{v.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 8. REPORTS & AUDIT LOGS */}
      {section === 'audit' && (
        <div className="space-y-4">
          <div className="space-y-2.5 rounded border border-outline bg-surface-secondary p-4">
            <div className="font-mono text-xs font-bold uppercase text-white">
              Complete League CSV Exports ({currentTour?.season})
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => downloadCsvReport('sapl-tournaments.csv', exportTournamentSummaryCSV(snapshot))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Tournaments</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-auctions-${selectedTournamentId}.csv`, exportAuctionTransactionsCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Auction Transactions</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-rosters-${selectedTournamentId}.csv`, exportRostersCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Team Rosters</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-scorecards-${selectedTournamentId}.csv`, exportMatchScorecardsCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Match Scorecards &amp; Stats</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-valuations-${selectedTournamentId}.csv`, exportValuationHistoryCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Valuation History</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-team-roi-${selectedTournamentId}.csv`, exportTeamInvestmentCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:border-primary"><Download className="h-3 w-3 text-primary" /> Team Investment ROI</button>
              <button type="button" onClick={() => downloadCsvReport(`sapl-player-market-${selectedTournamentId}.csv`, exportMarketAndRoiCSV(snapshot, selectedTournamentId))} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white"><Download className="h-3 w-3" /> Player Value ROI</button>
            </div>
          </div>

          {/* Admin Database Backup, Recovery & Integrity Console */}
          <div className="space-y-4 rounded border border-emerald-500/35 bg-[#161B1A] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                  ADMIN-ONLY SQLITE RECOVERY &amp; MIGRATIONS
                </div>
                <h3 className="font-headline text-xl font-bold uppercase text-white">
                  Database Backup, Restore &amp; Integrity Checks
                </h3>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await fetchDiskBackupsApi();
                      setDiskBackups(res.backups);
                      onNotify('info', `Found ${res.backups.length} automatic server backup(s).`);
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-white/5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white"
                >
                  Auto-Backups ({diskBackups.length})
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const rep = await checkDbIntegrityApi();
                      setIntegrityReport(rep);
                      onNotify(rep.healthy ? 'success' : 'error', rep.healthy ? `Database healthy (schema v${rep.schemaVersion}, 0 FK errors).` : 'Integrity check found issues!');
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-emerald-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Run Integrity Check
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const bundle = await fetchDbBackupBundleApi();
                      const json = JSON.stringify(bundle, null, 2);
                      const blob = new Blob([json], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `sapl-db-backup-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      onNotify('success', `Downloaded verified backup (sha256: ${bundle.sha256.slice(0, 10)}…).`);
                    } catch (err: any) {
                      onNotify('error', err.message);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white"
                >
                  <Download className="h-3.5 w-3.5" /> Download JSON Backup
                </button>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-amber-200">
                  <Upload className="h-3.5 w-3.5" /> Load Backup File
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const txt = await f.text();
                        const parsed = JSON.parse(txt);
                        setPendingRestoreBundle(parsed);
                        onNotify('info', 'Backup loaded — review summary and confirm restore below.');
                      } catch {
                        onNotify('error', 'Invalid JSON backup file.');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {pendingRestoreBundle && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-400/50 bg-amber-950/40 p-3 font-mono text-xs">
                <div className="text-amber-100">
                  Ready to restore backup from <strong>{pendingRestoreBundle.createdAt}</strong> (Schema v{pendingRestoreBundle.schemaVersion}, SHA-256: {String(pendingRestoreBundle.sha256 || '').slice(0, 12)}…)
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await restoreDbBackupBundleApi(pendingRestoreBundle);
                        onSnapshotUpdate(res.snapshot);
                        setIntegrityReport(res.report);
                        setPendingRestoreBundle(null);
                        onNotify('success', 'Database restored & integrity verified cleanly.');
                      } catch (err: any) {
                        onNotify('error', err.message);
                      }
                    }}
                    className="rounded bg-amber-600 px-3 py-1 font-bold uppercase text-white"
                  >
                    Confirm Atomic Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingRestoreBundle(null)}
                    className="rounded border border-outline-strong px-2.5 py-1 text-on-surface-muted"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {integrityReport && (
              <div className="grid grid-cols-1 gap-3 rounded border border-outline bg-black/50 p-3 font-mono text-xs sm:grid-cols-4">
                <div>
                  <div className="text-[10px] text-on-surface-muted">HEALTH STATUS</div>
                  <div className={`font-bold ${integrityReport.healthy ? 'text-emerald-400' : 'text-red-400'}`}>
                    {integrityReport.healthy ? 'HEALTHY (OK)' : 'ISSUES FOUND'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-on-surface-muted">SCHEMA / MIGRATIONS</div>
                  <div className="font-bold text-white">
                    v{integrityReport.schemaVersion} ({integrityReport.migrations?.length ?? 0} applied)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-on-surface-muted">FOREIGN KEYS / SQLITE</div>
                  <div className="font-bold text-white">
                    {integrityReport.foreignKeyViolations} FK err • {integrityReport.sqliteIntegrity}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-on-surface-muted">RECORD COUNTS</div>
                  <div className="text-[11px] text-white">
                    {integrityReport.counts?.tournaments ?? 0}T • {integrityReport.counts?.players ?? 0}P • {integrityReport.counts?.matches ?? 0}M • {integrityReport.counts?.audit_logs ?? 0} Logs
                  </div>
                </div>
              </div>
            )}

            {diskBackups.length > 0 && (
              <div className="space-y-1.5 rounded border border-outline bg-black/50 p-3 font-mono text-xs">
                <div className="text-[10px] font-bold uppercase text-on-surface-muted">
                  Automatic Server Backups (data/backups)
                </div>
                {diskBackups.slice(0, 6).map((b) => (
                  <div
                    key={b.filename}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 py-1.5 last:border-none"
                  >
                    <div>
                      <span className="font-bold text-white">{b.reason}</span>
                      <span className="ml-2 text-[10px] text-on-surface-muted">
                        {b.createdAt} • {Math.round(b.sizeBytes / 1024)} KB
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await restoreDiskBackupFileApi(b.filename);
                          onSnapshotUpdate(res.snapshot);
                          setIntegrityReport(res.report);
                          onNotify('success', `Restored server checkpoint ${b.filename}`);
                        } catch (err: any) {
                          onNotify('error', err.message);
                        }
                      }}
                      className="rounded border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-200 hover:bg-amber-500/25"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="max-h-96 space-y-2 overflow-y-auto rounded border border-outline bg-surface-secondary p-4 font-mono text-xs">
            {snapshot.auditLogs.map((log) => (
              <div key={log.id} className="rounded border border-white/5 bg-black/45 p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-primary">
                    {log.action} • {log.actorName}
                  </span>
                  <span className="text-[10px] text-on-surface-muted">{log.createdAt}</span>
                </div>
                <div className="mt-1 text-white">{log.summary}</div>
                {log.reason && <div className="text-[10px] text-on-surface-muted">Reason: {log.reason}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
