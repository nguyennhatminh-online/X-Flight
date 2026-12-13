import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { WebSocketServer, WebSocket } from 'ws';
import {
  AIRPORTS,
  type AirportSpec,
  normalizeRunwaySurface,
  type RunwaySpec,
  searchAirportsLocal,
} from './src/data/airports.ts';
import {
  collisionPairKey,
  detectServerMidAirCollisions,
  evaluateOnlinePairCollision,
  type ServerCollisionEvent,
} from './src/sim/serverCollision.ts';
import {
  buildBruTileSatelliteFallbackUrl,
  buildSharpMapTileUrl,
  tileToEpsg3857Bbox,
} from './src/sim/sharpMap.ts';
import {
  WATER_RESCUE_WINDOW_MS,
  type WaterDistressPing,
  type WaterRescueResolution,
  evaluateManualWaterRescue,
  evaluateServerWaterDistressPings,
} from './src/sim/waterRescue.ts';

const require = createRequire(import.meta.url);
const archiverPkg = require('archiver') as {
  ZipArchive?: new (options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
  default?: (format: string, options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
};
function createZipArchive(): import('archiver').Archiver {
  if (typeof archiverPkg === 'function') {
    return (archiverPkg as unknown as (fmt: string, opts?: unknown) => import('archiver').Archiver)('zip', {
      zlib: { level: 9 },
    });
  }
  if (typeof archiverPkg.ZipArchive === 'function') {
    return new archiverPkg.ZipArchive({ zlib: { level: 9 } });
  }
  if (typeof archiverPkg.default === 'function') {
    return archiverPkg.default('zip', { zlib: { level: 9 } });
  }
  throw new Error('No ZIP archive constructor available');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.join(__dirname, 'dist');
const IS_DEV_RUNNER =
  process.env.npm_lifecycle_event === 'dev' ||
  process.execArgv.some((arg) => arg.includes('tsx'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.K_SERVICE) ||
  (!IS_DEV_RUNNER && fs.existsSync(path.join(DIST_DIR, 'index.html')));

interface PlayerRecord {
  id: string;
  callsign: string;
  aircraftId: string;
  airportIcao: string;
  lat: number;
  lon: number;
  altFt: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  speedKt: number;
  vsFpm: number;
  gearDown: boolean;
  flaps: number;
  throttle: number;
  mach: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  hullIntegrityPct: number;
  crashed: boolean;
  crashedLocked: boolean;
  waterDitched?: boolean;
  crashReason: string | null;
  boardedHostId: string | null;
  lastSeenMs: number;
}

const SHARPMAP_API_URL = (process.env.SHARPMAP_API_URL || '').trim();
const SHARPMAP_API_KEY = (process.env.SHARPMAP_API_KEY || '').trim();
const EARTH_ENGINE_BASE_URL = 'https://earthengine.googleapis.com';
const EARTH_ENGINE_TILE_URL = (process.env.EARTH_ENGINE_TILE_URL || '').trim();
const EARTH_ENGINE_ACCESS_TOKEN = (process.env.EARTH_ENGINE_ACCESS_TOKEN || '').trim();


// Worldwide OurAirports CSV + Runways index (loaded lazily on first global airport search)
interface GlobalCsvAirport {
  icao: string;
  iata: string;
  name: string;
  city: string;
  country: string;
  continent: string;
  lat: number;
  lon: number;
  elevationFt: number;
  type: string;
}

interface GlobalCsvRunway {
  airportIdent: string;
  lengthFt: number;
  widthFt: number;
  surface: string;
  leIdent: string;
  leLat: number;
  leLon: number;
  leHeadingDegT: number;
  heIdent: string;
  heLat: number;
  heLon: number;
  heHeadingDegT: number;
}

let worldwideAirportsIndex: GlobalCsvAirport[] | null = null;
let worldwideRunwaysMap: Map<string, GlobalCsvRunway[]> = new Map();
let worldwideIndexLoading: Promise<GlobalCsvAirport[]> | null = null;

function parseCsvRow(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function headingFromRunwayIdent(ident: string): number {
  const m = ident.match(/^(\d{1,2})/);
  if (!m) return 90;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0 || num > 36) return 90;
  return (num * 10) % 360 || 360;
}

function reciprocalIdent(ident: string): string {
  const m = ident.match(/^(\d{1,2})([LRC])?$/i);
  if (!m) return ident;
  const n = ((Number(m[1]) + 18 - 1) % 36) + 1;
  const side = (m[2] || '').toUpperCase();
  const oppSide = side === 'L' ? 'R' : side === 'R' ? 'L' : side;
  return `${String(n).padStart(2, '0')}${oppSide}`;
}

function bearingBetweenDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

async function loadWorldwideAirportsIndex(): Promise<GlobalCsvAirport[]> {
  if (worldwideAirportsIndex) return worldwideAirportsIndex;
  if (worldwideIndexLoading) return worldwideIndexLoading;

  worldwideIndexLoading = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const [airportsRes, runwaysRes] = await Promise.all([
        fetch('https://davidmegginson.github.io/ourairports-data/airports.csv', {
          signal: controller.signal,
          headers: { 'User-Agent': 'AeroGlobalFlightSim/2026' },
        }),
        fetch('https://davidmegginson.github.io/ourairports-data/runways.csv', {
          signal: controller.signal,
          headers: { 'User-Agent': 'AeroGlobalFlightSim/2026' },
        }).catch(() => null),
      ]);
      clearTimeout(timeout);
      if (!airportsRes.ok) throw new Error(`OurAirports ${airportsRes.status}`);

      const csv = await airportsRes.text();
      const lines = csv.split('\n');
      const parsed: GlobalCsvAirport[] = [];
      const airportIdents = new Set<string>();

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line || (!line.includes('large_airport') && !line.includes('medium_airport'))) continue;
        const cols = parseCsvRow(line);
        const ident = (cols[1] || '').trim().toUpperCase();
        const type = (cols[2] || '').trim();
        if ((type !== 'large_airport' && type !== 'medium_airport') || !/^[A-Z0-9]{4}$/.test(ident)) continue;
        const name = (cols[3] || ident).trim();
        const lat = Number(cols[4]);
        const lon = Number(cols[5]);
        const elevationFt = Math.max(0, Math.round(Number(cols[6]) || 50));
        const continent = (cols[7] || 'EU').trim();
        const country = (cols[8] || 'INTL').trim();
        const city = (cols[10] || name).trim();
        const iata = (cols[13] || ident.slice(1)).trim().toUpperCase();
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        airportIdents.add(ident);
        parsed.push({ icao: ident, iata: iata || ident.slice(1), name, city, country, continent, lat, lon, elevationFt, type });
      }

      // Parse real OurAirports AIRAC runways.csv for all matched worldwide airports
      const rwyMap = new Map<string, GlobalCsvRunway[]>();
      if (runwaysRes && runwaysRes.ok) {
        const rwyCsv = await runwaysRes.text();
        const rLines = rwyCsv.split('\n');
        for (let i = 1; i < rLines.length; i++) {
          const line = rLines[i];
          if (!line) continue;
          const cols = parseCsvRow(line);
          const airportIdent = (cols[2] || '').trim().toUpperCase();
          if (!airportIdents.has(airportIdent)) continue;
          const closed = (cols[7] || '0').trim();
          if (closed === '1') continue;
          const leIdent = (cols[8] || '').trim().toUpperCase();
          if (!leIdent || leIdent.startsWith('H')) continue; // skip helipads
          const lengthFt = Number(cols[3]) || 0;
          const widthFt = Number(cols[4]) || 150;
          if (lengthFt < 1500) continue;
          const surface = (cols[5] || 'ASP').trim();
          const leLat = Number(cols[9]);
          const leLon = Number(cols[10]);
          const leHeadingDegT = Number(cols[12]);
          const heIdent = (cols[14] || reciprocalIdent(leIdent)).trim().toUpperCase();
          const heLat = Number(cols[15]);
          const heLon = Number(cols[16]);
          const heHeadingDegT = Number(cols[18]);

          const arr = rwyMap.get(airportIdent) ?? [];
          arr.push({
            airportIdent,
            lengthFt,
            widthFt,
            surface,
            leIdent,
            leLat,
            leLon,
            leHeadingDegT,
            heIdent,
            heLat,
            heLon,
            heHeadingDegT,
          });
          rwyMap.set(airportIdent, arr);
        }
      }

      worldwideAirportsIndex = parsed;
      worldwideRunwaysMap = rwyMap;
      return parsed;
    } catch {
      worldwideAirportsIndex = [];
      return [];
    } finally {
      worldwideIndexLoading = null;
    }
  })();

  return worldwideIndexLoading;
}

