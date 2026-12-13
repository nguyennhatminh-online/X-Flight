import { AircraftId, AircraftSpec } from '../data/aircraft';
import { ConcordeNoseMode, getConcordeNoseKinematics } from './aircraftSystems';

export type NoseProfileStyle =
  | 'airliner_round'
  | 'boeing_round'
  | 'bizjet_sleek'
  | 'prop_blunt'
  | 'turboprop_round'
  | 'fighter_sharp'
  | 'supersonic_needle';

export type WingPlanformStyle =
  | 'straight_tapered'
  | 'swept_airliner'
  | 'cropped_delta'
  | 'stealth_diamond'
  | 'ogival_delta'
  | 'chined_delta';

export interface AircraftAeroGeometry {
  id: AircraftId;
  noseStyle: NoseProfileStyle;
  /** Length of nose cone as fraction of overall aircraft lengthM */
  noseLengthRatio: number;
  /** 0.03 = razor needle (Concorde/SR-71), 0.1 = sharp fighter, 0.72..0.95 = smooth round airliner/cargo dome */
  noseBluntness: number;
  /** Vertical nose droop offset ratio for sleek nose alignment */
  noseDroopYRatio: number;
  /** Whether nose articulates downward for takeoff/landing (Concorde) */
  hasDroopNose: boolean;
  /** Iconic black raccoon-mask cockpit frame (A350) */
  hasCockpitMask: boolean;
  wingPlanform: WingPlanformStyle;
  /** Leading-edge sweep angle in degrees */
  wingSweepDeg: number;
  /** Trailing-edge sweep angle in degrees (negative = forward-swept stealth diamond trailing edge) */
  wingTrailingSweepDeg: number;
  /** Root chord in meters */
  wingRootChordM: number;
  /** Tip chord in meters */
  wingTipChordM: number;
  /** Wing dihedral angle in degrees */
  wingDihedralDeg: number;
  /** Wing longitudinal attachment offset (+ = aft, - = forward) as fraction of lengthM */
  wingAnchorZRatio: number;
  /** Wingtip style */
  wingletStyle: 'none' | 'sharklet' | 'raked' | 'tip_rail';
  /** Authentic engine nacelle outer radius in meters */
  engineRadiusM: number;
  /** Authentic engine nacelle length in meters */
  engineLengthM: number;
  /** Spanwise engine placement fractions of halfSpan (positive side; mirrored for negative) */
  engineSpanFractions: number[];
  /** Propeller disc radius in meters (0 for jets) */
  propRadiusM: number;
  propBlades: number;
  /** Boxy twin-pack underwing supersonic intakes (Concorde) */
  hasBoxyNacelles: boolean;
  /** Huge mid-wing titanium shock-cone nacelles (SR-71) */
  hasShockConeNacelles: boolean;
  /** Horizontal stabilizer sweep angle in degrees */
  hStabSweepDeg: number;
  /** Number of visible underwing flap-track canoe fairings per wing */
  flapTrackFairings: number;
}

export interface ControlSurfaceInputs {
  /** -1 (nose down) .. +1 (nose up) */
  pitchInput: number;
  /** -1 (roll left) .. +1 (roll right) */
  rollInput: number;
  /** -1 (yaw left) .. +1 (yaw right) */
  yawInput: number;
  /** 0 (retracted) .. 1 (full landing flaps) */
  flaps: number;
  /** true when speedbrakes / ground spoilers are deployed */
  spoilers: boolean;
  /** 0 (up) .. 1 (down) landing gear for fallback Concorde droop nose */
  gearDeploy?: number;
  /** Explicit Concorde 4-position nose/visor mode (UP | VISOR | 5 | 12.5) */
  concordeNoseMode?: ConcordeNoseMode;
  /** Capability overrides (defaults true for aircraft that have them) */
  hasFlaps?: boolean;
  hasSpoilers?: boolean;
}

export interface ControlSurfaceDeflectionsRad {
  leftAileronRad: number;
  rightAileronRad: number;
  flapPitchRad: number;
  flapExtendFactor: number;
  leftSpoilerRad: number;
  rightSpoilerRad: number;
  elevatorRad: number;
  rudderRad: number;
  droopNoseRad: number;
  visorDeploy01: number;
}

const DEG = Math.PI / 180;

