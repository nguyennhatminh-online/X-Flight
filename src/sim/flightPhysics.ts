import { AircraftSpec } from '../data/aircraft';
import { AirportSpec, RunwaySpec } from '../data/airports';
import { headingDeltaDeg, localMetersToLatLon, normalizeHeading } from './navigation';

export interface WeatherState {
  windDirDeg: number;
  windSpeedKt: number;
  tempC: number;
  dewpointC: number;
  qnhHpa: number;
  visibilityM: number;
  cloudCoverPct: number;
  precipMm: number;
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
  // Orientation (degrees)
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  // Rotational inertia rates (deg/s) for authentic airliner weight & damping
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
  gearDeploy: number; // 0..1 smooth animation state
  flapsDeploy: number; // 0..1
  spoilerDeploy: number; // 0..1
  engineN1Pct: number; // 18..102%
  /** Effective commanded throttle (reflects A/T when active, or manual lever when A/T off) */
  effectiveThrottle: number;
  distanceFlownNm: number;
  distanceFlownKm: number;
  flightTimeSec: number;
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

  return {
    x: startX,
    y: 0,
    z: startZ,
    lat: geo.lat,
    lon: geo.lon,
    originLat: airport.lat,
    originLon: airport.lon,
    groundElevationM: airport.elevationFt / FT_PER_M,
    headingDeg: runway.headingDeg,
    pitchDeg: 0,
    rollDeg: 0,
    pitchRateDegSec: 0,
    rollRateDegSec: 0,
    yawRateDegSec: 0,
    speedMs: 0,
    iasKt: 0,
    tasKt: 0,
    groundSpeedKt: 0,
    groundSpeedKmh: 0,
    mach: 0,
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
    gearDeploy: 1,
    flapsDeploy: 0,
    spoilerDeploy: 0,
    engineN1Pct: 22,
    effectiveThrottle: 0,
    distanceFlownNm: 0,
    distanceFlownKm: 0,
    flightTimeSec: 0,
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
  if (state.crashed) return state;

  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  const next: FlightState = { ...state, prevAglFt: state.aglFt };
  next.flightTimeSec += dt;

  // Smooth hydraulic/mechanical surfaces
  const gearTarget = input.gearDown ? 1 : 0;
  next.gearDeploy += (gearTarget - next.gearDeploy) * Math.min(1, dt * 1.4);
  const flapsTarget = input.flaps / 3;
  next.flapsDeploy += (flapsTarget - next.flapsDeploy) * Math.min(1, dt * 1.8);
  const spoilerTarget = input.speedbrake ? 1 : 0;
  next.spoilerDeploy += (spoilerTarget - next.spoilerDeploy) * Math.min(1, dt * 3.0);

  // 1. Independent Autothrottle (A/T) — controls thrust whether AP is ON or OFF (including TO/GA on runway)
  let throttleCmd = input.throttle;
  if (input.autothrottle && !input.parkingBrake) {
    const targetTasKt = Math.min(aircraft.maxSpeedKt, Math.max(aircraft.stallSpeedKt + 20, input.apTargetSpeedKt));
    const currentSpdKt = next.tasKt > 5 ? next.tasKt : next.iasKt;
    const spdErrKt = targetTasKt - currentSpdKt;
    // Feedforward cruise throttle + proportional speed error correction
    const speedRatio = Math.min(1, targetTasKt / Math.max(200, aircraft.maxSpeedKt));
    const baseThr = Math.min(0.98, Math.max(0.12, speedRatio * speedRatio * 0.92));
    throttleCmd = Math.max(0.05, Math.min(1, baseThr + spdErrKt * 0.016));
  }
  next.effectiveThrottle = throttleCmd;

  // 2. Independent Autopilot (AP Master) — controls Pitch & Roll (never touches throttle!)
  let pitchCmd = input.pitchInput;
  let rollCmd = input.rollInput;

  if (input.autopilot && !next.onGround) {
    // Lateral channel priority: ILS LOC (if ILS enabled & captured) -> LNAV -> MCP Heading
    let desiredHdg = input.apTargetHeadingDeg;
    if (input.ilsEnabled && input.ilsLocCaptured && input.ilsCourseDeg != null) {
      const locDots = input.ilsLocDots ?? 0;
      desiredHdg = normalizeHeading(input.ilsCourseDeg - locDots * 14);
    } else if (input.apLnavBearingDeg != null) {
      desiredHdg = input.apLnavBearingDeg;
    }

    const hdgErr = headingDeltaDeg(next.headingDeg, desiredHdg);
    const maxBank = input.ilsEnabled && input.ilsLocCaptured ? 22 : 28;
    const desiredBank = Math.max(-maxBank, Math.min(maxBank, hdgErr * 1.15));
    rollCmd = Math.max(-1, Math.min(1, (desiredBank - next.rollDeg) * 0.075));

    // Vertical channel priority: ILS G/S (if ILS enabled & captured) -> LNAV/MCP Altitude Hold
    let targetAltFt = input.apTargetAltFt;
    if (input.ilsEnabled && input.ilsGsCaptured && input.ilsTargetAltFt != null) {
      targetAltFt = input.ilsTargetAltFt;
    } else if (input.apLnavTargetAltFt != null) {
      targetAltFt = input.apLnavTargetAltFt;
    }

    const altErrFt = targetAltFt - next.altFt;
    let desiredPitch = Math.max(-10, Math.min(13, altErrFt * 0.0085));
    if (input.ilsEnabled && input.ilsGsCaptured) {
      const gsDots = input.ilsGsDots ?? 0;
      // Follow 3° glideslope pitch (-3° nominal adjusted by G/S dots) + flare near runway
      desiredPitch = next.aglFt < 45 ? 3.5 : Math.max(-7.5, Math.min(4, -2.5 - gsDots * 1.6));
    }
    pitchCmd = Math.max(-1, Math.min(1, (desiredPitch - next.pitchDeg) * 0.16));
  }

  // Turbine N1 spool dynamics
  const spoolRate = aircraft.category === 'Superjumbo' ? 4.2 : 5.6;
  const targetN1 = 21 + throttleCmd * 81;
  next.engineN1Pct += (targetN1 - next.engineN1Pct) * Math.min(1, dt * spoolRate);
  const effectiveThrustRatio = Math.max(0, (next.engineN1Pct - 20) / 82);

  // International Standard Atmosphere (ISA) air density ratio sigma = rho / rho0
  const clampedAltFt = Math.max(0, Math.min(62000, next.altFt));
  const airDensitySigma = Math.max(0.11, Math.pow(1 - 6.8756e-6 * clampedAltFt, 4.2559));
  const sqrtSigma = Math.sqrt(airDensitySigma);

  // Flap-adjusted stall & rotation speeds (in IAS)
  const flapBonusKt = next.flapsDeploy * 25;
  const effectiveStallKt = Math.max(82, aircraft.stallSpeedKt - flapBonusKt);
  const effectiveVrKt = Math.max(105, aircraft.rotateSpeedKt - flapBonusKt * 0.65);

  // Ground Effect cushion when within 1 wingspan of runway
  const groundEffectFactor =
    !next.onGround && next.y < aircraft.wingspanM
      ? Math.max(0, 1 - next.y / aircraft.wingspanM)
      : 0;

  // Aircraft-Specific Calibrated Thrust & Drag Polar!
  // Every aircraft reaches its authentic maxSpeedKt / cruiseSpeedKt (e.g., A320 ~470 KT, B747 ~533 KT, Concorde ~1180 KT / Mach 2.04)
  const vMaxMs = aircraft.maxSpeedKt / KT_PER_MS;
  const kDrag = aircraft.maxThrustAccelMs2 / (vMaxMs * vMaxMs);
  const thrustAltScale = 0.45 + 0.55 * Math.pow(airDensitySigma, 0.45);
  const dragAltScale = 0.44 + 0.56 * airDensitySigma;

  // Concorde reheat/afterburner boost above 82% throttle; crisp low-speed jet acceleration for all aircraft
  const lowSpeedBoost = next.speedMs < 110 ? 1.2 : 1.0;
  const afterburnerBoost = aircraft.id === 'concorde' && effectiveThrustRatio > 0.82 ? 1.38 : 1.0;
  const thrustAccel =
    aircraft.maxThrustAccelMs2 * effectiveThrustRatio * thrustAltScale * lowSpeedBoost * afterburnerBoost;

  const bankRadPrev = (next.rollDeg * Math.PI) / 180;
  const loadFactor = next.onGround ? 1 : Math.min(3.5, 1 / Math.max(0.35, Math.cos(bankRadPrev)));
  const parasiticDrag = kDrag * next.speedMs * next.speedMs * dragAltScale;
  const inducedDrag =
    next.onGround || next.speedMs < 25
      ? 0
      : ((loadFactor * loadFactor * 95) / (next.speedMs * next.speedMs + 1400)) * (1 - groundEffectFactor * 0.35);
  const gearDrag = next.gearDeploy * (kDrag * 0.65 + 0.00004) * next.speedMs * next.speedMs * dragAltScale;
  const flapDrag = next.flapsDeploy * (kDrag * 0.8 + 0.00005) * next.speedMs * next.speedMs * dragAltScale;
  const spoilerDrag = next.spoilerDeploy * (kDrag * 2.2 + 0.00014) * next.speedMs * next.speedMs * dragAltScale;
  const pitchGravityAccel = -9.81 * Math.sin((next.pitchDeg * Math.PI) / 180) * 0.72;

  let brakeDecel = 0;
  if (next.onGround) {
    const rollingFriction = 0.18;
    const wheelBrake = input.brakes || input.parkingBrake ? 8.0 : 0;
    const groundSpoilers = next.spoilerDeploy * 3.4;
    brakeDecel = rollingFriction + wheelBrake + groundSpoilers;
  }

  let netAccel =
    thrustAccel - parasiticDrag - inducedDrag - gearDrag - flapDrag - spoilerDrag + pitchGravityAccel;

  const speedOfSoundKt = Math.max(573, 661.5 - clampedAltFt * 0.0024);
  const maxMachTasKt = aircraft.maxMach * speedOfSoundKt * 1.04;
  const maxTasCapMs = (Math.max(aircraft.maxSpeedKt * 1.04, maxMachTasKt)) / KT_PER_MS;

  if (next.onGround) {
    if (input.parkingBrake && effectiveThrustRatio < 0.35 && next.speedMs < 2) {
      next.speedMs = 0;
    } else {
      netAccel -= brakeDecel;
      next.speedMs = Math.max(0, Math.min(maxTasCapMs, next.speedMs + netAccel * dt));
    }
  } else {
    next.speedMs = Math.max(25, Math.min(maxTasCapMs, next.speedMs + netAccel * dt));
  }

  // Separate TAS, IAS, and Mach properly
  next.tasKt = next.speedMs * KT_PER_MS;
  next.iasKt = next.tasKt * sqrtSigma;
  next.mach = next.tasKt / speedOfSoundKt;
  next.overspeed = next.tasKt > aircraft.maxSpeedKt * 1.07 || next.mach > aircraft.maxMach * 1.05;

  // Rotational Dynamics with Realistic Inertia & True Bank + Pull-Back Turning
  const inertiaDamp = aircraft.category === 'Superjumbo' ? 3.5 : aircraft.category === 'Wide-body' ? 4.6 : 6.0;

  if (next.onGround) {
    // Nosewheel steering + rudder authority on runway
    const steerEffectiveness = Math.min(1, next.speedMs / 7) * Math.max(0.3, 1 - next.iasKt / 175);
    const targetYawRate = (input.yawInput * 28 + rollCmd * 10) * steerEffectiveness;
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
  } else {
    // Airborne flight controls with inertia, control effectiveness, and true Bank + Pull-Back Turn Coupling!
    const qDynFactor = Math.min(1.2, Math.max(0.32, (next.iasKt / effectiveStallKt) * 0.95));
    const targetPitchRate = pitchCmd * 26 * aircraft.pitchAuthority * qDynFactor;
    const targetRollRate = rollCmd * 46 * aircraft.rollAuthority * qDynFactor;
    const targetYawRate = input.yawInput * 12 * qDynFactor;

    next.pitchRateDegSec += (targetPitchRate - next.pitchRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.rollRateDegSec += (targetRollRate - next.rollRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.yawRateDegSec += (targetYawRate - next.yawRateDegSec) * Math.min(1, dt * 4.5);

    next.rollDeg = Math.max(-78, Math.min(78, next.rollDeg + next.rollRateDegSec * dt));

    // Gentle dihedral stability only when stick is centered
    if (Math.abs(rollCmd) < 0.02 && !input.autopilot) {
      next.rollDeg *= Math.max(0, 1 - dt * 0.12);
    }

    const bankRad = (next.rollDeg * Math.PI) / 180;
    const cosBank = Math.cos(bankRad);
    const sinBank = Math.sin(bankRad);

    // Subtle natural nose drop in steep banks when pilot isn't pulling back
    const bankNoseDrop =
      !input.autopilot && Math.abs(next.rollDeg) > 15
        ? -(1 - cosBank) * 4.2
        : 0;

    // True 3D body-to-world Euler kinematics:
    // Pulling back (pitchRateDegSec > 0) while banked pitches vertically by cos(bank)
    // AND pulls the nose around the turn horizontally by sin(bank)!
    const worldPitchDelta = (next.pitchRateDegSec * Math.max(0.25, cosBank) + bankNoseDrop) * dt;
    next.pitchDeg = Math.max(-48, Math.min(48, next.pitchDeg + worldPitchDelta));

    // Coordinated 1G bank turn rate omega = g * tan(bank) / V
    const clampedBankRad = Math.max(-1.22, Math.min(1.22, bankRad));
    const coordinatedBankTurnDegSec =
      (Math.tan(clampedBankRad) * 9.81 * 57.3) / Math.max(55, next.speedMs);

    // Extra turn rate generated when pulling G's (pulling stick back while banked!)
    const pullIntoTurnDegSec = next.pitchRateDegSec * sinBank * 1.25;

    const totalTurnRateDegSec =
      coordinatedBankTurnDegSec + pullIntoTurnDegSec + next.yawRateDegSec * Math.max(0.2, cosBank);
    next.headingDeg = normalizeHeading(next.headingDeg + totalTurnRateDegSec * dt);

    // Lift & Vertical Velocity with Ground Effect flare cushion
    const bankLiftFactor = Math.max(0.35, cosBank);
    const speedLiftFactor = next.iasKt / effectiveStallKt;
    next.stalling = next.iasKt < effectiveStallKt * 1.03 && next.aglFt > 35;

    const pitchRad = (next.pitchDeg * Math.PI) / 180;
    let climbMs = next.speedMs * Math.sin(pitchRad) * bankLiftFactor + groundEffectFactor * 1.85;

    if (speedLiftFactor < 1.0) {
      const stallDeficit = 1 - speedLiftFactor;
      climbMs -= stallDeficit * 22;
      next.pitchDeg = Math.max(-35, next.pitchDeg - stallDeficit * 15 * dt);
    }

    // Online weather turbulence
    const turbScale = Math.max(0, (weather.windSpeedKt - 10) / 30) + (weather.condition === 'STORM' ? 0.6 : 0);
    if (turbScale > 0.05) {
      const wave = Math.sin(next.flightTimeSec * 3.7) * Math.cos(next.flightTimeSec * 1.9);
      climbMs += wave * turbScale * 1.8;
      next.rollDeg = Math.max(-78, Math.min(78, next.rollDeg + wave * turbScale * 3.0 * dt));
    }

    // Service ceiling clamp
    if (next.altFt > aircraft.ceilingFt && climbMs > 0) {
      climbMs *= 0.1;
    }

    next.y += climbMs * dt;
    next.vsFpm = climbMs * FPM_PER_MS;
    const flightPathDeg = (Math.atan2(climbMs, Math.max(10, next.speedMs)) * 180) / Math.PI;
    next.aoaDeg = Math.max(-12, Math.min(24, next.pitchDeg - flightPathDeg));
    next.gForce = Math.max(0.2, Math.min(4.2, 1 / Math.max(0.35, cosBank) + next.pitchRateDegSec * 0.045));

    // Touchdown / Ground Impact Check
    if (next.y <= 0) {
      const hardImpact = next.vsFpm < -950;
      const gearUpCrash = next.gearDeploy < 0.7 && next.iasKt > 35;
      const badAttitude = Math.abs(next.rollDeg) > 22 || next.pitchDeg < -12 || next.pitchDeg > 24;

      if (hardImpact || gearUpCrash || badAttitude) {
        next.y = 0;
        next.crashed = true;
        if (gearUpCrash) {
          next.crashReason = 'Gear-up belly impact on terrain';
        } else if (hardImpact) {
          next.crashReason = `Excessive sink rate impact (${Math.round(next.vsFpm)} FPM)`;
        } else {
          next.crashReason = `Extreme impact attitude (Roll ${Math.round(next.rollDeg)}° / Pitch ${Math.round(next.pitchDeg)}°)`;
        }
      } else {
        // Safe Landing with smooth suspension settle
        next.y = 0;
        next.onGround = true;
        next.vsFpm = 0;
        next.pitchRateDegSec = 0;
        next.rollRateDegSec = 0;
        next.pitchDeg = Math.max(0, next.pitchDeg * 0.45);
        next.rollDeg = 0;
        next.stalling = false;
      }
    }
  }

  // Horizontal integration & True Ground Speed (GS = |V_horiz + V_wind|)
  const hdgRad = (next.headingDeg * Math.PI) / 180;
  const horizTasMs = next.onGround ? next.speedMs : next.speedMs * Math.cos((next.pitchDeg * Math.PI) / 180);

  let windX = 0;
  let windZ = 0;
  if (!next.onGround) {
    const windToRad = ((weather.windDirDeg + 180) * Math.PI) / 180;
    const windMs = weather.windSpeedKt / KT_PER_MS;
    windX = Math.sin(windToRad) * windMs * 0.55;
    windZ = -Math.cos(windToRad) * windMs * 0.55;
  }

  const groundVx = Math.sin(hdgRad) * horizTasMs + windX;
  const groundVz = -Math.cos(hdgRad) * horizTasMs + windZ;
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
  next.aglFt = Math.max(0, next.y * FT_PER_M);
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