function synthesizeAirportSpec(raw: GlobalCsvAirport): AirportSpec {
  const hash = raw.icao.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
  const regionMap: Record<string, AirportSpec['region']> = {
    VN: 'VN',
    TH: 'TH',
    JP: 'JP',
    GB: 'UK',
    US: 'US',
    CA: 'US',
    AE: 'ME',
    QA: 'ME',
    SA: 'ME',
    TR: 'ME',
  };
  const region: AirportSpec['region'] =
    regionMap[raw.country] ??
    (raw.continent === 'EU' ? 'EU' : raw.continent === 'NA' || raw.continent === 'SA' ? 'US' : 'APAC');
  const shapes: AirportSpec['terminalShape'][] = [
    'curved-wing',
    'x-concourse',
    'satellite-horseshoe',
    'twin-finger',
    'linear-piers',
  ];
  const terminalShape = shapes[Math.abs(hash) % shapes.length];
  const ilsBase = 108.1 + (Math.abs(hash) % 38) * 0.1;
  const twrBase = 118.1 + (Math.abs(hash) % 65) * 0.1;
  const gndBase = 121.6 + (Math.abs(hash) % 4) * 0.1;
  const atisBase = 126.2 + (Math.abs(hash) % 24) * 0.1;
  const sideSign = Math.abs(hash) % 2 === 0 ? 1 : -1;

  // Build REAL runways from OurAirports AIRAC 2026 runways.csv whenever available!
  const rawRunways = (worldwideRunwaysMap.get(raw.icao) ?? [])
    .slice()
    .sort((a, b) => b.lengthFt - a.lengthFt)
    .slice(0, 6);

  const cosLat = Math.cos((raw.lat * Math.PI) / 180);
  const runways: RunwaySpec[] = [];

  rawRunways.forEach((rr, idx) => {
    const lengthM = Math.max(600, Math.min(13500, Math.round(rr.lengthFt * 0.3048)));
    const widthM = Math.max(18, Math.min(320, Math.round((rr.widthFt || 150) * 0.3048)));
    const surface = normalizeRunwaySurface(rr.surface);

    const hasEndpoints =
      Number.isFinite(rr.leLat) &&
      Number.isFinite(rr.leLon) &&
      Number.isFinite(rr.heLat) &&
      Number.isFinite(rr.heLon) &&
      rr.leLat !== 0 &&
      rr.heLat !== 0;

    let headingDeg = Number.isFinite(rr.leHeadingDegT) && rr.leHeadingDegT > 0
      ? Math.round(rr.leHeadingDegT) % 360
      : hasEndpoints
        ? Math.round(bearingBetweenDeg(rr.leLat, rr.leLon, rr.heLat, rr.heLon)) % 360
        : headingFromRunwayIdent(rr.leIdent);
    if (headingDeg === 0) headingDeg = 360;

    let offsetX = 0;
    let offsetZ = idx * 240;
    if (hasEndpoints) {
      const midLat = (rr.leLat + rr.heLat) * 0.5;
      const midLon = (rr.leLon + rr.heLon) * 0.5;
      offsetX = Math.max(-9500, Math.min(9500, Math.round((midLon - raw.lon) * 111320 * cosLat)));
      offsetZ = Math.max(-9500, Math.min(9500, Math.round(-(midLat - raw.lat) * 110540)));
    }

    const rwyId = rr.leIdent.length === 1 ? `0${rr.leIdent}` : rr.leIdent;
    const recId = rr.heIdent.length === 1 ? `0${rr.heIdent}` : rr.heIdent;
    runways.push({
      id: rwyId,
      reciprocalId: recId,
      headingDeg,
      lengthM,
      widthM,
      surface,
      offsetX,
      offsetZ,
      ilsFreq: `${(ilsBase + idx * 0.2).toFixed(2)}`,
      note2026: `AIRAC 2026 ${rr.surface.toUpperCase()}`,
    });
  });

  // Fallback only if OurAirports CSV was unreachable offline
  if (runways.length === 0) {
    const hdg = ((Math.abs(hash) % 18) * 10 + 10) % 180 || 90;
    const rwyNum = String(Math.round(hdg / 10) || 36).padStart(2, '0');
    const oppHdg = (hdg + 180) % 360;
    const oppNum = String(Math.round(oppHdg / 10) || 36).padStart(2, '0');
    const isLarge = raw.type === 'large_airport';
    runways.push({
      id: rwyNum,
      reciprocalId: oppNum,
      headingDeg: hdg,
      lengthM: isLarge ? 3500 : 2500,
      widthM: 45,
      surface: 'ASPHALT',
      offsetX: 0,
      offsetZ: 0,
      ilsFreq: `${ilsBase.toFixed(2)}`,
      note2026: 'AIRAC 2026',
    });
  }

  return {
    icao: raw.icao,
    iata: raw.iata,
    name: raw.name,
    city: raw.city,
    country: raw.country,
    region,
    lat: raw.lat,
    lon: raw.lon,
    elevationFt: raw.elevationFt,
    towerFreq: `${twrBase.toFixed(2)}0`,
    groundFreq: `${gndBase.toFixed(2)}0`,
    atisFreq: `${atisBase.toFixed(2)}0`,
    terminalShape,
    coastalOcean:
      raw.elevationFt <= 38
        ? { offsetX: sideSign * 2800, offsetZ: sideSign * 1400, radiusM: 5200 }
        : undefined,
    runways,
  };
}