const AERO_TABLE: Record<AircraftId, Omit<AircraftAeroGeometry, 'id'>> = {
  // ==================== COMMERCIAL JETS ====================
  a320: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.145,
    noseBluntness: 0.88,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 25,
    wingTrailingSweepDeg: 11,
    wingRootChordM: 6.1,
    wingTipChordM: 1.55,
    wingDihedralDeg: 5.2,
    wingAnchorZRatio: -0.01,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.08,
    engineLengthM: 3.65,
    engineSpanFractions: [0.33],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 29,
    flapTrackFairings: 3,
  },
  a321: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.13,
    noseBluntness: 0.88,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 25,
    wingTrailingSweepDeg: 11,
    wingRootChordM: 6.2,
    wingTipChordM: 1.55,
    wingDihedralDeg: 5.2,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.12,
    engineLengthM: 3.8,
    engineSpanFractions: [0.33],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 29,
    flapTrackFairings: 3,
  },
  b737: {
    noseStyle: 'boeing_round',
    noseLengthRatio: 0.155,
    noseBluntness: 0.72,
    noseDroopYRatio: -0.07,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 25,
    wingTrailingSweepDeg: 12,
    wingRootChordM: 5.85,
    wingTipChordM: 1.45,
    wingDihedralDeg: 6.0,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 0.98,
    engineLengthM: 3.35,
    engineSpanFractions: [0.31],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 30,
    flapTrackFairings: 3,
  },
  a350: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.155,
    noseBluntness: 0.78,
    noseDroopYRatio: -0.06,
    hasDroopNose: false,
    hasCockpitMask: true,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 31.9,
    wingTrailingSweepDeg: 16,
    wingRootChordM: 11.4,
    wingTipChordM: 2.35,
    wingDihedralDeg: 5.8,
    wingAnchorZRatio: 0.01,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.62,
    engineLengthM: 5.55,
    engineSpanFractions: [0.34],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 34,
    flapTrackFairings: 4,
  },
  b747: {
    noseStyle: 'boeing_round',
    noseLengthRatio: 0.15,
    noseBluntness: 0.84,
    noseDroopYRatio: -0.04,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 37.5,
    wingTrailingSweepDeg: 18,
    wingRootChordM: 13.8,
    wingTipChordM: 2.85,
    wingDihedralDeg: 6.5,
    wingAnchorZRatio: -0.02,
    wingletStyle: 'raked',
    engineRadiusM: 1.38,
    engineLengthM: 4.85,
    engineSpanFractions: [0.36, 0.66],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 36,
    flapTrackFairings: 4,
  },
  b767: {
    noseStyle: 'boeing_round',
    noseLengthRatio: 0.145,
    noseBluntness: 0.78,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 31.5,
    wingTrailingSweepDeg: 14,
    wingRootChordM: 8.6,
    wingTipChordM: 2.0,
    wingDihedralDeg: 6.0,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.28,
    engineLengthM: 4.4,
    engineSpanFractions: [0.35],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 32,
    flapTrackFairings: 3,
  },
  b777: {
    noseStyle: 'boeing_round',
    noseLengthRatio: 0.148,
    noseBluntness: 0.79,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 31.6,
    wingTrailingSweepDeg: 15,
    wingRootChordM: 11.8,
    wingTipChordM: 2.4,
    wingDihedralDeg: 6.0,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'raked',
    engineRadiusM: 1.72,
    engineLengthM: 5.85,
    engineSpanFractions: [0.33],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 34,
    flapTrackFairings: 4,
  },
  b787: {
    noseStyle: 'boeing_round',
    noseLengthRatio: 0.175,
    noseBluntness: 0.71,
    noseDroopYRatio: -0.07,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 32.2,
    wingTrailingSweepDeg: 16,
    wingRootChordM: 10.2,
    wingTipChordM: 2.05,
    wingDihedralDeg: 6.8,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'raked',
    engineRadiusM: 1.48,
    engineLengthM: 5.05,
    engineSpanFractions: [0.34],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 34,
    flapTrackFairings: 4,
  },
  a330: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.145,
    noseBluntness: 0.87,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 30,
    wingTrailingSweepDeg: 14,
    wingRootChordM: 10.6,
    wingTipChordM: 2.15,
    wingDihedralDeg: 5.4,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.54,
    engineLengthM: 5.2,
    engineSpanFractions: [0.33],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 32,
    flapTrackFairings: 4,
  },
  a340: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.132,
    noseBluntness: 0.87,
    noseDroopYRatio: -0.05,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 31.1,
    wingTrailingSweepDeg: 14.5,
    wingRootChordM: 10.8,
    wingTipChordM: 2.2,
    wingDihedralDeg: 5.4,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.28,
    engineLengthM: 4.65,
    engineSpanFractions: [0.34, 0.64],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 33,
    flapTrackFairings: 4,
  },
  a380: {
    noseStyle: 'airliner_round',
    noseLengthRatio: 0.15,
    noseBluntness: 0.94,
    noseDroopYRatio: -0.04,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 33.5,
    wingTrailingSweepDeg: 15,
    wingRootChordM: 15.2,
    wingTipChordM: 3.3,
    wingDihedralDeg: 5.6,
    wingAnchorZRatio: 0.0,
    wingletStyle: 'sharklet',
    engineRadiusM: 1.54,
    engineLengthM: 5.3,
    engineSpanFractions: [0.36, 0.65],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 35,
    flapTrackFairings: 4,
  },
  g650: {
    noseStyle: 'bizjet_sleek',
    noseLengthRatio: 0.19,
    noseBluntness: 0.56,
    noseDroopYRatio: -0.07,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'swept_airliner',
    wingSweepDeg: 33,
    wingTrailingSweepDeg: 16,
    wingRootChordM: 5.2,
    wingTipChordM: 1.25,
    wingDihedralDeg: 4.5,
    wingAnchorZRatio: 0.02,
    wingletStyle: 'sharklet',
    engineRadiusM: 0.78,
    engineLengthM: 3.45,
    engineSpanFractions: [0.22],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 32,
    flapTrackFairings: 2,
  },

  // ==================== PROPELLER & TURBOPROP ====================
  c172: {
    noseStyle: 'prop_blunt',
    noseLengthRatio: 0.21,
    noseBluntness: 0.85,
    noseDroopYRatio: -0.04,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'straight_tapered',
    wingSweepDeg: 0,
    wingTrailingSweepDeg: -2,
    wingRootChordM: 1.55,
    wingTipChordM: 1.18,
    wingDihedralDeg: 1.8,
    wingAnchorZRatio: -0.06,
    wingletStyle: 'none',
    engineRadiusM: 0.45,
    engineLengthM: 1.2,
    engineSpanFractions: [],
    propRadiusM: 1.0,
    propBlades: 2,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 3,
    flapTrackFairings: 0,
  },
  atr72: {
    noseStyle: 'turboprop_round',
    noseLengthRatio: 0.155,
    noseBluntness: 0.78,
    noseDroopYRatio: -0.08,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'straight_tapered',
    wingSweepDeg: 4,
    wingTrailingSweepDeg: -3,
    wingRootChordM: 2.65,
    wingTipChordM: 1.45,
    wingDihedralDeg: 1.5,
    wingAnchorZRatio: -0.03,
    wingletStyle: 'none',
    engineRadiusM: 0.56,
    engineLengthM: 3.1,
    engineSpanFractions: [0.3],
    propRadiusM: 1.96,
    propBlades: 6,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 8,
    flapTrackFairings: 2,
  },
  c130: {
    noseStyle: 'turboprop_round',
    noseLengthRatio: 0.15,
    noseBluntness: 0.9,
    noseDroopYRatio: -0.08,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'straight_tapered',
    wingSweepDeg: 3,
    wingTrailingSweepDeg: -4,
    wingRootChordM: 4.9,
    wingTipChordM: 2.55,
    wingDihedralDeg: 2.5,
    wingAnchorZRatio: -0.04,
    wingletStyle: 'none',
    engineRadiusM: 0.68,
    engineLengthM: 3.8,
    engineSpanFractions: [0.29, 0.57],
    propRadiusM: 2.1,
    propBlades: 6,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 6,
    flapTrackFairings: 0,
  },

  // ==================== MILITARY FIGHTER JETS ====================
  f16: {
    noseStyle: 'fighter_sharp',
    noseLengthRatio: 0.27,
    noseBluntness: 0.08,
    noseDroopYRatio: -0.03,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'cropped_delta',
    wingSweepDeg: 40,
    wingTrailingSweepDeg: 0,
    wingRootChordM: 4.65,
    wingTipChordM: 1.15,
    wingDihedralDeg: 0,
    wingAnchorZRatio: 0.04,
    wingletStyle: 'tip_rail',
    engineRadiusM: 0.66,
    engineLengthM: 2.6,
    engineSpanFractions: [],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 38,
    flapTrackFairings: 0,
  },
  f22: {
    noseStyle: 'fighter_sharp',
    noseLengthRatio: 0.28,
    noseBluntness: 0.07,
    noseDroopYRatio: -0.02,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'stealth_diamond',
    wingSweepDeg: 42,
    wingTrailingSweepDeg: -17,
    wingRootChordM: 7.4,
    wingTipChordM: 1.35,
    wingDihedralDeg: -1.5,
    wingAnchorZRatio: 0.02,
    wingletStyle: 'none',
    engineRadiusM: 0.56,
    engineLengthM: 2.9,
    engineSpanFractions: [],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 40,
    flapTrackFairings: 0,
  },
  su57: {
    noseStyle: 'fighter_sharp',
    noseLengthRatio: 0.275,
    noseBluntness: 0.07,
    noseDroopYRatio: -0.03,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'stealth_diamond',
    wingSweepDeg: 44,
    wingTrailingSweepDeg: -14,
    wingRootChordM: 7.8,
    wingTipChordM: 1.4,
    wingDihedralDeg: -1.0,
    wingAnchorZRatio: 0.02,
    wingletStyle: 'none',
    engineRadiusM: 0.58,
    engineLengthM: 3.1,
    engineSpanFractions: [],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: false,
    hStabSweepDeg: 42,
    flapTrackFairings: 0,
  },

  // ==================== SUPERSONIC / MACH 3 ====================
  concorde: {
    noseStyle: 'supersonic_needle',
    noseLengthRatio: 0.27,
    noseBluntness: 0.03,
    noseDroopYRatio: -0.1,
    hasDroopNose: true,
    hasCockpitMask: false,
    wingPlanform: 'ogival_delta',
    wingSweepDeg: 58,
    wingTrailingSweepDeg: -4,
    wingRootChordM: 27.6,
    wingTipChordM: 3.1,
    wingDihedralDeg: -1.0,
    wingAnchorZRatio: 0.06,
    wingletStyle: 'none',
    engineRadiusM: 0.72,
    engineLengthM: 8.8,
    engineSpanFractions: [0.36, 0.49],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: true,
    hasShockConeNacelles: false,
    hStabSweepDeg: 0,
    flapTrackFairings: 0,
  },
  sr71: {
    noseStyle: 'supersonic_needle',
    noseLengthRatio: 0.3,
    noseBluntness: 0.03,
    noseDroopYRatio: -0.02,
    hasDroopNose: false,
    hasCockpitMask: false,
    wingPlanform: 'chined_delta',
    wingSweepDeg: 60,
    wingTrailingSweepDeg: -8,
    wingRootChordM: 15.6,
    wingTipChordM: 2.1,
    wingDihedralDeg: 0,
    wingAnchorZRatio: 0.08,
    wingletStyle: 'none',
    engineRadiusM: 0.92,
    engineLengthM: 11.4,
    engineSpanFractions: [0.46],
    propRadiusM: 0,
    propBlades: 0,
    hasBoxyNacelles: false,
    hasShockConeNacelles: true,
    hStabSweepDeg: 0,
    flapTrackFairings: 0,
  },
};

