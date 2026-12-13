import type { AirportSpec } from '../data/airports';

export interface MountainPeakSpec {
  id: string;
  name: string;
  lat: number;
  lon: number;
  peakElevationM: number;
  radiusKm: number;
  /** Higher exponent makes steeper volcanic cones like Mt. Fuji; lower makes broad mountain ranges */
  sharpness: number;
}

/**
 * Real-world mountain peaks & highland massifs at authentic geodetic coordinates.
 * Used by both the 3D displaced Earth Engine terrain mesh and flight physics AGL / GPWS terrain sensing.
 */
export const GLOBAL_MOUNTAIN_PEAKS: MountainPeakSpec[] = [
  // Japan (clearly visible from Tokyo RJTT / RJAA)
  { id: 'mt-fuji', name: 'Mount Fuji', lat: 35.3606, lon: 138.7274, peakElevationM: 3776, radiusKm: 28, sharpness: 1.85 },
  { id: 'tanzawa', name: 'Tanzawa Mountains', lat: 35.474, lon: 139.163, peakElevationM: 1673, radiusKm: 22, sharpness: 1.4 },
  { id: 'okutama', name: 'Okutama Highlands', lat: 35.855, lon: 138.943, peakElevationM: 2017, radiusKm: 26, sharpness: 1.35 },
  { id: 'mt-tsukuba', name: 'Mount Tsukuba', lat: 36.2254, lon: 140.1067, peakElevationM: 877, radiusKm: 13, sharpness: 1.6 },
  { id: 'boso-hills', name: 'Boso Peninsula Hills', lat: 35.165, lon: 140.02, peakElevationM: 408, radiusKm: 15, sharpness: 1.3 },

  // Vietnam (Hanoi VVNB, Da Nang VVDN, Vinh VVVH, Ho Chi Minh VVTS)
  { id: 'tam-dao', name: 'Tam Dao Mountain Range', lat: 21.456, lon: 105.643, peakElevationM: 1592, radiusKm: 22, sharpness: 1.45 },
  { id: 'ba-vi', name: 'Ba Vi Mountain', lat: 21.059, lon: 105.364, peakElevationM: 1296, radiusKm: 18, sharpness: 1.55 },
  { id: 'soc-son-hills', name: 'Soc Son Ridge', lat: 21.298, lon: 105.815, peakElevationM: 462, radiusKm: 8.5, sharpness: 1.5 },
  { id: 'ba-na-hills', name: 'Ba Na Hills', lat: 15.996, lon: 107.988, peakElevationM: 1487, radiusKm: 19, sharpness: 1.45 },
  { id: 'hai-van-pass', name: 'Hai Van Mountain', lat: 16.191, lon: 108.128, peakElevationM: 1172, radiusKm: 14, sharpness: 1.5 },
  { id: 'son-tra', name: 'Son Tra Peninsula Peak', lat: 16.122, lon: 108.281, peakElevationM: 696, radiusKm: 6.5, sharpness: 1.65 },
  { id: 'hong-linh', name: 'Hong Linh Mountains', lat: 18.545, lon: 105.755, peakElevationM: 678, radiusKm: 13, sharpness: 1.5 },
  { id: 'nui-ba-den', name: 'Ba Den Mountain', lat: 11.373, lon: 106.174, peakElevationM: 986, radiusKm: 11, sharpness: 1.85 },

  // Thailand (Bangkok hills / Khao Yai / Chiang Mai)
  { id: 'khao-yai', name: 'Khao Yai Massif', lat: 14.439, lon: 101.372, peakElevationM: 1351, radiusKm: 34, sharpness: 1.3 },
  { id: 'khao-khiao', name: 'Khao Khiao Chonburi', lat: 13.247, lon: 101.072, peakElevationM: 798, radiusKm: 16, sharpness: 1.45 },
  { id: 'doi-suthep', name: 'Doi Suthep', lat: 18.805, lon: 98.921, peakElevationM: 1676, radiusKm: 18, sharpness: 1.5 },

  // United States (KLAX, KSFO, KJFK, KORD)
  { id: 'san-gabriel', name: 'San Gabriel Mountains', lat: 34.235, lon: -118.06, peakElevationM: 1860, radiusKm: 28, sharpness: 1.35 },
  { id: 'mt-baldy', name: 'Mount San Antonio (Baldy)', lat: 34.289, lon: -117.646, peakElevationM: 3068, radiusKm: 26, sharpness: 1.55 },
  { id: 'santa-monica-mtns', name: 'Santa Monica Mountains', lat: 34.105, lon: -118.55, peakElevationM: 948, radiusKm: 18, sharpness: 1.4 },
  { id: 'palos-verdes', name: 'Palos Verdes Hills', lat: 33.755, lon: -118.365, peakElevationM: 451, radiusKm: 7.5, sharpness: 1.5 },
  { id: 'mt-tamalpais', name: 'Mount Tamalpais', lat: 37.9235, lon: -122.5965, peakElevationM: 784, radiusKm: 13, sharpness: 1.55 },
  { id: 'mt-diablo', name: 'Mount Diablo', lat: 37.8816, lon: -121.9142, peakElevationM: 1173, radiusKm: 16, sharpness: 1.6 },
  { id: 'santa-cruz-mtns', name: 'Santa Cruz Mountains', lat: 37.42, lon: -122.31, peakElevationM: 810, radiusKm: 16, sharpness: 1.35 },
  { id: 'san-bruno-mtn', name: 'San Bruno Mountain', lat: 37.688, lon: -122.435, peakElevationM: 401, radiusKm: 4.8, sharpness: 1.55 },
  { id: 'hudson-highlands', name: 'Hudson Highlands', lat: 41.39, lon: -73.96, peakElevationM: 495, radiusKm: 22, sharpness: 1.35 },
  { id: 'mt-rainier', name: 'Mount Rainier', lat: 46.8523, lon: -121.7603, peakElevationM: 4392, radiusKm: 32, sharpness: 1.85 },

  // Hong Kong / Korea / Taiwan / Asia-Pacific
  { id: 'lantau-peak', name: 'Lantau Peak', lat: 22.2535, lon: 113.9192, peakElevationM: 934, radiusKm: 6.2, sharpness: 1.65 },
  { id: 'tai-mo-shan', name: 'Tai Mo Shan', lat: 22.4119, lon: 114.1225, peakElevationM: 957, radiusKm: 10, sharpness: 1.55 },
  { id: 'victoria-peak', name: 'Victoria Peak', lat: 22.2759, lon: 114.1455, peakElevationM: 552, radiusKm: 4.5, sharpness: 1.6 },
  { id: 'bukhansan', name: 'Bukhansan', lat: 37.658, lon: 126.978, peakElevationM: 836, radiusKm: 14, sharpness: 1.55 },
  { id: 'blue-mountains', name: 'Blue Mountains NSW', lat: -33.71, lon: 150.31, peakElevationM: 1189, radiusKm: 42, sharpness: 1.25 },
  { id: 'mt-everest', name: 'Mount Everest / Himalayas', lat: 27.9881, lon: 86.925, peakElevationM: 8849, radiusKm: 65, sharpness: 1.6 },

  // Europe / UK / Middle East / South America
  { id: 'surrey-hills', name: 'Surrey Hills / Leith Hill', lat: 51.176, lon: -0.371, peakElevationM: 294, radiusKm: 16, sharpness: 1.3 },
  { id: 'taunus-mtns', name: 'Taunus Mountains (Frankfurt)', lat: 50.232, lon: 8.458, peakElevationM: 881, radiusKm: 20, sharpness: 1.4 },
  { id: 'sierra-guadarrama', name: 'Sierra de Guadarrama (Madrid)', lat: 40.85, lon: -3.95, peakElevationM: 2428, radiusKm: 36, sharpness: 1.35 },
  { id: 'albani-hills', name: 'Alban Hills (Rome)', lat: 41.75, lon: 12.71, peakElevationM: 949, radiusKm: 15, sharpness: 1.45 },
  { id: 'mont-blanc', name: 'Mont Blanc / Alps', lat: 45.8326, lon: 6.8652, peakElevationM: 4808, radiusKm: 55, sharpness: 1.5 },
  { id: 'matterhorn', name: 'Matterhorn / Pennine Alps', lat: 45.9766, lon: 7.6586, peakElevationM: 4478, radiusKm: 42, sharpness: 1.65 },
  { id: 'hajar-mtns', name: 'Al Hajar Mountains', lat: 25.15, lon: 56.08, peakElevationM: 1527, radiusKm: 35, sharpness: 1.35 },
  { id: 'corcovado', name: 'Corcovado & Tijuca Massif', lat: -22.9519, lon: -43.2105, peakElevationM: 710, radiusKm: 8, sharpness: 1.65 },
];

