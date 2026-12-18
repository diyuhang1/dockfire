import type { WeaponId } from './types';
import { clamp } from './math';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;

      this.ctx = new AudioCtor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.64;

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;
      this.master.connect(compressor);
      compressor.connect(this.ctx.destination);

      const length = Math.floor(this.ctx.sampleRate * 1.0);
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.64, this.ctx.currentTime, 0.018);
    }
    return this.muted;
  }

  private connectOutput(node: AudioNode, pan: number): void {
    if (!this.ctx || !this.master) return;
    const clampedPan = clamp(pan, -1, 1);
    if (Math.abs(clampedPan) > 0.01) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clampedPan;
      node.connect(panner);
      panner.connect(this.master);
    } else {
      node.connect(this.master);
    }
  }

  private playNoise(options: {
    duration: number;
    gain: number;
    filterType: BiquadFilterType;
    freqStart: number;
    freqEnd?: number;
    q?: number;
    pan?: number;
    when?: number;
    rate?: number;
  }): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + (options.when ?? 0);
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = options.rate ?? 1;

    const filter = this.ctx.createBiquadFilter();
    filter.type = options.filterType;
    filter.Q.value = options.q ?? 0.9;
    filter.frequency.setValueAtTime(Math.max(30, options.freqStart), now);
    if (options.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, options.freqEnd), now + options.duration);
    }

    const gain = this.ctx.createGain();
    const peak = Math.max(0.0002, options.gain);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

    source.connect(filter);
    filter.connect(gain);
    this.connectOutput(gain, options.pan ?? 0);
    source.start(now, Math.random() * 0.35);
    source.stop(now + options.duration + 0.03);
  }

  private playTone(options: {
    type: OscillatorType;
    freqStart: number;
    freqEnd: number;
    duration: number;
    gain: number;
    pan?: number;
    when?: number;
  }): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime + (options.when ?? 0);
    const osc = this.ctx.createOscillator();
    osc.type = options.type;
    osc.frequency.setValueAtTime(Math.max(20, options.freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.freqEnd), now + options.duration);

    const gain = this.ctx.createGain();
    const peak = Math.max(0.0002, options.gain);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

    osc.connect(gain);
    this.connectOutput(gain, options.pan ?? 0);
    osc.start(now);
    osc.stop(now + options.duration + 0.03);
  }

  playShot(weaponId: WeaponId, volume = 1, pan = 0): void {
    if (!this.ctx) return;
    if (weaponId === 'rifle') {
      this.playNoise({
        duration: 0.16,
        gain: 0.48 * volume,
        filterType: 'bandpass',
        freqStart: 1500,
        freqEnd: 420,
        q: 0.6,
        pan,
      });
      this.playNoise({
        duration: 0.055,
        gain: 0.21 * volume,
        filterType: 'highpass',
        freqStart: 2800,
        q: 0.5,
        pan,
      });
      this.playTone({
        type: 'sine',
        freqStart: 138,
        freqEnd: 48,
        duration: 0.15,
        gain: 0.34 * volume,
        pan,
      });
    } else if (weaponId === 'smg') {
      this.playNoise({
        duration: 0.085,
        gain: 0.34 * volume,
        filterType: 'bandpass',
        freqStart: 2200,
        freqEnd: 700,
        q: 0.7,
        pan,
      });
      this.playNoise({
        duration: 0.035,
        gain: 0.16 * volume,
        filterType: 'highpass',
        freqStart: 3600,
        q: 0.5,
        pan,
      });
      this.playTone({
        type: 'triangle',
        freqStart: 265,
        freqEnd: 110,
        duration: 0.075,
        gain: 0.16 * volume,
        pan,
      });
    } else {
      this.playNoise({
        duration: 0.1,
        gain: 0.32 * volume,
        filterType: 'bandpass',
        freqStart: 2300,
        freqEnd: 900,
        q: 0.8,
        pan,
      });
      this.playNoise({
        duration: 0.04,
        gain: 0.16 * volume,
        filterType: 'highpass',
        freqStart: 3400,
        q: 0.5,
        pan,
      });
      this.playTone({
        type: 'triangle',
        freqStart: 235,
        freqEnd: 82,
        duration: 0.1,
        gain: 0.22 * volume,
        pan,
      });
    }
  }

  playWorldShot(weaponId: WeaponId, distance: number, pan: number): void {
    const attenuation = clamp(1 / (1 + distance * 0.065), 0.08, 1);
    this.playShot(weaponId, attenuation * 0.82, pan);
  }

  playHit(headshot: boolean, kill: boolean): void {
    this.playTone({
      type: 'square',
      freqStart: headshot ? 1280 : 880,
      freqEnd: headshot ? 1760 : 1180,
      duration: 0.045,
      gain: headshot ? 0.14 : 0.1,
    });
    this.playNoise({
      duration: 0.028,
      gain: 0.07,
      filterType: 'highpass',
      freqStart: 2200,
    });
    if (kill) {
      this.playTone({
        type: 'sine',
        freqStart: 320,
        freqEnd: 150,
        duration: 0.09,
        gain: 0.11,
        when: 0.03,
      });
    }
  }

  playHurt(): void {
    this.playNoise({
      duration: 0.13,
      gain: 0.22,
      filterType: 'lowpass',
      freqStart: 520,
      freqEnd: 180,
    });
    this.playTone({ type: 'sine', freqStart: 112, freqEnd: 62, duration: 0.16, gain: 0.17 });
  }

  playReload(reloadTime: number): void {
    const click = (when: number, freq: number): void => {
      this.playNoise({
        duration: 0.035,
        gain: 0.12,
        filterType: 'bandpass',
        freqStart: freq,
        q: 3,
        when,
      });
      this.playTone({
        type: 'square',
        freqStart: freq * 0.42,
        freqEnd: freq * 0.3,
        duration: 0.025,
        gain: 0.035,
        when,
      });
    };
    click(0.08, 2200);
    click(reloadTime * 0.46, 1500);
    click(Math.max(0.14, reloadTime - 0.16), 2600);
    this.playNoise({
      duration: 0.12,
      gain: 0.055,
      filterType: 'bandpass',
      freqStart: 900,
      freqEnd: 1700,
      q: 1.5,
      when: reloadTime * 0.3,
    });
  }

  playDryFire(): void {
    this.playNoise({ duration: 0.025, gain: 0.08, filterType: 'bandpass', freqStart: 1700, q: 2.5 });
    this.playTone({ type: 'square', freqStart: 520, freqEnd: 380, duration: 0.018, gain: 0.035 });
  }

  playFootstep(speedRatio: number, crouched: boolean, walking: boolean, pan = 0, gainScale = 1): void {
    const base = crouched ? 0.025 : walking ? 0.05 : 0.09;
    const gain = base * clamp(0.45 + speedRatio, 0.4, 1.2) * gainScale;
    this.playNoise({
      duration: crouched ? 0.045 : 0.065,
      gain,
      filterType: 'lowpass',
      freqStart: 420 + Math.random() * 160,
      freqEnd: 160,
      q: 0.8,
      pan,
      rate: 0.8 + Math.random() * 0.35,
    });
  }

  playJump(): void {
    this.playNoise({ duration: 0.07, gain: 0.06, filterType: 'lowpass', freqStart: 380, freqEnd: 180 });
  }

  playLand(speed: number): void {
    const volume = clamp(speed / 10, 0.15, 0.8);
    this.playNoise({
      duration: 0.1,
      gain: 0.13 * volume,
      filterType: 'lowpass',
      freqStart: 260,
      freqEnd: 90,
    });
  }

  playRespawn(): void {
    this.playTone({ type: 'sine', freqStart: 420, freqEnd: 620, duration: 0.12, gain: 0.065 });
    this.playTone({ type: 'sine', freqStart: 620, freqEnd: 840, duration: 0.16, gain: 0.055, when: 0.1 });
  }

  playKill(): void {
    this.playTone({ type: 'sine', freqStart: 980, freqEnd: 1320, duration: 0.065, gain: 0.075, when: 0.02 });
  }

  playBombPlanted(): void {
    this.playTone({ type: 'square', freqStart: 520, freqEnd: 760, duration: 0.075, gain: 0.09 });
    this.playTone({ type: 'square', freqStart: 760, freqEnd: 1040, duration: 0.12, gain: 0.08, when: 0.09 });
  }

  playBombBeep(urgency = 0, volume = 1, pan = 0): void {
    const freq = 880 + urgency * 280;
    this.playTone({
      type: 'square',
      freqStart: freq,
      freqEnd: freq * 0.92,
      duration: 0.055,
      gain: 0.11 * volume,
      pan,
    });
    if (urgency > 0.78) {
      this.playTone({
        type: 'square',
        freqStart: freq * 1.08,
        freqEnd: freq,
        duration: 0.045,
        gain: 0.08 * volume,
        pan,
        when: 0.08,
      });
    }
  }

  playBombDefused(): void {
    this.playTone({ type: 'sine', freqStart: 620, freqEnd: 840, duration: 0.1, gain: 0.1 });
    this.playTone({ type: 'sine', freqStart: 840, freqEnd: 1120, duration: 0.16, gain: 0.09, when: 0.11 });
  }

  playBombExplode(): void {
    this.playNoise({
      duration: 1.05,
      gain: 0.82,
      filterType: 'lowpass',
      freqStart: 220,
      freqEnd: 42,
      q: 0.7,
    });
    this.playNoise({
      duration: 0.4,
      gain: 0.34,
      filterType: 'highpass',
      freqStart: 1500,
      freqEnd: 220,
      q: 0.5,
    });
    this.playTone({ type: 'sine', freqStart: 92, freqEnd: 24, duration: 0.95, gain: 0.62 });
  }

  playRoundStart(): void {
    this.playTone({ type: 'triangle', freqStart: 420, freqEnd: 620, duration: 0.1, gain: 0.075 });
    this.playTone({ type: 'triangle', freqStart: 620, freqEnd: 900, duration: 0.14, gain: 0.065, when: 0.11 });
  }

  playRoundResult(playerWon: boolean): void {
    if (playerWon) {
      this.playTone({ type: 'sine', freqStart: 440, freqEnd: 660, duration: 0.12, gain: 0.085 });
      this.playTone({ type: 'sine', freqStart: 660, freqEnd: 990, duration: 0.2, gain: 0.075, when: 0.13 });
    } else {
      this.playTone({ type: 'sine', freqStart: 380, freqEnd: 260, duration: 0.14, gain: 0.075 });
      this.playTone({ type: 'sine', freqStart: 260, freqEnd: 170, duration: 0.22, gain: 0.065, when: 0.14 });
    }
  }

  playBuy(): void {
    this.playTone({ type: 'triangle', freqStart: 620, freqEnd: 820, duration: 0.055, gain: 0.06 });
    this.playTone({ type: 'triangle', freqStart: 820, freqEnd: 1080, duration: 0.075, gain: 0.05, when: 0.06 });
  }

  playDenied(): void {
    this.playTone({ type: 'square', freqStart: 190, freqEnd: 140, duration: 0.11, gain: 0.055 });
  }

  playUiClick(): void {
    this.playTone({ type: 'triangle', freqStart: 520, freqEnd: 720, duration: 0.045, gain: 0.05 });
  }
}
