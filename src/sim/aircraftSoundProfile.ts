import { AircraftSpec } from '../data/aircraft';

export type EngineTimbre =
  | 'piston-prop'
  | 'turboprop'
  | 'heavy-turboprop'
  | 'high-bypass-narrow'
  | 'high-bypass-wide'
  | 'superjumbo-quad'
  | 'bizjet-whisper'
  | 'fighter-afterburner'
  | 'supersonic-turbojet';

export interface AircraftSoundProfile {
  aircraftId: string;
  timbre: EngineTimbre;
  /** Authentic exterior/cockpit perceived loudness rating in dB (68 dB C172 .. 122 dB SR-71) */
  noiseDb: number;
  /** Master engine gain multiplier derived from noiseDb (0.45 .. 1.65) */
  noiseGainScale: number;
  /** Primary oscillator waveform */
  primaryWave: OscillatorType;
  /** Secondary harmonic/whine oscillator waveform */
  harmonicWave: OscillatorType;
  /** Base idle Hz and full-N1 Hz for primary core */
  baseFreqHz: [number, number];
  /** Base idle Hz and full-N1 Hz for turbine whine / prop blade harmonic */
  harmonicFreqHz: [number, number];
  /** Relative mix of harmonic whine (0.1 .. 0.65) */
  harmonicMix: number;
  /** Lowpass filter cutoff Hz for engine core */
  coreFilterHz: number;
  /** Afterburner roar intensity (0 for civil, 0.5..1.0 for fighters/supersonic) */
  afterburnerRoar: number;
  /** Touchdown tire screech pitch (Hz start -> end) */
  tireChirpHz: [number, number];
  /** Number of bogie tire chirps on touchdown (1 light prop/fighter, 2 narrow-body, 3 wide-body/superjumbo) */
  bogieChirps: 1 | 2 | 3;
  /** Touchdown tire chirp loudness multiplier */
  tireChirpGain: number;
  /** Touchdown gear oleo thud base frequency (Hz) & weight gain */
  gearThudHz: number;
  gearThudGain: number;
  /** Runway wheel rollout rumble intensity */
  rolloutRumbleGain: number;
  /** Whether aircraft produces audible thrust-reverser surge on landing rollout */
  hasThrustReverser: boolean;
  reverserGain: number;
}

