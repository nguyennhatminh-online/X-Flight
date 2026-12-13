import { AircraftSpec } from '../data/aircraft';
import {
  AudioPerspective,
  getAcousticEnvironmentMix,
  getAircraftSoundProfile,
} from './aircraftSoundProfile';

/**
 * Hybrid Web Audio + Internet-Fetched GPWS Voice Engine
 * - Synthesizes distinct per-aircraft engine acoustics & decibel loudness (C172 piston .. SR-71 Mach 3 turbojet)
 * - Synthesizes authentic landing touchdown sounds (multi-bogie tire screech, gear oleo thud, runway rollout rumble & thrust reverser)
 * - Fetches real GPWS voice callout MP3s from the internet via /api/gpws-audio/:code
 *   with Web Audio buffer caching and graceful Web Speech fallback
 */
export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fuselageFilter: BiquadFilterNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private harmonicGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private windNoiseGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rolloutNoiseGain: GainNode | null = null;
  private rolloutFilter: BiquadFilterNode | null = null;
  private afterburnerGain: GainNode | null = null;
  private avionicsOsc: OscillatorNode | null = null;
  private avionicsSubOsc: OscillatorNode | null = null;
  private avionicsGain: GainNode | null = null;
  private cabinAirGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private currentProfileId = '';
  private currentPerspective: AudioPerspective = 'cockpit';
  private muted = false;
  private initialized = false;
  private lastTcasBeepMs = 0;
  private lastStallBeepMs = 0;
  private lastGpwsMs = 0;
  private lastGpwsCode = '';
  private lastMarkerMs = 0;
  private lastTouchdownMs = 0;
  private lastSonicBoomMs = 0;
  private lastRwrMs = 0;
  private lastPressAlarmMs = 0;

  private gpwsBuffers = new Map<string, AudioBuffer | null>();
  private gpwsPending = new Set<string>();

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.38;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Fuselage / Canopy acoustic insulation bus (muffles exterior sound inside cockpit/cabin, opens wide outside)
      const fuselageFilter = ctx.createBiquadFilter();
      fuselageFilter.type = 'lowpass';
      fuselageFilter.frequency.value = 840;
      fuselageFilter.Q.value = 0.65;
      fuselageFilter.connect(master);
      this.fuselageFilter = fuselageFilter;

      // Engine core oscillators (dynamically shaped per aircraft acoustic profile, routed via fuselage bus)
      const engGain = ctx.createGain();
      engGain.gain.value = 0.04;
      engGain.connect(fuselageFilter);
      this.engineGain = engGain;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 72;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 280;
      osc1.connect(engFilter);
      engFilter.connect(engGain);
      osc1.start();
      this.engineOsc = osc1;
      this.engineFilter = engFilter;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 148;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0.35;
      osc2.connect(whineGain);
      whineGain.connect(engGain);
      osc2.start();
      this.engineSubOsc = osc2;
      this.harmonicGain = whineGain;

      // Shared white noise buffer for airflow, runway rollout rumble, afterburner crackle, cabin ECS & tire screech
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuffer;

      // Layer A: Airflow & jet exhaust rush (routed via fuselage bus)
      const windNoise = ctx.createBufferSource();
      windNoise.buffer = noiseBuffer;
      windNoise.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 0.7;
      this.windFilter = windFilter;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.02;
      this.windNoiseGain = windGain;
      windNoise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(fuselageFilter);
      windNoise.start();

      // Layer B: Runway wheel rollout rumble (direct to master so structural vibration carries into cockpit floor)
      const rollNoise = ctx.createBufferSource();
      rollNoise.buffer = noiseBuffer;
      rollNoise.loop = true;
      const rollFilter = ctx.createBiquadFilter();
      rollFilter.type = 'lowpass';
      rollFilter.frequency.value = 160;
      this.rolloutFilter = rollFilter;
      const rollGain = ctx.createGain();
      rollGain.gain.value = 0;
      this.rolloutNoiseGain = rollGain;
      rollNoise.connect(rollFilter);
      rollFilter.connect(rollGain);
      rollGain.connect(master);
      rollNoise.start();

      // Layer C: Supersonic / Military Afterburner & Thrust Reverser roar (routed via fuselage bus)
      const abNoise = ctx.createBufferSource();
      abNoise.buffer = noiseBuffer;
      abNoise.loop = true;
      const abFilter = ctx.createBiquadFilter();
      abFilter.type = 'bandpass';
      abFilter.frequency.value = 520;
      abFilter.Q.value = 0.45;
      const abGain = ctx.createGain();
      abGain.gain.value = 0;
      this.afterburnerGain = abGain;
      abNoise.connect(abFilter);
      abFilter.connect(abGain);
      abGain.connect(fuselageFilter);
      abNoise.start();

      // Layer D (Interior Flight Deck Only): 400 Hz Avionics Cooling Fan & Gyro Bus Hum
      const avGain = ctx.createGain();
      avGain.gain.value = 0;
      avGain.connect(master);
      this.avionicsGain = avGain;

      const avOsc = ctx.createOscillator();
      avOsc.type = 'sine';
      avOsc.frequency.value = 398;
      avOsc.connect(avGain);
      avOsc.start();
      this.avionicsOsc = avOsc;

      const avSub = ctx.createOscillator();
      avSub.type = 'triangle';
      avSub.frequency.value = 199;
      const avSubGain = ctx.createGain();
      avSubGain.gain.value = 0.35;
      avSub.connect(avSubGain);
      avSubGain.connect(avGain);
      avSub.start();
      this.avionicsSubOsc = avSub;

      // Layer E (Interior Cockpit & Passenger Cabin Only): Pressurized ECS / Air Conditioning Pack Airflow
      const cabAir = ctx.createBufferSource();
      cabAir.buffer = noiseBuffer;
      cabAir.loop = true;
      const cabAirFilter = ctx.createBiquadFilter();
      cabAirFilter.type = 'bandpass';
      cabAirFilter.frequency.value = 920;
      cabAirFilter.Q.value = 0.85;
      const cabAirGain = ctx.createGain();
      cabAirGain.gain.value = 0;
      this.cabinAirGain = cabAirGain;
      cabAir.connect(cabAirFilter);
      cabAirFilter.connect(cabAirGain);
      cabAirGain.connect(master);
      cabAir.start();

      this.initialized = true;

      // Warm-fetch the most critical online GPWS voice clips asynchronously
      this.prefetchGpwsCodes(['PULL_UP', 'TERRAIN', 'SINK_RATE', 'RETARD', 'ALT_500', 'ALT_100', 'ALT_50', 'ALT_20']);
    } catch {
      // Headless or restricted audio context: stay silent gracefully
    }
  }

  private prefetchGpwsCodes(codes: string[]): void {
    for (const code of codes) {
      void this.fetchGpwsBuffer(code);
    }
  }

  private async fetchGpwsBuffer(code: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    if (this.gpwsBuffers.has(code)) return this.gpwsBuffers.get(code) ?? null;
    if (this.gpwsPending.has(code)) return null;

    this.gpwsPending.add(code);
    try {
      const res = await fetch(`/api/gpws-audio/${encodeURIComponent(code)}`);
      if (!res.ok || res.status === 204) {
        this.gpwsBuffers.set(code, null);
        return null;
      }
      const arr = await res.arrayBuffer();
      if (arr.byteLength < 128 || !this.ctx) {
        this.gpwsBuffers.set(code, null);
        return null;
      }
      const decoded = await this.ctx.decodeAudioData(arr.slice(0));
      this.gpwsBuffers.set(code, decoded);
      return decoded;
    } catch {
      this.gpwsBuffers.set(code, null);
      return null;
    } finally {
      this.gpwsPending.delete(code);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.38, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateLoop(
    n1Pct: number,
    iasKt: number,
    paused: boolean,
    crashed: boolean,
    aircraft?: AircraftSpec,
    onGround = false,
    groundSpeedKt = 0,
    reverserActive = false,
    perspective: AudioPerspective = 'cockpit',
    electricalPowerOn = true,
    packsOn = true,
  ): void {
    this.currentPerspective = perspective;
    if (
      !this.initialized ||
      !this.ctx ||
      !this.fuselageFilter ||
      !this.engineOsc ||
      !this.engineSubOsc ||
      !this.engineFilter ||
      !this.harmonicGain ||
      !this.engineGain ||
      !this.windNoiseGain ||
      !this.windFilter ||
      !this.rolloutNoiseGain ||
      !this.rolloutFilter ||
      !this.afterburnerGain ||
      !this.avionicsGain ||
      !this.cabinAirGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    if (paused || crashed) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.windNoiseGain.gain.setTargetAtTime(0, now, 0.08);
      this.rolloutNoiseGain.gain.setTargetAtTime(0, now, 0.08);
      this.afterburnerGain.gain.setTargetAtTime(0, now, 0.08);
      this.avionicsGain.gain.setTargetAtTime(0, now, 0.08);
      this.cabinAirGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const mix = getAcousticEnvironmentMix(perspective);
    const profile = aircraft ? getAircraftSoundProfile(aircraft) : null;
    if (profile && this.currentProfileId !== profile.aircraftId) {
      this.currentProfileId = profile.aircraftId;
      this.engineOsc.type = profile.primaryWave;
      this.engineSubOsc.type = profile.harmonicWave;
    }

    // Smoothly morph fuselage acoustic insulation low-pass filter between interior and exterior views
    this.fuselageFilter.frequency.setTargetAtTime(mix.fuselageLowpassHz, now, 0.07);

    const harmonicBaseMix = profile?.harmonicMix ?? 0.35;
    this.harmonicGain.gain.setTargetAtTime(harmonicBaseMix * mix.harmonicWhineMult, now, 0.07);

    const enginesOff = n1Pct < 4;
    const normN1 = enginesOff ? 0 : Math.max(0, Math.min(1, (n1Pct - 18) / 84));
    const gainScale = profile?.noiseGainScale ?? 1.0;
    const baseLo = profile?.baseFreqHz[0] ?? 62;
    const baseHi = profile?.baseFreqHz[1] ?? 168;
    const harmLo = profile?.harmonicFreqHz[0] ?? 180;
    const harmHi = profile?.harmonicFreqHz[1] ?? 640;
    const coreCut = profile?.coreFilterHz ?? 310;

    this.engineOsc.frequency.setTargetAtTime(baseLo + normN1 * (baseHi - baseLo), now, 0.09);
    this.engineSubOsc.frequency.setTargetAtTime(harmLo + normN1 * (harmHi - harmLo), now, 0.09);
    this.engineFilter.frequency.setTargetAtTime(
      coreCut * (0.72 + normN1 * 0.85) * (mix.isInterior ? 0.72 : 1.35),
      now,
      0.09,
    );
    this.engineGain.gain.setTargetAtTime(
      enginesOff ? 0 : (0.045 + normN1 * 0.165) * gainScale * mix.engineGainMult,
      now,
      0.09,
    );

    const normSpd = Math.max(0, Math.min(1.3, iasKt / 460));
    this.windFilter.frequency.setTargetAtTime(mix.windCenterHz * (0.65 + normSpd * 0.85), now, 0.1);
    this.windNoiseGain.gain.setTargetAtTime(
      (enginesOff && iasKt < 10 ? 0.004 : (0.018 + normSpd * 0.13 + normN1 * 0.075) * gainScale) *
        mix.windGainMult,
      now,
      0.1,
    );

    // Runway rollout tire/suspension rumble when moving on ground
    if (onGround && groundSpeedKt > 5) {
      const rollNorm = Math.min(1, groundSpeedKt / 145);
      const rollGainScale = profile?.rolloutRumbleGain ?? 0.85;
      this.rolloutFilter.frequency.setTargetAtTime((mix.isInterior ? 78 : 115) + rollNorm * 165, now, 0.08);
      this.rolloutNoiseGain.gain.setTargetAtTime(rollNorm * 0.24 * rollGainScale * mix.rolloutMult, now, 0.08);
    } else {
      this.rolloutNoiseGain.gain.setTargetAtTime(0, now, 0.1);
    }

    // Afterburner roar (military/supersonic >82% N1) OR Thrust Reverser surge (landing rollout)
    let roarGain = 0;
    if (profile && profile.afterburnerRoar > 0 && normN1 > 0.78) {
      roarGain = ((normN1 - 0.78) / 0.22) * 0.34 * profile.afterburnerRoar * gainScale;
    } else if (onGround && reverserActive && groundSpeedKt > 35 && profile?.hasThrustReverser) {
      const revNorm = Math.min(1, (groundSpeedKt - 35) / 115);
      roarGain = revNorm * 0.28 * profile.reverserGain;
    }
    this.afterburnerGain.gain.setTargetAtTime(roarGain * mix.afterburnerMult, now, 0.08);

    // Interior-only soundscape layers: 400Hz cockpit avionics cooling fan + pressurized cabin ECS airflow
    this.avionicsGain.gain.setTargetAtTime(electricalPowerOn ? mix.avionicsFanGain : 0, now, 0.12);
    this.cabinAirGain.gain.setTargetAtTime(
      electricalPowerOn && packsOn ? mix.cabinAirflowGain : 0,
      now,
      0.12,
    );
  }

  /**
   * Synthesize realistic per-aircraft landing touchdown audio:
   * - Tire rubber screech chirps (1 chirp for light prop/fighter, 2 for narrow-body, 3 multi-bogie chirps for wide-body/superjumbo)
   * - Heavy landing-gear oleo strut compression thud scaled by aircraft weight & sink rate
   * - Spoiler / reverse-thrust initial burst on heavy jet touchdown
   */
  public playTouchdownSound(aircraft: AircraftSpec, sinkFpm: number, groundSpeedKt: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastTouchdownMs < 900) return;
    this.lastTouchdownMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const profile = getAircraftSoundProfile(aircraft);
    const mix = getAcousticEnvironmentMix(this.currentPerspective);
    const impactSeverity = Math.max(0.45, Math.min(1.65, Math.abs(sinkFpm) / 280));
    const speedScale = Math.max(0.55, Math.min(1.35, groundSpeedKt / 130));

    // 1. Multi-Bogie Tire Screech Chirp(s) — sharp outdoors, muffled through cabin walls indoors
    for (let b = 0; b < profile.bogieChirps; b++) {
      const offset = b * (profile.bogieChirps === 3 ? 0.095 : 0.08);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = mix.isInterior ? 3.2 : 5.5;
      const freqScale = mix.isInterior ? 0.62 : 1.0;
      const startHz = profile.tireChirpHz[0] * (1 - b * 0.06) * freqScale;
      const endHz = profile.tireChirpHz[1] * (1 - b * 0.05) * freqScale;
      bp.frequency.setValueAtTime(startHz, now + offset);
      bp.frequency.exponentialRampToValueAtTime(endHz, now + offset + 0.16);

      const g = this.ctx.createGain();
      const peak = Math.min(
        0.65,
        0.26 * profile.tireChirpGain * impactSeverity * speedScale * (1 - b * 0.15) * mix.touchdownTireMult,
      );
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(peak, now + offset + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.2);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now + offset);
      src.stop(now + offset + 0.22);
    }

    // 2. Landing Gear Oleo Strut Compression Thud (stronger structural thump inside cockpit/cabin)
    const thudOsc = this.ctx.createOscillator();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(profile.gearThudHz * 1.35, now);
    thudOsc.frequency.exponentialRampToValueAtTime(Math.max(26, profile.gearThudHz * 0.45), now + 0.24);

    const thudGain = this.ctx.createGain();
    const thudPeak = Math.min(0.95, 0.42 * profile.gearThudGain * impactSeverity * mix.touchdownThudMult);
    thudGain.gain.setValueAtTime(thudPeak, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.3);

    // 3. Airframe Touchdown Shudder & Hydraulic Spoiler Deployment Whoosh (for jets & turboprops)
    const shudderSrc = this.ctx.createBufferSource();
    shudderSrc.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(profile.hasThrustReverser ? 380 : 220, now);
    lp.frequency.exponentialRampToValueAtTime(90, now + 0.55);

    const shGain = this.ctx.createGain();
    const shPeak = Math.min(0.55, 0.24 * profile.gearThudGain * impactSeverity);
    shGain.gain.setValueAtTime(shPeak, now);
    shGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    shudderSrc.connect(lp);
    lp.connect(shGain);
    shGain.connect(this.masterGain);
    shudderSrc.start(now);
    shudderSrc.stop(now + 0.6);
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

  /**
   * Authentic double N-wave Sonic Boom shockwave bang when breaking Mach 1.0:
   * - Leading bow shock crack + deep sub-bass pressure thump
   * - Trailing tail shockwave 115ms later + atmospheric low rumble decay
   */
  public playSonicBoom(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastSonicBoomMs < 4500) return;
    this.lastSonicBoomMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const mix = getAcousticEnvironmentMix(this.currentPerspective);

    // Outside: thunderous double N-wave sonic boom; Inside cockpit/cabin: subtle muffled transonic pressure bump
    const offsets = mix.isInterior ? [0] : [0, 0.115];
    offsets.forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
      const t0 = now + offset;
      // Sub-bass N-wave pressure thump
      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(idx === 0 ? 74 : 62, t0);
      sub.frequency.exponentialRampToValueAtTime(24, t0 + 0.32);
      const subG = this.ctx.createGain();
      subG.gain.setValueAtTime((idx === 0 ? 0.92 : 0.72) * mix.sonicBoomMult, t0);
      subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      sub.connect(subG);
      subG.connect(this.masterGain);
      sub.start(t0);
      sub.stop(t0 + 0.38);

      // Supersonic broadband shock crack + atmospheric thunder tail
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(idx === 0 ? mix.sonicBoomCutoffHz : mix.sonicBoomCutoffHz * 0.65, t0);
      lp.frequency.exponentialRampToValueAtTime(80, t0 + 0.65);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime((idx === 0 ? 0.78 : 0.56) * mix.sonicBoomMult, t0);
      cGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.72);
      crack.connect(lp);
      lp.connect(cGain);
      cGain.connect(this.masterGain);
      crack.start(t0);
      crack.stop(t0 + 0.75);
    });
  }

  public playGpwsAlert(code: string, speech: string, severity: 'CALLOUT' | 'CAUTION' | 'WARNING'): void {
    const nowMs = performance.now();
    const minInterval = severity === 'CALLOUT' ? 650 : severity === 'WARNING' ? 1600 : 2200;
    if (code === this.lastGpwsCode && nowMs - this.lastGpwsMs < minInterval) return;
    if (severity !== 'CALLOUT' && nowMs - this.lastGpwsMs < 1100) return;
    this.lastGpwsMs = nowMs;
    this.lastGpwsCode = code;

    if (this.muted) return;

    // 1. Classic GPWS "WHOOP WHOOP" rising frequency sweep for WARNING / CAUTION
    let voiceDelaySec = 0;
    if (this.initialized && this.ctx && this.masterGain && (severity === 'WARNING' || severity === 'CAUTION')) {
      const now = this.ctx.currentTime;
      const bursts = severity === 'WARNING' ? 2 : 1;
      voiceDelaySec = severity === 'WARNING' ? 0.36 : 0.18;
      for (let b = 0; b < bursts; b++) {
        const start = now + b * 0.22;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(severity === 'WARNING' ? 420 : 600, start);
        osc.frequency.exponentialRampToValueAtTime(severity === 'WARNING' ? 1280 : 920, start + 0.18);
        gain.gain.setValueAtTime(0.24, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(start);
        osc.stop(start + 0.21);
      }
    }

    // 2. Play internet-fetched GPWS MP3 audio buffer if already decoded
    const cachedBuf = this.gpwsBuffers.get(code);
    if (cachedBuf && this.initialized && this.ctx && this.masterGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = cachedBuf;
      const g = this.ctx.createGain();
      g.gain.value = 1.45;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(this.ctx.currentTime + voiceDelaySec);
      return;
    }

    // Kick off non-blocking internet fetch for next callout
    if (!this.gpwsBuffers.has(code) && this.ctx) {
      void this.fetchGpwsBuffer(code);
    }

    // 3. Instant browser Web Speech API fallback while internet clip buffers or if offline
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
      beep(0, 0.32);
    } else if (marker === 'MM') {
      beep(0, 0.11);
      beep(0.16, 0.25);
    } else {
      beep(0, 0.09);
      beep(0.13, 0.09);
    }
  }

  /** RWR Radar Lock & Inbound SAM Missile Warning audio warble */
  public playMissileWarning(launched: boolean): void {
    const nowMs = performance.now();
    const interval = launched ? 520 : 1650;
    if (nowMs - this.lastRwrMs < interval) return;
    this.lastRwrMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const tones = launched ? [1320, 1760, 1320, 1760] : [980, 980];
    tones.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = launched ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(f, now + i * 0.085);
      gain.gain.setValueAtTime(launched ? 0.22 : 0.14, now + i * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.085 + 0.07);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.075);
    });
  }

  /** Cabin Pressurization Overpressure / High Cabin Altitude warning horn */
  public playOverpressureAlarm(critical: boolean): void {
    const nowMs = performance.now();
    const interval = critical ? 620 : 1800;
    if (nowMs - this.lastPressAlarmMs < interval) return;
    this.lastPressAlarmMs = nowMs;

    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(critical ? 740 : 580, now);
    osc.frequency.setValueAtTime(critical ? 960 : 580, now + 0.14);
    gain.gain.setValueAtTime(critical ? 0.26 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Metallic tearing crunch for survivable mid-air wing clip (Gol 1907-style) or SAM shrapnel */
  public playWingClipImpact(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, now);
    bp.frequency.exponentialRampToValueAtTime(160, now + 0.45);
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.52);

    const metal = this.ctx.createOscillator();
    metal.type = 'sawtooth';
    metal.frequency.setValueAtTime(240, now);
    metal.frequency.exponentialRampToValueAtTime(68, now + 0.34);
    const mg = this.ctx.createGain();
    mg.gain.setValueAtTime(0.42, now);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    metal.connect(mg);
    mg.connect(this.masterGain);
    metal.start(now);
    metal.stop(now + 0.38);
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.avionicsOsc?.stop();
      this.avionicsSubOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.initialized = false;
  }
}
