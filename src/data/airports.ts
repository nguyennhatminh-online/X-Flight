export type RegionCode = 'VN' | 'TH' | 'JP' | 'UK' | 'US';

export interface RunwaySpec {
  id: string;
  reciprocalId: string;
  headingDeg: number;
  lengthM: number;
  widthM: number;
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
  runways: RunwaySpec[];
}

export const REGION_LABELS: Record<RegionCode, string> = {
  VN: 'Vietnam',
  TH: 'Thailand',
  JP: 'Japan',
  UK: 'United Kingdom',
  US: 'United States',
};

/**
 * 12 Global Airports with AIRAC 2026 Runway Configurations
 */
export const AIRPORTS: AirportSpec[] = [
  // VIETNAM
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
    runways: [
      { id: '11R', reciprocalId: '29L', headingDeg: 110, lengthM: 3800, widthM: 45, offsetX: 0, offsetZ: 140, ilsFreq: '110.50', note2026: 'Primary Cat II ILS' },
      { id: '11L', reciprocalId: '29R', headingDeg: 110, lengthM: 3200, widthM: 45, offsetX: -120, offsetZ: -120, ilsFreq: '108.30' },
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
    runways: [
      { id: '25R', reciprocalId: '07L', headingDeg: 251, lengthM: 3048, widthM: 45, offsetX: 0, offsetZ: -180, ilsFreq: '110.50' },
      { id: '25L', reciprocalId: '07R', headingDeg: 251, lengthM: 3800, widthM: 45, offsetX: 110, offsetZ: 190, ilsFreq: '108.30', note2026: 'T3 Apron South Active' },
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
    runways: [
      { id: '35L', reciprocalId: '17R', headingDeg: 353, lengthM: 3500, widthM: 45, offsetX: -105, offsetZ: 0, ilsFreq: '110.30' },
      { id: '35R', reciprocalId: '17L', headingDeg: 353, lengthM: 3048, widthM: 45, offsetX: 105, offsetZ: 80, ilsFreq: '109.70' },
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
    runways: [
      { id: '17', reciprocalId: '35', headingDeg: 171, lengthM: 2400, widthM: 45, offsetX: 0, offsetZ: 0, ilsFreq: '109.50', note2026: 'Upgraded Resurfaced 2026' },
    ],
  },

  // THAILAND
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
    runways: [
      { id: '01L', reciprocalId: '19R', headingDeg: 14, lengthM: 4000, widthM: 60, offsetX: -1250, offsetZ: 0, ilsFreq: '110.90', note2026: '3rd Runway Active (2025/2026 AIRAC)' },
      { id: '01R', reciprocalId: '19L', headingDeg: 14, lengthM: 3700, widthM: 60, offsetX: -480, offsetZ: 80, ilsFreq: '109.50', note2026: 'Renumbered from 01L/19R' },
      { id: '02L', reciprocalId: '20R', headingDeg: 14, lengthM: 4000, widthM: 60, offsetX: 980, offsetZ: -60, ilsFreq: '110.10', note2026: 'Renumbered from 01R/19L' },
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
    runways: [
      { id: '21R', reciprocalId: '03L', headingDeg: 211, lengthM: 3700, widthM: 60, offsetX: -180, offsetZ: 0, ilsFreq: '109.30' },
      { id: '21L', reciprocalId: '03R', headingDeg: 211, lengthM: 3500, widthM: 45, offsetX: 180, offsetZ: 120, ilsFreq: '110.30' },
    ],
  },

  // JAPAN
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
    runways: [
      { id: '34L', reciprocalId: '16R', headingDeg: 337, lengthM: 3000, widthM: 60, offsetX: -520, offsetZ: 0, ilsFreq: '111.70' },
      { id: '34R', reciprocalId: '16L', headingDeg: 337, lengthM: 3360, widthM: 60, offsetX: 680, offsetZ: -120, ilsFreq: '108.90' },
      { id: '22', reciprocalId: '04', headingDeg: 221, lengthM: 2500, widthM: 60, offsetX: -120, offsetZ: -950, ilsFreq: '109.55' },
      { id: '05', reciprocalId: '23', headingDeg: 47, lengthM: 2500, widthM: 60, offsetX: 920, offsetZ: 1150, ilsFreq: '110.90' },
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
    runways: [
      { id: '16R', reciprocalId: '34L', headingDeg: 156, lengthM: 4000, widthM: 60, offsetX: -650, offsetZ: 0, ilsFreq: '111.90' },
      { id: '16L', reciprocalId: '34R', headingDeg: 156, lengthM: 2500, widthM: 60, offsetX: 850, offsetZ: -450, ilsFreq: '111.50' },
    ],
  },

  // UNITED KINGDOM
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
    runways: [
      { id: '27R', reciprocalId: '09L', headingDeg: 270, lengthM: 3902, widthM: 50, offsetX: 0, offsetZ: -680, ilsFreq: '110.30' },
      { id: '27L', reciprocalId: '09R', headingDeg: 270, lengthM: 3658, widthM: 50, offsetX: 120, offsetZ: 680, ilsFreq: '109.50' },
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
    runways: [
      { id: '26L', reciprocalId: '08R', headingDeg: 258, lengthM: 3316, widthM: 45, offsetX: 0, offsetZ: 110, ilsFreq: '110.90' },
      { id: '26R', reciprocalId: '08L', headingDeg: 258, lengthM: 2565, widthM: 45, offsetX: -140, offsetZ: -95, ilsFreq: '110.90', note2026: 'Northern Runway Active' },
    ],
  },

  // UNITED STATES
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
    runways: [
      { id: '28R', reciprocalId: '10L', headingDeg: 284, lengthM: 3618, widthM: 61, offsetX: 0, offsetZ: -115, ilsFreq: '111.70' },
      { id: '28L', reciprocalId: '10R', headingDeg: 284, lengthM: 3470, widthM: 61, offsetX: 80, offsetZ: 115, ilsFreq: '109.55' },
      { id: '01L', reciprocalId: '19R', headingDeg: 14, lengthM: 2332, widthM: 61, offsetX: -240, offsetZ: 120, ilsFreq: '110.75' },
      { id: '01R', reciprocalId: '19L', headingDeg: 14, lengthM: 2636, widthM: 61, offsetX: 20, offsetZ: 120, ilsFreq: '110.75' },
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
    runways: [
      { id: '24R', reciprocalId: '06L', headingDeg: 249, lengthM: 2721, widthM: 46, offsetX: -120, offsetZ: -860, ilsFreq: '108.50' },
      { id: '24L', reciprocalId: '06R', headingDeg: 249, lengthM: 3318, widthM: 46, offsetX: 40, offsetZ: -640, ilsFreq: '111.70' },
      { id: '25R', reciprocalId: '07L', headingDeg: 249, lengthM: 3939, widthM: 46, offsetX: 100, offsetZ: 560, ilsFreq: '111.10' },
      { id: '25L', reciprocalId: '07R', headingDeg: 249, lengthM: 3382, widthM: 61, offsetX: 160, offsetZ: 790, ilsFreq: '109.90' },
    ],
  },
];

export function getAirportByIcao(icao: string): AirportSpec {
  return AIRPORTS.find((a) => a.icao === icao.toUpperCase()) ?? AIRPORTS[0];
}