const SOUND_OVERRIDES: Partial<Record<string, Partial<AircraftSoundProfile>>> = {
  c172: {
    timbre: 'piston-prop',
    noiseDb: 68,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [32, 86],
    harmonicFreqHz: [64, 172],
    harmonicMix: 0.32,
    coreFilterHz: 210,
    tireChirpHz: [1750, 1180],
    bogieChirps: 1,
    tireChirpGain: 0.42,
    gearThudHz: 115,
    gearThudGain: 0.4,
    rolloutRumbleGain: 0.42,
    hasThrustReverser: false,
    reverserGain: 0,
  },
  atr72: {
    timbre: 'turboprop',
    noiseDb: 82,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [52, 118],
    harmonicFreqHz: [104, 295],
    harmonicMix: 0.42,
    coreFilterHz: 290,
    tireChirpHz: [1520, 980],
    bogieChirps: 2,
    tireChirpGain: 0.65,
    gearThudHz: 88,
    gearThudGain: 0.68,
    rolloutRumbleGain: 0.66,
    hasThrustReverser: true,
    reverserGain: 0.55,
  },
  c130: {
    timbre: 'heavy-turboprop',
    noiseDb: 92,
    primaryWave: 'sawtooth',
    harmonicWave: 'square',
    baseFreqHz: [44, 102],
    harmonicFreqHz: [88, 224],
    harmonicMix: 0.38,
    coreFilterHz: 245,
    tireChirpHz: [1280, 820],
    bogieChirps: 2,
    tireChirpGain: 0.85,
    gearThudHz: 68,
    gearThudGain: 0.98,
    rolloutRumbleGain: 0.95,
    hasThrustReverser: true,
    reverserGain: 0.82,
  },
  g650: {
    timbre: 'bizjet-whisper',
    noiseDb: 77,
    primaryWave: 'triangle',
    harmonicWave: 'sine',
    baseFreqHz: [88, 210],
    harmonicFreqHz: [280, 860],
    harmonicMix: 0.34,
    coreFilterHz: 420,
    tireChirpHz: [1680, 1120],
    bogieChirps: 1,
    tireChirpGain: 0.58,
    gearThudHz: 98,
    gearThudGain: 0.56,
    rolloutRumbleGain: 0.52,
    hasThrustReverser: true,
    reverserGain: 0.52,
  },
  a320: {
    timbre: 'high-bypass-narrow',
    noiseDb: 85,
    primaryWave: 'sawtooth',
    harmonicWave: 'sine',
    baseFreqHz: [66, 165],
    harmonicFreqHz: [240, 740],
    harmonicMix: 0.44,
    coreFilterHz: 330,
    tireChirpHz: [1480, 920],
    bogieChirps: 2,
    tireChirpGain: 0.82,
    gearThudHz: 78,
    gearThudGain: 0.82,
    rolloutRumbleGain: 0.78,
    hasThrustReverser: true,
    reverserGain: 0.78,
  },
  a321: {
    timbre: 'high-bypass-narrow',
    noiseDb: 87,
    primaryWave: 'sawtooth',
    harmonicWave: 'sine',
    baseFreqHz: [62, 158],
    harmonicFreqHz: [225, 710],
    harmonicMix: 0.43,
    coreFilterHz: 320,
    tireChirpHz: [1440, 890],
    bogieChirps: 2,
    tireChirpGain: 0.86,
    gearThudHz: 75,
    gearThudGain: 0.86,
    rolloutRumbleGain: 0.82,
    hasThrustReverser: true,
    reverserGain: 0.82,
  },
  b737: {
    timbre: 'high-bypass-narrow',
    noiseDb: 86,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [70, 178],
    harmonicFreqHz: [215, 660],
    harmonicMix: 0.36,
    coreFilterHz: 350,
    tireChirpHz: [1490, 940],
    bogieChirps: 2,
    tireChirpGain: 0.84,
    gearThudHz: 80,
    gearThudGain: 0.84,
    rolloutRumbleGain: 0.8,
    hasThrustReverser: true,
    reverserGain: 0.84,
  },
  b767: {
    timbre: 'high-bypass-wide',
    noiseDb: 90,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [56, 142],
    harmonicFreqHz: [185, 580],
    harmonicMix: 0.34,
    coreFilterHz: 295,
    tireChirpHz: [1340, 840],
    bogieChirps: 2,
    tireChirpGain: 0.96,
    gearThudHz: 68,
    gearThudGain: 0.96,
    rolloutRumbleGain: 0.9,
    hasThrustReverser: true,
    reverserGain: 0.9,
  },
  b777: {
    timbre: 'high-bypass-wide',
    noiseDb: 94,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [46, 128],
    harmonicFreqHz: [150, 510],
    harmonicMix: 0.38,
    coreFilterHz: 265,
    tireChirpHz: [1220, 740],
    bogieChirps: 3,
    tireChirpGain: 1.12,
    gearThudHz: 56,
    gearThudGain: 1.16,
    rolloutRumbleGain: 1.08,
    hasThrustReverser: true,
    reverserGain: 1.08,
  },
  b787: {
    timbre: 'high-bypass-wide',
    noiseDb: 88,
    primaryWave: 'sawtooth',
    harmonicWave: 'sine',
    baseFreqHz: [58, 152],
    harmonicFreqHz: [210, 670],
    harmonicMix: 0.4,
    coreFilterHz: 310,
    tireChirpHz: [1360, 860],
    bogieChirps: 2,
    tireChirpGain: 0.95,
    gearThudHz: 66,
    gearThudGain: 0.96,
    rolloutRumbleGain: 0.88,
    hasThrustReverser: true,
    reverserGain: 0.88,
  },
  a350: {
    timbre: 'high-bypass-wide',
    noiseDb: 89,
    primaryWave: 'sawtooth',
    harmonicWave: 'sine',
    baseFreqHz: [54, 146],
    harmonicFreqHz: [205, 645],
    harmonicMix: 0.42,
    coreFilterHz: 300,
    tireChirpHz: [1310, 810],
    bogieChirps: 3,
    tireChirpGain: 1.02,
    gearThudHz: 62,
    gearThudGain: 1.04,
    rolloutRumbleGain: 0.96,
    hasThrustReverser: true,
    reverserGain: 0.94,
  },
  a330: {
    timbre: 'high-bypass-wide',
    noiseDb: 90,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [55, 144],
    harmonicFreqHz: [188, 590],
    harmonicMix: 0.37,
    coreFilterHz: 290,
    tireChirpHz: [1320, 820],
    bogieChirps: 2,
    tireChirpGain: 0.98,
    gearThudHz: 64,
    gearThudGain: 1.0,
    rolloutRumbleGain: 0.94,
    hasThrustReverser: true,
    reverserGain: 0.92,
  },
  a340: {
    timbre: 'superjumbo-quad',
    noiseDb: 93,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [52, 138],
    harmonicFreqHz: [176, 565],
    harmonicMix: 0.4,
    coreFilterHz: 280,
    tireChirpHz: [1260, 780],
    bogieChirps: 3,
    tireChirpGain: 1.08,
    gearThudHz: 58,
    gearThudGain: 1.12,
    rolloutRumbleGain: 1.05,
    hasThrustReverser: true,
    reverserGain: 1.04,
  },
  b747: {
    timbre: 'superjumbo-quad',
    noiseDb: 97,
    primaryWave: 'sawtooth',
    harmonicWave: 'triangle',
    baseFreqHz: [44, 122],
    harmonicFreqHz: [148, 495],
    harmonicMix: 0.42,
    coreFilterHz: 255,
    tireChirpHz: [1160, 690],
    bogieChirps: 3,
    tireChirpGain: 1.24,
    gearThudHz: 50,
    gearThudGain: 1.28,
    rolloutRumbleGain: 1.22,
    hasThrustReverser: true,
    reverserGain: 1.18,
  },
  a380: {
    timbre: 'superjumbo-quad',
    noiseDb: 96,
    primaryWave: 'sawtooth',
    harmonicWave: 'sine',
    baseFreqHz: [42, 116],
    harmonicFreqHz: [165, 540],
    harmonicMix: 0.44,
    coreFilterHz: 245,
    tireChirpHz: [1120, 660],
    bogieChirps: 3,
    tireChirpGain: 1.28,
    gearThudHz: 48,
    gearThudGain: 1.32,
    rolloutRumbleGain: 1.26,
    hasThrustReverser: true,
    reverserGain: 1.16,
  },
  f16: {
    timbre: 'fighter-afterburner',
    noiseDb: 112,
    primaryWave: 'sawtooth',
    harmonicWave: 'sawtooth',
    baseFreqHz: [98, 295],
    harmonicFreqHz: [360, 1180],
    harmonicMix: 0.54,
    coreFilterHz: 620,
    afterburnerRoar: 0.85,
    tireChirpHz: [1920, 1260],
    bogieChirps: 1,
    tireChirpGain: 0.9,
    gearThudHz: 94,
    gearThudGain: 0.92,
    rolloutRumbleGain: 0.78,
    hasThrustReverser: false,
    reverserGain: 0,
  },
  f22: {
    timbre: 'fighter-afterburner',
    noiseDb: 116,
    primaryWave: 'sawtooth',
    harmonicWave: 'sawtooth',
    baseFreqHz: [90, 275],
    harmonicFreqHz: [340, 1120],
    harmonicMix: 0.58,
    coreFilterHz: 680,
    afterburnerRoar: 0.96,
    tireChirpHz: [1860, 1210],
    bogieChirps: 1,
    tireChirpGain: 0.96,
    gearThudHz: 88,
    gearThudGain: 0.98,
    rolloutRumbleGain: 0.84,
    hasThrustReverser: false,
    reverserGain: 0,
  },
  su57: {
    timbre: 'fighter-afterburner',
    noiseDb: 115,
    primaryWave: 'sawtooth',
    harmonicWave: 'square',
    baseFreqHz: [86, 262],
    harmonicFreqHz: [310, 1040],
    harmonicMix: 0.52,
    coreFilterHz: 640,
    afterburnerRoar: 0.94,
    tireChirpHz: [1820, 1180],
    bogieChirps: 1,
    tireChirpGain: 0.94,
    gearThudHz: 86,
    gearThudGain: 0.96,
    rolloutRumbleGain: 0.82,
    hasThrustReverser: false,
    reverserGain: 0,
  },
  concorde: {
    timbre: 'supersonic-turbojet',
    noiseDb: 118,
    primaryWave: 'sawtooth',
    harmonicWave: 'sawtooth',
    baseFreqHz: [74, 235],
    harmonicFreqHz: [260, 920],
    harmonicMix: 0.56,
    coreFilterHz: 560,
    afterburnerRoar: 0.98,
    tireChirpHz: [1620, 980],
    bogieChirps: 3,
    tireChirpGain: 1.25,
    gearThudHz: 62,
    gearThudGain: 1.2,
    rolloutRumbleGain: 1.15,
    hasThrustReverser: true,
    reverserGain: 1.24,
  },
  sr71: {
    timbre: 'supersonic-turbojet',
    noiseDb: 122,
    primaryWave: 'sawtooth',
    harmonicWave: 'square',
    baseFreqHz: [82, 260],
    harmonicFreqHz: [290, 1080],
    harmonicMix: 0.6,
    coreFilterHz: 720,
    afterburnerRoar: 1.0,
    tireChirpHz: [1760, 1120],
    bogieChirps: 2,
    tireChirpGain: 1.12,
    gearThudHz: 70,
    gearThudGain: 1.1,
    rolloutRumbleGain: 1.0,
    hasThrustReverser: false,
    reverserGain: 0,
  },
};

