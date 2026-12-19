import { AudioEngineStatus, AudioStatusInfo } from '../types/scooter';
import { ResolvedSetupParams } from '../physics/engine';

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
  waveType: OscillatorType;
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
 * Procedural Web Audio synthesis (zero copyrighted MP3s, zero 404s, instant Android startup).
 */
export const EXHAUST_SOUND_PROFILES: Record<string, ExhaustSoundProfile> = {
  'ex-stock': {
    label: 'Original Touring (dumpf & leise)',
    waveType: 'triangle',
    subType: 'sine',
    pulseRatio: 2.0,
    subGain: 0.48,
    pulseGain: 0.04,
    drive: 9,
    bodyBaseHz: 145,
    bodySweepHz: 460,
    bodyQ: 0.9,
    ringBaseHz: 420,
    ringSweepHz: 600,
    ringQ: 1.2,
    ringGainDb: 1.5,
    mufflerCutoffHz: 780,
    mufflerSweepHz: 650,
    noiseGainMult: 0.45,
    noiseBaseHz: 260,
    overallGain: 0.72,
    flutterAmp: 1.1,
    overrunPop: 0.05,
  },
  'ex-tecnigas-nextr': {
    label: 'Tecnigas Next R (warm & sportlich)',
    waveType: 'sawtooth',
    subType: 'triangle',
    pulseRatio: 1.99,
    subGain: 0.42,
    pulseGain: 0.11,
    drive: 22,
    bodyBaseHz: 195,
    bodySweepHz: 820,
    bodyQ: 1.4,
    ringBaseHz: 660,
    ringSweepHz: 1200,
    ringQ: 2.6,
    ringGainDb: 5.5,
    mufflerCutoffHz: 1600,
    mufflerSweepHz: 1450,
    noiseGainMult: 0.85,
    noiseBaseHz: 360,
    overallGain: 0.9,
    flutterAmp: 1.7,
    overrunPop: 0.22,
  },
  'ex-stage6-pro': {
    label: 'Stage6 Pro Replica (hell & blechern)',
    waveType: 'sawtooth',
    subType: 'triangle',
    pulseRatio: 2.04,
    subGain: 0.3,
    pulseGain: 0.18,
    drive: 34,
    bodyBaseHz: 255,
    bodySweepHz: 1080,
    bodyQ: 2.0,
    ringBaseHz: 940,
    ringSweepHz: 1850,
    ringQ: 3.6,
    ringGainDb: 8.5,
    mufflerCutoffHz: 2400,
    mufflerSweepHz: 2200,
    noiseGainMult: 1.0,
    noiseBaseHz: 480,
    overallGain: 0.98,
    flutterAmp: 2.0,
    overrunPop: 0.38,
  },
  'ex-yasuni-r': {
    label: 'Yasuni R Black (tiefes Sport-Brap)',
    waveType: 'sawtooth',
    subType: 'square',
    pulseRatio: 1.5,
    subGain: 0.38,
    pulseGain: 0.15,
    drive: 38,
    bodyBaseHz: 165,
    bodySweepHz: 940,
    bodyQ: 1.9,
    ringBaseHz: 780,
    ringSweepHz: 1650,
    ringQ: 3.1,
    ringGainDb: 7.5,
    mufflerCutoffHz: 2100,
    mufflerSweepHz: 2050,
    noiseGainMult: 1.1,
    noiseBaseHz: 320,
    overallGain: 1.04,
    flutterAmp: 2.3,
    overrunPop: 0.5,
  },
  'ex-yasuni-c21': {
    label: 'Yasuni C21 Carrera (greller Racing-Ping)',
    waveType: 'sawtooth',
    subType: 'triangle',
    pulseRatio: 2.08,
    subGain: 0.24,
    pulseGain: 0.25,
    drive: 52,
    bodyBaseHz: 290,
    bodySweepHz: 1380,
    bodyQ: 2.9,
    ringBaseHz: 1180,
    ringSweepHz: 2350,
    ringQ: 4.5,
    ringGainDb: 11.0,
    mufflerCutoffHz: 3400,
    mufflerSweepHz: 3100,
    noiseGainMult: 1.35,
    noiseBaseHz: 620,
    overallGain: 1.12,
    flutterAmp: 2.6,
    overrunPop: 0.68,
  },
  'ex-roost-2fast': {
    label: '2Fast / Roost Hyper-Reso (brachiales Kreischen)',
    waveType: 'sawtooth',
    subType: 'square',
    pulseRatio: 2.12,
    subGain: 0.32,
    pulseGain: 0.3,
    drive: 68,
    bodyBaseHz: 330,
    bodySweepHz: 1650,
    bodyQ: 3.5,
    ringBaseHz: 1420,
    ringSweepHz: 2750,
    ringQ: 5.2,
    ringGainDb: 13.0,
    mufflerCutoffHz: 4600,
    mufflerSweepHz: 3600,
    noiseGainMult: 1.55,
    noiseBaseHz: 740,
    overallGain: 1.18,
    flutterAmp: 3.1,
    overrunPop: 0.85,
  },
};

