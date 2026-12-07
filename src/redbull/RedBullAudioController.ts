/**
 * Procedural Web Audio API controller for Red Bull Energy Awakening.
 * Starts only after an explicit user gesture (Start AR button),
 * supports mute/unmute, and fades smoothly when tracking is lost.
 */
export class RedBullAudioController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private trackingGain: GainNode | null = null;

  private idleOsc1: OscillatorNode | null = null;
  private idleOsc2: OscillatorNode | null = null;
  private idleGain: GainNode | null = null;

  private muted = false;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.35;

    this.trackingGain = this.ctx.createGain();
    this.trackingGain.gain.value = 1.0;

    this.trackingGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this.unlocked = true;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setTrackingPresence(presence: number): void {
    if (!this.ctx || !this.trackingGain) return;
    const clamped = Math.max(0, Math.min(1, presence));
    this.trackingGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.12);
  }

  /** Phase 01: Subtle electronic scanning sound */
  public playTargetDetected(): void {
    if (!this.ctx || !this.trackingGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.35);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(gain);
    gain.connect(this.trackingGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  /** Phase 02: Rising electronic energy sweep */
  public playAwakening(): void {
    if (!this.ctx || !this.trackingGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 1.15);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 1.15);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.trackingGain);
    osc.start(now);
    osc.stop(now + 1.3);
  }

  /** Phase 02 Peak: Cinematic energy burst impact */
  public playBurstImpact(): void {
    if (!this.ctx || !this.trackingGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.55);

    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

    sub.connect(subGain);
    subGain.connect(this.trackingGain);
    sub.start(now);
    sub.stop(now + 0.7);
  }

  /** Phase 04 & Idle: Short electrical discharge */
  public playLightningDischarge(): void {
    if (!this.ctx || !this.trackingGain || this.muted) return;
    const now = this.ctx.currentTime;
    const duration = 0.14;

    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(2600 + Math.random() * 1200, now);
    bandpass.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.trackingGain);
    noise.start(now);
  }

  /** Phase 03-06: Low-volume ambient energy hum */
  public startIdleAmbience(): void {
    if (!this.ctx || !this.trackingGain || this.idleOsc1) return;
    const now = this.ctx.currentTime;

    this.idleOsc1 = this.ctx.createOscillator();
    this.idleOsc2 = this.ctx.createOscillator();
    this.idleGain = this.ctx.createGain();

    this.idleOsc1.type = 'sine';
    this.idleOsc1.frequency.setValueAtTime(65.4, now);
    this.idleOsc2.type = 'triangle';
    this.idleOsc2.frequency.setValueAtTime(130.8, now);

    this.idleGain.gain.setValueAtTime(0.001, now);
    this.idleGain.gain.linearRampToValueAtTime(0.055, now + 0.8);

    this.idleOsc1.connect(this.idleGain);
    this.idleOsc2.connect(this.idleGain);
    this.idleGain.connect(this.trackingGain);

    this.idleOsc1.start(now);
    this.idleOsc2.start(now);
  }

  public stopIdleAmbience(): void {
    if (!this.ctx) return;
    try {
      this.idleOsc1?.stop();
      this.idleOsc2?.stop();
      this.idleOsc1?.disconnect();
      this.idleOsc2?.disconnect();
      this.idleGain?.disconnect();
    } catch {
      // Ignore if already stopped
    }
    this.idleOsc1 = null;
    this.idleOsc2 = null;
    this.idleGain = null;
  }

  public dispose(): void {
    this.stopIdleAmbience();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
