import * as THREE from 'three';
import { AirportSpec } from '../data/airports';
import { DestructibleObjectDef } from './destructibleWorld';

export type IconicLandmarkType =
  | 'wtc-tower'
  | 'prince-palace-hotel'
  | 'mahanakhon-tower'
  | 'landmark-81'
  | 'bitexco-tower'
  | 'lotte-center-hanoi'
  | 'danang-sun-wheel'
  | 'empire-state'
  | 'statue-of-liberty'
  | 'golden-gate-bridge'
  | 'transamerica-pyramid'
  | 'us-bank-tower'
  | 'willis-tower'
  | 'big-ben'
  | 'the-shard'
  | 'london-eye'
  | 'tokyo-skytree'
  | 'tokyo-tower'
  | 'eiffel-tower'
  | 'burj-khalifa'
  | 'burj-al-arab'
  | 'marina-bay-sands'
  | 'petronas-twin-towers'
  | 'sydney-opera-house'
  | 'oriental-pearl-tower'
  | 'bank-of-china-tower'
  | 'lotte-world-tower'
  | 'colosseum'
  | 'leaning-tower-pisa'
  | 'dutch-windmill'
  | 'commerzbank-tower'
  | 'cuatro-torres'
  | 'katara-towers'
  | 'galata-tower'
  | 'cn-tower'
  | 'taj-mahal'
  | 'giza-pyramid'
  | 'christ-redeemer';

export interface IconicLandmarkSpec {
  /** Globally unique ID — guarantees every iconic building exists ONCE on Earth with ZERO duplicates */
  id: string;
  name: string;
  city: string;
  country: string;
  type: IconicLandmarkType;
  /** Exact real-world WGS84 geodetic latitude */
  lat: number;
  /** Exact real-world WGS84 geodetic longitude */
  lon: number;
  heightM: number;
  radiusM: number;
  durability: number;
  colorHex: string;
  hasAntennaSpire?: boolean;
  architectureNote?: string;
  podiumFloors?: number;
  roundTowers?: number;
  rectTowers?: number;
}

/**
 * SINGLE GLOBAL AUTHORITATIVE LANDMARK REGISTRY
 * Every building below exists ONCE at its true real-world GPS coordinates (ZERO copies, ZERO airport clones).
 */
