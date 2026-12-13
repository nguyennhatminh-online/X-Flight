import { AircraftSpec } from '../data/aircraft';

export type PressurizationMode = 'AUTO' | 'MAN';

export type PressurizationStatus =
  | 'UNPRESSURIZED'
  | 'NORMAL'
  | 'HIGH_DIFF'
  | 'CRITICAL_OVERPRESS'
  | 'DECOMPRESS';

export interface AircraftPressurizationLimits {
  pressurized: boolean;
  /** Normal maximum operating cabin differential pressure (PSI) */
  maxOperatingDiffPsi: number;
  /** Automatic safety relief valve cracking pressure (PSI) */
  reliefValvePsi: number;
  /** Critical structural burst pressure — exceeding this causes explosive fuselage rupture! */
  criticalBurstDiffPsi: number;
  /** Nominal cruise cabin altitude held in AUTO mode (ft) */
  nominalCabinAltFt: number;
}

export interface AtmosphereSample {
  /** Outside Air Temperature (°C) at true altitude using live local surface temp + ISA lapse rate */
  oatC: number;
  /** Total Air Temperature (°C) including supersonic aerodynamic ram heating */
  tatC: number;
  /** Ambient static atmospheric pressure at true altitude (hPa) */
  ambientPressureHpa: number;
  /** Ambient static atmospheric pressure in PSI */
  ambientPressurePsi: number;
  /** Air density ratio sigma = rho / rho_ISA_SL (accounts for live OAT & QNH density altitude!) */
  densitySigma: number;
  /** Barometric altimeter indicated altitude (ft) based on pilot's selected QNH/STD setting */
  indicatedAltFt: number;
  /** Airframe icing severity 0..1 (peaks in visible moisture / cloud / rain with OAT -18°C..+2°C) */
  icingSeverity: number;
}

export interface PressurizationStepInput {
  currentCabinAltFt: number;
  trueAltFt: number;
  groundElevationFt: number;
  ambientPressurePsi: number;
  onGround: boolean;
  enginesRunning: boolean;
  apuRunning: boolean;
  mode: PressurizationMode;
  packsOn: boolean;
  /** 0% = fully closed (max cabin pressure build-up), 100% = fully open (dumps cabin pressure) */
  outflowValvePct: number;
  /** When true, safety relief valve is inhibited/failed allowing ΔP to exceed design limit to burst! */
  reliefValveOverride: boolean;
  /** Manual cabin climb/descent target in AUTO mode (optional override) */
  targetCabinAltFt?: number;
  dt: number;
}

export interface PressurizationStepResult {
  cabinAltFt: number;
  cabinVsFpm: number;
  cabinPressurePsi: number;
  pressDiffPsi: number;
  maxOperatingDiffPsi: number;
  criticalBurstDiffPsi: number;
  outflowValveEffectivePct: number;
  status: PressurizationStatus;
  /** True when differential pressure exceeds critical structural burst limit -> explosive fuselage rupture! */
  structuralExplosion: boolean;
  explosionReason: string | null;
}

const HPA_PER_PSI = 68.94757;
const STD_PRESSURE_HPA = 1013.25;
const FT_PER_HPA = 27.3;

export function hpaToInHg(hpa: number): number {
  return hpa * 0.029529983;
}

export function inHgToHpa(inHg: number): number {
  return inHg / 0.029529983;
}

/**
 * Returns realistic structural pressurization design limits per aircraft type.
 */
export function getAircraftPressurizationLimits(aircraft: AircraftSpec): AircraftPressurizationLimits {
  if (aircraft.id === 'c172') {
    return {
      pressurized: false,
      maxOperatingDiffPsi: 0,
      reliefValvePsi: 0,
      criticalBurstDiffPsi: 0,
      nominalCabinAltFt: 0,
    };
  }
  if (aircraft.id === 'concorde' || aircraft.id === 'g650') {
    return {
      pressurized: true,
      maxOperatingDiffPsi: 10.7,
      reliefValvePsi: 11.1,
      criticalBurstDiffPsi: 13.2,
      nominalCabinAltFt: 5600,
    };
  }
  if (aircraft.id === 'b787' || aircraft.id === 'a350') {
    return {
      pressurized: true,
      maxOperatingDiffPsi: 9.4,
      reliefValvePsi: 9.8,
      criticalBurstDiffPsi: 12.1,
      nominalCabinAltFt: 6000,
    };
  }
  if (aircraft.propulsion === 'military' || aircraft.id === 'sr71') {
    return {
      pressurized: true,
      maxOperatingDiffPsi: 5.5,
      reliefValvePsi: 6.0,
      criticalBurstDiffPsi: 8.2,
      nominalCabinAltFt: 14000,
    };
  }
  if (aircraft.propulsion === 'prop') {
    return {
      pressurized: true,
      maxOperatingDiffPsi: 6.3,
      reliefValvePsi: 6.7,
      criticalBurstDiffPsi: 8.6,
      nominalCabinAltFt: 7200,
    };
  }
  // Standard commercial jetliners (A320..A380, B737..B777)
  return {
    pressurized: true,
    maxOperatingDiffPsi: 8.6,
    reliefValvePsi: 9.0,
    criticalBurstDiffPsi: 11.4,
    nominalCabinAltFt: 7200,
  };
}

