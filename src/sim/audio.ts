/**
 * Procedural Web Audio Engine for Flight Simulator (Zero external audio files)
 */
export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windNoiseGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private muted = false;
  private initialized = false;
  private lastTcasBeepMs = 0;
  private lastStallBeepMs = 0;
  private lastGpwsMs = 0;
  private lastGpwsCode = '';

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.35;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Jet engine turbine core
      const engGain = ctx.createGain();
      engGain.gain.value = 0.04;
      engGain.connect(master);
      this.engineGain = engGain;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 72;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 260;
      osc1.connect(engFilter);
      engFilter.connect(engGain);
      osc1.start();
      this.engineOsc = osc1;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 148;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0.25;
      osc2.connect(whineGain);
      whineGain.connect(engGain);
      osc2.start();
      this.engineSubOsc = osc2;

      // Airflow / jet roar white noise buffer
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 0.7;
      this.windFilter = windFilter;

      const windGain = ctx.createGain();
      windGain.gain.value = 0.02;
      this.windNoiseGain = windGain;

      noise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      noise.start();

      this.initialized = true;
    } catch {
      // Headless or restricted audio context: stay silent gracefully
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateLoop(n1Pct: number, iasKt: number, paused: boolean, crashed: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.windNoiseGain || !this.windFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (paused || crashed) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.windNoiseGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const normN1 = Math.max(0, Math.min(1, (n1Pct - 20) / 82));
    this.engineOsc.frequency.setTargetAtTime(62 + normN1 * 115, now, 0.1);
    this.engineSubOsc.frequency.setTargetAtTime(160 + normN1 * 480, now, 0.1);
    this.engineGain.gain.setTargetAtTime(0.05 + normN1 * 0.16, now, 0.1);

    const normSpd = Math.max(0, Math.min(1, iasKt / 480));
    this.windFilter.frequency.setTargetAtTime(220 + normSpd * 900, now, 0.1);
    this.windNoiseGain.gain.setTargetAtTime(0.02 + normSpd * 0.14 + normN1 * 0.08, now, 0.1);
  }

  public playSwitchClick(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.035);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public playRadioBeep(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playTcasAlert(level: 'TA' | 'RA_CLIMB' | 'RA_DESCEND'): void {
    const nowMs = performance.now();
    const interval = level === 'TA' ? 2800 : 1200;
    if (nowMs - this.lastTcasBeepMs < interval) return;
    this.lastTcasBeepMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = level === 'TA' ? [740, 620] : level === 'RA_CLIMB' ? [880, 1175, 1480] : [1175, 880, 620];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.11);
      gain.gain.setValueAtTime(0.22, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.095);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.1);
    });
  }

  public playStallWarning(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastStallBeepMs < 650) return;
    this.lastStallBeepMs = nowMs;
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playCrashExplosion(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 1.4);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + 1.2);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.85, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playGpwsAlert(code: string, speech: string, severity: 'CALLOUT' | 'CAUTION' | 'WARNING'): void {
    const nowMs = performance.now();
    const minInterval = severity === 'CALLOUT' ? 650 : severity === 'WARNING' ? 1600 : 2200;
    if (code === this.lastGpwsCode && nowMs - this.lastGpwsMs < minInterval) return;
    if (severity !== 'CALLOUT' && nowMs - this.lastGpwsMs < 1100) return;
    this.lastGpwsMs = nowMs;
    this.lastGpwsCode = code;

    if (this.muted) return;

    // Synthesize classic GPWS "WHOOP WHOOP" rising frequency sweep for WARNING / CAUTION
    if (this.initialized && this.ctx && this.masterGain && (severity === 'WARNING' || severity === 'CAUTION')) {
      const now = this.ctx.currentTime;
      const bursts = severity === 'WARNING' ? 2 : 1;
      for (let b = 0; b < bursts; b++) {
        const start = now + b * 0.24;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(severity === 'WARNING' ? 420 : 600, start);
        osc.frequency.exponentialRampToValueAtTime(severity === 'WARNING' ? 1280 : 920, start + 0.19);
        gain.gain.setValueAtTime(0.24, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.21);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(start);
        osc.stop(start + 0.22);
      }
    }

    // Real voice GPWS callout via Web Speech API (if supported by browser)
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && speech) {
        if (severity === 'WARNING') {
          window.speechSynthesis.cancel();
        }
        const utter = new SpeechSynthesisUtterance(speech);
        utter.lang = 'en-US';
        utter.rate = severity === 'CALLOUT' ? 1.18 : 1.08;
        utter.pitch = severity === 'WARNING' ? 0.92 : 0.96;
        utter.volume = 0.85;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      // Headless or speech-unavailable environments stay safe
    }
  }

  private lastMarkerMs = 0;

  /**
   * Play authentic ILS Marker Beacon audio:
   * - OM (Outer Marker): 400 Hz continuous dashes (2/sec)
   * - MM (Middle Marker): 1300 Hz alternating dot-dash
   * - IM (Inner Marker): 3000 Hz rapid dots (6/sec)
   */
  public playMarkerBeacon(marker: 'OM' | 'MM' | 'IM'): void {
    const nowMs = performance.now();
    const interval = marker === 'OM' ? 520 : marker === 'MM' ? 480 : 280;
    if (nowMs - this.lastMarkerMs < interval) return;
    this.lastMarkerMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freq = marker === 'OM' ? 400 : marker === 'MM' ? 1300 : 3000;

    const beep = (startOffset: number, dur: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.18, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.01);
    };

    if (marker === 'OM') {
      beep(0, 0.32); // Long 400 Hz dash
    } else if (marker === 'MM') {
      beep(0, 0.11); // Dot
      beep(0.16, 0.25); // Dash
    } else {
      beep(0, 0.09); // Rapid dot 1
      beep(0.13, 0.09); // Rapid dot 2
    }
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.initialized = false;
  }
}
