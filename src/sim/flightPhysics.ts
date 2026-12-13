import { AircraftSpec, getApproachSpeedKt } from '../data/aircraft';
import { AirportSpec, getGateParkingPosition, RunwaySpec } from '../data/airports';
import {
  computeAtmosphereSample,
  getAircraftPressurizationLimits,
  PressurizationMode,
  PressurizationStatus,
  stepCabinPressurization,
} from './atmosphereAndPressurization';
import {
  applyWorldYawDeg,
  extractBasisAndAngles,
  integrateBodyRates,
  quatFromHeadingPitchRoll,
} from './attitudeMath';
import { headingDeltaDeg, localMetersToLatLon, normalizeHeading } from './navigation';
import {
  ConcordeNoseMode,
  getAircraftCapabilities,
  getConcordeNoseKinematics,
  stepSkinTemperatureC,
} from './aircraftSystems';

export type SpawnMode = 'runway' | 'gate' | 'approach10nm' | 'satellite';

export interface WeatherState {
  windDirDeg: number;
  windSpeedKt: number;
  tempC: number;
  dewpointC: number;
  qnhHpa: number;
  visibilityM: number;
  cloudCoverPct: number;
  cloudCoverLowPct?: number;
  cloudCoverMidPct?: number;
  cloudCoverHighPct?: number;
  precipMm: number;
  rainMm?: number;
  weatherCode?: number;
  condition: 'CLEAR' | 'FEW' | 'SCATTERED' | 'OVERCAST' | 'RAIN' | 'STORM';
  metar: string;
  source: 'open-meteo' | 'fallback';
}

export interface FlightControlsInput {
  pitchInput: number; // -1 (nose down) to +1 (nose up)
  rollInput: number; // -1 (left wing down) to +1 (right wing down)
  yawInput: number; // -1 (left) to +1 (right)
  throttle: number; // 0..1 (manual throttle lever position)
  flaps: 0 | 1 | 2 | 3; // 0°, 10°, 20°, 30°
  gearDown: boolean;
  speedbrake: boolean;
  brakes: boolean;
  parkingBrake: boolean;
  /** Autopilot Master (Pitch/Alt + Roll/HDG/LNAV/ILS — does NOT control throttle!) */
  autopilot: boolean;
  /** Independent Autothrottle (A/T) — holds apTargetSpeedKt independently of AP */
  autothrottle: boolean;
  /** Independent ILS Approach Mode (LOC + 3° Glideslope) */
  ilsEnabled: boolean;
  apTargetHeadingDeg: number;
  apTargetAltFt: number;
  apTargetSpeedKt: number;
  apLnavBearingDeg?: number | null;
  apLnavTargetAltFt?: number | null;
  /** Live ILS guidance fed into flight physics when ilsEnabled is true */
  ilsCourseDeg?: number | null;
  ilsLocDots?: number;
  ilsGsDots?: number;
  ilsTargetAltFt?: number | null;
  ilsLocCaptured?: boolean;
  ilsGsCaptured?: boolean;
  ilsCrossTrackM?: number;
  ilsApproachDistNm?: number;
  ilsAutolandSupported?: boolean;
  ilsAutolandPhase?:
    | 'UNAVAILABLE'
    | 'STANDBY'
    | 'LAND_ARMED'
    | 'LAND_3'
    | 'FLARE'
    | 'ROLLOUT'
    | 'COMPLETE';
  /** Cold & Dark electrical & engine startup switches (Gate operations) */
  gpuConnected?: boolean;
  batteryOn?: boolean;
  apuRunning?: boolean;
  enginesRunning?: boolean;
  /** Local 3D mountain terrain height (meters above origin airport elevation) beneath the aircraft */
  localTerrainOffsetM?: number;
  /** Barometric altimeter setting (hPa) and STD 1013.25 hPa toggle */
  baroSettingHpa?: number;
  baroStd?: boolean;
  /** Cabin Pressurization controls */
  pressMode?: PressurizationMode;
  packsOn?: boolean;
  outflowValvePct?: number;
  reliefValveOverride?: boolean;
  targetCabinAltFt?: number;
  /** Persistent asymmetric structural damage from mid-air wing clips (Gol 1907-style) or SAM shrapnel */
  damageRollBiasDegSec?: number;
  damagePitchBiasDegSec?: number;
  damageDragPenalty?: number;
  /** Exterior & Cockpit aircraft light switches */
  lights?: AircraftLightsState;
  /** Thrust reversers engaged (only active on ground for aircraft supporting reverse thrust) */
  reverseThrust?: boolean;
  /** Concorde 4-position nose & visor selector: UP | VISOR | 5 | 12.5 */
  concordeNoseMode?: ConcordeNoseMode;
}

export interface AircraftLightsState {
  landing: boolean;
  taxi: boolean;
  strobe: boolean;
  beacon: boolean;
  nav: boolean;
  wingLogo: boolean;
  cabinPanel: boolean;
}

export function createDefaultAircraftLights(coldAndDark = false): AircraftLightsState {
  if (coldAndDark) {
    return {
      landing: false,
      taxi: false,
      strobe: false,
      beacon: false,
      nav: false,
      wingLogo: false,
      cabinPanel: false,
    };
  }
  return {
    landing: true,
    taxi: true,
    strobe: true,
    beacon: true,
    nav: true,
    wingLogo: true,
    cabinPanel: true,
  };
}