export function getAircraftAeroGeometry(spec: AircraftSpec): AircraftAeroGeometry {
  const row = AERO_TABLE[spec.id] ?? AERO_TABLE.a320;
  return {
    id: spec.id,
    ...row,
  };
}

/**
 * Generates smooth 2D radial profile samples `[radius, axialZ]` from nose tip (`t = 0`)
 * to fuselage bulkhead (`t = 1`) for `THREE.LatheGeometry`.
 *
 * - Airliners/Cargo (`noseBluntness >= 0.7`): smooth dome-like ellipsoid radome
 * - Business jets (`0.5..0.65`): sleek rounded ogive
 * - Fighters (`~0.07`): pointed tactical radar ogive cone
 * - Supersonic (`~0.03`): razor-sharp Mach 2-3 needle nose
 */
export function sampleNoseProfileRadii(
  baseRadiusM: number,
  noseLenM: number,
  style: NoseProfileStyle,
  noseBluntness: number,
  segments = 14,
): { r: number; y: number }[] {
  const pts: { r: number; y: number }[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = nose tip, 1 = fuselage join
    let rNorm: number;

    if (style === 'airliner_round' || style === 'boeing_round' || style === 'turboprop_round') {
      // Smooth full radome dome: sin(t * PI/2)^p where smaller p = rounder dome
      const exp = Math.max(0.42, 1.15 - noseBluntness * 0.62);
      rNorm = t === 0 ? 0.015 : Math.pow(Math.sin(t * (Math.PI / 2)), exp);
    } else if (style === 'prop_blunt') {
      // Rounded boxy engine cowl with blunt front face
      rNorm = t === 0 ? 0.02 : t < 0.14 ? 0.55 + (t / 0.14) * 0.25 : 0.8 + Math.sin(((t - 0.14) / 0.86) * (Math.PI / 2)) * 0.2;
    } else if (style === 'bizjet_sleek') {
      rNorm = t === 0 ? 0.01 : Math.pow(Math.sin(t * (Math.PI / 2)), 0.82);
    } else if (style === 'fighter_sharp') {
      // Sleek parabolic/ogive tactical radar cone (sharp tip, smooth tangency at bulkhead)
      rNorm = t === 0 ? 0.005 : Math.pow(t, 0.76) * (1 - 0.08 * t + 0.08 * t * t);
    } else {
      // Supersonic needle nose (Concorde / SR-71)
      rNorm = t === 0 ? 0.003 : Math.pow(t, 0.88);
    }

    // LatheGeometry revolves around Y axis; y=0 at bulkhead join, y=noseLenM at nose tip
    pts.push({
      r: Math.max(0.002, rNorm * baseRadiusM),
      y: (1 - t) * noseLenM,
    });
  }
  // Ensure exact flush seam at bulkhead (t = 1 -> y = 0)
  pts[pts.length - 1] = { r: baseRadiusM, y: 0 };
  return pts;
}

