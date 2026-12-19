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

/**
 * 100% Procedural Web Audio API 2-Stroke Engine Sound Synthesizer.
 * Zero external MP3/WAV files (zero 404s, instant load on Android Chrome / Galaxy S22).
 *
 * Strictly reports REAL AudioContext.state — never fakes an "active" badge
 * if the browser suspended or blocked playback.
 */
export class TwoStrokeSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscPulse: OscillatorNode | null = null;
  private pulseGain: GainNode | null = null;
  private combFilter: BiquadFilterNode | null = null;
  private bodyFilter: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private enabled = false;
  private volume = 0.65;
  private errorMessage: string | null = null;
  private profileLabel = '50ccm Serie';
  private lastRpm = 1700;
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

    // 2-stroke expansion chamber bandpass resonance filter
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.value = 260;
    bodyFilter.Q.value = 1.6;
    bodyFilter.connect(engineGain);
    this.bodyFilter = bodyFilter;

    // Exhaust metallic stinger ring
    const combFilter = ctx.createBiquadFilter();
    combFilter.type = 'peaking';
    combFilter.frequency.value = 820;
    combFilter.Q.value = 3.2;
    combFilter.gain.value = 6.5;
    combFilter.connect(bodyFilter);
    this.combFilter = combFilter;

    // Soft exhaust rasp waveshaper
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createDistortionCurve(24);
    shaper.oversample = '2x';
    shaper.connect(combFilter);
    this.shaper = shaper;

    // Primary sawtooth oscillator (2-stroke fires EVERY crankshaft revolution -> f = RPM/60!)
    const oscPrimary = ctx.createOscillator();
    oscPrimary.type = 'sawtooth';
    oscPrimary.frequency.value = 30;
    const primaryGain = ctx.createGain();
    primaryGain.gain.value = 0.55;
    oscPrimary.connect(primaryGain);
    primaryGain.connect(shaper);
    oscPrimary.start();
    this.oscPrimary = oscPrimary;

    // Sub-harmonic square for chesty displacement punch (especially 70-100cc)
    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = 15;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.36;
    oscSub.connect(subGain);
    subGain.connect(shaper);
    oscSub.start();
    this.oscSub = oscSub;

    // 2-stroke characteristic "ring-ding" upper harmonic pulse
    const oscPulse = ctx.createOscillator();
    oscPulse.type = 'square';
    oscPulse.frequency.value = 60;
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0.14;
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
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 600;
    noiseFilter.Q.value = 1.1;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.04;

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(engineGain);
    noiseSource.start();
    this.noiseSource = noiseSource;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;
  }

  /**
   * Must be invoked directly from a user gesture (click / tap / keydown)
   * so Android Chrome & Safari unlock the AudioContext immediately.
   */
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

  public setProfileFromSetup(params: ResolvedSetupParams): void {
    const cc = Math.round(params.displacementCc);
    const tone =
      params.exhaustResonance > 0.78
        ? 'Racing-Reso'
        : params.exhaustResonance > 0.4
          ? 'Sport-Reso'
          : 'Touring';
    this.profileLabel = `${cc}ccm ${tone}`;
    this.emit();
  }

  /** Plays a short authentic kickstarter / electric starter crank + flare */
  public async playStartBurst(): Promise<void> {
    const ok = await this.enable();
    if (!ok || !this.ctx || !this.oscPrimary || !this.oscSub || !this.engineGain) return;
    const now = this.ctx.currentTime;
    this.engineGain.gain.cancelScheduledValues(now);
    this.oscPrimary.frequency.cancelScheduledValues(now);
    this.engineGain.gain.setValueAtTime(0.05, now);
    this.engineGain.gain.linearRampToValueAtTime(0.42, now + 0.25);
    this.engineGain.gain.linearRampToValueAtTime(0.28, now + 0.65);

    this.oscPrimary.frequency.setValueAtTime(14, now);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(24, now + 0.14);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(78, now + 0.34);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(30, now + 0.72);
  }

  /** Plays a quick throttle blip test */
  public async playRevBlip(): Promise<void> {
    const ok = await this.enable();
    if (!ok || !this.ctx || !this.oscPrimary || !this.oscSub || !this.oscPulse || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const peakHz = 120 + (this.lastRpm > 0 ? 55 : 0);
    this.oscPrimary.frequency.cancelScheduledValues(now);
    this.oscSub.frequency.cancelScheduledValues(now);
    this.oscPulse.frequency.cancelScheduledValues(now);

    this.engineGain.gain.setTargetAtTime(0.48, now, 0.03);
    this.engineGain.gain.setTargetAtTime(0.26, now + 0.32, 0.12);

    this.oscPrimary.frequency.setValueAtTime(32, now);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(peakHz, now + 0.26);
    this.oscPrimary.frequency.exponentialRampToValueAtTime(32, now + 0.72);

    this.oscSub.frequency.setValueAtTime(16, now);
    this.oscSub.frequency.exponentialRampToValueAtTime(peakHz * 0.5, now + 0.26);
    this.oscSub.frequency.exponentialRampToValueAtTime(16, now + 0.72);

    this.oscPulse.frequency.setValueAtTime(64, now);
    this.oscPulse.frequency.exponentialRampToValueAtTime(peakHz * 2.0, now + 0.26);
    this.oscPulse.frequency.exponentialRampToValueAtTime(64, now + 0.72);
  }

  /** Plays crisp ignition-cut pop during manual gear shifts */
  public playShiftCut(): void {
    if (!this.ctx || !this.engineGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.06, now, 0.01);
    this.engineGain.gain.setTargetAtTime(0.44, now + 0.085, 0.025);
  }

  /** Continuous real-time audio update driven directly by the physics engine */
  public update(p: EngineSoundParams): void {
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
      !this.noiseFilter ||
      !this.noiseGain ||
      !this.engineGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    // Fundamental 2-stroke firing frequency: 1 firing per revolution
    const f0 = Math.max(18, p.rpm / 60);

    // Subtle organic 2-stroke idle irregularity (ring-ding flutter)
    const isIdle = p.rpm < p.idleRpm + 700 && p.throttle < 0.08;
    const flutter = isIdle ? Math.sin(now * 28) * 1.4 + Math.sin(now * 17) * 0.9 : 0;

    // Bigger displacement sounds deeper/fuller; racing pipes scream sharper/brighter
    const ccScale = Math.max(0.76, Math.min(1.12, 1.08 - (p.displacementCc - 49) * 0.0055));
    const reso = p.exhaustResonance;
    const timbre = p.soundTimbre;

    this.oscPrimary.frequency.setTargetAtTime(f0 + flutter, now, 0.02);
    this.oscSub.frequency.setTargetAtTime((f0 + flutter) * 0.5, now, 0.02);
    this.oscPulse.frequency.setTargetAtTime((f0 + flutter) * (1.98 + reso * 0.06), now, 0.02);

    // Open expansion chamber "on the pipe" brilliance rises sharply with RPM & throttle
    const rpmNorm = Math.max(0, Math.min(1, (p.rpm - p.idleRpm) / Math.max(1000, p.revLimitRpm - p.idleRpm)));
    const pipeFreq = (220 + rpmNorm * 1150 + p.throttle * 260) * ccScale;
    const ringFreq = (650 + rpmNorm * 1950 + reso * 650) * ccScale;

    this.bodyFilter.frequency.setTargetAtTime(pipeFreq, now, 0.03);
    this.bodyFilter.Q.setTargetAtTime(1.1 + reso * 2.1, now, 0.04);

    this.combFilter.frequency.setTargetAtTime(ringFreq, now, 0.03);
    this.combFilter.gain.setTargetAtTime(3.5 + reso * 9.5 * (0.4 + p.throttle * 0.6), now, 0.04);

    // Pulse harmonic volume increases with racing setups & load
    this.pulseGain.gain.setTargetAtTime(0.08 + timbre * 0.16 * (0.35 + rpmNorm * 0.65), now, 0.03);

    // Exhaust air puff & intake roar
    this.noiseFilter.frequency.setTargetAtTime(380 + rpmNorm * 1650 + p.throttle * 600, now, 0.03);
    this.noiseGain.gain.setTargetAtTime(0.035 + p.throttle * 0.16 * (0.5 + timbre * 0.5) + p.load * 0.06, now, 0.03);

    // Overall dynamic engine loudness
    const gainTarget = 0.18 + p.throttle * 0.28 + rpmNorm * 0.16 + p.load * 0.08;
    this.engineGain.gain.setTargetAtTime(Math.min(0.68, gainTarget), now, 0.03);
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