const DEG_TO_RAD = Math.PI / 180;
const KM_PER_LAT_DEG = 111.32;

function fastApproxDistKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLatKm = (lat2 - lat1) * KM_PER_LAT_DEG;
  const cosLat = Math.cos(((lat1 + lat2) * 0.5) * DEG_TO_RAD);
  const dLonKm = (lon2 - lon1) * KM_PER_LAT_DEG * cosLat;
  return Math.hypot(dLatKm, dLonKm);
}

/**
 * Deterministic multi-octave ridge undulation (in meters) to give real mountain flanks natural crags & ridgelines.
 */
function mountainRidgeDetail(lat: number, lon: number): number {
  const a = Math.sin(lat * 42.0 + lon * 31.0) * Math.cos(lon * 47.0 - lat * 23.0);
  const b = Math.sin(lat * 118.0 - lon * 94.0) * 0.45;
  const c = Math.cos(lat * 235.0 + lon * 197.0) * 0.2;
  return (a + b + c) / 1.65; // roughly [-1, 1]
}

/**
 * Samples real-world MSL terrain elevation in meters at any geodetic (lat, lon).
 * Flattens smoothly around known airport runway pads so runways, taxiways, and terminals stay 100% level.
 */
export function sampleTerrainElevationM(
  lat: number,
  lon: number,
  knownAirports?: readonly AirportSpec[],
): number {
  let elevM = 0;

  // Accumulate nearby real mountain massifs
  for (let i = 0; i < GLOBAL_MOUNTAIN_PEAKS.length; i++) {
    const pk = GLOBAL_MOUNTAIN_PEAKS[i];
    // Quick bounding-box reject before trig
    const maxDeg = pk.radiusKm / 80 + 0.05;
    if (Math.abs(lat - pk.lat) > maxDeg || Math.abs(lon - pk.lon) > maxDeg * 1.6) {
      continue;
    }
    const dKm = fastApproxDistKm(lat, lon, pk.lat, pk.lon);
    if (dKm < pk.radiusKm) {
      const t = 1 - dKm / pk.radiusKm;
      // Smooth bell + volcanic/alpine sharpness + deterministic ridgeline crags
      const baseProfile = Math.pow(t, pk.sharpness) * (3 - 2 * t);
      const ridgeMod = 1 + 0.16 * mountainRidgeDetail(lat, lon) * Math.sin(t * Math.PI);
      const contrib = pk.peakElevationM * baseProfile * ridgeMod;
      // Blend smoothly with max + gentle additive shoulder for overlapping ranges
      elevM = Math.max(elevM, contrib) + Math.min(elevM, contrib) * 0.22;
    }
  }

  // Subtle natural rolling foothills everywhere inland (so terrain is never dead flat outside airports)
  const regionalWave =
    Math.sin(lat * 9.5 + 1.1) * Math.cos(lon * 8.7 - 0.6) * 0.5 +
    Math.sin(lat * 21.3 - lon * 18.9) * 0.35 +
    Math.cos(lat * 44.1 + lon * 39.2) * 0.15;
  const foothillsM = Math.max(0, (regionalWave - 0.12) * 145);
  elevM = Math.max(elevM, foothillsM);

  // Smooth airport runway plateau flattening (guarantees 100% level runways & ultra-long dry lakebeds)
  if (knownAirports && knownAirports.length > 0) {
    let minFactor = 1;
    let nearestAirportElevM = 0;
    for (let i = 0; i < knownAirports.length; i++) {
      const ap = knownAirports[i];
      if (Math.abs(lat - ap.lat) > 0.24 || Math.abs(lon - ap.lon) > 0.28) continue;
      const dKm = fastApproxDistKm(lat, lon, ap.lat, ap.lon);
      let maxExtentKm = 3.2;
      for (let r = 0; r < ap.runways.length; r++) {
        const rwy = ap.runways[r];
        const extentKm = (Math.hypot(rwy.offsetX, rwy.offsetZ) + rwy.lengthM * 0.55) / 1000;
        if (extentKm > maxExtentKm) maxExtentKm = extentKm;
      }
      const flatRadiusKm = Math.max(3.2, maxExtentKm + 0.9);
      const blendOuterKm = flatRadiusKm + 3.2;
      if (dKm <= flatRadiusKm) {
        return ap.elevationFt * 0.3048;
      }
      if (dKm < blendOuterKm) {
        const u = (dKm - flatRadiusKm) / (blendOuterKm - flatRadiusKm);
        const smooth = u * u * (3 - 2 * u);
        if (smooth < minFactor) {
          minFactor = smooth;
          nearestAirportElevM = ap.elevationFt * 0.3048;
        }
      }
    }
    if (minFactor < 1) {
      elevM = nearestAirportElevM + (elevM - nearestAirportElevM) * minFactor;
    }
  }

  return Math.max(0, elevM);
}