export interface FlightState {
  // World position relative to current origin airport in meters (East=+X, Up=+Y, South=+Z)
  x: number;
  y: number;
  z: number;
  // Geodetic coordinates
  lat: number;
  lon: number;
  originLat: number;
  originLon: number;
  groundElevationM: number;
  /** Current local terrain surface Y (meters above origin airport) */
  terrainHeightM: number;
  // Orientation (degrees derived from canonical 3D unit quaternion — zero pitch/roll clamps!)
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  inverted: boolean;
  // Rotational inertia rates (deg/s in aircraft body frame)
  pitchRateDegSec: number;
  rollRateDegSec: number;
  yawRateDegSec: number;
  // Kinematics (IAS, TAS, Ground Speed in knots & km/h)
  speedMs: number; // True Airspeed (m/s)
  iasKt: number; // Indicated Airspeed (kt)
  tasKt: number; // True Airspeed (kt)
  groundSpeedKt: number; // Actual horizontal ground speed (kt)
  groundSpeedKmh: number; // Actual horizontal ground speed (km/h)
  mach: number;
  sonicBoomActive: boolean;
  altFt: number;
  aglFt: number;
  prevAglFt: number;
  vsFpm: number;
  gForce: number;
  aoaDeg: number;
  // Status
  onGround: boolean;
  stalling: boolean;
  overspeed: boolean;
  crashed: boolean;
  crashReason: string | null;
  /** Remaining structural hull integrity 0..100% (reduced by clipping objects or impacts) */
  hullIntegrityPct: number;
  /** Cold & Dark / Electrical & Ground Power Status */
  coldAndDark: boolean;
  electricalPowerOn: boolean;
  gpuConnected: boolean;
  batteryOn: boolean;
  apuRunning: boolean;
  enginesRunning: boolean;
  gearDeploy: number; // 0..1 smooth animation state
  flapsDeploy: number; // 0..1
  spoilerDeploy: number; // 0..1
  engineN1Pct: number; // 0..102% (0 when Cold & Dark)
  /** Effective commanded throttle (reflects A/T when active, or manual lever when A/T off) */
  effectiveThrottle: number;
  distanceFlownNm: number;
  distanceFlownKm: number;
  flightTimeSec: number;
  // Real Atmosphere, OAT/TAT, Barometric Pressure & Cabin Pressurization Telemetry
  oatC: number;
  tatC: number;
  ambientPressureHpa: number;
  indicatedAltFt: number;
  baroSettingHpa: number;
  baroStd: boolean;
  cabinAltFt: number;
  cabinVsFpm: number;
  pressDiffPsi: number;
  pressMaxDiffPsi: number;
  pressCriticalBurstPsi: number;
  pressStatus: PressurizationStatus;
  outflowValveEffectivePct: number;
  icingSeverity: number;
  // Persistent aerodynamic damage bias from survivable mid-air clips / shrapnel
  damageRollBiasDegSec: number;
  damagePitchBiasDegSec: number;
  damageDragPenalty: number;
  // Water Ditching SAR State (5-minute rescue window before converting to normal crash)
  waterDitched: boolean;
  waterDepthM: number;
  waterSeaZone: string;
  waterDitchStartedMs: number | null;
  waterRescueExpiresMs: number | null;
  rescuedByCallsign: string | null;
  // Reverse Thrust, Aircraft Systems Capabilities, Aerodynamic Skin Temp & Concorde Nose/Visor
  reverseThrustActive: boolean;
  reverseThrustDeploy: number; // 0..1 smooth clamshell/sleeve deploy
  hasReverseThrust: boolean;
  hasApu: boolean;
  hasFlaps: boolean;
  hasSpoilers: boolean;
  skinTempC: number;
  warningSkinTempC: number;
  maxSkinTempC: number;
  skinThermalRatio: number; // 0..1.2+
  skinTempWarning: boolean;
  thermalMelted: boolean;
  concordeNoseMode: ConcordeNoseMode;
  concordeNoseDroopDeg: number;
  concordeVisorDeploy: number; // 1 = visor UP (supersonic), 0 = visor lowered
}

export const DEFAULT_WEATHER: WeatherState = {
  windDirDeg: 110,
  windSpeedKt: 8,
  tempC: 24,
  dewpointC: 18,
  qnhHpa: 1013,
  visibilityM: 10000,
  cloudCoverPct: 25,
  precipMm: 0,
  condition: 'FEW',
  metar: 'VVNB 111400Z 11008KT 9999 FEW025 24/18 Q1013 NOSIG',
  source: 'fallback',
};

const FT_PER_M = 3.28084;
const KT_PER_MS = 1.94384;
const KMH_PER_MS = 3.6;
const FPM_PER_MS = 196.8504;

export function createInitialFlightState(
  airport: AirportSpec,
  runway: RunwaySpec,
  _aircraft: AircraftSpec,
): FlightState {
  const hdgRad = (runway.headingDeg * Math.PI) / 180;
  const startOffsetFromCenter = -(runway.lengthM * 0.44);
  const startX = runway.offsetX + Math.sin(hdgRad) * startOffsetFromCenter;
  const startZ = runway.offsetZ - Math.cos(hdgRad) * startOffsetFromCenter;
  const geo = localMetersToLatLon(airport.lat, airport.lon, startX, startZ);

  const initQ = quatFromHeadingPitchRoll(runway.headingDeg, 0, 0);

  return {
    x: startX,
    y: 0,
    z: startZ,
    lat: geo.lat,
    lon: geo.lon,
    originLat: airport.lat,
    originLon: airport.lon,
    groundElevationM: airport.elevationFt / FT_PER_M,
    terrainHeightM: 0,
    headingDeg: runway.headingDeg,
    pitchDeg: 0,
    rollDeg: 0,
    qx: initQ.x,
    qy: initQ.y,
    qz: initQ.z,
    qw: initQ.w,
    inverted: false,
    pitchRateDegSec: 0,
    rollRateDegSec: 0,
    yawRateDegSec: 0,
    speedMs: 0,
    iasKt: 0,
    tasKt: 0,
    groundSpeedKt: 0,
    groundSpeedKmh: 0,
    mach: 0,
    sonicBoomActive: false,
    altFt: airport.elevationFt,
    aglFt: 0,
    prevAglFt: 0,
    vsFpm: 0,
    gForce: 1.0,
    aoaDeg: 0,
    onGround: true,
    stalling: false,
    overspeed: false,
    crashed: false,
    crashReason: null,
    hullIntegrityPct: 100,
    coldAndDark: false,
    electricalPowerOn: true,
    gpuConnected: false,
    batteryOn: true,
    apuRunning: false,
    enginesRunning: true,
    gearDeploy: 1,
    flapsDeploy: 0,
    spoilerDeploy: 0,
    engineN1Pct: 22,
    effectiveThrottle: 0,
    distanceFlownNm: 0,
    distanceFlownKm: 0,
    flightTimeSec: 0,
    ...createInitialAtmosphereFields(airport.elevationFt, _aircraft),
  };
}

function createInitialAtmosphereFields(altFt: number, aircraft: AircraftSpec, defaultNoseMode: ConcordeNoseMode = '12.5') {
  const limits = getAircraftPressurizationLimits(aircraft);
  const caps = getAircraftCapabilities(aircraft);
  const initOat = 24 - (Math.min(36089, altFt) / 1000) * 1.98;
  const noseKin = getConcordeNoseKinematics(defaultNoseMode);
  return {
    oatC: initOat,
    tatC: initOat,
    ambientPressureHpa: 1013.25 * Math.pow(Math.max(0.05, 1 - 6.8756e-6 * altFt), 5.2559),
    indicatedAltFt: altFt,
    baroSettingHpa: 1013,
    baroStd: false,
    cabinAltFt: altFt,
    cabinVsFpm: 0,
    pressDiffPsi: 0,
    pressMaxDiffPsi: limits.maxOperatingDiffPsi,
    pressCriticalBurstPsi: limits.criticalBurstDiffPsi,
    pressStatus: (limits.pressurized ? 'NORMAL' : 'UNPRESSURIZED') as PressurizationStatus,
    outflowValveEffectivePct: 92,
    icingSeverity: 0,
    damageRollBiasDegSec: 0,
    damagePitchBiasDegSec: 0,
    damageDragPenalty: 0,
    waterDitched: false,
    waterDepthM: 0,
    waterSeaZone: '',
    waterDitchStartedMs: null,
    waterRescueExpiresMs: null,
    rescuedByCallsign: null,
    reverseThrustActive: false,
    reverseThrustDeploy: 0,
    hasReverseThrust: caps.hasReverseThrust,
    hasApu: caps.hasApu,
    hasFlaps: caps.hasFlaps,
    hasSpoilers: caps.hasSpoilers,
    skinTempC: initOat,
    warningSkinTempC: caps.warningSkinTempC,
    maxSkinTempC: caps.maxSkinTempC,
    skinThermalRatio: 0,
    skinTempWarning: false,
    thermalMelted: false,
    concordeNoseMode: defaultNoseMode,
    concordeNoseDroopDeg: caps.hasDroopNoseVisor ? noseKin.noseDroopDeg : 0,
    concordeVisorDeploy: caps.hasDroopNoseVisor ? noseKin.visorDeploy01 : 0,
  };
}