/**
 * Computes exact leading-edge Z and trailing-edge Z at any spanwise fraction `frac` (0 = fuselage root, 1 = wingtip)
 * in aircraft local coordinates (-Z is nose, +Z is tail), matching the wing planform mesh!
 */
export function evaluateWingSpanStation(
  spec: AircraftSpec,
  aero: AircraftAeroGeometry,
  frac: number,
): { x: number; leadZ: number; trailZ: number; chordM: number; dihedralY: number } {
  const f = Math.max(0, Math.min(1, frac));
  const halfSpan = spec.wingspanM * 0.5;
  const x = f * halfSpan;
  const anchorZ = spec.lengthM * aero.wingAnchorZRatio;
  const dihedralY = x * Math.tan(aero.wingDihedralDeg * DEG);

  if (aero.wingPlanform === 'ogival_delta') {
    // Concorde double-curve S-shaped ogival leading edge
    const rootLeadZ = anchorZ - aero.wingRootChordM * 0.55;
    const tipLeadZ = rootLeadZ + halfSpan * Math.tan(aero.wingSweepDeg * DEG) * 1.05;
    // Ogival curve: steeper sweep inboard, sweeping gracefully outward then tightening at tip
    const ogiveCurve = 0.62 * f + 0.52 * f * f - 0.14 * f * f * f;
    const leadZ = rootLeadZ + (tipLeadZ - rootLeadZ) * ogiveCurve;
    const trailZ = anchorZ + aero.wingRootChordM * 0.45 + x * Math.tan(aero.wingTrailingSweepDeg * DEG);
    return { x, leadZ, trailZ: Math.max(leadZ + aero.wingTipChordM * 0.6, trailZ), chordM: Math.max(0.8, trailZ - leadZ), dihedralY };
  }

  if (aero.wingPlanform === 'chined_delta') {
    const rootLeadZ = anchorZ - aero.wingRootChordM * 0.52;
    const leadZ = rootLeadZ + x * Math.tan(aero.wingSweepDeg * DEG);
    const trailZ = anchorZ + aero.wingRootChordM * 0.48 + x * Math.tan(aero.wingTrailingSweepDeg * DEG);
    return { x, leadZ, trailZ: Math.max(leadZ + aero.wingTipChordM, trailZ), chordM: Math.max(1.0, trailZ - leadZ), dihedralY };
  }

  // Swept Airliner, Straight Tapered, Cropped Delta, and Stealth Diamond
  const rootLeadZ = anchorZ - aero.wingRootChordM * 0.46;
  const leadZ = rootLeadZ + x * Math.tan(aero.wingSweepDeg * DEG);
  const chordM = aero.wingRootChordM + (aero.wingTipChordM - aero.wingRootChordM) * f;
  // Blend trailing-edge sweep naturally with taper so tip chord matches exact spec
  const naturalTrailZ = leadZ + chordM;
  const sweptTrailZ = rootLeadZ + aero.wingRootChordM + x * Math.tan(aero.wingTrailingSweepDeg * DEG);
  const trailZ =
    aero.wingPlanform === 'stealth_diamond'
      ? Math.max(leadZ + aero.wingTipChordM * 0.75, sweptTrailZ)
      : naturalTrailZ;

  return {
    x,
    leadZ,
    trailZ,
    chordM: Math.max(0.4, trailZ - leadZ),
    dihedralY,
  };
}

