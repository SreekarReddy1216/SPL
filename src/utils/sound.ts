import type { SoundCueKey, SoundSettings } from '../types/auction';

let sharedCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;

const lastCueTime: Partial<Record<SoundCueKey | 'wheelLock', number>> = {};

function getAudioBus(masterVolume: number): { ctx: AudioContext; bus: GainNode } | null {
  try {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
      compressor = sharedCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, sharedCtx.currentTime);
      compressor.knee.setValueAtTime(12, sharedCtx.currentTime);
      compressor.ratio.setValueAtTime(6, sharedCtx.currentTime);
      compressor.attack.setValueAtTime(0.003, sharedCtx.currentTime);
      compressor.release.setValueAtTime(0.15, sharedCtx.currentTime);

      masterGain = sharedCtx.createGain();
      masterGain.connect(compressor);
      compressor.connect(sharedCtx.destination);
    }

    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume();
    }

    const clamped = Math.max(0, Math.min(100, masterVolume));
    // Safe ceiling at 0.22 gain so broadcast cues are crisp without ever clipping
    const gainVal = (clamped / 100) * 0.22;
    if (masterGain) {
      masterGain.gain.setTargetAtTime(gainVal, sharedCtx.currentTime, 0.015);
    }

    return masterGain ? { ctx: sharedCtx, bus: masterGain } : null;
  } catch {
    return null;
  }
}

function canPlayCue(settings: SoundSettings, cue: SoundCueKey, minIntervalMs: number): boolean {
  if (settings.muted || settings.masterVolume <= 0) return false;
  if (!settings.cues[cue]) return false;
  const now = performance.now();
  const prev = lastCueTime[cue] ?? 0;
  if (now - prev < minIntervalMs) return false;
  lastCueTime[cue] = now;
  return true;
}

function scheduleOsc(
  ctx: AudioContext,
  bus: GainNode,
  opts: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    startOffset: number;
    duration: number;
    peakGain?: number;
  }
) {
  const t0 = ctx.currentTime + opts.startOffset;
  const t1 = t0 + opts.duration;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, t0);
  if (opts.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t1);
  }
  const peak = opts.peakGain ?? 0.55;
  gain.gain.setValueAtTime(0.001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.015, opts.duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.001, t1);
  osc.connect(gain);
  gain.connect(bus);
  osc.start(t0);
  osc.stop(t1 + 0.01);
}

export function playWheelTick(settings: SoundSettings, progress01: number): void {
  if (!canPlayCue(settings, 'wheelSpin', 45)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    const freq = 380 + (1 - Math.min(1, Math.max(0, progress01))) * 240;
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: freq,
      freqEnd: freq * 0.72,
      startOffset: 0,
      duration: 0.04,
      peakGain: 0.45,
    });
  } catch {
    // never interrupt auction
  }
}

export function playPlayerRevealCue(settings: SoundSettings): void {
  if (!canPlayCue(settings, 'playerReveal', 250)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'sawtooth',
      freqStart: 196,
      freqEnd: 392,
      startOffset: 0,
      duration: 0.28,
      peakGain: 0.35,
    });
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: 587.33,
      startOffset: 0.14,
      duration: 0.22,
      peakGain: 0.5,
    });
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: 783.99,
      startOffset: 0.26,
      duration: 0.32,
      peakGain: 0.55,
    });
  } catch {
    // ignore audio failure
  }
}

export function playBidCue(settings: SoundSettings): void {
  if (!canPlayCue(settings, 'bidPlacement', 65)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: 620,
      freqEnd: 760,
      startOffset: 0,
      duration: 0.085,
      peakGain: 0.5,
    });
  } catch {
    // ignore audio failure
  }
}

