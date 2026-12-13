/**
 * Water Ditching Bathymetry, Wreckage Depth & 5-Minute Online SAR Rescue System
 *
 * Shared pure module used by both the browser simulation and Node.js WebSocket server (`server.ts`).
 * - Detects whether an impact occurs over water (coastal ocean zones, water runways, or offshore seas)
 * - Computes realistic bathymetric water depth in meters (shallow harbor -> continental shelf -> deep ocean)
 * - Tracks 5-minute (300,000 ms) online ELT distress pings so nearby online pilots can locate and rescue
 * - Expires unrescued ditchings after exactly 5 minutes into a standard aircraft crash
 */

export const WATER_RESCUE_WINDOW_MS = 5 * 60 * 1000; // 300,000 ms (5 minutes)
export const SAR_AUTO_RESCUE_RADIUS_NM = 0.85; // Automatic fly-over rescue pickup radius
export const SAR_MANUAL_RESCUE_RADIUS_NM = 1.65; // Manual SAR rescue action radius
export const SAR_RESCUE_MAX_ALT_FT = 2600; // Rescuer must descend low over the wreck to hoist/rescue

export interface CoastalOceanZoneLike {
  offsetX: number;
  offsetZ: number;
  radiusM: number;
}

export interface AirportWaterHint {
  icao: string;
  name?: string;
  lat: number;
  lon: number;
  elevationFt: number;
  coastalOcean?: CoastalOceanZoneLike;
  hasWaterRunway?: boolean;
}

export interface WaterSurfaceAssessment {
  isWater: boolean;
  /** Realistic bathymetric seafloor depth in meters below sea level (0 when on land) */
  waterDepthM: number;
  /** Descriptive name of the water body */
  seaZoneName: string;
  /** Distance from shore/airport edge in km */
  offshoreKm: number;
}

export interface WaterDistressPing {
  pilotId: string;
  callsign: string;
  aircraftId: string;
  lat: number;
  lon: number;
  waterDepthM: number;
  seaZoneName: string;
  startedAtMs: number;
  expiresAtMs: number;
  status: 'ACTIVE' | 'RESCUED' | 'EXPIRED';
  rescuedById?: string | null;
  rescuedByCallsign?: string | null;
  resolvedAtMs?: number | null;
}

export interface WaterRescuePilotSnapshot {
  id: string;
  callsign: string;
  lat: number;
  lon: number;
  altFt: number;
  crashed: boolean;
  waterDitched?: boolean;
  boardedHostId?: string | null;
}

export interface WaterRescueResolution {
  ping: WaterDistressPing;
  outcome: 'RESCUED' | 'EXPIRED';
  rescuerId?: string;
  rescuerCallsign?: string;
  broadcastText: string;
}

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_NM = 3440.065;

function haversineDistanceNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_NM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/** Major open-ocean bounding boxes (for global offshore flight ditching beyond coastal airport zones) */
const OPEN_OCEAN_BASINS: {
  name: string;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  baseDepthM: number;
}[] = [
  { name: 'East Sea / South China Sea', minLat: 5, maxLat: 21.5, minLon: 108.4, maxLon: 119.5, baseDepthM: 1150 },
  { name: 'Gulf of Tonkin', minLat: 17.5, maxLat: 21.2, minLon: 106.7, maxLon: 109.2, baseDepthM: 58 },
  { name: 'Gulf of Thailand', minLat: 7.5, maxLat: 13.4, minLon: 99.6, maxLon: 104.2, baseDepthM: 46 },
  { name: 'Tokyo Bay / Pacific Shelf', minLat: 33.0, maxLat: 35.62, minLon: 139.77, maxLon: 144.0, baseDepthM: 420 },
  { name: 'North Pacific Ocean', minLat: -10, maxLat: 52, minLon: 142, maxLon: 180, baseDepthM: 4200 },
  { name: 'Eastern Pacific Ocean', minLat: -25, maxLat: 48, minLon: -179.9, maxLon: -122.6, baseDepthM: 3650 },
  { name: 'North Atlantic Ocean', minLat: 15, maxLat: 58, minLon: -73.4, maxLon: -10.0, baseDepthM: 3400 },
  { name: 'English Channel / North Sea', minLat: 49.0, maxLat: 56.5, minLon: -5.0, maxLon: 4.5, baseDepthM: 72 },
  { name: 'Mediterranean Sea', minLat: 31.5, maxLat: 42.5, minLon: -4.5, maxLon: 34.5, baseDepthM: 1450 },
  { name: 'Persian Gulf', minLat: 24.4, maxLat: 29.8, minLon: 48.2, maxLon: 56.2, baseDepthM: 48 },
  { name: 'Indian Ocean', minLat: -35, maxLat: 12, minLon: 52, maxLon: 98, baseDepthM: 3750 },
  { name: 'Tasman Sea / Coral Sea', minLat: -38, maxLat: -14, minLon: 151.35, maxLon: 172, baseDepthM: 2800 },
];

