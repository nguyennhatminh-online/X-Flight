import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { AIRPORTS } from './src/data/airports.ts';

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
const IS_PROD = process.env.NODE_ENV === 'production';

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
  crashed: boolean;
  lastSeenMs: number;
}

interface AiTrafficUnit {
  id: string;
  callsign: string;
  aircraftId: string;
  anchorLat: number;
  anchorLon: number;
  orbitRadiusDeg: number;
  angleRad: number;
  angularSpeedRadSec: number;
  altFt: number;
  speedKt: number;
}

// Seed live regional AI traffic around all 12 global airports so skies & TCAS are always active
const AI_CALLSIGNS: Record<string, { callsign: string; aircraft: string }[]> = {
  VVNB: [{ callsign: 'HVN214', aircraft: 'a321' }, { callsign: 'VJC128', aircraft: 'a320' }],
  VVTS: [{ callsign: 'HVN251', aircraft: 'b787' }, { callsign: 'BAV162', aircraft: 'a320' }],
  VVDN: [{ callsign: 'VJC642', aircraft: 'a321' }, { callsign: 'HVN178', aircraft: 'a320' }],
  VVVH: [{ callsign: 'HVN1264', aircraft: 'a320' }],
  VTBS: [{ callsign: 'THA640', aircraft: 'a350'.replace('a350', 'a330') }, { callsign: 'BKP112', aircraft: 'a320' }],
  VTBD: [{ callsign: 'AIQ308', aircraft: 'a320' }, { callsign: 'NOK415', aircraft: 'b737' }],
  RJTT: [{ callsign: 'ANA802', aircraft: 'b787' }, { callsign: 'JAL043', aircraft: 'b777' }],
  RJAA: [{ callsign: 'NCA108', aircraft: 'b747' }, { callsign: 'JAL751', aircraft: 'b767' }],
  EGLL: [{ callsign: 'BAW117', aircraft: 'a380' }, { callsign: 'BAW001', aircraft: 'concorde' }],
  EGKK: [{ callsign: 'EZY8412', aircraft: 'a320' }, { callsign: 'BAW2273', aircraft: 'b777' }],
  KSFO: [{ callsign: 'UAL875', aircraft: 'b777' }, { callsign: 'ASA312', aircraft: 'b737' }],
  KLAX: [{ callsign: 'AAL002', aircraft: 'a321' }, { callsign: 'DLH456', aircraft: 'a340' }],
};

const aiTraffic: AiTrafficUnit[] = [];
for (const ap of AIRPORTS) {
  const specs = AI_CALLSIGNS[ap.icao] ?? [{ callsign: `AIR${ap.iata}1`, aircraft: 'a320' }];
  specs.forEach((s, idx) => {
    aiTraffic.push({
      id: `ai-${ap.icao}-${idx}`,
      callsign: s.callsign,
      aircraftId: s.aircraft,
      anchorLat: ap.lat,
      anchorLon: ap.lon,
      orbitRadiusDeg: 0.032 + idx * 0.022,
      angleRad: idx * 2.4 + 0.5,
      angularSpeedRadSec: (idx % 2 === 0 ? 1 : -1) * 0.035,
      altFt: ap.elevationFt + 1800 + idx * 1400,
      speedKt: 215 + idx * 30,
    });
  });
}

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

// Weather cache (5 minutes per coordinate cell)
const weatherCache = new Map<string, { expiresMs: number; payload: unknown }>();
// Satellite tile cache (in-memory LRU cap 240 tiles)
const tileCache = new Map<string, { contentType: string; data: Buffer }>();