/**
 * Resolve a distinct acoustic & landing-sound profile for any fleet aircraft.
 * Maps authentic decibel rating (68 dB C172 .. 122 dB SR-71) to perceptual Web Audio gain scaling.
 */
export function getAircraftSoundProfile(aircraft: AircraftSpec): AircraftSoundProfile {
  const ov = SOUND_OVERRIDES[aircraft.id] ?? {};
  const noiseDb =
    ov.noiseDb ??
    (aircraft.propulsion === 'supersonic'
      ? 118
      : aircraft.propulsion === 'military'
        ? 114
        : aircraft.propulsion === 'prop'
          ? 76
          : 88);

  // Perceptual loudness curve: 68 dB -> ~0.50x, 86 dB -> ~0.92x, 97 dB -> ~1.18x, 122 dB -> ~1.62x
  const noiseGainScale = Number(
    Math.max(0.45, Math.min(1.68, 0.48 + ((noiseDb - 66) / 56) * 1.16)).toFixed(3),
  );

  return {
    aircraftId: aircraft.id,
    timbre: ov.timbre ?? (aircraft.hasPropellers ? 'turboprop' : 'high-bypass-narrow'),
    noiseDb,
    noiseGainScale,
    primaryWave: ov.primaryWave ?? 'sawtooth',
    harmonicWave: ov.harmonicWave ?? 'triangle',
    baseFreqHz: ov.baseFreqHz ?? [62, 165],
    harmonicFreqHz: ov.harmonicFreqHz ?? [210, 680],
    harmonicMix: ov.harmonicMix ?? 0.38,
    coreFilterHz: ov.coreFilterHz ?? 320,
    afterburnerRoar: ov.afterburnerRoar ?? (aircraft.hasAfterburner ? 0.85 : 0),
    tireChirpHz: ov.tireChirpHz ?? [1460, 920],
    bogieChirps: ov.bogieChirps ?? (aircraft.massFactor >= 2.3 ? 3 : aircraft.massFactor >= 1.0 ? 2 : 1),
    tireChirpGain: ov.tireChirpGain ?? 0.85,
    gearThudHz: ov.gearThudHz ?? 76,
    gearThudGain: ov.gearThudGain ?? 0.85,
    rolloutRumbleGain: ov.rolloutRumbleGain ?? 0.8,
    hasThrustReverser: ov.hasThrustReverser ?? aircraft.propulsion === 'jet',
    reverserGain: ov.reverserGain ?? 0.8,
  };
}

