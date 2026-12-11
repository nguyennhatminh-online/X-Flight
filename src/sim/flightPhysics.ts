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
  throttle: number; // 0..1
  flaps: 0 | 1 | 2 | 3; // 0°, 10°, 20°, 30°
  gearDown: boolean;
  speedbrake: boolean;
  brakes: boolean;
  parkingBrake: boolean;
  autopilot: boolean;
  apTargetHeadingDeg: number;
  apTargetAltFt: number;
  apTargetSpeedKt: number;
  apLnavBearingDeg?: number | null;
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
    distanceFlownNm: 0,
    distanceFlownKm: 0,
    flightTimeSec: 0,
  };
}

/**
 * Realistic Commercial Airliner Aerodynamics & 6-DOF Kinematics:
 * - ISA air density drop with altitude (separating IAS, TAS, and Mach)
 * - Rotational inertia & aerodynamic damping (heavy wide-bodies feel weighty vs nimble narrow-bodies)
 * - Lift curve with AoA, Flaps, Induced Drag (bleeding energy in steep banks/climbs), and Ground Effect flare cushion
 * - Bank-induced nose drop, natural weathervane stability, crosswind/headwind Ground Speed calculation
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

  // Autopilot overrides when airborne
  let pitchCmd = input.pitchInput;
  let rollCmd = input.rollInput;
  let throttleCmd = input.throttle;

  if (input.autopilot && !next.onGround) {
    const desiredHdg = input.apLnavBearingDeg ?? input.apTargetHeadingDeg;
    const hdgErr = headingDeltaDeg(next.headingDeg, desiredHdg);
    const desiredBank = Math.max(-25, Math.min(25, hdgErr * 0.85));
    rollCmd = Math.max(-1, Math.min(1, (desiredBank - next.rollDeg) * 0.055));

    const altErrFt = input.apTargetAltFt - next.altFt;
    const desiredPitch = Math.max(-10, Math.min(12, altErrFt * 0.0075));
    pitchCmd = Math.max(-1, Math.min(1, (desiredPitch - next.pitchDeg) * 0.14));

    const spdErrKt = input.apTargetSpeedKt - next.iasKt;
    throttleCmd = Math.max(0.18, Math.min(1, 0.56 + spdErrKt * 0.015));
  }

  // Turbine N1 spool dynamics (heavier engines spool slightly slower than narrow-body turbofans)
  const spoolRate = aircraft.category === 'Superjumbo' ? 3.8 : 5.2;
  const targetN1 = 21 + throttleCmd * 81;
  next.engineN1Pct += (targetN1 - next.engineN1Pct) * Math.min(1, dt * spoolRate);
  const effectiveThrustRatio = Math.max(0, (next.engineN1Pct - 20) / 82);

  // International Standard Atmosphere (ISA) air density ratio sigma = rho / rho0
  const clampedAltFt = Math.max(0, Math.min(62000, next.altFt));
  const airDensitySigma = Math.max(0.12, Math.pow(1 - 6.8756e-6 * clampedAltFt, 4.2559));
  const sqrtSigma = Math.sqrt(airDensitySigma);

  // Flap-adjusted stall & rotation speeds (in IAS)
  const flapBonusKt = next.flapsDeploy * 25;
  const effectiveStallKt = Math.max(82, aircraft.stallSpeedKt - flapBonusKt);
  const effectiveVrKt = Math.max(105, aircraft.rotateSpeedKt - flapBonusKt * 0.65);

  // Ground Effect cushion when within 1 wingspan of runway (reduces induced drag & adds lift on flare)
  const groundEffectFactor =
    !next.onGround && next.y < aircraft.wingspanM
      ? Math.max(0, 1 - next.y / aircraft.wingspanM)
      : 0;

  // Thrust & Realistic Drag Polar (Parasitic + Induced + Configuration Drag)
  const maxTasMs = (aircraft.maxSpeedKt / Math.max(0.42, sqrtSigma)) / KT_PER_MS;
  const thrustAccel = aircraft.maxThrustAccelMs2 * effectiveThrustRatio * (0.48 + 0.52 * Math.pow(airDensitySigma, 0.7));

  const bankRadPrev = (next.rollDeg * Math.PI) / 180;
  const loadFactor = next.onGround ? 1 : Math.min(3.5, 1 / Math.max(0.35, Math.cos(bankRadPrev)));
  const parasiticDrag = 0.00017 * next.speedMs * next.speedMs * airDensitySigma;
  // Induced drag rises at low airspeed / high AoA / high G turns, reduced in ground effect
  const inducedDrag =
    next.onGround || next.speedMs < 25
      ? 0
      : ((loadFactor * loadFactor * 145) / (next.speedMs * next.speedMs + 900)) * (1 - groundEffectFactor * 0.35);
  const gearDrag = next.gearDeploy * 0.000095 * next.speedMs * next.speedMs * airDensitySigma;
  const flapDrag = next.flapsDeploy * 0.00012 * next.speedMs * next.speedMs * airDensitySigma;
  const spoilerDrag = next.spoilerDeploy * 0.00026 * next.speedMs * next.speedMs * airDensitySigma;
  const pitchGravityAccel = -9.81 * Math.sin((next.pitchDeg * Math.PI) / 180);

  let brakeDecel = 0;
  if (next.onGround) {
    const rollingFriction = 0.2;
    const wheelBrake = input.brakes || input.parkingBrake ? 7.6 : 0;
    const groundSpoilers = next.spoilerDeploy * 3.1;
    brakeDecel = rollingFriction + wheelBrake + groundSpoilers;
  }

  let netAccel =
    thrustAccel - parasiticDrag - inducedDrag - gearDrag - flapDrag - spoilerDrag + pitchGravityAccel;

  if (next.onGround) {
    if (input.parkingBrake && effectiveThrustRatio < 0.35 && next.speedMs < 2) {
      next.speedMs = 0;
    } else {
      netAccel -= brakeDecel;
      next.speedMs = Math.max(0, Math.min(maxTasMs * 1.12, next.speedMs + netAccel * dt));
    }
  } else {
    next.speedMs = Math.max(22, Math.min(maxTasMs * 1.12, next.speedMs + netAccel * dt));
  }

  // Separate TAS, IAS, and Mach properly
  next.tasKt = next.speedMs * KT_PER_MS;
  next.iasKt = next.tasKt * sqrtSigma;
  const speedOfSoundKt = Math.max(573, 661.5 - clampedAltFt * 0.0024);
  next.mach = next.tasKt / speedOfSoundKt;
  next.overspeed = next.iasKt > aircraft.maxSpeedKt * 1.04 || next.mach > aircraft.maxMach * 1.03;

  // Rotational Dynamics with Realistic Inertia & Damping
  const inertiaDamp = aircraft.category === 'Superjumbo' ? 3.2 : aircraft.category === 'Wide-body' ? 4.4 : 5.8;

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
      const rotAuthority = Math.min(1, (next.iasKt - effectiveVrKt * 0.75) / 38);
      const targetPitchRate = pitchCmd * 14 * rotAuthority;
      next.pitchRateDegSec += (targetPitchRate - next.pitchRateDegSec) * Math.min(1, dt * inertiaDamp);
      next.pitchDeg = Math.min(16, Math.max(0, next.pitchDeg + next.pitchRateDegSec * dt));
    } else {
      next.pitchRateDegSec = 0;
      next.pitchDeg += (0 - next.pitchDeg) * Math.min(1, dt * 6);
    }

    // Lift-off check (true aerodynamic lift > weight)
    const liftRatio = (next.iasKt / effectiveVrKt) * (1 + next.pitchDeg * 0.048);
    if (next.iasKt >= effectiveVrKt * 0.92 && next.pitchDeg >= 3.2 && liftRatio >= 1.04) {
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
    // Airborne flight controls with inertia, aerodynamic control effectiveness, and bank-pitch coupling
    const qDynFactor = Math.min(1.15, Math.max(0.28, (next.iasKt / effectiveStallKt) * 0.95));
    const targetPitchRate = pitchCmd * 24 * aircraft.pitchAuthority * qDynFactor;
    const targetRollRate = rollCmd * 42 * aircraft.rollAuthority * qDynFactor;
    const targetYawRate = input.yawInput * 11 * qDynFactor;

    next.pitchRateDegSec += (targetPitchRate - next.pitchRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.rollRateDegSec += (targetRollRate - next.rollRateDegSec) * Math.min(1, dt * inertiaDamp);
    next.yawRateDegSec += (targetYawRate - next.yawRateDegSec) * Math.min(1, dt * 4.5);

    // Subtle natural nose drop in steep banks (authentic aerodynamic lift vector tilt)
    const bankNoseDrop =
      !input.autopilot && Math.abs(next.rollDeg) > 16
        ? -(1 - Math.cos((next.rollDeg * Math.PI) / 180)) * 5.2
        : 0;

    next.pitchDeg = Math.max(-48, Math.min(48, next.pitchDeg + (next.pitchRateDegSec + bankNoseDrop) * dt));
    next.rollDeg = Math.max(-75, Math.min(75, next.rollDeg + next.rollRateDegSec * dt));

    // Gentle dihedral stability when stick centered
    if (Math.abs(rollCmd) < 0.02 && !input.autopilot) {
      next.rollDeg *= Math.max(0, 1 - dt * 0.14);
    }

    // Coordinated turn rate omega = g * tan(bank) / V
    const bankRad = (next.rollDeg * Math.PI) / 180;
    const bankTurnDegSec = (Math.tan(Math.max(-1.1, Math.min(1.1, bankRad))) * 9.81 * 57.3) / Math.max(60, next.speedMs);
    next.headingDeg = normalizeHeading(next.headingDeg + (bankTurnDegSec * 0.72 + next.yawRateDegSec) * dt);

    // Lift & Vertical Velocity with Ground Effect flare cushion
    const bankLiftFactor = Math.max(0.35, Math.cos(bankRad));
    const speedLiftFactor = next.iasKt / effectiveStallKt;
    next.stalling = next.iasKt < effectiveStallKt * 1.03 && next.aglFt > 35;

    const pitchRad = (next.pitchDeg * Math.PI) / 180;
    // Flight path responds smoothly to lift + ground effect cushion near touchdown
    let climbMs = next.speedMs * Math.sin(pitchRad) * bankLiftFactor + groundEffectFactor * 1.85;

    // Speed-stability lift deficit below cruise/approach speed
    if (speedLiftFactor < 1.0) {
      const stallDeficit = 1 - speedLiftFactor;
      climbMs -= stallDeficit * 23;
      next.pitchDeg = Math.max(-35, next.pitchDeg - stallDeficit * 16 * dt);
    }

    // Online weather turbulence
    const turbScale = Math.max(0, (weather.windSpeedKt - 10) / 30) + (weather.condition === 'STORM' ? 0.6 : 0);
    if (turbScale > 0.05) {
      const wave = Math.sin(next.flightTimeSec * 3.7) * Math.cos(next.flightTimeSec * 1.9);
      climbMs += wave * turbScale * 1.8;
      next.rollDeg = Math.max(-75, Math.min(75, next.rollDeg + wave * turbScale * 3.2 * dt));
    }

    // Service ceiling clamp
    if (next.altFt > aircraft.ceilingFt && climbMs > 0) {
      climbMs *= 0.1;
    }

    next.y += climbMs * dt;
    next.vsFpm = climbMs * FPM_PER_MS;
    const flightPathDeg = (Math.atan2(climbMs, Math.max(10, next.speedMs)) * 180) / Math.PI;
    next.aoaDeg = Math.max(-12, Math.min(24, next.pitchDeg - flightPathDeg));
    next.gForce = Math.max(0.2, Math.min(4.2, 1 / Math.max(0.35, Math.cos(bankRad)) + next.pitchRateDegSec * 0.04));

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
