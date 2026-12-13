import type { AircraftId, AircraftSpec } from '../data/aircraft';

export type UnitSystem = 'standard' | 'metric';

export type ConcordeNoseMode = 'UP' | 'VISOR' | '5' | '12.5';

export const CONCORDE_NOSE_MODES: readonly ConcordeNoseMode[] = ['UP', 'VISOR', '5', '12.5'] as const;

export interface AircraftSystemsCapability {
  id: AircraftId;
  hasReverseThrust: boolean;
  hasApu: boolean;
  hasFlaps: boolean;
  hasSpoilers: boolean;
  hasDroopNoseVisor: boolean;
  /** Safe continuous skin temperature warning threshold (°C) */
  warningSkinTempC: number;
  /** Critical structural thermal limit (°C) — exceeding melts the airframe into molten liquid & explodes */
  maxSkinTempC: number;
  /** Primary airframe skin alloy label */
  skinMaterial: string;
}

const CAPABILITY_TABLE: Record<AircraftId, Omit<AircraftSystemsCapability, 'id'>> = {
  // Commercial Airliners (Aluminum-Lithium / CFRP: rev thrust, APU, flaps, spoilers)
  a320: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 92,
    maxSkinTempC: 122,
    skinMaterial: 'Al-Li 2024',
  },
  a321: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 92,
    maxSkinTempC: 122,
    skinMaterial: 'Al-Li 2024',
  },
  b737: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 90,
    maxSkinTempC: 120,
    skinMaterial: 'Al 2024-T3',
  },
  a350: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 102,
    maxSkinTempC: 134,
    skinMaterial: 'CFRP Composite',
  },
  b747: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 98,
    maxSkinTempC: 130,
    skinMaterial: 'Al 7075-T6',
  },
  b767: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 94,
    maxSkinTempC: 124,
    skinMaterial: 'Al 2024-T3',
  },
  b777: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 96,
    maxSkinTempC: 128,
    skinMaterial: 'Al-Li Alloy',
  },
  b787: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 104,
    maxSkinTempC: 136,
    skinMaterial: 'CFRP Composite',
  },
  a330: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 94,
    maxSkinTempC: 124,
    skinMaterial: 'Al-Li Alloy',
  },
  a340: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 95,
    maxSkinTempC: 126,
    skinMaterial: 'Al-Li Alloy',
  },
  a380: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 98,
    maxSkinTempC: 130,
    skinMaterial: 'GLARE / Al-Li',
  },
  g650: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 104,
    maxSkinTempC: 138,
    skinMaterial: 'Al-Li 2099',
  },

  // Propeller & Turboprop
  // Cessna 172: NO reverse thrust, NO APU, NO spoilers (has flaps)
  c172: {
    hasReverseThrust: false,
    hasApu: false,
    hasFlaps: true,
    hasSpoilers: false,
    hasDroopNoseVisor: false,
    warningSkinTempC: 72,
    maxSkinTempC: 98,
    skinMaterial: 'Al 2024 Sheet',
  },
  // ATR 72-600: Real aircraft has NO APU (uses Prop Brake / Hotel Mode or GPU) and NO speedbrake spoilers; has beta reverse props
  atr72: {
    hasReverseThrust: true,
    hasApu: false,
    hasFlaps: true,
    hasSpoilers: false,
    hasDroopNoseVisor: false,
    warningSkinTempC: 82,
    maxSkinTempC: 110,
    skinMaterial: 'Al / Kevlar',
  },
  // C-130J Hercules: Has GTC/APU and beta reverse propellers, NO wing spoilers
  c130: {
    hasReverseThrust: true,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: false,
    hasDroopNoseVisor: false,
    warningSkinTempC: 86,
    maxSkinTempC: 116,
    skinMaterial: 'Al 7075 Heavy',
  },

  // Military Fighters (No thrust reversers; F-16 has JFS/GPU instead of full electrical APU)
  f16: {
    hasReverseThrust: false,
    hasApu: false,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 195,
    maxSkinTempC: 255,
    skinMaterial: 'Al-Ti Frame',
  },
  f22: {
    hasReverseThrust: false,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 235,
    maxSkinTempC: 305,
    skinMaterial: 'Ti-6Al-4V / RAM',
  },
  su57: {
    hasReverseThrust: false,
    hasApu: true,
    hasFlaps: true,
    hasSpoilers: true,
    hasDroopNoseVisor: false,
    warningSkinTempC: 230,
    maxSkinTempC: 298,
    skinMaterial: 'Ti / Polymer RAM',
  },

  // Supersonic & Mach 3
  // Concorde: Thrust reverser buckets YES, NO APU (ground air/GPU only), NO flaps (elevons), NO spoilers, 4-pos Droop Nose + Visor!
  concorde: {
    hasReverseThrust: true,
    hasApu: false,
    hasFlaps: false,
    hasSpoilers: false,
    hasDroopNoseVisor: true,
    warningSkinTempC: 128,
    maxSkinTempC: 162,
    skinMaterial: 'Hiduminium RR.58',
  },
  // SR-71 Blackbird: NO reverse thrust, NO APU (AG330 start cart/GPU), NO flaps (elevons), NO spoilers, Titanium Beta-21S skin
  sr71: {
    hasReverseThrust: false,
    hasApu: false,
    hasFlaps: false,
    hasSpoilers: false,
    hasDroopNoseVisor: false,
    warningSkinTempC: 345,
    maxSkinTempC: 425,
    skinMaterial: 'Ti-Beta Titanium',
  },
};

