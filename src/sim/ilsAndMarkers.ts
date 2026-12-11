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

export interface IlsGuidance {
  active: boolean;
  airportIcao: string;
  runwayId: string;
  ilsFreq: string;
  courseDeg: number;
  /** Distance from runway touchdown threshold in NM */
  dmeNm: number;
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
 * Compute exact ILS Localizer (LOC), 3.0° Glideslope (G/S), and Outer / Middle / Inner Marker Beacons
 * relative to a target airport and runway.
 */
export function evaluateIlsAndMarkers(
  lat: number,
  lon: number,
  altFt: number,
  headingDeg: number,
  onGround: boolean,
  airport: AirportSpec,
  runway: RunwaySpec,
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
  const dmeNm = Math.hypot(rel.x, rel.z) * NM_PER_METER;

  // Localizer angular deviation (full-scale ±2.5° = ±2.5 dots)
  const locRangeM = Math.max(900, approachDistM + runway.lengthM);
  const locAngleDeg = (Math.atan2(crossTrackM, locRangeM) * 180) / Math.PI;
  const locDots = Math.max(-2.5, Math.min(2.5, locAngleDeg));

  // 3.0° Glideslope target altitude MSL (ft)
  const gsSlopeTan = Math.tan(degToRad(3.0));
  const targetGsAltFt = airport.elevationFt + 50 + approachDistM * gsSlopeTan * FT_PER_METER;
  const altErrM = (altFt - targetGsAltFt) / FT_PER_METER;
  const gsAngleErrDeg = (Math.atan2(altErrM, Math.max(400, approachDistM)) * 180) / Math.PI;
  // Standard G/S full-scale deflection is ±0.7° = ±2.5 dots
  const gsDots = Math.max(-2.5, Math.min(2.5, (gsAngleErrDeg / 0.7) * 2.5));

  // Capture criteria: within 22 NM, approaching threshold (alongM < 400m), heading roughly aligned (< 65 deg)
  const hdgErr = Math.abs(headingDeltaDeg(headingDeg, runway.headingDeg));
  const inFrontCone = alongM < 350 && dmeNm <= 22 && hdgErr < 75;
  const locCaptured = inFrontCone && Math.abs(locDots) < 2.2;
  const gsCaptured = locCaptured && approachDistM > 80 && approachDistM < 28000 && Math.abs(gsDots) < 2.1;

  // Marker Beacon Detection along extended approach centerline (airborne & aligned within lateral cone)
  let markerBeacon: MarkerBeaconType = null;
  if (!onGround && alongM < 0 && Math.abs(crossTrackM) < 620) {
    const appNm = approachDistM * NM_PER_METER;
    // IM: ~0.18 NM (1,000 ft) from threshold
    if (Math.abs(appNm - 0.18) <= 0.11 && Math.abs(crossTrackM) < 240) {
      markerBeacon = 'IM';
    } else if (Math.abs(appNm - 0.6) <= 0.22 && Math.abs(crossTrackM) < 380) {
      // MM: ~0.6 NM (3,500 ft) from threshold
      markerBeacon = 'MM';
    } else if (Math.abs(appNm - 4.0) <= 0.45 && Math.abs(crossTrackM) < 600) {
      // OM: ~4.0 NM from threshold
      markerBeacon = 'OM';
    }
  }

  return {
    active: dmeNm <= 28,
    airportIcao: airport.icao,
    runwayId: runway.id,
    ilsFreq: runway.ilsFreq,
    courseDeg: runway.headingDeg,
    dmeNm,
    locDots,
    gsDots,
    crossTrackM,
    targetGsAltFt,
    locCaptured,
    gsCaptured,
    markerBeacon,
  };
}
