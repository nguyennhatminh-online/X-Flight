import { AirportSpec, getAirportByIcao } from '../data/airports';

const EARTH_RADIUS_NM = 3440.065;
const METERS_PER_DEG_LAT = 111320;

export interface Waypoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  targetAltFt: number;
  type: 'DEP' | 'SID' | 'ENR' | 'STAR' | 'ARR';
}

export interface FlightPlan {
  departureIcao: string;
  departureRunway: string;
  arrivalIcao: string;
  arrivalRunway: string;
  cruiseAltFt: number;
  totalDistanceNm: number;
  estimatedMinutes: number;
  waypoints: Waypoint[];
  activeWaypointIndex: number;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Shortest signed angle difference from `fromDeg` to `toDeg` in [-180, 180] */
export function headingDeltaDeg(fromDeg: number, toDeg: number): number {
  let diff = normalizeHeading(toDeg) - normalizeHeading(fromDeg);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

/** Great-circle distance in nautical miles */
export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = degToRad(lat2 - lat1);
  const dLon = degToRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(degToRad(lat1)) * Math.cos(degToRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_NM * c;
}

/** Initial true bearing in degrees [0, 360) */
export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = degToRad(lat1);
  const phi2 = degToRad(lat2);
  const dLam = degToRad(lon2 - lon1);
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return normalizeHeading(radToDeg(Math.atan2(y, x)));
}

/** Destination point given start lat/lon, bearing (deg), and distance (NM) */
export function destinationPoint(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceNm: number,
): { lat: number; lon: number } {
  const delta = distanceNm / EARTH_RADIUS_NM;
  const theta = degToRad(bearingDeg);
  const phi1 = degToRad(lat);
  const lam1 = degToRad(lon);

  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const y = Math.sin(theta) * Math.sin(delta) * Math.cos(phi1);
  const x = Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2);
  const lam2 = lam1 + Math.atan2(y, x);

  return {
    lat: radToDeg(phi2),
    lon: ((radToDeg(lam2) + 540) % 360) - 180,
  };
}

/** Local flat-tangent meters (East = +X, South = +Z) relative to origin airport lat/lon */
export function localMetersToLatLon(
  originLat: number,
  originLon: number,
  xMeters: number,
  zMeters: number,
): { lat: number; lon: number } {
  const dLat = -zMeters / METERS_PER_DEG_LAT;
  const cosLat = Math.max(0.1, Math.cos(degToRad(originLat)));
  const dLon = xMeters / (METERS_PER_DEG_LAT * cosLat);
  return { lat: originLat + dLat, lon: originLon + dLon };
}

export function latLonToLocalMeters(
  originLat: number,
  originLon: number,
  lat: number,
  lon: number,
): { x: number; z: number } {
  const cosLat = Math.max(0.1, Math.cos(degToRad(originLat)));
  const x = (lon - originLon) * METERS_PER_DEG_LAT * cosLat;
  const z = -(lat - originLat) * METERS_PER_DEG_LAT;
  return { x, z };
}

/** Web Mercator slippy tile indices for free 2D satellite tiles */
export function latLonToTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = degToRad(clampedLat);
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: ((x % n) + n) % n,
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function tileToLatLonBounds(
  tx: number,
  ty: number,
  zoom: number,
): { north: number; south: number; west: number; east: number } {
  const n = Math.pow(2, zoom);
  const west = (tx / n) * 360 - 180;
  const east = ((tx + 1) / n) * 360 - 180;
  const north = radToDeg(Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))));
  const south = radToDeg(Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))));
  return { north, south, west, east };
}

export function buildFlightPlan(
  departureIcao: string,
  arrivalIcao: string,
  cruiseAltFt = 34000,
  cruiseSpeedKt = 450,
  departureRunway?: string,
  arrivalRunway?: string,
): FlightPlan {
  const dep: AirportSpec = getAirportByIcao(departureIcao);
  const arr: AirportSpec = getAirportByIcao(arrivalIcao);
  const depRwy = dep.runways.find((r) => r.id === departureRunway) ?? dep.runways[0];
  const arrRwy = arr.runways.find((r) => r.id === arrivalRunway) ?? arr.runways[0];

  const totalDistanceNm = Math.max(10, haversineNm(dep.lat, dep.lon, arr.lat, arr.lon));
  const bearing = initialBearingDeg(dep.lat, dep.lon, arr.lat, arr.lon);

  const sidPt = destinationPoint(dep.lat, dep.lon, depRwy.headingDeg, Math.min(12, totalDistanceNm * 0.15));
  const tocPt = destinationPoint(dep.lat, dep.lon, bearing, Math.min(60, totalDistanceNm * 0.25));
  const midPt = destinationPoint(dep.lat, dep.lon, bearing, totalDistanceNm * 0.5);
  const todPt = destinationPoint(dep.lat, dep.lon, bearing, Math.max(totalDistanceNm * 0.78, totalDistanceNm - 55));
  const starHeading = normalizeHeading(arrRwy.headingDeg + 180);
  const starPt = destinationPoint(arr.lat, arr.lon, starHeading, Math.min(12, totalDistanceNm * 0.15));

  const waypoints: Waypoint[] = [
    { id: dep.icao, name: `${dep.icao} RWY ${depRwy.id}`, lat: dep.lat, lon: dep.lon, targetAltFt: dep.elevationFt, type: 'DEP' },
    { id: `${dep.iata}1D`, name: `${dep.iata} SID Exit`, lat: sidPt.lat, lon: sidPt.lon, targetAltFt: Math.min(8000, cruiseAltFt), type: 'SID' },
    { id: 'TOC', name: 'Top of Climb', lat: tocPt.lat, lon: tocPt.lon, targetAltFt: cruiseAltFt, type: 'ENR' },
    { id: 'MIDWP', name: 'Enroute Fix', lat: midPt.lat, lon: midPt.lon, targetAltFt: cruiseAltFt, type: 'ENR' },
    { id: 'TOD', name: 'Top of Descent', lat: todPt.lat, lon: todPt.lon, targetAltFt: Math.min(12000, cruiseAltFt), type: 'ENR' },
    { id: `${arr.iata}1A`, name: `${arr.iata} ILS Final`, lat: starPt.lat, lon: starPt.lon, targetAltFt: arr.elevationFt + 3000, type: 'STAR' },
    { id: arr.icao, name: `${arr.icao} RWY ${arrRwy.id}`, lat: arr.lat, lon: arr.lon, targetAltFt: arr.elevationFt, type: 'ARR' },
  ];

  const estimatedMinutes = Math.max(12, Math.round((totalDistanceNm / Math.max(200, cruiseSpeedKt)) * 60 + 10));

  return {
    departureIcao: dep.icao,
    departureRunway: depRwy.id,
    arrivalIcao: arr.icao,
    arrivalRunway: arrRwy.id,
    cruiseAltFt,
    totalDistanceNm: Math.round(totalDistanceNm),
    estimatedMinutes,
    waypoints,
    activeWaypointIndex: 1,
  };
}