const GPWS_PHRASE_MAP: Record<string, string> = {
  PULL_UP: 'Pull up! Pull up!',
  TERRAIN: 'Terrain! Terrain! Pull up!',
  SINK_RATE: 'Sink rate! Sink rate!',
  DONT_SINK: 'Dont sink! Dont sink!',
  TOO_LOW_GEAR: 'Too low, gear!',
  TOO_LOW_FLAPS: 'Too low, flaps!',
  BANK_ANGLE: 'Bank angle! Bank angle!',
  RETARD: 'Retard! Retard!',
  MINIMUMS: 'Minimums!',
  ALT_2500: 'Twenty five hundred',
  ALT_1000: 'One thousand',
  ALT_500: 'Five hundred',
  ALT_400: 'Four hundred',
  ALT_300: 'Three hundred',
  ALT_200: 'Two hundred',
  ALT_100: 'One hundred',
  ALT_50: 'Fifty',
  ALT_40: 'Forty',
  ALT_30: 'Thirty',
  ALT_20: 'Twenty',
  ALT_10: 'Ten',
};

const gpwsAudioCache = new Map<string, { contentType: string; data: Buffer }>();

function buildMetar(
  icao: string,
  windDir: number,
  windKt: number,
  tempC: number,
  dewC: number,
  qnh: number,
  visM: number,
  cloudPct: number,
  precipMm: number,
): string {
  const now = new Date();
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const wDir = String(Math.round(windDir / 10) * 10 || 360).padStart(3, '0');
  const wSpd = String(Math.round(windKt)).padStart(2, '0');
  const vis = visM >= 9999 ? '9999' : String(Math.round(visM)).padStart(4, '0');
  const sky =
    cloudPct < 15 ? 'CAVOK' : cloudPct < 40 ? 'FEW025' : cloudPct < 75 ? 'SCT020' : 'OVC012';
  const wx = precipMm > 4 ? 'TSRA ' : precipMm > 0.2 ? 'RA ' : '';
  const fmtTemp = (t: number) => (t < 0 ? `M${String(Math.abs(Math.round(t))).padStart(2, '0')}` : String(Math.round(t)).padStart(2, '0'));
  return `${icao} ${dd}${hh}${mm}Z ${wDir}${wSpd}KT ${vis} ${wx}${sky} ${fmtTemp(tempC)}/${fmtTemp(dewC)} Q${Math.round(qnh)} NOSIG`;
}

// Weather & Live Earth Cloud Maps caches
const weatherCache = new Map<string, { expiresMs: number; payload: unknown }>();
const liveCloudGridCache = new Map<string, { expiresMs: number; payload: unknown }>();
const cloudTileCache = new Map<string, { expiresMs: number; contentType: string; data: Buffer }>();
let rainViewerMetaCache: { expiresMs: number; host: string; irPath: string | null; radarPath: string | null } | null = null;
// Satellite tile cache (in-memory LRU cap 240 tiles)
const tileCache = new Map<string, { contentType: string; data: Buffer }>();

