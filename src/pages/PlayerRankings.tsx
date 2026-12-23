import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { formatINR } from '../config/tournamentConfig';
import { PhotoPicker } from '../components/PhotoPicker';
import { ResilientImage } from '../components/ResilientImage';
import type { AuctionState, Player, PlayerStatus, ScreenRoute } from '../types/auction';

interface PlayerRankingsProps {
  state: AuctionState;
  onNavigate: (route: ScreenRoute) => void;
  onUpdatePlayer: (playerId: string, updates: { name?: string; avatar?: string }) => void;
  onRemovePlayerFromPool: (playerId: string) => void;
}

type TierFilter = 'ALL' | '1' | '2' | '3';
type StatusFilter = 'ALL' | PlayerStatus;

function TierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  if (tier === 1) {
    return (
      <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-gold-container text-on-gold-container border border-gold font-label text-label-sm uppercase whitespace-nowrap">
        Elite – Gold
      </span>
    );
  }
  if (tier === 2) {
    return (
      <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-silver-container text-on-silver-container border border-silver font-label text-label-sm uppercase whitespace-nowrap">
        Pro – Silver
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-bronze-container text-on-bronze-container border border-bronze font-label text-label-sm uppercase whitespace-nowrap">
      Undergods – Bronze
    </span>
  );
}

function StatusBadge({ status }: { status: PlayerStatus }) {
  if (status === 'SOLD') {
    return (
      <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-success text-on-success font-label text-label-sm uppercase whitespace-nowrap">
        SOLD
      </span>
    );
  }
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-primary text-on-primary font-label text-label-sm uppercase whitespace-nowrap">
        ACTIVE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-surface-elevated border border-outline-strong text-on-surface font-label text-label-sm uppercase whitespace-nowrap">
      AVAILABLE
    </span>
  );
}

