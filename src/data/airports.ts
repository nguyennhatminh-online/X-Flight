export type RegionCode = 'VN' | 'TH' | 'JP' | 'UK' | 'US' | 'EU' | 'ME' | 'APAC';

export type TerminalShape =
  | 'linear-piers'
  | 'curved-wing'
  | 'x-concourse'
  | 'satellite-horseshoe'
  | 'twin-finger';

export type RunwaySurface =
  | 'ASPHALT'
  | 'CONCRETE'
  | 'ASPHALT_CONCRETE'
  | 'LAKEBED'
  | 'GRASS'
  | 'GRAVEL'
  | 'WATER';

export const RUNWAY_SURFACE_CODES: Record<RunwaySurface, string> = {
  ASPHALT: 'ASP',
  CONCRETE: 'CON',
  ASPHALT_CONCRETE: 'ASP/CON',
  LAKEBED: 'LKB',
  GRASS: 'GRS',
  GRAVEL: 'GRV',
  WATER: 'WTR',
};

export const RUNWAY_SURFACE_LABELS: Record<RunwaySurface, string> = {
  ASPHALT: 'Asphalt',
  CONCRETE: 'Concrete',
  ASPHALT_CONCRETE: 'Asphalt/Concrete',
  LAKEBED: 'Dry Lakebed',
  GRASS: 'Turf/Grass',
  GRAVEL: 'Gravel',
  WATER: 'Water Lane',
};

/**
 * Normalizes raw ICAO / OurAirports / FAA AIRAC surface strings (e.g. "ASP", "ASPH-G",
 * "CON", "CONC", "PEM", "BIT", "LAKE", "CLAY", "GRS", "TURF", "GRVL", "WATER") into canonical RunwaySurface.
 */
export function normalizeRunwaySurface(rawSurface: string | undefined | null): RunwaySurface {
  const s = (rawSurface || '').trim().toUpperCase();
  if (!s) return 'ASPHALT';
  if (s.includes('WAT') || s === 'WTR') return 'WATER';
  if (s.includes('LAKE') || s.includes('CLAY') || s.includes('SALT') || s.includes('DRY') || s === 'LKB') {
    return 'LAKEBED';
  }
  if (s.includes('GRS') || s.includes('GRASS') || s.includes('TURF') || s.includes('SOD')) return 'GRASS';
  if (s.includes('GRV') || s.includes('GVL') || s.includes('GRAV') || s.includes('DIRT') || s.includes('SAND')) {
    return 'GRAVEL';
  }
  if (
    s.includes('ASP/CON') ||
    s.includes('CON/ASP') ||
    s.includes('ASPH-CON') ||
    s.includes('CONC-ASP') ||
    s === 'PEM' ||
    s === 'COP' ||
    (s.includes('ASP') && s.includes('CON'))
  ) {
    return 'ASPHALT_CONCRETE';
  }
  if (s.includes('CON') || s.includes('PCC') || s.includes('RIGID') || s === 'CEM') {
    return 'CONCRETE';
  }
  return 'ASPHALT';
}

export type TwinTowerTheme = 'wtc-silver' | 'steel-glass' | 'gold-spire' | 'emerald-glass';

export interface RunwaySpec {
  id: string;
  reciprocalId: string;
  headingDeg: number;
  lengthM: number;
  widthM: number;
  /** Real AIRAC 2026 runway pavement surface type */
  surface: RunwaySurface;
  /** Offset from airport reference point in meters (East = +X, South = +Z) */
  offsetX: number;
  offsetZ: number;
  ilsFreq: string;
  note2026?: string;
}

export interface AirportSpec {
  icao: string;
  iata: string;
  name: string;
  city: string;
  country: string;
  region: RegionCode;
  lat: number;
  lon: number;
  elevationFt: number;
  towerFreq: string;
  groundFreq: string;
  atisFreq: string;
  terminalShape: TerminalShape;
  /** Places an animated 3D ocean, waves, marine life & ships off the coast of coastal/island airports */
  coastalOcean?: {
    offsetX: number;
    offsetZ: number;
    radiusM: number;
  };
  /** Places iconic twin skyscrapers near the metro skyline (destructible with durability physics) */
  hasTwinTowers?: {
    offsetX: number;
    offsetZ: number;
    heightM: number;
    label: string;
    theme?: TwinTowerTheme;
  };
  runways: RunwaySpec[];
}

export const REGION_LABELS: Record<RegionCode, string> = {
  VN: 'Vietnam',
  TH: 'Thailand',
  JP: 'Japan',
  UK: 'United Kingdom',
  US: 'United States',
  EU: 'Europe',
  ME: 'Middle East',
  APAC: 'Asia-Pacific',
};

/**
 * 36 Curated Global Airports (AIRAC 2026) spanning 8 World Regions with exact real runway
 * designators, dimensions, pavement surface types (CON / ASP / ASP-CON), architectural Terminal Shapes,
 * Coastal Ocean zones, and Metro Twin-Tower Landmarks.
 * Additional 4,900+ worldwide airports are served live with real OurAirports AIRAC runways via /api/airports.
 */