/** Deterministic seabed undulation (±18%) so bathymetry varies naturally across coordinates */
function seabedUndulation(lat: number, lon: number): number {
  const wave =
    Math.sin(lat * 64.3 + lon * 47.1) * 0.55 +
    Math.cos(lat * 155.7 - lon * 131.9) * 0.3 +
    Math.sin((lat + lon) * 310.0) * 0.15;
  return 1 + wave * 0.18;
}

/**
 * Computes whether a geodetic point (lat, lon) / local (x, z) lies over water and returns
 * its realistic bathymetric depth in meters.
 */
export function assessWaterSurface(
  lat: number,
  lon: number,
  originAirport: AirportWaterHint,
  localX: number,
  localZ: number,
  knownAirports?: readonly AirportWaterHint[],
  terrainElevM = 0,
): WaterSurfaceAssessment {
  const airportsToCheck = knownAirports && knownAirports.length > 0 ? knownAirports : [originAirport];

  // 1. Check exact coastal 3D Ocean Marine Zones around airports (matches oceanAndMarine.ts safeOffset math!)
  for (const ap of airportsToCheck) {
    if (!ap.coastalOcean) continue;
    const dLatM = (ap.lat - originAirport.lat) * 111320;
    const cosLat = Math.max(0.1, Math.cos(originAirport.lat * DEG_TO_RAD));
    const apLocalX = (ap.lon - originAirport.lon) * 111320 * cosLat;
    const apLocalZ = -dLatM;

    const { offsetX, offsetZ, radiusM } = ap.coastalOcean;
    const rawDist = Math.hypot(offsetX, offsetZ);
    const dirX = rawDist > 1 ? offsetX / rawDist : 1;
    const dirZ = rawDist > 1 ? offsetZ / rawDist : 0;
    const safeDist = Math.max(rawDist, radiusM * 1.12 + 2600);
    const oceanCenterX = apLocalX + dirX * safeDist;
    const oceanCenterZ = apLocalZ + dirZ * safeDist;

    const dx = Math.abs(localX - oceanCenterX);
    const dz = Math.abs(localZ - oceanCenterZ);
    if (dx <= radiusM && dz <= radiusM) {
      // Depth slopes realistically deeper the farther offshore from the airport shoreline!
      const distFromAirportM = Math.hypot(localX - apLocalX, localZ - apLocalZ);
      const offshoreKm = Math.max(0.15, (distFromAirportM - 2200) / 1000);
      const rawDepth = (11 + offshoreKm * 14.5 + offshoreKm * offshoreKm * 1.1) * seabedUndulation(lat, lon);
      return {
        isWater: true,
        waterDepthM: Math.round(Math.max(8, Math.min(480, rawDepth)) * 10) / 10,
        seaZoneName: `${ap.icao} Coastal Waters`,
        offshoreKm: Math.round(offshoreKm * 10) / 10,
      };
    }
  }

  // 2. Check seaplane WATER runways right around origin airport
  if (originAirport.hasWaterRunway && Math.hypot(localX, localZ) < 4200) {
    const rawDepth = (14 + (Math.hypot(localX, localZ) / 1000) * 6.5) * seabedUndulation(lat, lon);
    return {
      isWater: true,
      waterDepthM: Math.round(Math.max(6, rawDepth) * 10) / 10,
      seaZoneName: `${originAirport.icao} Harbor Channel`,
      offshoreKm: 0.4,
    };
  }

  // 3. Check global open ocean/sea basins (only when terrain elevation is sea-level and outside airport dry land pads)
  if (terrainElevM <= 2.5) {
    // Exclude dry airport immediate radius (within 3.4 km of any land airport center)
    let nearestLandAirportKm = Infinity;
    for (const ap of airportsToCheck) {
      const distNm = haversineDistanceNm(lat, lon, ap.lat, ap.lon);
      const distKm = distNm * 1.852;
      if (distKm < nearestLandAirportKm) nearestLandAirportKm = distKm;
    }
    if (nearestLandAirportKm > 3.4) {
      for (const basin of OPEN_OCEAN_BASINS) {
        if (
          lat >= basin.minLat &&
          lat <= basin.maxLat &&
          lon >= basin.minLon &&
          lon <= basin.maxLon
        ) {
          // Coastal shelf transition near nearest airport vs deep open water
          const shelfFactor = Math.min(1, Math.max(0.06, (nearestLandAirportKm - 3.0) / 28));
          const rawDepth = (12 + basin.baseDepthM * shelfFactor) * seabedUndulation(lat, lon);
          return {
            isWater: true,
            waterDepthM: Math.round(Math.max(10, Math.min(5800, rawDepth)) * 10) / 10,
            seaZoneName: basin.name,
            offshoreKm: Math.round(Math.max(0.5, nearestLandAirportKm - 3.0) * 10) / 10,
          };
        }
      }
    }
  }

  return {
    isWater: false,
    waterDepthM: 0,
    seaZoneName: '',
    offshoreKm: 0,
  };
}

