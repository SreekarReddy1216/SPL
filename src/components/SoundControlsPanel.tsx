import { testSoundCue } from '../utils/sound';
import type { SoundCueKey, SoundSettings } from '../types/auction';

interface SoundControlsPanelProps {
  settings: SoundSettings;
  onChange: (next: SoundSettings) => void;
  compact?: boolean;
}

const CUE_LABELS: { key: SoundCueKey; label: string; desc: string }[] = [
  { key: 'wheelSpin', label: 'Wheel Spin', desc: 'Rhythmic slice ticks during spin' },
  { key: 'playerReveal', label: 'Player Reveal', desc: 'Cinematic synth cue on player intro' },
  { key: 'bidPlacement', label: 'Bid Placement', desc: 'Tactical pulse on every valid bid' },
  { key: 'soldConfirmation', label: 'Sold Confirmation', desc: 'Gavel strike & chord on sale' },
  { key: 'coinFlip', label: 'Coin Flip', desc: 'Mid-air spin ticks & landing chime' },
  { key: 'auctionCompletion', label: 'Auction Completion', desc: 'Victory fanfare when squads finish' },
];

export function SoundControlsPanel({
  settings,
  onChange,
  compact = false,
}: SoundControlsPanelProps) {
  const toggleMute = () => {
    onChange({ ...settings, muted: !settings.muted });
  };

  const setVolume = (vol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    onChange({
      ...settings,
      masterVolume: clamped,
      muted: clamped === 0 ? true : settings.muted && clamped > 0 ? false : settings.muted,
    });
  };

  const toggleCue = (key: SoundCueKey) => {
    onChange({
      ...settings,
      cues: {
        ...settings.cues,
        [key]: !settings.cues[key],
      },
    });
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Master Mute & Volume */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-surface-secondary border border-outline rounded-sm p-gutter-sm">
        <button
          type="button"
          onClick={toggleMute}
          className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-1.5 rounded-sm border font-label text-label-sm uppercase transition-colors duration-state-change ${
            settings.muted
              ? 'bg-secondary-container border-error text-on-secondary-container'
              : 'bg-primary text-on-primary border-primary'
          }`}
        >
          <span className="material-symbols-outlined text-body-lg">
            {settings.muted ? 'volume_off' : 'volume_up'}
          </span>
          <span>{settings.muted ? 'Muted' : 'Audio Active'}</span>
        </button>

        <div className="flex items-center gap-gutter-sm flex-1 min-w-[180px] max-w-xs">
          <label
            htmlFor={compact ? 'sound-vol-compact' : 'sound-vol-full'}
            className="font-label text-label-sm uppercase text-on-surface-muted whitespace-nowrap"
          >
            Volume
          </label>
          <input
            id={compact ? 'sound-vol-compact' : 'sound-vol-full'}
            type="range"
            min={0}
            max={100}
            value={settings.muted ? 0 : settings.masterVolume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="flex-1 accent-primary cursor-pointer"
            aria-label="Master volume"
          />
          <span className="font-mono text-mono-sm text-on-surface tabular-nums w-10 text-right">
            {settings.muted ? '0%' : `${settings.masterVolume}%`}
          </span>
        </div>
      </div>

      {/* Individual Sound Cues */}
      <div className={`grid gap-gutter-xs ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {CUE_LABELS.map((item) => {
          const enabled = settings.cues[item.key];
          return (
            <div
              key={item.key}
              className="bg-surface-secondary border border-outline rounded-sm p-gutter-sm flex items-center justify-between gap-gutter-sm"
            >
              <div className="min-w-0">
                <span className="block font-label text-label-sm uppercase text-on-surface">
                  {item.label}
                </span>
                {!compact && (
                  <span className="block font-body text-body-md text-on-surface-muted truncate">
                    {item.desc}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => testSoundCue(settings, item.key)}
                  title={`Preview ${item.label} sound`}
                  aria-label={`Test ${item.label} sound`}
                  className="inline-flex items-center justify-center w-7 h-7 bg-surface-card border border-outline-strong rounded-sm text-on-surface-muted hover:text-on-surface hover:border-primary"
                >
                  <span className="material-symbols-outlined text-body-md">play_arrow</span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => toggleCue(item.key)}
                  className={`px-2 py-1 rounded-sm font-label text-[11px] uppercase border transition-colors duration-state-change ${
                    enabled
                      ? 'bg-success/20 border-success text-success'
                      : 'bg-surface border-outline-strong text-on-surface-muted'
                  }`}
                >
                  {enabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