export const AIRPORTS: AirportSpec[] = [
  // ==================== VIETNAM ====================
  {
    icao: 'VVNB',
    iata: 'HAN',
    name: 'Noi Bai International',
    city: 'Hanoi',
    country: 'Vietnam',
    region: 'VN',
    lat: 21.2212,
    lon: 105.8072,
    elevationFt: 39,
    towerFreq: '118.300',
    groundFreq: '121.900',
    atisFreq: '127.000',
    terminalShape: 'curved-wing',
    hasTwinTowers: {
      offsetX: -1450,
      offsetZ: 2150,
      heightM: 225,
      label: 'Hanoi Twin Towers',
      theme: 'steel-glass',
    },
    runways: [
      { id: '11R', reciprocalId: '29L', headingDeg: 110, lengthM: 3800, widthM: 45, surface: 'CONCRETE', offsetX: 0, offsetZ: 140, ilsFreq: '110.50', note2026: 'Cat II Concrete' },
      { id: '11L', reciprocalId: '29R', headingDeg: 110, lengthM: 3200, widthM: 45, surface: 'ASPHALT', offsetX: -120, offsetZ: -120, ilsFreq: '108.30', note2026: 'Asphalt North' },
    ],
  },
  {
    icao: 'VVTS',
    iata: 'SGN',
    name: 'Tan Son Nhat International',
    city: 'Ho Chi Minh City',
    country: 'Vietnam',
    region: 'VN',
    lat: 10.8188,
    lon: 106.6519,
    elevationFt: 33,
    towerFreq: '118.700',
    groundFreq: '121.900',
    atisFreq: '128.000',
    terminalShape: 'twin-finger',
    hasTwinTowers: {
      offsetX: 1850,
      offsetZ: 1950,
      heightM: 265,
      label: 'Saigon Twin Spire',
      theme: 'steel-glass',
    },
    runways: [
      { id: '25R', reciprocalId: '07L', headingDeg: 251, lengthM: 3048, widthM: 45, surface: 'CONCRETE', offsetX: 0, offsetZ: -180, ilsFreq: '110.50', note2026: 'Rigid Concrete' },
      { id: '25L', reciprocalId: '07R', headingDeg: 251, lengthM: 3800, widthM: 45, surface: 'CONCRETE', offsetX: 110, offsetZ: 190, ilsFreq: '108.30', note2026: 'T3 Apron South Concrete' },
    ],
  },
  {
    icao: 'VVDN',
    iata: 'DAD',
    name: 'Da Nang International',
    city: 'Da Nang',
    country: 'Vietnam',
    region: 'VN',
    lat: 16.0439,
    lon: 108.1994,
    elevationFt: 33,
    towerFreq: '118.100',
    groundFreq: '121.700',
    atisFreq: '127.600',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: 3400, offsetZ: -1200, radiusM: 5200 },
    runways: [
      { id: '35L', reciprocalId: '17R', headingDeg: 353, lengthM: 3500, widthM: 45, surface: 'ASPHALT_CONCRETE', offsetX: -105, offsetZ: 0, ilsFreq: '110.30' },
      { id: '35R', reciprocalId: '17L', headingDeg: 353, lengthM: 3048, widthM: 45, surface: 'ASPHALT_CONCRETE', offsetX: 105, offsetZ: 80, ilsFreq: '109.70' },
    ],
  },
  {
    icao: 'VVVH',
    iata: 'VII',
    name: 'Vinh International',
    city: 'Vinh',
    country: 'Vietnam',
    region: 'VN',
    lat: 18.7376,
    lon: 105.6708,
    elevationFt: 20,
    towerFreq: '118.450',
    groundFreq: '121.650',
    atisFreq: '127.250',
    terminalShape: 'linear-piers',
    coastalOcean: { offsetX: 4800, offsetZ: 0, radiusM: 4800 },
    runways: [
      { id: '17', reciprocalId: '35', headingDeg: 171, lengthM: 2400, widthM: 45, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: 0, ilsFreq: '109.50', note2026: 'Upgraded Resurfaced 2026' },
    ],
  },
  {
    icao: 'VVCR',
    iata: 'CXR',
    name: 'Cam Ranh International',
    city: 'Nha Trang',
    country: 'Vietnam',
    region: 'VN',
    lat: 11.9982,
    lon: 109.2194,
    elevationFt: 40,
    towerFreq: '118.500',
    groundFreq: '121.700',
    atisFreq: '126.800',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: 2200, offsetZ: 400, radiusM: 5600 },
    runways: [
      { id: '02L', reciprocalId: '20R', headingDeg: 19, lengthM: 3048, widthM: 45, surface: 'CONCRETE', offsetX: -120, offsetZ: 0, ilsFreq: '109.90' },
      { id: '02R', reciprocalId: '20L', headingDeg: 19, lengthM: 3048, widthM: 45, surface: 'CONCRETE', offsetX: 140, offsetZ: 60, ilsFreq: '110.70' },
    ],
  },
  {
    icao: 'VVPQ',
    iata: 'PQC',
    name: 'Phu Quoc International',
    city: 'Phu Quoc',
    country: 'Vietnam',
    region: 'VN',
    lat: 10.1698,
    lon: 103.9931,
    elevationFt: 36,
    towerFreq: '118.600',
    groundFreq: '121.800',
    atisFreq: '127.400',
    terminalShape: 'linear-piers',
    coastalOcean: { offsetX: -2400, offsetZ: 1400, radiusM: 5800 },
    runways: [
      { id: '10', reciprocalId: '28', headingDeg: 99, lengthM: 3000, widthM: 45, surface: 'ASPHALT', offsetX: 0, offsetZ: 0, ilsFreq: '110.10' },
    ],
  },

  // ==================== THAILAND ====================
  {
    icao: 'VTBS',
    iata: 'BKK',
    name: 'Suvarnabhumi International',
    city: 'Bangkok',
    country: 'Thailand',
    region: 'TH',
    lat: 13.69,
    lon: 100.7501,
    elevationFt: 5,
    towerFreq: '118.200',
    groundFreq: '121.950',
    atisFreq: '127.800',
    terminalShape: 'x-concourse',
    runways: [
      { id: '01L', reciprocalId: '19R', headingDeg: 14, lengthM: 4000, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: -1250, offsetZ: 0, ilsFreq: '110.90', note2026: '3rd Runway Active (AIRAC 2026)' },
      { id: '01R', reciprocalId: '19L', headingDeg: 14, lengthM: 3700, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: -480, offsetZ: 80, ilsFreq: '109.50', note2026: 'Renumbered from 01L/19R' },
      { id: '02L', reciprocalId: '20R', headingDeg: 14, lengthM: 4000, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 980, offsetZ: -60, ilsFreq: '110.10', note2026: 'Renumbered from 01R/19L' },
    ],
  },
  {
    icao: 'VTBD',
    iata: 'DMK',
    name: 'Don Mueang International',
    city: 'Bangkok',
    country: 'Thailand',
    region: 'TH',
    lat: 13.9126,
    lon: 100.6067,
    elevationFt: 9,
    towerFreq: '118.100',
    groundFreq: '121.900',
    atisFreq: '126.400',
    terminalShape: 'twin-finger',
    runways: [
      { id: '21R', reciprocalId: '03L', headingDeg: 211, lengthM: 3700, widthM: 60, surface: 'ASPHALT', offsetX: -180, offsetZ: 0, ilsFreq: '109.30' },
      { id: '21L', reciprocalId: '03R', headingDeg: 211, lengthM: 3500, widthM: 45, surface: 'ASPHALT', offsetX: 180, offsetZ: 120, ilsFreq: '110.30' },
    ],
  },
  {
    icao: 'VTSP',
    iata: 'HKT',
    name: 'Phuket International',
    city: 'Phuket',
    country: 'Thailand',
    region: 'TH',
    lat: 8.1132,
    lon: 98.3169,
    elevationFt: 82,
    towerFreq: '118.100',
    groundFreq: '121.900',
    atisFreq: '127.000',
    terminalShape: 'linear-piers',
    coastalOcean: { offsetX: -2200, offsetZ: 0, radiusM: 5800 },
    runways: [
      { id: '09', reciprocalId: '27', headingDeg: 90, lengthM: 3000, widthM: 45, surface: 'ASPHALT', offsetX: 0, offsetZ: 0, ilsFreq: '109.90', note2026: 'Beachfront Threshold 09' },
    ],
  },

  // ==================== JAPAN ====================
  {
    icao: 'RJTT',
    iata: 'HND',
    name: 'Tokyo Haneda International',
    city: 'Tokyo',
    country: 'Japan',
    region: 'JP',
    lat: 35.5494,
    lon: 139.7798,
    elevationFt: 21,
    towerFreq: '118.100',
    groundFreq: '121.700',
    atisFreq: '128.800',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: 2900, offsetZ: 1200, radiusM: 6000 },
    hasTwinTowers: {
      offsetX: -2100,
      offsetZ: -2400,
      heightM: 260,
      label: 'Tokyo Bay Twin Towers',
      theme: 'wtc-silver',
    },
    runways: [
      { id: '34L', reciprocalId: '16R', headingDeg: 337, lengthM: 3000, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: -520, offsetZ: 0, ilsFreq: '111.70' },
      { id: '34R', reciprocalId: '16L', headingDeg: 337, lengthM: 3360, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 680, offsetZ: -120, ilsFreq: '108.90' },
      { id: '22', reciprocalId: '04', headingDeg: 221, lengthM: 2500, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: -120, offsetZ: -950, ilsFreq: '109.55' },
      { id: '05', reciprocalId: '23', headingDeg: 47, lengthM: 2500, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 920, offsetZ: 1150, ilsFreq: '110.90' },
    ],
  },
  {
    icao: 'RJAA',
    iata: 'NRT',
    name: 'Tokyo Narita International',
    city: 'Narita / Tokyo',
    country: 'Japan',
    region: 'JP',
    lat: 35.7647,
    lon: 140.3864,
    elevationFt: 141,
    towerFreq: '118.200',
    groundFreq: '121.950',
    atisFreq: '128.250',
    terminalShape: 'satellite-horseshoe',
    runways: [
      { id: '16R', reciprocalId: '34L', headingDeg: 156, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: -650, offsetZ: 0, ilsFreq: '111.90' },
      { id: '16L', reciprocalId: '34R', headingDeg: 156, lengthM: 2500, widthM: 60, surface: 'ASPHALT', offsetX: 850, offsetZ: -450, ilsFreq: '111.50' },
    ],
  },
  {
    icao: 'RJBB',
    iata: 'KIX',
    name: 'Osaka Kansai International',
    city: 'Osaka',
    country: 'Japan',
    region: 'JP',
    lat: 34.4273,
    lon: 135.244,
    elevationFt: 26,
    towerFreq: '118.200',
    groundFreq: '121.600',
    atisFreq: '127.850',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: -1800, offsetZ: -1600, radiusM: 6400 },
    runways: [
      { id: '06R', reciprocalId: '24L', headingDeg: 58, lengthM: 3500, widthM: 60, surface: 'ASPHALT', offsetX: 0, offsetZ: 180, ilsFreq: '110.70' },
      { id: '06L', reciprocalId: '24R', headingDeg: 58, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: -480, offsetZ: -640, ilsFreq: '111.30' },
    ],
  },
  {
    icao: 'RJFF',
    iata: 'FUK',
    name: 'Fukuoka International',
    city: 'Fukuoka',
    country: 'Japan',
    region: 'JP',
    lat: 33.5859,
    lon: 130.4507,
    elevationFt: 32,
    towerFreq: '118.400',
    groundFreq: '121.700',
    atisFreq: '127.200',
    terminalShape: 'linear-piers',
    coastalOcean: { offsetX: -2600, offsetZ: -3200, radiusM: 5200 },
    runways: [
      { id: '16L', reciprocalId: '34R', headingDeg: 157, lengthM: 2800, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: 0, ilsFreq: '111.70' },
      { id: '16R', reciprocalId: '34L', headingDeg: 157, lengthM: 2500, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: -210, offsetZ: 80, ilsFreq: '109.10', note2026: '2nd Runway Active' },
    ],
  },

  // ==================== UNITED KINGDOM ====================
  {
    icao: 'EGLL',
    iata: 'LHR',
    name: 'London Heathrow',
    city: 'London',
    country: 'United Kingdom',
    region: 'UK',
    lat: 51.47,
    lon: -0.4543,
    elevationFt: 83,
    towerFreq: '118.505',
    groundFreq: '121.905',
    atisFreq: '128.075',
    terminalShape: 'x-concourse',
    runways: [
      { id: '27R', reciprocalId: '09L', headingDeg: 270, lengthM: 3902, widthM: 50, surface: 'ASPHALT', offsetX: 0, offsetZ: -680, ilsFreq: '110.30', note2026: 'CAT IIIB Asphalt' },
      { id: '27L', reciprocalId: '09R', headingDeg: 270, lengthM: 3658, widthM: 50, surface: 'ASPHALT', offsetX: 120, offsetZ: 680, ilsFreq: '109.50', note2026: 'CAT IIIB Asphalt' },
    ],
  },
  {
    icao: 'EGKK',
    iata: 'LGW',
    name: 'London Gatwick',
    city: 'London',
    country: 'United Kingdom',
    region: 'UK',
    lat: 51.1537,
    lon: -0.1821,
    elevationFt: 203,
    towerFreq: '124.230',
    groundFreq: '121.805',
    atisFreq: '136.525',
    terminalShape: 'twin-finger',
    runways: [
      { id: '26L', reciprocalId: '08R', headingDeg: 258, lengthM: 3316, widthM: 45, surface: 'ASPHALT', offsetX: 0, offsetZ: 110, ilsFreq: '110.90' },
      { id: '26R', reciprocalId: '08L', headingDeg: 258, lengthM: 2565, widthM: 45, surface: 'ASPHALT', offsetX: -140, offsetZ: -95, ilsFreq: '110.90', note2026: 'Northern Runway Active' },
    ],
  },
  {
    icao: 'EGCC',
    iata: 'MAN',
    name: 'Manchester International',
    city: 'Manchester',
    country: 'United Kingdom',
    region: 'UK',
    lat: 53.3537,
    lon: -2.275,
    elevationFt: 257,
    towerFreq: '118.630',
    groundFreq: '121.855',
    atisFreq: '128.180',
    terminalShape: 'twin-finger',
    runways: [
      { id: '23R', reciprocalId: '05L', headingDeg: 232, lengthM: 3048, widthM: 45, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: -195, ilsFreq: '109.50' },
      { id: '23L', reciprocalId: '05R', headingDeg: 232, lengthM: 3050, widthM: 45, surface: 'ASPHALT_CONCRETE', offsetX: 160, offsetZ: 195, ilsFreq: '111.55' },
    ],
  },

  // ==================== UNITED STATES ====================
  {
    icao: 'KJFK',
    iata: 'JFK',
    name: 'John F. Kennedy International',
    city: 'New York',
    country: 'United States',
    region: 'US',
    lat: 40.6413,
    lon: -73.7781,
    elevationFt: 13,
    towerFreq: '119.100',
    groundFreq: '121.900',
    atisFreq: '128.725',
    terminalShape: 'satellite-horseshoe',
    coastalOcean: { offsetX: 1600, offsetZ: 3100, radiusM: 5800 },
    hasTwinTowers: {
      offsetX: -3050,
      offsetZ: -1850,
      heightM: 417,
      label: 'World Trade Twin Towers',
      theme: 'wtc-silver',
    },
    runways: [
      { id: '31L', reciprocalId: '13R', headingDeg: 314, lengthM: 4423, widthM: 61, surface: 'CONCRETE', offsetX: -360, offsetZ: 340, ilsFreq: '111.35', note2026: 'Bay Runway Concrete' },
      { id: '31R', reciprocalId: '13L', headingDeg: 314, lengthM: 3048, widthM: 46, surface: 'CONCRETE', offsetX: 620, offsetZ: -420, ilsFreq: '111.50' },
      { id: '04L', reciprocalId: '22R', headingDeg: 44, lengthM: 3682, widthM: 61, surface: 'CONCRETE', offsetX: 180, offsetZ: 120, ilsFreq: '110.90' },
      { id: '04R', reciprocalId: '22L', headingDeg: 44, lengthM: 2560, widthM: 61, surface: 'ASPHALT', offsetX: 680, offsetZ: 340, ilsFreq: '109.50' },
    ],
  },
  {
    icao: 'KSFO',
    iata: 'SFO',
    name: 'San Francisco International',
    city: 'San Francisco',
    country: 'United States',
    region: 'US',
    lat: 37.6213,
    lon: -122.379,
    elevationFt: 13,
    towerFreq: '120.500',
    groundFreq: '121.800',
    atisFreq: '113.700',
    terminalShape: 'satellite-horseshoe',
    coastalOcean: { offsetX: 2500, offsetZ: -1100, radiusM: 5800 },
    hasTwinTowers: {
      offsetX: -2300,
      offsetZ: -2600,
      heightM: 280,
      label: 'Bayfront Twin Towers',
      theme: 'wtc-silver',
    },
    runways: [
      { id: '28R', reciprocalId: '10L', headingDeg: 284, lengthM: 3618, widthM: 61, surface: 'ASPHALT', offsetX: 0, offsetZ: -115, ilsFreq: '111.70' },
      { id: '28L', reciprocalId: '10R', headingDeg: 284, lengthM: 3470, widthM: 61, surface: 'ASPHALT', offsetX: 80, offsetZ: 115, ilsFreq: '109.55' },
      { id: '01L', reciprocalId: '19R', headingDeg: 14, lengthM: 2332, widthM: 61, surface: 'ASPHALT', offsetX: -240, offsetZ: 120, ilsFreq: '110.75' },
      { id: '01R', reciprocalId: '19L', headingDeg: 14, lengthM: 2636, widthM: 61, surface: 'ASPHALT', offsetX: 20, offsetZ: 120, ilsFreq: '110.75' },
    ],
  },
  {
    icao: 'KLAX',
    iata: 'LAX',
    name: 'Los Angeles International',
    city: 'Los Angeles',
    country: 'United States',
    region: 'US',
    lat: 33.9416,
    lon: -118.4085,
    elevationFt: 125,
    towerFreq: '133.900',
    groundFreq: '121.650',
    atisFreq: '133.800',
    terminalShape: 'satellite-horseshoe',
    coastalOcean: { offsetX: -3100, offsetZ: 400, radiusM: 5800 },
    runways: [
      { id: '24R', reciprocalId: '06L', headingDeg: 249, lengthM: 2721, widthM: 46, surface: 'CONCRETE', offsetX: -120, offsetZ: -860, ilsFreq: '108.50' },
      { id: '24L', reciprocalId: '06R', headingDeg: 249, lengthM: 3318, widthM: 46, surface: 'CONCRETE', offsetX: 40, offsetZ: -640, ilsFreq: '111.70' },
      { id: '25R', reciprocalId: '07L', headingDeg: 249, lengthM: 3939, widthM: 46, surface: 'CONCRETE', offsetX: 100, offsetZ: 560, ilsFreq: '111.10' },
      { id: '25L', reciprocalId: '07R', headingDeg: 249, lengthM: 3382, widthM: 61, surface: 'CONCRETE', offsetX: 160, offsetZ: 790, ilsFreq: '109.90' },
    ],
  },
  {
    icao: 'KORD',
    iata: 'ORD',
    name: "Chicago O'Hare International",
    city: 'Chicago',
    country: 'United States',
    region: 'US',
    lat: 41.9742,
    lon: -87.9073,
    elevationFt: 672,
    towerFreq: '120.750',
    groundFreq: '121.900',
    atisFreq: '135.400',
    terminalShape: 'x-concourse',
    runways: [
      { id: '28C', reciprocalId: '10C', headingDeg: 273, lengthM: 3292, widthM: 61, surface: 'CONCRETE', offsetX: 0, offsetZ: 320, ilsFreq: '108.95' },
      { id: '27L', reciprocalId: '09R', headingDeg: 273, lengthM: 3432, widthM: 46, surface: 'CONCRETE', offsetX: -100, offsetZ: -540, ilsFreq: '110.50' },
      { id: '27C', reciprocalId: '09C', headingDeg: 273, lengthM: 3427, widthM: 61, surface: 'CONCRETE', offsetX: -60, offsetZ: -940, ilsFreq: '111.35' },
      { id: '28R', reciprocalId: '10L', headingDeg: 273, lengthM: 3962, widthM: 46, surface: 'CONCRETE', offsetX: 140, offsetZ: 640, ilsFreq: '111.10' },
    ],
  },
  {
    icao: 'KATL',
    iata: 'ATL',
    name: 'Hartsfield-Jackson Atlanta',
    city: 'Atlanta',
    country: 'United States',
    region: 'US',
    lat: 33.6407,
    lon: -84.4277,
    elevationFt: 1026,
    towerFreq: '119.100',
    groundFreq: '121.900',
    atisFreq: '119.650',
    terminalShape: 'twin-finger',
    runways: [
      { id: '26R', reciprocalId: '08L', headingDeg: 275, lengthM: 2743, widthM: 46, surface: 'CONCRETE', offsetX: 0, offsetZ: -640, ilsFreq: '109.30' },
      { id: '26L', reciprocalId: '08R', headingDeg: 275, lengthM: 3048, widthM: 46, surface: 'CONCRETE', offsetX: 40, offsetZ: -380, ilsFreq: '110.70' },
      { id: '27L', reciprocalId: '09R', headingDeg: 275, lengthM: 2743, widthM: 46, surface: 'CONCRETE', offsetX: 0, offsetZ: 420, ilsFreq: '108.50' },
      { id: '27R', reciprocalId: '09L', headingDeg: 275, lengthM: 3776, widthM: 46, surface: 'CONCRETE', offsetX: 80, offsetZ: 740, ilsFreq: '111.30' },
      { id: '28', reciprocalId: '10', headingDeg: 275, lengthM: 2743, widthM: 46, surface: 'CONCRETE', offsetX: 120, offsetZ: 1460, ilsFreq: '111.75' },
    ],
  },
  {
    icao: 'KMIA',
    iata: 'MIA',
    name: 'Miami International',
    city: 'Miami',
    country: 'United States',
    region: 'US',
    lat: 25.7959,
    lon: -80.287,
    elevationFt: 9,
    towerFreq: '118.300',
    groundFreq: '121.800',
    atisFreq: '119.150',
    terminalShape: 'satellite-horseshoe',
    coastalOcean: { offsetX: 3900, offsetZ: 400, radiusM: 5800 },
    runways: [
      { id: '09', reciprocalId: '27', headingDeg: 92, lengthM: 3962, widthM: 46, surface: 'ASPHALT', offsetX: 0, offsetZ: 380, ilsFreq: '110.90' },
      { id: '08R', reciprocalId: '26L', headingDeg: 92, lengthM: 3202, widthM: 46, surface: 'ASPHALT', offsetX: 0, offsetZ: -440, ilsFreq: '109.50' },
      { id: '08L', reciprocalId: '26R', headingDeg: 92, lengthM: 2621, widthM: 46, surface: 'ASPHALT', offsetX: -120, offsetZ: -690, ilsFreq: '109.10' },
      { id: '12', reciprocalId: '30', headingDeg: 121, lengthM: 2851, widthM: 46, surface: 'ASPHALT', offsetX: 280, offsetZ: -120, ilsFreq: '111.70' },
    ],
  },
  {
    icao: 'PHNL',
    iata: 'HNL',
    name: 'Daniel K. Inouye Honolulu',
    city: 'Honolulu',
    country: 'United States',
    region: 'US',
    lat: 21.3245,
    lon: -157.9251,
    elevationFt: 13,
    towerFreq: '118.100',
    groundFreq: '121.900',
    atisFreq: '127.900',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: -400, offsetZ: 2400, radiusM: 6500 },
    runways: [
      { id: '08L', reciprocalId: '26R', headingDeg: 79, lengthM: 3753, widthM: 46, surface: 'ASPHALT', offsetX: 0, offsetZ: -200, ilsFreq: '111.70' },
      { id: '08R', reciprocalId: '26L', headingDeg: 79, lengthM: 3658, widthM: 61, surface: 'ASPHALT', offsetX: 240, offsetZ: 920, ilsFreq: '110.50', note2026: 'Reef Ocean Runway' },
      { id: '04R', reciprocalId: '22L', headingDeg: 43, lengthM: 2743, widthM: 46, surface: 'ASPHALT', offsetX: 720, offsetZ: -180, ilsFreq: '110.90' },
    ],
  },
  {
    icao: 'KEDW',
    iata: 'EDW',
    name: 'Edwards Air Force Base / Rogers Dry Lake',
    city: 'Mojave Desert, CA',
    country: 'United States',
    region: 'US',
    lat: 34.9054,
    lon: -117.8837,
    elevationFt: 2302,
    towerFreq: '120.700',
    groundFreq: '121.800',
    atisFreq: '134.150',
    terminalShape: 'linear-piers',
    runways: [
      { id: '04R', reciprocalId: '22L', headingDeg: 44, lengthM: 4579, widthM: 91, surface: 'CONCRETE', offsetX: 0, offsetZ: 0, ilsFreq: '110.10', note2026: '15,024 ft Main Concrete + Shuttle Pad' },
      { id: '04L', reciprocalId: '22R', headingDeg: 44, lengthM: 3658, widthM: 61, surface: 'CONCRETE', offsetX: -320, offsetZ: -260, ilsFreq: '110.10', note2026: '12,000 ft Parallel Concrete' },
      { id: '17', reciprocalId: '35', headingDeg: 171, lengthM: 11917, widthM: 274, surface: 'LAKEBED', offsetX: 4350, offsetZ: -1450, ilsFreq: '110.50', note2026: '39,097 ft Rogers Dry Lakebed (Longest on Earth)' },
      { id: '18L', reciprocalId: '36R', headingDeg: 184, lengthM: 7039, widthM: 274, surface: 'LAKEBED', offsetX: 5250, offsetZ: -1850, ilsFreq: '110.50', note2026: '23,094 ft Dry Lakebed' },
      { id: '05L', reciprocalId: '23R', headingDeg: 54, lengthM: 5032, widthM: 91, surface: 'LAKEBED', offsetX: 3950, offsetZ: 620, ilsFreq: '110.50', note2026: '16,509 ft Lakebed Shuttle Strip' },
    ],
  },
  {
    icao: 'KXTA',
    iata: 'XTA',
    name: 'Area 51 / Groom Lake Homey Airport',
    city: 'Groom Lake, NV (R-4808N)',
    country: 'United States',
    region: 'US',
    lat: 37.235,
    lon: -115.8111,
    elevationFt: 4462,
    towerFreq: '118.300',
    groundFreq: '121.600',
    atisFreq: '126.200',
    terminalShape: 'linear-piers',
    runways: [
      { id: '14L', reciprocalId: '32R', headingDeg: 144, lengthM: 3658, widthM: 61, surface: 'CONCRETE', offsetX: 0, offsetZ: 0, ilsFreq: '109.70', note2026: '12,000 ft Classified Concrete Strip' },
      { id: '14R', reciprocalId: '32L', headingDeg: 144, lengthM: 7093, widthM: 150, surface: 'LAKEBED', offsetX: -480, offsetZ: 340, ilsFreq: '109.70', note2026: '23,270 ft Groom Dry Lakebed Ultra-Long' },
      { id: '12', reciprocalId: '30', headingDeg: 121, lengthM: 1650, widthM: 45, surface: 'ASPHALT', offsetX: -940, offsetZ: -110, ilsFreq: '109.70', note2026: 'Crosswind Test Strip' },
    ],
  },

  // ==================== EUROPE ====================
  {
    icao: 'LFPG',
    iata: 'CDG',
    name: 'Paris Charles de Gaulle',
    city: 'Paris',
    country: 'France',
    region: 'EU',
    lat: 49.0097,
    lon: 2.5479,
    elevationFt: 392,
    towerFreq: '119.250',
    groundFreq: '121.805',
    atisFreq: '127.130',
    terminalShape: 'curved-wing',
    runways: [
      { id: '27L', reciprocalId: '09R', headingDeg: 266, lengthM: 4200, widthM: 45, surface: 'ASPHALT', offsetX: 0, offsetZ: -740, ilsFreq: '110.35' },
      { id: '27R', reciprocalId: '09L', headingDeg: 266, lengthM: 2700, widthM: 60, surface: 'ASPHALT', offsetX: -240, offsetZ: -1120, ilsFreq: '110.75' },
      { id: '26R', reciprocalId: '08L', headingDeg: 266, lengthM: 4215, widthM: 45, surface: 'ASPHALT', offsetX: 120, offsetZ: 680, ilsFreq: '109.10' },
      { id: '26L', reciprocalId: '08R', headingDeg: 266, lengthM: 2700, widthM: 60, surface: 'ASPHALT', offsetX: 380, offsetZ: 1060, ilsFreq: '108.35' },
    ],
  },
  {
    icao: 'EDDF',
    iata: 'FRA',
    name: 'Frankfurt am Main',
    city: 'Frankfurt',
    country: 'Germany',
    region: 'EU',
    lat: 50.0379,
    lon: 8.5622,
    elevationFt: 364,
    towerFreq: '119.905',
    groundFreq: '121.805',
    atisFreq: '118.030',
    terminalShape: 'twin-finger',
    runways: [
      { id: '25C', reciprocalId: '07C', headingDeg: 249, lengthM: 4000, widthM: 45, surface: 'ASPHALT', offsetX: 0, offsetZ: -200, ilsFreq: '111.55' },
      { id: '25L', reciprocalId: '07R', headingDeg: 249, lengthM: 4000, widthM: 45, surface: 'ASPHALT', offsetX: 110, offsetZ: 320, ilsFreq: '111.15' },
      { id: '25R', reciprocalId: '07L', headingDeg: 249, lengthM: 2800, widthM: 45, surface: 'CONCRETE', offsetX: -980, offsetZ: -1180, ilsFreq: '111.35', note2026: 'Northwest Concrete' },
      { id: '18', reciprocalId: '36', headingDeg: 179, lengthM: 4000, widthM: 45, surface: 'CONCRETE', offsetX: -1450, offsetZ: 740, ilsFreq: '110.50', note2026: 'West Concrete' },
    ],
  },
  {
    icao: 'EHAM',
    iata: 'AMS',
    name: 'Amsterdam Schiphol',
    city: 'Amsterdam',
    country: 'Netherlands',
    region: 'EU',
    lat: 52.3105,
    lon: 4.7683,
    elevationFt: 0,
    towerFreq: '119.225',
    groundFreq: '121.805',
    atisFreq: '122.205',
    terminalShape: 'x-concourse',
    runways: [
      { id: '18R', reciprocalId: '36L', headingDeg: 183, lengthM: 3800, widthM: 60, surface: 'ASPHALT', offsetX: -1400, offsetZ: -200, ilsFreq: '110.10', note2026: 'Polderbaan' },
      { id: '18C', reciprocalId: '36C', headingDeg: 183, lengthM: 3300, widthM: 45, surface: 'ASPHALT', offsetX: -240, offsetZ: 0, ilsFreq: '109.50' },
      { id: '27', reciprocalId: '09', headingDeg: 267, lengthM: 3453, widthM: 45, surface: 'ASPHALT', offsetX: 480, offsetZ: -420, ilsFreq: '111.55' },
      { id: '06', reciprocalId: '24', headingDeg: 58, lengthM: 3490, widthM: 45, surface: 'ASPHALT', offsetX: 280, offsetZ: 720, ilsFreq: '110.55' },
    ],
  },
  {
    icao: 'LEMD',
    iata: 'MAD',
    name: 'Adolfo Suarez Madrid-Barajas',
    city: 'Madrid',
    country: 'Spain',
    region: 'EU',
    lat: 40.4719,
    lon: -3.5626,
    elevationFt: 2001,
    towerFreq: '118.155',
    groundFreq: '121.855',
    atisFreq: '118.255',
    terminalShape: 'linear-piers',
    runways: [
      { id: '32L', reciprocalId: '14R', headingDeg: 323, lengthM: 4179, widthM: 60, surface: 'ASPHALT', offsetX: -480, offsetZ: 0, ilsFreq: '109.10' },
      { id: '32R', reciprocalId: '14L', headingDeg: 323, lengthM: 3500, widthM: 60, surface: 'ASPHALT', offsetX: 520, offsetZ: 120, ilsFreq: '111.50' },
      { id: '36L', reciprocalId: '18R', headingDeg: 1, lengthM: 4179, widthM: 60, surface: 'ASPHALT', offsetX: -640, offsetZ: -1450, ilsFreq: '109.90' },
      { id: '36R', reciprocalId: '18L', headingDeg: 1, lengthM: 3500, widthM: 60, surface: 'ASPHALT', offsetX: 620, offsetZ: -1520, ilsFreq: '110.70' },
    ],
  },
  {
    icao: 'LIRF',
    iata: 'FCO',
    name: 'Rome Fiumicino',
    city: 'Rome',
    country: 'Italy',
    region: 'EU',
    lat: 41.8003,
    lon: 12.2389,
    elevationFt: 15,
    towerFreq: '118.705',
    groundFreq: '121.805',
    atisFreq: '121.855',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: -3200, offsetZ: 1100, radiusM: 5800 },
    runways: [
      { id: '16R', reciprocalId: '34L', headingDeg: 162, lengthM: 3900, widthM: 60, surface: 'ASPHALT', offsetX: -450, offsetZ: 0, ilsFreq: '109.75' },
      { id: '16L', reciprocalId: '34R', headingDeg: 162, lengthM: 3900, widthM: 60, surface: 'ASPHALT', offsetX: 780, offsetZ: -200, ilsFreq: '110.30' },
      { id: '07', reciprocalId: '25', headingDeg: 70, lengthM: 3309, widthM: 60, surface: 'ASPHALT', offsetX: 320, offsetZ: 920, ilsFreq: '108.90' },
    ],
  },

  // ==================== MIDDLE EAST ====================
  {
    icao: 'OMDB',
    iata: 'DXB',
    name: 'Dubai International',
    city: 'Dubai',
    country: 'United Arab Emirates',
    region: 'ME',
    lat: 25.2532,
    lon: 55.3657,
    elevationFt: 62,
    towerFreq: '118.750',
    groundFreq: '121.750',
    atisFreq: '131.700',
    terminalShape: 'linear-piers',
    coastalOcean: { offsetX: -3100, offsetZ: -2100, radiusM: 5600 },
    hasTwinTowers: {
      offsetX: -2200,
      offsetZ: 1850,
      heightM: 380,
      label: 'Dubai Skyline Twin Towers',
      theme: 'gold-spire',
    },
    runways: [
      { id: '30R', reciprocalId: '12L', headingDeg: 300, lengthM: 4351, widthM: 60, surface: 'ASPHALT', offsetX: 0, offsetZ: -190, ilsFreq: '110.10' },
      { id: '30L', reciprocalId: '12R', headingDeg: 300, lengthM: 4447, widthM: 60, surface: 'ASPHALT', offsetX: 90, offsetZ: 190, ilsFreq: '111.30' },
    ],
  },
  {
    icao: 'OTHH',
    iata: 'DOH',
    name: 'Hamad International',
    city: 'Doha',
    country: 'Qatar',
    region: 'ME',
    lat: 25.2731,
    lon: 51.6081,
    elevationFt: 13,
    towerFreq: '118.700',
    groundFreq: '121.700',
    atisFreq: '126.850',
    terminalShape: 'x-concourse',
    coastalOcean: { offsetX: 2300, offsetZ: 0, radiusM: 5800 },
    runways: [
      { id: '34L', reciprocalId: '16R', headingDeg: 336, lengthM: 4850, widthM: 60, surface: 'ASPHALT', offsetX: -580, offsetZ: 0, ilsFreq: '109.75' },
      { id: '34R', reciprocalId: '16L', headingDeg: 336, lengthM: 4250, widthM: 60, surface: 'ASPHALT', offsetX: 580, offsetZ: -120, ilsFreq: '110.95' },
    ],
  },
  {
    icao: 'LTFM',
    iata: 'IST',
    name: 'Istanbul International',
    city: 'Istanbul',
    country: 'Turkey',
    region: 'ME',
    lat: 41.2753,
    lon: 28.7519,
    elevationFt: 325,
    towerFreq: '118.100',
    groundFreq: '121.900',
    atisFreq: '128.200',
    terminalShape: 'x-concourse',
    coastalOcean: { offsetX: 0, offsetZ: -3800, radiusM: 5600 },
    runways: [
      { id: '35L', reciprocalId: '17R', headingDeg: 356, lengthM: 4100, widthM: 60, surface: 'ASPHALT', offsetX: -720, offsetZ: 0, ilsFreq: '111.90' },
      { id: '35R', reciprocalId: '17L', headingDeg: 356, lengthM: 4100, widthM: 60, surface: 'ASPHALT', offsetX: 720, offsetZ: 120, ilsFreq: '110.50' },
      { id: '34L', reciprocalId: '16R', headingDeg: 356, lengthM: 3750, widthM: 45, surface: 'ASPHALT', offsetX: -1280, offsetZ: -140, ilsFreq: '108.90' },
      { id: '34R', reciprocalId: '16L', headingDeg: 356, lengthM: 3750, widthM: 45, surface: 'ASPHALT', offsetX: 1280, offsetZ: 180, ilsFreq: '109.70' },
    ],
  },

  // ==================== ASIA-PACIFIC ====================
  {
    icao: 'WSSS',
    iata: 'SIN',
    name: 'Singapore Changi',
    city: 'Singapore',
    country: 'Singapore',
    region: 'APAC',
    lat: 1.3644,
    lon: 103.9915,
    elevationFt: 22,
    towerFreq: '118.600',
    groundFreq: '121.725',
    atisFreq: '128.600',
    terminalShape: 'x-concourse',
    coastalOcean: { offsetX: 2500, offsetZ: 1200, radiusM: 6000 },
    runways: [
      { id: '02L', reciprocalId: '20R', headingDeg: 23, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: -620, offsetZ: 0, ilsFreq: '110.90' },
      { id: '02C', reciprocalId: '20C', headingDeg: 23, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: 620, offsetZ: 180, ilsFreq: '108.90' },
      { id: '02R', reciprocalId: '20L', headingDeg: 23, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: 1480, offsetZ: 340, ilsFreq: '111.50', note2026: '3rd Runway Active' },
    ],
  },
  {
    icao: 'VHHH',
    iata: 'HKG',
    name: 'Hong Kong International',
    city: 'Hong Kong',
    country: 'China',
    region: 'APAC',
    lat: 22.308,
    lon: 113.9185,
    elevationFt: 28,
    towerFreq: '118.200',
    groundFreq: '121.600',
    atisFreq: '128.200',
    terminalShape: 'x-concourse',
    coastalOcean: { offsetX: -1200, offsetZ: -2100, radiusM: 6400 },
    hasTwinTowers: {
      offsetX: 3100,
      offsetZ: 1350,
      heightM: 345,
      label: 'Victoria Harbour Twin Towers',
      theme: 'emerald-glass',
    },
    runways: [
      { id: '07L', reciprocalId: '25R', headingDeg: 74, lengthM: 3800, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: -640, ilsFreq: '111.10', note2026: '3-Runway System North' },
      { id: '07C', reciprocalId: '25C', headingDeg: 74, lengthM: 3800, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: 0, ilsFreq: '109.30' },
      { id: '07R', reciprocalId: '25L', headingDeg: 74, lengthM: 3800, widthM: 60, surface: 'ASPHALT_CONCRETE', offsetX: 0, offsetZ: 680, ilsFreq: '108.90' },
    ],
  },
  {
    icao: 'RKSI',
    iata: 'ICN',
    name: 'Seoul Incheon International',
    city: 'Seoul',
    country: 'South Korea',
    region: 'APAC',
    lat: 37.4602,
    lon: 126.4407,
    elevationFt: 23,
    towerFreq: '118.200',
    groundFreq: '121.400',
    atisFreq: '128.200',
    terminalShape: 'curved-wing',
    coastalOcean: { offsetX: -2600, offsetZ: 800, radiusM: 6200 },
    runways: [
      { id: '33L', reciprocalId: '15R', headingDeg: 332, lengthM: 3750, widthM: 60, surface: 'ASPHALT', offsetX: -620, offsetZ: 0, ilsFreq: '109.70' },
      { id: '33R', reciprocalId: '15L', headingDeg: 332, lengthM: 3750, widthM: 60, surface: 'ASPHALT', offsetX: -260, offsetZ: -40, ilsFreq: '109.10' },
      { id: '34L', reciprocalId: '16R', headingDeg: 332, lengthM: 4000, widthM: 60, surface: 'ASPHALT', offsetX: 640, offsetZ: -120, ilsFreq: '110.90' },
      { id: '34R', reciprocalId: '16L', headingDeg: 332, lengthM: 3750, widthM: 60, surface: 'ASPHALT', offsetX: 1180, offsetZ: -210, ilsFreq: '111.50', note2026: '4th Runway Active' },
    ],
  },
  {
    icao: 'YSSY',
    iata: 'SYD',
    name: 'Sydney Kingsford Smith',
    city: 'Sydney',
    country: 'Australia',
    region: 'APAC',
    lat: -33.9399,
    lon: 151.1753,
    elevationFt: 21,
    towerFreq: '120.500',
    groundFreq: '121.700',
    atisFreq: '126.250',
    terminalShape: 'twin-finger',
    coastalOcean: { offsetX: 1600, offsetZ: 2400, radiusM: 6200 },
    runways: [
      { id: '34L', reciprocalId: '16R', headingDeg: 335, lengthM: 3962, widthM: 45, surface: 'ASPHALT', offsetX: -260, offsetZ: 0, ilsFreq: '110.10' },
      { id: '34R', reciprocalId: '16L', headingDeg: 335, lengthM: 2438, widthM: 45, surface: 'ASPHALT', offsetX: 520, offsetZ: 240, ilsFreq: '110.90' },
      { id: '07', reciprocalId: '25', headingDeg: 66, lengthM: 2530, widthM: 45, surface: 'ASPHALT', offsetX: 180, offsetZ: -480, ilsFreq: '109.90' },
    ],
  },
  {
    icao: 'ZSPD',
    iata: 'PVG',
    name: 'Shanghai Pudong International',
    city: 'Shanghai',
    country: 'China',
    region: 'APAC',
    lat: 31.1443,
    lon: 121.8083,
    elevationFt: 13,
    towerFreq: '118.800',
    groundFreq: '121.650',
    atisFreq: '127.850',
    terminalShape: 'twin-finger',
    coastalOcean: { offsetX: 2900, offsetZ: 0, radiusM: 6000 },
    runways: [
      { id: '34L', reciprocalId: '16R', headingDeg: 344, lengthM: 4000, widthM: 60, surface: 'CONCRETE', offsetX: -620, offsetZ: 0, ilsFreq: '110.30' },
      { id: '34R', reciprocalId: '16L', headingDeg: 344, lengthM: 3800, widthM: 60, surface: 'CONCRETE', offsetX: 620, offsetZ: -120, ilsFreq: '108.90' },
      { id: '35R', reciprocalId: '17L', headingDeg: 344, lengthM: 3800, widthM: 60, surface: 'CONCRETE', offsetX: -1120, offsetZ: 90, ilsFreq: '111.10' },
      { id: '35L', reciprocalId: '17R', headingDeg: 344, lengthM: 3400, widthM: 60, surface: 'CONCRETE', offsetX: 1120, offsetZ: -210, ilsFreq: '111.70' },
    ],
  },
];