/**
 * Converts a pressure altitude (ft) to standard atmospheric pressure in PSI.
 */
export function altitudeFtToPressurePsi(altFt: number, seaLevelHpa = STD_PRESSURE_HPA): number {
  const clampedAlt = Math.max(-2000, Math.min(90000, altFt));
  let hpa: number;
  if (clampedAlt <= 36089) {
    hpa = seaLevelHpa * Math.pow(Math.max(0.05, 1 - 6.8756e-6 * clampedAlt), 5.2559);
  } else {
    const tropoHpa = seaLevelHpa * 0.223361;
    const deltaFt = clampedAlt - 36089;
    hpa = tropoHpa * Math.exp(-deltaFt / 20806);
  }
  return Math.max(0.15, hpa / HPA_PER_PSI);
}

/**
 * Inverse conversion: atmospheric pressure (PSI) -> equivalent cabin pressure altitude (ft).
 */
export function pressurePsiToAltitudeFt(pressurePsi: number, seaLevelHpa = STD_PRESSURE_HPA): number {
  const hpa = Math.max(10, pressurePsi * HPA_PER_PSI);
  const ratio = hpa / Math.max(850, seaLevelHpa);
  if (ratio >= 0.223361) {
    return (1 - Math.pow(ratio, 1 / 5.2559)) / 6.8756e-6;
  }
  const tropoHpa = seaLevelHpa * 0.223361;
  return 36089 - 20806 * Math.log(Math.max(0.01, hpa / tropoHpa));
}

/**
 * Computes real-time Outside Air Temperature (OAT), supersonic Total Air Temperature (TAT),
 * ambient barometric pressure, density-altitude air density ratio (sigma),
 * barometric indicated altitude (reflecting pilot's QNH/STD setting), and icing severity.
 */