export const GLOBAL_ICONIC_LANDMARKS: readonly IconicLandmarkSpec[] = [
  // ==================== THAILAND (Bangkok — ONE original each, visible from both VTBS & VTBD) ====================
  {
    id: 'global-prince-palace-hotel-bkk',
    name: 'Prince Palace Hotel Bangkok',
    city: 'Bangkok',
    country: 'Thailand',
    type: 'prince-palace-hotel',
    lat: 13.7534,
    lon: 100.517,
    heightM: 172,
    radiusM: 72,
    durability: 112,
    colorHex: '#e7dcc8',
    architectureNote: '2 Round Towers + 1 Rectangular Tower atop 10-Story Podium',
    podiumFloors: 10,
    roundTowers: 2,
    rectTowers: 1,
  },
  {
    id: 'global-mahanakhon-bkk',
    name: 'King Power Mahanakhon',
    city: 'Bangkok',
    country: 'Thailand',
    type: 'mahanakhon-tower',
    lat: 13.7234,
    lon: 100.5284,
    heightM: 314,
    radiusM: 38,
    durability: 118,
    colorHex: '#60a5fa',
  },

  // ==================== VIETNAM ====================
  {
    id: 'global-lotte-center-hanoi',
    name: 'Lotte Center Hanoi',
    city: 'Hanoi',
    country: 'Vietnam',
    type: 'lotte-center-hanoi',
    lat: 21.0318,
    lon: 105.8124,
    heightM: 272,
    radiusM: 42,
    durability: 115,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-landmark-81-hcmc',
    name: 'Vincom Landmark 81',
    city: 'Ho Chi Minh City',
    country: 'Vietnam',
    type: 'landmark-81',
    lat: 10.795,
    lon: 106.7219,
    heightM: 461,
    radiusM: 46,
    durability: 122,
    colorHex: '#93c5fd',
  },
  {
    id: 'global-bitexco-hcmc',
    name: 'Bitexco Financial Tower',
    city: 'Ho Chi Minh City',
    country: 'Vietnam',
    type: 'bitexco-tower',
    lat: 10.7716,
    lon: 106.7044,
    heightM: 262,
    radiusM: 36,
    durability: 112,
    colorHex: '#64748b',
  },
  {
    id: 'global-danang-sun-wheel',
    name: 'Da Nang Sun Wheel',
    city: 'Da Nang',
    country: 'Vietnam',
    type: 'danang-sun-wheel',
    lat: 16.0402,
    lon: 108.2279,
    heightM: 115,
    radiusM: 58,
    durability: 88,
    colorHex: '#f59e0b',
  },

  // ==================== UNITED STATES (WTC Twin Towers at EXACT Lower Manhattan coordinates) ====================
  {
    id: 'global-wtc-north-tower-1',
    name: 'World Trade Center North (Tower 1)',
    city: 'New York',
    country: 'United States',
    type: 'wtc-tower',
    lat: 40.7127,
    lon: -74.0134,
    heightM: 417,
    radiusM: 38,
    durability: 125,
    colorHex: '#d5dde8',
    hasAntennaSpire: true,
    architectureNote: '110-Story Silver Aluminum Tube-Frame Tower with 110m Broadcast Spire',
  },
  {
    id: 'global-wtc-south-tower-2',
    name: 'World Trade Center South (Tower 2)',
    city: 'New York',
    country: 'United States',
    type: 'wtc-tower',
    lat: 40.7115,
    lon: -74.0132,
    heightM: 415,
    radiusM: 38,
    durability: 125,
    colorHex: '#d5dde8',
    hasAntennaSpire: false,
    architectureNote: '110-Story Silver Aluminum Tube-Frame Tower with Rooftop Observation Deck',
  },
  {
    id: 'global-empire-state-nyc',
    name: 'Empire State Building',
    city: 'New York',
    country: 'United States',
    type: 'empire-state',
    lat: 40.7484,
    lon: -73.9857,
    heightM: 443,
    radiusM: 42,
    durability: 124,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-statue-of-liberty-nyc',
    name: 'Statue of Liberty',
    city: 'New York',
    country: 'United States',
    type: 'statue-of-liberty',
    lat: 40.6892,
    lon: -74.0445,
    heightM: 93,
    radiusM: 28,
    durability: 92,
    colorHex: '#5eead4',
  },
  {
    id: 'global-golden-gate-bridge-sf',
    name: 'Golden Gate Bridge',
    city: 'San Francisco',
    country: 'United States',
    type: 'golden-gate-bridge',
    lat: 37.8199,
    lon: -122.4783,
    heightM: 227,
    radiusM: 120,
    durability: 118,
    colorHex: '#c2410c',
  },
  {
    id: 'global-transamerica-pyramid-sf',
    name: 'Transamerica Pyramid',
    city: 'San Francisco',
    country: 'United States',
    type: 'transamerica-pyramid',
    lat: 37.7952,
    lon: -122.4028,
    heightM: 260,
    radiusM: 36,
    durability: 114,
    colorHex: '#f1f5f9',
  },
  {
    id: 'global-us-bank-tower-la',
    name: 'U.S. Bank Tower',
    city: 'Los Angeles',
    country: 'United States',
    type: 'us-bank-tower',
    lat: 34.051,
    lon: -118.2544,
    heightM: 310,
    radiusM: 38,
    durability: 116,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-willis-tower-chi',
    name: 'Willis Tower (Sears Tower)',
    city: 'Chicago',
    country: 'United States',
    type: 'willis-tower',
    lat: 41.8789,
    lon: -87.6359,
    heightM: 442,
    radiusM: 48,
    durability: 126,
    colorHex: '#1e293b',
  },

  // ==================== UNITED KINGDOM ====================
  {
    id: 'global-the-shard-london',
    name: 'The Shard',
    city: 'London',
    country: 'United Kingdom',
    type: 'the-shard',
    lat: 51.5045,
    lon: -0.0865,
    heightM: 310,
    radiusM: 38,
    durability: 114,
    colorHex: '#7dd3fc',
  },
  {
    id: 'global-big-ben-london',
    name: 'Big Ben (Elizabeth Tower)',
    city: 'London',
    country: 'United Kingdom',
    type: 'big-ben',
    lat: 51.5007,
    lon: -0.1246,
    heightM: 96,
    radiusM: 24,
    durability: 102,
    colorHex: '#d4b483',
  },
  {
    id: 'global-london-eye',
    name: 'London Eye',
    city: 'London',
    country: 'United Kingdom',
    type: 'london-eye',
    lat: 51.5033,
    lon: -0.1196,
    heightM: 135,
    radiusM: 64,
    durability: 86,
    colorHex: '#f8fafc',
  },

  // ==================== JAPAN ====================
  {
    id: 'global-tokyo-skytree',
    name: 'Tokyo Skytree',
    city: 'Tokyo',
    country: 'Japan',
    type: 'tokyo-skytree',
    lat: 35.7101,
    lon: 139.8107,
    heightM: 634,
    radiusM: 44,
    durability: 124,
    colorHex: '#e2e8f0',
  },
  {
    id: 'global-tokyo-tower',
    name: 'Tokyo Tower',
    city: 'Tokyo',
    country: 'Japan',
    type: 'tokyo-tower',
    lat: 35.6586,
    lon: 139.7454,
    heightM: 333,
    radiusM: 38,
    durability: 110,
    colorHex: '#ea580c',
  },

  // ==================== EUROPE ====================
  {
    id: 'global-eiffel-tower-paris',
    name: 'Eiffel Tower',
    city: 'Paris',
    country: 'France',
    type: 'eiffel-tower',
    lat: 48.8584,
    lon: 2.2945,
    heightM: 330,
    radiusM: 52,
    durability: 108,
    colorHex: '#8c745c',
  },
  {
    id: 'global-commerzbank-frankfurt',
    name: 'Commerzbank Tower',
    city: 'Frankfurt',
    country: 'Germany',
    type: 'commerzbank-tower',
    lat: 50.1111,
    lon: 8.6743,
    heightM: 300,
    radiusM: 36,
    durability: 116,
    colorHex: '#94a3b8',
  },
  {
    id: 'global-dutch-windmill-nl',
    name: 'Kinderdijk Historic Windmill',
    city: 'Amsterdam',
    country: 'Netherlands',
    type: 'dutch-windmill',
    lat: 52.3452,
    lon: 4.8856,
    heightM: 48,
    radiusM: 28,
    durability: 78,
    colorHex: '#92400e',
  },
  {
    id: 'global-cuatro-torres-madrid',
    name: 'Cuatro Torres Business Area',
    city: 'Madrid',
    country: 'Spain',
    type: 'cuatro-torres',
    lat: 40.4776,
    lon: -3.6889,
    heightM: 250,
    radiusM: 64,
    durability: 118,
    colorHex: '#64748b',
  },
  {
    id: 'global-colosseum-rome',
    name: 'Roman Colosseum',
    city: 'Rome',
    country: 'Italy',
    type: 'colosseum',
    lat: 41.8902,
    lon: 12.4922,
    heightM: 48,
    radiusM: 76,
    durability: 115,
    colorHex: '#d6c29f',
  },
  {
    id: 'global-leaning-tower-pisa',
    name: 'Leaning Tower of Pisa',
    city: 'Pisa',
    country: 'Italy',
    type: 'leaning-tower-pisa',
    lat: 43.723,
    lon: 10.3966,
    heightM: 57,
    radiusM: 18,
    durability: 92,
    colorHex: '#f5f0e6',
  },
  {
    id: 'global-galata-tower-istanbul',
    name: 'Galata Tower',
    city: 'Istanbul',
    country: 'Turkey',
    type: 'galata-tower',
    lat: 41.0256,
    lon: 28.9742,
    heightM: 67,
    radiusM: 20,
    durability: 104,
    colorHex: '#b8a992',
  },

  // ==================== MIDDLE EAST ====================
  {
    id: 'global-burj-khalifa-dubai',
    name: 'Burj Khalifa',
    city: 'Dubai',
    country: 'United Arab Emirates',
    type: 'burj-khalifa',
    lat: 25.1972,
    lon: 55.2744,
    heightM: 828,
    radiusM: 56,
    durability: 136,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-burj-al-arab-dubai',
    name: 'Burj Al Arab',
    city: 'Dubai',
    country: 'United Arab Emirates',
    type: 'burj-al-arab',
    lat: 25.1412,
    lon: 55.1852,
    heightM: 321,
    radiusM: 46,
    durability: 118,
    colorHex: '#f8fafc',
  },
  {
    id: 'global-katara-towers-doha',
    name: 'Katara Towers Lusail',
    city: 'Doha',
    country: 'Qatar',
    type: 'katara-towers',
    lat: 25.3941,
    lon: 51.525,
    heightM: 211,
    radiusM: 64,
    durability: 116,
    colorHex: '#e2e8f0',
  },

  // ==================== ASIA-PACIFIC & WORLDWIDE ====================
  {
    id: 'global-marina-bay-sands-sg',
    name: 'Marina Bay Sands',
    city: 'Singapore',
    country: 'Singapore',
    type: 'marina-bay-sands',
    lat: 1.2834,
    lon: 103.8607,
    heightM: 207,
    radiusM: 94,
    durability: 122,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-petronas-twin-towers-kl',
    name: 'Petronas Twin Towers',
    city: 'Kuala Lumpur',
    country: 'Malaysia',
    type: 'petronas-twin-towers',
    lat: 3.1579,
    lon: 101.7116,
    heightM: 452,
    radiusM: 64,
    durability: 128,
    colorHex: '#e2e8f0',
  },
  {
    id: 'global-bank-of-china-hk',
    name: 'Bank of China Tower',
    city: 'Hong Kong',
    country: 'China',
    type: 'bank-of-china-tower',
    lat: 22.2793,
    lon: 114.1616,
    heightM: 367,
    radiusM: 38,
    durability: 120,
    colorHex: '#93c5fd',
  },
  {
    id: 'global-oriental-pearl-shanghai',
    name: 'Oriental Pearl Tower',
    city: 'Shanghai',
    country: 'China',
    type: 'oriental-pearl-tower',
    lat: 31.2397,
    lon: 121.4998,
    heightM: 468,
    radiusM: 48,
    durability: 116,
    colorHex: '#ec4899',
  },
  {
    id: 'global-lotte-world-tower-seoul',
    name: 'Lotte World Tower',
    city: 'Seoul',
    country: 'South Korea',
    type: 'lotte-world-tower',
    lat: 37.5125,
    lon: 127.1025,
    heightM: 555,
    radiusM: 44,
    durability: 128,
    colorHex: '#bae6fd',
  },
  {
    id: 'global-sydney-opera-house',
    name: 'Sydney Opera House',
    city: 'Sydney',
    country: 'Australia',
    type: 'sydney-opera-house',
    lat: -33.8568,
    lon: 151.2153,
    heightM: 65,
    radiusM: 76,
    durability: 96,
    colorHex: '#f8fafc',
  },
  {
    id: 'global-cn-tower-toronto',
    name: 'CN Tower',
    city: 'Toronto',
    country: 'Canada',
    type: 'cn-tower',
    lat: 43.6426,
    lon: -79.3871,
    heightM: 553,
    radiusM: 34,
    durability: 118,
    colorHex: '#cbd5e1',
  },
  {
    id: 'global-taj-mahal-agra',
    name: 'Taj Mahal',
    city: 'Agra',
    country: 'India',
    type: 'taj-mahal',
    lat: 27.1751,
    lon: 78.0421,
    heightM: 73,
    radiusM: 62,
    durability: 102,
    colorHex: '#f8fafc',
  },
  {
    id: 'global-giza-pyramid-cairo',
    name: 'Great Pyramid of Giza',
    city: 'Cairo',
    country: 'Egypt',
    type: 'giza-pyramid',
    lat: 29.9792,
    lon: 31.1342,
    heightM: 139,
    radiusM: 115,
    durability: 150,
    colorHex: '#d6b67c',
  },
  {
    id: 'global-christ-redeemer-rio',
    name: 'Christ the Redeemer',
    city: 'Rio de Janeiro',
    country: 'Brazil',
    type: 'christ-redeemer',
    lat: -22.9519,
    lon: -43.2105,
    heightM: 38,
    radiusM: 28,
    durability: 96,
    colorHex: '#e2e8f0',
  },
];