export function getAircraftCapabilities(specOrId: AircraftSpec | AircraftId): AircraftSystemsCapability {
  const id: AircraftId = typeof specOrId === 'string' ? specOrId : specOrId.id;
  const row = CAPABILITY_TABLE[id] ?? CAPABILITY_TABLE.a320;
  return { id, ...row };
}

/**
 * Concorde authentic 4-position Nose & Visor lever kinematics:
 * - UP:    Visor raised (1.0), Nose 0° (supersonic cruise)
 * - VISOR: Visor lowered (0.0), Nose 0° (subsonic cruise / climb)
 * - 5:     Visor lowered (0.0), Nose drooped 5° (takeoff / initial approach)
 * - 12.5:  Visor lowered (0.0), Nose drooped 12.5° (final approach / landing)
 */
export function getConcordeNoseKinematics(mode: ConcordeNoseMode): {
  noseDroopDeg: number;
  visorDeploy01: number;
  label: string;
} {
  switch (mode) {
    case 'UP':
      return { noseDroopDeg: 0, visorDeploy01: 1, label: 'UP' };
    case 'VISOR':
      return { noseDroopDeg: 0, visorDeploy01: 0, label: 'VISOR' };
    case '5':
      return { noseDroopDeg: 5, visorDeploy01: 0, label: '5°' };
    case '12.5':
      return { noseDroopDeg: 12.5, visorDeploy01: 0, label: '12.5°' };
  }
}

// ============================================================
// UNIT SYSTEM CONVERSIONS (Standard Aviation vs Metric SI)
// ============================================================
export const KMH_PER_KT = 1.852;
export const M_PER_FT = 0.3048;
export const MS_PER_FPM = 0.00508; // 1 fpm = 0.3048 / 60 m/s
export const KM_PER_NM = 1.852;
export const INHG_PER_HPA = 0.0295299830714;

export function convertSpeedValue(knots: number, unit: UnitSystem): number {
  return unit === 'metric' ? knots * KMH_PER_KT : knots;
}

export function convertAltitudeValue(feet: number, unit: UnitSystem): number {
  return unit === 'metric' ? feet * M_PER_FT : feet;
}

export function convertVerticalSpeedValue(fpm: number, unit: UnitSystem): number {
  return unit === 'metric' ? fpm * MS_PER_FPM : fpm;
}

export function convertDistanceValue(nm: number, unit: UnitSystem): number {
  return unit === 'metric' ? nm * KM_PER_NM : nm;
}

/** Standard uses inHg (e.g. 29.92); Metric uses mb/hPa (e.g. 1013). */
export function convertBaroPressureValue(hpa: number, unit: UnitSystem): number {
  const safe = Number.isFinite(hpa) ? hpa : 1013.25;
  return unit === 'metric' ? safe : safe * INHG_PER_HPA;
}

export function formatBaroPressure(hpa: number, unit: UnitSystem, isStd = false): string {
  const effHpa = isStd ? 1013.25 : hpa;
  if (unit === 'metric') {
    const mb = Math.round(effHpa);
    return isStd ? `STD ${mb} mb` : `${mb} mb`;
  }
  const inhg = (effHpa * INHG_PER_HPA).toFixed(2);
  return isStd ? `STD ${inhg} inHg` : `${inhg} inHg`;
}

export function getUnitLabels(unit: UnitSystem): {
  speed: string;
  altitude: string;
  verticalSpeed: string;
  distance: string;
  pressure: string;
  shortLabel: string;
} {
  if (unit === 'metric') {
    return {
      speed: 'KM/H',
      altitude: 'M',
      verticalSpeed: 'M/S',
      distance: 'KM',
      pressure: 'mb',
      shortLabel: 'METRIC',
    };
  }
  return {
    speed: 'KT',
    altitude: 'FT',
    verticalSpeed: 'FPM',
    distance: 'NM',
    pressure: 'inHg',
    shortLabel: 'STD',
  };
}

export function formatSpeed(knots: number, unit: UnitSystem): string {
  const v = Math.round(convertSpeedValue(knots, unit));
  return `${v} ${unit === 'metric' ? 'KM/H' : 'KT'}`;
}

export function formatAltitude(feet: number, unit: UnitSystem): string {
  const v = Math.round(convertAltitudeValue(feet, unit));
  return `${v.toLocaleString()} ${unit === 'metric' ? 'M' : 'FT'}`;
}