/**
 * Returns local Three.js Y height (meters ABOVE originAirport elevation) for a local (x, z) point
 * where +X = East, +Z = South.
 */
export function sampleLocalTerrainY(
  originAirport: AirportSpec,
  localX: number,
  localZ: number,
  knownAirports?: readonly AirportSpec[],
): number {
  const cosLat = Math.max(0.1, Math.cos(originAirport.lat * DEG_TO_RAD));
  const lat = originAirport.lat - localZ / 111320;
  const lon = originAirport.lon + localX / (111320 * cosLat);
  const mslM = sampleTerrainElevationM(lat, lon, knownAirports ?? [originAirport]);
  const originElevM = originAirport.elevationFt * 0.3048;
  return Math.max(0, mslM - originElevM);
}

/**
 * Computes subtle hypsometric RGB tint multiplier (to multiply onto Earth Engine satellite texture)
 * so high mountains show crisp alpine rock & snowline shading while valleys stay vibrant satellite green/urban.
 */
export function getElevationVertexTint(localElevM: number): [number, number, number] {
  if (localElevM < 60) {
    return [1.0, 1.0, 1.0];
  }
  if (localElevM < 450) {
    // Lush forested hill shading
    const t = (localElevM - 60) / 390;
    return [1.0 - t * 0.08, 1.0 - t * 0.03, 1.0 - t * 0.1];
  }
  if (localElevM < 1350) {
    // Highland ridge & rocky slope warmth
    const t = (localElevM - 450) / 900;
    return [0.92 + t * 0.08, 0.97 - t * 0.07, 0.9 - t * 0.06];
  }
  if (localElevM < 2450) {
    // Alpine granite & light scree
    const t = (localElevM - 1350) / 1100;
    return [1.0 + t * 0.12, 0.9 + t * 0.2, 0.84 + t * 0.28];
  }
  // Snow-capped high mountain summit (e.g. Mt. Fuji / Alps / Himalayas)
  const t = Math.min(1, (localElevM - 2450) / 900);
  return [1.12 + t * 0.22, 1.1 + t * 0.24, 1.12 + t * 0.26];
}
