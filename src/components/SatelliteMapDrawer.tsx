import { useEffect, useRef, useState } from 'react';
import { Cloud, Crosshair, Globe, Landmark, Minus, Plane, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { AirportSpec, getAllKnownAirports, getAirportByIcao } from '../data/airports';
import {
  convertAltitudeValue,
  convertDistanceValue,
  convertSpeedValue,
  getUnitLabels,
  PersistedWreckageSite,
  UnitSystem,
} from '../sim/aircraftSystems';
import { ConflictZoneSpec, GLOBAL_CONFLICT_ZONES } from '../sim/conflictZones';
import { FlightState } from '../sim/flightPhysics';
import { GLOBAL_ICONIC_LANDMARKS, IconicLandmarkSpec } from '../sim/iconicLandmarks';
import { FlightPlan, haversineNm, localMetersToLatLon } from '../sim/navigation';
import { TrafficContact } from '../sim/tcas';
import { WaterDistressPing } from '../sim/waterRescue';
import { FlightTrailPoint } from './FlightCanvas';

interface SatelliteMapDrawerProps {
  open: boolean;
  onClose: () => void;
  state: FlightState;
  trail: FlightTrailPoint[];
  flightPlan: FlightPlan | null;
  trafficContacts: TrafficContact[];
  distressPings?: WaterDistressPing[];
  persistedWreckage?: PersistedWreckageSite[];
  unitSystem?: UnitSystem;
  onClearTrail: () => void;
  onSelectAirport?: (icao: string, dynamicAirport?: AirportSpec) => void;
}

/** Compact tuple returned by /api/airports-map: [icao, name, lat, lon, tier(2=curated,1=large,0=medium)] */
type GlobalAirportTuple = [string, string, number, number, number];

type SelectedMapPin =
  | { kind: 'airport'; icao: string; name: string; lat: number; lon: number; isCurated: boolean }
  | { kind: 'landmark'; landmark: IconicLandmarkSpec }
  | { kind: 'warzone'; zone: ConflictZoneSpec }
  | { kind: 'wreckage'; site: PersistedWreckageSite };

const TILE_SIZE = 256;
const KM_PER_NM = 1.852;

/** Convert geodetic lat/lon to global Web Mercator pixel space at zoom z */
function latLonToMercatorPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom) * TILE_SIZE;
  const x = ((lon + 180) / 360) * n;
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function SatelliteMapDrawer({
  open,
  onClose,
  state,
  trail,
  flightPlan,
  trafficContacts,
  distressPings = [],
  persistedWreckage = [],
  unitSystem = 'standard',
  onClearTrail,
  onSelectAirport,
}: SatelliteMapDrawerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tileCacheRef = useRef<Map<string, HTMLImageElement | 'error'>>(new Map());
  const [zoom, setZoom] = useState(11);
  const [followAircraft, setFollowAircraft] = useState(true);
  const [centerGeo, setCenterGeo] = useState<{ lat: number; lon: number }>({
    lat: state.lat,
    lon: state.lon,
  });
  const [tileTick, setTileTick] = useState(0);
  const [worldAirports, setWorldAirports] = useState<GlobalAirportTuple[]>([]);
  const [showAirports, setShowAirports] = useState(true);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showWarzones, setShowWarzones] = useState(true);
  const [showClouds, setShowClouds] = useState(true);
  const [selectedPin, setSelectedPin] = useState<SelectedMapPin | null>(null);
  const [loadingAirport, setLoadingAirport] = useState(false);
  const unitLabels = getUnitLabels(unitSystem);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  // Fetch ALL global airports once when map opens
  useEffect(() => {
    if (!open || worldAirports.length > 0) return;
    let cancelled = false;
    fetch('/api/airports-map')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.items)) {
          setWorldAirports(data.items as GlobalAirportTuple[]);
        }
      })
      .catch(() => {
        // Fallback smoothly to curated airports already in memory
      });
    return () => {
      cancelled = true;
    };
  }, [open, worldAirports.length]);

  const mapLat = followAircraft ? state.lat : centerGeo.lat;
  const mapLon = followAircraft ? state.lon : centerGeo.lon;

  let distToDestKm: number | null = null;
  if (flightPlan && flightPlan.waypoints.length > 0) {
    const dest = flightPlan.waypoints[flightPlan.waypoints.length - 1];
    distToDestKm = haversineNm(state.lat, state.lon, dest.lat, dest.lon) * KM_PER_NM;
  }

  // Render live 2D satellite map + ALL worldwide airports + ALL iconic landmarks + ALL active warzones + flight trace
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const centerPx = latLonToMercatorPx(mapLat, mapLon, zoom);
    const maxTileIdx = Math.pow(2, zoom);

    ctx.fillStyle = '#0c1a2e';
    ctx.fillRect(0, 0, w, h);

    // 1. Stream real 2D Satellite Tiles from /api/tiles/:z/:y/:x
    const startTileX = Math.floor((centerPx.x - w / 2) / TILE_SIZE);
    const endTileX = Math.floor((centerPx.x + w / 2) / TILE_SIZE);
    const startTileY = Math.floor((centerPx.y - h / 2) / TILE_SIZE);
    const endTileY = Math.floor((centerPx.y + h / 2) / TILE_SIZE);

    for (let ty = startTileY; ty <= endTileY; ty++) {
      if (ty < 0 || ty >= maxTileIdx) continue;
      for (let tx = startTileX; tx <= endTileX; tx++) {
        const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
        const key = `${zoom}/${ty}/${wrappedX}`;
        const drawX = Math.floor(tx * TILE_SIZE - centerPx.x + w / 2);
        const drawY = Math.floor(ty * TILE_SIZE - centerPx.y + h / 2);

        const cached = tileCacheRef.current.get(key);
        if (cached && cached !== 'error' && cached.complete && cached.naturalWidth > 0) {
          ctx.drawImage(cached, drawX, drawY, TILE_SIZE, TILE_SIZE);
        } else {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(drawX, drawY, TILE_SIZE, TILE_SIZE);

          if (!cached) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            tileCacheRef.current.set(key, img);
            img.onload = () => setTileTick((t) => (t + 1) % 10000);
            img.onerror = () => tileCacheRef.current.set(key, 'error');
            img.src = `/api/tiles/${zoom}/${ty}/${wrappedX}`;
          }
        }

        // 1B. Live Earth Satellite IR Cloud & Precipitation Radar Overlay (from RainViewer via /api/clouds/tile)
        if (showClouds) {
          const cloudZ = Math.min(7, zoom);
          const scalePow = Math.pow(2, zoom - cloudZ);
          const ctxIdx = Math.floor(wrappedX / scalePow);
          const ctyIdx = Math.floor(ty / scalePow);
          const subX = (wrappedX % scalePow) / scalePow;
          const subY = (ty % scalePow) / scalePow;
          const cloudKey = `cloud-sat/${cloudZ}/${ctyIdx}/${ctxIdx}`;
          const cloudImg = tileCacheRef.current.get(cloudKey);
          if (cloudImg && cloudImg !== 'error' && cloudImg.complete && cloudImg.naturalWidth > 0) {
            ctx.save();
            ctx.globalAlpha = 0.55;
            const sw = cloudImg.naturalWidth / scalePow;
            const sh = cloudImg.naturalHeight / scalePow;
            ctx.drawImage(cloudImg, subX * cloudImg.naturalWidth, subY * cloudImg.naturalHeight, sw, sh, drawX, drawY, TILE_SIZE, TILE_SIZE);
            ctx.restore();
          } else if (!cloudImg) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            tileCacheRef.current.set(cloudKey, img);
            img.onload = () => setTileTick((t) => (t + 1) % 10000);
            img.onerror = () => tileCacheRef.current.set(cloudKey, 'error');
            img.src = `/api/clouds/tile/${cloudZ}/${ctxIdx}/${ctyIdx}?layer=satellite`;
          }
        }
      }
    }

    ctx.fillStyle = 'rgba(6, 12, 22, 0.24)';
    ctx.fillRect(0, 0, w, h);

    const project = (lat: number, lon: number) => {
      const p = latLonToMercatorPx(lat, lon, zoom);
      return {
        x: p.x - centerPx.x + w / 2,
        y: p.y - centerPx.y + h / 2,
      };
    };

    // 2. Active Conflict & Air Defense Warzones (True Mercator Radius Rings!)
    if (showWarzones) {
      for (const zone of GLOBAL_CONFLICT_ZONES) {
        const center = project(zone.lat, zone.lon);
        const edgeGeo = localMetersToLatLon(zone.lat, zone.lon, zone.radiusNm * 1852, 0);
        const edge = project(edgeGeo.lat, edgeGeo.lon);
        const radiusPx = Math.max(8, Math.hypot(edge.x - center.x, edge.y - center.y));
        if (
          center.x + radiusPx < -20 ||
          center.x - radiusPx > w + 20 ||
          center.y + radiusPx < -20 ||
          center.y - radiusPx > h + 20
        ) {
          continue;
        }

        const isActive = zone.status === 'ACTIVE_WARZONE';
        ctx.save();
        ctx.fillStyle = isActive ? 'rgba(239, 68, 68, 0.22)' : 'rgba(249, 115, 22, 0.20)';
        ctx.strokeStyle = isActive ? 'rgba(248, 113, 113, 0.92)' : 'rgba(251, 146, 60, 0.92)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Center radar warning crosshair
        ctx.setLineDash([]);
        ctx.fillStyle = isActive ? '#ef4444' : '#f97316';
        ctx.beginPath();
        ctx.arc(center.x, center.y, 3.5, 0, Math.PI * 2);
        ctx.fill();

        if (zoom >= 3) {
          const shortLabel = isActive ? `WARZONE · ${zone.region.toUpperCase()}` : 'RESTRICTED SAM';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          const tw = ctx.measureText(shortLabel).width + 8;
          ctx.fillStyle = isActive ? 'rgba(127, 29, 29, 0.88)' : 'rgba(124, 45, 18, 0.88)';
          ctx.fillRect(center.x - tw / 2, center.y - 16, tw, 12);
          ctx.fillStyle = '#fecaca';
          ctx.fillText(shortLabel, center.x, center.y - 7);
        }
        ctx.restore();
      }
    }

    // 3. Worldwide Airports (/api/airports-map + Curated Hubs with exact 2026 runways)
    if (showAirports) {
      // 3A. Worldwide Large/Medium Airports from OurAirports global index
      for (let i = 0; i < worldAirports.length; i++) {
        const [icao, , lat, lon, tier] = worldAirports[i];
        if (tier === 2) continue; // Curated drawn with full runways below
        if (tier === 0 && zoom < 7) continue; // Keep global view clean; show medium airports at Z7+
        const pt = project(lat, lon);
        if (pt.x < -10 || pt.x > w + 10 || pt.y < -10 || pt.y > h + 10) continue;

        ctx.fillStyle = tier === 1 ? '#38bdf8' : 'rgba(148, 163, 184, 0.78)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, tier === 1 ? (zoom >= 7 ? 3.0 : 2.1) : 1.7, 0, Math.PI * 2);
        ctx.fill();

        if ((tier === 1 && zoom >= 8) || (tier === 0 && zoom >= 10)) {
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(186, 230, 253, 0.9)';
          ctx.fillText(icao, pt.x, pt.y + 11);
        }
      }

      // 3B. Curated Major Hubs & Dry Lakebeds (with exact runway geometry!)
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      for (const ap of getAllKnownAirports()) {
        const pt = project(ap.lat, ap.lon);
        if (pt.x < -80 || pt.x > w + 80 || pt.y < -80 || pt.y > h + 80) continue;

        if (zoom >= 9) {
          for (const rwy of ap.runways) {
            const rad = (rwy.headingDeg * Math.PI) / 180;
            const halfL = rwy.lengthM * 0.5;
            const p1Geo = localMetersToLatLon(
              ap.lat,
              ap.lon,
              rwy.offsetX - Math.sin(rad) * halfL,
              rwy.offsetZ + Math.cos(rad) * halfL,
            );
            const p2Geo = localMetersToLatLon(
              ap.lat,
              ap.lon,
              rwy.offsetX + Math.sin(rad) * halfL,
              rwy.offsetZ - Math.cos(rad) * halfL,
            );
            const p1 = project(p1Geo.lat, p1Geo.lon);
            const p2 = project(p2Geo.lat, p2Geo.lon);
            ctx.strokeStyle = rwy.surface === 'LAKEBED' ? '#fde68a' : '#f8fafc';
            ctx.lineWidth = rwy.surface === 'LAKEBED' ? (zoom >= 11 ? 4.5 : 2.8) : zoom >= 12 ? 3.5 : 2;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, zoom >= 6 ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (zoom >= 4) {
          ctx.fillStyle = 'rgba(10, 16, 27, 0.85)';
          ctx.fillRect(pt.x - 18, pt.y + 6, 36, 13);
          ctx.fillStyle = '#e0f2fe';
          ctx.fillText(ap.icao, pt.x, pt.y + 16);
        }
      }
    }

    // 4. ALL Global Iconic Landmarks (Exact Real-World GPS, Zero Cutoff!)
    if (showLandmarks) {
      for (const lm of GLOBAL_ICONIC_LANDMARKS) {
        const pt = project(lm.lat, lm.lon);
        if (pt.x < -30 || pt.x > w + 30 || pt.y < -30 || pt.y > h + 30) continue;
        const r = zoom >= 7 ? 4.5 : 3.2;
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - r);
        ctx.lineTo(pt.x + r, pt.y);
        ctx.lineTo(pt.x, pt.y + r);
        ctx.lineTo(pt.x - r, pt.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (zoom >= 7) {
          const label = lm.name.length > 22 ? lm.name.slice(0, 22) : lm.name;
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          const tw = ctx.measureText(label).width + 8;
          ctx.fillStyle = 'rgba(10, 16, 27, 0.84)';
          ctx.fillRect(pt.x - tw / 2, pt.y - 18, tw, 12);
          ctx.fillStyle = '#fde68a';
          ctx.fillText(label, pt.x, pt.y - 9);
        }
      }
    }

    // 5. Active Flight Plan (FLPN) Magenta Route
    if (flightPlan && flightPlan.waypoints.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      flightPlan.waypoints.forEach((wp, i) => {
        const pt = project(wp.lat, wp.lon);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.restore();

      flightPlan.waypoints.forEach((wp, idx) => {
        const pt = project(wp.lat, wp.lon);
        if (pt.x < -30 || pt.x > w + 30 || pt.y < -30 || pt.y > h + 30) return;
        ctx.fillStyle = idx === flightPlan.activeWaypointIndex ? '#f0abfc' : '#c026d3';
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - 5);
        ctx.lineTo(pt.x + 5, pt.y);
        ctx.lineTo(pt.x, pt.y + 5);
        ctx.lineTo(pt.x - 5, pt.y);
        ctx.closePath();
        ctx.fill();
      });
    }

    // 6. Live Cyan Flight Path Trace (History Breadcrumbs)
    if (trail.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      trail.forEach((ptGeo, idx) => {
        const pt = project(ptGeo.lat, ptGeo.lon);
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      const curPt = project(state.lat, state.lon);
      ctx.lineTo(curPt.x, curPt.y);
      ctx.stroke();

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Live Online Multiplayer Pilots Only (Zero AI)
    for (const c of trafficContacts) {
      if (c.crashed) continue;
      const pt = project(c.lat, c.lon);
      if (pt.x < -20 || pt.x > w + 20 || pt.y < -20 || pt.y > h + 20) continue;

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate((c.headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(c.callsign, pt.x, pt.y - 10);
    }

    // 8. Ownship Aircraft Symbol + Heading Vector
    const ownPt = project(state.lat, state.lon);
    ctx.save();
    ctx.translate(ownPt.x, ownPt.y);
    ctx.rotate((state.headingDeg * Math.PI) / 180);

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(0, -48);
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(3, -3);
    ctx.lineTo(12, 3);
    ctx.lineTo(12, 6);
    ctx.lineTo(3, 3);
    ctx.lineTo(2, 9);
    ctx.lineTo(6, 12);
    ctx.lineTo(0, 11);
    ctx.lineTo(-6, 12);
    ctx.lineTo(-2, 9);
    ctx.lineTo(-3, 3);
    ctx.lineTo(-12, 6);
    ctx.lineTo(-12, 3);
    ctx.lineTo(-3, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 7. Pulsing Orange/Red SOS Water Ditching SAR Distress Pings (visible globally!)
    if (distressPings.length > 0) {
      const nowMs = Date.now();
      for (const ping of distressPings) {
        const pt = project(ping.lat, ping.lon);
        if (pt.x < -40 || pt.x > w + 40 || pt.y < -40 || pt.y > h + 40) continue;
        const remSec = Math.max(0, Math.ceil((ping.expiresAtMs - nowMs) / 1000));
        const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
        const ss = String(remSec % 60).padStart(2, '0');

        ctx.save();
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(249, 115, 22, 0.25)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = 'bold 10px monospace';
        ctx.fillStyle = '#fed7aa';
        ctx.fillText(`SOS ${ping.callsign} · ${Math.round(ping.waterDepthM)}m · ${mm}:${ss}`, pt.x + 19, pt.y + 3);
        ctx.restore();
      }
    }

    // 8. Saved Fallen Crash Wreckage Sites (persisted across respawns & online)
    if (persistedWreckage.length > 0) {
      for (const site of persistedWreckage) {
        const pt = project(site.lat, site.lon);
        if (pt.x < -30 || pt.x > w + 30 || pt.y < -30 || pt.y > h + 30) continue;
        ctx.save();
        ctx.strokeStyle = site.melted ? '#fb923c' : '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pt.x - 5, pt.y - 5);
        ctx.lineTo(pt.x + 5, pt.y + 5);
        ctx.moveTo(pt.x + 5, pt.y - 5);
        ctx.lineTo(pt.x - 5, pt.y + 5);
        ctx.stroke();
        if (zoom >= 6) {
          ctx.font = 'bold 9px monospace';
          ctx.fillStyle = site.melted ? '#fdba74' : '#fca5a5';
          ctx.fillText(site.melted ? `MELT ${site.aircraftName}` : `WRECK ${site.aircraftName}`, pt.x + 8, pt.y + 3);
        }
        ctx.restore();
      }
    }
  }, [
    open,
    mapLat,
    mapLon,
    zoom,
    state.lat,
    state.lon,
    state.headingDeg,
    trail,
    flightPlan,
    trafficContacts,
    distressPings,
    persistedWreckage,
    tileTick,
    worldAirports,
    showAirports,
    showLandmarks,
    showWarzones,
    showClouds,
  ]);

  if (!open) return null;

  const inspectClick = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ((clientX - rect.left) / rect.width) * canvas.width;
    const clickY = ((clientY - rect.top) / rect.height) * canvas.height;
    const centerPx = latLonToMercatorPx(mapLat, mapLon, zoom);
    const project = (lat: number, lon: number) => {
      const p = latLonToMercatorPx(lat, lon, zoom);
      return { x: p.x - centerPx.x + canvas.width / 2, y: p.y - centerPx.y + canvas.height / 2 };
    };

    // Priority 1: Curated airports
    if (showAirports) {
      for (const ap of getAllKnownAirports()) {
        const pt = project(ap.lat, ap.lon);
        if (Math.hypot(pt.x - clickX, pt.y - clickY) <= 14) {
          setSelectedPin({ kind: 'airport', icao: ap.icao, name: ap.name, lat: ap.lat, lon: ap.lon, isCurated: true });
          return;
        }
      }
    }

    // Priority 2: Global Landmarks
    if (showLandmarks) {
      for (const lm of GLOBAL_ICONIC_LANDMARKS) {
        const pt = project(lm.lat, lm.lon);
        if (Math.hypot(pt.x - clickX, pt.y - clickY) <= 14) {
          setSelectedPin({ kind: 'landmark', landmark: lm });
          return;
        }
      }
    }

    // Priority 3: Worldwide OurAirports pins
    if (showAirports) {
      for (let i = 0; i < worldAirports.length; i++) {
        const [icao, name, lat, lon, tier] = worldAirports[i];
        if (tier === 0 && zoom < 7) continue;
        const pt = project(lat, lon);
        if (Math.hypot(pt.x - clickX, pt.y - clickY) <= 10) {
          setSelectedPin({ kind: 'airport', icao, name, lat, lon, isCurated: tier === 2 });
          return;
        }
      }
    }

    // Priority 4: Active Conflict Zones
    if (showWarzones) {
      for (const zone of GLOBAL_CONFLICT_ZONES) {
        const pt = project(zone.lat, zone.lon);
        const edgeGeo = localMetersToLatLon(zone.lat, zone.lon, zone.radiusNm * 1852, 0);
        const edge = project(edgeGeo.lat, edgeGeo.lon);
        const radPx = Math.max(12, Math.hypot(edge.x - pt.x, edge.y - pt.y));
        if (Math.hypot(pt.x - clickX, pt.y - clickY) <= radPx) {
          setSelectedPin({ kind: 'warzone', zone });
          return;
        }
      }
    }
    // Priority 4b: Saved Crash Wreckage Sites
    for (const site of persistedWreckage) {
      const pt = project(site.lat, site.lon);
      if (Math.hypot(pt.x - clickX, pt.y - clickY) <= 12) {
        setSelectedPin({ kind: 'wreckage', site });
        return;
      }
    }
    setSelectedPin(null);
  };

  const handlePanStart = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
  };

  const handlePanMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (!dragRef.current.moved && Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 5) {
      dragRef.current.moved = true;
      if (followAircraft) {
        setCenterGeo({ lat: state.lat, lon: state.lon });
        setFollowAircraft(false);
      }
    }
    if (!dragRef.current.moved) return;

    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    const worldPx = Math.pow(2, zoom) * TILE_SIZE;
    const dLon = (-dx / worldPx) * 360;
    const latCos = Math.max(0.2, Math.cos((centerGeo.lat * Math.PI) / 180));
    const dLat = (dy / worldPx) * 360 * latCos;
    setCenterGeo((prev) => ({
      lat: Math.max(-82, Math.min(82, prev.lat + dLat)),
      lon: ((prev.lon + dLon + 540) % 360) - 180,
    }));
  };

  const handlePanEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;
    if (wasClick) {
      inspectClick(e.clientX, e.clientY);
    }
  };

  const handleFlyToPinAirport = async (icao: string, isCurated: boolean) => {
    if (!onSelectAirport) return;
    if (isCurated) {
      onSelectAirport(icao, getAirportByIcao(icao));
      return;
    }
    setLoadingAirport(true);
    try {
      const res = await fetch(`/api/airports/${encodeURIComponent(icao)}`);
      if (res.ok) {
        const dynamicAp = (await res.json()) as AirportSpec;
        onSelectAirport(icao, dynamicAp);
      }
    } finally {
      setLoadingAirport(false);
    }
  };

  return (
    <aside
      data-testid="satellite-map-drawer"
      aria-label="Global Satellite Flight Map, Airports, Landmarks & Warzones"
      className="fixed top-16 right-3 sm:right-4 bottom-24 z-30 w-[410px] sm:w-[490px] max-w-[calc(100vw-24px)] bg-[#0b1220]/96 border border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-[#080d17]">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-100">
            SharpMap API Satellite Map · Airports · Landmarks · Warzones
          </h2>
          <p className="text-[11px] font-mono-tabular text-slate-400">
            SharpMap EPSG:3857 Z{zoom} · {worldAirports.length || getAllKnownAirports().length} Airports · {GLOBAL_ICONIC_LANDMARKS.length} Landmarks · {GLOBAL_CONFLICT_ZONES.length} Zones
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Satellite Map"
          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Layer Toggles & Quick World View */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 bg-[#090f1c] border-b border-slate-800 text-[11px] font-mono-tabular">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="map-layer-airports"
            onClick={() => setShowAirports((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded border cursor-pointer ${
              showAirports
                ? 'bg-sky-900/70 border-sky-500/70 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Plane className="w-3 h-3" />
            Airports
          </button>
          <button
            type="button"
            data-testid="map-layer-landmarks"
            onClick={() => setShowLandmarks((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded border cursor-pointer ${
              showLandmarks
                ? 'bg-amber-900/60 border-amber-500/70 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Landmark className="w-3 h-3" />
            Landmarks
          </button>
          <button
            type="button"
            data-testid="map-layer-warzones"
            onClick={() => setShowWarzones((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded border cursor-pointer ${
              showWarzones
                ? 'bg-red-900/65 border-red-500/70 text-red-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <ShieldAlert className="w-3 h-3" />
            Warzones
          </button>
          <button
            type="button"
            data-testid="map-layer-clouds"
            onClick={() => setShowClouds((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded border cursor-pointer ${
              showClouds
                ? 'bg-cyan-900/70 border-cyan-400/70 text-cyan-100'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Cloud className="w-3 h-3" />
            Clouds
          </button>
        </div>
        <button
          type="button"
          data-testid="map-global-view"
          onClick={() => {
            setFollowAircraft(false);
            setCenterGeo({ lat: 24, lon: 20 });
            setZoom(2);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded border bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200 cursor-pointer"
        >
          <Globe className="w-3 h-3 text-cyan-400" />
          World Z2
        </button>
      </div>

      {/* Prominent Distance & Ground Speed Telemetry Strip (adapts to Metric / Standard Units) */}
      <div className="grid grid-cols-3 gap-2 px-3 py-2 bg-slate-900/95 border-b border-slate-800 font-mono-tabular">
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">GROUND SPEED</div>
          <div className="text-sm font-bold text-cyan-300" data-testid="map-gs-kmh">
            {Math.round(convertSpeedValue(state.groundSpeedKt, unitSystem))}{' '}
            <span className="text-[10px] font-normal">{unitLabels.speed}</span>
          </div>
          <div className="text-[10px] text-slate-400">
            IAS {Math.round(convertSpeedValue(state.iasKt, unitSystem))} {unitLabels.speed}
          </div>
        </div>

        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">DISTANCE FLOWN</div>
          <div className="text-sm font-bold text-emerald-300" data-testid="map-dist-km">
            {convertDistanceValue(state.distanceFlownNm, unitSystem).toFixed(1)}{' '}
            <span className="text-[10px] font-normal">{unitLabels.distance}</span>
          </div>
          <div className="text-[10px] text-slate-400">
            {unitSystem === 'metric' ? `${state.distanceFlownNm.toFixed(1)} NM` : `${state.distanceFlownKm.toFixed(1)} km`}
          </div>
        </div>

        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">
            {flightPlan ? `TO ${flightPlan.arrivalIcao}` : 'ALTITUDE'}
          </div>
          <div className="text-sm font-bold text-fuchsia-300">
            {distToDestKm !== null
              ? `${(unitSystem === 'metric' ? distToDestKm : distToDestKm / KM_PER_NM).toFixed(0)} ${unitLabels.distance}`
              : `${Math.round(convertAltitudeValue(state.altFt, unitSystem))} ${unitLabels.altitude}`}
          </div>
          <div className="text-[10px] text-slate-400">
            HDG {String(Math.round(state.headingDeg)).padStart(3, '0')}° ·{' '}
            {Math.round(convertAltitudeValue(state.altFt, unitSystem))} {unitLabels.altitude}
          </div>
        </div>
      </div>

      {/* Live 2D Satellite Canvas */}
      <div className="relative flex-1 min-h-[240px] bg-[#0a1322] overflow-hidden">
        <canvas
          ref={canvasRef}
          width={490}
          height={420}
          onPointerDown={handlePanStart}
          onPointerMove={handlePanMove}
          onPointerUp={handlePanEnd}
          onPointerCancel={handlePanEnd}
          className="w-full h-full object-cover touch-none cursor-grab active:cursor-grabbing"
        />

        {/* Selected Pin Inspection Popup */}
        {selectedPin && (
          <div
            data-testid="map-pin-card"
            className="absolute top-2.5 left-2.5 right-12 bg-[#080f1d]/96 border border-slate-600/80 rounded-lg p-2.5 text-xs font-mono-tabular shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              {selectedPin.kind === 'airport' && (
                <div>
                  <div className="font-bold text-sky-300">{selectedPin.icao} · {selectedPin.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {selectedPin.lat.toFixed(4)}°, {selectedPin.lon.toFixed(4)}°
                  </div>
                </div>
              )}
              {selectedPin.kind === 'landmark' && (
                <div>
                  <div className="font-bold text-amber-300">{selectedPin.landmark.name}</div>
                  <div className="text-[10px] text-slate-300">
                    {selectedPin.landmark.city}, {selectedPin.landmark.country} · H {selectedPin.landmark.heightM}m
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {selectedPin.landmark.lat.toFixed(4)}°, {selectedPin.landmark.lon.toFixed(4)}°
                  </div>
                </div>
              )}
              {selectedPin.kind === 'warzone' && (
                <div>
                  <div className="font-bold text-red-300">
                    {selectedPin.zone.status === 'ACTIVE_WARZONE' ? 'ACTIVE WARZONE' : 'RESTRICTED SAM'} · {selectedPin.zone.name}
                  </div>
                  <div className="text-[10px] text-orange-200">
                    {selectedPin.zone.defenses} · Max FL{Math.round(selectedPin.zone.maxAltFt / 100)} · R {selectedPin.zone.radiusNm} NM
                  </div>
                  <div className="text-[10px] text-slate-300 mt-0.5">{selectedPin.zone.advisory}</div>
                </div>
              )}
              {selectedPin.kind === 'wreckage' && (
                <div>
                  <div className="font-bold text-orange-300">
                    {selectedPin.site.melted ? 'THERMAL MELTDOWN WRECKAGE' : 'CRASH DEBRIS FIELD'} · {selectedPin.site.aircraftName}
                  </div>
                  <div className="text-[10px] text-slate-300">{selectedPin.site.cause}</div>
                  <div className="text-[10px] text-slate-400">
                    {selectedPin.site.chunks.length} saved fragments · {selectedPin.site.lat.toFixed(4)}°, {selectedPin.site.lon.toFixed(4)}°
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setSelectedPin(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close Inspector"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {selectedPin.kind === 'airport' && onSelectAirport && (
              <button
                type="button"
                disabled={loadingAirport}
                onClick={() => void handleFlyToPinAirport(selectedPin.icao, selectedPin.isCurated)}
                className="mt-2 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold cursor-pointer"
              >
                {loadingAirport ? 'Loading Runways...' : `Fly From ${selectedPin.icao}`}
              </button>
            )}
          </div>
        )}

        {/* Map Zoom & Recenter Controls */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            data-testid="map-zoom-in"
            onClick={() => setZoom((z) => Math.min(15, z + 1))}
            aria-label="Zoom In Map"
            className="w-8 h-8 rounded bg-[#0a101b]/92 hover:bg-slate-800 border border-slate-700 text-slate-100 flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid="map-zoom-out"
            onClick={() => setZoom((z) => Math.max(2, z - 1))}
            aria-label="Zoom Out Map"
            className="w-8 h-8 rounded bg-[#0a101b]/92 hover:bg-slate-800 border border-slate-700 text-slate-100 flex items-center justify-center cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFollowAircraft(true);
              setCenterGeo({ lat: state.lat, lon: state.lon });
            }}
            aria-label="Follow Aircraft"
            className={`w-8 h-8 rounded border flex items-center justify-center cursor-pointer ${
              followAircraft
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#0a101b]/92 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClearTrail}
            aria-label="Clear Flight Trace"
            className="w-8 h-8 rounded bg-[#0a101b]/92 hover:bg-red-900/90 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bottom Legend */}
        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1 rounded bg-[#0a101b]/88 border border-slate-700/70 text-[10px] font-mono-tabular text-slate-300">
          <div className="flex items-center gap-2.5">
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 bg-sky-400 rounded-full" />
              Airport
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 bg-amber-400 rotate-45" />
              Landmark
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 bg-red-500 rounded-full" />
              Warzone
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 bg-cyan-400" />
              Trace
            </span>
          </div>
          <span>
            {state.lat.toFixed(3)}°, {state.lon.toFixed(3)}°
          </span>
        </div>
      </div>
    </aside>
  );
}