/**
 * Pure aerodynamic control surface deflection solver.
 * Converts pilot stick/yoke/rudder/flaps/spoilers into authentic physical hinge rotations (radians).
 */
export function computeControlSurfaceDeflections(
  aero: AircraftAeroGeometry,
  inputs: ControlSurfaceInputs,
): ControlSurfaceDeflectionsRad {
  const pitch = Math.max(-1, Math.min(1, inputs.pitchInput));
  const roll = Math.max(-1, Math.min(1, inputs.rollInput));
  const yaw = Math.max(-1, Math.min(1, inputs.yawInput));
  const flaps = Math.max(0, Math.min(1, inputs.flaps));
  const isDelta = aero.wingPlanform === 'ogival_delta' || aero.wingPlanform === 'chined_delta';

  const maxAileron = 25 * DEG;
  const maxElev = 24 * DEG;
  const maxRudder = 28 * DEG;
  const maxFlap = isDelta ? 12 * DEG : 38 * DEG;
  const maxSpoiler = 48 * DEG;

  // Roll right (+1): right aileron deflects UP (-X rot for trailing flap), left aileron deflects DOWN (+X rot)
  // On tailless deltas (Concorde / SR-71), outboard surfaces act as elevons (mix pitch + roll!)
  const elevonPitchMix = isDelta ? -pitch * 18 * DEG : 0;
  const leftAileronRad = Math.max(-32 * DEG, Math.min(32 * DEG, roll * maxAileron + elevonPitchMix));
  const rightAileronRad = Math.max(-32 * DEG, Math.min(32 * DEG, -roll * maxAileron + elevonPitchMix));

  // Pitch up (+1): elevator trailing edge deflects UP (-rad in our trailing-edge local frame)
  const elevatorRad = -pitch * maxElev;

  const flapsAllowed = inputs.hasFlaps ?? !isDelta;
  const spoilersAllowed = inputs.hasSpoilers ?? (!isDelta && aero.id !== 'c172' && aero.id !== 'atr72' && aero.id !== 'c130');
  const effectiveFlaps = flapsAllowed ? flaps : 0;

  // Flaps pitch DOWN (+rad) and translate slightly aft (Fowler track); on deltas inboard elevons mix pitch
  const flapPitchRad = effectiveFlaps * maxFlap + (isDelta ? elevonPitchMix * 0.7 : 0);

  // Spoilers pop UP (-rad around leading-edge hinge) when deployed + differential roll-spoiler assist on swept jets!
  const baseSpoiler = spoilersAllowed && inputs.spoilers ? -maxSpoiler : 0;
  const rollAssistLeft =
    spoilersAllowed && aero.wingPlanform === 'swept_airliner' && roll < -0.18 ? roll * 18 * DEG : 0;
  const rollAssistRight =
    spoilersAllowed && aero.wingPlanform === 'swept_airliner' && roll > 0.18 ? -roll * 18 * DEG : 0;

  const leftSpoilerRad = Math.min(baseSpoiler, rollAssistLeft);
  const rightSpoilerRad = Math.min(baseSpoiler, rollAssistRight);

  // Rudder swings left/right around vertical fin hinge
  const rudderRad = yaw * maxRudder;

  // Concorde 4-position Nose & Visor (UP | VISOR | 5 | 12.5)
  let droopNoseRad = 0;
  let visorDeploy01 = 0;
  if (aero.hasDroopNose) {
    if (inputs.concordeNoseMode) {
      const kin = getConcordeNoseKinematics(inputs.concordeNoseMode);
      droopNoseRad = -kin.noseDroopDeg * DEG;
      visorDeploy01 = kin.visorDeploy01;
    } else {
      const droopActive = (inputs.gearDeploy ?? 0) > 0.3 || flaps > 0.1;
      droopNoseRad = droopActive ? -12.5 * DEG : 0;
      visorDeploy01 = droopActive ? 0 : 1;
    }
  }

  return {
    leftAileronRad,
    rightAileronRad,
    flapPitchRad,
    flapExtendFactor: effectiveFlaps,
    leftSpoilerRad,
    rightSpoilerRad,
    elevatorRad,
    rudderRad,
    droopNoseRad,
    visorDeploy01,
  };
}