/**
 * Evaluates all active online water-ditching distress pings on the server:
 * - Rescues a ditched pilot automatically when another live online aircraft flies within 0.85 NM & < 2,600 ft
 * - Transitions any unrescued ping to EXPIRED (standard crash) once the 5-minute countdown elapses
 */
export function evaluateServerWaterDistressPings(
  pings: Map<string, WaterDistressPing>,
  pilots: readonly WaterRescuePilotSnapshot[],
  nowMs: number,
): WaterRescueResolution[] {
  const resolutions: WaterRescueResolution[] = [];

  for (const ping of pings.values()) {
    if (ping.status !== 'ACTIVE') continue;

    // 1. Check if another live online pilot is flying low right over the distress ping to rescue them!
    let rescuer: WaterRescuePilotSnapshot | null = null;
    let closestNm = Infinity;
    for (const p of pilots) {
      if (p.id === ping.pilotId) continue;
      if (p.crashed || p.waterDitched || p.boardedHostId) continue;
      if (p.altFt > SAR_RESCUE_MAX_ALT_FT) continue;
      const dNm = haversineDistanceNm(p.lat, p.lon, ping.lat, ping.lon);
      if (dNm <= SAR_AUTO_RESCUE_RADIUS_NM && dNm < closestNm) {
        closestNm = dNm;
        rescuer = p;
      }
    }

    if (rescuer) {
      ping.status = 'RESCUED';
      ping.rescuedById = rescuer.id;
      ping.rescuedByCallsign = rescuer.callsign;
      ping.resolvedAtMs = nowMs;
      resolutions.push({
        ping: { ...ping },
        outcome: 'RESCUED',
        rescuerId: rescuer.id,
        rescuerCallsign: rescuer.callsign,
        broadcastText: `SAR RESCUE SUCCESS · ${rescuer.callsign} RECOVERED ${ping.callsign} FROM ${ping.seaZoneName} (DEPTH ${Math.round(ping.waterDepthM)}m)`,
      });
      continue;
    }

    // 2. Check if 5-minute rescue window has expired -> convert to normal crash!
    if (nowMs >= ping.expiresAtMs) {
      ping.status = 'EXPIRED';
      ping.resolvedAtMs = nowMs;
      resolutions.push({
        ping: { ...ping },
        outcome: 'EXPIRED',
        broadcastText: `SAR TIMEOUT (5:00) · ${ping.callsign} LOST AT SEA IN ${ping.seaZoneName} (DEPTH ${Math.round(ping.waterDepthM)}m) — DECLARED CRASHED`,
      });
    }
  }

  return resolutions;
}

/** Validates an explicit manual rescue click/command from a nearby online rescuer within 1.65 NM */
export function evaluateManualWaterRescue(
  ping: WaterDistressPing | undefined,
  rescuer: WaterRescuePilotSnapshot | undefined,
  nowMs: number,
): WaterRescueResolution | null {
  if (!ping || !rescuer || ping.status !== 'ACTIVE') return null;
  if (rescuer.id === ping.pilotId || rescuer.crashed || rescuer.waterDitched) return null;
  const dNm = haversineDistanceNm(rescuer.lat, rescuer.lon, ping.lat, ping.lon);
  if (dNm > SAR_MANUAL_RESCUE_RADIUS_NM) return null;

  ping.status = 'RESCUED';
  ping.rescuedById = rescuer.id;
  ping.rescuedByCallsign = rescuer.callsign;
  ping.resolvedAtMs = nowMs;
  return {
    ping: { ...ping },
    outcome: 'RESCUED',
    rescuerId: rescuer.id,
    rescuerCallsign: rescuer.callsign,
    broadcastText: `SAR RESCUE SUCCESS · ${rescuer.callsign} RECOVERED ${ping.callsign} FROM ${ping.seaZoneName} (DEPTH ${Math.round(ping.waterDepthM)}m)`,
  };
}