const DEG_TO_RAD = Math.PI / 180;

export function approxLandmarkDistKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * 111.32;
  const cosLat = Math.cos(((lat1 + lat2) * 0.5) * DEG_TO_RAD);
  const dLon = (lon2 - lon1) * 111.32 * cosLat;
  return Math.hypot(dLat, dLon);
}

/**
 * Converts a landmark's true real-world (lat, lon) to local meters (East=+X, South=+Z)
 * relative to a given origin (originLat, originLon).
 */
export function landmarkLatLonToLocal(
  originLat: number,
  originLon: number,
  lat: number,
  lon: number,
): { x: number; z: number } {
  const cosLat = Math.max(0.1, Math.cos(originLat * DEG_TO_RAD));
  const x = (lon - originLon) * 111320 * cosLat;
  const z = -(lat - originLat) * 111320;
  return { x, z };
}

/**
 * Returns ONLY the real original global landmarks within `maxDistKm` of `(lat, lon)`.
 * Guaranteed 100% unique (zero duplicates, zero clones).
 */
export function getNearbyUniqueLandmarks(lat: number, lon: number, maxDistKm = 65): IconicLandmarkSpec[] {
  return GLOBAL_ICONIC_LANDMARKS.filter((lm) => approxLandmarkDistKm(lat, lon, lm.lat, lm.lon) <= maxDistKm);
}

/**
 * Convenience query returning unique real landmarks within 60 km of an airport.
 */
export function getIconicLandmarksForAirport(airport: AirportSpec): IconicLandmarkSpec[] {
  return getNearbyUniqueLandmarks(airport.lat, airport.lon, 60);
}

function createWtcSilverFacadeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#c8d1dc';
  ctx.fillRect(0, 0, 256, 512);
  for (let x = 0; x < 256; x += 6) {
    ctx.fillStyle = '#e5ebf3';
    ctx.fillRect(x, 0, 3, 512);
    ctx.fillStyle = '#334155';
    ctx.fillRect(x + 3, 0, 2, 512);
    ctx.fillStyle = '#b4c0ce';
    ctx.fillRect(x + 5, 0, 1, 512);
  }
  for (const bandY of [160, 330, 492]) {
    ctx.fillStyle = '#3b4756';
    ctx.fillRect(0, bandY, 256, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Builds ONE globally unique iconic 3D landmark at exact local coordinates `(localX, localY, localZ)`.
 */
export function buildSingleIconicLandmark(
  spec: IconicLandmarkSpec,
  localX: number,
  localY: number,
  localZ: number,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures?: THREE.Texture[] },
): { group: THREE.Group; destructible: DestructibleObjectDef } {
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.materials.push(m);
    return m;
  };

  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444 }));

  const landmarkGroup = new THREE.Group();
  landmarkGroup.name = `landmark-${spec.id}`;
  landmarkGroup.position.set(localX, localY, localZ);
  const tiers: THREE.Object3D[] = [];

  const addTier = (baseY: number): THREE.Group => {
    const tg = new THREE.Group();
    tg.position.y = baseY;
    tg.userData.baseY = baseY;
    landmarkGroup.add(tg);
    tiers.push(tg);
    return tg;
  };

  const stdMat = (color: string, roughness = 0.48, metalness = 0.28) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const glassMat = (color = '#1e3a5f', emissive = '#0f2942') =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.16,
        metalness: 0.72,
        emissive: new THREE.Color(emissive),
        emissiveIntensity: 0.22,
      }),
    );

  if (spec.type === 'wtc-tower') {
    const wtcTex = createWtcSilverFacadeTexture();
    if (wtcTex && disposables.textures) disposables.textures.push(wtcTex);
    const facadeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dde5ef',
        map: wtcTex ?? undefined,
        roughness: 0.28,
        metalness: 0.62,
      }),
    );
    const lobbyMat = stdMat('#c8d2de', 0.34, 0.56);
    const roofMat = stdMat('#475569', 0.55, 0.35);
    const spireMat = stdMat('#f1f5f9', 0.28, 0.78);

    const tierCount = 5;
    const tierH = spec.heightM / tierCount;
    const width = 63.4;

    for (let t = 0; t < tierCount; t++) {
      const tg = addTier(t * tierH);
      const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width, tierH, width)), t === 0 ? lobbyMat : facadeMat);
      shaft.position.y = tierH / 2;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      tg.add(shaft);

      if (t === 0) {
        const tridentBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 1.4, 22, width + 1.4)), facadeMat);
        tridentBand.position.y = 11;
        tg.add(tridentBand);
      }
      if (t === tierCount - 1) {
        const roofHat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.8, 5, width + 0.8)), roofMat);
        roofHat.position.y = tierH + 2.5;
        tg.add(roofHat);

        if (spec.hasAntennaSpire) {
          const mastBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12, 10, 12)), roofMat);
          mastBase.position.y = tierH + 8;
          tg.add(mastBase);
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 2.8, 110, 10)), spireMat);
          spire.position.y = tierH + 63;
          tg.add(spire);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.6, 8, 8)), beaconMat);
          beacon.position.y = tierH + 119;
          tg.add(beacon);
        } else {
          const obsDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(42, 4, 42)), spireMat);
          obsDeck.position.y = tierH + 6.5;
          tg.add(obsDeck);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.4, 8, 8)), beaconMat);
          beacon.position.y = tierH + 11;
          tg.add(beacon);
        }
      }
    }
  } else if (spec.type === 'prince-palace-hotel') {
      // =========================================================================
      // PRINCE PALACE HOTEL (BO BAE TOWER, BANGKOK, THAILAND)
      // Built to exact architectural spec:
      //  - 10-story podium base block (36m tall: 10 visible floor bands + retail atrium + rooftop pool deck)
      //  - 2 tall cylindrical/round towers rising symmetrically from top of podium (left & right)
      //  - 1 tall rectangular slab tower rising behind/center atop the 10-story podium
      // =========================================================================
      const creamMat = stdMat('#ede2cc', 0.52, 0.12);
      const warmStoneMat = stdMat('#d6c6a8', 0.62, 0.08);
      const hotelGlassMat = glassMat('#1d4e68', '#0c2d42');
      const roofCrownMat = stdMat('#9c8462', 0.45, 0.22);
      const poolWaterMat = trackMat(
        new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.15, metalness: 0.35 }),
      );

      // TIER 0: 10-Story Podium Base Block (height = 44m = 10 floors x 4.4m)
      const podiumH = 44;
      const podiumW = 128;
      const podiumD = 88;
      const tPodium = addTier(0);

      const podiumCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(podiumW, podiumH, podiumD)), creamMat);
      podiumCore.position.y = podiumH / 2;
      podiumCore.castShadow = true;
      podiumCore.receiveShadow = true;
      tPodium.add(podiumCore);

      // 10 distinct architectural horizontal window/floor bands around the 10-story podium
      const floorBandGeo = trackGeo(new THREE.BoxGeometry(podiumW + 1.6, 1.8, podiumD + 1.6));
      for (let fl = 0; fl < 10; fl++) {
        const band = new THREE.Mesh(floorBandGeo, fl === 0 ? warmStoneMat : hotelGlassMat);
        band.position.y = 2.6 + fl * 4.2;
        tPodium.add(band);
      }
      // Podium parapet & rooftop resort terrace swimming pool deck on top of floor 10
      const parapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(podiumW + 3.5, 2.6, podiumD + 3.5)), warmStoneMat);
      parapet.position.y = podiumH + 1.3;
      tPodium.add(parapet);
      const roofPool = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 0.7, 16)), poolWaterMat);
      roofPool.position.set(0, podiumH + 0.6, 26);
      tPodium.add(roofPool);

      // TIER 1 & TIER 2: Rising directly from top of 10-story podium (y = 44m .. 172m)
      // - 2 Round Cylindrical Towers (left X = -38, right X = +38, Z = +12, radius 18.5m, height 112m above podium)
      // - 1 Rectangular Tower (center-rear X = 0, Z = -18, width 46m x depth 25m, height 124m above podium)
      const roundTowerSegH = 56; // 2 tiers -> 112m above 44m podium = 156m total
      const rectTowerSegH = 62; // 2 tiers -> 124m above 44m podium = 168m total
      const roundCylGeo = trackGeo(new THREE.CylinderGeometry(18.2, 18.8, roundTowerSegH, 24));
      const roundGlassGeo = trackGeo(new THREE.CylinderGeometry(18.95, 18.95, 2.5, 24));
      const rectShaftGeo = trackGeo(new THREE.BoxGeometry(46, rectTowerSegH, 25));
      const rectGlassGeo = trackGeo(new THREE.BoxGeometry(47.0, 2.5, 26.0));

      for (let seg = 0; seg < 2; seg++) {
        const tTower = addTier(podiumH + seg * roundTowerSegH);

        // 2 Round Towers (Left & Right)
        for (const sx of [-38, 38]) {
          const cyl = new THREE.Mesh(roundCylGeo, creamMat);
          cyl.position.set(sx, roundTowerSegH / 2, 12);
          cyl.castShadow = true;
          tTower.add(cyl);

          // Horizontal wraparound hotel window bands on each cylindrical tower
          for (let w = 0; w < 8; w++) {
            const wg = new THREE.Mesh(roundGlassGeo, hotelGlassMat);
            wg.position.set(sx, 4.5 + w * 6.6, 12);
            tTower.add(wg);
          }

          if (seg === 1) {
            // Circular dome/crown parapet atop each round tower
            const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(19.6, 19.2, 4.2, 24)), roofCrownMat);
            cap.position.set(sx, roundTowerSegH + 2.1, 12);
            tTower.add(cap);
            const penthouse = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(12.2, 13.0, 7.2, 20)), warmStoneMat);
            penthouse.position.set(sx, roundTowerSegH + 7.6, 12);
            tTower.add(penthouse);
          }
        }

        // 1 Rectangular Tower (Center-Rear atop podium)
        const rectBaseOffset = seg === 1 ? rectTowerSegH - roundTowerSegH : 0;
        const rectMesh = new THREE.Mesh(rectShaftGeo, creamMat);
        rectMesh.position.set(0, rectTowerSegH / 2 + rectBaseOffset, -18);
        rectMesh.castShadow = true;
        tTower.add(rectMesh);

        for (let w = 0; w < 9; w++) {
          const rw = new THREE.Mesh(rectGlassGeo, hotelGlassMat);
          rw.position.set(0, 4.5 + w * 6.4 + rectBaseOffset, -18);
          tTower.add(rw);
        }

        if (seg === 1) {
          // Stepped crown & red aviation beacon atop the rectangular tower
          const rectCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(48, 5.0, 27)), roofCrownMat);
          rectCrown.position.set(0, rectTowerSegH + rectBaseOffset + 2.5, -18);
          tTower.add(rectCrown);
          const rectCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(30, 7.5, 16)), warmStoneMat);
          rectCap.position.set(0, rectTowerSegH + rectBaseOffset + 8.5, -18);
          tTower.add(rectCap);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.6, 8, 8)), beaconMat);
          beacon.position.set(0, rectTowerSegH + rectBaseOffset + 15, -18);
          tTower.add(beacon);
        }
      }
    } else if (spec.type === 'mahanakhon-tower') {
      // King Power Mahanakhon Bangkok: pixelated spiral cutaway glass supertall
      const blueGlass = glassMat('#2563eb', '#1e3a8a');
      const frameMat = stdMat('#334155', 0.4, 0.5);
      const segs = 5;
      const segH = spec.heightM / segs;
      for (let i = 0; i < segs; i++) {
        const tg = addTier(i * segH);
        const main = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(42, segH, 42)), blueGlass);
        main.position.y = segH / 2;
        tg.add(main);
        // Iconic pixelated spiraling voxel balconies
        const angle = i * 1.15;
        const voxel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, segH * 0.48, 16)), frameMat);
        voxel.position.set(Math.cos(angle) * 20, segH * 0.55, Math.sin(angle) * 20);
        tg.add(voxel);
      }
    } else if (spec.type === 'landmark-81') {
      // Landmark 81 (Ho Chi Minh City): iconic bundled bamboo-inspired square tubes rising in stepped heights
      const glass = glassMat('#38bdf8', '#0c4a6e');
      const trim = stdMat('#e2e8f0', 0.3, 0.55);
      const tBase = addTier(0);
      const tMid = addTier(spec.heightM * 0.35);
      const tTop = addTier(spec.heightM * 0.68);
      const offsets: [number, number, number][] = [
        [0, 0, 1.0],
        [14, 0, 0.86],
        [-14, 0, 0.82],
        [0, 14, 0.78],
        [0, -14, 0.72],
        [14, 14, 0.58],
        [-14, 14, 0.52],
        [14, -14, 0.48],
        [-14, -14, 0.44],
        [28, 0, 0.35],
        [-28, 0, 0.32],
      ];
      for (const [ox, oz, hf] of offsets) {
        const h = spec.heightM * hf;
        const targetTier = hf > 0.75 ? tTop : hf > 0.5 ? tMid : tBase;
        const baseOffset = targetTier.position.y;
        const tubeH = Math.max(24, h - baseOffset);
        const tube = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.2, tubeH, 13.2)), glass);
        tube.position.set(ox, tubeH / 2, oz);
        targetTier.add(tube);
        const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.6, 2.2, 13.6)), trim);
        cap.position.set(ox, tubeH + 1.1, oz);
        targetTier.add(cap);
      }
      const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 2.6, 48, 8)), trim);
      spire.position.y = spec.heightM * 0.32 + 24;
      tTop.add(spire);
    } else if (spec.type === 'bitexco-tower') {
      // Bitexco Financial Tower: tapered lotus bud + iconic cantilevered circular helipad
      const glass = glassMat('#334155', '#0f172a');
      const padMat = stdMat('#cbd5e1', 0.35, 0.5);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.5);
      const lower = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(20, 26, spec.heightM * 0.5, 16)), glass);
      lower.position.y = spec.heightM * 0.25;
      t1.add(lower);
      const upper = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11, 20, spec.heightM * 0.5, 16)), glass);
      upper.position.y = spec.heightM * 0.25;
      t2.add(upper);
      // Iconic cantilevered circular helipad sticking out at level 52!
      const heliArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(34, 3.2, 10)), padMat);
      heliArm.position.set(22, spec.heightM * 0.24, 0);
      t2.add(heliArm);
      const heliDisk = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(14, 14, 2.2, 20)), padMat);
      heliDisk.position.set(36, spec.heightM * 0.25, 0);
      t2.add(heliDisk);
    } else if (spec.type === 'lotte-center-hanoi') {
      // Lotte Center Hanoi: iconic twin-leg A-frame split glass skyscraper inspired by Ao Dai
      const glass = glassMat('#60a5fa', '#1e3a8a');
      const frame = stdMat('#e2e8f0', 0.35, 0.45);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.48);
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20, spec.heightM * 0.52, 34)), glass);
        leg.position.set(side * 18, spec.heightM * 0.26, 0);
        leg.rotation.z = side * 0.08;
        t1.add(leg);
      }
      const upper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(44, spec.heightM * 0.52, 30)), glass);
      upper.position.y = spec.heightM * 0.26;
      t2.add(upper);
      const skyBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(48, 8, 32)), frame);
      skyBridge.position.y = spec.heightM * 0.52;
      t2.add(skyBridge);
    } else if (spec.type === 'eiffel-tower' || spec.type === 'tokyo-tower') {
      // Eiffel Tower (bronze iron) / Tokyo Tower (red & white lattice)
      const isTokyo = spec.type === 'tokyo-tower';
      const primary = stdMat(isTokyo ? '#ef4444' : '#7c5e44', 0.55, 0.48);
      const secondary = stdMat(isTokyo ? '#f8fafc' : '#5e4632', 0.5, 0.45);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.34);
      const t3 = addTier(spec.heightM * 0.64);
      // 4 angled lattice legs
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11, spec.heightM * 0.38, 11)), primary);
          leg.position.set(sx * 24, spec.heightM * 0.18, sz * 24);
          leg.rotation.z = sx * 0.28;
          leg.rotation.x = -sz * 0.28;
          t1.add(leg);
        }
      }
      const deck1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(46, 7, 46)), secondary);
      deck1.position.y = spec.heightM * 0.34;
      t1.add(deck1);
      const midShaft = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(11, 20, spec.heightM * 0.32, 4)),
        isTokyo ? secondary : primary,
      );
      midShaft.rotation.y = Math.PI / 4;
      midShaft.position.y = spec.heightM * 0.16;
      t2.add(midShaft);
      const deck2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 6.5, 28)), primary);
      deck2.position.y = spec.heightM * 0.3;
      t2.add(deck2);
      const topShaft = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(3.2, 10, spec.heightM * 0.32, 4)),
        primary,
      );
      topShaft.rotation.y = Math.PI / 4;
      topShaft.position.y = spec.heightM * 0.16;
      t3.add(topShaft);
      const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 2.2, 42, 8)), secondary);
      spire.position.y = spec.heightM * 0.32 + 18;
      t3.add(spire);
      const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.6, 8, 8)), beaconMat);
      beacon.position.y = spec.heightM * 0.32 + 40;
      t3.add(beacon);
    } else if (spec.type === 'tokyo-skytree' || spec.type === 'cn-tower') {
      // Tokyo Skytree / CN Tower: towering tapered needle + circular sky pods
      const whiteSteel = stdMat('#e2e8f0', 0.35, 0.5);
      const podGlass = glassMat('#38bdf8', '#0ea5e9');
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.45);
      const t3 = addTier(spec.heightM * 0.72);
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(16, 30, spec.heightM * 0.45, 12)), whiteSteel);
      base.position.y = spec.heightM * 0.225;
      t1.add(base);
      const mid = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(9, 16, spec.heightM * 0.28, 12)), whiteSteel);
      mid.position.y = spec.heightM * 0.14;
      t2.add(mid);
      const deck1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(28, 24, 14, 24)), podGlass);
      deck1.position.y = spec.heightM * 0.24;
      t2.add(deck1);
      const upper = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4, 9, spec.heightM * 0.26, 12)), whiteSteel);
      upper.position.y = spec.heightM * 0.13;
      t3.add(upper);
      const deck2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(18, 16, 10, 24)), podGlass);
      deck2.position.y = spec.heightM * 0.12;
      t3.add(deck2);
      const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.8, 8, 8)), beaconMat);
      beacon.position.y = spec.heightM * 0.27;
      t3.add(beacon);
    } else if (spec.type === 'burj-khalifa') {
      // Burj Khalifa: Y-shaped spiraling stepped silver-glass megatall
      const silverGlass = glassMat('#94a3b8', '#1e293b');
      const silverTrim = stdMat('#e2e8f0', 0.28, 0.65);
      const steps = 6;
      const stepH = spec.heightM / steps;
      for (let i = 0; i < steps; i++) {
        const tg = addTier(i * stepH);
        const r = Math.max(4.5, 34 - i * 5.2);
        const core = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r * 0.72, r * 0.82, stepH, 12)), silverGlass);
        core.position.y = stepH / 2;
        tg.add(core);
        // 3 Y-shaped wings stepping back spirally
        for (let w = 0; w < 3; w++) {
          const ang = (w * Math.PI * 2) / 3 + i * 0.22;
          const wingLen = Math.max(6, (34 - i * 5.4) * 1.05);
          const wing = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(r * 0.42, r * 0.48, stepH * 0.94, 10)),
            silverTrim,
          );
          wing.position.set(Math.cos(ang) * wingLen * 0.65, stepH * 0.47, Math.sin(ang) * wingLen * 0.65);
          tg.add(wing);
        }
        if (i === steps - 1) {
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.5, 3.2, 95, 8)), silverTrim);
          spire.position.y = stepH + 47;
          tg.add(spire);
        }
      }
    } else if (spec.type === 'burj-al-arab') {
      // Burj Al Arab: iconic white billowing sail + curved blue glass back + helipad
      const sailWhite = stdMat('#f8fafc', 0.35, 0.2);
      const blueBack = glassMat('#0284c7', '#0c4a6e');
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.5);
      const lowerSail = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(28, 36, spec.heightM * 0.5, 16)), sailWhite);
      lowerSail.scale.set(1.3, 1, 0.65);
      lowerSail.position.y = spec.heightM * 0.25;
      t1.add(lowerSail);
      const upperSail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(30, spec.heightM * 0.52, 16)), sailWhite);
      upperSail.scale.set(1.25, 1, 0.65);
      upperSail.position.y = spec.heightM * 0.26;
      t2.add(upperSail);
      const spine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8, spec.heightM * 0.55, 22)), blueBack);
      spine.position.set(0, spec.heightM * 0.25, -18);
      t2.add(spine);
      const heli = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(12, 12, 2.5, 18)), sailWhite);
      heli.position.set(0, spec.heightM * 0.34, 24);
      t2.add(heli);
    } else if (spec.type === 'marina-bay-sands') {
      // Marina Bay Sands Singapore: 3 sloped glass towers + giant cantilevered boat-shaped SkyPark on top!
      const glass = glassMat('#64748b', '#0f172a');
      const deckMat = stdMat('#e2e8f0', 0.35, 0.4);
      const poolMat = stdMat('#38bdf8', 0.15, 0.3);
      const tTowers = addTier(0);
      const tSkyPark = addTier(spec.heightM * 0.86);
      for (const tx of [-52, 0, 52]) {
        const legA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, spec.heightM * 0.88, 16)), glass);
        legA.position.set(tx, spec.heightM * 0.44, -9);
        legA.rotation.x = 0.08;
        tTowers.add(legA);
        const legB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, spec.heightM * 0.88, 16)), glass);
        legB.position.set(tx, spec.heightM * 0.44, 9);
        legB.rotation.x = -0.08;
        tTowers.add(legB);
      }
      // Giant rooftop boat-shaped SkyPark deck cantilevering past Tower 1!
      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(195, 12, 34)), deckMat);
      hull.position.set(14, 6, 0);
      tSkyPark.add(hull);
      const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(18, 38, 4)), deckMat);
      bow.rotation.z = -Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(126, 6, 0);
      tSkyPark.add(bow);
      const infinityPool = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(118, 1.5, 12)), poolMat);
      infinityPool.position.set(0, 12.6, 4);
      tSkyPark.add(infinityPool);
    } else if (spec.type === 'petronas-twin-towers') {
      // Petronas Twin Towers: 2 stainless-steel 8-pointed towers + iconic mid-level Skybridge + twin spires
      const steel = stdMat('#e2e8f0', 0.25, 0.72);
      const glass = glassMat('#38bdf8', '#0c4a6e');
      const tLow = addTier(0);
      const tMid = addTier(spec.heightM * 0.42);
      const tHigh = addTier(spec.heightM * 0.72);
      for (const sx of [-42, 42]) {
        const s1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(20, 22, spec.heightM * 0.44, 16)), steel);
        s1.position.set(sx, spec.heightM * 0.22, 0);
        tLow.add(s1);
        const s2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(16, 20, spec.heightM * 0.32, 16)), glass);
        s2.position.set(sx, spec.heightM * 0.16, 0);
        tMid.add(s2);
        const s3 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(15, spec.heightM * 0.24, 16)), steel);
        s3.position.set(sx, spec.heightM * 0.12, 0);
        tHigh.add(s3);
        const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 2.5, 58, 8)), steel);
        spire.position.set(sx, spec.heightM * 0.24 + 22, 0);
        tHigh.add(spire);
      }
      // Iconic Double-Decker Skybridge
      const skybridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(84, 9, 10)), steel);
      skybridge.position.set(0, 6, 0);
      tMid.add(skybridge);
    } else if (spec.type === 'sydney-opera-house') {
      // Sydney Opera House: granite podium + iconic overlapping white curved concrete sail shells
      const podium = stdMat('#d6ccc2', 0.75, 0.08);
      const shellWhite = stdMat('#f8fafc', 0.32, 0.15);
      const t1 = addTier(0);
      const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(132, 14, 86)), podium);
      base.position.y = 7;
      t1.add(base);
      const shellDefs: [number, number, number, number][] = [
        [-36, 16, 26, 52],
        [-14, 14, 22, 44],
        [10, 12, 18, 36],
        [34, -14, 24, 48],
        [12, -16, 20, 40],
      ];
      for (const [sx, sz, r, h] of shellDefs) {
        const shell = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(r, h, 10)), shellWhite);
        shell.scale.set(0.85, 1, 1.35);
        shell.rotation.x = 0.24;
        shell.position.set(sx, 14 + h * 0.45, sz);
        t1.add(shell);
      }
    } else if (spec.type === 'golden-gate-bridge') {
      // Golden Gate Bridge: Twin International Orange Art Deco towers + suspension deck & cables
      const orange = stdMat('#c2410c', 0.42, 0.38);
      const deckMat = stdMat('#475569', 0.75, 0.2);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.5);
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(360, 7, 24)), deckMat);
      deck.position.y = 66;
      t1.add(deck);
      for (const tx of [-92, 92]) {
        for (const tz of [-12, 12]) {
          const col1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10, spec.heightM * 0.52, 10)), orange);
          col1.position.set(tx, spec.heightM * 0.26, tz);
          t1.add(col1);
          const col2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.5, spec.heightM * 0.5, 8.5)), orange);
          col2.position.set(tx, spec.heightM * 0.25, tz);
          t2.add(col2);
        }
        const strut1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9, 8, 28)), orange);
        strut1.position.set(tx, 96, 0);
        t1.add(strut1);
        const strut2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8, 8, 26)), orange);
        strut2.position.set(tx, spec.heightM * 0.42, 0);
        t2.add(strut2);
      }
    } else if (spec.type === 'big-ben') {
      // Big Ben / Elizabeth Tower: Gothic warm sandstone shaft + glowing clock faces + pointed dark spire
      const stone = stdMat('#d4b483', 0.7, 0.1);
      const roof = stdMat('#334155', 0.45, 0.4);
      const clockGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.56);
      const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18, spec.heightM * 0.58, 18)), stone);
      shaft.position.y = spec.heightM * 0.29;
      t1.add(shaft);
      const belfry = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20, 18, 20)), stone);
      belfry.position.y = 9;
      t2.add(belfry);
      for (const dir of [
        [0, 10.3],
        [0, -10.3],
      ]) {
        const dial = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.2, 6.2, 0.8, 16)), clockGlow);
        dial.rotation.x = Math.PI / 2;
        dial.position.set(dir[0], 9, dir[1]);
        t2.add(dial);
      }
      const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(13, 28, 4)), roof);
      spire.rotation.y = Math.PI / 4;
      spire.position.y = 32;
      t2.add(spire);
    } else if (spec.type === 'the-shard' || spec.type === 'transamerica-pyramid') {
      // Sharp crystalline pyramid skyscraper
      const isShard = spec.type === 'the-shard';
      const mat = isShard ? glassMat('#7dd3fc', '#0369a1') : stdMat('#f1f5f9', 0.45, 0.2);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.46);
      const low = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(18, 34, spec.heightM * 0.48, 4)), mat);
      low.rotation.y = Math.PI / 4;
      low.position.y = spec.heightM * 0.24;
      t1.add(low);
      const top = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(18, spec.heightM * 0.54, 4)), mat);
      top.rotation.y = Math.PI / 4;
      top.position.y = spec.heightM * 0.27;
      t2.add(top);
    } else if (spec.type === 'london-eye' || spec.type === 'danang-sun-wheel') {
      // Giant illuminated observation wheel (London Eye / Da Nang Sun Wheel)
      const isSun = spec.type === 'danang-sun-wheel';
      const wheelMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: isSun ? '#f59e0b' : '#f8fafc',
          emissive: new THREE.Color(isSun ? '#ea580c' : '#38bdf8'),
          emissiveIntensity: 0.35,
          roughness: 0.35,
          metalness: 0.5,
        }),
      );
      const legMat = stdMat('#cbd5e1', 0.45, 0.45);
      const t1 = addTier(0);
      const wheelR = spec.heightM * 0.42;
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR, 2.8, 10, 32)), wheelMat);
      rim.position.y = wheelR + 18;
      t1.add(rim);
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.5, 4, wheelR + 22, 8)), legMat);
        leg.position.set(sx * 18, (wheelR + 18) * 0.5, -14);
        leg.rotation.z = sx * 0.26;
        leg.rotation.x = 0.2;
        t1.add(leg);
      }
    } else if (spec.type === 'oriental-pearl-tower') {
      // Oriental Pearl Tower Shanghai: tripod legs + glowing pink-magenta spheres + spire
      const pink = stdMat('#ec4899', 0.32, 0.42);
      const white = stdMat('#e2e8f0', 0.38, 0.45);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.48);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.5, 6.2, spec.heightM * 0.5, 10)), white);
        col.position.set(Math.cos(a) * 16, spec.heightM * 0.25, Math.sin(a) * 16);
        t1.add(col);
      }
      const lowerSphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(24, 18, 14)), pink);
      lowerSphere.position.y = spec.heightM * 0.24;
      t1.add(lowerSphere);
      const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.5, 8.5, spec.heightM * 0.42, 12)), white);
      shaft.position.y = spec.heightM * 0.21;
      t2.add(shaft);
      const upperSphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(18, 16, 12)), pink);
      upperSphere.position.y = spec.heightM * 0.22;
      t2.add(upperSphere);
      const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 3.2, 65, 8)), white);
      tip.position.y = spec.heightM * 0.42 + 28;
      t2.add(tip);
    } else if (spec.type === 'colosseum') {
      // Roman Colosseum: elliptical tiered travertine amphitheater
      const stone = stdMat('#d6c29f', 0.78, 0.08);
      const dark = stdMat('#574c3d', 0.88, 0.05);
      const t1 = addTier(0);
      const outer = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(66, 68, 46, 28, 1, true)), stone);
      outer.scale.set(1.2, 1, 0.92);
      outer.position.y = 23;
      t1.add(outer);
      const inner = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(48, 48, 36, 24, 1, true)), dark);
      inner.scale.set(1.2, 1, 0.92);
      inner.position.y = 18;
      t1.add(inner);
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(62, 6, 8, 28)), stone);
      rim.rotation.x = Math.PI / 2;
      rim.scale.set(1.2, 0.92, 1);
      rim.position.y = 45;
      t1.add(rim);
    } else if (spec.type === 'leaning-tower-pisa') {
      // Leaning Tower of Pisa: white marble tiered cylinder tilted at authentic ~5.5° lean!
      const marble = stdMat('#f1f5f9', 0.55, 0.1);
      const t1 = addTier(0);
      const tower = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11.5, 12.2, spec.heightM, 20)), marble);
      tower.position.y = spec.heightM / 2;
      tower.rotation.z = 0.11;
      t1.add(tower);
    } else if (spec.type === 'katara-towers') {
      // Katara Crescent Towers Doha: two inward-curving silver-white scimitar arches
      const white = stdMat('#f1f5f9', 0.3, 0.45);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.45);
      for (const side of [-1, 1]) {
        const lower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, spec.heightM * 0.5, 28)), white);
        lower.position.set(side * 42, spec.heightM * 0.25, 0);
        lower.rotation.z = side * 0.28;
        t1.add(lower);
        const upper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18, spec.heightM * 0.52, 24)), white);
        upper.position.set(side * 22, spec.heightM * 0.26, 0);
        upper.rotation.z = -side * 0.22;
        t2.add(upper);
      }
    } else if (spec.type === 'giza-pyramid') {
      // Great Pyramid of Giza
      const sand = stdMat('#d4b483', 0.85, 0.05);
      const t1 = addTier(0);
      const pyr = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(122, spec.heightM, 4)), sand);
      pyr.rotation.y = Math.PI / 4;
      pyr.position.y = spec.heightM / 2;
      t1.add(pyr);
    } else if (spec.type === 'taj-mahal') {
      // Taj Mahal ivory marble dome + 4 corner minarets
      const marble = stdMat('#f8fafc', 0.42, 0.12);
      const t1 = addTier(0);
      const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(74, 28, 74)), marble);
      base.position.y = 14;
      t1.add(base);
      const dome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(24, 18, 14)), marble);
      dome.position.y = 42;
      t1.add(dome);
      for (const sx of [-42, 42]) {
        for (const sz of [-42, 42]) {
          const min = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.2, 4.4, 56, 10)), marble);
          min.position.set(sx, 28, sz);
          t1.add(min);
        }
      }
    } else if (spec.type === 'dutch-windmill') {
      // Classic Dutch Windmill with 4 timber blades
      const brick = stdMat('#9a3412', 0.72, 0.1);
      const wood = stdMat('#fde68a', 0.65, 0.1);
      const t1 = addTier(0);
      const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11, 18, 52, 12)), brick);
      body.position.y = 26;
      t1.add(body);
      const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(13, 14, 12)), brick);
      cap.position.y = 58;
      t1.add(cap);
      const bladeA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(58, 4.2, 1.8)), wood);
      bladeA.position.set(0, 48, 13);
      bladeA.rotation.z = 0.45;
      t1.add(bladeA);
      const bladeB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 58, 1.8)), wood);
      bladeB.position.set(0, 48, 13);
      bladeB.rotation.z = 0.45;
      t1.add(bladeB);
    } else if (spec.type === 'statue-of-liberty' || spec.type === 'christ-redeemer') {
      // Monumental statue on pedestal
      const isLiberty = spec.type === 'statue-of-liberty';
      const pedMat = stdMat('#cbd5e1', 0.7, 0.1);
      const figMat = stdMat(isLiberty ? '#5eead4' : '#f1f5f9', 0.48, 0.22);
      const t1 = addTier(0);
      const ped = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, spec.heightM * 0.42, 28)), pedMat);
      ped.position.y = spec.heightM * 0.21;
      t1.add(ped);
      const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.5, 11, spec.heightM * 0.45, 12)), figMat);
      torso.position.y = spec.heightM * 0.64;
      t1.add(torso);
      if (isLiberty) {
        const torchArm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.2, 2.8, 22, 8)), figMat);
        torchArm.position.set(8, spec.heightM * 0.86, 0);
        t1.add(torchArm);
        const flame = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(3.2, 10, 8)),
          trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15 })),
        );
        flame.position.set(8, spec.heightM * 0.98, 0);
        t1.add(flame);
      } else {
        const arms = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(56, 7, 7)), figMat);
        arms.position.y = spec.heightM * 0.8;
        t1.add(arms);
      }
    } else if (spec.type === 'willis-tower' || spec.type === 'cuatro-torres') {
      // Bundled-tube skyscraper / 4-tower complex
      const isWillis = spec.type === 'willis-tower';
      const mat = isWillis ? stdMat('#1e293b', 0.3, 0.55) : glassMat('#64748b', '#1e293b');
      const white = stdMat('#f8fafc', 0.35, 0.4);
      const t1 = addTier(0);
      const t2 = addTier(spec.heightM * 0.5);
      const offsets: [number, number, number][] = isWillis
        ? [
            [-16, -16, 0.55],
            [0, -16, 0.72],
            [16, -16, 0.55],
            [-16, 0, 0.88],
            [0, 0, 1.0],
            [16, 0, 0.82],
            [0, 16, 0.68],
          ]
        : [
            [-34, 0, 1.0],
            [-11, 0, 0.92],
            [12, 0, 0.96],
            [35, 0, 0.88],
          ];
      for (const [ox, oz, hf] of offsets) {
        const h = spec.heightM * hf;
        const lowH = Math.min(h, spec.heightM * 0.5);
        const m1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.5, lowH, 15.5)), mat);
        m1.position.set(ox, lowH / 2, oz);
        t1.add(m1);
        if (h > spec.heightM * 0.5) {
          const upH = h - spec.heightM * 0.5;
          const m2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.5, upH, 15.5)), mat);
          m2.position.set(ox, upH / 2, oz);
          t2.add(m2);
        }
      }
      if (isWillis) {
        for (const ax of [-8, 8]) {
          const ant = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 1.8, 68, 8)), white);
          ant.position.set(ax, spec.heightM * 0.5 + 34, 0);
          t2.add(ant);
        }
      }
    } else {
      // Empire State, Lotte World Tower, Bank of China, Commerzbank, US Bank, Galata, Regional Spire
      const bodyMat =
        spec.type === 'bank-of-china-tower' || spec.type === 'lotte-world-tower' || spec.type === 'commerzbank-tower'
          ? glassMat(spec.colorHex, '#0f2942')
          : stdMat(spec.colorHex, 0.42, 0.3);
      const trimMat = stdMat('#f1f5f9', 0.35, 0.45);
      const segs = 3;
      const segH = spec.heightM / segs;
      for (let i = 0; i < segs; i++) {
        const tg = addTier(i * segH);
        const w = Math.max(14, 46 - i * 11);
        const mesh =
          spec.type === 'galata-tower' || spec.type === 'lotte-world-tower'
            ? new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(w * 0.42, w * 0.54, segH, 16)), bodyMat)
            : new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, segH, w)), bodyMat);
        mesh.position.y = segH / 2;
        mesh.castShadow = true;
        tg.add(mesh);
        if (i === segs - 1) {
          const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 3.2, 54, 10)), trimMat);
          spire.position.y = segH + 25;
          tg.add(spire);
          const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.4, 8, 8)), beaconMat);
          beacon.position.y = segH + 52;
          tg.add(beacon);
        }
      }
    }

  const destructible: DestructibleObjectDef = {
    id: spec.id,
    label: spec.name,
    kind: 'twin-tower',
    x: localX,
    y: localY,
    z: localZ,
    radiusM: spec.radiusM,
    heightM: spec.heightM,
    durability: spec.durability,
    object3d: landmarkGroup,
    tiers,
    collapsed: false,
    collapseProgress: 0,
    collapseTiltAxisX: 0,
    collapseTiltAxisZ: 1,
    colorHex: spec.colorHex,
  };

  return { group: landmarkGroup, destructible };
}

/**
 * Legacy helper retained for unit-test & modular callers: builds unique nearby landmarks
 * placed at their TRUE geodetic offsets relative to an airport origin (zero duplicates).
 */
export function buildIconicLandmarksForAirport(
  airport: AirportSpec,
  airportWorldX: number,
  airportWorldZ: number,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures?: THREE.Texture[] },
): { group: THREE.Group; destructibles: DestructibleObjectDef[] } {
  const root = new THREE.Group();
  root.name = `iconic-landmarks-${airport.icao}`;
  const destructibles: DestructibleObjectDef[] = [];
  const specs = getIconicLandmarksForAirport(airport);
  for (const spec of specs) {
    const local = landmarkLatLonToLocal(airport.lat, airport.lon, spec.lat, spec.lon);
    const built = buildSingleIconicLandmark(
      spec,
      airportWorldX + local.x,
      0,
      airportWorldZ + local.z,
      disposables,
    );
    root.add(built.group);
    destructibles.push(built.destructible);
  }
  return { group: root, destructibles };
}

