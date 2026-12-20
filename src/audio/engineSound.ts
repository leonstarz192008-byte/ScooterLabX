import { AudioEngineStatus, AudioStatusInfo } from '../types/scooter';
import { ResolvedSetupParams } from '../physics/engine';
import {
  analyzeAudioSamples,
  buildSeamlessLoopBuffer,
  deleteCustomSound,
  loadAllCustomSounds,
  loadCustomSound,
  saveCustomSound,
} from './customSoundStore';

export interface EngineSoundParams {
  rpm: number;
  idleRpm: number;
  revLimitRpm: number;
  throttle: number; // 0..1
  load: number; // 0..1
  displacementCc: number;
  exhaustResonance: number; // 0..1
  soundTimbre: number; // 0..1
}

export interface ExhaustSoundProfile {
  label: string;
  pulseSharpness: number; // 0.3..1.0 (higher = sharper discrete 2-stroke pop)
  subType: OscillatorType;
  pulseRatio: number;
  subGain: number;
  pulseGain: number;
  drive: number;
  bodyBaseHz: number;
  bodySweepHz: number;
  bodyQ: number;
  ringBaseHz: number;
  ringSweepHz: number;
  ringQ: number;
  ringGainDb: number;
  stingerBaseHz: number;
  stingerSweepHz: number;
  stingerQ: number;
  stingerGainDb: number;
  mufflerCutoffHz: number;
  mufflerSweepHz: number;
  noiseGainMult: number;
  noiseBaseHz: number;
  overallGain: number;
  flutterAmp: number;
  overrunPop: number;
}

/**
 * Distinct acoustic signatures for every exhaust in SCOOTERLAB X.
 * Uses a custom 2-stroke exhaust-port blowdown PeriodicWave + dual steel expansion-chamber
 * resonators + optional user-uploaded real exhaust recordings per pipe.
 */
export const EXHAUST_SOUND_PROFILES: Record<string, ExhaustSoundProfile> = {
  'ex-stock': {
    label: 'Original Touring (dumpf & leise)',
    pulseSharpness: 0.34,
    subType: 'sine',
    pulseRatio: 2.0,
    subGain: 0.52,
    pulseGain: 0.04,
    drive: 8,
    bodyBaseHz: 155,
    bodySweepHz: 420,
    bodyQ: 1.0,
    ringBaseHz: 330,
    ringSweepHz: 520,
    ringQ: 1.4,
    ringGainDb: 2.5,
    stingerBaseHz: 640,
    stingerSweepHz: 620,
    stingerQ: 1.2,
    stingerGainDb: 1.0,
    mufflerCutoffHz: 840,
    mufflerSweepHz: 780,
    noiseGainMult: 0.42,
    noiseBaseHz: 250,
    overallGain: 0.72,
    flutterAmp: 1.4,
    overrunPop: 0.05,
  },
  'ex-tecnigas-nextr': {
    label: 'Tecnigas Next R (knackig & metallisch)',
    pulseSharpness: 0.74,
    subType: 'triangle',
    pulseRatio: 2.02,
    subGain: 0.45,
    pulseGain: 0.16,
    drive: 32,
    bodyBaseHz: 205,
    bodySweepHz: 960,
    bodyQ: 0.96,
    ringBaseHz: 690,
    ringSweepHz: 1120,
    ringQ: 3.1,
    ringGainDb: 8.2,
    stingerBaseHz: 1340,
    stingerSweepHz: 1080,
    stingerQ: 3.8,
    stingerGainDb: 9.2,
    mufflerCutoffHz: 2150,
    mufflerSweepHz: 2200,
    noiseGainMult: 0.98,
    noiseBaseHz: 420,
    overallGain: 0.98,
    flutterAmp: 2.4,
    overrunPop: 0.42,
  },
  'ex-stage6-pro': {
    label: 'Stage6 Pro Replica (hell & blechern)',
    pulseSharpness: 0.86,
    subType: 'triangle',
    pulseRatio: 2.06,
    subGain: 0.31,
    pulseGain: 0.23,
    drive: 44,
    bodyBaseHz: 265,
    bodySweepHz: 1100,
    bodyQ: 0.9,
    ringBaseHz: 1080,
    ringSweepHz: 1340,
    ringQ: 4.1,
    ringGainDb: 10.2,
    stingerBaseHz: 1960,
    stingerSweepHz: 1620,
    stingerQ: 4.5,
    stingerGainDb: 10.8,
    mufflerCutoffHz: 2550,
    mufflerSweepHz: 3150,
    noiseGainMult: 1.12,
    noiseBaseHz: 540,
    overallGain: 1.05,
    flutterAmp: 2.55,
    overrunPop: 0.56,
  },
  'ex-yasuni-r': {
    label: 'Yasuni R Black (tiefes Sport-Brap)',
    pulseSharpness: 0.62,
    subType: 'triangle',
    pulseRatio: 1.5,
    subGain: 0.48,
    pulseGain: 0.12,
    drive: 24,
    bodyBaseHz: 155,
    bodySweepHz: 380,
    bodyQ: 1.05,
    ringBaseHz: 320,
    ringSweepHz: 540,
    ringQ: 2.3,
    ringGainDb: 6.8,
    stingerBaseHz: 680,
    stingerSweepHz: 720,
    stingerQ: 2.1,
    stingerGainDb: 3.4,
    mufflerCutoffHz: 1250,
    mufflerSweepHz: 1050,
    noiseGainMult: 0.96,
    noiseBaseHz: 280,
    overallGain: 1.04,
    flutterAmp: 2.75,
    overrunPop: 0.48,
  },
  'ex-yasuni-c21': {
    label: 'Yasuni C21 Carrera (greller Racing-Ping)',
    pulseSharpness: 0.9,
    subType: 'square',
    pulseRatio: 2.08,
    subGain: 0.38,
    pulseGain: 0.24,
    drive: 48,
    bodyBaseHz: 220,
    bodySweepHz: 620,
    bodyQ: 0.9,
    ringBaseHz: 680,
    ringSweepHz: 860,
    ringQ: 3.4,
    ringGainDb: 8.6,
    stingerBaseHz: 1550,
    stingerSweepHz: 1100,
    stingerQ: 5.1,
    stingerGainDb: 12.2,
    mufflerCutoffHz: 2900,
    mufflerSweepHz: 1200,
    noiseGainMult: 1.24,
    noiseBaseHz: 520,
    overallGain: 1.12,
    flutterAmp: 2.95,
    overrunPop: 0.68,
  },
  'ex-roost-2fast': {
    label: '2Fast / Roost Hyper-Reso (brachiales Kreischen)',
    pulseSharpness: 0.96,
    subType: 'square',
    pulseRatio: 2.14,
    subGain: 0.36,
    pulseGain: 0.31,
    drive: 64,
    bodyBaseHz: 245,
    bodySweepHz: 460,
    bodyQ: 0.82,
    ringBaseHz: 780,
    ringSweepHz: 920,
    ringQ: 3.6,
    ringGainDb: 10.8,
    stingerBaseHz: 1580,
    stingerSweepHz: 1120,
    stingerQ: 4.4,
    stingerGainDb: 11.4,
    mufflerCutoffHz: 4400,
    mufflerSweepHz: 3200,
    noiseGainMult: 1.48,
    noiseBaseHz: 720,
    overallGain: 1.18,
    flutterAmp: 3.35,
    overrunPop: 0.86,
  },
};