// Dynamically registered airports fetched from the global /api/airports index
const dynamicAirports = new Map<string, AirportSpec>();

export function registerDynamicAirport(ap: AirportSpec): void {
  const code = ap.icao.toUpperCase();
  if (!AIRPORTS.some((a) => a.icao === code)) {
    dynamicAirports.set(code, ap);
  }
}

export function getAllKnownAirports(): AirportSpec[] {
  return [...AIRPORTS, ...dynamicAirports.values()];
}

export function getAirportByIcao(icao: string): AirportSpec {
  const code = icao.toUpperCase();
  return (
    AIRPORTS.find((a) => a.icao === code) ??
    dynamicAirports.get(code) ??
    AIRPORTS[0]
  );
}

export function searchAirportsLocal(query: string, limit = 50): AirportSpec[] {
  const q = query.trim().toLowerCase();
  const list = !q
    ? AIRPORTS
    : getAllKnownAirports().filter(
        (a) =>
          a.icao.toLowerCase().includes(q) ||
          a.iata.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q) ||
          a.country.toLowerCase().includes(q),
      );
  return list.slice(0, limit);
}

/**
 * Returns ALL selectable runway ends (both primary AND reciprocal ends, e.g. 11R and 29L)
 * for an airport so pilots can spawn or shoot an ILS approach from either end of every runway.
 */
