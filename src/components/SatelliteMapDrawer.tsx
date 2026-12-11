import { useEffect, useRef, useState } from 'react';
import { Crosshair, Minus, Plus, Trash2, X } from 'lucide-react';
import { AIRPORTS } from '../data/airports';
import { FlightState } from '../sim/flightPhysics';
import { FlightPlan, haversineNm, localMetersToLatLon } from '../sim/navigation';
import { TrafficContact } from '../sim/tcas';
import { FlightTrailPoint } from './FlightCanvas';

interface SatelliteMapDrawerProps {
  open: boolean;
  onClose: () => void;
  state: FlightState;
  trail: FlightTrailPoint[];
  flightPlan: FlightPlan | null;
  trafficContacts: TrafficContact[];
  onClearTrail: () => void;
}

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
  onClearTrail,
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
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  // Follow aircraft smoothly when Follow mode is enabled
  const mapLat = followAircraft ? state.lat : centerGeo.lat;
  const mapLon = followAircraft ? state.lon : centerGeo.lon;

  // Compute remaining distance to destination airport in KM
  let distToDestKm: number | null = null;
  if (flightPlan && flightPlan.waypoints.length > 0) {
    const dest = flightPlan.waypoints[flightPlan.waypoints.length - 1];
    distToDestKm = haversineNm(state.lat, state.lon, dest.lat, dest.lon) * KM_PER_NM;
  }

  // Render live 2D satellite map + flight path trace + FLPN + traffic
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

    // Base dark ocean/terrain background
    ctx.fillStyle = '#0c1a2e';
    ctx.fillRect(0, 0, w, h);

    // 1. Stream and blit real 2D Esri Satellite Tiles from /api/tiles/:z/:y/:x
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
      }
    }

    ctx.fillStyle = 'rgba(6, 12, 22, 0.22)';
    ctx.fillRect(0, 0, w, h);

    const project = (lat: number, lon: number) => {
      const p = latLonToMercatorPx(lat, lon, zoom);
      return {
        x: p.x - centerPx.x + w / 2,
        y: p.y - centerPx.y + h / 2,
      };
    };

    // 2. Global Airports & ALL 2026 Runways Overlay
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (const ap of AIRPORTS) {
      const pt = project(ap.lat, ap.lon);
      if (pt.x < -80 || pt.x > w + 80 || pt.y < -80 || pt.y > h + 80) continue;

      // Render every runway strip for this airport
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
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = zoom >= 12 ? 3.5 : 2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(10, 16, 27, 0.85)';
      ctx.fillRect(pt.x - 19, pt.y + 7, 38, 14);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(ap.icao, pt.x, pt.y + 18);
    }

    // 3. Active Flight Plan (FLPN) Magenta Route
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

    // 4. Live Cyan Flight Path Trace (History Breadcrumbs)
    if (trail.length > 0) {
      ctx.save();
      // Glow underlay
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

      // Core crisp cyan flight trace line
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // 5. Nearby Multiplayer & AI Traffic Contacts
    for (const c of trafficContacts) {
      if (c.crashed) continue;
      const pt = project(c.lat, c.lon);
      if (pt.x < -20 || pt.x > w + 20 || pt.y < -20 || pt.y > h + 20) continue;

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate((c.headingDeg * Math.PI) / 180);
      ctx.fillStyle = c.isMultiplayer ? '#38bdf8' : '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(c.callsign, pt.x, pt.y - 10);
    }

    // 6. Ownship Aircraft Symbol + Heading Vector
    const ownPt = project(state.lat, state.lon);
    ctx.save();
    ctx.translate(ownPt.x, ownPt.y);
    ctx.rotate((state.headingDeg * Math.PI) / 180);

    // Projected 1-minute track leader line
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(0, -48);
    ctx.stroke();

    // High-contrast yellow airliner silhouette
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
  }, [open, mapLat, mapLon, zoom, state.lat, state.lon, state.headingDeg, trail, flightPlan, trafficContacts, tileTick]);

  if (!open) return null;

  const handlePanStart = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    if (followAircraft) {
      setCenterGeo({ lat: state.lat, lon: state.lon });
      setFollowAircraft(false);
    }
  };

  const handlePanMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    // Convert pixel pan delta back to lat/lon shift at current zoom
    const worldPx = Math.pow(2, zoom) * TILE_SIZE;
    const dLon = (-dx / worldPx) * 360;
    const latCos = Math.max(0.2, Math.cos((centerGeo.lat * Math.PI) / 180));
    const dLat = (dy / worldPx) * 360 * latCos;
    setCenterGeo((prev) => ({
      lat: Math.max(-82, Math.min(82, prev.lat + dLat)),
      lon: ((prev.lon + dLon + 540) % 360) - 180,
    }));
  };

  const handlePanEnd = () => {
    dragRef.current.active = false;
  };

  return (
    <aside
      data-testid="satellite-map-drawer"
      aria-label="Live Satellite Flight Trace Map"
      className="fixed top-16 right-3 sm:right-4 bottom-24 z-30 w-[390px] sm:w-[460px] max-w-[calc(100vw-24px)] bg-[#0b1220]/96 border border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-[#080d17]">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-100">
            Satellite Flight Map & Trace
          </h2>
          <p className="text-[11px] font-mono-tabular text-slate-400">
            Esri Live Imagery · Zoom Z{zoom} · {trail.length} pts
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

      {/* Prominent Distance (KM) & Ground Speed (KM/H & KT) Telemetry Strip */}
      <div className="grid grid-cols-3 gap-2 px-3 py-2.5 bg-slate-900/95 border-b border-slate-800 font-mono-tabular">
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">GROUND SPEED</div>
          <div className="text-sm font-bold text-cyan-300" data-testid="map-gs-kmh">
            {Math.round(state.groundSpeedKmh)} <span className="text-[10px] font-normal">km/h</span>
          </div>
          <div className="text-[10px] text-slate-400">
            {Math.round(state.groundSpeedKt)} KT · IAS {Math.round(state.iasKt)}
          </div>
        </div>

        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">DISTANCE FLOWN</div>
          <div className="text-sm font-bold text-emerald-300" data-testid="map-dist-km">
            {state.distanceFlownKm.toFixed(1)} <span className="text-[10px] font-normal">km</span>
          </div>
          <div className="text-[10px] text-slate-400">
            {state.distanceFlownNm.toFixed(1)} NM
          </div>
        </div>

        <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">
            {flightPlan ? `TO ${flightPlan.arrivalIcao}` : 'ALTITUDE'}
          </div>
          <div className="text-sm font-bold text-fuchsia-300">
            {distToDestKm !== null ? `${distToDestKm.toFixed(0)} km` : `${Math.round(state.altFt)} ft`}
          </div>
          <div className="text-[10px] text-slate-400">
            HDG {String(Math.round(state.headingDeg)).padStart(3, '0')}° · {Math.round(state.altFt)} ft
          </div>
        </div>
      </div>

      {/* Live 2D Satellite Canvas */}
      <div className="relative flex-1 min-h-[240px] bg-[#0a1322] overflow-hidden">
        <canvas
          ref={canvasRef}
          width={460}
          height={420}
          onPointerDown={handlePanStart}
          onPointerMove={handlePanMove}
          onPointerUp={handlePanEnd}
          onPointerCancel={handlePanEnd}
          className="w-full h-full object-cover touch-none cursor-grab active:cursor-grabbing"
        />

        {/* Map Zoom & Recenter Controls */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(15, z + 1))}
            aria-label="Zoom In Map"
            className="w-8 h-8 rounded bg-[#0a101b]/92 hover:bg-slate-800 border border-slate-700 text-slate-100 flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(6, z - 1))}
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
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 bg-cyan-400" />
              Trace
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 bg-fuchsia-400" />
              FLPN
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 bg-amber-400 rounded-full" />
              Traffic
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