/**
 * Spawns the aircraft parked at the Terminal Gate in full Cold & Dark state:
 * - Engines OFF (N1 = 0%), Battery OFF, APU OFF, GPU disconnected, Avionics DARK, Parking Brake SET.
 * - Pilot can call Ground Power Unit (GPU), turn on Battery/APU, and start engines before taxiing out!
 */
export function createGateColdAndDarkState(
  airport: AirportSpec,
  runway: RunwaySpec,
  _aircraft: AircraftSpec,
): FlightState {
  const gate = getGateParkingPosition(airport, runway);
  const geo = localMetersToLatLon(airport.lat, airport.lon, gate.x, gate.z);

  const gateQ = quatFromHeadingPitchRoll(gate.headingDeg, 0, 0);

  return {
    x: gate.x,
    y: 0,
    z: gate.z,
    lat: geo.lat,
    lon: geo.lon,
    originLat: airport.lat,
    originLon: airport.lon,
    groundElevationM: airport.elevationFt / FT_PER_M,
    terrainHeightM: 0,
    headingDeg: gate.headingDeg,
    pitchDeg: 0,
    rollDeg: 0,
    qx: gateQ.x,
    qy: gateQ.y,
    qz: gateQ.z,
    qw: gateQ.w,
    inverted: false,
    pitchRateDegSec: 0,
    rollRateDegSec: 0,
    yawRateDegSec: 0,
    speedMs: 0,
    iasKt: 0,
    tasKt: 0,
    groundSpeedKt: 0,
    groundSpeedKmh: 0,
    mach: 0,
    sonicBoomActive: false,
    altFt: airport.elevationFt,
    aglFt: 0,
    prevAglFt: 0,
    vsFpm: 0,
    gForce: 1.0,
    aoaDeg: 0,
    onGround: true,
    stalling: false,
    overspeed: false,
    crashed: false,
    crashReason: null,
    hullIntegrityPct: 100,
    coldAndDark: true,
    electricalPowerOn: false,
    gpuConnected: false,
    batteryOn: false,
    apuRunning: false,
    enginesRunning: false,
    gearDeploy: 1,
    flapsDeploy: 0,
    spoilerDeploy: 0,
    engineN1Pct: 0,
    effectiveThrottle: 0,
    distanceFlownNm: 0,
    distanceFlownKm: 0,
    flightTimeSec: 0,
    ...createInitialAtmosphereFields(airport.elevationFt, _aircraft),
  };
}

/**
 * Spawns the aircraft stabilized on a 3.0° ILS Final Approach at `distanceNm` (default 10.0 NM)
 * directly aligned with the selected runway centerline and glideslope, ready to fly over
 * Outer (4.0 NM), Middle (0.6 NM), and Inner (0.18 NM) Marker Beacons and PAPI-4 lights.
 */
export function createApproachFlightState(
  airport: AirportSpec,
  runway: RunwaySpec,
  aircraft: AircraftSpec,
  distanceNm = 10,
): FlightState {
  const hdgRad = (runway.headingDeg * Math.PI) / 180;
  const threshOffsetFromCenter = -(runway.lengthM * 0.42);
  const threshX = runway.offsetX + Math.sin(hdgRad) * threshOffsetFromCenter;
  const threshZ = runway.offsetZ - Math.cos(hdgRad) * threshOffsetFromCenter;

  const distM = Math.max(0.5, distanceNm) * 1852;
  const startX = threshX - Math.sin(hdgRad) * distM;
  const startZ = threshZ + Math.cos(hdgRad) * distM;
  const geo = localMetersToLatLon(airport.lat, airport.lon, startX, startZ);

  // Exact 3.0° glideslope height above threshold (with 50 ft TCH)
  const yM = distM * Math.tan((3.0 * Math.PI) / 180) + 50 / FT_PER_M;
  const aglFt = yM * FT_PER_M;
  const altFt = airport.elevationFt + aglFt;

  // Stabilized approach entry speed (~Vapp + 14 kt at 10 NM)
  const vAppKt = getApproachSpeedKt(aircraft);
  const startTasKt = Math.min(aircraft.cruiseSpeedKt * 0.85, vAppKt + (distanceNm >= 6 ? 14 : 4));
  const startSpeedMs = startTasKt / KT_PER_MS;
  const airDensitySigma = Math.max(0.04, Math.pow(Math.max(0.05, 1 - 6.8756e-6 * altFt), 4.2559));
  const iasKt = startTasKt * Math.sqrt(airDensitySigma);
  const speedOfSoundKt = Math.max(573, 661.5 - altFt * 0.0024);
  const initialClimbMs = -startSpeedMs * Math.sin((3.0 * Math.PI) / 180);

  const appQ = quatFromHeadingPitchRoll(runway.headingDeg, -2.9, 0);

  return {
    x: startX,
    y: yM,
    z: startZ,
    lat: geo.lat,
    lon: geo.lon,
    originLat: airport.lat,
    originLon: airport.lon,
    groundElevationM: airport.elevationFt / FT_PER_M,
    terrainHeightM: 0,
    headingDeg: runway.headingDeg,
    pitchDeg: -2.9,
    rollDeg: 0,
    qx: appQ.x,
    qy: appQ.y,
    qz: appQ.z,
    qw: appQ.w,
    inverted: false,
    pitchRateDegSec: 0,
    rollRateDegSec: 0,
    yawRateDegSec: 0,
    speedMs: startSpeedMs,
    iasKt,
    tasKt: startTasKt,
    groundSpeedKt: startTasKt,
    groundSpeedKmh: startSpeedMs * KMH_PER_MS,
    mach: startTasKt / speedOfSoundKt,
    sonicBoomActive: false,
    altFt,
    aglFt,
    prevAglFt: aglFt,
    vsFpm: initialClimbMs * FPM_PER_MS,
    gForce: 1.0,
    aoaDeg: 0,
    onGround: false,
    stalling: false,
    overspeed: false,
    crashed: false,
    crashReason: null,
    hullIntegrityPct: 100,
    coldAndDark: false,
    electricalPowerOn: true,
    gpuConnected: false,
    batteryOn: true,
    apuRunning: false,
    enginesRunning: true,
    gearDeploy: distanceNm <= 5.5 ? 1 : 0,
    flapsDeploy: getAircraftCapabilities(aircraft).hasFlaps ? (distanceNm <= 4.0 ? 1 : 2 / 3) : 0,
    spoilerDeploy: 0,
    engineN1Pct: 52,
    effectiveThrottle: 0.38,
    distanceFlownNm: 0,
    distanceFlownKm: 0,
    flightTimeSec: 0,
    ...createInitialAtmosphereFields(altFt, aircraft, distanceNm <= 5.5 ? '12.5' : '5'),
  };
}