async function startServer() {
  const app = express();
  app.use(express.json());

  // 1. Live Online Weather API backed by Open-Meteo (free, no key required)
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
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,dew_point_2m,pressure_msl,cloud_cover,wind_speed_10m,wind_direction_10m,precipitation,visibility&wind_speed_unit=kn`;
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
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          precipitation?: number;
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
      const precipMm = cur.precipitation ?? 0;
      const visibilityM = Math.min(10000, cur.visibility ?? 10000);

      const condition =
        precipMm > 4
          ? 'STORM'
          : precipMm > 0.2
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
        precipMm,
        condition,
        metar: buildMetar(icao, windDirDeg, windSpeedKt, tempC, dewpointC, qnhHpa, visibilityM, cloudCoverPct, precipMm),
        source: 'open-meteo',
      };

      weatherCache.set(cacheKey, { expiresMs: Date.now() + 5 * 60 * 1000, payload });
      res.json(payload);
    } catch {
      // Clean deterministic fallback if offline
      const fallback = {
        windDirDeg: 110,
        windSpeedKt: 9,
        tempC: 24,
        dewpointC: 18,
        qnhHpa: 1013,
        visibilityM: 10000,
        cloudCoverPct: 30,
        precipMm: 0,
        condition: 'FEW',
        metar: buildMetar(icao, 110, 9, 24, 18, 1013, 10000, 30, 0),
        source: 'fallback',
      };
      res.json(fallback);
    }
  });

  // 2. Free 2D Satellite Imagery Proxy (Esri World Imagery — zero CORS errors in Three.js!)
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
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.data);
      return;
    }

    try {
      const upstream = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const tileRes = await fetch(upstream, {
        signal: controller.signal,
        headers: { 'User-Agent': 'AeroGlobalFlightSim/2026' },
      });
      clearTimeout(timeout);

      if (!tileRes.ok) {
        res.status(404).end();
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
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(data);
    } catch {
      res.status(502).end();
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
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // 4. Authoritative Real-Time Global Multiplayer WebSocket Server
  const wss = new WebSocketServer({ server, path: '/ws' });
  const players = new Map<string, PlayerRecord>();
  const sockets = new Map<string, WebSocket>();
  let nextClientNum = 1;

  wss.on('connection', (ws) => {
    const id = `pilot-${Date.now().toString(36)}-${nextClientNum++}`;
    sockets.set(id, ws);

    ws.send(JSON.stringify({ type: 'welcome', selfId: id }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          payload?: Omit<PlayerRecord, 'id' | 'lastSeenMs'>;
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
            speedKt: Number(p.speedKt) || 0,
            vsFpm: Number(p.vsFpm) || 0,
            gearDown: Boolean(p.gearDown),
            crashed: Boolean(p.crashed),
            lastSeenMs: Date.now(),
          });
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
    });
  });

  // Authoritative 5 Hz world state tick (updates AI traffic orbits & broadcasts multiplayer + AI traffic)
  let lastTickMs = Date.now();
  setInterval(() => {
    const nowMs = Date.now();
    const dtSec = Math.min(0.5, (nowMs - lastTickMs) / 1000);
    lastTickMs = nowMs;

    // Advance AI traffic along smooth regional circuits
    const aiContacts = aiTraffic.map((ai) => {
      ai.angleRad = (ai.angleRad + ai.angularSpeedRadSec * dtSec) % (Math.PI * 2);
      const lat = ai.anchorLat + Math.sin(ai.angleRad) * ai.orbitRadiusDeg;
      const lon = ai.anchorLon + Math.cos(ai.angleRad) * ai.orbitRadiusDeg;
      // Tangent heading along circular orbit
      const tangentRad = ai.angleRad + (ai.angularSpeedRadSec > 0 ? Math.PI / 2 : -Math.PI / 2);
      const headingDeg = (((90 - (tangentRad * 180) / Math.PI) % 360) + 360) % 360;
      return {
        id: ai.id,
        callsign: ai.callsign,
        aircraftId: ai.aircraftId,
        isMultiplayer: false,
        lat,
        lon,
        altFt: ai.altFt,
        headingDeg: Math.round(headingDeg),
        pitchDeg: 0,
        rollDeg: ai.angularSpeedRadSec > 0 ? -12 : 12,
        speedKt: ai.speedKt,
        vsFpm: 0,
        gearDown: false,
        crashed: false,
      };
    });

    // Prune stale players (> 15s inactive)
    const mpContacts = [];
    for (const [pid, p] of players.entries()) {
      if (nowMs - p.lastSeenMs > 15000) {
        players.delete(pid);
        continue;
      }
      mpContacts.push({
        ...p,
        isMultiplayer: true,
      });
    }

    if (sockets.size === 0) return;

    const payload = JSON.stringify({
      type: 'world:state',
      onlineCount: Math.max(1, sockets.size),
      contacts: [...mpContacts, ...aiContacts],
    });

    for (const sock of sockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }, 200);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroGlobal 3D Flight Simulator running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
