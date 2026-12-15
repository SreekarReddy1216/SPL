import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Lock,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  Unlock,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import {
  clearMatchData,
  clearRatingOverride,
  computeMatchRatings,
  saveMatchResult,
  setRatingOverride,
  updatePlayerProfile,
  updateRatingConfig,
} from '../../engine/gameAnalyticsEngine';
import type {
  GameAnalyticsState,
  GameMatchStatus,
  GameTeamId,
  PlayerMatchStats,
  RatingWeights,
} from '../../types/gameAnalytics';
import { ResilientImage } from '../ResilientImage';
import { RatingBadge } from './RatingBadge';

interface AdminWorkspaceProps {
  state: GameAnalyticsState;
  onUpdateState: (next: GameAnalyticsState) => void;
  onResetAll: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onCloseAdmin: () => void;
}

const ADMIN_PASSCODE = '2026';

async function resizeImageToWebp(file: File, maxDim = 960): Promise<string> {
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
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

export function AdminWorkspace({
  state,
  onUpdateState,
  onResetAll,
  onNotify,
  onCloseAdmin,
}: AdminWorkspaceProps) {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [activeTab, setActiveTab] = useState<'matches' | 'players' | 'ratings'>('matches');

  // --- Match Editor State ---
  const [selectedMatchId, setSelectedMatchId] = useState<string>('match_3');
  const selectedMatch =
    state.matches.find((m) => m.id === selectedMatchId) ?? state.matches[0];
  const [status, setStatus] = useState<GameMatchStatus>(selectedMatch.status);
  const [published, setPublished] = useState<boolean>(selectedMatch.published);
  const [winnerId, setWinnerId] = useState<GameTeamId | null>(selectedMatch.winnerId);
  const [mvpIds, setMvpIds] = useState<string[]>(selectedMatch.mvpPlayerIds);
  const [date, setDate] = useState(selectedMatch.date);
  const [notes, setNotes] = useState(selectedMatch.notes);
  const [screenshots, setScreenshots] = useState<string[]>(selectedMatch.screenshots);
  const [rows, setRows] = useState<PlayerMatchStats[]>(selectedMatch.playerStats);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // --- Player Editor State ---
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(state.players[0].id);
  const selectedPlayer =
    state.players.find((p) => p.id === selectedPlayerId) ?? state.players[0];
  const [playerName, setPlayerName] = useState(selectedPlayer.name);
  const [playerIgn, setPlayerIgn] = useState(selectedPlayer.ign);
  const [playerAvatar, setPlayerAvatar] = useState(selectedPlayer.avatar);

  // --- Rating Config & Override State ---
  const [weights, setWeights] = useState<RatingWeights>(state.ratingConfig.weights);
  const [minCoverage, setMinCoverage] = useState<number>(state.ratingConfig.minDataWeightPct);
  const [versionNote, setVersionNote] = useState('');
  const [ovrMatchId, setOvrMatchId] = useState<string>('match_1');
  const [ovrPlayerId, setOvrPlayerId] = useState<string>(state.players[0].id);
  const [ovrValue, setOvrValue] = useState<string>('8.5');
  const [ovrReason, setOvrReason] = useState<string>('');

  useEffect(() => {
    setStatus(selectedMatch.status);
    setPublished(selectedMatch.published);
    setWinnerId(selectedMatch.winnerId);
    setMvpIds(selectedMatch.mvpPlayerIds);
    setDate(selectedMatch.date);
    setNotes(selectedMatch.notes);
    setScreenshots(selectedMatch.screenshots);
    setRows(selectedMatch.playerStats.map((r) => ({ ...r })));
    setConfirmClear(false);
  }, [selectedMatch]);

  useEffect(() => {
    setPlayerName(selectedPlayer.name);
    setPlayerIgn(selectedPlayer.ign);
    setPlayerAvatar(selectedPlayer.avatar);
  }, [selectedPlayer]);

  useEffect(() => {
    setWeights(state.ratingConfig.weights);
    setMinCoverage(state.ratingConfig.minDataWeightPct);
  }, [state.ratingConfig]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === ADMIN_PASSCODE) {
      setIsUnlocked(true);
      setPinInput('');
      onNotify('success', 'Admin Workspace unlocked.');
    } else {
      onNotify('error', 'Incorrect Admin PIN. (Default organizer PIN: 2026)');
    }
  };

  const updateRowField = (
    playerId: string,
    field: keyof Omit<PlayerMatchStats, 'playerId'>,
    rawValue: string
  ) => {
    const trimmed = rawValue.trim();
    let parsed: number | null = null;
    if (trimmed !== '') {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0) return;
      parsed = Math.round(n);
    }
    setRows((prev) =>
      prev.map((row) => (row.playerId === playerId ? { ...row, [field]: parsed } : row))
    );
  };

  const handleSaveMatch = () => {
    const res = saveMatchResult(state, {
      matchId: selectedMatch.id,
      status,
      published,
      winnerId: status === 'COMPLETED' ? winnerId : null,
      mvpPlayerIds: status === 'COMPLETED' ? mvpIds : [],
      date,
      notes,
      screenshots,
      playerStats: rows,
    });
    if (!res.ok) {
      onNotify('error', res.error ?? 'Failed to save match.');
      return;
    }
    onUpdateState(res.state);
    onNotify('success', `Match ${selectedMatch.matchNumber} updated and analytics recalculated.`);
  };

  const handleCancelMatchEdits = () => {
    setStatus(selectedMatch.status);
    setPublished(selectedMatch.published);
    setWinnerId(selectedMatch.winnerId);
    setMvpIds(selectedMatch.mvpPlayerIds);
    setDate(selectedMatch.date);
    setNotes(selectedMatch.notes);
    setScreenshots(selectedMatch.screenshots);
    setRows(selectedMatch.playerStats.map((r) => ({ ...r })));
    onNotify('info', 'Reverted unsaved match edits.');
  };

  const handleSavePlayer = () => {
    const res = updatePlayerProfile(state, {
      playerId: selectedPlayer.id,
      name: playerName,
      ign: playerIgn,
      avatar: playerAvatar,
    });
    if (!res.ok) {
      onNotify('error', res.error ?? 'Unable to update player.');
      return;
    }
    onUpdateState(res.state);
    onNotify('success', `Player ${playerName} (${playerIgn}) updated across all views.`);
  };

  const handleSaveRatingConfig = () => {
    const res = updateRatingConfig(state, {
      weights,
      minDataWeightPct: minCoverage,
      note: versionNote,
    });
    if (!res.ok) {
      onNotify('error', res.error ?? 'Unable to update rating configuration.');
      return;
    }
    onUpdateState(res.state);
    setVersionNote('');
    onNotify(
      'success',
      `Saved rating model ${res.state.ratingConfig.algorithmVersion} and recalculated all scores.`
    );
  };

  const handleApplyOverride = () => {
    const num = Number(ovrValue);
    const res = setRatingOverride(state, {
      matchId: ovrMatchId,
      playerId: ovrPlayerId,
      rating: num,
      reason: ovrReason,
    });
    if (!res.ok) {
      onNotify('error', res.error ?? 'Unable to apply rating override.');
      return;
    }
    onUpdateState(res.state);
    setOvrReason('');
    onNotify('success', 'Manual rating override recorded in audit log.');
  };

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const encoded: string[] = [];
      for (const file of Array.from(files).slice(0, 3)) {
        encoded.push(await resizeImageToWebp(file, 960));
      }
      setScreenshots((prev) => [...prev, ...encoded].slice(0, 6));
      onNotify('success', 'Match screenshot attached.');
    } catch {
      onNotify('error', 'Could not read image. Use JPG, PNG, or WebP.');
    }
    e.target.value = '';
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await resizeImageToWebp(file, 480);
      setPlayerAvatar(url);
      onNotify('info', 'Photo preview updated — click Save Player Profile to apply.');
    } catch {
      onNotify('error', 'Failed to load player photo.');
    }
    e.target.value = '';
  };

  const ovrMatchObj = state.matches.find((m) => m.id === ovrMatchId) ?? state.matches[0];
  const ovrMatchRatings = computeMatchRatings(state, ovrMatchObj);

  return (
    <div className="space-y-5 rounded-sm border border-primary/35 bg-surface-secondary p-5 sm:p-6">
      {/* Top Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline pb-4">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-primary">
            PRIVATE ORGANIZER CONSOLE • NOT IN PUBLIC NAVIGATION
          </span>
          <h2 className="font-headline text-3xl font-bold uppercase tracking-wide text-white">
            TOURNAMENT ADMIN WORKSPACE
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {isUnlocked && (
            <button
              type="button"
              onClick={() => setIsUnlocked(false)}
              className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-white/5 px-3 py-1.5 font-mono text-xs uppercase text-on-surface-muted hover:text-white"
            >
              <Lock className="h-3.5 w-3.5" /> Lock Admin
            </button>
          )}
          <button
            type="button"
            onClick={onCloseAdmin}
            className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-white/10 px-3 py-1.5 font-mono text-xs font-bold uppercase text-white hover:bg-white/15"
          >
            <X className="h-3.5 w-3.5" /> Exit to Public View
          </button>
        </div>
      </div>

      {!isUnlocked ? (
        <div className="flex flex-col items-start justify-between gap-4 rounded border border-outline bg-surface-secondary p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="rounded border border-primary/40 bg-primary/15 p-3 text-primary">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-headline text-xl font-bold uppercase text-white">
                Authentication Required
              </h3>
              <p className="font-body text-sm text-on-surface-muted">
                Unlock to manage match results, 10-player telemetry spreadsheets, player photos/IGNs, rating weights, and manual overrides.{' '}
                <span className="font-mono text-xs text-white/75">(Organizer PIN: 2026)</span>
              </p>
            </div>
          </div>
          <form onSubmit={handleUnlock} className="flex w-full gap-2 sm:w-auto">
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Admin PIN"
              className="w-36 rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-headline text-sm font-bold uppercase tracking-wider text-white hover:opacity-90"
            >
              <Unlock className="h-4 w-4" /> Unlock
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Admin Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('matches')}
                className={`inline-flex items-center gap-1.5 rounded border px-3.5 py-2 font-mono text-xs font-bold uppercase transition ${
                  activeTab === 'matches'
                    ? 'border-primary bg-primary text-white'
                    : 'border-outline-strong bg-surface-secondary text-on-surface-muted hover:text-white'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" /> Match Management
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('players')}
                className={`inline-flex items-center gap-1.5 rounded border px-3.5 py-2 font-mono text-xs font-bold uppercase transition ${
                  activeTab === 'players'
                    ? 'border-primary bg-primary text-white'
                    : 'border-outline-strong bg-surface-secondary text-on-surface-muted hover:text-white'
                }`}
              >
                <UserCog className="h-3.5 w-3.5" /> Player Management
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ratings')}
                className={`inline-flex items-center gap-1.5 rounded border px-3.5 py-2 font-mono text-xs font-bold uppercase transition ${
                  activeTab === 'ratings'
                    ? 'border-primary bg-primary text-white'
                    : 'border-outline-strong bg-surface-secondary text-on-surface-muted hover:text-white'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" /> Rating Model & Overrides
              </button>
            </div>

            {!confirmResetAll ? (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-white/5 px-3 py-1.5 font-mono text-xs uppercase text-on-surface-muted hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restore Official Seed
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded border border-amber-500/50 bg-amber-950/40 px-3 py-1.5">
                <span className="font-mono text-xs text-amber-200">Reset all data?</span>
                <button
                  type="button"
                  onClick={() => {
                    onResetAll();
                    setConfirmResetAll(false);
                  }}
                  className="rounded bg-amber-600 px-2.5 py-1 font-mono text-xs font-bold text-white"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  className="font-mono text-xs text-on-surface-muted"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {/* TAB 1: MATCH MANAGEMENT */}
          {activeTab === 'matches' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {state.matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`rounded border px-3 py-1.5 font-mono text-xs font-bold uppercase transition ${
                      m.id === selectedMatch.id
                        ? 'border-primary bg-primary text-white'
                        : m.status === 'POSTPONED'
                        ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                        : 'border-outline-strong bg-surface-secondary text-on-surface-muted hover:text-white'
                    }`}
                  >
                    M{m.matchNumber} {!m.published ? '(Draft)' : ''}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                    Match Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as GameMatchStatus)}
                    className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white focus:border-primary focus:outline-none"
                  >
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="POSTPONED">POSTPONED</option>
                    <option value="UPCOMING">UPCOMING</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                    Public Visibility
                  </label>
                  <button
                    type="button"
                    onClick={() => setPublished((p) => !p)}
                    className={`w-full rounded border px-3 py-2 font-mono text-xs font-bold uppercase ${
                      published
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {published ? 'PUBLISHED TO PUBLIC' : 'UNPUBLISHED DRAFT'}
                  </button>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                    Match Winner
                  </label>
                  <select
                    value={winnerId ?? ''}
                    disabled={status !== 'COMPLETED'}
                    onChange={(e) =>
                      setWinnerId((e.target.value || null) as GameTeamId | null)
                    }
                    className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-40 focus:border-primary focus:outline-none"
                  >
                    <option value="">Select Winner...</option>
                    <option value="ace">TEAM ACE</option>
                    <option value="intrepid">INTREPID ESPORTS</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                    Date / Schedule
                  </label>
                  <input
                    type="text"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    placeholder="Day 2 • Rescheduled"
                    className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                    Screenshots
                  </label>
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-dashed border-white/25 bg-black px-3 py-2 font-mono text-xs text-on-surface-muted hover:border-primary hover:text-white">
                    <Upload className="h-3.5 w-3.5 text-primary" /> Upload Image
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={handleScreenshotUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                  Match Notes / Reschedule Reason
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-body text-xs text-white focus:border-primary focus:outline-none"
                />
              </div>

              {screenshots.length > 0 && (
                <div className="flex flex-wrap gap-2.5">
                  {screenshots.map((src, idx) => (
                    <div key={idx} className="relative">
                      <img
                        src={src}
                        alt={`Upload ${idx + 1}`}
                        className="h-16 w-28 rounded border border-outline-strong object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setScreenshots((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-0.5 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Spreadsheet 10-Player Telemetry Input */}
              {status !== 'UPCOMING' && (
                <div className="overflow-hidden rounded border border-outline-strong bg-black/60">
                  <div className="border-b border-outline px-3 py-2 font-mono text-[10px] text-on-surface-muted">
                    Leave unrecorded metrics blank to keep <span className="text-white">N/A</span>.
                    Ratings automatically unlock when active metric weights reach{' '}
                    <span className="text-white">{state.ratingConfig.minDataWeightPct}%</span>.
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs">
                      <thead>
                        <tr className="border-b border-outline text-[10px] uppercase text-on-surface-muted">
                          <th className="px-3 py-2">Player</th>
                          <th className="px-2 py-2">Elims *</th>
                          <th className="px-2 py-2">Dmg Dealt</th>
                          <th className="px-2 py-2">Deaths</th>
                          <th className="px-2 py-2">Dmg Taken</th>
                          <th className="px-2 py-2">Assists</th>
                          <th className="px-2 py-2">Survival(s)</th>
                          <th className="px-2 py-2 text-center">MVP</th>
                        </tr>
                      </thead>
                      <tbody>
                        {state.players.map((player) => {
                          const row = rows.find((r) => r.playerId === player.id);
                          const isMvp = mvpIds.includes(player.id);
                          return (
                            <tr key={player.id} className="border-b border-white/5 last:border-none">
                              <td className="px-3 py-2">
                                <span
                                  className={`font-sans text-xs font-bold ${
                                    player.teamId === 'ace' ? 'text-ace' : 'text-intrepid'
                                  }`}
                                >
                                  {player.name}
                                </span>
                                <div className="text-[9px] text-on-surface-muted">{player.ign}</div>
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.eliminations ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'eliminations', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-16 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.damageDealt ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'damageDealt', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-20 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.timesEliminated ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'timesEliminated', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-16 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.damageTaken ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'damageTaken', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-20 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.assists ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'assists', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-16 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={row?.survivalTimeSeconds ?? ''}
                                  onChange={(e) =>
                                    updateRowField(player.id, 'survivalTimeSeconds', e.target.value)
                                  }
                                  placeholder="N/A"
                                  className="w-20 rounded border border-outline-strong bg-surface-card px-2 py-1 text-white"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                <button
                                  type="button"
                                  disabled={status !== 'COMPLETED'}
                                  onClick={() =>
                                    setMvpIds((prev) =>
                                      prev.includes(player.id)
                                        ? prev.filter((i) => i !== player.id)
                                        : [...prev, player.id]
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-bold uppercase ${
                                    isMvp
                                      ? 'border-gold bg-gold/20 text-gold'
                                      : 'border-outline-strong bg-white/5 text-on-surface-muted'
                                  }`}
                                >
                                  <CheckCircle2 className="h-3 w-3" /> {isMvp ? 'MVP' : 'Set'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div>
                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-xs font-bold uppercase text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Clear Match {selectedMatch.matchNumber}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 rounded border border-red-500/50 bg-red-950/60 px-3 py-1.5">
                      <span className="font-mono text-xs text-red-200">
                        Reset Match {selectedMatch.matchNumber}?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = clearMatchData(state, selectedMatch.id, 'UPCOMING');
                          if (res.ok) onUpdateState(res.state);
                          setConfirmClear(false);
                          onNotify('info', `Match ${selectedMatch.matchNumber} reset to UPCOMING.`);
                        }}
                        className="rounded bg-red-600 px-2.5 py-1 font-mono text-xs font-bold text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="font-mono text-xs text-on-surface-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelMatchEdits}
                    className="rounded border border-outline-strong bg-white/5 px-4 py-2 font-mono text-xs font-bold uppercase text-on-surface-muted hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMatch}
                    className="inline-flex items-center gap-1.5 rounded bg-primary px-5 py-2 font-headline text-base font-bold uppercase tracking-wider text-white hover:opacity-90"
                  >
                    <Save className="h-4 w-4" /> Save & Recalculate
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PLAYER MANAGEMENT */}
          {activeTab === 'players' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-4">
                {state.players.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlayerId(p.id)}
                    className={`flex w-full items-center gap-3 rounded border p-2.5 text-left transition ${
                      p.id === selectedPlayerId
                        ? 'border-primary bg-primary/15 text-white'
                        : 'border-outline bg-surface-secondary text-on-surface-muted hover:text-white'
                    }`}
                  >
                    <ResilientImage
                      src={p.avatar}
                      alt={p.name}
                      className="h-9 w-9 rounded object-cover object-top"
                    />
                    <div>
                      <div className="font-sans text-sm font-bold text-white">{p.name}</div>
                      <div className="font-mono text-[10px]">
                        {p.ign} • {state.teams[p.teamId].shortName}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              <div className="space-y-4 rounded border border-outline bg-surface-secondary p-5 lg:col-span-8">
                <div className="flex flex-wrap items-center gap-4">
                  <ResilientImage
                    src={playerAvatar}
                    alt={playerName}
                    className="h-20 w-20 rounded border border-outline-strong object-cover object-top"
                  />
                  <div>
                    <h4 className="font-headline text-2xl font-bold uppercase text-white">
                      Edit {selectedPlayer.name}
                    </h4>
                    <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-xs text-white hover:border-primary">
                      <Upload className="h-3.5 w-3.5 text-primary" /> Upload New Photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-sans text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                      In-Game Name (IGN)
                    </label>
                    <input
                      type="text"
                      value={playerIgn}
                      onChange={(e) => setPlayerIgn(e.target.value)}
                      className="w-full rounded border border-outline-strong bg-black px-3 py-2 font-mono text-sm text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSavePlayer}
                  className="inline-flex items-center gap-1.5 rounded bg-primary px-5 py-2 font-headline text-base font-bold uppercase text-white"
                >
                  <Save className="h-4 w-4" /> Save Player Profile
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: RATING MODEL, OVERRIDES & AUDIT LOG */}
          {activeTab === 'ratings' && (
            <div className="space-y-6">
              {/* Weight Config */}
              <div className="rounded border border-outline bg-surface-secondary p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-headline text-xl font-bold uppercase text-white">
                      Performance Rating Weights (Current: {state.ratingConfig.algorithmVersion})
                    </h4>
                    <p className="font-body text-xs text-on-surface-muted">
                      Unavailable metrics redistribute weights proportionally. Matches below the minimum telemetry threshold display PENDING RATING.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      ['eliminations', 'Eliminations (%)'],
                      ['damageDealt', 'Damage Dealt (%)'],
                      ['survivalPlacement', 'Survival / Placement (%)'],
                      ['assistsContribution', 'Assists / Team (%)'],
                      ['survivalEfficiency', 'Survival Efficiency (%)'],
                      ['matchWin', 'Match Win Bonus (%)'],
                    ] as [keyof RatingWeights, string][]
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                        {label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={weights[key]}
                        onChange={(e) =>
                          setWeights((w) => ({
                            ...w,
                            [key]: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-xs text-white"
                      />
                    </div>
                  ))}
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                      Min Data Coverage (%)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={minCoverage}
                      onChange={(e) => setMinCoverage(Number(e.target.value) || 50)}
                      className="w-full rounded border border-outline-strong bg-black px-3 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-on-surface-muted">
                      Version Change Note
                    </label>
                    <input
                      type="text"
                      value={versionNote}
                      onChange={(e) => setVersionNote(e.target.value)}
                      placeholder="Optional note..."
                      className="w-full rounded border border-outline-strong bg-black px-3 py-1.5 font-body text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveRatingConfig}
                  className="mt-4 inline-flex items-center gap-1.5 rounded bg-primary px-5 py-2 font-headline text-sm font-bold uppercase text-white"
                >
                  <Save className="h-4 w-4" /> Save Weights & Recalculate Ratings
                </button>
              </div>

              {/* Manual Override Tool */}
              <div className="rounded border border-outline bg-surface-secondary p-5">
                <h4 className="font-headline text-xl font-bold uppercase text-white">
                  Manual Match Rating Override (Auditable)
                </h4>
                <p className="mb-3 font-body text-xs text-on-surface-muted">
                  Calculated ratings are always preserved alongside manual overrides. A written reason is mandatory.
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <select
                    value={ovrMatchId}
                    onChange={(e) => setOvrMatchId(e.target.value)}
                    className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                  >
                    {state.matches
                      .filter((m) => m.status === 'COMPLETED')
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          Match {m.matchNumber}
                        </option>
                      ))}
                  </select>

                  <select
                    value={ovrPlayerId}
                    onChange={(e) => setOvrPlayerId(e.target.value)}
                    className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                  >
                    {state.players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Calc:{' '}
                        {ovrMatchRatings[p.id]?.calculatedScore?.toFixed(1) ?? 'PENDING'})
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={10}
                    value={ovrValue}
                    onChange={(e) => setOvrValue(e.target.value)}
                    placeholder="0.0 - 10.0"
                    className="rounded border border-outline-strong bg-black px-3 py-2 font-mono text-xs text-white"
                  />

                  <input
                    type="text"
                    value={ovrReason}
                    onChange={(e) => setOvrReason(e.target.value)}
                    placeholder="Required override reason..."
                    className="rounded border border-outline-strong bg-black px-3 py-2 font-body text-xs text-white"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleApplyOverride}
                  className="mt-3 rounded border border-amber-400/50 bg-amber-500/20 px-4 py-1.5 font-mono text-xs font-bold uppercase text-amber-200"
                >
                  Apply Rating Override
                </button>

                {state.ratingOverrides.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-outline pt-3">
                    <div className="font-mono text-[10px] uppercase text-on-surface-muted">
                      ACTIVE MANUAL OVERRIDES
                    </div>
                    {state.ratingOverrides.map((o) => {
                      const player = state.players.find((p) => p.id === o.playerId);
                      return (
                        <div
                          key={`${o.matchId}-${o.playerId}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-outline bg-black/50 px-3 py-2 font-mono text-xs"
                        >
                          <div>
                            <span className="font-bold text-white">
                              {player?.name} ({o.matchId.toUpperCase()})
                            </span>{' '}
                            → <RatingBadge score={o.overrideRating} category="Good" compact />{' '}
                            <span className="text-on-surface-muted">— "{o.reason}"</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = clearRatingOverride(state, o.matchId, o.playerId);
                              if (res.ok) onUpdateState(res.state);
                              onNotify('info', 'Override cleared back to calculated score.');
                            }}
                            className="text-red-300 hover:underline"
                          >
                            Revert
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Admin Audit Log */}
              <div className="rounded border border-outline bg-surface-secondary p-5">
                <h4 className="mb-3 font-headline text-lg font-bold uppercase text-white">
                  Admin Audit Trail ({state.auditLogs.length})
                </h4>
                {state.auditLogs.length > 0 ? (
                  <div className="max-h-56 space-y-2 overflow-y-auto font-mono text-xs">
                    {state.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded border border-white/5 bg-black/45 px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-primary">{log.action}</span>
                          <span className="text-[10px] text-on-surface-muted">{log.timestamp}</span>
                        </div>
                        <div className="mt-0.5 text-white">{log.summary}</div>
                        {log.reason && (
                          <div className="text-[10px] text-on-surface-muted">Reason: {log.reason}</div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-xs text-on-surface-muted">
                    No admin mutations recorded in this session yet.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