export type AudioPerspective = 'cockpit' | 'engineer' | 'window' | 'chase' | 'wing' | 'tower' | 'satellite';

export interface AcousticEnvironmentMix {
  perspective: AudioPerspective;
  isInterior: boolean;
  /** Fuselage/canopy acoustic insulation low-pass cutoff Hz (muffled inside, open-air outside) */
  fuselageLowpassHz: number;
  /** Engine core loudness multiplier */
  engineGainMult: number;
  /** High-frequency turbine whine / prop harmonic multiplier */
  harmonicWhineMult: number;
  /** Airflow / slipstream gain multiplier */
  windGainMult: number;
  /** Airflow center frequency Hz (crisp windshield hiss in cockpit vs low cabin rumble vs exterior blast) */
  windCenterHz: number;
  /** Afterburner / reverser roar multiplier */
  afterburnerMult: number;
  /** Ground wheel rollout vibration multiplier (felt strongly through fuselage floor inside) */
  rolloutMult: number;
  /** Cockpit avionics 400Hz cooling fan hum (interior flight deck only) */
  avionicsFanGain: number;
  /** Pressurized cabin ECS / pack airflow noise (interior only) */
  cabinAirflowGain: number;
  /** Touchdown tire rubber chirp multiplier (loud outside, muffled inside) */
  touchdownTireMult: number;
  /** Touchdown gear oleo strut structural thud multiplier (strong inside fuselage) */
  touchdownThudMult: number;
  /** Sonic boom loudness & cutoff (booming outside, subtle transonic bump inside supersonic cockpit) */
  sonicBoomMult: number;
  sonicBoomCutoffHz: number;
}

