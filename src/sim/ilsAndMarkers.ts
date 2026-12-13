import { AircraftSpec, supportsAircraftAutoland } from '../data/aircraft';
import { AirportSpec, RunwaySpec } from '../data/airports';
import {
  degToRad,
  FlightPlan,
  haversineNm,
  headingDeltaDeg,
  initialBearingDeg,
  latLonToLocalMeters,
  localMetersToLatLon,
  normalizeHeading,
} from './navigation';

export type MarkerBeaconType = null | 'OM' | 'MM' | 'IM';
export type PapiLampState = 'WHITE' | 'RED';
export type IlsCategory = 'CAT_III' | 'CAT_I' | 'NONE';
export type AutolandPhase =
  | 'UNAVAILABLE'
  | 'STANDBY'
  | 'LAND_ARMED'
  | 'LAND_3'
  | 'FLARE'
  | 'ROLLOUT'
  | 'COMPLETE';

export interface PapiStatus {
  /** 4-unit PAPI array from outermost (left) to innermost (closest to runway edge) */
  lamps: [PapiLampState, PapiLampState, PapiLampState, PapiLampState];
  glideAngleDeg: number;
  whiteCount: number;
  redCount: number;
  advisory: 'TOO HIGH' | 'SLIGHTLY HIGH' | 'ON GLIDESLOPE' | 'SLIGHTLY LOW' | 'TOO LOW';
}

export interface MarkerBeaconTelemetry {
  omDistNm: number;
  mmDistNm: number;
  imDistNm: number;
  omPassed: boolean;
  mmPassed: boolean;
  imPassed: boolean;
}

export interface AutolandCapability {
  supported: boolean;
  ilsCategory: IlsCategory;
  reason: string;
}

export interface IlsGuidance {
  active: boolean;
  airportIcao: string;
  runwayId: string;
  ilsFreq: string;
  courseDeg: number;
  /** Distance from runway touchdown threshold in NM */
  dmeNm: number;
  /** Distance ahead of threshold along approach centerline (NM, 0 once past threshold) */
  approachDistNm: number;
  /** Signed along-track distance in meters (negative approaching threshold, positive on runway past threshold) */
  alongTrackM: number;
  /** Lateral deviation in ILS dots (-2.5 left of centerline .. +2.5 right of centerline) */
  locDots: number;
  /** Vertical deviation in G/S dots (-2.5 below glideslope .. +2.5 above glideslope) */
  gsDots: number;
  /** Signed cross-track distance in meters (+right of centerline) */
  crossTrackM: number;
  /** Desired glideslope altitude MSL (ft) at current distance */
  targetGsAltFt: number;
  locCaptured: boolean;
  gsCaptured: boolean;
  markerBeacon: MarkerBeaconType;
  markers: MarkerBeaconTelemetry;
  papi: PapiStatus;
  ilsCategory: IlsCategory;
  autolandSupported: boolean;
  autolandReason: string;
  autolandPhase: AutolandPhase;
}

export interface LnavGuidance {
  active: boolean;
  waypointId: string;
  /** Cross-track error in NM (+right of magenta leg, -left of magenta leg) */
  xteNm: number;
  /** Leg desired course (deg) */
  legTrackDeg: number;
  /** Commanded heading (deg) including XTE intercept + wind-crab correction */
  commandedHeadingDeg: number;
  /** Distance to active waypoint (NM) */
  distToWpNm: number;
  /** Waypoint target altitude (ft) */
  targetAltFt: number;
  shouldAdvance: boolean;
}

const NM_PER_METER = 1 / 1852;
const FT_PER_METER = 3.28084;

/** Standard ICAO PAPI-4 optical transition angles from outermost (#0 left) to innermost (#3 right next to runway) */
export const PAPI_TRANSITION_ANGLES_DEG: readonly [number, number, number, number] = [
  2.5,
  2.83,
  3.17,
  3.5,
];

/** Standard ILS Marker Beacon distances ahead of threshold (NM) */
export const MARKER_BEACON_DIST_NM = {
  OM: 4.0,
  MM: 0.6,
  IM: 0.18,
} as const;

/**
 * Evaluate optical 4-unit PAPI (Precision Approach Path Indicator) colors for a given approach angle.
 * - > 3.50°: 4 White (Too High)
 * - 3.17°..3.50°: 3 White 1 Red (Slightly High)
 * - 2.83°..3.17°: 2 White 2 Red (On 3.0° Glideslope)
 * - 2.50°..2.83°: 1 White 3 Red (Slightly Low)
 * - < 2.50°: 4 Red (Too Low)
 */