export function getExhaustSoundProfile(exhaustId?: string): ExhaustSoundProfile {
  return EXHAUST_SOUND_PROFILES[exhaustId ?? 'ex-stock'] ?? EXHAUST_SOUND_PROFILES['ex-stock'];
}

export interface PreviewEnvelopePoint {
  rpm: number;
  throttle: number;
  load: number;
}

/**
 * Generates a natural 0.84s 2-stroke rev blip envelope (quick snap up, brief peak hold, crisp lift-off)
 * so both equipped rev checks and Tuning exhaust auditions sweep all chamber filters authentically.
 */
export function evaluatePreviewEnvelope(
  progress: number,
  idleRpm: number,
  revLimitRpm: number
): PreviewEnvelopePoint {
  const t = Math.max(0, Math.min(1, progress));
  const lo = Math.max(1200, idleRpm);
  const hi = Math.max(lo + 1800, revLimitRpm * 0.96);

  if (t < 0.34) {
    const u = t / 0.34;
    const ease = 1 - Math.pow(1 - u, 2.2);
    return {
      rpm: lo + (hi - lo) * ease,
      throttle: 1.0,
      load: 0.72,
    };
  }
  if (t < 0.5) {
    const u = (t - 0.34) / 0.16;
    const ripple = Math.sin(u * Math.PI * 2) * 140;
    return {
      rpm: hi - 120 + ripple,
      throttle: 0.9,
      load: 0.54,
    };
  }
  const u = (t - 0.5) / 0.5;
  const fall = Math.pow(1 - u, 1.55);
  return {
    rpm: lo + (hi - lo) * fall,
    throttle: 0.0,
    load: 0.12,
  };
}

export interface BundledExhaustAudioEntry {
  loopUrl: string;
  previewUrl: string;
  displayName: string;
  idleRateAnchor?: number;
  maxRate?: number;
  lowpassCapHz?: number;
}

export const BUNDLED_EXHAUST_AUDIO: Record<string, BundledExhaustAudioEntry> = {
  'ex-stage6-pro': {
    loopUrl: '/audio/exhausts/ex-stage6-pro-loop.mp3',
    previewUrl: '/audio/exhausts/ex-stage6-pro-preview.mp3',
    displayName: 'Original-Video (Stage6 Pro Replica HQ)',
    idleRateAnchor: 0.9,
    maxRate: 1.62,
    lowpassCapHz: 6200,
  },
  'ex-yasuni-r': {
    loopUrl: '/audio/exhausts/ex-yasuni-r-loop.mp3',
    previewUrl: '/audio/exhausts/ex-yasuni-r-preview.mp3',
    displayName: 'Original-Video (Yasuni R)',
  },
  'ex-yasuni-c21': {
    loopUrl: '/audio/exhausts/ex-yasuni-c21-loop.mp3',
    previewUrl: '/audio/exhausts/ex-yasuni-c21-preview.mp3',
    displayName: 'Original-Video (Yasuni C21)',
  },
  'ex-roost-2fast': {
    loopUrl: '/audio/exhausts/ex-roost-2fast-loop.mp3',
    previewUrl: '/audio/exhausts/ex-roost-2fast-preview.mp3',
    displayName: 'Original-Video (2Fast Exhaust)',
  },
};

export interface SampleDynamics {
  playbackRate: number;
  driveGain: number;
  barkFreqHz: number;
  barkGainDb: number;
  lowpassHz: number;
  engineLevel: number;
  intakeNoiseLevel: number;
}

export function computeSamplePlaybackRate(
  rpmNorm: number,
  throttle: number,
  idleRateAnchor = 0.96,
  maxRate = 2.45
): number {
  const norm = Math.max(0, Math.min(1, rpmNorm));
  const thr = Math.max(0, Math.min(1, throttle));
  const anchor = Math.max(0.72, Math.min(1.08, idleRateAnchor));
  const cap = Math.max(anchor + 0.2, Math.min(2.45, maxRate));
  const span = cap <= 1.75 ? norm * 0.64 + thr * 0.14 : norm * 1.14 + thr * 0.24;
  return Math.max(0.68, Math.min(cap, anchor * (0.94 + span)));
}