/**
 * Compute distinct real-world interior vs exterior acoustic filtering and soundscape balance.
 * - Cockpit / F/E: insulated fuselage lowpass (~820Hz), avionics fan + ECS hum, crisp windshield hiss, heavy gear thud.
 * - Passenger Window: deeply insulated cabin (~540Hz), warm muffled engine drone, cabin pack airflow hiss.
 * - Chase / Wing: open-air full-bandwidth engine roar & bright turbine/afterburner scream, sharp touchdown tire screech, booming sonic boom.
 * - Tower / Satellite: air-absorbed distant airfield / orbital attenuation.
 */
export function getAcousticEnvironmentMix(perspective: AudioPerspective): AcousticEnvironmentMix {
  switch (perspective) {
    case 'cockpit':
      return {
        perspective,
        isInterior: true,
        fuselageLowpassHz: 840,
        engineGainMult: 0.44,
        harmonicWhineMult: 0.36,
        windGainMult: 0.76,
        windCenterHz: 1180,
        afterburnerMult: 0.32,
        rolloutMult: 1.18,
        avionicsFanGain: 0.032,
        cabinAirflowGain: 0.024,
        touchdownTireMult: 0.38,
        touchdownThudMult: 1.28,
        sonicBoomMult: 0.24,
        sonicBoomCutoffHz: 260,
      };
    case 'engineer':
      return {
        perspective,
        isInterior: true,
        fuselageLowpassHz: 780,
        engineGainMult: 0.5,
        harmonicWhineMult: 0.34,
        windGainMult: 0.64,
        windCenterHz: 920,
        afterburnerMult: 0.36,
        rolloutMult: 1.12,
        avionicsFanGain: 0.038,
        cabinAirflowGain: 0.028,
        touchdownTireMult: 0.34,
        touchdownThudMult: 1.24,
        sonicBoomMult: 0.24,
        sonicBoomCutoffHz: 240,
      };
    case 'window':
      return {
        perspective,
        isInterior: true,
        fuselageLowpassHz: 520,
        engineGainMult: 0.58,
        harmonicWhineMult: 0.26,
        windGainMult: 0.44,
        windCenterHz: 390,
        afterburnerMult: 0.28,
        rolloutMult: 0.96,
        avionicsFanGain: 0,
        cabinAirflowGain: 0.038,
        touchdownTireMult: 0.32,
        touchdownThudMult: 1.18,
        sonicBoomMult: 0.2,
        sonicBoomCutoffHz: 210,
      };
    case 'wing':
      return {
        perspective,
        isInterior: false,
        fuselageLowpassHz: 7600,
        engineGainMult: 1.32,
        harmonicWhineMult: 1.35,
        windGainMult: 1.28,
        windCenterHz: 720,
        afterburnerMult: 1.45,
        rolloutMult: 0.92,
        avionicsFanGain: 0,
        cabinAirflowGain: 0,
        touchdownTireMult: 1.32,
        touchdownThudMult: 0.95,
        sonicBoomMult: 1.15,
        sonicBoomCutoffHz: 1850,
      };
    case 'chase':
      return {
        perspective,
        isInterior: false,
        fuselageLowpassHz: 9600,
        engineGainMult: 1.18,
        harmonicWhineMult: 1.15,
        windGainMult: 1.22,
        windCenterHz: 640,
        afterburnerMult: 1.35,
        rolloutMult: 0.85,
        avionicsFanGain: 0,
        cabinAirflowGain: 0,
        touchdownTireMult: 1.28,
        touchdownThudMult: 0.9,
        sonicBoomMult: 1.18,
        sonicBoomCutoffHz: 1950,
      };
    case 'tower':
      return {
        perspective,
        isInterior: false,
        fuselageLowpassHz: 2400,
        engineGainMult: 0.52,
        harmonicWhineMult: 0.72,
        windGainMult: 0.36,
        windCenterHz: 460,
        afterburnerMult: 0.72,
        rolloutMult: 0.42,
        avionicsFanGain: 0,
        cabinAirflowGain: 0,
        touchdownTireMult: 0.92,
        touchdownThudMult: 0.55,
        sonicBoomMult: 1.05,
        sonicBoomCutoffHz: 1400,
      };
    case 'satellite':
      return {
        perspective,
        isInterior: false,
        fuselageLowpassHz: 1100,
        engineGainMult: 0.14,
        harmonicWhineMult: 0.25,
        windGainMult: 0.08,
        windCenterHz: 320,
        afterburnerMult: 0.18,
        rolloutMult: 0.1,
        avionicsFanGain: 0,
        cabinAirflowGain: 0,
        touchdownTireMult: 0.22,
        touchdownThudMult: 0.2,
        sonicBoomMult: 0.35,
        sonicBoomCutoffHz: 620,
      };
  }
}