/**
 * Realistic Commercial Airliner Aerodynamics & 6-DOF Kinematics:
 * - Aircraft-specific drag polar calibrated so every jet reaches its authentic cruise & max TAS/Mach
 * - Independent Autopilot (Pitch/Roll/LNAV/ILS), Autothrottle (A/T), and ILS Approach coupling
 * - True 3D Bank + Pull-Back turn coupling (pulling back while banked carves cleanly into the turn)
 * - ISA air density drop (separating IAS, TAS, Mach, Ground Speed), Ground Effect flare cushion
 * - Hard landing & gear-up hull loss detection
 */
export function stepFlightPhysics(
  state: FlightState,
  input: FlightControlsInput,
  aircraft: AircraftSpec,
  weather: WeatherState,
  rawDt: number,
): FlightState {
  if (state.crashed || state.waterDitched) return state;

  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  const next: FlightState = { ...state, prevAglFt: state.aglFt };
  next.flightTimeSec += dt;

  // Synchronize canonical 3D quaternion (preserves seamless 360° loops/rolls AND honors direct angle mutations)
  let q = { x: next.qx, y: next.qy, z: next.qz, w: next.qw };
  const qLen = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(qLen) || qLen < 0.5) {
    q = quatFromHeadingPitchRoll(next.headingDeg, next.pitchDeg, next.rollDeg);
  } else {
    const chk = extractBasisAndAngles(q, next.headingDeg);
    const rollDiffRaw = Math.abs(chk.rollDeg - next.rollDeg);
    const rollDiff = Math.min(rollDiffRaw, Math.abs(rollDiffRaw - 360));
    const pitchDiff = Math.abs(chk.pitchDeg - next.pitchDeg);
    const hdgDiff = Math.abs(headingDeltaDeg(chk.headingDeg, next.headingDeg));
    if (rollDiff > 1.5 || pitchDiff > 1.5 || (Math.abs(chk.pitchDeg) < 82 && hdgDiff > 1.5)) {
      q = quatFromHeadingPitchRoll(next.headingDeg, next.pitchDeg, next.rollDeg);
    }
  }
  const startBasis = extractBasisAndAngles(q, next.headingDeg);

  const autolandEngaged = Boolean(
    input.ilsEnabled &&
      input.autopilot &&
      input.ilsAutolandSupported &&
      (input.ilsAutolandPhase === 'LAND_ARMED' ||
        input.ilsAutolandPhase === 'LAND_3' ||
        input.ilsAutolandPhase === 'FLARE' ||
        input.ilsAutolandPhase === 'ROLLOUT' ||
        input.ilsAutolandPhase === 'COMPLETE'),
  );
  const autolandRollout = autolandEngaged && next.onGround;
  const autolandFlare = autolandEngaged && !next.onGround && input.ilsAutolandPhase === 'FLARE';

  const caps = getAircraftCapabilities(aircraft);
  next.hasReverseThrust = caps.hasReverseThrust;
  next.hasApu = caps.hasApu;
  next.hasFlaps = caps.hasFlaps;
  next.hasSpoilers = caps.hasSpoilers;
  next.warningSkinTempC = caps.warningSkinTempC;
  next.maxSkinTempC = caps.maxSkinTempC;

  // Smooth hydraulic/mechanical surfaces (strictly respecting aircraft systems: no flaps/spoilers on Concorde/SR-71, etc.)
  const gearTarget = input.gearDown ? 1 : 0;
  next.gearDeploy += (gearTarget - next.gearDeploy) * Math.min(1, dt * 1.4);
  const flapsTarget = caps.hasFlaps ? input.flaps / 3 : 0;
  next.flapsDeploy += (flapsTarget - next.flapsDeploy) * Math.min(1, dt * 1.8);
  const spoilerTarget = caps.hasSpoilers && (input.speedbrake || autolandRollout) ? 1 : 0;
  next.spoilerDeploy += (spoilerTarget - next.spoilerDeploy) * Math.min(1, dt * 3.0);

  // Concorde 4-position Nose & Visor kinematics (UP | VISOR | 5 | 12.5)
  if (caps.hasDroopNoseVisor) {
    const mode = input.concordeNoseMode ?? next.concordeNoseMode ?? '5';
    next.concordeNoseMode = mode;
    const kin = getConcordeNoseKinematics(mode);
    next.concordeNoseDroopDeg += (kin.noseDroopDeg - next.concordeNoseDroopDeg) * Math.min(1, dt * 2.4);
    next.concordeVisorDeploy += (kin.visorDeploy01 - next.concordeVisorDeploy) * Math.min(1, dt * 2.8);
  } else {
    next.concordeNoseDroopDeg = 0;
    next.concordeVisorDeploy = 0;
  }

  // 0. Electrical Bus, Cold & Dark, GPU & Engine Startup State (aircraft without APU require GPU/external air cart!)
  const gpuConn = Boolean(input.gpuConnected ?? state.gpuConnected) && next.onGround && next.speedMs < 1.5;
  const batOn = Boolean(input.batteryOn ?? state.batteryOn);
  const apuOn = caps.hasApu && Boolean(input.apuRunning ?? state.apuRunning) && (batOn || gpuConn || state.apuRunning);
  const engOn = Boolean(input.enginesRunning ?? state.enginesRunning);
  next.gpuConnected = gpuConn;
  next.batteryOn = batOn;
  next.apuRunning = apuOn;
  next.enginesRunning = engOn;
  next.electricalPowerOn = batOn || gpuConn || apuOn || engOn;
  next.coldAndDark = !next.electricalPowerOn && !engOn;

  // Reverse Thrust (only on aircraft supporting reversers, while on ground with engines running)
  const reverseCmd =
    caps.hasReverseThrust &&
    engOn &&
    next.onGround &&
    (Boolean(input.reverseThrust) || (autolandRollout && next.speedMs > 18));
  next.reverseThrustActive = reverseCmd;
  const revTarget = reverseCmd ? 1 : 0;
  next.reverseThrustDeploy += (revTarget - next.reverseThrustDeploy) * Math.min(1, dt * 3.8);

  // 1. Independent Autothrottle (A/T) — controls thrust whether AP is ON or OFF (and auto-retards in CAT III Flare/Rollout)
  let throttleCmd = engOn ? input.throttle : 0;
  if (!engOn || reverseCmd) {
    throttleCmd = 0;
  } else if (autolandRollout || (autolandFlare && next.aglFt < 28)) {
    // CAT III Autoland RETARD to idle just before touchdown and through rollout
    throttleCmd = 0;
  } else if (input.autothrottle && !input.parkingBrake) {
    const targetTasKt = Math.min(aircraft.maxSpeedKt, Math.max(aircraft.stallSpeedKt + 18, input.apTargetSpeedKt));
    const currentSpdKt = next.tasKt > 5 ? next.tasKt : next.iasKt;
    const spdErrKt = targetTasKt - currentSpdKt;
    // Feedforward cruise throttle + proportional speed error correction
    const speedRatio = Math.min(1, targetTasKt / Math.max(200, aircraft.maxSpeedKt));
    const baseThr = Math.min(0.98, Math.max(0.12, speedRatio * speedRatio * 0.92));
    throttleCmd = Math.max(0.02, Math.min(1, baseThr + spdErrKt * 0.018));
  }
  next.effectiveThrottle = throttleCmd;

  // 2. Independent Autopilot (AP Master) — controls Pitch & Roll (with CAT III Autoland Flare + Crosswind Crab)
  let pitchCmd = input.pitchInput;
  let rollCmd = input.rollInput;

  if (input.autopilot && next.electricalPowerOn && !next.onGround) {
    // Lateral channel priority: ILS LOC (if ILS enabled & captured) -> LNAV -> MCP Heading
    let desiredHdg = input.apTargetHeadingDeg;
    if (input.ilsEnabled && (input.ilsLocCaptured || autolandFlare) && input.ilsCourseDeg != null) {
      const locDots = input.ilsLocDots ?? 0;
      const crossTrackM = input.ilsCrossTrackM ?? 0;

      // Crosswind crab correction above 45 ft AGL; smooth decrab to runway heading below 45 ft AGL
      const windFromRad = (weather.windDirDeg * Math.PI) / 180;
      const courseRad = (input.ilsCourseDeg * Math.PI) / 180;
      const crosswindFromRightKt = weather.windSpeedKt * Math.sin(windFromRad - courseRad) * 0.55;
      const crabFullDeg =
        (Math.asin(Math.max(-0.32, Math.min(0.32, crosswindFromRightKt / Math.max(70, next.tasKt)))) * 180) /
        Math.PI;
      const crabBlend = autolandFlare ? Math.max(0, Math.min(1, (next.aglFt - 12) / 38)) : 1;

      const interceptDeg =
        autolandFlare
          ? Math.max(-8, Math.min(8, -crossTrackM * 0.35))
          : Math.max(-28, Math.min(28, -locDots * 14 - crossTrackM * 0.04));
      desiredHdg = normalizeHeading(input.ilsCourseDeg + interceptDeg + crabFullDeg * crabBlend);
    } else if (input.apLnavBearingDeg != null) {
      desiredHdg = input.apLnavBearingDeg;
    }

    const hdgErr = headingDeltaDeg(next.headingDeg, desiredHdg);
    const maxBank = autolandFlare ? 6 : input.ilsEnabled && input.ilsLocCaptured ? 20 : 28;
    const desiredBank = autolandFlare && next.aglFt < 18
      ? 0
      : Math.max(-maxBank, Math.min(maxBank, hdgErr * 1.15));
    // Shortest angular path back to desiredBank even if recovering from inverted flight
    let bankErr = desiredBank - next.rollDeg;
    while (bankErr > 180) bankErr -= 360;
    while (bankErr < -180) bankErr += 360;
    rollCmd = Math.max(-1, Math.min(1, bankErr * 0.085));

    // Vertical channel priority: CAT III Autoland FLARE -> ILS 3° G/S -> LNAV/MCP Altitude Hold
    let targetAltFt = input.apTargetAltFt;
    if (input.ilsEnabled && input.ilsGsCaptured && input.ilsTargetAltFt != null) {
      targetAltFt = input.ilsTargetAltFt;
    } else if (input.apLnavTargetAltFt != null) {
      targetAltFt = input.apLnavTargetAltFt;
    }

    const altErrFt = targetAltFt - next.altFt;
    let desiredPitch = Math.max(-10, Math.min(13, altErrFt * 0.0085));
    if (autolandFlare) {
      const gf = next.y < aircraft.wingspanM ? Math.max(0, 1 - next.y / aircraft.wingspanM) : 0;
      const targetSinkMs = -Math.max(1.12, Math.min(3.6, 1.1 + (next.aglFt / 60) * 2.5));
      const reqSin = Math.max(-0.14, Math.min(0.12, (targetSinkMs - gf * 1.85) / Math.max(32, next.speedMs)));
      desiredPitch = (Math.asin(reqSin) * 180) / Math.PI;
    } else if (input.ilsEnabled && input.ilsGsCaptured) {
      const gf = next.y < aircraft.wingspanM ? Math.max(0, 1 - next.y / aircraft.wingspanM) : 0;
      const nominalSinkMs = -next.speedMs * Math.sin((3.0 * Math.PI) / 180);
      const corrClimbMs = Math.max(-3.5, Math.min(3.5, altErrFt * 0.022));
      const targetClimbMs = Math.max(-6.5, Math.min(2.5, nominalSinkMs + corrClimbMs));
      const reqSin = Math.max(-0.16, Math.min(0.12, (targetClimbMs - gf * 1.85) / Math.max(35, next.speedMs)));
      desiredPitch = (Math.asin(reqSin) * 180) / Math.PI;
    }
    const pitchGain = autolandFlare ? 0.42 : 0.22;
    // Only apply vertical pitch command once wings are upright (prevent pulling inverted toward ground!)
    const uprightScale = Math.max(0, startBasis.up.y);
    pitchCmd = Math.max(-1, Math.min(1, (desiredPitch - next.pitchDeg) * pitchGain * uprightScale));
  }

  // Turbine N1 spool dynamics (spools to 0% when engines are OFF, 21..102% forward, or ~78% during Reverse Thrust)
  const spoolRate = !engOn ? 1.8 : aircraft.category === 'Superjumbo' ? 4.2 : 5.6;
  const targetN1 = !engOn ? 0 : reverseCmd ? 78 : 21 + throttleCmd * 81;
  next.engineN1Pct += (targetN1 - next.engineN1Pct) * Math.min(1, dt * spoolRate);
  const effectiveThrustRatio = engOn && !reverseCmd ? Math.max(0, (next.engineN1Pct - 20) / 82) : 0;

  // Real Atmosphere (Live Global Weather OAT/TAT, QNH/STD Barometric Pressure, Density Altitude & Icing)
  const clampedAltFt = Math.max(0, Math.min(86000, next.altFt));
  const groundElevFt = next.groundElevationM * FT_PER_M;
  const activeBaroSettingHpa = input.baroSettingHpa ?? next.baroSettingHpa ?? weather.qnhHpa ?? 1013;
  const activeBaroStd = Boolean(input.baroStd ?? next.baroStd);
  const atm = computeAtmosphereSample({
    trueAltFt: clampedAltFt,
    groundElevationFt: groundElevFt,
    mach: next.mach,
    surfaceTempC: weather.tempC,
    qnhHpa: weather.qnhHpa,
    baroSettingHpa: activeBaroSettingHpa,
    baroStd: activeBaroStd,
    cloudCoverPct: weather.cloudCoverPct,
    precipMm: weather.precipMm,
    condition: weather.condition,
  });
  next.oatC = atm.oatC;
  next.tatC = atm.tatC;
  next.ambientPressureHpa = atm.ambientPressureHpa;
  next.indicatedAltFt = atm.indicatedAltFt;
  next.baroSettingHpa = activeBaroSettingHpa;
  next.baroStd = activeBaroStd;
  next.icingSeverity = atm.icingSeverity;

  // Cabin Pressurization System (AUTO/MAN outflow valve, differential pressure ΔP, critical structural burst!)
  const pressRes = stepCabinPressurization(aircraft, {
    currentCabinAltFt: next.cabinAltFt,
    trueAltFt: clampedAltFt,
    groundElevationFt: groundElevFt,
    ambientPressurePsi: atm.ambientPressurePsi,
    onGround: next.onGround,
    enginesRunning: next.enginesRunning,
    apuRunning: next.apuRunning,
    mode: input.pressMode ?? 'AUTO',
    packsOn: input.packsOn ?? true,
    outflowValvePct: input.outflowValvePct ?? 45,
    reliefValveOverride: Boolean(input.reliefValveOverride),
    targetCabinAltFt: input.targetCabinAltFt,
    dt,
  });
  next.cabinAltFt = pressRes.cabinAltFt;
  next.cabinVsFpm = pressRes.cabinVsFpm;
  next.pressDiffPsi = pressRes.pressDiffPsi;
  next.pressMaxDiffPsi = pressRes.maxOperatingDiffPsi;
  next.pressCriticalBurstPsi = pressRes.criticalBurstDiffPsi;
  next.pressStatus = pressRes.status;
  next.outflowValveEffectivePct = pressRes.outflowValveEffectivePct;

  if (pressRes.structuralExplosion) {
    next.crashed = true;
    next.hullIntegrityPct = 0;
    next.crashReason =
      pressRes.explosionReason ??
      `CRITICAL CABIN OVERPRESSURE EXPLOSION (ΔP ${pressRes.pressDiffPsi.toFixed(1)} PSI)`;
    return next;
  }

  // Carry persistent aerodynamic damage bias (from survivable Gol 1907-style wing clips or SAM shrapnel)
  const dmgRollBias = input.damageRollBiasDegSec ?? next.damageRollBiasDegSec ?? 0;
  const dmgPitchBias = input.damagePitchBiasDegSec ?? next.damagePitchBiasDegSec ?? 0;
  const dmgDragPen = Math.max(0, Math.min(0.6, input.damageDragPenalty ?? next.damageDragPenalty ?? 0));
  next.damageRollBiasDegSec = dmgRollBias;
  next.damagePitchBiasDegSec = dmgPitchBias;
  next.damageDragPenalty = dmgDragPen;

  // Real density-altitude sigma (incorporates live surface OAT & QNH!)
  const airDensitySigma = atm.densitySigma;
  const sqrtSigma = Math.sqrt(airDensitySigma);

  // Flap-adjusted stall & rotation speeds (in IAS) — icing raises stall speed!
  const icingStallPenalty = 1 + atm.icingSeverity * 0.14;
  const flapBonusKt = next.flapsDeploy * Math.min(25, aircraft.stallSpeedKt * 0.24);
  const effectiveStallKt = Math.max(aircraft.stallSpeedKt * 0.72, (aircraft.stallSpeedKt - flapBonusKt) * icingStallPenalty);
  const effectiveVrKt = Math.max(aircraft.rotateSpeedKt * 0.78, aircraft.rotateSpeedKt - flapBonusKt * 0.65);

  // Ground Effect cushion when within 1 wingspan of runway
  const groundEffectFactor =
    !next.onGround && next.y < aircraft.wingspanM
      ? Math.max(0, 1 - next.y / aircraft.wingspanM)
      : 0;

  // Aircraft-Specific Calibrated Thrust & Drag Polar!
  const vMaxMs = aircraft.maxSpeedKt / KT_PER_MS;
  const kDrag = aircraft.maxThrustAccelMs2 / (vMaxMs * vMaxMs);
  const thrustAltScale = 0.45 + 0.55 * Math.pow(airDensitySigma, 0.45);
  const dragAltScale = 0.44 + 0.56 * airDensitySigma;

  // Afterburner boost for military fighters, Concorde, and SR-71 above 82% throttle
  const lowSpeedBoost = next.speedMs < 110 ? 1.2 : 1.0;
  const afterburnerBoost =
    aircraft.hasAfterburner && effectiveThrustRatio > 0.82
      ? aircraft.id === 'sr71'
        ? 1.55
        : 1.38
      : 1.0;
  const thrustAccel =
    aircraft.maxThrustAccelMs2 * effectiveThrustRatio * thrustAltScale * lowSpeedBoost * afterburnerBoost;

  const loadFactor = next.onGround ? 1 : Math.min(6.0, Math.max(1.0, Math.abs(next.gForce)));
  const damageAndIcingDragMult = 1 + dmgDragPen + atm.icingSeverity * 0.18;
  const parasiticDrag = kDrag * next.speedMs * next.speedMs * dragAltScale * damageAndIcingDragMult;
  const inducedDrag =
    next.onGround || next.speedMs < 20
      ? 0
      : ((loadFactor * loadFactor * 95) / (next.speedMs * next.speedMs + 1400)) * (1 - groundEffectFactor * 0.35);
  const gearDrag = next.gearDeploy * (kDrag * 0.65 + 0.00004) * next.speedMs * next.speedMs * dragAltScale;
  const flapDrag = next.flapsDeploy * (kDrag * 0.8 + 0.00005) * next.speedMs * next.speedMs * dragAltScale;
  const spoilerDrag = next.spoilerDeploy * (kDrag * 2.2 + 0.00014) * next.speedMs * next.speedMs * dragAltScale;
  const pitchGravityAccel = -9.81 * startBasis.forward.y * 0.72;

  let brakeDecel = 0;
  if (next.onGround) {
    const rollingFriction = 0.18;
    const autoBrake = autolandRollout ? 4.8 : 0;
    const wheelBrake = input.brakes || input.parkingBrake ? 8.0 : autoBrake;
    const groundSpoilers = next.spoilerDeploy * 3.4;
    const reverseThrustDecel =
      next.reverseThrustDeploy > 0.05
        ? Math.max(3.8, aircraft.maxThrustAccelMs2 * 0.65) * next.reverseThrustDeploy * thrustAltScale
        : 0;
    brakeDecel = rollingFriction + wheelBrake + groundSpoilers + reverseThrustDecel;
  }

  let netAccel =
    thrustAccel - parasiticDrag - inducedDrag - gearDrag - flapDrag - spoilerDrag + pitchGravityAccel;

  // Real local speed of sound a = sqrt(gamma * R * T_oat) in knots!
  const oatKelvin = Math.max(185, atm.oatC + 273.15);
  const speedOfSoundKt = Math.max(540, Math.sqrt(1.4 * 287.05 * oatKelvin) * KT_PER_MS);
  const maxMachTasKt = aircraft.maxMach * speedOfSoundKt * 1.04;
  const maxTasCapMs = Math.max(aircraft.maxSpeedKt * 1.04, maxMachTasKt) / KT_PER_MS;
  const minAirborneMs = Math.max(12, (aircraft.stallSpeedKt * 0.5) / KT_PER_MS);

  if (next.onGround) {
    if (input.parkingBrake && effectiveThrustRatio < 0.35 && next.speedMs < 2) {
      next.speedMs = 0;
    } else {
      netAccel -= brakeDecel;
      next.speedMs = Math.max(0, Math.min(maxTasCapMs, next.speedMs + netAccel * dt));
    }
  } else {
    next.speedMs = Math.max(minAirborneMs, Math.min(maxTasCapMs, next.speedMs + netAccel * dt));
  }

  // Separate TAS, IAS, and Mach properly
  next.tasKt = next.speedMs * KT_PER_MS;
  next.iasKt = next.tasKt * sqrtSigma;
  next.mach = next.tasKt / speedOfSoundKt;
  next.sonicBoomActive = next.mach >= 0.98 && !next.onGround;
  next.overspeed = next.tasKt > aircraft.maxSpeedKt * 1.07 || next.mach > aircraft.maxMach * 1.05;

  // Aerodynamic Skin Temperature & Structural Thermal Meltdown check
  const skinRes = stepSkinTemperatureC({
    currentSkinTempC: Number.isFinite(next.skinTempC) ? next.skinTempC : atm.oatC,
    oatC: atm.oatC,
    mach: next.mach,
    iasKt: next.iasKt,
    maxSpeedKt: aircraft.maxSpeedKt,
    maxMach: aircraft.maxMach,
    densitySigma: airDensitySigma,
    dt,
    capabilities: caps,
  });
  next.skinTempC = skinRes.skinTempC;
  next.skinThermalRatio = skinRes.thermalRatio;
  next.skinTempWarning = skinRes.warning;
  if (skinRes.melted) {
    next.thermalMelted = true;
    next.crashed = true;
    next.hullIntegrityPct = 0;
    next.crashReason = `THERMAL MELTDOWN — SKIN TEMP ${Math.round(skinRes.skinTempC)}°C EXCEEDED ${caps.maxSkinTempC}°C LIMIT (${caps.skinMaterial})`;
    return next;
  }

  // Rotational Dynamics with Realistic Inertia & True Bank + Pull-Back Turning
  const inertiaDamp = aircraft.category === 'Superjumbo' ? 3.5 : aircraft.category === 'Wide-body' ? 4.6 : 6.0;

  if (next.onGround) {
    // Nosewheel steering + rudder authority on runway (plus CAT III Autoland Rollout centerline tracking!)
    const steerEffectiveness = Math.min(1, next.speedMs / 7) * Math.max(0.3, 1 - next.iasKt / 175);
    let targetYawRate = (input.yawInput * 28 + rollCmd * 10) * steerEffectiveness;
    if (autolandRollout && input.ilsCourseDeg != null && next.speedMs > 1.0) {
      const desiredRolloutHdg = normalizeHeading(
        input.ilsCourseDeg - Math.max(-10, Math.min(10, (input.ilsCrossTrackM ?? 0) * 0.55)),
      );
      const rolloutErr = headingDeltaDeg(next.headingDeg, desiredRolloutHdg);
      targetYawRate = Math.max(-14, Math.min(14, rolloutErr * 1.8));
    }
    next.yawRateDegSec += (targetYawRate - next.yawRateDegSec) * Math.min(1, dt * 6);
    next.headingDeg = normalizeHeading(next.headingDeg + next.yawRateDegSec * dt);

    next.rollRateDegSec = 0;
    next.rollDeg += (0 - next.rollDeg) * Math.min(1, dt * 8);

    // Rotation at Vr
    if (next.iasKt >= effectiveVrKt * 0.78 && pitchCmd > 0.05) {
      const rotAuthority = Math.min(1, (next.iasKt - effectiveVrKt * 0.75) / 36);
      const targetPitchRate = pitchCmd * 15 * rotAuthority;
      next.pitchRateDegSec += (targetPitchRate - next.pitchRateDegSec) * Math.min(1, dt * inertiaDamp);
      next.pitchDeg = Math.min(16, Math.max(0, next.pitchDeg + next.pitchRateDegSec * dt));
    } else {
      next.pitchRateDegSec = 0;
      next.pitchDeg += (0 - next.pitchDeg) * Math.min(1, dt * 6);
    }

    // Lift-off check (true aerodynamic lift > weight)
    const liftRatio = (next.iasKt / effectiveVrKt) * (1 + next.pitchDeg * 0.048);
    if (next.iasKt >= effectiveVrKt * 0.9 && next.pitchDeg >= 3.0 && liftRatio >= 1.03) {
      next.onGround = false;
      next.y = Math.max(0.4, next.y + 0.5);
    } else {
      next.y = 0;
      next.vsFpm = 0;
      next.stalling = false;
      next.gForce = 1.0;
      next.aoaDeg = next.pitchDeg;
    }
    q = quatFromHeadingPitchRoll(next.headingDeg, next.pitchDeg, next.rollDeg);
  } else {
    // UNCONSTRAINED 360° 6-DOF QUATERNION BODY-FRAME AEROBATIC ATTITUDE PHYSICS!
    // Pulling stick back (pitchCmd > 0) ALWAYS pitches the nose toward aircraft body +Up (pilot's head):
    // - Upright (0° bank): nose pitches UP toward sky -> full 360° inside loop!
    // - Banked 90° right: nose carves RIGHT around horizon!
    // - Inverted (180° bank): nose pitches DOWN toward earth (Split-S!), while pushing forward climbs inverted!
    const qDynFactor = Math.min(1.25, Math.max(0.32, (next.iasKt / effectiveStallKt) * 0.95));
    const apActive = Boolean(input.autopilot && next.electricalPowerOn);
    const pitchMaxDegSec = apActive ? 26 : 48;
    const rollMaxDegSec = apActive ? 48 : 88;
    const targetPitchRate = pitchCmd * pitchMaxDegSec * aircraft.pitchAuthority * qDynFactor + dmgPitchBias;
    const targetRollRate = rollCmd * rollMaxDegSec * aircraft.rollAuthority * qDynFactor + dmgRollBias;
    const targetYawRate = input.yawInput * 14 * qDynFactor;

    next.pitchRateDegSec += (targetPitchRate - next.pitchRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.rollRateDegSec += (targetRollRate - next.rollRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.yawRateDegSec += (targetYawRate - next.yawRateDegSec) * Math.min(1, dt * 4.5);

    // Integrate pure local-body angular rates into unit quaternion (ZERO gimbal lock, ZERO pitch/roll clamp!)
    q = integrateBodyRates(q, next.pitchRateDegSec, next.rollRateDegSec, next.yawRateDegSec, dt);

    // Gentle upright dihedral self-leveling ONLY when nearly wings-level (|roll| < 18°) & stick centered
    const midBasis = extractBasisAndAngles(q, next.headingDeg);
    if (
      !apActive &&
      Math.abs(rollCmd) < 0.02 &&
      Math.abs(dmgRollBias) < 0.5 &&
      !midBasis.inverted &&
      Math.abs(midBasis.rollDeg) < 18 &&
      Math.abs(midBasis.pitchDeg) < 45
    ) {
      q = integrateBodyRates(q, 0, -midBasis.rollDeg * 0.14, 0, dt);
    }

    // Coordinated 1G horizontal bank turn component when upright (horizontal component of wing lift curves heading)
    if (midBasis.up.y > 0.15 && Math.abs(midBasis.pitchDeg) < 75) {
      const bankRad = (midBasis.rollDeg * Math.PI) / 180;
      const clampedBankRad = Math.max(-1.18, Math.min(1.18, bankRad));
      const coordinatedTurnDegSec =
        ((Math.tan(clampedBankRad) * 9.81 * 57.3) / Math.max(55, next.speedMs)) *
        Math.min(1, midBasis.up.y * 1.45);
      q = applyWorldYawDeg(q, coordinatedTurnDegSec * dt);
    }

    // Online weather turbulence (applied directly in body frame — no roll clamp)
    const turbScale = Math.max(0, (weather.windSpeedKt - 10) / 30) + (weather.condition === 'STORM' ? 0.6 : 0);
    let turbClimbMs = 0;
    if (turbScale > 0.05) {
      const wave = Math.sin(next.flightTimeSec * 3.7) * Math.cos(next.flightTimeSec * 1.9);
      turbClimbMs = wave * turbScale * 1.8;
      q = integrateBodyRates(q, 0, wave * turbScale * 3.0, 0, dt);
    }

    // Aerodynamic lift & stall check
    const speedLiftFactor = next.iasKt / effectiveStallKt;
    next.stalling = next.iasKt < effectiveStallKt * 1.03 && next.aglFt > 35;

    let finalBasis = extractBasisAndAngles(q, next.headingDeg);

    // Stall nose-drop toward ground if below stall speed
    if (speedLiftFactor < 1.0) {
      const stallDeficit = 1 - speedLiftFactor;
      // Pitch toward world -Y depending on upright vs inverted orientation
      const bodyStallPitch = finalBasis.up.y >= 0 ? -stallDeficit * 15 : stallDeficit * 15;
      q = integrateBodyRates(q, bodyStallPitch, 0, 0, dt);
      finalBasis = extractBasisAndAngles(q, next.headingDeg);
    }

    // True 3D vertical climb along body forward vector + ground effect + gravity deficit when banked/inverted
    let climbMs = finalBasis.forward.y * next.speedMs + groundEffectFactor * 1.85 + turbClimbMs;
    if (speedLiftFactor < 1.0) {
      climbMs -= (1 - speedLiftFactor) * 22;
    } else if (!apActive && finalBasis.up.y < 0.7 && Math.abs(finalBasis.pitchDeg) < 55) {
      // Natural gravity sag when knife-edge or inverted with neutral stick (can be countered with inverted push!)
      const invertedPushLift = finalBasis.up.y < 0 ? Math.max(0, -pitchCmd) * 5.2 : 0;
      const gravitySag = Math.max(0, (0.7 - finalBasis.up.y) * 2.4 - invertedPushLift);
      climbMs -= gravitySag;
    }

    // Service ceiling soft limit
    if (next.altFt > aircraft.ceilingFt && climbMs > 0) {
      climbMs *= 0.1;
    }

    next.y += climbMs * dt;
    next.vsFpm = climbMs * FPM_PER_MS;
    const flightPathDeg = (Math.atan2(climbMs, Math.max(10, next.speedMs)) * 180) / Math.PI;
    next.aoaDeg = Math.max(-24, Math.min(28, finalBasis.pitchDeg - flightPathDeg));
    next.gForce = Math.max(-4.5, Math.min(9.0, finalBasis.up.y + next.pitchRateDegSec * 0.085));

    // Touchdown / Ground & Mountainous Terrain Impact Check
    const terrainY = Math.max(0, input.localTerrainOffsetM ?? 0);
    next.terrainHeightM = terrainY;
    if (next.y <= terrainY) {
      const mountainImpact = terrainY > 8 && next.iasKt > 35;
      const hardImpact = next.vsFpm < -950;
      const gearUpCrash = next.gearDeploy < 0.7 && next.iasKt > 35;
      const badAttitude =
        finalBasis.inverted || Math.abs(finalBasis.rollDeg) > 22 || finalBasis.pitchDeg < -12 || finalBasis.pitchDeg > 24;

      if (mountainImpact || hardImpact || gearUpCrash || badAttitude) {
        next.y = terrainY;
        next.crashed = true;
        if (mountainImpact) {
          next.crashReason = `Controlled flight into mountainous terrain (+${Math.round(terrainY)}m elevation)`;
        } else if (gearUpCrash) {
          next.crashReason = 'Gear-up belly impact on terrain';
        } else if (hardImpact) {
          next.crashReason = `Excessive sink rate impact (${Math.round(next.vsFpm)} FPM)`;
        } else {
          next.crashReason = `Extreme impact attitude (Roll ${Math.round(finalBasis.rollDeg)}° / Pitch ${Math.round(finalBasis.pitchDeg)}°)`;
        }
      } else {
        // Safe Landing with smooth suspension settle
        next.y = terrainY;
        next.onGround = true;
        next.vsFpm = 0;
        next.pitchRateDegSec = 0;
        next.rollRateDegSec = 0;
        next.pitchDeg = Math.max(0, finalBasis.pitchDeg * 0.45);
        next.rollDeg = 0;
        next.headingDeg = finalBasis.headingDeg;
        next.stalling = false;
        q = quatFromHeadingPitchRoll(next.headingDeg, next.pitchDeg, 0);
      }
    }
  }

  // Write canonical quaternion and extracted display angles onto FlightState
  const outBasis = extractBasisAndAngles(q, next.headingDeg);
  next.qx = q.x;
  next.qy = q.y;
  next.qz = q.z;
  next.qw = q.w;
  next.headingDeg = outBasis.headingDeg;
  next.pitchDeg = outBasis.pitchDeg;
  next.rollDeg = outBasis.rollDeg;
  next.inverted = outBasis.inverted;

  // Horizontal integration & True Ground Speed (GS = |V_horiz + V_wind|) along exact 3D body forward vector!
  let windX = 0;
  let windZ = 0;
  if (!next.onGround) {
    const windToRad = ((weather.windDirDeg + 180) * Math.PI) / 180;
    const windMs = weather.windSpeedKt / KT_PER_MS;
    windX = Math.sin(windToRad) * windMs * 0.55;
    windZ = -Math.cos(windToRad) * windMs * 0.55;
  }

  const groundVx = outBasis.forward.x * next.speedMs + windX;
  const groundVz = outBasis.forward.z * next.speedMs + windZ;
  const groundSpeedMs = Math.hypot(groundVx, groundVz);
  next.groundSpeedKt = groundSpeedMs * KT_PER_MS;
  next.groundSpeedKmh = groundSpeedMs * KMH_PER_MS;

  const dx = groundVx * dt;
  const dz = groundVz * dt;
  next.x += dx;
  next.z += dz;

  const stepDistM = Math.hypot(dx, dz);
  next.distanceFlownNm += stepDistM / 1852;
  next.distanceFlownKm += stepDistM / 1000;

  const geo = localMetersToLatLon(next.originLat, next.originLon, next.x, next.z);
  next.lat = geo.lat;
  next.lon = geo.lon;
  const surfaceY = Math.max(0, input.localTerrainOffsetM ?? 0);
  next.terrainHeightM = surfaceY;
  next.aglFt = Math.max(0, (next.y - surfaceY) * FT_PER_M);
  next.altFt = Math.max(0, (next.groundElevationM + next.y) * FT_PER_M);

  return next;
}

/** Check mid-air collision against another aircraft in meters */
export function checkMidAirCollision(
  ownX: number,
  ownY: number,
  ownZ: number,
  otherX: number,
  otherY: number,
  otherZ: number,
  collisionRadiusM = 58,
): boolean {
  const dx = ownX - otherX;
  const dy = ownY - otherY;
  const dz = ownZ - otherZ;
  return dx * dx + dy * dy + dz * dz <= collisionRadiusM * collisionRadiusM;
}