export function computeAtmosphereSample(params: {
  trueAltFt: number;
  groundElevationFt: number;
  mach: number;
  surfaceTempC: number;
  qnhHpa: number;
  baroSettingHpa: number;
  baroStd: boolean;
  cloudCoverPct: number;
  precipMm: number;
  condition: string;
}): AtmosphereSample {
  const {
    trueAltFt,
    groundElevationFt,
    mach,
    surfaceTempC,
    qnhHpa,
    baroSettingHpa,
    baroStd,
    cloudCoverPct,
    precipMm,
    condition,
  } = params;

  const clampedAlt = Math.max(0, Math.min(90000, trueAltFt));
  const altAboveGroundFt = Math.max(0, clampedAlt - groundElevationFt);

  // Real ISA tropospheric lapse rate: -1.98 °C per 1,000 ft up to 36,089 ft tropopause
  const effectiveLapseAltFt = Math.min(36089, clampedAlt);
  const surfaceSeaLevelTempC = surfaceTempC + (groundElevationFt / 1000) * 1.98;
  let oatC = surfaceSeaLevelTempC - (effectiveLapseAltFt / 1000) * 1.98;
  if (clampedAlt > 36089) {
    // Stratosphere holds near -56.5°C with slight inversion above 65,000 ft (SR-71 altitude)
    const stratBase = Math.min(-52, Math.max(-68, oatC));
    oatC = clampedAlt > 65000 ? stratBase + ((clampedAlt - 65000) / 1000) * 0.3 : stratBase;
  }

  // Total Air Temperature (TAT): aerodynamic compression ram rise T_tot = T_sat * (1 + 0.2 * M^2)
  const oatK = Math.max(185, oatC + 273.15);
  const tatC = oatK * (1 + 0.2 * mach * mach) - 273.15;

  // Ambient static pressure from live sea-level QNH
  const safeQnh = Math.max(920, Math.min(1065, qnhHpa || STD_PRESSURE_HPA));
  const ambientPressurePsi = altitudeFtToPressurePsi(clampedAlt, safeQnh);
  const ambientPressureHpa = ambientPressurePsi * HPA_PER_PSI;

  // True Air Density Ratio sigma = (P / P0) * (T0 / T) — hot/low-pressure days reduce density!
  const densitySigma = Math.max(
    0.025,
    Math.min(1.25, (ambientPressureHpa / STD_PRESSURE_HPA) * (288.15 / oatK)),
  );

  // Authentic Barometric Altimeter Indicated Altitude:
  // Pilot sets baroSettingHpa (or STD 1013.25 hPa above transition altitude).
  // Error = (Selected Baro - True Local QNH) * 27.3 ft/hPa
  const activeBaroHpa = baroStd ? STD_PRESSURE_HPA : Math.max(920, Math.min(1065, baroSettingHpa || safeQnh));
  const baroDeltaFt = (activeBaroHpa - safeQnh) * FT_PER_HPA;
  const indicatedAltFt = Math.max(-500, trueAltFt + baroDeltaFt);

  // Structural icing forms in visible moisture (rain/storm/dense clouds between 1,000..24,000 ft) when OAT is -18°C..+2°C
  const inCloudBand =
    altAboveGroundFt > 400 &&
    clampedAlt < 26000 &&
    (precipMm > 0.1 || condition === 'RAIN' || condition === 'STORM' || (cloudCoverPct > 65 && clampedAlt > 2200 && clampedAlt < 16000));
  let icingSeverity = 0;
  if (inCloudBand && oatC <= 2 && oatC >= -20) {
    const tempPeak = 1 - Math.abs(oatC - -6) / 14;
    const moistureFactor = condition === 'STORM' ? 1.0 : precipMm > 0.2 ? 0.8 : 0.45;
    icingSeverity = Math.max(0, Math.min(1, tempPeak * moistureFactor));
  }

  return {
    oatC,
    tatC,
    ambientPressureHpa,
    ambientPressurePsi,
    densitySigma,
    indicatedAltFt,
    icingSeverity,
  };
}

/**
 * Advances the aircraft's cabin pressurization system (AUTO or MAN outflow valve control).
 * Tracks Cabin Altitude, Cabin V/S, and Differential Pressure (ΔP = P_cabin - P_ambient).
 * If ΔP exceeds critical structural burst pressure (`criticalBurstDiffPsi`), triggers explosive rupture!
 */