export function evaluatePapiLights(glideAngleDeg: number): PapiStatus {
  const clamped = Math.max(0, Math.min(12, glideAngleDeg));
  const lamps: [PapiLampState, PapiLampState, PapiLampState, PapiLampState] = [
    clamped > PAPI_TRANSITION_ANGLES_DEG[0] ? 'WHITE' : 'RED',
    clamped > PAPI_TRANSITION_ANGLES_DEG[1] ? 'WHITE' : 'RED',
    clamped > PAPI_TRANSITION_ANGLES_DEG[2] ? 'WHITE' : 'RED',
    clamped > PAPI_TRANSITION_ANGLES_DEG[3] ? 'WHITE' : 'RED',
  ];
  const whiteCount = lamps.filter((l) => l === 'WHITE').length;
  const redCount = 4 - whiteCount;
  const advisory: PapiStatus['advisory'] =
    whiteCount === 4
      ? 'TOO HIGH'
      : whiteCount === 3
        ? 'SLIGHTLY HIGH'
        : whiteCount === 2
          ? 'ON GLIDESLOPE'
          : whiteCount === 1
            ? 'SLIGHTLY LOW'
            : 'TOO LOW';

  return {
    lamps,
    glideAngleDeg: Number(clamped.toFixed(2)),
    whiteCount,
    redCount,
    advisory,
  };
}

/**
 * Determine authentic AIRAC 2026 ILS Category capability of a runway based on pavement surface & length.
 */
export function getRunwayIlsCategory(runway: RunwaySpec): IlsCategory {
  if (!runway.ilsFreq || runway.surface === 'GRASS' || runway.surface === 'GRAVEL' || runway.surface === 'WATER') {
    return 'NONE';
  }
  if (runway.lengthM >= 2200) return 'CAT_III';
  if (runway.lengthM >= 1200) return 'CAT_I';
  return 'NONE';
}

/**
 * Determine whether the current Aircraft + Runway combination supports full CAT III ILS Autoland.
 */
export function evaluateAutolandCapability(
  aircraft: AircraftSpec | undefined,
  runway: RunwaySpec,
): AutolandCapability {
  const ilsCategory = getRunwayIlsCategory(runway);
  if (ilsCategory === 'NONE') {
    return { supported: false, ilsCategory, reason: 'VISUAL RWY (NO ILS)' };
  }
  if (aircraft && !supportsAircraftAutoland(aircraft)) {
    return {
      supported: false,
      ilsCategory,
      reason: `${aircraft.shortName} NO AUTOLAND`,
    };
  }
  if (ilsCategory !== 'CAT_III') {
    return { supported: false, ilsCategory, reason: 'RWY CAT I (MANUAL LAND)' };
  }
  return { supported: true, ilsCategory: 'CAT_III', reason: 'CAT III AUTOLAND' };
}

/**
 * Compute precise LNAV Cross-Track Error (XTE) steering + wind-crab angle
 * so the aircraft hugs the magenta Flight Plan leg closely rather than drifting off-course.
 */
export function computeLnavGuidance(
  lat: number,
  lon: number,
  groundSpeedKt: number,
  tasKt: number,
  windDirDeg: number,
  windSpeedKt: number,
  flightPlan: FlightPlan | null,
): LnavGuidance | null {
  if (!flightPlan || flightPlan.waypoints.length === 0) return null;
  const idx = Math.min(flightPlan.activeWaypointIndex, flightPlan.waypoints.length - 1);
  const toWp = flightPlan.waypoints[idx];
  const fromWp = flightPlan.waypoints[Math.max(0, idx - 1)];

  const distToWpNm = haversineNm(lat, lon, toWp.lat, toWp.lon);
  const bearingToWp = initialBearingDeg(lat, lon, toWp.lat, toWp.lon);

  let legTrackDeg = bearingToWp;
  let xteNm = 0;

  if (idx > 0 && fromWp && (fromWp.lat !== toWp.lat || fromWp.lon !== toWp.lon)) {
    legTrackDeg = initialBearingDeg(fromWp.lat, fromWp.lon, toWp.lat, toWp.lon);
    const distFromPrevNm = haversineNm(fromWp.lat, fromWp.lon, lat, lon);
    const bearingFromPrev = initialBearingDeg(fromWp.lat, fromWp.lon, lat, lon);
    const deltaRad = degToRad(headingDeltaDeg(legTrackDeg, bearingFromPrev));
    // Positive XTE = right of course, Negative XTE = left of course
    xteNm = distFromPrevNm * Math.sin(deltaRad);
  }

  // Aggressive yet smooth intercept angle back onto the magenta route line (max 42 deg)
  const interceptDeg = Math.max(-42, Math.min(42, -xteNm * 24));
  // Blend toward direct bearing when very close to waypoint to prevent overshoot
  const desiredTrackDeg =
    distToWpNm < 1.8
      ? bearingToWp
      : normalizeHeading(legTrackDeg + interceptDeg);

  // Wind-crab correction angle (WCA): crab INTO the crosswind so ground track matches desired track
  const windFromRad = degToRad(windDirDeg);
  const desiredTrackRad = degToRad(desiredTrackDeg);
  // Crosswind coming from right (+), from left (-)
  const crosswindFromRightKt = windSpeedKt * Math.sin(windFromRad - desiredTrackRad) * 0.55;
  const effectiveTas = Math.max(120, tasKt);
  const wcaRad = Math.asin(Math.max(-0.35, Math.min(0.35, crosswindFromRightKt / effectiveTas)));
  const wcaDeg = (wcaRad * 180) / Math.PI;

  const commandedHeadingDeg = normalizeHeading(desiredTrackDeg + wcaDeg);

  // Turn anticipation lead distance so the aircraft curves cleanly onto the next leg
  const leadNm = Math.max(0.75, Math.min(4.5, groundSpeedKt / 160));
  const shouldAdvance = distToWpNm < leadNm && idx < flightPlan.waypoints.length - 1;

  return {
    active: true,
    waypointId: toWp.id,
    xteNm,
    legTrackDeg,
    commandedHeadingDeg,
    distToWpNm,
    targetAltFt: toWp.targetAltFt,
    shouldAdvance,
  };
}