export function PlayerRankings({
  state,
  onNavigate,
  onUpdatePlayer,
  onRemovePlayerFromPool,
}: PlayerRankingsProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [playerNameInput, setPlayerNameInput] = useState('');
  const [playerAvatarInput, setPlayerAvatarInput] = useState('');

  const canRenamePlayers =
    (state.players.every((p) => p.status === 'AVAILABLE') && state.status !== 'COMPLETED') ||
    state.adminEditUnlocked;

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredPlayers = state.players.filter((p) => {
    if (tierFilter !== 'ALL' && String(p.tier) !== tierFilter) return false;
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (normalizedSearch && !p.name.toLowerCase().includes(normalizedSearch)) return false;
    return true;
  });

  const editingPlayer: Player | null =
    editingPlayerId ? (state.players.find((p) => p.id === editingPlayerId) ?? null) : null;

  const openEditPlayer = (player: Player) => {
    setEditingPlayerId(player.id);
    setPlayerNameInput(player.name);
    setPlayerAvatarInput(player.avatar);
  };

  const handleSavePlayer = (e: FormEvent) => {
    e.preventDefault();
    if (!editingPlayer) return;
    const trimmed = playerNameInput.trim();
    const canRename = canRenamePlayers && editingPlayer.status === 'AVAILABLE' && trimmed.length > 0;
    onUpdatePlayer(editingPlayer.id, {
      ...(canRename ? { name: trimmed } : {}),
      avatar: playerAvatarInput,
    });
    setEditingPlayerId(null);
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md border-b border-outline-strong pb-gutter-md">
        <div>
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            Official Draft Pool
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg uppercase text-on-surface">
            Player Rankings
          </h1>
          <p className="font-body text-body-md text-on-surface-muted mt-gutter-xs">
            All {state.players.length} auctionable players with tier categories, base prices, 2× Coin Flip forced values, and live status. Global bid options: ₹5 Cr | ₹2 Cr | ₹1 Cr.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <motion.button
            type="button"
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('arena')}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-surface-card border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase tracking-wider hover:border-primary whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-lg">gavel</span>
            <span>Live Arena</span>
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('selection')}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase tracking-wider hover:bg-primary-container hover:text-on-primary-container whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-body-lg">casino</span>
            <span>Selection Wheel</span>
          </motion.button>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-md flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div className="relative flex-1 max-w-md">
          <span className="material-symbols-outlined text-title-md text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
            search
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search player by name..."
            aria-label="Search players by name"
            className="w-full bg-surface border border-outline-strong rounded-sm pl-10 pr-gutter-md py-gutter-xs text-on-surface font-body text-body-md focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="flex items-center border border-outline-strong rounded-sm bg-surface p-1 gap-1">
            {(
              [
                { value: 'ALL', label: `All Tiers (${state.players.length})` },
                { value: '1', label: 'Elite' },
                { value: '2', label: 'Pro' },
                { value: '3', label: 'Undergods' },
              ] as const
            ).map((btn) => {
              const isActive = tierFilter === btn.value;
              return (
                <button
                  key={btn.value}
                  type="button"
                  onClick={() => setTierFilter(btn.value)}
                  className={`relative px-gutter-sm py-1 rounded-sm font-label text-label-sm uppercase whitespace-nowrap shrink-0 transition-colors duration-state-change ${
                    isActive ? 'text-on-primary' : 'text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="rankings-tier-filter"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 bg-primary rounded-sm"
                    />
                  )}
                  <span className="relative z-10">{btn.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center border border-outline-strong rounded-sm bg-surface p-1 gap-1">
            {(
              [
                { value: 'ALL', label: 'All Status' },
                { value: 'AVAILABLE', label: 'Available' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'SOLD', label: 'Sold' },
              ] as const
            ).map((btn) => {
              const isActive = statusFilter === btn.value;
              return (
                <button
                  key={btn.value}
                  type="button"
                  onClick={() => setStatusFilter(btn.value)}
                  className={`px-gutter-sm py-1 rounded-sm font-label text-label-sm uppercase whitespace-nowrap shrink-0 transition-colors duration-state-change ${
                    isActive
                      ? 'bg-surface-elevated text-on-surface border border-primary'
                      : 'text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Card Grid View for Player Profiles */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm mb-gutter-md">
          <h2 className="font-headline text-headline-md uppercase text-on-surface">
            Player Portraits ({filteredPlayers.length})
          </h2>
          <span className="font-label text-label-sm uppercase text-on-surface-muted">
            Upload JPG, PNG, or WebP photos anytime
          </span>
        </div>

        {filteredPlayers.length === 0 ? (
          <div className="bg-surface-secondary border border-outline-strong rounded-sm p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-display-lg text-on-surface-muted">
              person_search
            </span>
            <p className="font-headline text-headline-md uppercase text-on-surface">
              No Matching Players Found
            </p>
            <p className="font-body text-body-md text-on-surface-muted">
              Try clearing your search or status/tier filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setTierFilter('ALL');
                setStatusFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-gutter-xs px-gutter-md py-gutter-xs bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-stretch">
            <AnimatePresence mode="popLayout">
              {filteredPlayers.map((p, idx) => {
                const borderTier =
                  p.tier === 1 ? 'border-gold' : p.tier === 2 ? 'border-silver' : 'border-bronze';
                const teamName = p.soldTo ? state.teams[p.soldTo].name : 'In Pool';

                return (
                  <motion.article
                    key={p.id}
                    layout
                    initial={{ opacity: 0, scale: 0.96, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.24, delay: idx * 0.03, ease: [0.16, 1, 0.3, 1] }}
                    whileHover={{ y: -4 }}
                    className={`stage-sheen bg-surface-card border ${borderTier} rounded-sm overflow-hidden flex flex-col justify-between h-full transition-shadow duration-200 hover:shadow-lg`}
                  >
                    <div className="relative aspect-[4/3] bg-surface-secondary overflow-hidden border-b border-outline">
                      <ResilientImage
                        src={p.avatar}
                        alt={p.name}
                        fallbackLabel={p.name}
                        loading={idx > 3 ? 'lazy' : 'eager'}
                        className="w-full h-full object-cover text-display-lg"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent opacity-80" />
                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2">
                        <TierBadge tier={p.tier} />
                        <StatusBadge status={p.status} />
                      </div>
                      <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between gap-2">
                        <h3 className="font-headline text-headline-lg uppercase text-on-surface leading-none truncate">
                          {p.name}
                        </h3>
                        <span className="font-mono text-mono-md text-primary tabular-nums shrink-0">
                          {formatINR(p.basePrice)}
                        </span>
                      </div>
                    </div>

                    <div className="p-gutter-md flex flex-col gap-gutter-sm">
                      <div className="grid grid-cols-2 gap-gutter-xs text-mono-sm font-mono">
                        <div>
                          <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                            2× Coin Flip
                          </span>
                          <span className="text-gold tabular-nums">{formatINR(p.basePrice * 2)}</span>
                        </div>
                        <div className="text-right">
                          <span className="block font-label text-label-sm uppercase text-on-surface-muted">
                            {p.soldTo ? 'Sold To' : 'Status'}
                          </span>
                          <span
                            className={`tabular-nums truncate block ${
                              p.soldTo === 'alpha'
                                ? 'text-team-alpha'
                                : p.soldTo === 'bravo'
                                  ? 'text-team-bravo'
                                  : 'text-on-surface-muted'
                            }`}
                          >
                            {p.soldPrice ? `${teamName} (${formatINR(p.soldPrice)})` : teamName}
                          </span>
                        </div>
                      </div>

                      {state.status !== 'COMPLETED' && (
                        <div className="pt-gutter-xs border-t border-outline flex items-center justify-between gap-gutter-xs">
                          <button
                            type="button"
                            onClick={() => openEditPlayer(p)}
                            className="flex-1 px-gutter-sm py-gutter-xs bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary transition-colors duration-state-change"
                          >
                            {canRenamePlayers && p.status === 'AVAILABLE' ? 'Edit / Photo' : 'Change Photo'}
                          </button>
                          {state.adminEditUnlocked && (
                            <button
                              type="button"
                              onClick={() => onRemovePlayerFromPool(p.id)}
                              aria-label={`Remove ${p.name}`}
                              title={`Remove ${p.name} from pool`}
                              className="inline-flex items-center justify-center w-8 h-8 bg-surface-elevated border border-outline-strong rounded-sm text-on-surface-muted hover:text-on-secondary hover:bg-secondary hover:border-secondary transition-colors duration-state-change"
                            >
                              <span className="material-symbols-outlined text-body-md">delete</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>

      {/* Leaderboard Table */}
      <div className="w-full border border-outline-strong bg-surface-secondary rounded-sm overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[880px]">
          <thead className="bg-surface-card border-b border-outline-strong">
            <tr>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted">
                Rank
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted">
                Player
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted">
                Tier
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted text-right">
                Base Price
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted text-right">
                2× Coin Flip
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted">
                Status
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted">
                Winning Team
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted text-right">
                Final Price
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm uppercase text-on-surface-muted text-right">
                Photo
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {filteredPlayers.map((p, idx) => {
              const rankNum = String(state.players.findIndex((pl) => pl.id === p.id) + 1).padStart(2, '0');
              const teamName = p.soldTo ? state.teams[p.soldTo].name : '—';
              const teamColorClass =
                p.soldTo === 'alpha'
                  ? 'text-team-alpha'
                  : p.soldTo === 'bravo'
                    ? 'text-team-bravo'
                    : 'text-on-surface-muted';
              const finalPrice = p.soldPrice ? formatINR(p.soldPrice) : '—';

              return (
                <motion.tr
                  key={p.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: idx * 0.02, ease: [0.16, 1, 0.3, 1] }}
                  className="hover:bg-surface-card transition-colors duration-state-change"
                >
                  <td className="px-gutter-md py-gutter-md font-mono text-mono-md text-on-surface-muted tabular-nums">
                    {rankNum}
                  </td>
                  <td className="px-gutter-md py-gutter-md">
                    <div className="flex items-center gap-gutter-sm">
                      <ResilientImage
                        src={p.avatar}
                        alt={p.name}
                        fallbackLabel={p.name}
                        className="w-10 h-10 rounded-sm object-cover border border-outline-strong shrink-0"
                      />
                      <span className="font-headline text-headline-sm uppercase text-on-surface">{p.name}</span>
                    </div>
                  </td>
                  <td className="px-gutter-md py-gutter-md">
                    <TierBadge tier={p.tier} />
                  </td>
                  <td className="px-gutter-md py-gutter-md text-right font-mono text-mono-md text-on-surface tabular-nums">
                    {formatINR(p.basePrice)}
                  </td>
                  <td className="px-gutter-md py-gutter-md text-right font-mono text-mono-sm text-gold tabular-nums">
                    {formatINR(p.basePrice * 2)}
                  </td>
                  <td className="px-gutter-md py-gutter-md">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className={`px-gutter-md py-gutter-md font-headline text-headline-sm uppercase ${teamColorClass}`}>
                    {teamName}
                  </td>
                  <td className="px-gutter-md py-gutter-md text-right font-mono text-mono-md text-on-surface tabular-nums">
                    {finalPrice}
                  </td>
                  <td className="px-gutter-md py-gutter-md text-right">
                    <button
                      type="button"
                      onClick={() => openEditPlayer(p)}
                      className="px-gutter-sm py-gutter-xs bg-surface-elevated border border-outline-strong rounded-sm text-on-surface-muted hover:text-on-surface hover:border-primary font-label text-label-sm uppercase transition-colors duration-state-change"
                    >
                      Photo
                    </button>
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Edit Player Photo / Name Dialog */}
      <AnimatePresence>
        {editingPlayer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-surface/80 backdrop-blur-[2px] p-gutter-md overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-player-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="bg-surface-card text-on-surface border border-outline-strong rounded-sm p-gutter-lg max-w-md w-full my-auto shadow-2xl"
            >
              <header className="border-b border-outline pb-gutter-sm mb-gutter-md flex items-center justify-between">
                <h2 id="edit-player-title" className="font-headline text-headline-md uppercase text-on-surface">
                  {canRenamePlayers && editingPlayer.status === 'AVAILABLE'
                    ? `Edit ${editingPlayer.name}`
                    : `Update Photo — ${editingPlayer.name}`}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingPlayerId(null)}
                  aria-label="Close"
                  className="text-on-surface-muted hover:text-on-surface"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </header>
              <form onSubmit={handleSavePlayer} className="flex flex-col gap-gutter-md">
                {canRenamePlayers && editingPlayer.status === 'AVAILABLE' && (
                  <div>
                    <label
                      htmlFor="input-player-name"
                      className="block font-label text-label-sm uppercase text-on-surface-muted mb-gutter-xs"
                    >
                      Player In-Game Name
                    </label>
                    <input
                      id="input-player-name"
                      type="text"
                      required
                      maxLength={24}
                      value={playerNameInput}
                      onChange={(e) => setPlayerNameInput(e.target.value)}
                      className="w-full bg-surface border border-outline-strong rounded-sm px-gutter-md py-gutter-sm text-on-surface font-body text-body-md focus:border-primary focus:outline-none"
                    />
                  </div>
                )}

                <PhotoPicker
                  label="Player Portrait"
                  value={playerAvatarInput}
                  fallbackLabel={editingPlayer.name}
                  onChange={setPlayerAvatarInput}
                />

                <footer className="flex items-center justify-end gap-gutter-sm pt-gutter-xs">
                  <button
                    type="button"
                    onClick={() => setEditingPlayerId(null)}
                    className="px-gutter-md py-gutter-sm bg-surface-elevated text-on-surface border border-outline-strong rounded-sm font-label text-label-lg uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-lg uppercase"
                  >
                    Save
                  </button>
                </footer>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
