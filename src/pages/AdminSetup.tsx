import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import {
  formatINR,
  getTierFullLabel,
  getTierLabel,
  inrToCroreInput,
  parseCroreInputToINR,
} from '../config/tournamentConfig';
import { recomputeTeamFinances, validateConfiguration } from '../engine/auctionEngine';
import { PhotoPicker } from '../components/PhotoPicker';
import { ResilientImage } from '../components/ResilientImage';
import { SoundControlsPanel } from '../components/SoundControlsPanel';
import type {
  ActionResult,
  AuctionState,
  Player,
  ScreenRoute,
  SoundSettings,
  TeamId,
} from '../types/auction';

interface AdminSetupProps {
  state: AuctionState;
  canUndo: boolean;
  onSaveSetup: (nextState: AuctionState) => { ok: boolean; error?: string };
  onToggleAdminUnlock: (unlocked: boolean) => void;
  onUpdateAdminPin: (pin: string) => void;
  onPauseAuction: () => ActionResult;
  onResumeAuction: () => ActionResult;
  onSkipActivePlayer: () => ActionResult;
  onUndo: () => void;
  onUpdateSoundSettings: (next: SoundSettings) => void;
  onNavigate: (route: ScreenRoute) => void;
  onResetToOfficial: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface PlayerDraft {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  basePriceCr: string;
  avatar: string;
  status: Player['status'];
  soldTo: Player['soldTo'];
  soldPrice: Player['soldPrice'];
  soldMethod: Player['soldMethod'];
}

export function AdminSetup({
  state,
  canUndo,
  onSaveSetup,
  onToggleAdminUnlock,
  onUpdateAdminPin,
  onPauseAuction,
  onResumeAuction,
  onSkipActivePlayer,
  onUndo,
  onUpdateSoundSettings,
  onNavigate,
  onResetToOfficial,
  onNotify,
}: AdminSetupProps) {
  const auctionStarted =
    state.players.some((p) => p.status !== 'AVAILABLE') ||
    state.status === 'COMPLETED' ||
    state.activePlayerId !== null;

  const isLocked = auctionStarted && !state.adminEditUnlocked;

  const [pinInput, setPinInput] = useState('');
  const [newPinDraft, setNewPinDraft] = useState(state.adminPin ?? '');
  const [confirmSkipOpen, setConfirmSkipOpen] = useState(false);

  const [leagueName, setLeagueName] = useState(state.config.leagueName);
  const [tagline, setTagline] = useState(state.config.tagline);
  const [startingPurseCr, setStartingPurseCr] = useState(
    inrToCroreInput(state.config.startingPursePerTeam)
  );
  const [maxDraftedPerTeam, setMaxDraftedPerTeam] = useState(
    String(state.config.maxDraftedPerTeam)
  );

  const [alphaName, setAlphaName] = useState(state.teams.alpha.name);
  const [alphaCaptain, setAlphaCaptain] = useState(state.teams.alpha.captain);
  const [alphaCaptainAvatar, setAlphaCaptainAvatar] = useState(state.teams.alpha.captainAvatar);
  const [alphaLogo, setAlphaLogo] = useState(state.teams.alpha.logo ?? '');

  const [bravoName, setBravoName] = useState(state.teams.bravo.name);
  const [bravoCaptain, setBravoCaptain] = useState(state.teams.bravo.captain);
  const [bravoCaptainAvatar, setBravoCaptainAvatar] = useState(state.teams.bravo.captainAvatar);
  const [bravoLogo, setBravoLogo] = useState(state.teams.bravo.logo ?? '');

  const [playerDrafts, setPlayerDrafts] = useState<PlayerDraft[]>(() =>
    state.players.map((p) => ({
      id: p.id,
      name: p.name,
      tier: p.tier,
      basePriceCr: inrToCroreInput(p.basePrice),
      avatar: p.avatar,
      status: p.status,
      soldTo: p.soldTo,
      soldPrice: p.soldPrice,
      soldMethod: p.soldMethod,
    }))
  );

  const [editingPhotoKey, setEditingPhotoKey] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  useEffect(() => {
    setLeagueName(state.config.leagueName);
    setTagline(state.config.tagline);
    setStartingPurseCr(inrToCroreInput(state.config.startingPursePerTeam));
    setMaxDraftedPerTeam(String(state.config.maxDraftedPerTeam));
    setAlphaName(state.teams.alpha.name);
    setAlphaCaptain(state.teams.alpha.captain);
    setAlphaCaptainAvatar(state.teams.alpha.captainAvatar);
    setAlphaLogo(state.teams.alpha.logo ?? '');
    setBravoName(state.teams.bravo.name);
    setBravoCaptain(state.teams.bravo.captain);
    setBravoCaptainAvatar(state.teams.bravo.captainAvatar);
    setBravoLogo(state.teams.bravo.logo ?? '');
    setNewPinDraft(state.adminPin ?? '');
    setPlayerDrafts(
      state.players.map((p) => ({
        id: p.id,
        name: p.name,
        tier: p.tier,
        basePriceCr: inrToCroreInput(p.basePrice),
        avatar: p.avatar,
        status: p.status,
        soldTo: p.soldTo,
        soldPrice: p.soldPrice,
        soldMethod: p.soldMethod,
      }))
    );
    setValidationErrors([]);
  }, [state]);

  const activePlayer = state.players.find((p) => p.id === state.activePlayerId) ?? null;

  const handleAuthorizeUnlock = (e: FormEvent) => {
    e.preventDefault();
    const requiredPin = (state.adminPin ?? '').trim();
    if (requiredPin && pinInput.trim() !== requiredPin) {
      onNotify('error', 'Incorrect Admin PIN. Authorization denied.');
      return;
    }
    setPinInput('');
    onToggleAdminUnlock(true);
  };

  const handleSavePin = () => {
    onUpdateAdminPin(newPinDraft.trim());
    onNotify(
      'success',
      newPinDraft.trim() ? 'Admin PIN protection updated.' : 'Admin PIN cleared (1-click lock mode).'
    );
  };

  const updatePlayerDraft = (id: string, patch: Partial<PlayerDraft>) => {
    setPlayerDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleAddPlayer = () => {
    if (isLocked) return;
    const nextIdx = playerDrafts.length + 1;
    setPlayerDrafts((prev) => [
      ...prev,
      {
        id: `p-custom-${Date.now()}-${nextIdx}`,
        name: `Player ${nextIdx}`,
        tier: 3,
        basePriceCr: '5',
        avatar: '',
        status: 'AVAILABLE',
        soldTo: null,
        soldPrice: null,
        soldMethod: null,
      },
    ]);
  };

  const handleRemoveDraftPlayer = (id: string) => {
    if (isLocked) return;
    setPlayerDrafts((prev) => prev.filter((p) => p.id !== id));
  };

  const buildCandidateState = (): { state?: AuctionState; errors: string[] } => {
    const errors: string[] = [];
    const parsedPurse = parseCroreInputToINR(startingPurseCr);
    if (!parsedPurse) {
      errors.push('Team starting purse must be a valid positive number in Crores (e.g. 100).');
    }
    const parsedSquad = Number.parseInt(maxDraftedPerTeam, 10);
    if (!Number.isSafeInteger(parsedSquad) || parsedSquad < 1 || parsedSquad > 12) {
      errors.push('Drafted players per team must be a whole number between 1 and 12.');
    }

    const builtPlayers: Player[] = [];
    for (const d of playerDrafts) {
      const bp = parseCroreInputToINR(d.basePriceCr);
      if (!bp) {
        errors.push(`Invalid base price for "${d.name || 'Unnamed'}". Use Crores (e.g. 25, 10, 5).`);
      }
      builtPlayers.push({
        id: d.id,
        name: d.name.trim(),
        tier: d.tier,
        tierLabel: getTierLabel(d.tier),
        basePrice: bp ?? 50_000_000,
        status: d.status,
        soldTo: d.soldTo,
        soldPrice: d.soldPrice,
        soldMethod: d.soldMethod,
        avatar: d.avatar,
      });
    }

    if (errors.length > 0 || !parsedPurse) {
      return { errors };
    }

    const nextConfig = {
      ...state.config,
      leagueName: leagueName.trim(),
      tagline: tagline.trim() || state.config.tagline,
      startingPursePerTeam: parsedPurse,
      maxDraftedPerTeam: parsedSquad,
    };

    const rawTeams = {
      alpha: {
        ...state.teams.alpha,
        name: alphaName.trim(),
        captain: alphaCaptain.trim(),
        captainAvatar: alphaCaptainAvatar,
        logo: alphaLogo || undefined,
        startingPurse: parsedPurse,
      },
      bravo: {
        ...state.teams.bravo,
        name: bravoName.trim(),
        captain: bravoCaptain.trim(),
        captainAvatar: bravoCaptainAvatar,
        logo: bravoLogo || undefined,
        startingPurse: parsedPurse,
      },
    };

    const reconciledTeams = recomputeTeamFinances(rawTeams, builtPlayers);
    const validation = validateConfiguration(nextConfig, reconciledTeams, builtPlayers);
    if (!validation.valid) {
      return { errors: validation.errors };
    }

    const nextState: AuctionState = {
      ...state,
      tournamentTitle: nextConfig.leagueName,
      tournamentTagline: nextConfig.tagline,
      config: nextConfig,
      teams: reconciledTeams,
      players: builtPlayers,
      status: state.status === 'SETUP' ? 'READY' : state.status,
    };

    return { state: nextState, errors: [] };
  };

  const handleValidateAndSave = (startImmediately: boolean) => {
    const result = buildCandidateState();
    if (result.errors.length > 0 || !result.state) {
      setValidationErrors(result.errors);
      onNotify('error', result.errors[0] || 'Configuration validation failed.');
      return;
    }

    setValidationErrors([]);
    const saved = onSaveSetup(result.state);
    if (!saved.ok) {
      setValidationErrors([saved.error || 'Failed to save configuration.']);
      onNotify('error', saved.error || 'Failed to save configuration.');
      return;
    }

    onNotify('success', 'Tournament configuration validated and saved.');
    if (startImmediately) {
      onNavigate('selection');
    }
  };

  const renderPhotoModalValue = (): {
    label: string;
    value: string;
    fallback: string;
    onChange: (src: string) => void;
  } | null => {
    if (!editingPhotoKey) return null;
    if (editingPhotoKey === 'alpha-captain') {
      return {
        label: `${alphaName} — Captain Portrait`,
        value: alphaCaptainAvatar,
        fallback: alphaCaptain,
        onChange: setAlphaCaptainAvatar,
      };
    }
    if (editingPhotoKey === 'alpha-logo') {
      return {
        label: `${alphaName} — Team Logo`,
        value: alphaLogo,
        fallback: alphaName,
        onChange: setAlphaLogo,
      };
    }
    if (editingPhotoKey === 'bravo-captain') {
      return {
        label: `${bravoName} — Captain Portrait`,
        value: bravoCaptainAvatar,
        fallback: bravoCaptain,
        onChange: setBravoCaptainAvatar,
      };
    }
    if (editingPhotoKey === 'bravo-logo') {
      return {
        label: `${bravoName} — Team Logo`,
        value: bravoLogo,
        fallback: bravoName,
        onChange: setBravoLogo,
      };
    }
    const player = playerDrafts.find((p) => p.id === editingPhotoKey);
    if (!player) return null;
    return {
      label: `${player.name} — Player Portrait`,
      value: player.avatar,
      fallback: player.name,
      onChange: (src: string) => updatePlayerDraft(player.id, { avatar: src }),
    };
  };

  const activePhotoModal = renderPhotoModalValue();
  const liveControlsLocked = state.adminPin ? !state.adminEditUnlocked : false;

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md border-b border-outline-strong pb-gutter-md">
        <div>
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            Authorized Broadcast Operations
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg uppercase text-on-surface">
            Admin Control Panel
          </h1>
          <p className="font-body text-body-md text-on-surface-muted mt-gutter-xs">
            Start, pause, resume, skip, undo, reset, manage sound cues, and edit team/player profiles. All changes sync immediately with the live dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => onNavigate('arena')}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container"
          >
            <span className="material-symbols-outlined text-body-lg">gavel</span>
            <span>Open Live Arena</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-surface-card border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary"
          >
            <span className="material-symbols-outlined text-body-lg">analytics</span>
            <span>Live Analytics</span>
          </button>
        </div>
      </div>

      {/* Live Auction Control Deck */}
      <section className="bg-surface-card border-2 border-primary/70 rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
          <div>
            <h2 className="font-headline text-headline-md uppercase text-on-surface">
              Live Auction Controls
            </h2>
            <p className="font-body text-body-md text-on-surface-muted">
              Current State:{' '}
              <strong className={state.isPaused ? 'text-gold' : 'text-primary'}>
                {state.isPaused ? 'PAUSED' : state.status.replace(/_/g, ' ')}
              </strong>
              {activePlayer ? ` • Active Player: ${activePlayer.name}` : ''}
            </p>
          </div>

          {state.adminEditUnlocked ? (
            <button
              type="button"
              onClick={() => onToggleAdminUnlock(false)}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs bg-gold-container border border-gold text-on-gold-container rounded-sm font-label text-label-sm uppercase"
            >
              <span className="material-symbols-outlined text-body-md">lock_open</span>
              <span>Admin Session Unlocked (Click to Lock)</span>
            </button>
          ) : (
            <form onSubmit={handleAuthorizeUnlock} className="flex items-center gap-gutter-xs">
              {state.adminPin && (
                <input
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter Admin PIN"
                  aria-label="Enter Admin PIN"
                  className="w-36 bg-surface border border-outline-strong rounded-sm px-2 py-1.5 text-on-surface font-mono text-mono-sm focus:border-primary focus:outline-none"
                />
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 bg-surface-elevated border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase hover:border-primary"
              >
                <span className="material-symbols-outlined text-body-md">lock</span>
                <span>Unlock Admin Edit</span>
              </button>
            </form>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-gutter-sm">
          <button
            type="button"
            disabled={liveControlsLocked || state.status === 'COMPLETED'}
            onClick={() => {
              if (state.isPaused) onResumeAuction();
              onNavigate(state.activePlayerId ? 'arena' : 'selection');
            }}
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase hover:bg-primary-container hover:text-on-primary-container disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="material-symbols-outlined text-headline-sm">play_arrow</span>
            <span>{state.activePlayerId ? 'Resume Stage' : 'Start / Wheel'}</span>
          </button>

          <button
            type="button"
            disabled={liveControlsLocked || state.isPaused || state.status === 'COMPLETED'}
            onClick={onPauseAuction}
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-surface-secondary border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase hover:border-gold disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="material-symbols-outlined text-headline-sm text-gold">pause</span>
            <span>Pause Auction</span>
          </button>

          <button
            type="button"
            disabled={liveControlsLocked || !state.isPaused}
            onClick={onResumeAuction}
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-surface-secondary border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase hover:border-success disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="material-symbols-outlined text-headline-sm text-success">play_circle</span>
            <span>Resume Auction</span>
          </button>

          <button
            type="button"
            disabled={liveControlsLocked || !activePlayer}
            onClick={() => setConfirmSkipOpen(true)}
            title="Return active player to the wheel pool without deducting purses"
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-surface-secondary border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="material-symbols-outlined text-headline-sm">skip_next</span>
            <span>Skip Lot</span>
          </button>

          <button
            type="button"
            disabled={liveControlsLocked || !canUndo}
            onClick={onUndo}
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-surface-secondary border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="material-symbols-outlined text-headline-sm">undo</span>
            <span>Undo Last</span>
          </button>

          <button
            type="button"
            disabled={liveControlsLocked}
            onClick={onResetToOfficial}
            className="flex flex-col items-center justify-center gap-1 p-gutter-md bg-secondary-container border border-error text-on-secondary-container rounded-sm font-label text-label-sm uppercase hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity"
          >
            <span className="material-symbols-outlined text-headline-sm">restart_alt</span>
            <span>Reset Auction</span>
          </button>
        </div>

        {/* Optional Admin PIN Setup */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-t border-outline pt-gutter-sm">
          <div className="flex items-center gap-gutter-xs">
            <span className="material-symbols-outlined text-body-lg text-on-surface-muted">shield_lock</span>
            <span className="font-body text-body-md text-on-surface-muted">
              Optional Admin PIN (leave blank for 1-click lock, or set a passcode to guard controls):
            </span>
          </div>
          <div className="flex items-center gap-gutter-xs">
            <input
              type="text"
              value={newPinDraft}
              onChange={(e) => setNewPinDraft(e.target.value)}
              placeholder="Optional PIN"
              aria-label="Set Admin PIN"
              className="w-36 bg-surface border border-outline-strong rounded-sm px-2 py-1 text-on-surface font-mono text-mono-sm focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSavePin}
              className="px-gutter-sm py-1 bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary"
            >
              Save PIN
            </button>
          </div>
        </div>
      </section>

      {/* Sound Effects & Audio Settings */}
      <section className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between border-b border-outline pb-gutter-xs">
          <h2 className="font-headline text-headline-md uppercase text-on-surface">
            Broadcast Sound Effects &amp; Volume
          </h2>
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Safe non-blocking Web Audio synthesizer
          </span>
        </div>
        <SoundControlsPanel settings={state.soundSettings} onChange={onUpdateSoundSettings} />
      </section>

      {/* Admin Warning Banner if Automatic Squad Completion stopped due to insufficient purse */}
      {state.adminWarning && (
        <div
          role="alert"
          className="bg-secondary-container border-2 border-error text-on-secondary-container rounded-sm px-gutter-md py-gutter-sm flex items-center gap-gutter-sm"
        >
          <span className="material-symbols-outlined text-title-md text-error">warning</span>
          <p className="font-body text-body-md font-semibold">{state.adminWarning}</p>
        </div>
      )}

      {/* Lock Banner for Configuration */}
      {isLocked && (
        <div
          role="status"
          className="bg-primary-container/40 border border-primary rounded-sm px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
        >
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-primary">lock</span>
            <p className="font-body text-body-md text-on-surface">
              Player pool, purses, and squad configuration are locked while the auction is active. Click <strong>Unlock Admin Edit</strong> above to modify settings or photos.
            </p>
          </div>
        </div>
      )}

      {/* Validation Errors */}
      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="bg-secondary-container border-2 border-error rounded-sm p-gutter-md flex flex-col gap-gutter-xs"
        >
          <span className="font-label text-label-lg uppercase text-on-secondary-container">
            Configuration Validation Errors
          </span>
          <ul className="list-disc pl-5 font-body text-body-md text-on-secondary-container">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* League Rules */}
      <section className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <h2 className="font-headline text-headline-md uppercase text-on-surface border-b border-outline pb-gutter-xs">
          League &amp; Budget Rules
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
          <div>
            <label htmlFor="setup-league-name" className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
              League Name
            </label>
            <input
              id="setup-league-name"
              type="text"
              disabled={isLocked}
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
              className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="setup-tagline" className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
              Broadcast Tagline
            </label>
            <input
              id="setup-tagline"
              type="text"
              disabled={isLocked}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="setup-purse" className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
              Team Starting Purse (Cr)
            </label>
            <input
              id="setup-purse"
              type="text"
              inputMode="decimal"
              disabled={isLocked}
              value={startingPurseCr}
              onChange={(e) => setStartingPurseCr(e.target.value)}
              className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-mono text-mono-md disabled:opacity-50 focus:border-primary focus:outline-none"
            />
            <span className="font-mono text-mono-sm text-on-surface-muted mt-1 block">
              {parseCroreInputToINR(startingPurseCr)
                ? `${formatINR(parseCroreInputToINR(startingPurseCr)!)} per team`
                : 'Enter Cr (e.g. 100)'}
            </span>
          </div>
          <div>
            <label htmlFor="setup-squad-size" className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
              Drafted Players / Team
            </label>
            <input
              id="setup-squad-size"
              type="number"
              min={1}
              max={12}
              disabled={isLocked}
              value={maxDraftedPerTeam}
              onChange={(e) => setMaxDraftedPerTeam(e.target.value)}
              className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-mono text-mono-md disabled:opacity-50 focus:border-primary focus:outline-none"
            />
            <span className="font-body text-body-md text-on-surface-muted mt-1 block">
              Total squad = {(Number.parseInt(maxDraftedPerTeam, 10) || 4) + 1} (incl. separate Captain)
            </span>
          </div>
        </div>
      </section>

      {/* Team Configuration */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
        {(
          [
            {
              id: 'alpha' as TeamId,
              label: 'Squad 01 • Blue Franchise',
              border: 'border-team-alpha',
              name: alphaName,
              setName: setAlphaName,
              captain: alphaCaptain,
              setCaptain: setAlphaCaptain,
              captainAvatar: alphaCaptainAvatar,
              logo: alphaLogo,
            },
            {
              id: 'bravo' as TeamId,
              label: 'Squad 02 • Orange Franchise',
              border: 'border-team-bravo',
              name: bravoName,
              setName: setBravoName,
              captain: bravoCaptain,
              setCaptain: setBravoCaptain,
              captainAvatar: bravoCaptainAvatar,
              logo: bravoLogo,
            },
          ] as const
        ).map((t) => (
          <div
            key={t.id}
            className={`bg-surface-card border-2 ${t.border} rounded-sm p-gutter-lg flex flex-col gap-gutter-md`}
          >
            <span className="font-label text-label-sm uppercase text-on-surface-muted">{t.label}</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              <div>
                <label className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
                  Team Name
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={t.name}
                  onChange={(e) => t.setName(e.target.value)}
                  className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs">
                  Captain Name
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={t.captain}
                  onChange={(e) => t.setCaptain(e.target.value)}
                  className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md pt-gutter-xs">
              <div className="flex items-center gap-gutter-sm bg-surface-secondary border border-outline rounded-sm p-gutter-sm">
                <ResilientImage
                  src={t.captainAvatar}
                  alt={t.captain}
                  fallbackLabel={t.captain}
                  className="w-14 h-14 rounded-sm object-cover border border-outline-strong shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <span className="block font-label text-label-sm uppercase text-on-surface">
                    Captain Portrait
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => setEditingPhotoKey(`${t.id}-captain`)}
                    className="mt-1 px-gutter-sm py-1 bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-40"
                  >
                    Change Photo
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-gutter-sm bg-surface-secondary border border-outline rounded-sm p-gutter-sm">
                <ResilientImage
                  src={t.logo}
                  alt={`${t.name} Logo`}
                  fallbackLabel={t.name}
                  className="w-14 h-14 rounded-sm object-cover border border-outline-strong shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <span className="block font-label text-label-sm uppercase text-on-surface">
                    Team Logo
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => setEditingPhotoKey(`${t.id}-logo`)}
                    className="mt-1 px-gutter-sm py-1 bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-40"
                  >
                    {t.logo ? 'Change Logo' : 'Upload Logo'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Player Pool Configuration */}
      <section className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline pb-gutter-sm">
          <div>
            <h2 className="font-headline text-headline-md uppercase text-on-surface">
              Auction Player Pool ({playerDrafts.length} Players)
            </h2>
            <p className="font-body text-body-md text-on-surface-muted">
              Set player portraits, tiers (category &amp; styling), and base prices (Cr).
            </p>
          </div>
          <button
            type="button"
            disabled={isLocked}
            onClick={handleAddPlayer}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-body-lg">person_add</span>
            <span>Add Player</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          {playerDrafts.map((p) => {
            const playerLocked = isLocked || p.status !== 'AVAILABLE';
            return (
              <div
                key={p.id}
                className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col gap-gutter-sm"
              >
                <div className="flex items-center gap-gutter-md">
                  <div className="relative shrink-0">
                    <ResilientImage
                      src={p.avatar}
                      alt={p.name}
                      fallbackLabel={p.name}
                      className="w-16 h-16 rounded-sm object-cover border border-outline-strong"
                    />
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => setEditingPhotoKey(p.id)}
                      title="Upload or change player photo"
                      className="mt-1 w-full px-1 py-0.5 bg-surface-elevated border border-outline-strong rounded-sm font-label text-[10px] uppercase text-on-surface hover:border-primary disabled:opacity-40"
                    >
                      Photo
                    </button>
                  </div>

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-gutter-xs">
                    <div>
                      <label className="block font-label text-label-sm uppercase text-on-surface-muted">
                        Name
                      </label>
                      <input
                        type="text"
                        disabled={playerLocked}
                        value={p.name}
                        onChange={(e) => updatePlayerDraft(p.id, { name: e.target.value })}
                        className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-sm py-1 text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-label text-label-sm uppercase text-on-surface-muted">
                        Tier
                      </label>
                      <select
                        disabled={playerLocked}
                        value={p.tier}
                        onChange={(e) =>
                          updatePlayerDraft(p.id, {
                            tier: Number(e.target.value) as 1 | 2 | 3,
                          })
                        }
                        className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-sm py-1 text-on-surface font-body text-body-md disabled:opacity-50 focus:border-primary focus:outline-none"
                      >
                        <option value={1}>{getTierFullLabel(1)}</option>
                        <option value={2}>{getTierFullLabel(2)}</option>
                        <option value={3}>{getTierFullLabel(3)}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-label text-label-sm uppercase text-on-surface-muted">
                        Base Price (Cr)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={playerLocked}
                        value={p.basePriceCr}
                        onChange={(e) => updatePlayerDraft(p.id, { basePriceCr: e.target.value })}
                        className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-sm py-1 text-on-surface font-mono text-mono-sm disabled:opacity-50 focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  {!playerLocked && playerDrafts.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDraftPlayer(p.id)}
                      aria-label={`Remove ${p.name}`}
                      title={`Remove ${p.name}`}
                      className="self-start p-1 text-on-surface-muted hover:text-error"
                    >
                      <span className="material-symbols-outlined text-title-md">delete</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-end gap-gutter-md border-t border-outline-strong pt-gutter-md">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="px-gutter-lg py-gutter-sm bg-surface-card border border-outline-strong rounded-sm font-label text-label-lg uppercase text-on-surface hover:border-primary"
        >
          Back to Overview
        </button>
        <motion.button
          type="button"
          whileHover={!isLocked ? { y: -1, scale: 1.02 } : undefined}
          whileTap={!isLocked ? { scale: 0.97 } : undefined}
          disabled={isLocked}
          onClick={() => handleValidateAndSave(false)}
          className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-primary rounded-sm font-label text-label-lg uppercase text-on-surface hover:bg-primary-container disabled:opacity-40"
        >
          Save &amp; Validate Config
        </motion.button>
        <motion.button
          type="button"
          whileHover={!isLocked ? { y: -1, scale: 1.02 } : undefined}
          whileTap={!isLocked ? { scale: 0.97 } : undefined}
          disabled={isLocked}
          onClick={() => handleValidateAndSave(true)}
          className="stage-sheen px-gutter-xl py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container disabled:opacity-40"
        >
          Save &amp; Go to Wheel
        </motion.button>
      </div>

      {/* Confirm Skip Active Lot */}
      {confirmSkipOpen && activePlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-surface/85 backdrop-blur-sm p-gutter-md"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="bg-surface-card border-2 border-primary rounded-sm p-gutter-lg max-w-md w-full shadow-2xl flex flex-col gap-gutter-md">
            <h3 className="font-headline text-headline-md uppercase text-on-surface">
              Skip Active Player ({activePlayer.name})?
            </h3>
            <p className="font-body text-body-md text-on-surface-muted">
              This will return <strong>{activePlayer.name}</strong> to the wheel pool so another player can be drawn now. No purses will be deducted.
            </p>
            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setConfirmSkipOpen(false)}
                className="px-gutter-md py-gutter-sm bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-lg uppercase"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSkipOpen(false);
                  onSkipActivePlayer();
                }}
                className="px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
              >
                Confirm Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Modal */}
      {activePhotoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-surface/80 backdrop-blur-[2px] p-gutter-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface-card border border-outline-strong rounded-sm p-gutter-lg max-w-md w-full shadow-2xl flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between border-b border-outline pb-gutter-sm">
              <h3 className="font-headline text-headline-md uppercase text-on-surface">
                {activePhotoModal.label}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPhotoKey(null)}
                aria-label="Close"
                className="text-on-surface-muted hover:text-on-surface"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <PhotoPicker
              label="Upload JPG / PNG / WebP"
              value={activePhotoModal.value}
              fallbackLabel={activePhotoModal.fallback}
              onChange={activePhotoModal.onChange}
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setEditingPhotoKey(null)}
                className="px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