/**
 * Compute exact ILS Localizer (LOC), 3.0° Glideslope (G/S), Optical PAPI-4 status,
 * Outer / Middle / Inner Marker Beacons, and CAT III Autoland phase relative to a target airport and runway.
 */
export function evaluateIlsAndMarkers(
  lat: number,
  lon: number,
  altFt: number,
  headingDeg: number,
  onGround: boolean,
  airport: AirportSpec,
  runway: RunwaySpec,
  aircraft?: AircraftSpec,
  ilsEngaged = false,
  apEngaged = false,
  groundSpeedKt = 0,
): IlsGuidance {
  const hdgRad = degToRad(runway.headingDeg);
  // Threshold touchdown aim point is ~42% behind runway center along runway heading
  const threshOffsetFromCenter = -(runway.lengthM * 0.42);
  const threshLocalX = runway.offsetX + Math.sin(hdgRad) * threshOffsetFromCenter;
  const threshLocalZ = runway.offsetZ - Math.cos(hdgRad) * threshOffsetFromCenter;
  const threshGeo = localMetersToLatLon(airport.lat, airport.lon, threshLocalX, threshLocalZ);

  // Aircraft position relative to runway threshold in local meters (East=+X, South=+Z)
  const rel = latLonToLocalMeters(threshGeo.lat, threshGeo.lon, lat, lon);

  // Unit vector along runway heading (forward = +sin, -cos) and right (+cos, +sin)
  const fwdX = Math.sin(hdgRad);
  const fwdZ = -Math.cos(hdgRad);
  const rightX = Math.cos(hdgRad);
  const rightZ = Math.sin(hdgRad);

  // Along-track distance: negative when approaching threshold (in front of landing end), positive past threshold
  const alongM = rel.x * fwdX + rel.z * fwdZ;
  const crossTrackM = rel.x * rightX + rel.z * rightZ;

  // Distance ahead of threshold (positive during approach)
  const approachDistM = Math.max(0, -alongM);
  const approachDistNm = approachDistM * NM_PER_METER;
  const dmeNm = Math.hypot(rel.x, rel.z) * NM_PER_METER;

  // Localizer angular deviation (full-scale ±2.5° = ±2.5 dots)
  const locRangeM = Math.max(900, approachDistM + runway.lengthM);
  const locAngleDeg = (Math.atan2(crossTrackM, locRangeM) * 180) / Math.PI;
  const locDots = Math.max(-2.5, Math.min(2.5, locAngleDeg));

  // 3.0° Glideslope target altitude MSL (ft)
  const gsSlopeTan = Math.tan(degToRad(3.0));
  const targetGsAltFt = airport.elevationFt + 50 + approachDistM * gsSlopeTan * FT_PER_METER;
  const aglFt = Math.max(0, altFt - airport.elevationFt);
  const altErrM = (altFt - targetGsAltFt) / FT_PER_METER;
  const gsAngleErrDeg = (Math.atan2(altErrM, Math.max(320, approachDistM)) * 180) / Math.PI;
  // Standard G/S full-scale deflection is ±0.7° = ±2.5 dots
  const gsDots = Math.max(-2.5, Math.min(2.5, (gsAngleErrDeg / 0.7) * 2.5));

  // Optical PAPI aiming point sits 280m past threshold beside touchdown zone
  const papiAimDistM = Math.max(80, approachDistM + 280);
  const aglM = Math.max(0, aglFt / FT_PER_METER);
  const actualGlideAngleDeg = (Math.atan2(aglM, papiAimDistM) * 180) / Math.PI;
  const papi = evaluatePapiLights(actualGlideAngleDeg);

  // Capture criteria: within 22 NM, approaching threshold or inside touchdown zone, heading aligned (< 75 deg)
  const capability = evaluateAutolandCapability(aircraft, runway);
  const hasIls = capability.ilsCategory !== 'NONE';
  const hdgErr = Math.abs(headingDeltaDeg(headingDeg, runway.headingDeg));
  const tdzMaxAlongM = Math.min(1400, runway.lengthM * 0.65);
  const inFrontCone = hasIls && alongM < tdzMaxAlongM && dmeNm <= 22 && hdgErr < 75;
  const locCaptured = inFrontCone && Math.abs(locDots) < 2.25;
  const gsCaptured = locCaptured && approachDistM > 30 && approachDistM < 28000 && Math.abs(gsDots) < 2.2;

  // Marker Beacon Detection along extended approach centerline (airborne & aligned within lateral cone)
  let markerBeacon: MarkerBeaconType = null;
  if (!onGround && alongM < 0 && Math.abs(crossTrackM) < 620) {
    // IM: ~0.18 NM (1,000 ft) from threshold
    if (Math.abs(approachDistNm - MARKER_BEACON_DIST_NM.IM) <= 0.11 && Math.abs(crossTrackM) < 240) {
      markerBeacon = 'IM';
    } else if (Math.abs(approachDistNm - MARKER_BEACON_DIST_NM.MM) <= 0.22 && Math.abs(crossTrackM) < 380) {
      // MM: ~0.60 NM (3,500 ft) from threshold
      markerBeacon = 'MM';
    } else if (Math.abs(approachDistNm - MARKER_BEACON_DIST_NM.OM) <= 0.45 && Math.abs(crossTrackM) < 600) {
      // OM: ~4.00 NM from threshold
      markerBeacon = 'OM';
    }
  }

  const markers: MarkerBeaconTelemetry = {
    omDistNm: Number(Math.max(0, approachDistNm - MARKER_BEACON_DIST_NM.OM).toFixed(2)),
    mmDistNm: Number(Math.max(0, approachDistNm - MARKER_BEACON_DIST_NM.MM).toFixed(2)),
    imDistNm: Number(Math.max(0, approachDistNm - MARKER_BEACON_DIST_NM.IM).toFixed(2)),
    omPassed: alongM >= 0 || approachDistNm < MARKER_BEACON_DIST_NM.OM - 0.15,
    mmPassed: alongM >= 0 || approachDistNm < MARKER_BEACON_DIST_NM.MM - 0.08,
    imPassed: alongM >= 0 || approachDistNm < MARKER_BEACON_DIST_NM.IM - 0.05,
  };

  // CAT III Autoland Flight Mode Annunciator (FMA) State Machine
  let autolandPhase: AutolandPhase = 'STANDBY';
  if (!capability.supported) {
    autolandPhase = 'UNAVAILABLE';
  } else if (ilsEngaged && apEngaged) {
    const onRunwayCorridor = Math.abs(crossTrackM) < runway.widthM * 2.5 && alongM > -250 && alongM < runway.lengthM + 400;
    const inFlareCorridor =
      hasIls &&
      Math.abs(crossTrackM) < runway.widthM * 2.5 &&
      hdgErr < 45 &&
      aglFt <= 68 &&
      alongM > -650 &&
      alongM < tdzMaxAlongM;

    if (onGround && onRunwayCorridor) {
      autolandPhase = groundSpeedKt <= 14 ? 'COMPLETE' : 'ROLLOUT';
    } else if (!onGround && inFlareCorridor) {
      autolandPhase = 'FLARE';
    } else if (!onGround && locCaptured && gsCaptured) {
      if (aglFt <= 1650 && approachDistNm <= 5.5) {
        autolandPhase = 'LAND_3';
      } else {
        autolandPhase = 'LAND_ARMED';
      }
    }
  }

  return {
    active: hasIls && dmeNm <= 28,
    airportIcao: airport.icao,
    runwayId: runway.id,
    ilsFreq: runway.ilsFreq,
    courseDeg: runway.headingDeg,
    dmeNm,
    approachDistNm,
    alongTrackM: alongM,
    locDots,
    gsDots,
    crossTrackM,
    targetGsAltFt,
    locCaptured,
    gsCaptured,
    markerBeacon,
    markers,
    papi,
    ilsCategory: capability.ilsCategory,
    autolandSupported: capability.supported,
    autolandReason: capability.reason,
    autolandPhase,
  };
}