// 1x1 transparent PNG fallback for clear sky cloud tiles
const TRANSPARENT_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function getLiveRainViewerPaths(): Promise<{ host: string; irPath: string | null; radarPath: string | null }> {
  const now = Date.now();
  if (rainViewerMetaCache && rainViewerMetaCache.expiresMs > now) {
    return rainViewerMetaCache;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        host?: string;
        satellite?: { infrared?: { path?: string }[] };
        radar?: { past?: { path?: string }[] };
      };
      const host = json.host || 'https://tilecache.rainviewer.com';
      const irArr = json.satellite?.infrared ?? [];
      const radArr = json.radar?.past ?? [];
      const irPath = irArr.length > 0 ? irArr[irArr.length - 1].path ?? null : null;
      const radarPath = radArr.length > 0 ? radArr[radArr.length - 1].path ?? null : null;
      rainViewerMetaCache = { expiresMs: now + 3 * 60 * 1000, host, irPath, radarPath };
      return rainViewerMetaCache;
    }
  } catch {
    // ignore transient upstream failure
  }
  return { host: 'https://tilecache.rainviewer.com', irPath: null, radarPath: null };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // 1. Live Online Weather API backed by Open-Meteo (real-time cloud layers, rain, showers, WMO weather codes)
  app.get('/api/weather', async (req, res) => {
    const lat = Number(req.query.lat ?? 21.2212);
    const lon = Number(req.query.lon ?? 105.8072);
    const icao = String(req.query.icao ?? 'VVNB').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Invalid coordinates' });
      return;
    }

    const cacheKey = `${icao}:${lat.toFixed(2)}:${lon.toFixed(2)}`;
    const cached = weatherCache.get(cacheKey);
    if (cached && cached.expiresMs > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,dew_point_2m,pressure_msl,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_direction_10m,precipitation,rain,showers,weather_code,visibility&wind_speed_unit=kn`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const apiRes = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (!apiRes.ok) throw new Error(`Weather upstream ${apiRes.status}`);
      const json = (await apiRes.json()) as {
        current?: {
          temperature_2m?: number;
          dew_point_2m?: number;
          pressure_msl?: number;
          cloud_cover?: number;
          cloud_cover_low?: number;
          cloud_cover_mid?: number;
          cloud_cover_high?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          precipitation?: number;
          rain?: number;
          showers?: number;
          weather_code?: number;
          visibility?: number;
        };
      };

      const cur = json.current ?? {};
      const windDirDeg = cur.wind_direction_10m ?? 110;
      const windSpeedKt = cur.wind_speed_10m ?? 8;
      const tempC = cur.temperature_2m ?? 24;
      const dewpointC = cur.dew_point_2m ?? Math.round(tempC - 5);
      const qnhHpa = cur.pressure_msl ?? 1013;
      const cloudCoverPct = cur.cloud_cover ?? 25;
      const cloudCoverLowPct = cur.cloud_cover_low ?? Math.round(cloudCoverPct * 0.5);
      const cloudCoverMidPct = cur.cloud_cover_mid ?? Math.round(cloudCoverPct * 0.35);
      const cloudCoverHighPct = cur.cloud_cover_high ?? Math.round(cloudCoverPct * 0.25);
      const rainMm = (cur.rain ?? 0) + (cur.showers ?? 0);
      const precipMm = Math.max(cur.precipitation ?? 0, rainMm);
      const weatherCode = cur.weather_code ?? 0;
      const visibilityM = Math.min(10000, cur.visibility ?? 10000);

      const isStormCode = weatherCode >= 95 || precipMm > 4;
      const isRainCode =
        !isStormCode &&
        (precipMm > 0.1 ||
          rainMm > 0.05 ||
          (weatherCode >= 51 && weatherCode <= 67) ||
          (weatherCode >= 80 && weatherCode <= 82));

      const condition = isStormCode
        ? 'STORM'
        : isRainCode
          ? 'RAIN'
          : cloudCoverPct > 75
            ? 'OVERCAST'
            : cloudCoverPct > 40
              ? 'SCATTERED'
              : cloudCoverPct > 15
                ? 'FEW'
                : 'CLEAR';

      const payload = {
        windDirDeg,
        windSpeedKt,
        tempC,
        dewpointC,
        qnhHpa,
        visibilityM,
        cloudCoverPct,
        cloudCoverLowPct,
        cloudCoverMidPct,
        cloudCoverHighPct,
        precipMm,
        rainMm,
        weatherCode,
        condition,
        metar: buildMetar(icao, windDirDeg, windSpeedKt, tempC, dewpointC, qnhHpa, visibilityM, cloudCoverPct, precipMm),
        source: 'open-meteo',
      };

      weatherCache.set(cacheKey, { expiresMs: Date.now() + 3 * 60 * 1000, payload });
      res.json(payload);
    } catch {
      const fallback = {
        windDirDeg: 110,
        windSpeedKt: 9,
        tempC: 24,
        dewpointC: 18,
        qnhHpa: 1013,
        visibilityM: 10000,
        cloudCoverPct: 30,
        cloudCoverLowPct: 20,
        cloudCoverMidPct: 12,
        cloudCoverHighPct: 10,
        precipMm: 0,
        rainMm: 0,
        weatherCode: 1,
        condition: 'FEW',
        metar: buildMetar(icao, 110, 9, 24, 18, 1013, 10000, 30, 0),
        source: 'fallback',
      };
      res.json(fallback);
    }
  });

  // 1b. Live Earth Cloud Map Regional 5x5 Grid (real Open-Meteo multi-point cloud cover & precipitation around aircraft)
  app.get('/api/clouds/live', async (req, res) => {
    const lat = Number(req.query.lat ?? 21.2212);
    const lon = Number(req.query.lon ?? 105.8072);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Invalid coordinates' });
      return;
    }

    const cacheKey = `${lat.toFixed(1)}:${lon.toFixed(1)}`;
    const cached = liveCloudGridCache.get(cacheKey);
    if (cached && cached.expiresMs > Date.now()) {
      res.json(cached.payload);
      return;
    }

    // Build 5x5 live Earth geographic cloud map grid (~35 km spacing -> ~140 km x 140 km around aircraft)
    const stepDeg = 0.32;
    const coords: { lat: number; lon: number }[] = [];
    for (let gy = -2; gy <= 2; gy++) {
      for (let gx = -2; gx <= 2; gx++) {
        coords.push({
          lat: Math.max(-85, Math.min(85, lat + gy * stepDeg)),
          lon: ((lon + gx * stepDeg + 540) % 360) - 180,
        });
      }
    }

    try {
      const lats = coords.map((c) => c.lat.toFixed(3)).join(',');
      const lons = coords.map((c) => c.lon.toFixed(3)).join(',');
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,rain`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const apiRes = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!apiRes.ok) throw new Error(`Cloud grid upstream ${apiRes.status}`);

      const raw = (await apiRes.json()) as
        | { current?: Record<string, number> }[]
        | { current?: Record<string, number> };
      const arr = Array.isArray(raw) ? raw : [raw];
      const cells = coords.map((c, i) => {
        const cur = arr[i]?.current ?? {};
        return {
          lat: c.lat,
          lon: c.lon,
          totalPct: Number(cur.cloud_cover) || 0,
          lowPct: Number(cur.cloud_cover_low) || 0,
          midPct: Number(cur.cloud_cover_mid) || 0,
          highPct: Number(cur.cloud_cover_high) || 0,
          rainMm: Math.max(Number(cur.precipitation) || 0, Number(cur.rain) || 0),
        };
      });

      const payload = {
        centerLat: lat,
        centerLon: lon,
        stepDeg,
        updatedAtMs: Date.now(),
        source: 'earth-live-cloud-map',
        cells,
      };
      liveCloudGridCache.set(cacheKey, { expiresMs: Date.now() + 2 * 60 * 1000, payload });
      res.json(payload);
    } catch {
      const cells = coords.map((c) => ({
        lat: c.lat,
        lon: c.lon,
        totalPct: 25,
        lowPct: 18,
        midPct: 10,
        highPct: 12,
        rainMm: 0,
      }));
      res.json({
        centerLat: lat,
        centerLon: lon,
        stepDeg,
        updatedAtMs: Date.now(),
        source: 'fallback',
        cells,
      });
    }
  });

  // 1c. Live Global Earth Satellite IR Cloud & Precipitation Radar Tile Proxy (RainViewer live Earth cloud map)
  app.get('/api/clouds/tile/:z/:x/:y', async (req, res) => {
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    const layer = req.query.layer === 'radar' ? 'radar' : 'satellite';
    if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 10) {
      res.setHeader('Content-Type', 'image/png');
      res.send(TRANSPARENT_PNG_1X1);
      return;
    }

    const cacheKey = `${layer}:${z}/${x}/${y}`;
    const cached = cloudTileCache.get(cacheKey);
    if (cached && cached.expiresMs > Date.now()) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=180');
      res.send(cached.data);
      return;
    }

    try {
      const meta = await getLiveRainViewerPaths();
      const pathPart = layer === 'radar' ? meta.radarPath : meta.irPath;
      if (!pathPart) {
        res.setHeader('Content-Type', 'image/png');
        res.send(TRANSPARENT_PNG_1X1);
        return;
      }
      const colorScheme = layer === 'radar' ? '2/1_1.png' : '0/0_0.png';
      const tileUrl = `${meta.host}${pathPart}/256/${z}/${x}/${y}/${colorScheme}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const upstream = await fetch(tileUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!upstream.ok) {
        res.setHeader('Content-Type', 'image/png');
        res.send(TRANSPARENT_PNG_1X1);
        return;
      }
      const data = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (cloudTileCache.size > 180) {
        const firstKey = cloudTileCache.keys().next().value;
        if (firstKey) cloudTileCache.delete(firstKey);
      }
      cloudTileCache.set(cacheKey, { expiresMs: Date.now() + 3 * 60 * 1000, contentType, data });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=180');
      res.send(data);
    } catch {
      res.setHeader('Content-Type', 'image/png');
      res.send(TRANSPARENT_PNG_1X1);
    }
  });

  // 2. SharpMap API / BruTile GlobalSphericalMercator (EPSG:3857) Satellite Tile Proxy
  app.get('/api/tiles/:z/:y/:x', async (req, res) => {
    const z = Number(req.params.z);
    const y = Number(req.params.y);
    const x = Number(req.params.x);
    if (!Number.isInteger(z) || !Number.isInteger(y) || !Number.isInteger(x) || z < 0 || z > 18) {
      res.status(400).end();
      return;
    }

    const key = `${z}/${y}/${x}`;
    const cached = tileCache.get(key);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Scenery-Provider', 'sharpmap-brutile-cache');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.data);
      return;
    }

    try {
      let tileRes: Response | null = null;
      let providerHeader = 'sharpmap-brutile-epsg3857';

      // Primary source: SharpMap API (WMS GetMap EPSG:3857 or SharpMap BruTile XYZ endpoint)
      if (SHARPMAP_API_URL) {
        const sharpUrl = buildSharpMapTileUrl(SHARPMAP_API_URL, z, x, y, SHARPMAP_API_KEY);
        const smController = new AbortController();
        const smTimeout = setTimeout(() => smController.abort(), 5000);
        try {
          const candidate = await fetch(sharpUrl, {
            signal: smController.signal,
            headers: {
              'User-Agent': 'AeroGlobalFlightSim-SharpMap/2026',
              ...(SHARPMAP_API_KEY ? { 'X-API-Key': SHARPMAP_API_KEY } : {}),
            },
          });
          if (candidate.ok) {
            tileRes = candidate;
            providerHeader = 'sharpmap-api-direct';
          }
        } catch {
          // Fall through cleanly to BruTile satellite layer
        } finally {
          clearTimeout(smTimeout);
        }
      }

      // Secondary source: optional Google Earth Engine tile stream
      if (!tileRes && EARTH_ENGINE_TILE_URL && EARTH_ENGINE_TILE_URL.startsWith(EARTH_ENGINE_BASE_URL)) {
        const eeUrl = EARTH_ENGINE_TILE_URL
          .replace('{z}', String(z))
          .replace('{x}', String(x))
          .replace('{y}', String(y));
        const eeController = new AbortController();
        const eeTimeout = setTimeout(() => eeController.abort(), 5000);
        const eeHeaders: Record<string, string> = { 'User-Agent': 'AeroGlobalFlightSim/2026' };
        if (EARTH_ENGINE_ACCESS_TOKEN) {
          eeHeaders.Authorization = `Bearer ${EARTH_ENGINE_ACCESS_TOKEN}`;
        }
        try {
          const candidate = await fetch(eeUrl, { signal: eeController.signal, headers: eeHeaders });
          if (candidate.ok) {
            tileRes = candidate;
            providerHeader = 'google-earth-engine';
          }
        } catch {
          // Fall through cleanly to SharpMap BruTile fallback
        } finally {
          clearTimeout(eeTimeout);
        }
      }

      // Standard SharpMap / BruTile GlobalSphericalMercator (EPSG:3857) satellite tile source
      if (!tileRes) {
        const upstream = buildBruTileSatelliteFallbackUrl(z, x, y);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        tileRes = await fetch(upstream, {
          signal: controller.signal,
          headers: { 'User-Agent': 'AeroGlobalFlightSim-SharpMap/2026' },
        });
        clearTimeout(timeout);
      }

      if (!tileRes.ok) {
        res.status(204).end();
        return;
      }

      const contentType = tileRes.headers.get('content-type') || 'image/jpeg';
      const data = Buffer.from(await tileRes.arrayBuffer());

      if (tileCache.size >= 240) {
        const firstKey = tileCache.keys().next().value;
        if (firstKey) tileCache.delete(firstKey);
      }
      tileCache.set(key, { contentType, data });

      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Scenery-Provider', providerHeader);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(data);
    } catch {
      res.status(204).end();
    }
  });

  // 2a. SharpMap WMS GetMap-compatible endpoint (accepts z/x/y or EPSG:3857 BBOX)
  app.get('/api/sharpmap/wms', (req, res) => {
    const z = Math.max(0, Math.min(18, Number(req.query.z ?? 11)));
    const x = Math.max(0, Number(req.query.x ?? 0));
    const y = Math.max(0, Number(req.query.y ?? 0));
    const bbox = tileToEpsg3857Bbox(z, x, y);
    res.json({
      service: 'SharpMap-WMS-BruTile',
      crs: 'EPSG:3857',
      tile: { z, x, y },
      bbox,
      tileEndpoint: `/api/tiles/${z}/${y}/${x}`,
      directSharpMapConfigured: Boolean(SHARPMAP_API_URL),
    });
  });

  app.get('/api/scenery-info', (_req, res) => {
    res.json({
      provider: 'SharpMap API',
      sharpMapDirectActive: Boolean(SHARPMAP_API_URL),
      crs: 'EPSG:3857 (GlobalSphericalMercator)',
      wmsEndpoint: '/api/sharpmap/wms',
      tileEndpoint: '/api/tiles/{z}/{y}/{x}',
      providerLabel: SHARPMAP_API_URL
        ? 'SharpMap API (Direct WMS/BruTile Stream)'
        : 'SharpMap API (BruTile EPSG:3857 Satellite)',
      elevationModel: '3D SRTM Topographic Relief',
    });
  });

  // 2b. Worldwide Global Airport Search API (36 Curated Hubs + 4,500+ OurAirports Large/Medium Global Airports)
  app.get('/api/airports', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const limit = Math.max(5, Math.min(40, Number(req.query.limit) || 20));
    const curatedMatches = searchAirportsLocal(q, limit);

    if (!q || q.length < 2) {
      res.json({
        airports: curatedMatches,
        totalWorldwideCount: worldwideAirportsIndex?.length || AIRPORTS.length,
        source: worldwideAirportsIndex && worldwideAirportsIndex.length > 0 ? 'curated+ourairports' : 'curated',
      });
      return;
    }

    const index = await loadWorldwideAirportsIndex();
    const seen = new Set(curatedMatches.map((a) => a.icao));
    const needle = q.toLowerCase();
    const combined: AirportSpec[] = [...curatedMatches];

    if (index.length > 0 && combined.length < limit) {
      // Exact ICAO / IATA matches first
      for (const raw of index) {
        if (seen.has(raw.icao)) continue;
        if (raw.icao.toLowerCase() === needle || raw.iata.toLowerCase() === needle) {
          seen.add(raw.icao);
          combined.push(synthesizeAirportSpec(raw));
          if (combined.length >= limit) break;
        }
      }
      // Partial name / city / ICAO matches
      if (combined.length < limit) {
        for (const raw of index) {
          if (seen.has(raw.icao)) continue;
          if (
            raw.icao.toLowerCase().includes(needle) ||
            raw.iata.toLowerCase().includes(needle) ||
            raw.city.toLowerCase().includes(needle) ||
            raw.name.toLowerCase().includes(needle)
          ) {
            seen.add(raw.icao);
            combined.push(synthesizeAirportSpec(raw));
            if (combined.length >= limit) break;
          }
        }
      }
    }

    res.json({
      airports: combined,
      totalWorldwideCount: index.length > 0 ? index.length : AIRPORTS.length,
      source: index.length > 0 ? 'curated+ourairports' : 'curated',
    });
  });

  // 2b-ii. Compact Worldwide Airport Coordinates Endpoint for the Global Satellite Map
  // Returns ALL curated hubs + all worldwide OurAirports large/medium airports [icao, name, lat, lon, isLarge]
  app.get('/api/airports-map', async (_req, res) => {
    const index = await loadWorldwideAirportsIndex();
    const seen = new Set<string>();
    const items: [string, string, number, number, number][] = [];

    for (const ap of AIRPORTS) {
      seen.add(ap.icao);
      items.push([ap.icao, ap.name, Number(ap.lat.toFixed(4)), Number(ap.lon.toFixed(4)), 2]);
    }
    for (const raw of index) {
      if (seen.has(raw.icao)) continue;
      seen.add(raw.icao);
      items.push([
        raw.icao,
        raw.name,
        Number(raw.lat.toFixed(4)),
        Number(raw.lon.toFixed(4)),
        raw.type === 'large_airport' ? 1 : 0,
      ]);
    }

    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({ count: items.length, items });
  });

  // 2c. Internet-Fetched GPWS Aviation Voice Audio Proxy (cached in-memory, zero CORS errors)
  app.get('/api/gpws-audio/:code', async (req, res) => {
    const code = String(req.params.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '')
      .slice(0, 24);
    const phrase = GPWS_PHRASE_MAP[code];
    if (!phrase) {
      res.status(204).end();
      return;
    }

    const cached = gpwsAudioCache.get(code);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.data);
      return;
    }

    try {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(phrase)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const upstreamRes = await fetch(ttsUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
      });
      clearTimeout(timeout);

      if (!upstreamRes.ok) {
        res.status(204).end();
        return;
      }

      const contentType = upstreamRes.headers.get('content-type') || 'audio/mpeg';
      const data = Buffer.from(await upstreamRes.arrayBuffer());
      if (data.length < 128) {
        res.status(204).end();
        return;
      }

      gpwsAudioCache.set(code, { contentType, data });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(data);
    } catch {
      // Graceful no-content fallback so client falls back to Web Speech API with zero console errors
      res.status(204).end();
    }
  });

  // 3. One-Click Render.com & GitHub Deployable ZIP Export
  app.get('/api/export-zip', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="aeroglobal-flight-sim-render.zip"');

    const archive = createZipArchive();
    archive.on('error', (err: Error) => {
      console.error('ZIP export error:', err);
      if (!res.headersSent) res.status(500).json({ error: 'ZIP export failed' });
    });

    archive.pipe(res);

    const includeFiles = [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'server.ts',
      'render.yaml',
      'README.md',
      '.env.example',
      '.gitignore',
      'metadata.json',
    ];

    for (const file of includeFiles) {
      const fullPath = path.join(__dirname, file);
      if (fs.existsSync(fullPath)) {
        archive.file(fullPath, { name: file });
      }
    }

    const srcDir = path.join(__dirname, 'src');
    if (fs.existsSync(srcDir)) {
      archive.directory(srcDir, 'src');
    }

    const publicDir = path.join(__dirname, 'public');
    if (fs.existsSync(publicDir)) {
      archive.directory(publicDir, 'public');
    }

    void archive.finalize();
  });

  // Serve public/ folder explicitly (for custom GLB aircraft models in public/models/aircraft/)
  app.use(express.static(path.join(__dirname, 'public')));

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // 4. Authoritative Real-Time Global Multiplayer WebSocket Server (with Dual-Aircraft Mid-Air Collision Sync!)
  const wss = new WebSocketServer({ server, path: '/ws' });
  const players = new Map<string, PlayerRecord>();
  const sockets = new Map<string, WebSocket>();
  const collisionCooldowns = new Map<string, number>();
  const waterDistressPings = new Map<string, WaterDistressPing>();
  let nextClientNum = 1;

  const broadcastDistressList = () => {
    if (sockets.size === 0) return;
    const payload = JSON.stringify({
      type: 'world:distress_list',
      pings: Array.from(waterDistressPings.values()),
    });
    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  };

  const applyRescueResolution = (res: WaterRescueResolution) => {
    const pilotId = res.ping.pilotId;
    const resolvedAtMs = res.ping.resolvedAtMs ?? Date.now();
    waterDistressPings.delete(pilotId);

    const victim = players.get(pilotId);
    if (victim) {
      victim.waterDitched = false;
      if (res.outcome === 'RESCUED') {
        victim.crashed = false;
        victim.crashedLocked = false;
        victim.crashReason = null;
        victim.hullIntegrityPct = 100;
      } else {
        victim.crashed = true;
        victim.crashedLocked = true;
        victim.hullIntegrityPct = 0;
        victim.crashReason = `WATER CRASH (${Math.round(res.ping.waterDepthM)}m depth · 5:00 SAR window expired)`;
      }
    }

    const resMsg = JSON.stringify({ type: 'world:rescue_result', resolution: res });
    const atcMsg = JSON.stringify({
      type: 'atc:broadcast',
      message: {
        id: `sar-res-${pilotId}-${resolvedAtMs}`,
        timestamp: new Date(resolvedAtMs).toISOString().slice(11, 19) + 'Z',
        sender: 'SAR RESCUE',
        frequency: '121.500',
        text: res.broadcastText,
        role: 'ATC',
      },
    });
    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(resMsg);
        sock.send(atcMsg);
      }
    }
    broadcastDistressList();
    broadcastWorldState();
  };

  const broadcastWorldState = () => {
    if (sockets.size === 0) return;
    const nowMs = Date.now();
    const passengerCounts = new Map<string, number>();
    for (const [pid, p] of players.entries()) {
      if (nowMs - p.lastSeenMs > 15000) {
        players.delete(pid);
        continue;
      }
      if (p.boardedHostId && players.has(p.boardedHostId)) {
        passengerCounts.set(p.boardedHostId, (passengerCounts.get(p.boardedHostId) ?? 0) + 1);
      }
    }

    const mpContacts = [];
    for (const p of players.values()) {
      mpContacts.push({
        ...p,
        isMultiplayer: true,
        passengersCount: passengerCounts.get(p.id) ?? 0,
      });
    }

    const payload = JSON.stringify({
      type: 'world:state',
      onlineCount: Math.max(1, sockets.size),
      contacts: mpContacts,
    });

    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  };

  const applyAndBroadcastCollision = (ev: ServerCollisionEvent) => {
    const recA = players.get(ev.pilotA.id);
    const recB = players.get(ev.pilotB.id);
    if (recA) {
      recA.hullIntegrityPct = ev.pilotA.newHullIntegrityPct;
      if (ev.pilotA.fatal) {
        recA.crashed = true;
        recA.crashedLocked = true;
        recA.crashReason = ev.pilotA.summary;
      }
    }
    if (recB) {
      recB.hullIntegrityPct = ev.pilotB.newHullIntegrityPct;
      if (ev.pilotB.fatal) {
        recB.crashed = true;
        recB.crashedLocked = true;
        recB.crashReason = ev.pilotB.summary;
      }
    }

    const colMsg = JSON.stringify({ type: 'world:collision', collision: ev });
    const atcMsg = JSON.stringify({
      type: 'atc:broadcast',
      message: {
        id: ev.eventId,
        timestamp: new Date(ev.timestampMs).toISOString().slice(11, 19) + 'Z',
        sender: 'GLOBAL ATC',
        frequency: '121.500',
        text: ev.broadcastText,
        role: 'ATC',
      },
    });

    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(colMsg);
        sock.send(atcMsg);
      }
    }
    // Immediately push updated crashed state across the entire server so all clients sync without waiting!
    broadcastWorldState();
  };

  const checkAllServerCollisions = () => {
    if (players.size < 2) return;
    const nowMs = Date.now();
    const events = detectServerMidAirCollisions(Array.from(players.values()), collisionCooldowns, nowMs, 3500);
    for (const ev of events) {
      applyAndBroadcastCollision(ev);
    }
  };

  const persistedWreckageSites: Array<Record<string, unknown>> = [];
  const broadcastWreckageList = () => {
    const packet = JSON.stringify({
      type: 'world:wreckage_list',
      sites: persistedWreckageSites,
    });
    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(packet);
      }
    }
  };

  wss.on('connection', (ws) => {
    const id = `pilot-${Date.now().toString(36)}-${nextClientNum++}`;
    sockets.set(id, ws);

    ws.send(JSON.stringify({ type: 'welcome', selfId: id }));
    if (waterDistressPings.size > 0) {
      ws.send(JSON.stringify({ type: 'world:distress_list', pings: Array.from(waterDistressPings.values()) }));
    }
    if (persistedWreckageSites.length > 0) {
      ws.send(JSON.stringify({ type: 'world:wreckage_list', sites: persistedWreckageSites }));
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          hostId?: string | null;
          targetId?: string;
          targetPilotId?: string;
          fatal?: boolean;
          site?: Record<string, unknown>;
          ditch?: {
            callsign?: string;
            aircraftId?: string;
            lat?: number;
            lon?: number;
            waterDepthM?: number;
            seaZone?: string;
          };
          payload?: Omit<PlayerRecord, 'id' | 'lastSeenMs' | 'boardedHostId' | 'crashedLocked' | 'crashReason' | 'hullIntegrityPct'> & {
            boardedHostId?: string | null;
            hullIntegrityPct?: number;
          };
          message?: {
            id?: string;
            timestamp?: string;
            sender?: string;
            frequency?: string;
            text?: string;
          };
        };

        if (msg.type === 'pilot:update' && msg.payload) {
          const p = msg.payload;
          if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return;
          const prev = players.get(id);
          // Once server destroys an aircraft in an online mid-air collision, keep it crashed until explicit pilot:respawn!
          const crashedLocked = prev?.crashedLocked ?? false;
          const isCrashed = crashedLocked || Boolean(p.crashed);
          players.set(id, {
            id,
            callsign: String(p.callsign || 'PILOT').slice(0, 12),
            aircraftId: String(p.aircraftId || 'a320').slice(0, 12),
            airportIcao: String(p.airportIcao || 'VVNB').slice(0, 6),
            lat: p.lat,
            lon: p.lon,
            altFt: Number(p.altFt) || 0,
            headingDeg: Number(p.headingDeg) || 0,
            pitchDeg: Number(p.pitchDeg) || 0,
            rollDeg: Number(p.rollDeg) || 0,
            qx: Number.isFinite(p.qx) ? Number(p.qx) : undefined,
            qy: Number.isFinite(p.qy) ? Number(p.qy) : undefined,
            qz: Number.isFinite(p.qz) ? Number(p.qz) : undefined,
            qw: Number.isFinite(p.qw) ? Number(p.qw) : undefined,
            speedKt: Number(p.speedKt) || 0,
            vsFpm: Number(p.vsFpm) || 0,
            gearDown: Boolean(p.gearDown),
            flaps: Number(p.flaps) || 0,
            throttle: Number(p.throttle) || 0,
            mach: Number(p.mach) || 0,
            hullIntegrityPct: isCrashed ? 0 : Math.min(prev?.hullIntegrityPct ?? 100, Number(p.hullIntegrityPct ?? 100)),
            crashed: isCrashed,
            crashedLocked,
            waterDitched: prev?.waterDitched ?? false,
            crashReason: prev?.crashReason ?? null,
            boardedHostId:
              p.boardedHostId !== undefined ? (p.boardedHostId ? String(p.boardedHostId) : null) : (prev?.boardedHostId ?? null),
            lastSeenMs: Date.now(),
          });
          // Immediate server-side collision scan on every incoming telemetry update!
          if (!isCrashed && !(prev?.waterDitched)) {
            checkAllServerCollisions();
          }
        } else if (msg.type === 'pilot:water_ditch' && msg.ditch) {
          const d = msg.ditch;
          const nowMs = Date.now();
          const prev = players.get(id);
          const lat = Number(d.lat ?? prev?.lat);
          const lon = Number(d.lon ?? prev?.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
          const depthM = Math.max(4, Math.round(Number(d.waterDepthM) || 28));
          const seaZone = String(d.seaZone || 'Open Sea').slice(0, 48);
          const callsign = String(d.callsign || prev?.callsign || 'PILOT').slice(0, 12);
          const aircraftId = String(d.aircraftId || prev?.aircraftId || 'a320').slice(0, 12);

          if (prev) {
            prev.waterDitched = true;
            prev.crashed = false;
            prev.crashedLocked = false;
            prev.lat = lat;
            prev.lon = lon;
            prev.altFt = 0;
            prev.speedKt = 0;
            prev.lastSeenMs = nowMs;
          }

          const ping: WaterDistressPing = {
            pilotId: id,
            callsign,
            aircraftId,
            lat,
            lon,
            waterDepthM: depthM,
            seaZoneName: seaZone,
            startedAtMs: nowMs,
            expiresAtMs: nowMs + WATER_RESCUE_WINDOW_MS,
            status: 'ACTIVE',
          };
          waterDistressPings.set(id, ping);

          const atcMsg = JSON.stringify({
            type: 'atc:broadcast',
            message: {
              id: `mayday-sar-${id}-${nowMs}`,
              timestamp: new Date(nowMs).toISOString().slice(11, 19) + 'Z',
              sender: 'MAYDAY SAR',
              frequency: '121.500',
              text: `MAYDAY ${callsign} ditched in ${seaZone} (Depth ${depthM}m) at ${lat.toFixed(3)}, ${lon.toFixed(3)} — 5:00 SAR rescue window active!`,
              role: 'ATC',
            },
          });
          for (const sock of sockets.values()) {
            if (sock.readyState === WebSocket.OPEN) {
              sock.send(atcMsg);
            }
          }
          broadcastDistressList();
          broadcastWorldState();
        } else if (msg.type === 'pilot:rescue' && msg.targetPilotId) {
          const rescuer = players.get(id);
          const targetPing = waterDistressPings.get(String(msg.targetPilotId));
          if (rescuer && targetPing) {
            const res = evaluateManualWaterRescue(targetPing, rescuer, Date.now());
            if (res) {
              applyRescueResolution(res);
            }
          }
        } else if (msg.type === 'pilot:respawn') {
          const prev = players.get(id);
          if (prev) {
            prev.crashed = false;
            prev.crashedLocked = false;
            prev.waterDitched = false;
            prev.crashReason = null;
            prev.hullIntegrityPct = 100;
            prev.lastSeenMs = Date.now();
          }
          if (waterDistressPings.delete(id)) {
            broadcastDistressList();
          }
          broadcastWorldState();
        } else if (msg.type === 'pilot:collision' && msg.targetId) {
          // Fast client-assisted collision report (prevents high-speed Mach 2+ tunneling between ticks):
          // Server validates both pilots exist, are active, and resolves authoritative dual destruction!
          const a = players.get(id);
          const b = players.get(String(msg.targetId));
          if (a && b && !a.crashed && !b.crashed) {
            const nowMs = Date.now();
            const key = collisionPairKey(a.id, b.id);
            const lastMs = collisionCooldowns.get(key) ?? 0;
            if (nowMs - lastMs >= 3000) {
              const ev = evaluateOnlinePairCollision(a, b, nowMs, Boolean(msg.fatal));
              if (ev) {
                collisionCooldowns.set(key, nowMs);
                applyAndBroadcastCollision(ev);
              }
            }
          }
        } else if (msg.type === 'pilot:board') {
          const prev = players.get(id);
          const targetHost = msg.hostId && msg.hostId !== id && players.has(msg.hostId) ? msg.hostId : null;
          if (prev) {
            prev.boardedHostId = targetHost;
            prev.lastSeenMs = Date.now();
          }
          ws.send(JSON.stringify({ type: 'board:status', hostId: targetHost }));
        } else if (msg.type === 'pilot:leave') {
          const prev = players.get(id);
          if (prev) {
            prev.boardedHostId = null;
            prev.lastSeenMs = Date.now();
          }
          ws.send(JSON.stringify({ type: 'board:status', hostId: null }));
        } else if (msg.type === 'pilot:wreckage' && msg.site && typeof msg.site === 'object') {
          const site = msg.site;
          const siteId = String(site.id || `wreck-${Date.now()}`).slice(0, 64);
          const lat = Number(site.lat);
          const lon = Number(site.lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const existingIdx = persistedWreckageSites.findIndex((s) => s.id === siteId);
            const cleanSite = {
              id: siteId,
              lat,
              lon,
              aircraftId: String(site.aircraftId || 'a320').slice(0, 16),
              aircraftName: String(site.aircraftName || 'Aircraft').slice(0, 48),
              cause: String(site.cause || 'Crash').slice(0, 120),
              timestamp: Number(site.timestamp) || Date.now(),
              melted: Boolean(site.melted),
              chunks: Array.isArray(site.chunks) ? site.chunks.slice(0, 26) : [],
            };
            if (existingIdx >= 0) persistedWreckageSites[existingIdx] = cleanSite;
            else persistedWreckageSites.unshift(cleanSite);
            if (persistedWreckageSites.length > 14) persistedWreckageSites.length = 14;
            broadcastWreckageList();
          }
        } else if (msg.type === 'atc:send' && msg.message && msg.message.text) {
          const broadcast = JSON.stringify({
            type: 'atc:broadcast',
            message: {
              id: msg.message.id || `mp-${Date.now()}`,
              timestamp: msg.message.timestamp || new Date().toISOString().slice(11, 19) + 'Z',
              sender: String(msg.message.sender || 'PILOT').slice(0, 16),
              frequency: String(msg.message.frequency || '122.800').slice(0, 10),
              text: String(msg.message.text).slice(0, 220),
              role: 'MULTIPLAYER',
            },
          });
          for (const [otherId, sock] of sockets.entries()) {
            if (otherId !== id && sock.readyState === WebSocket.OPEN) {
              sock.send(broadcast);
            }
          }
        }
      } catch {
        // Ignore invalid WS messages
      }
    });

    ws.on('close', () => {
      players.delete(id);
      sockets.delete(id);
      if (waterDistressPings.delete(id)) {
        broadcastDistressList();
      }
      for (const p of players.values()) {
        if (p.boardedHostId === id) {
          p.boardedHostId = null;
        }
      }
    });
  });

  // Authoritative 5 Hz world state tick + collision & SAR water rescue monitor — 100% REAL ONLINE PILOTS ONLY
  setInterval(() => {
    checkAllServerCollisions();
    if (waterDistressPings.size > 0) {
      const resolutions = evaluateServerWaterDistressPings(
        waterDistressPings,
        Array.from(players.values()),
        Date.now(),
      );
      for (const res of resolutions) {
        applyRescueResolution(res);
      }
    }
    broadcastWorldState();
  }, 200);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroGlobal 3D Flight Simulator running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