export function playSoldCue(settings: SoundSettings, isForce = false): void {
  if (!canPlayCue(settings, 'soldConfirmation', 220)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    // Gavel strike + confirmation chord
    scheduleOsc(audio.ctx, audio.bus, {
      type: isForce ? 'sawtooth' : 'square',
      freqStart: isForce ? 440 : 523.25,
      startOffset: 0,
      duration: 0.14,
      peakGain: 0.4,
    });
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: isForce ? 659.25 : 783.99,
      startOffset: 0.11,
      duration: 0.34,
      peakGain: 0.6,
    });
  } catch {
    // ignore audio failure
  }
}

export function playCoinFlipTickCue(settings: SoundSettings, stepIndex: number): void {
  if (!canPlayCue(settings, 'coinFlip', 60)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    const freq = 520 + (stepIndex % 7) * 45;
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'sine',
      freqStart: freq,
      freqEnd: freq * 1.15,
      startOffset: 0,
      duration: 0.045,
      peakGain: 0.42,
    });
  } catch {
    // ignore audio failure
  }
}

export function playCoinLandedCue(settings: SoundSettings): void {
  if (!canPlayCue(settings, 'coinFlip', 120)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: 587.33,
      startOffset: 0,
      duration: 0.14,
      peakGain: 0.5,
    });
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: 880,
      startOffset: 0.1,
      duration: 0.32,
      peakGain: 0.55,
    });
  } catch {
    // ignore audio failure
  }
}

export function playAuctionCompleteCue(settings: SoundSettings): void {
  if (!canPlayCue(settings, 'auctionCompletion', 500)) return;
  const audio = getAudioBus(settings.masterVolume);
  if (!audio) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      scheduleOsc(audio.ctx, audio.bus, {
        type: 'triangle',
        freqStart: freq,
        startOffset: idx * 0.11,
        duration: idx === notes.length - 1 ? 0.5 : 0.18,
        peakGain: 0.5,
      });
    });
  } catch {
    // ignore audio failure
  }
}

export function testSoundCue(settings: SoundSettings, cue: SoundCueKey): void {
  const previewSettings: SoundSettings = {
    muted: false,
    masterVolume: Math.max(30, settings.masterVolume),
    cues: {
      wheelSpin: true,
      playerReveal: true,
      bidPlacement: true,
      soldConfirmation: true,
      coinFlip: true,
      auctionCompletion: true,
    },
  };
  // Reset debounce so immediate test clicks always play cleanly
  delete lastCueTime[cue];
  switch (cue) {
    case 'wheelSpin':
      playWheelTick(previewSettings, 0.25);
      break;
    case 'playerReveal':
      playPlayerRevealCue(previewSettings);
      break;
    case 'bidPlacement':
      playBidCue(previewSettings);
      break;
    case 'soldConfirmation':
      playSoldCue(previewSettings, false);
      break;
    case 'coinFlip':
      playCoinLandedCue(previewSettings);
      break;
    case 'auctionCompletion':
      playAuctionCompleteCue(previewSettings);
      break;
  }
}

// Legacy exports kept safe if referenced anywhere
export function playTone(freq: number, dur: number, muted: boolean): void {
  if (muted) return;
  const audio = getAudioBus(75);
  if (!audio) return;
  try {
    scheduleOsc(audio.ctx, audio.bus, {
      type: 'triangle',
      freqStart: freq,
      startOffset: 0,
      duration: dur,
      peakGain: 0.45,
    });
  } catch {
    // ignore
  }
}

export function playGavel(isSold: boolean, muted: boolean): void {
  if (muted) return;
  if (isSold) {
    playSoldCue({
      muted: false,
      masterVolume: 75,
      cues: {
        wheelSpin: true,
        playerReveal: true,
        bidPlacement: true,
        soldConfirmation: true,
        coinFlip: true,
        auctionCompletion: true,
      },
    });
  } else {
    playBidCue({
      muted: false,
      masterVolume: 75,
      cues: {
        wheelSpin: true,
        playerReveal: true,
        bidPlacement: true,
        soldConfirmation: true,
        coinFlip: true,
        auctionCompletion: true,
      },
    });
  }
}