export function stepCabinPressurization(
  aircraft: AircraftSpec,
  input: PressurizationStepInput,
): PressurizationStepResult {
  const limits = getAircraftPressurizationLimits(aircraft);
  const dt = Math.max(0.001, Math.min(0.1, input.dt));

  if (!limits.pressurized) {
    return {
      cabinAltFt: input.trueAltFt,
      cabinVsFpm: 0,
      cabinPressurePsi: input.ambientPressurePsi,
      pressDiffPsi: 0,
      maxOperatingDiffPsi: 0,
      criticalBurstDiffPsi: 0,
      outflowValveEffectivePct: 100,
      status: 'UNPRESSURIZED',
      structuralExplosion: false,
      explosionReason: null,
    };
  }

  const bleedAvailable = input.packsOn && (input.enginesRunning || input.apuRunning);
  const currentCabinPsi = altitudeFtToPressurePsi(input.currentCabinAltFt);
  let nextCabinPsi = currentCabinPsi;
  let outflowEffPct = Math.max(0, Math.min(100, input.outflowValvePct));

  if (input.mode === 'AUTO') {
    if (input.onGround) {
      // On ground: outflow valve opens to equalize cabin to field elevation (0.0 - 0.1 PSI)
      outflowEffPct = 92;
      const targetPsi = input.ambientPressurePsi;
      nextCabinPsi += (targetPsi - currentCabinPsi) * Math.min(1, dt * 1.4);
    } else if (bleedAvailable) {
      // Automatic cabin altitude schedule: smoothly climbs cabin to nominal 6,000-7,200 ft while capping ΔP <= maxOperatingDiffPsi
      const desiredCabinAlt = Math.min(
        input.trueAltFt,
        Math.max(
          input.groundElevationFt,
          input.targetCabinAltFt ?? Math.min(limits.nominalCabinAltFt, input.trueAltFt * 0.24),
        ),
      );
      const schedulePsi = altitudeFtToPressurePsi(desiredCabinAlt);
      const maxAllowedPsi = input.ambientPressurePsi + limits.maxOperatingDiffPsi * 0.96;
      const targetPsi = Math.min(schedulePsi, maxAllowedPsi);
      const maxRatePsiPerSec = 0.085; // ~500 fpm comfortable cabin rate
      const delta = targetPsi - currentCabinPsi;
      const step = Math.sign(delta) * Math.min(Math.abs(delta), maxRatePsiPerSec * dt);
      nextCabinPsi = currentCabinPsi + step;
      // Modulate visible outflow valve position between 18%..65%
      const diffRatio = Math.max(0, (nextCabinPsi - input.ambientPressurePsi) / limits.maxOperatingDiffPsi);
      outflowEffPct = Math.max(12, Math.min(82, 72 - diffRatio * 52));
    } else {
      // Packs OFF in AUTO mode -> cabin slowly leaks/depressurizes toward ambient pressure
      outflowEffPct = 55;
      nextCabinPsi += (input.ambientPressurePsi - currentCabinPsi) * Math.min(1, dt * 0.18);
    }
  } else {
    // MANUAL PRESSURIZATION CONTROL:
    // Pilot directly commands outflow valve (0% = closed, 100% = full dump).
    // With bleed packs ON and outflow valve near closed (< 25%), packs pump pressure into the fuselage!
    const packInflowPsiSec = bleedAvailable ? 0.42 : 0;
    const diffNow = currentCabinPsi - input.ambientPressurePsi;
    // Outflow vent rate increases with valve opening and positive ΔP
    const ventFactor = (outflowEffPct / 100) * (outflowEffPct / 100) * 1.15 + 0.015;
    const outflowPsiSec = diffNow > -0.2 ? Math.max(0, diffNow + 0.35) * ventFactor * 0.38 : diffNow * 0.5;
    nextCabinPsi = Math.max(0.25, currentCabinPsi + (packInflowPsiSec - outflowPsiSec) * dt);

    // Safety relief valve (unless overridden by pilot!) vents excess pressure above reliefValvePsi
    if (!input.reliefValveOverride) {
      const maxReliefPsi = input.ambientPressurePsi + limits.reliefValvePsi;
      if (nextCabinPsi > maxReliefPsi) {
        nextCabinPsi = maxReliefPsi + (nextCabinPsi - maxReliefPsi) * Math.exp(-dt * 4.5);
      }
    }
  }

  // Negative pressure relief valve prevents fuselage crushing below -0.5 PSI during rapid descent
  if (nextCabinPsi < input.ambientPressurePsi - 0.5) {
    nextCabinPsi = input.ambientPressurePsi - 0.5;
  }

  const pressDiffPsi = nextCabinPsi - input.ambientPressurePsi;
  const nextCabinAltFt = Math.max(-4000, Math.min(65000, pressurePsiToAltitudeFt(nextCabinPsi)));
  const cabinVsFpm = ((nextCabinAltFt - input.currentCabinAltFt) / dt) * 60;

  // Determine warning / critical status & explosive overpressure rupture!
  let status: PressurizationStatus = 'NORMAL';
  let structuralExplosion = false;
  let explosionReason: string | null = null;

  if (pressDiffPsi >= limits.criticalBurstDiffPsi) {
    status = 'CRITICAL_OVERPRESS';
    structuralExplosion = true;
    explosionReason = `CRITICAL CABIN OVERPRESSURE EXPLOSION (ΔP ${pressDiffPsi.toFixed(1)} PSI exceeded burst limit ${limits.criticalBurstDiffPsi.toFixed(1)} PSI)`;
  } else if (pressDiffPsi >= limits.maxOperatingDiffPsi + 0.9) {
    status = 'CRITICAL_OVERPRESS';
  } else if (pressDiffPsi > limits.maxOperatingDiffPsi + 0.15) {
    status = 'HIGH_DIFF';
  } else if (nextCabinAltFt > 10500 && !input.onGround) {
    status = 'DECOMPRESS';
  }

  return {
    cabinAltFt: nextCabinAltFt,
    cabinVsFpm,
    cabinPressurePsi: nextCabinPsi,
    pressDiffPsi,
    maxOperatingDiffPsi: limits.maxOperatingDiffPsi,
    criticalBurstDiffPsi: limits.criticalBurstDiffPsi,
    outflowValveEffectivePct: outflowEffPct,
    status,
    structuralExplosion,
    explosionReason,
  };
}