export function computeSampleDynamics(
  rpmNorm: number,
  throttle: number,
  load: number,
  idleRateAnchor = 0.96,
  maxRate = 2.45,
  lowpassCapHz = 14000
): SampleDynamics {
  const norm = Math.max(0, Math.min(1, rpmNorm));
  const thr = Math.max(0, Math.min(1, throttle));
  const ld = Math.max(0, Math.min(1, load));
  const warmTone = lowpassCapHz < 8000;
  return {
    playbackRate: computeSamplePlaybackRate(norm, thr, idleRateAnchor, maxRate),
    // Calm round tone at idle -> aggressive harmonic saturation at full throttle
    driveGain: 0.78 + thr * 1.55 + ld * 0.25,
    barkFreqHz: (warmTone ? 880 : 1260) + norm * (warmTone ? 720 : 1180) + thr * 280,
    barkGainDb: thr * 7.8 + ld * 1.6,
    lowpassHz: Math.min(lowpassCapHz, 2150 + norm * 6600 + thr * 5100),
    engineLevel: Math.min(0.96, 0.36 + thr * 0.38 + norm * 0.16 + ld * 0.06),
    intakeNoiseLevel: 0.012 + thr * (warmTone ? 0.075 : 0.11) + ld * 0.03,
  };
}