export function formatVerticalSpeed(fpm: number, unit: UnitSystem): string {
  if (unit === 'metric') {
    const ms = convertVerticalSpeedValue(fpm, 'metric');
    const sign = ms > 0.05 ? '+' : '';
    return `${sign}${ms.toFixed(1)} M/S`;
  }
  const rounded = Math.round(fpm);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded} FPM`;
}

export function formatDistance(nm: number, unit: UnitSystem, decimals = 1): string {
  const v = convertDistanceValue(nm, unit);
  return `${v.toFixed(decimals)} ${unit === 'metric' ? 'KM' : 'NM'}`;
}

// ============================================================
// AERODYNAMIC SKIN TEMPERATURE & THERMAL MELTDOWN SOLVER
// ============================================================
export interface SkinThermalStepResult {
  skinTempC: number;
  targetRecoveryTempC: number;
  thermalRatio: number; // 0..1.2+ relative to maxSkinTempC
  warning: boolean;
  melted: boolean;
}

/**
 * Computes aerodynamic stagnation/skin heating:
 *   T_rec = T_oat_K * (1 + r * 0.2 * M^2) - 273.15   (turbulent recovery factor r = 0.89)
 * Adds realistic dense-air overspeed boundary-layer friction heating when exceeding structural Vmo/Mmo,
 * so flying far beyond design speed/Mach heats the skin past `maxSkinTempC` and melts the airframe!
 */
export function stepSkinTemperatureC(params: {
  currentSkinTempC: number;
  oatC: number;
  mach: number;
  iasKt: number;
  maxSpeedKt: number;
  maxMach: number;
  densitySigma: number;
  dt: number;
  capabilities: AircraftSystemsCapability;
}): SkinThermalStepResult {
  const { currentSkinTempC, oatC, mach, iasKt, maxSpeedKt, maxMach, densitySigma, dt, capabilities } = params;
  const oatK = Math.max(185, oatC + 273.15);
  const m = Math.max(0, mach);

  // Authentic aerodynamic boundary-layer recovery temperature (Concorde M2.02 @ -56.5°C -> ~126°C, SR-71 M3.2 @ -56.5°C -> ~316°C)
  const recoveryFactor = 0.89;
  const baseRecoveryC = oatK * (1 + recoveryFactor * 0.2 * m * m) - 273.15;

  // Additional severe aerodynamic friction / shock-layer heating when exceeding design envelope (overspeed dive / Mach exceedance)
  const machExceed = Math.max(0, m - maxMach * 1.03);
  const iasExceedRatio = Math.max(0, iasKt / Math.max(120, maxSpeedKt) - 1.04);
  const denseAirFactor = 0.45 + 0.85 * Math.max(0.05, densitySigma);
  const overspeedHeatC =
    (machExceed * machExceed * 420 + machExceed * 135 + iasExceedRatio * iasExceedRatio * 680 + iasExceedRatio * 170) *
    denseAirFactor;

  const targetRecoveryTempC = baseRecoveryC + overspeedHeatC;

  // Thermal inertia (heats faster at high speed/dense air, cools smoothly when slowing down)
  const thermalRate = targetRecoveryTempC > currentSkinTempC ? 0.34 : 0.22;
  const alpha = Math.min(1, Math.max(0, dt * thermalRate));
  const skinTempC = currentSkinTempC + (targetRecoveryTempC - currentSkinTempC) * alpha;

  const thermalRatio = Math.max(
    0,
    (skinTempC - Math.min(0, oatC)) / Math.max(40, capabilities.maxSkinTempC - Math.min(0, oatC)),
  );
  const warning = skinTempC >= capabilities.warningSkinTempC;
  const melted = skinTempC >= capabilities.maxSkinTempC;

  return {
    skinTempC,
    targetRecoveryTempC,
    thermalRatio,
    warning,
    melted,
  };
}

// ============================================================
// SMOOTH ROLLING-DIGIT MECHANICAL ODOMETER DRUM MATH
// ============================================================
export interface RollingDrumColumn {
  /** Current bottom/primary symbol string (e.g. '4', '20', '7') */
  currentLabel: string;
  /** Next symbol above it (rolling into view) */
  nextLabel: string;
  /** Previous symbol below it (for continuous wheel look) */
  prevLabel: string;
  /** Continuous vertical roll fraction in [0, 1): 0 = centered on currentLabel, 0.99 = almost shifted to nextLabel */
  scrollFrac: number;
  /** True if this is the fine/continuous rolling rightmost wheel */
  isFineDrum: boolean;
}

export interface RollingDrumDisplay {
  columns: RollingDrumColumn[];
  /** Optional decimal point index (inserts '.' after this column index, e.g. 0 for Mach X.XXX) */
  decimalAfterIndex?: number;
}

const CARRY_WINDOW = 0.14; // Smooth Geneva-wheel carry transfer over final 14% of lower wheel rotation

function smoothCarryFraction(lowerProgress: number): number {
  if (lowerProgress <= 1 - CARRY_WINDOW) return 0;
  const t = (lowerProgress - (1 - CARRY_WINDOW)) / CARRY_WINDOW;
  // Smoothstep easing for ultra-silky mechanical drum carry
  return t * t * (3 - 2 * t);
}

export type RollingDrumMode =
  | 'altimeter_20'
  | 'ias_1'
  | 'mach_0001'
  | 'radio_alt_1'
  | 'baro_inhg_001'
  | 'baro_mb_1';

/**
 * Pure smooth rolling-digit mechanical & digital drum solver!
 * Supports:
 * - altimeter_20:  step = 20    (10k, 1k, 100s + continuous 00/20/40/60/80 wheel)
 * - ias_1:         step = 1     (4 rolling digits: 0000..9999)
 * - mach_0001:     step = 0.001 (4 rolling digits: X.XXX)
 * - radio_alt_1:   step = 1     (4 rolling digits: 0000..9999 for AGL Radio Altimeter)
 * - baro_inhg_001: step = 0.01  (4 rolling digits: XX.XX for Standard inHg, e.g. 29.92)
 * - baro_mb_1:     step = 1     (4 rolling digits: XXXX for Metric mb/hPa, e.g. 1013)
 */
export function computeRollingDrumState(
  rawValue: number,
  mode: RollingDrumMode,
): RollingDrumDisplay {
  const val = Math.max(0, Number.isFinite(rawValue) ? rawValue : 0);

  if (mode === 'altimeter_20') {
    // Smallest division = 20 (rightmost wide drum cycles 00 -> 20 -> 40 -> 60 -> 80 -> 00)
    const step20Val = val / 20; // 1.0 = 20 units, 5.0 = 100 units
    const fineIndex = Math.floor(step20Val);
    const fineFrac = step20Val - fineIndex;
    const fineDigit = ((fineIndex % 5) + 5) % 5;
    const finePrev = (fineDigit + 4) % 5;
    const fineNext = (fineDigit + 1) % 5;
    const fineLabels = ['00', '20', '40', '60', '80'];

    // Hundreds drum carries smoothly as fine drum rolls from 80 -> 00 (val % 100 in [80..100))
    const hVal = val / 100;
    const hFloor = Math.floor(hVal);
    const hRem = hVal - hFloor;
    const hCarry = hRem > 0.8 ? (hRem - 0.8) / 0.2 : 0;
    const hSmooth = hCarry * hCarry * (3 - 2 * hCarry);
    const hDigit = ((hFloor % 10) + 10) % 10;

    // Thousands drum carries smoothly when hundreds is 9 and fine rolls 80 -> 00
    const thVal = val / 1000;
    const thFloor = Math.floor(thVal);
    const thDigit = ((thFloor % 10) + 10) % 10;
    const thCarry = hDigit === 9 ? hSmooth : 0;

    // Ten-thousands drum carries smoothly when thousands is 9, hundreds is 9, and fine rolls 80 -> 00
    const ttVal = val / 10000;
    const ttFloor = Math.floor(ttVal);
    const ttDigit = ((ttFloor % 10) + 10) % 10;
    const ttCarry = thDigit === 9 && hDigit === 9 ? hSmooth : 0;

    return {
      columns: [
        {
          prevLabel: String((ttDigit + 9) % 10),
          currentLabel: String(ttDigit),
          nextLabel: String((ttDigit + 1) % 10),
          scrollFrac: ttCarry,
          isFineDrum: false,
        },
        {
          prevLabel: String((thDigit + 9) % 10),
          currentLabel: String(thDigit),
          nextLabel: String((thDigit + 1) % 10),
          scrollFrac: thCarry,
          isFineDrum: false,
        },
        {
          prevLabel: String((hDigit + 9) % 10),
          currentLabel: String(hDigit),
          nextLabel: String((hDigit + 1) % 10),
          scrollFrac: hSmooth,
          isFineDrum: false,
        },
        {
          prevLabel: fineLabels[finePrev],
          currentLabel: fineLabels[fineDigit],
          nextLabel: fineLabels[fineNext],
          scrollFrac: fineFrac,
          isFineDrum: true,
        },
      ],
    };
  }

  if (mode === 'mach_0001') {
    // Smallest division = 0.001 (4 columns: M . d1 d2 d3)
    const scaled = val * 1000;
    return {
      columns: buildDecimalRollingColumns(scaled, 4),
      decimalAfterIndex: 0,
    };
  }

  if (mode === 'baro_inhg_001') {
    // Smallest division = 0.01 inHg (4 columns: XX.XX, e.g. 29.92)
    const scaled = val * 100;
    return {
      columns: buildDecimalRollingColumns(scaled, 4),
      decimalAfterIndex: 1,
    };
  }

  // IAS (step 1), Radio Altimeter (step 1), Baro mb/hPa (step 1): 4 rolling columns (0000..9999)
  return {
    columns: buildDecimalRollingColumns(val, 4),
  };
}

function buildDecimalRollingColumns(scaledValue: number, numDigits: number): RollingDrumColumn[] {
  const columns: RollingDrumColumn[] = [];
  for (let i = 0; i < numDigits; i++) {
    const placePow = Math.pow(10, numDigits - 1 - i);
    const isFine = i === numDigits - 1;
    const div = scaledValue / placePow;
    const floorVal = Math.floor(div);
    const digit = ((floorVal % 10) + 10) % 10;

    let scrollFrac = 0;
    if (isFine) {
      // Continuous smooth vertical rolling on the smallest-division drum
      scrollFrac = div - floorVal;
    } else {
      // Smooth Geneva carry when all lower digits are at 9 and fine wheel rolls through carry window
      const lowerRemainder = (scaledValue % placePow) / placePow; // 0..1
      const carryThreshold = 1 - (1 / placePow) * 1.0; // starts during the last single fine unit before rollover
      if (lowerRemainder > carryThreshold) {
        const localT = Math.min(1, Math.max(0, (lowerRemainder - carryThreshold) / Math.max(1e-6, 1 - carryThreshold)));
        scrollFrac = smoothCarryFraction(1 - CARRY_WINDOW + localT * CARRY_WINDOW);
      }
    }

    columns.push({
      prevLabel: String((digit + 9) % 10),
      currentLabel: String(digit),
      nextLabel: String((digit + 1) % 10),
      scrollFrac,
      isFineDrum: isFine,
    });
  }
  return columns;
}

// ============================================================
// PASSENGER WINDOW THERMAL TOUCH SENSATION PHYSICS
// ============================================================
export type WindowThermalLevel =
  | 'FREEZING'
  | 'COLD'
  | 'COOL'
  | 'NEUTRAL'
  | 'WARM'
  | 'HOT'
  | 'SCORCHING';

export interface PassengerWindowTouchResult {
  innerPaneTempC: number;
  innerPaneTempF: number;
  outerSkinTempC: number;
  oatC: number;
  cabinAirTempC: number;
  level: WindowThermalLevel;
  sensationTitle: string;
  sensationDesc: string;
  accentColor: 'cyan' | 'sky' | 'slate' | 'amber' | 'orange' | 'red';
  frostIntensity: number;
  heatGlowIntensity: number;
}

/**
 * Computes what a passenger feels when placing their palm on the inner acrylic/glass cabin window pane.
 * Multi-pane cabin windows insulate between cabin air (~22°C when packs/ECS active) and outer aerodynamic skin temperature:
 * - Subsonic FL350 (-56°C OAT, skin ~-26°C): inner pane feels ~4-6°C (cold & chilly with condensation/frost crystals)
 * - Concorde Mach 2.02 (skin ~126°C): inner pane feels ~53-56°C (famously warm to the touch!)
 * - Overspeed thermal exceedance: inner pane rises past 70°C -> scorching hot / painful to touch!
 */
export function computePassengerWindowTouchFeel(params: {
  skinTempC: number;
  oatC: number;
  mach: number;
  altFt: number;
  maxSkinTempC: number;
  cabinPressurized?: boolean;
  packsOn?: boolean;
}): PassengerWindowTouchResult {
  const {
    skinTempC,
    oatC,
    mach,
    altFt,
    maxSkinTempC,
    cabinPressurized = true,
    packsOn = true,
  } = params;

  const safeSkin = Number.isFinite(skinTempC) ? skinTempC : oatC;
  const safeOat = Number.isFinite(oatC) ? oatC : 15;
  const safeMach = Math.max(0, Number.isFinite(mach) ? mach : 0);

  // Cabin ambient air temperature (~22°C when ECS/packs active; drifts toward OAT if unpressurized/cold)
  const cabinAirTempC = cabinPressurized && packsOn
    ? 22
    : Math.max(-15, Math.min(35, 21 + (safeOat - 21) * (altFt > 8000 ? 0.45 : 0.25)));

  // Outer-to-inner pane thermal conduction/radiation coupling:
  // ~0.36 at subsonic cold soak, ~0.32 for thick supersonic heat-shielded multi-pane windows, rising if skin overheats
  const overheatFrac = Math.max(0, (safeSkin - maxSkinTempC * 0.8) / Math.max(20, maxSkinTempC * 0.2));
  const coupling = safeMach >= 1.2
    ? Math.min(0.58, 0.32 + overheatFrac * 0.18)
    : Math.min(0.52, 0.36 + overheatFrac * 0.14);

  const innerPaneTempC = cabinAirTempC + (safeSkin - cabinAirTempC) * coupling;
  const innerPaneTempF = innerPaneTempC * (9 / 5) + 32;

  let level: WindowThermalLevel;
  let sensationTitle: string;
  let sensationDesc: string;
  let accentColor: PassengerWindowTouchResult['accentColor'];

  if (innerPaneTempC <= 0) {
    level = 'FREEZING';
    sensationTitle = 'Đóng băng · Freezing Frost';
    sensationDesc = 'Kính lạnh cóng tê buốt đầu ngón tay, xuất hiện tinh thể băng mỏng quanh viền cửa sổ.';
    accentColor = 'cyan';
  } else if (innerPaneTempC < 10) {
    level = 'COLD';
    sensationTitle = 'Lạnh buốt · Chilly High-Alt Glass';
    sensationDesc = 'Cảm giác lạnh ngắt rõ rệt từ khí quyển tầng cao truyền qua lớp kính hành khách.';
    accentColor = 'sky';
  } else if (innerPaneTempC < 17) {
    level = 'COOL';
    sensationTitle = 'Mát lạnh · Cool Glass';
    sensationDesc = 'Mặt kính mát rượi khi đặt tay lên, dễ chịu trong suốt hành trình.';
    accentColor = 'sky';
  } else if (innerPaneTempC < 31) {
    level = 'NEUTRAL';
    sensationTitle = 'Nhiệt độ phòng · Comfortable';
    sensationDesc = 'Cửa sổ cân bằng nhiệt độ khoang hành khách, chạm vào thấy bình thường dễ chịu.';
    accentColor = 'slate';
  } else if (innerPaneTempC < 46) {
    level = 'WARM';
    sensationTitle = 'Ấm lên rõ rệt · Warm Glass';
    sensationDesc = 'Ma sát khí động học đang làm mặt kính ấm hẳn lên dưới lòng bàn tay.';
    accentColor = 'amber';
  } else if (innerPaneTempC < 64) {
    level = 'HOT';
    sensationTitle = 'Nóng rực (Siêu thanh) · Supersonic Hot';
    sensationDesc =
      safeMach >= 1.4
        ? 'Đúng chất Concorde Mach 2! Kính nóng như ly trà nóng do nhiệt ma sát siêu thanh bên ngoài.'
        : 'Mặt kính nóng rõ rệt, chỉ chạm được vài giây trước khi phải rụt tay lại.';
    accentColor = 'orange';
  } else {
    level = 'SCORCHING';
    sensationTitle = 'Bỏng rát! · Scorching Thermal Danger';
    sensationDesc = 'CẢNH BÁO: Kính nóng bỏng rát không thể chạm tay! Vỏ máy bay đang tiến sát ngưỡng nóng chảy.';
    accentColor = 'red';
  }

  const frostIntensity = Math.max(0, Math.min(1, (11 - innerPaneTempC) / 14));
  const heatGlowIntensity = Math.max(0, Math.min(1, (innerPaneTempC - 32) / 42));

  return {
    innerPaneTempC,
    innerPaneTempF,
    outerSkinTempC: safeSkin,
    oatC: safeOat,
    cabinAirTempC,
    level,
    sensationTitle,
    sensationDesc,
    accentColor,
    frostIntensity,
    heatGlowIntensity,
  };
}

// ============================================================
// PERSISTENT SCATTERED CRASH WRECKAGE STORAGE
// ============================================================
export interface PersistedDebrisChunk {
  dxM: number;
  dyM: number;
  dzM: number;
  sx: number;
  sy: number;
  sz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  colorHex: number;
  charred: boolean;
  molten: boolean;
}

export interface PersistedWreckageSite {
  id: string;
  lat: number;
  lon: number;
  aircraftId: string;
  aircraftName: string;
  cause: string;
  timestamp: number;
  melted: boolean;
  chunks: PersistedDebrisChunk[];
}

const WRECKAGE_STORAGE_KEY = 'aeroglobal_persisted_wreckage_v1';
export const MAX_PERSISTED_WRECKAGE_SITES = 14;

export function capWreckageSites(
  sites: PersistedWreckageSite[],
  maxSites = MAX_PERSISTED_WRECKAGE_SITES,
): PersistedWreckageSite[] {
  const dedup = new Map<string, PersistedWreckageSite>();
  for (const s of sites) {
    if (!s || !s.id || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    dedup.set(s.id, {
      ...s,
      chunks: Array.isArray(s.chunks) ? s.chunks.slice(0, 26) : [],
    });
  }
  return Array.from(dedup.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, maxSites);
}

export function loadPersistedWreckage(): PersistedWreckageSite[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(WRECKAGE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return capWreckageSites(parsed as PersistedWreckageSite[]);
  } catch {
    return [];
  }
}

export function savePersistedWreckageSites(sites: PersistedWreckageSite[]): PersistedWreckageSite[] {
  const capped = capWreckageSites(sites);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(WRECKAGE_STORAGE_KEY, JSON.stringify(capped));
    }
  } catch {
    // ignore storage quota errors
  }
  return capped;
}

export function appendPersistedWreckageSite(
  existing: PersistedWreckageSite[],
  newSite: PersistedWreckageSite,
): PersistedWreckageSite[] {
  return savePersistedWreckageSites([newSite, ...existing]);
}

// ============================================================
// ROLLING DIGITAL & MECHANICAL DRUM VERTICAL OFFSET POLARITY
// ============================================================
export interface RollingDigitOffsets {
  /** Y offset (downward positive) of the higher next digit (enters from TOP, slides DOWN on increase) */
  nextY: number;
  /** Y offset (downward positive) of the current digit (slides DOWN out bottom on increase) */
  currentY: number;
  /** Y offset (downward positive) of the lower prev digit (enters from BOTTOM, slides UP on decrease) */
  prevY: number;
}

/**
 * Single source of truth for vertical drum/digital rolling direction:
 * - Value INCREASES (scrollFrac 0 -> 1): digits move STRICTLY DOWNWARD (+Y), next digit enters from TOP.
 * - Value DECREASES (scrollFrac 1 -> 0): digits move STRICTLY UPWARD (-Y), prev digit enters from BOTTOM.
 */
export function computeRollingDigitOffsets(scrollFrac: number, rowStep: number): RollingDigitOffsets {
  const f = Math.min(1, Math.max(0, Number.isFinite(scrollFrac) ? scrollFrac : 0));
  const shift = f * rowStep;
  return {
    nextY: -rowStep + shift,
    currentY: shift,
    prevY: rowStep + shift,
  };
}

// ============================================================
// AIRCRAFT-FAMILY 3D COCKPIT CONTROL STICK / YOKE KINEMATICS
// ============================================================
export type CockpitControlStyle =
  | 'airbus-sidestick'
  | 'boeing-classic-yoke'
  | 'boeing-modern-yoke'
  | 'concorde-ramshorn'
  | 'gulfstream-myoke'
  | 'cessna-pushpull'
  | 'atr-yoke'
  | 'c130-wheel'
  | 'fighter-sidestick'
  | 'fighter-centerstick';

export function getCockpitControlStyle(aircraftId: AircraftId): CockpitControlStyle {
  switch (aircraftId) {
    case 'a320':
    case 'a321':
    case 'a330':
    case 'a340':
    case 'a350':
    case 'a380':
      return 'airbus-sidestick';
    case 'b737':
    case 'b747':
    case 'b767':
      return 'boeing-classic-yoke';
    case 'b777':
    case 'b787':
      return 'boeing-modern-yoke';
    case 'concorde':
      return 'concorde-ramshorn';
    case 'g650':
      return 'gulfstream-myoke';
    case 'c172':
      return 'cessna-pushpull';
    case 'atr72':
      return 'atr-yoke';
    case 'c130':
      return 'c130-wheel';
    case 'f16':
    case 'f22':
      return 'fighter-sidestick';
    case 'su57':
    case 'sr71':
      return 'fighter-centerstick';
    default:
      return 'boeing-classic-yoke';
  }
}

export interface ControlStickPose {
  /** Column/stick pitch rotation around +X (rad): positive tilts top toward +Z (BACK toward pilot on pull-up!) */
  pitchRotX: number;
  /** Stick roll tilt or yoke wheel roll rotation around +Z (rad): negative tilts/rotates RIGHT (clockwise) on right bank! */
  rollRotZ: number;
  /** Push-pull horizontal shaft travel along +Z (meters): positive pulls OUT toward pilot on pull-up! */
  pushPullZ: number;
  /** True for sidestick / centerstick where the whole shaft rolls; false for yoke where hub/wheel rotates independently */
  isStick: boolean;
}

/**
 * Computes physically authentic, non-inverted 3D cockpit stick/yoke deflections in right-handed cockpit space
 * (+X right, +Y up, -Z forward toward windshield, +Z aft toward pilot):
 * - pitchInput = +1 (pull back / Key S / nose UP):
 *     - Floor column / stick rotates +X (top pulls BACK toward +Z pilot!)
 *     - Panel push-pull yoke (Cessna 172) slides +Z (OUT toward pilot!)
 * - pitchInput = -1 (push forward / Key W / nose DOWN):
 *     - Floor column / stick rotates -X (top pushes FORWARD toward -Z windshield!)
 *     - Panel push-pull yoke slides -Z (IN toward panel!)
 * - rollInput = +1 (bank RIGHT / Key D):
 *     - Stick tilts RIGHT (+X -> rotation.z < 0)
 *     - Yoke wheel turns CLOCKWISE (left horn UP, right horn DOWN -> rotation.z < 0)
 */
export function computeControlStickPose(
  style: CockpitControlStyle,
  pitchInput: number,
  rollInput: number,
): ControlStickPose {
  const p = Math.max(-1, Math.min(1, Number.isFinite(pitchInput) ? pitchInput : 0));
  const r = Math.max(-1, Math.min(1, Number.isFinite(rollInput) ? rollInput : 0));

  if (style === 'cessna-pushpull') {
    return {
      pitchRotX: 0,
      rollRotZ: -r * 0.92,
      pushPullZ: p * 0.13,
      isStick: false,
    };
  }

  if (style === 'airbus-sidestick' || style === 'fighter-sidestick' || style === 'fighter-centerstick') {
    const pitchMax = style === 'fighter-sidestick' ? 0.24 : 0.34;
    const rollMax = style === 'fighter-sidestick' ? 0.28 : 0.38;
    return {
      pitchRotX: p * pitchMax,
      rollRotZ: -r * rollMax,
      pushPullZ: 0,
      isStick: true,
    };
  }

  // Floor-mounted yokes & wheels (Boeing, Concorde, Gulfstream, ATR, C-130)
  const wheelRollMax = style === 'c130-wheel' ? 0.85 : style === 'concorde-ramshorn' ? 0.72 : 0.78;
  return {
    pitchRotX: p * 0.3,
    rollRotZ: -r * wheelRollMax,
    pushPullZ: 0,
    isStick: false,
  };
}

// ============================================================
// PHYSICALLY-BASED GROUND-ONLY LANDING & TAXI LIGHT OPTICS
// (No visible mid-air 3D cone — ground footprint only!
//  Illuminance drops with illuminated ground area 1/A AND
//  atmospheric extinction / resistance e^(-sigma * R)!)
// ============================================================
export type GroundBeamKind = 'landing' | 'taxi';

export interface GroundLightProjectionParams {
  kind: GroundBeamKind;
  enabled: boolean;
  electricalPowerOn: boolean;
  /** Height of aircraft gear bottom above local ground/runway (meters) */
  aglM: number;
  /** Height of lamp bulb above aircraft gear bottom (meters) */
  lampHeightAboveGearM: number;
  /** Forward offset of lamp relative to aircraft center (meters, positive = ahead of CG) */
  lampForwardOffsetM: number;
  /** Aircraft nose pitch angle (degrees, positive = nose up) */
  pitchDeg: number;
  /** Aircraft roll angle (degrees) */
  rollDeg: number;
  /** Visibility in meters (e.g. 10000 clear, 800 dense fog/storm) */
  visibilityM: number;
  /** Precipitation intensity in mm/hr (rain/storm attenuation) */
  precipMm: number;
  /** Weather condition label */
  weatherCondition: 'CLEAR' | 'FEW' | 'SCATTERED' | 'OVERCAST' | 'RAIN' | 'STORM';
  /** Solar day factor 0 (night) .. 1 (bright midday) for ambient contrast */
  dayFactor: number;
}

export interface GroundLightProjectionResult {
  visible: boolean;
  /** Horizontal distance ahead of aircraft CG to center of illuminated ground ellipse (meters) */
  forwardDistM: number;
  /** 3D slant distance from lamp lens to ground hit point (meters) */
  slantRangeM: number;
  /** Lateral full width of ground light pool (meters) */
  widthM: number;
  /** Longitudinal full length of ground light pool along runway (meters) */
  lengthM: number;
  /** Illuminated elliptical area on the ground: pi * (width/2) * (length/2) (m^2) */
  areaM2: number;
  /** Beer-Lambert atmospheric transmission factor in (0, 1] after air/fog/rain resistance */
  atmosphericTransmission: number;
  /** Normalized surface luminance opacity in [0, 1] for ground decal shader/material */
  brightness: number;
  /** Synchronized ground-hugging PointLight intensity for illuminating nearby 3D objects */
  groundPointLightIntensity: number;
}

export function computeGroundLightProjection(
  params: GroundLightProjectionParams,
): GroundLightProjectionResult {
  const zero: GroundLightProjectionResult = {
    visible: false,
    forwardDistM: 0,
    slantRangeM: 0,
    widthM: 0,
    lengthM: 0,
    areaM2: 0,
    atmosphericTransmission: 0,
    brightness: 0,
    groundPointLightIntensity: 0,
  };

  if (!params.enabled || !params.electricalPowerOn) return zero;

  const isLanding = params.kind === 'landing';
  const maxAglM = isLanding ? 250 : 70;
  const aglM = Math.max(0, Number.isFinite(params.aglM) ? params.aglM : 0);
  if (aglM > maxAglM) return zero;

  const lampH = Math.max(0.45, params.lampHeightAboveGearM) + aglM;
  const beamDepDeg = isLanding ? 4.2 : 11.5;
  const halfAngleRad = ((isLanding ? 7.2 : 15.5) * Math.PI) / 180;

  // Effective downward grazing angle relative to horizontal ground
  const effectiveAngleDeg = beamDepDeg - params.pitchDeg;
  // If nose is pitched too high upward so beam points into sky, no ground area is illuminated!
  if (effectiveAngleDeg <= 0.6) return zero;

  // Bank angle slightly reduces effective vertical grazing projection onto level ground
  const rollCos = Math.max(0.2, Math.cos((Math.min(75, Math.abs(params.rollDeg)) * Math.PI) / 180));
  const alphaRad = Math.min(Math.PI * 0.46, (effectiveAngleDeg * Math.PI) / 180);
  const sinAlpha = Math.max(0.012, Math.sin(alphaRad));
  const tanAlpha = Math.max(0.012, Math.tan(alphaRad));

  const maxHorizDist = isLanding ? 920 : 180;
  const rawHorizDist = lampH / tanAlpha;
  if (rawHorizDist > maxHorizDist * 1.45) return zero;

  const horizFromLamp = Math.min(maxHorizDist, rawHorizDist);
  const slantRangeM = Math.hypot(lampH, horizFromLamp);

  // Elliptical ground footprint spread from beam divergence + grazing elongation
  const minHalfWidth = isLanding ? 5.2 : 3.6;
  const semiMinor = Math.max(minHalfWidth, slantRangeM * Math.tan(halfAngleRad));
  const grazingStretch = 1 / Math.max(0.14, sinAlpha);
  const semiMajor = Math.min(isLanding ? 220 : 62, Math.max(semiMinor * 1.6, semiMinor * grazingStretch));

  const widthM = semiMinor * 2;
  const lengthM = semiMajor * 2;
  const areaM2 = Math.PI * semiMinor * semiMajor;

  // Atmospheric resistance / extinction ("lực cản": air molecules + haze/fog + rain/storm droplets)
  const visM = Math.max(120, Number.isFinite(params.visibilityM) ? params.visibilityM : 10000);
  const precip = Math.max(0, Number.isFinite(params.precipMm) ? params.precipMm : 0);
  const condPenalty =
    params.weatherCondition === 'STORM'
      ? 0.0085
      : params.weatherCondition === 'RAIN'
        ? 0.0045
        : params.weatherCondition === 'OVERCAST'
          ? 0.0014
          : 0;
  // Koschmieder visibility extinction (3.0 / visibilityM) + baseline air scattering + rain/storm absorption
  const extinctionPerM = 3.0 / visM + 0.0018 + Math.min(0.025, precip * 0.0022) + condPenalty;
  const atmosphericTransmission = Math.exp(-extinctionPerM * slantRangeM);

  // Conservation of luminous flux: linear illuminance drops inversely with illuminated ground area (Phi / A)!
  const refAreaM2 = isLanding ? 480 : 150;
  const fluxScale = isLanding ? 1.35 : 0.78;
  const areaAttenuation = refAreaM2 / (areaM2 + refAreaM2 * 0.45);

  // Lambertian grazing incidence factor + bank attenuation
  const incidenceFactor = (0.38 + 0.62 * Math.min(1, sinAlpha * 3.2)) * (0.45 + 0.55 * rollCos);

  // Linear surface illuminance after area spread (1/A) and atmospheric resistance (e^(-sigma * R))
  const linearIlluminance = fluxScale * areaAttenuation * atmosphericTransmission * incidenceFactor;

  // Ambient daylight contrast (crisp vivid ground pool at night/dusk, subtle sheen in bright midday sun)
  const day = Math.max(0, Math.min(1, Number.isFinite(params.dayFactor) ? params.dayFactor : 0));
  const ambientContrast = 1.0 - day * 0.78;

  // Perceptual night-vision / camera exposure response (smoothly visible from ground through final approach)
  const perceptualBrightness =
    linearIlluminance > 0 ? Math.pow(Math.min(1.2, linearIlluminance), 0.58) * ambientContrast : 0;
  const brightness = Math.max(0, Math.min(0.92, perceptualBrightness));

  if (brightness < 0.01) return zero;

  return {
    visible: true,
    forwardDistM: params.lampForwardOffsetM + horizFromLamp,
    slantRangeM,
    widthM,
    lengthM,
    areaM2,
    atmosphericTransmission,
    brightness,
    groundPointLightIntensity: brightness * (isLanding ? 32 : 16),
  };
}