export function getExhaustSoundProfile(exhaustId?: string): ExhaustSoundProfile {
  return EXHAUST_SOUND_PROFILES[exhaustId ?? 'ex-stock'] ?? EXHAUST_SOUND_PROFILES['ex-stock'];
}

export class TwoStrokeSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscPulse: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private pulseGain: GainNode | null = null;
  private combFilter: BiquadFilterNode | null = null;
  private bodyFilter: BiquadFilterNode | null = null;
  private mufflerFilter: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private enabled = false;
  private volume = 0.65;
  private errorMessage: string | null = null;
  private profileLabel = '50ccm · Original Touring';
  private activeExhaustId = 'ex-stock';
  private activeProfile: ExhaustSoundProfile = EXHAUST_SOUND_PROFILES['ex-stock'];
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

    return {
      status,
      contextState,
      enabled: this.enabled,
      volume: this.volume,
      errorMessage: this.errorMessage,
      profileLabel: this.profileLabel,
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

  private applyExhaustProfileToGraph(): void {
    const p = this.activeProfile;
    if (this.oscPrimary) this.oscPrimary.type = p.waveType;
    if (this.oscSub) this.oscSub.type = p.subType;
    if (this.shaper) this.shaper.curve = this.createDistortionCurve(p.drive);
    if (this.subGain && this.ctx) {
      this.subGain.gain.setTargetAtTime(p.subGain, this.ctx.currentTime, 0.04);
    }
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

    // Final muffler low-pass (muffles Original Touring deeply, opens wide on C21/2Fast)
    const mufflerFilter = ctx.createBiquadFilter();
    mufflerFilter.type = 'lowpass';
    mufflerFilter.frequency.value = this.activeProfile.mufflerCutoffHz;
    mufflerFilter.Q.value = 0.7;
    mufflerFilter.connect(engineGain);
    this.mufflerFilter = mufflerFilter;

    // 2-stroke expansion chamber bandpass resonance filter
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.value = 260;
    bodyFilter.Q.value = 1.6;
    bodyFilter.connect(mufflerFilter);
    this.bodyFilter = bodyFilter;

    // Exhaust metallic stinger ring ("ring-ding-ding")
    const combFilter = ctx.createBiquadFilter();
    combFilter.type = 'peaking';
    combFilter.frequency.value = 820;
    combFilter.Q.value = 3.2;
    combFilter.gain.value = 6.5;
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
    oscPrimary.type = this.activeProfile.waveType;
    oscPrimary.frequency.value = 30;
    const primaryGain = ctx.createGain();
    primaryGain.gain.value = 0.56;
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
      data[i] = (Math.random() * 2 - 1) * 0.65;
    }
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 600;
    noiseFilter.Q.value = 1.2;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.04;

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(mufflerFilter);
    noiseSource.start();
    this.noiseSource = noiseSource;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    this.applyExhaustProfileToGraph();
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
        this.engineGain.gain.setTargetAtTime(0.28, this.ctx.currentTime, 0.06);
      }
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

  public setProfileFromSetup(params: ResolvedSetupParams, exhaustId?: string): void {
    const cc = Math.round(params.displacementCc);
    const id = exhaustId ?? this.activeExhaustId;
    this.activeExhaustId = id;
    this.activeProfile = getExhaustSoundProfile(id);
    this.profileLabel = `${cc}ccm · ${this.activeProfile.label}`;
    this.applyExhaustProfileToGraph();
    this.emit();
  }

  public async playStartBurst(): Promise<void> {
    const ok = await this.enable();
    if (!ok || !this.ctx || !this.oscPrimary || !this.oscSub || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const peak = 0.36 * this.activeProfile.overallGain;
    this.engineGain.gain.cancelScheduledValues(now);
    this.oscPrimary.frequency.cancelScheduledValues(now);
    this.engineGain.gain.setValueAtTime(0.05, now);
    this.engineGain.gain.linearRampToValueAtTime(peak, now + 0.25);
    this.engineGain.gain.linearRampToValueAtTime(peak * 0.65, now + 0.68);

    this.oscPrimary.frequency.setValueAtTime(14, now);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(24, now + 0.14);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(84 + this.activeProfile.bodyQ * 6, now + 0.34);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(30, now + 0.72);
  }

  public async playRevBlip(): Promise<void> {
    const ok = await this.enable();
    if (!ok || !this.ctx || !this.oscPrimary || !this.oscSub || !this.oscPulse || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const prof = this.activeProfile;
    const peakHz = 110 + prof.ringBaseHz * 0.065;
    this.oscPrimary.frequency.cancelScheduledValues(now);
    this.oscSub.frequency.cancelScheduledValues(now);
    this.oscPulse.frequency.cancelScheduledValues(now);

    this.engineGain.gain.setTargetAtTime(Math.min(0.75, 0.44 * prof.overallGain), now, 0.03);
    this.engineGain.gain.setTargetAtTime(0.24 * prof.overallGain, now + 0.34, 0.12);

    this.oscPrimary.frequency.setValueAtTime(32, now);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(peakHz, now + 0.25);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(32, now + 0.72);

    this.oscSub.frequency.setValueAtTime(16, now);
    this.oscSub.frequency.exponentialRampToValueAtTime(peakHz * 0.5, now + 0.25);
    this.oscSub.frequency.exponentialRampToValueAtTime(16, now + 0.72);

    this.oscPulse.frequency.setValueAtTime(64, now);
    this.oscPulse.frequency.exponentialRampToValueAtTime(peakHz * prof.pulseRatio, now + 0.25);
    this.oscPulse.frequency.exponentialRampToValueAtTime(64, now + 0.72);
  }

  public playShiftCut(): void {
    if (!this.ctx || !this.engineGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.05, now, 0.01);
    this.engineGain.gain.setTargetAtTime(0.45 * this.activeProfile.overallGain, now + 0.085, 0.025);
  }

  public update(p: EngineSoundParams): void {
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

    // Distinct 2-stroke idle cadence per exhaust
    const isIdle = p.rpm < p.idleRpm + 750 && p.throttle < 0.08;
    const flutter = isIdle
      ? (Math.sin(now * 26) * 0.9 + Math.sin(now * 15) * 0.65) * prof.flutterAmp
      : 0;

    // Larger displacement drops pitch & deepens chesty punch
    const ccScale = Math.max(0.72, Math.min(1.14, 1.06 - (p.displacementCc - 49) * 0.0058));
    const rpmNorm = Math.max(0, Math.min(1, (p.rpm - p.idleRpm) / Math.max(1000, p.revLimitRpm - p.idleRpm)));

    this.oscPrimary.frequency.setTargetAtTime(f0 + flutter, now, 0.018);
    this.oscSub.frequency.setTargetAtTime((f0 + flutter) * 0.5, now, 0.018);
    this.oscPulse.frequency.setTargetAtTime((f0 + flutter) * prof.pulseRatio, now, 0.018);

    // Exhaust expansion chamber resonance frequencies unique to each pipe
    const pipeFreq = (prof.bodyBaseHz + rpmNorm * prof.bodySweepHz + p.throttle * 220) * ccScale;
    const ringFreq = (prof.ringBaseHz + rpmNorm * prof.ringSweepHz + p.load * 240) * ccScale;
    const cutoffFreq = (prof.mufflerCutoffHz + rpmNorm * prof.mufflerSweepHz + p.throttle * 420) * ccScale;

    this.bodyFilter.frequency.setTargetAtTime(pipeFreq, now, 0.028);
    this.bodyFilter.Q.setTargetAtTime(prof.bodyQ, now, 0.04);

    this.combFilter.frequency.setTargetAtTime(ringFreq, now, 0.028);
    this.combFilter.Q.setTargetAtTime(prof.ringQ, now, 0.04);
    this.combFilter.gain.setTargetAtTime(prof.ringGainDb * (0.45 + p.throttle * 0.55), now, 0.035);

    this.mufflerFilter.frequency.setTargetAtTime(Math.min(11000, cutoffFreq), now, 0.035);

    // Overrun exhaust pop/crackle pulse when lifting off high RPM
    const popBoost = throttleDrop && rpmNorm > 0.35 ? prof.overrunPop * 0.25 : 0;
    this.pulseGain.gain.setTargetAtTime(
      prof.pulseGain * (0.35 + rpmNorm * 0.65) + popBoost,
      now,
      0.025
    );

    // Exhaust air pressure puff & intake roar scaled per pipe
    this.noiseFilter.frequency.setTargetAtTime(
      prof.noiseBaseHz + rpmNorm * 1650 + p.throttle * 550,
      now,
      0.03
    );
    this.noiseGain.gain.setTargetAtTime(
      (0.03 + p.throttle * 0.14 + p.load * 0.05 + popBoost) * prof.noiseGainMult,
      now,
      0.025
    );

    // Loudness scaled authentically per pipe (OEM Touring quiet, 2Fast loud)
    const baseGain = (0.16 + p.throttle * 0.25 + rpmNorm * 0.16 + p.load * 0.07) * prof.overallGain;
    this.engineGain.gain.setTargetAtTime(Math.min(0.78, baseGain), now, 0.028);
  }

  public dispose(): void {
    try {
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