export function getSelectableRunwayEnds(airport: AirportSpec): RunwaySpec[] {
  const ends: RunwaySpec[] = [];
  for (const r of airport.runways) {
    ends.push(r);
    if (r.reciprocalId && r.reciprocalId !== r.id) {
      ends.push({
        ...r,
        id: r.reciprocalId,
        reciprocalId: r.id,
        headingDeg: (r.headingDeg + 180) % 360,
      });
    }
  }
  return ends;
}

/**
 * Resolves a runway end by ID (supporting both primary and reciprocal IDs).
 */
export function resolveRunwayEnd(airport: AirportSpec, runwayId: string): RunwaySpec {
  const ends = getSelectableRunwayEnds(airport);
  return ends.find((r) => r.id === runwayId) ?? ends[0] ?? airport.runways[0];
}

export interface GateParkingSpec {
  gateName: string;
  x: number;
  z: number;
  headingDeg: number;
}

/**
 * Computes the 3D apron gate parking stand adjacent to the airport's terminal jetbridge.
 * Matches the terminal layout generated in satelliteWorld.ts so the aircraft nose sits right
 * in front of the terminal gate with clear taxi-out space and room for the 3D GPU cart.
 */
export function getGateParkingPosition(airport: AirportSpec, runway: RunwaySpec): GateParkingSpec {
  const rwy = airport.runways[0] ?? runway;
  const hdgRad = (rwy.headingDeg * Math.PI) / 180;
  // Right-side perpendicular vector to primary runway (terminal apron side)
  const rightX = Math.cos(hdgRad);
  const rightZ = Math.sin(hdgRad);
  // Terminal complex sits ~260m right of runway 0; gate stand sits on the taxi-apron side at ~200m
  const gateOffsetRight = 192;
  const gateOffsetAlong = -75;
  const fwdX = Math.sin(hdgRad);
  const fwdZ = -Math.cos(hdgRad);

  const x = rwy.offsetX + rightX * gateOffsetRight + fwdX * gateOffsetAlong;
  const z = rwy.offsetZ + rightZ * gateOffsetRight + fwdZ * gateOffsetAlong;
  // Face parallel to the apron taxiway so pilot can push/taxi smoothly right onto the runway
  const headingDeg = (rwy.headingDeg + 360) % 360;

  return {
    gateName: `${airport.icao} Gate A1`,
    x,
    z,
    headingDeg,
  };
}