export class TwoStrokeSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private synthGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscPulse: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private pulseGain: GainNode | null = null;
  private combFilter: BiquadFilterNode | null = null;
  private stingerFilter: BiquadFilterNode | null = null;
  private bodyFilter: BiquadFilterNode | null = null;
  private mufflerFilter: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  // Custom user-uploaded real exhaust sample loop per exhaustId (takes precedence over bundled video audio)
  private customBuffers = new Map<string, { buffer: AudioBuffer; fileName: string; idleRateAnchor: number }>();
  // Bundled real exhaust audio extracted 1:1 from reference videos
  private bundledLoopBuffers = new Map<
    string,
    { buffer: AudioBuffer; idleRateAnchor: number; maxRate: number; lowpassCapHz: number }
  >();
  private bundledPreviewBuffers = new Map<string, AudioBuffer>();
  private bundledLoading = new Map<string, Promise<void>>();
  private sampleSource: AudioBufferSourceNode | null = null;
  private sampleDriveGain: GainNode | null = null;
  private sampleShaper: WaveShaperNode | null = null;
  private sampleBarkFilter: BiquadFilterNode | null = null;
  private sampleFilter: BiquadFilterNode | null = null;
  private sampleGain: GainNode | null = null;
  private previewClipSource: AudioBufferSourceNode | null = null;
  private previewClipGain: GainNode | null = null;
  private activeSampleExhaustId: string | null = null;
  private activeSampleBuffer: AudioBuffer | null = null;
  private activeSampleIdleAnchor = 0.96;
  private activeSampleMaxRate = 2.45;
  private activeSampleLowpassCap = 14000;
  private lastParams: EngineSoundParams | null = null;

  private enabled = false;
  private volume = 0.65;
  private errorMessage: string | null = null;
  private profileLabel = '50ccm · Original Touring';
  private equippedExhaustId = 'ex-stock';
  private equippedProfileLabel = '50ccm · Original Touring';
  private activeExhaustId = 'ex-stock';
  private activeProfile: ExhaustSoundProfile = EXHAUST_SOUND_PROFILES['ex-stock'];
  private previewState: {
    startedAt: number;
    durationMs: number;
    idleRpm: number;
    revLimitRpm: number;
    displacementCc: number;
    usesClip: boolean;
  } | null = null;
  private previewRestoreTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRpm = 1700;
  private lastThrottle = 0;
  private listeners = new Set<(info: AudioStatusInfo) => void>();

  public subscribe(cb: (info: AudioStatusInfo) => void): () => void {
    this.listeners.add(cb);
    cb(this.getStatusInfo());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(): void {
    const info = this.getStatusInfo();
    this.listeners.forEach((cb) => cb(info));
  }

  public getStatusInfo(): AudioStatusInfo {
    let status: AudioEngineStatus = 'uninitialized';
    const contextState = this.ctx ? this.ctx.state : 'nicht erstellt';

    if (this.errorMessage) {
      status = 'error';
    } else if (!this.ctx) {
      status = 'uninitialized';
    } else if (!this.enabled) {
      status = 'muted';
    } else if (this.ctx.state === 'running') {
      status = 'running';
    } else {
      status = 'suspended';
    }

    const customEntry = this.customBuffers.get(this.activeExhaustId);
    const customSampleNames: Record<string, string> = {};
    this.customBuffers.forEach((entry, exhaustId) => {
      customSampleNames[exhaustId] = entry.fileName;
    });

    return {
      status,
      contextState,
      enabled: this.enabled,
      volume: this.volume,
      errorMessage: this.errorMessage,
      profileLabel: this.profileLabel,
      activeExhaustId: this.activeExhaustId,
      customSampleName: customEntry ? customEntry.fileName : null,
      customSampleNames,
    };
  }

  private createDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const n = 256;
    const buffer = new ArrayBuffer(n * 4);
    const curve = new Float32Array(buffer);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  /**
   * Builds an asymmetric 2-stroke exhaust blowdown pressure impulse wave:
   * sharp exhaust-port opening spike followed by damped expansion-chamber rebound.
   */
  private createTwoStrokePeriodicWave(ctx: AudioContext, sharpness: number): PeriodicWave {
    const harmonics = 36;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    const N = 256;
    const waveform = new Float32Array(N);

    const decay = 7 + sharpness * 16;
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const phase = i / N;
      // Fast blowdown pressure spike + slight negative chamber scavenging dip
      const attack = Math.min(1, phase / 0.025);
      const pulse = attack * Math.exp(-phase * decay);
      const rebound = -0.22 * Math.sin(Math.min(1, phase * 1.4) * Math.PI) * Math.exp(-phase * 3.5);
      waveform[i] = pulse + rebound;
      sum += waveform[i];
    }
    const dc = sum / N;
    for (let i = 0; i < N; i++) waveform[i] -= dc;

    for (let k = 1; k <= harmonics; k++) {
      let a = 0;
      let b = 0;
      for (let i = 0; i < N; i++) {
        const theta = (2 * Math.PI * k * i) / N;
        a += waveform[i] * Math.cos(theta);
        b += waveform[i] * Math.sin(theta);
      }
      // Gentle high-order rolloff so harsh digital aliasing doesn't dominate
      const tilt = 1 / Math.pow(k, 0.35 - sharpness * 0.14);
      real[k] = (2 / N) * a * tilt;
      imag[k] = (2 / N) * b * tilt;
    }

    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private applyExhaustProfileToGraph(): void {
    const p = this.activeProfile;
    if (this.ctx && this.oscPrimary) {
      this.oscPrimary.setPeriodicWave(this.createTwoStrokePeriodicWave(this.ctx, p.pulseSharpness));
    }
    if (this.oscSub) this.oscSub.type = p.subType;
    if (this.shaper) this.shaper.curve = this.createDistortionCurve(p.drive);
    if (this.subGain && this.ctx) {
      this.subGain.gain.setTargetAtTime(p.subGain, this.ctx.currentTime, 0.04);
    }
    this.syncSamplePlaybackNode();
  }

  private stopSampleNode(): void {
    if (this.sampleSource) {
      try {
        this.sampleSource.stop();
        this.sampleSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.sampleSource = null;
    }
    this.activeSampleExhaustId = null;
    this.activeSampleBuffer = null;
  }

  private stopPreviewClipNode(): void {
    if (this.previewClipSource) {
      try {
        this.previewClipSource.stop();
        this.previewClipSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.previewClipSource = null;
    }
  }

  private getSampleEntryForExhaust(
    exhaustId: string
  ): { buffer: AudioBuffer; idleRateAnchor: number; maxRate?: number; lowpassCapHz?: number } | null {
    const custom = this.customBuffers.get(exhaustId);
    if (custom) return custom;
    return this.bundledLoopBuffers.get(exhaustId) ?? null;
  }

  private syncSamplePlaybackNode(): void {
    if (!this.ctx || !this.sampleDriveGain || !this.sampleFilter || !this.sampleGain || !this.synthGain) return;
    const sampleEntry = this.getSampleEntryForExhaust(this.activeExhaustId);
    const now = this.ctx.currentTime;

    if (!sampleEntry) {
      this.stopSampleNode();
      this.sampleGain.gain.setTargetAtTime(0.0001, now, 0.03);
      this.synthGain.gain.setTargetAtTime(1.0, now, 0.03);
      return;
    }

    if (
      this.activeSampleExhaustId !== this.activeExhaustId ||
      this.activeSampleBuffer !== sampleEntry.buffer ||
      !this.sampleSource
    ) {
      this.stopSampleNode();
      const src = this.ctx.createBufferSource();
      src.buffer = sampleEntry.buffer;
      src.loop = true;
      src.playbackRate.value = sampleEntry.idleRateAnchor;
      src.connect(this.sampleDriveGain);
      src.start();
      this.sampleSource = src;
      this.activeSampleExhaustId = this.activeExhaustId;
      this.activeSampleBuffer = sampleEntry.buffer;
      this.activeSampleIdleAnchor = sampleEntry.idleRateAnchor;
      this.activeSampleMaxRate = sampleEntry.maxRate ?? 2.45;
      this.activeSampleLowpassCap = sampleEntry.lowpassCapHz ?? 14000;
    }

    this.synthGain.gain.setTargetAtTime(0.0001, now, 0.025);
    this.sampleGain.gain.setTargetAtTime(0.95, now, 0.025);
  }

  private buildGraph(): void {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API wird von diesem Browser nicht unterstützt.');
    }

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    this.ctx = ctx;

    ctx.addEventListener('statechange', () => {
      this.emit();
    });

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.volume;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;
    engineGain.connect(masterGain);
    this.engineGain = engineGain;

    // Split bus between procedural 2-stroke synth and custom/bundled real audio sample
    const synthGain = ctx.createGain();
    synthGain.gain.value = 1.0;
    synthGain.connect(engineGain);
    this.synthGain = synthGain;

    const sampleGain = ctx.createGain();
    sampleGain.gain.value = 0.0001;
    sampleGain.connect(engineGain);
    this.sampleGain = sampleGain;

    const previewClipGain = ctx.createGain();
    previewClipGain.gain.value = 0.95;
    previewClipGain.connect(masterGain);
    this.previewClipGain = previewClipGain;

    // Dynamic throttle-reactive chain for real audio samples:
    // source -> sampleDriveGain -> sampleShaper (2T bite) -> sampleBarkFilter (mid bark) -> sampleFilter (LP) -> sampleGain
    const sampleFilter = ctx.createBiquadFilter();
    sampleFilter.type = 'lowpass';
    sampleFilter.frequency.value = 2400;
    sampleFilter.Q.value = 0.72;
    sampleFilter.connect(sampleGain);
    this.sampleFilter = sampleFilter;

    const sampleBarkFilter = ctx.createBiquadFilter();
    sampleBarkFilter.type = 'peaking';
    sampleBarkFilter.frequency.value = 1550;
    sampleBarkFilter.Q.value = 1.8;
    sampleBarkFilter.gain.value = 0;
    sampleBarkFilter.connect(sampleFilter);
    this.sampleBarkFilter = sampleBarkFilter;

    const sampleShaper = ctx.createWaveShaper();
    sampleShaper.curve = this.createDistortionCurve(8);
    sampleShaper.oversample = '2x';
    sampleShaper.connect(sampleBarkFilter);
    this.sampleShaper = sampleShaper;

    const sampleDriveGain = ctx.createGain();
    sampleDriveGain.gain.value = 0.82;
    sampleDriveGain.connect(sampleShaper);
    this.sampleDriveGain = sampleDriveGain;

    // Final muffler low-pass (muffles Original Touring deeply, opens wide on C21/2Fast)
    const mufflerFilter = ctx.createBiquadFilter();
    mufflerFilter.type = 'lowpass';
    mufflerFilter.frequency.value = this.activeProfile.mufflerCutoffHz;
    mufflerFilter.Q.value = 0.75;
    mufflerFilter.connect(synthGain);
    this.mufflerFilter = mufflerFilter;

    // Thin-walled expansion-chamber upper metallic ring ("Next R" ~1.4-2.3 kHz crisp bark)
    const stingerFilter = ctx.createBiquadFilter();
    stingerFilter.type = 'peaking';
    stingerFilter.frequency.value = this.activeProfile.stingerBaseHz;
    stingerFilter.Q.value = this.activeProfile.stingerQ;
    stingerFilter.gain.value = this.activeProfile.stingerGainDb;
    stingerFilter.connect(mufflerFilter);
    this.stingerFilter = stingerFilter;

    // 2-stroke expansion chamber mid body resonance
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.value = this.activeProfile.bodyBaseHz;
    bodyFilter.Q.value = this.activeProfile.bodyQ;
    bodyFilter.connect(stingerFilter);
    this.bodyFilter = bodyFilter;

    // Exhaust metallic stinger ring ("ring-ding-ding")
    const combFilter = ctx.createBiquadFilter();
    combFilter.type = 'peaking';
    combFilter.frequency.value = this.activeProfile.ringBaseHz;
    combFilter.Q.value = this.activeProfile.ringQ;
    combFilter.gain.value = this.activeProfile.ringGainDb;
    combFilter.connect(bodyFilter);
    this.combFilter = combFilter;

    // Exhaust rasp waveshaper
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createDistortionCurve(this.activeProfile.drive);
    shaper.oversample = '2x';
    shaper.connect(combFilter);
    this.shaper = shaper;

    // Primary oscillator (2-stroke fires once per revolution -> f = RPM/60)
    const oscPrimary = ctx.createOscillator();
    oscPrimary.setPeriodicWave(this.createTwoStrokePeriodicWave(ctx, this.activeProfile.pulseSharpness));
    oscPrimary.frequency.value = 30;
    const primaryGain = ctx.createGain();
    primaryGain.gain.value = 0.64;
    oscPrimary.connect(primaryGain);
    primaryGain.connect(shaper);
    oscPrimary.start();
    this.oscPrimary = oscPrimary;

    // Sub-harmonic oscillator for displacement punch
    const oscSub = ctx.createOscillator();
    oscSub.type = this.activeProfile.subType;
    oscSub.frequency.value = 15;
    const subGain = ctx.createGain();
    subGain.gain.value = this.activeProfile.subGain;
    oscSub.connect(subGain);
    subGain.connect(shaper);
    oscSub.start();
    this.oscSub = oscSub;
    this.subGain = subGain;

    // Metallic overtone pulse
    const oscPulse = ctx.createOscillator();
    oscPulse.type = 'square';
    oscPulse.frequency.value = 60;
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = this.activeProfile.pulseGain;
    oscPulse.connect(pulseGain);
    pulseGain.connect(shaper);
    oscPulse.start();
    this.oscPulse = oscPulse;
    this.pulseGain = pulseGain;

    // Filtered noise burst simulating exhaust pressure puff & intake roar
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.72;
    }
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 600;
    noiseFilter.Q.value = 1.4;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.05;

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(stingerFilter);
    noiseSource.start();
    this.noiseSource = noiseSource;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    this.applyExhaustProfileToGraph();
    void this.hydrateAllSavedCustomSounds();
    void this.hydrateStoredSampleForExhaust(this.activeExhaustId);
    // Preload all bundled real exhaust loops gently so Switching/Preview in Tuning is instantaneous
    for (const id of Object.keys(BUNDLED_EXHAUST_AUDIO)) {
      if (id !== this.activeExhaustId) {
        void this.ensureBundledAudio(id);
      }
    }
  }

  private async hydrateAllSavedCustomSounds(): Promise<void> {
    if (!this.ctx) return;
    const all = await loadAllCustomSounds();
    if (!this.ctx || all.length === 0) return;
    let updated = false;
    for (const stored of all) {
      if (this.customBuffers.has(stored.exhaustId)) continue;
      try {
        const decoded = await this.ctx.decodeAudioData(stored.bytes.slice(0));
        const looped = buildSeamlessLoopBuffer(this.ctx, decoded);
        const meta = analyzeAudioSamples(looped.getChannelData(0), looped.sampleRate);
        this.customBuffers.set(stored.exhaustId, {
          buffer: looped,
          fileName: stored.fileName,
          idleRateAnchor: meta.idleRateAnchor,
        });
        updated = true;
      } catch {
        // Ignore corrupt stored sample
      }
    }
    if (updated) {
      this.syncSamplePlaybackNode();
      this.emit();
    }
  }

  private async fetchAndDecode(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!this.ctx) return null;
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private async ensureBundledAudio(exhaustId: string): Promise<void> {
    const entry = BUNDLED_EXHAUST_AUDIO[exhaustId];
    if (!entry || !this.ctx) return;
    if (this.bundledLoopBuffers.has(exhaustId) && this.bundledPreviewBuffers.has(exhaustId)) return;

    const existing = this.bundledLoading.get(exhaustId);
    if (existing) {
      await existing;
      return;
    }

    const loadTask = (async () => {
      try {
        if (!this.bundledLoopBuffers.has(exhaustId)) {
          const decodedLoop = await this.fetchAndDecode(entry.loopUrl);
          if (decodedLoop && this.ctx) {
            const looped = buildSeamlessLoopBuffer(this.ctx, decodedLoop);
            this.bundledLoopBuffers.set(exhaustId, {
              buffer: looped,
              idleRateAnchor: entry.idleRateAnchor ?? 0.96,
              maxRate: entry.maxRate ?? 2.45,
              lowpassCapHz: entry.lowpassCapHz ?? 14000,
            });
            if (this.activeExhaustId === exhaustId) {
              this.syncSamplePlaybackNode();
              this.emit();
            }
          }
        }
        if (!this.bundledPreviewBuffers.has(exhaustId)) {
          const decodedPreview = await this.fetchAndDecode(entry.previewUrl);
          if (decodedPreview) {
            this.bundledPreviewBuffers.set(exhaustId, decodedPreview);
          }
        }
      } finally {
        this.bundledLoading.delete(exhaustId);
      }
    })();

    this.bundledLoading.set(exhaustId, loadTask);
    await loadTask;
  }

  private async hydrateStoredSampleForExhaust(exhaustId: string): Promise<void> {
    if (!this.ctx) return;
    const tasks: Promise<void>[] = [this.ensureBundledAudio(exhaustId)];

    if (!this.customBuffers.has(exhaustId)) {
      tasks.push(
        (async () => {
          const stored = await loadCustomSound(exhaustId);
          if (!stored || !this.ctx) return;
          try {
            const decoded = await this.ctx.decodeAudioData(stored.bytes.slice(0));
            const looped = buildSeamlessLoopBuffer(this.ctx, decoded);
            const meta = analyzeAudioSamples(looped.getChannelData(0), looped.sampleRate);
            this.customBuffers.set(exhaustId, {
              buffer: looped,
              fileName: stored.fileName,
              idleRateAnchor: meta.idleRateAnchor,
            });
            if (this.activeExhaustId === exhaustId) {
              this.syncSamplePlaybackNode();
              this.emit();
            }
          } catch {
            // Corrupt stored sample; ignore safely
          }
        })()
      );
    }

    await Promise.all(tasks);
  }

  public async setCustomSampleFromFile(
    file: File,
    targetExhaustId?: string
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.enable();
      if (!this.ctx) {
        return { ok: false, error: 'AudioContext nicht bereit.' };
      }
      const bytes = await file.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(bytes.slice(0));
      const looped = buildSeamlessLoopBuffer(this.ctx, decoded);
      const meta = analyzeAudioSamples(looped.getChannelData(0), looped.sampleRate);
      const exhaustId = targetExhaustId ?? this.activeExhaustId;
      this.customBuffers.set(exhaustId, {
        buffer: looped,
        fileName: file.name,
        idleRateAnchor: meta.idleRateAnchor,
      });
      await saveCustomSound(exhaustId, file.name, bytes);
      if (exhaustId === this.activeExhaustId) {
        this.syncSamplePlaybackNode();
      }
      this.emit();
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Audio konnte nicht dekodiert werden. Bitte MP3, WAV, M4A oder OGG wählen.',
      };
    }
  }

  public async clearCustomSampleForExhaust(targetExhaustId?: string): Promise<void> {
    const exhaustId = targetExhaustId ?? this.activeExhaustId;
    this.customBuffers.delete(exhaustId);
    await deleteCustomSound(exhaustId);
    if (exhaustId === this.activeExhaustId) {
      this.syncSamplePlaybackNode();
    }
    this.emit();
  }

  public async enable(): Promise<boolean> {
    try {
      this.errorMessage = null;
      if (!this.ctx) {
        this.buildGraph();
      }
      if (this.ctx && this.ctx.state !== 'running') {
        await this.ctx.resume();
      }
      this.enabled = true;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
      }
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.06);
      }
      this.syncSamplePlaybackNode();
      this.emit();
      return this.ctx?.state === 'running';
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : 'Audio konnte nicht gestartet werden.';
      this.enabled = false;
      this.emit();
      return false;
    }
  }

  public disable(): void {
    this.enabled = false;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
    }
    this.emit();
  }

  public async toggle(): Promise<boolean> {
    if (this.enabled && this.ctx?.state === 'running') {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && this.enabled) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
    this.emit();
  }

  private clearPreviewTimer(): void {
    if (this.previewRestoreTimer !== null) {
      clearTimeout(this.previewRestoreTimer);
      this.previewRestoreTimer = null;
    }
  }

  private restoreEquippedProfile(): void {
    this.clearPreviewTimer();
    this.stopPreviewClipNode();
    this.previewState = null;
    const changed = this.activeExhaustId !== this.equippedExhaustId;
    this.activeExhaustId = this.equippedExhaustId;
    this.activeProfile = getExhaustSoundProfile(this.equippedExhaustId);
    this.profileLabel = this.equippedProfileLabel;
    this.applyExhaustProfileToGraph();
    if (changed) {
      void this.hydrateStoredSampleForExhaust(this.equippedExhaustId);
    }
    this.emit();
  }

  public setProfileFromSetup(params: ResolvedSetupParams, exhaustId?: string): void {
    const cc = Math.round(params.displacementCc);
    const id = exhaustId ?? this.equippedExhaustId;
    const prof = getExhaustSoundProfile(id);
    const bundled = BUNDLED_EXHAUST_AUDIO[id];
    const label = bundled ? `${bundled.displayName}` : `${cc}ccm · ${prof.label}`;
    this.equippedExhaustId = id;
    this.equippedProfileLabel = label;

    this.clearPreviewTimer();
    this.stopPreviewClipNode();
    this.previewState = null;

    const changedExhaust = id !== this.activeExhaustId;
    this.activeExhaustId = id;
    this.activeProfile = prof;
    this.profileLabel = label;
    this.applyExhaustProfileToGraph();
    if (changedExhaust) {
      void this.hydrateStoredSampleForExhaust(id);
    }
    this.emit();
  }

  public async playStartBurst(): Promise<void> {
    this.clearPreviewTimer();
    this.stopPreviewClipNode();
    this.previewState = null;
    const ok = await this.enable();
    if (!ok || !this.ctx || !this.oscPrimary || !this.oscSub || !this.engineGain) return;
    await this.hydrateStoredSampleForExhaust(this.activeExhaustId);
    if (this.getSampleEntryForExhaust(this.activeExhaustId)) {
      this.syncSamplePlaybackNode();
      const now = this.ctx.currentTime;
      this.engineGain.gain.setTargetAtTime(0.68, now, 0.04);
      return;
    }
    const now = this.ctx.currentTime;
    const peak = 0.42 * this.activeProfile.overallGain;
    this.engineGain.gain.cancelScheduledValues(now);
    this.oscPrimary.frequency.cancelScheduledValues(now);
    this.engineGain.gain.setValueAtTime(0.06, now);
    this.engineGain.gain.linearRampToValueAtTime(peak, now + 0.25);
    this.engineGain.gain.linearRampToValueAtTime(peak * 0.65, now + 0.68);

    this.oscPrimary.frequency.setValueAtTime(15, now);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(25, now + 0.14);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(86 + this.activeProfile.bodyQ * 6, now + 0.34);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(30, now + 0.72);
  }

  public async playRevBlip(): Promise<number> {
    const base = this.lastParams;
    return this.previewExhaust(
      this.equippedExhaustId,
      base?.displacementCc ?? 49,
      base?.revLimitRpm ?? 10200,
      base?.idleRpm ?? 1750,
      false
    );
  }

  /**
   * Auditions an exhaust 1:1 using its extracted real video rev clip (when available and not overridden),
   * or a crisp 0.84s procedural/custom-sample rev blip, then restores the equipped setup cleanly.
   * Returns the preview duration in milliseconds.
   */
  public async previewExhaust(
    exhaustId: string,
    displacementCc = 49,
    revLimitRpm = 10400,
    idleRpm = 1750,
    restoreAfterPreview = true
  ): Promise<number> {
    this.clearPreviewTimer();
    this.stopPreviewClipNode();
    const ok = await this.enable();
    if (!ok || !this.ctx) return 0;

    const prof = getExhaustSoundProfile(exhaustId);
    const bundled = BUNDLED_EXHAUST_AUDIO[exhaustId];
    this.activeExhaustId = exhaustId;
    this.activeProfile = prof;
    this.profileLabel = bundled ? bundled.displayName : `${Math.round(displacementCc)}ccm · ${prof.label}`;
    this.applyExhaustProfileToGraph();
    await this.hydrateStoredSampleForExhaust(exhaustId);

    const hasCustomOverride = this.customBuffers.has(exhaustId);
    const clipBuf = !hasCustomOverride ? this.bundledPreviewBuffers.get(exhaustId) : undefined;

    if (clipBuf && this.previewClipGain && this.engineGain) {
      const durationMs = Math.max(900, Math.round(clipBuf.duration * 1000));
      const now = this.ctx.currentTime;
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.02);
      const src = this.ctx.createBufferSource();
      src.buffer = clipBuf;
      src.playbackRate.value = 1.0;
      src.connect(this.previewClipGain);
      src.start();
      this.previewClipSource = src;
      src.onended = () => {
        if (this.previewClipSource === src) {
          this.previewClipSource = null;
        }
      };

      this.previewState = {
        startedAt: performance.now(),
        durationMs,
        idleRpm,
        revLimitRpm,
        displacementCc,
        usesClip: true,
      };
      this.emit();

      this.previewRestoreTimer = setTimeout(() => {
        this.stopPreviewClipNode();
        if (restoreAfterPreview) {
          this.restoreEquippedProfile();
        } else {
          this.previewState = null;
          this.previewRestoreTimer = null;
          if (this.ctx && this.engineGain) {
            this.engineGain.gain.setTargetAtTime(0.65, this.ctx.currentTime, 0.05);
          }
        }
      }, durationMs);

      return durationMs;
    }

    const durationMs = 840;
    this.previewState = {
      startedAt: performance.now(),
      durationMs,
      idleRpm,
      revLimitRpm,
      displacementCc,
      usesClip: false,
    };

    // Prime an immediate audio frame in case the RAF loop hasn't ticked yet
    this.update({
      rpm: idleRpm + 280,
      idleRpm,
      revLimitRpm,
      throttle: 1.0,
      load: 0.72,
      displacementCc,
      exhaustResonance: 0.8,
      soundTimbre: 0.8,
    });

    this.emit();

    this.previewRestoreTimer = setTimeout(() => {
      if (restoreAfterPreview) {
        this.restoreEquippedProfile();
      } else {
        this.previewState = null;
        this.previewRestoreTimer = null;
      }
    }, durationMs);

    return durationMs;
  }

  public playShiftCut(): void {
    if (!this.ctx || !this.engineGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.05, now, 0.01);
    this.engineGain.gain.setTargetAtTime(0.48 * this.activeProfile.overallGain, now + 0.085, 0.025);
  }

  public update(inputParams: EngineSoundParams): void {
    this.lastParams = inputParams;

    if (this.previewState?.usesClip) {
      const elapsed = performance.now() - this.previewState.startedAt;
      if (elapsed <= this.previewState.durationMs) {
        if (this.ctx && this.engineGain && this.enabled && this.ctx.state === 'running') {
          this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.02);
        }
        return;
      }
    }

    let p = inputParams;
    if (this.previewState && !this.previewState.usesClip) {
      const elapsed = performance.now() - this.previewState.startedAt;
      if (elapsed <= this.previewState.durationMs) {
        const env = evaluatePreviewEnvelope(
          elapsed / this.previewState.durationMs,
          this.previewState.idleRpm,
          this.previewState.revLimitRpm
        );
        p = {
          ...inputParams,
          rpm: env.rpm,
          throttle: env.throttle,
          load: env.load,
          displacementCc: this.previewState.displacementCc,
          idleRpm: this.previewState.idleRpm,
          revLimitRpm: this.previewState.revLimitRpm,
        };
      }
    }

    const throttleDrop = this.lastThrottle > 0.35 && p.throttle < 0.15;
    this.lastThrottle = p.throttle;
    this.lastRpm = p.rpm;

    if (
      !this.ctx ||
      !this.enabled ||
      this.ctx.state !== 'running' ||
      !this.oscPrimary ||
      !this.oscSub ||
      !this.oscPulse ||
      !this.pulseGain ||
      !this.combFilter ||
      !this.stingerFilter ||
      !this.bodyFilter ||
      !this.mufflerFilter ||
      !this.noiseFilter ||
      !this.noiseGain ||
      !this.engineGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const prof = this.activeProfile;
    const f0 = Math.max(18, p.rpm / 60);

    // Distinct irregular 2-stroke idle cadence ("tuktuk-paff-prrp") for procedural synth
    const isIdle = p.rpm < p.idleRpm + 750 && p.throttle < 0.08;
    const idleLfoA = Math.sin(now * 23.7);
    const idleLfoB = Math.sin(now * 14.3);
    const flutter = isIdle ? (idleLfoA * 0.95 + idleLfoB * 0.75) * prof.flutterAmp : 0;
    const idlePulseMod = isIdle ? 0.84 + 0.22 * Math.sin(now * 17.9 + idleLfoA) : 1.0;

    // Larger displacement shifts procedural synth pitch; real extracted audio stays faithful 1:1 on all scooters
    const ccScale = Math.max(0.72, Math.min(1.14, 1.06 - (p.displacementCc - 49) * 0.0058));
    const rpmNorm = Math.max(
      0,
      Math.min(1, (p.rpm - p.idleRpm) / Math.max(1000, p.revLimitRpm - p.idleRpm))
    );

    if (
      this.sampleSource &&
      this.sampleFilter &&
      this.sampleDriveGain &&
      this.sampleBarkFilter
    ) {
      const dyn = computeSampleDynamics(
        rpmNorm,
        p.throttle,
        p.load,
        this.activeSampleIdleAnchor,
        this.activeSampleMaxRate,
        this.activeSampleLowpassCap
      );
      this.sampleSource.playbackRate.setTargetAtTime(dyn.playbackRate, now, 0.022);
      this.sampleDriveGain.gain.setTargetAtTime(dyn.driveGain, now, 0.025);
      this.sampleBarkFilter.frequency.setTargetAtTime(dyn.barkFreqHz, now, 0.028);
      this.sampleBarkFilter.gain.setTargetAtTime(dyn.barkGainDb, now, 0.028);
      this.sampleFilter.frequency.setTargetAtTime(dyn.lowpassHz, now, 0.025);

      const samplePopBoost = throttleDrop && rpmNorm > 0.3 ? 0.14 : 0;
      this.noiseFilter.frequency.setTargetAtTime(520 + rpmNorm * 1900 + p.throttle * 750, now, 0.03);
      this.noiseGain.gain.setTargetAtTime(dyn.intakeNoiseLevel + samplePopBoost, now, 0.024);
      this.engineGain.gain.setTargetAtTime(dyn.engineLevel, now, 0.024);
      return;
    }

    this.oscPrimary.frequency.setTargetAtTime(f0 + flutter, now, 0.016);
    this.oscSub.frequency.setTargetAtTime((f0 + flutter) * 0.5, now, 0.016);
    this.oscPulse.frequency.setTargetAtTime((f0 + flutter) * prof.pulseRatio, now, 0.016);

    // Exhaust expansion chamber resonance frequencies unique to each pipe
    const pipeFreq = (prof.bodyBaseHz + rpmNorm * prof.bodySweepHz + p.throttle * 340) * ccScale;
    const ringFreq = (prof.ringBaseHz + rpmNorm * prof.ringSweepHz + p.throttle * 260 + p.load * 220) * ccScale;
    const stingerFreq = (prof.stingerBaseHz + rpmNorm * prof.stingerSweepHz + p.throttle * 380) * ccScale;
    const cutoffFreq = (prof.mufflerCutoffHz + rpmNorm * prof.mufflerSweepHz + p.throttle * 1550) * ccScale;

    this.bodyFilter.frequency.setTargetAtTime(pipeFreq, now, 0.026);
    this.bodyFilter.Q.setTargetAtTime(prof.bodyQ, now, 0.04);

    this.combFilter.frequency.setTargetAtTime(ringFreq, now, 0.026);
    this.combFilter.Q.setTargetAtTime(prof.ringQ, now, 0.04);
    this.combFilter.gain.setTargetAtTime(prof.ringGainDb * (0.28 + p.throttle * 0.72), now, 0.03);

    this.stingerFilter.frequency.setTargetAtTime(Math.min(7600, stingerFreq), now, 0.028);
    this.stingerFilter.Q.setTargetAtTime(prof.stingerQ, now, 0.04);
    this.stingerFilter.gain.setTargetAtTime(prof.stingerGainDb * (0.24 + p.throttle * 0.76), now, 0.03);

    this.mufflerFilter.frequency.setTargetAtTime(Math.min(12500, cutoffFreq), now, 0.03);

    // Overrun exhaust pop/crackle pulse when lifting off high RPM
    const popBoost = throttleDrop && rpmNorm > 0.32 ? prof.overrunPop * 0.3 : 0;
    this.pulseGain.gain.setTargetAtTime(
      prof.pulseGain * (0.22 + rpmNorm * 0.52 + p.throttle * 0.34) + popBoost,
      now,
      0.022
    );

    // Exhaust air pressure puff & intake roar scaled aggressively by throttle
    this.noiseFilter.frequency.setTargetAtTime(
      prof.noiseBaseHz + rpmNorm * 1850 + p.throttle * 820,
      now,
      0.028
    );
    this.noiseGain.gain.setTargetAtTime(
      (0.022 + p.throttle * 0.19 + p.load * 0.06 + popBoost) * prof.noiseGainMult,
      now,
      0.024
    );

    // Huge contrast between relaxed idle (throttle=0) and full-throttle racing scream (throttle=1)
    const baseGain =
      (0.15 + p.throttle * 0.44 + rpmNorm * 0.24 + p.load * 0.08) *
      prof.overallGain *
      idlePulseMod;
    this.engineGain.gain.setTargetAtTime(Math.min(0.92, baseGain), now, 0.024);
  }

  public dispose(): void {
    try {
      this.clearPreviewTimer();
      this.stopPreviewClipNode();
      this.stopSampleNode();
      this.oscPrimary?.stop();
      this.oscSub?.stop();
      this.oscPulse?.stop();
      this.noiseSource?.stop();
      this.ctx?.close();
    } catch {
      // Ignore already closed contexts
    }
    this.ctx = null;
  }
}

export const engineSound = new TwoStrokeSoundEngine();
