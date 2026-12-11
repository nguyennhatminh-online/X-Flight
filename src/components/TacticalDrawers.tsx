import { useState } from 'react';
import { Cloud, Download, RefreshCw, Send, Upload, X } from 'lucide-react';
import { AIRCRAFT_FLEET, AircraftId, AircraftSpec } from '../data/aircraft';
import { AIRPORTS, AirportSpec, RunwaySpec } from '../data/airports';
import { AtcMessage, AtcRequestType } from '../sim/atc';
import { WeatherState } from '../sim/flightPhysics';
import { FlightPlan } from '../sim/navigation';
import { TcasAssessment } from '../sim/tcas';
import { ActiveDrawer } from './FlightHud';

interface TacticalDrawersProps {
  activeDrawer: ActiveDrawer;
  onClose: () => void;
  // ATC
  airport: AirportSpec;
  runway: RunwaySpec;
  atcLog: AtcMessage[];
  onAtcCommand: (cmd: AtcRequestType) => void;
  onSendRadioChat: (text: string) => void;
  // FLPN & Weather
  flightPlan: FlightPlan | null;
  lnavEnabled: boolean;
  onToggleLnav: () => void;
  onCreateFlightPlan: (depIcao: string, arrIcao: string, cruiseAltFt: number) => void;
  weather: WeatherState;
  weatherLoading: boolean;
  onRefreshWeather: () => void;
  // TCAS
  tcas: TcasAssessment;
  onlineCount: number;
  // Hangar & GLB & Render ZIP
  aircraft: AircraftSpec;
  customGlbActive: boolean;
  onSwitchAirportRunway: (icao: string, runwayId: string) => void;
  onSwitchAircraft: (id: AircraftId) => void;
  onUploadGlb: (
    file: File,
    calibration: { scale: number; rotationYDeg: number; gearOffsetY: number },
  ) => Promise<boolean>;
}

const ATC_ACTIONS: { id: AtcRequestType; label: string }[] = [
  { id: 'PUSHBACK_TAXI', label: 'Request Taxi' },
  { id: 'TAKEOFF', label: 'Request Takeoff' },
  { id: 'CLIMB_CRUISE', label: 'Request Climb FL' },
  { id: 'APPROACH', label: 'ILS Approach' },
  { id: 'LANDING', label: 'Request Landing' },
  { id: 'EMERGENCY', label: 'Declare Mayday' },
];

export function TacticalDrawers({
  activeDrawer,
  onClose,
  airport,
  runway,
  atcLog,
  onAtcCommand,
  onSendRadioChat,
  flightPlan,
  lnavEnabled,
  onToggleLnav,
  onCreateFlightPlan,
  weather,
  weatherLoading,
  onRefreshWeather,
  tcas,
  onlineCount,
  aircraft,
  customGlbActive,
  onSwitchAirportRunway,
  onSwitchAircraft,
  onUploadGlb,
}: TacticalDrawersProps) {
  const [radioInput, setRadioInput] = useState('');
  const [flpnDep, setFlpnDep] = useState(airport.icao);
  const [flpnArr, setFlpnArr] = useState(airport.icao === 'VVNB' ? 'VVTS' : 'VVNB');
  const [flpnAlt, setFlpnAlt] = useState(34000);

  // GLB calibration controls
  const [glbScale, setGlbScale] = useState(1.0);
  const [glbRotY, setGlbRotY] = useState(0);
  const [glbGearOffsetY, setGlbGearOffsetY] = useState(0.0);
  const [glbStatus, setGlbStatus] = useState<string | null>(null);

  if (!activeDrawer || activeDrawer === 'map' || activeDrawer === 'settings') return null;

  const titles: Record<Exclude<ActiveDrawer, null | 'map' | 'settings'>, string> = {
    atc: 'ATC Radio & Clearances',
    flpn: 'Flight Plan (FLPN) & Live Weather',
    tcas: 'TCAS II & Global Traffic',
    hangar: 'Hangar, Custom .GLB & Render.com ZIP',
  };

  return (
    <aside
      aria-label={titles[activeDrawer]}
      className="fixed top-16 right-4 bottom-24 z-30 w-[370px] max-w-[92vw] bg-[#0b111d]/96 border border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <h2 className="font-display font-bold text-sm text-slate-100">{titles[activeDrawer]}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Panel"
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* 1. ATC DRAWER */}
        {activeDrawer === 'atc' && (
          <>
            <div className="text-xs font-mono-tabular text-slate-400 flex items-center justify-between border-b border-slate-800 pb-2">
              <span>{airport.icao} TWR {airport.towerFreq}</span>
              <span>GND {airport.groundFreq}</span>
              <span>ATIS {airport.atisFreq}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ATC_ACTIONS.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => onAtcCommand(act.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    act.id === 'EMERGENCY'
                      ? 'bg-red-950/90 border-red-600 text-red-200 hover:bg-red-900'
                      : 'bg-slate-900 border-slate-700 text-slate-100 hover:border-sky-500 hover:text-sky-300'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 flex-1 min-h-[180px] bg-[#060910] border border-slate-800 rounded-lg p-3 overflow-y-auto">
              {atcLog.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No transmissions yet. Request taxi or takeoff clearance for RWY {runway.id}.
                </p>
              ) : (
                atcLog.map((m) => (
                  <div key={m.id} className="text-xs leading-relaxed border-b border-slate-800/70 pb-2 last:border-0">
                    <div className="flex items-center justify-between font-mono-tabular text-[11px] mb-0.5">
                      <span
                        className={
                          m.role === 'ATC'
                            ? 'text-emerald-400 font-semibold'
                            : m.role === 'MULTIPLAYER'
                              ? 'text-amber-300 font-semibold'
                              : 'text-sky-400 font-semibold'
                        }
                      >
                        {m.sender} ({m.frequency})
                      </span>
                      <span className="text-slate-500">{m.timestamp}</span>
                    </div>
                    <p className="text-slate-200">{m.text}</p>
                  </div>
                ))
              )}
            </div>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!radioInput.trim()) return;
                onSendRadioChat(radioInput.trim());
                setRadioInput('');
              }}
            >
              <input
                type="text"
                value={radioInput}
                onChange={(e) => setRadioInput(e.target.value)}
                placeholder="Transmit on multiplayer UNICOM 122.800..."
                className="flex-1 bg-[#060910] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                aria-label="Transmit Radio Message"
                className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </>
        )}

        {/* 2. FLPN & ONLINE WEATHER DRAWER */}
        {activeDrawer === 'flpn' && (
          <>
            <div className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="flpn-dep" className="block text-[11px] text-slate-400 mb-1">
                    Departure
                  </label>
                  <select
                    id="flpn-dep"
                    value={flpnDep}
                    onChange={(e) => setFlpnDep(e.target.value)}
                    className="w-full bg-[#060910] border border-slate-700 rounded-lg px-2 py-1.5 text-xs font-mono-tabular text-slate-100"
                  >
                    {AIRPORTS.map((a) => (
                      <option key={a.icao} value={a.icao}>
                        {a.icao} ({a.city})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="flpn-arr" className="block text-[11px] text-slate-400 mb-1">
                    Arrival
                  </label>
                  <select
                    id="flpn-arr"
                    value={flpnArr}
                    onChange={(e) => setFlpnArr(e.target.value)}
                    className="w-full bg-[#060910] border border-slate-700 rounded-lg px-2 py-1.5 text-xs font-mono-tabular text-slate-100"
                  >
                    {AIRPORTS.map((a) => (
                      <option key={a.icao} value={a.icao}>
                        {a.icao} ({a.city})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label htmlFor="flpn-alt" className="text-xs text-slate-400">
                  Cruise Altitude
                </label>
                <select
                  id="flpn-alt"
                  value={flpnAlt}
                  onChange={(e) => setFlpnAlt(Number(e.target.value))}
                  className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono-tabular text-slate-100"
                >
                  {[18000, 26000, 32000, 35000, 39000, 55000].map((alt) => (
                    <option key={alt} value={alt}>
                      FL{alt / 100} ({alt.toLocaleString()} ft)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onCreateFlightPlan(flpnDep, flpnArr, flpnAlt)}
                  className="flex-1 py-2 px-3 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  File Flight Plan
                </button>
                <button
                  type="button"
                  onClick={onToggleLnav}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                    lnavEnabled
                      ? 'bg-fuchsia-700 border-fuchsia-400 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  LNAV {lnavEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Active Flight Plan Waypoints */}
            {flightPlan && (
              <div className="flex flex-col gap-1.5 border-b border-slate-800 pb-4">
                <div className="flex items-center justify-between text-xs font-mono-tabular">
                  <span className="font-bold text-fuchsia-400">
                    {flightPlan.departureIcao} → {flightPlan.arrivalIcao}
                  </span>
                  <span className="text-slate-300">
                    {flightPlan.totalDistanceNm} NM · ETE {flightPlan.estimatedMinutes}m
                  </span>
                </div>
                <div className="flex flex-col gap-1 mt-1">
                  {flightPlan.waypoints.map((wp, idx) => (
                    <div
                      key={`${wp.id}-${idx}`}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded text-xs font-mono-tabular ${
                        idx === flightPlan.activeWaypointIndex
                          ? 'bg-fuchsia-950/70 border border-fuchsia-500/60 text-fuchsia-200'
                          : 'bg-[#060910] text-slate-300'
                      }`}
                    >
                      <span>
                        {wp.id} <span className="text-slate-400 font-sans">({wp.name})</span>
                      </span>
                      <span>{wp.targetAltFt} ft</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Online Real-Time Weather & METAR */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Cloud className="w-3.5 h-3.5 text-sky-400" />
                  Live Online Weather ({weather.source === 'open-meteo' ? 'Open-Meteo' : 'Offline Fallback'})
                </span>
                <button
                  type="button"
                  onClick={onRefreshWeather}
                  disabled={weatherLoading}
                  className="flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${weatherLoading ? 'animate-spin' : ''}`} />
                  <span>Sync</span>
                </button>
              </div>
              <div className="bg-[#060910] border border-slate-800 rounded-lg p-2.5 font-mono-tabular text-[11px] text-emerald-300 break-words">
                {weather.metar}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono-tabular text-slate-300">
                <div>Wind: {Math.round(weather.windDirDeg)}°/{Math.round(weather.windSpeedKt)}kt</div>
                <div>Clouds: {Math.round(weather.cloudCoverPct)}%</div>
                <div>Vis: {(weather.visibilityM / 1000).toFixed(1)} km</div>
              </div>
            </div>
          </>
        )}

        {/* 3. TCAS & MULTIPLAYER TRAFFIC DRAWER */}
        {activeDrawer === 'tcas' && (
          <>
            <div className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#060910] border border-slate-800">
              <div>
                <div className="text-[11px] text-slate-400">TCAS II Status</div>
                <div
                  className={`font-display font-bold text-sm ${
                    tcas.highestLevel.startsWith('RA')
                      ? 'text-red-400'
                      : tcas.highestLevel === 'TA'
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }`}
                >
                  {tcas.advisoryText}
                </div>
              </div>
              <div className="text-right font-mono-tabular text-xs text-slate-300">
                <div>{onlineCount} Online</div>
                <div className="text-slate-400">{tcas.targets.length} in 40 NM</div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {tcas.targets.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No traffic within 40 NM. AI airliners and online players appear here automatically.
                </p>
              ) : (
                tcas.targets.map((t) => (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-mono-tabular ${
                      t.level.startsWith('RA')
                        ? 'bg-red-950/60 border-red-500 text-red-100'
                        : t.level === 'TA'
                          ? 'bg-amber-950/60 border-amber-500 text-amber-100'
                          : 'bg-[#060910] border-slate-800 text-slate-200'
                    }`}
                  >
                    <div>
                      <span className="font-bold">{t.callsign}</span>{' '}
                      <span className="text-slate-400">{t.aircraftId.toUpperCase()}</span>
                      <div className="text-[11px] text-slate-400">
                        {t.isMultiplayer ? 'Multiplayer Pilot' : 'AI Commercial'} · {t.level}
                      </div>
                    </div>
                    <div className="text-right">
                      <div>{t.distanceNm} NM</div>
                      <div className="text-[11px] text-slate-300">
                        {t.relAltFt >= 0 ? '+' : ''}
                        {t.relAltFt} ft
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* 4. HANGAR, CUSTOM .GLB & RENDER.COM ZIP DRAWER */}
        {activeDrawer === 'hangar' && (
          <>
            {/* Quick Airport & Runway Switcher */}
            <div className="flex flex-col gap-2 border-b border-slate-800 pb-4">
              <label htmlFor="hangar-airport" className="text-xs font-semibold text-slate-200">
                Relocate Airport (2026 Runways)
              </label>
              <select
                id="hangar-airport"
                value={airport.icao}
                onChange={(e) => {
                  const ap = AIRPORTS.find((a) => a.icao === e.target.value);
                  if (ap) onSwitchAirportRunway(ap.icao, ap.runways[0].id);
                }}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-slate-100"
              >
                {AIRPORTS.map((ap) => (
                  <option key={ap.icao} value={ap.icao}>
                    [{ap.region}] {ap.icao} — {ap.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select 2026 Runway"
                value={runway.id}
                onChange={(e) => onSwitchAirportRunway(airport.icao, e.target.value)}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200"
              >
                {airport.runways.map((r) => (
                  <option key={r.id} value={r.id}>
                    RWY {r.id}/{r.reciprocalId} · {r.lengthM}m · HDG {r.headingDeg}°
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Aircraft Fleet Switcher */}
            <div className="flex flex-col gap-2 border-b border-slate-800 pb-4">
              <label htmlFor="hangar-aircraft" className="text-xs font-semibold text-slate-200">
                Switch Aircraft (11 Models)
              </label>
              <select
                id="hangar-aircraft"
                value={aircraft.id}
                onChange={(e) => onSwitchAircraft(e.target.value as AircraftId)}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-100"
              >
                {AIRCRAFT_FLEET.map((ac) => (
                  <option key={ac.id} value={ac.id}>
                    {ac.name} ({ac.category})
                  </option>
                ))}
              </select>
            </div>

            {/* Custom .GLB Loader with Exact Landing Gear Ground Calibration */}
            <div className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Custom .GLB Aircraft Model
                </span>
                <span className="text-[11px] font-mono-tabular text-sky-400">
                  {customGlbActive ? 'Custom GLB Active' : 'Procedural 3D'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Load any local <code className="text-sky-300">.glb</code> to test immediately, or drop{' '}
                <code className="text-sky-300">public/models/aircraft/{aircraft.glbFileName}</code> on GitHub.
                Landing gear tires auto-align to <code className="text-emerald-300">y = 0.00m</code>.
              </p>

              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <label className="flex flex-col gap-1 text-slate-400">
                  <span>Scale</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.2"
                    max="3"
                    value={glbScale}
                    onChange={(e) => setGlbScale(Number(e.target.value) || 1)}
                    className="bg-[#060910] border border-slate-700 rounded px-2 py-1 text-slate-100 font-mono-tabular"
                  />
                </label>
                <label className="flex flex-col gap-1 text-slate-400">
                  <span>Rot Y (°)</span>
                  <select
                    value={glbRotY}
                    onChange={(e) => setGlbRotY(Number(e.target.value))}
                    className="bg-[#060910] border border-slate-700 rounded px-2 py-1 text-slate-100 font-mono-tabular"
                  >
                    <option value={0}>0°</option>
                    <option value={90}>90°</option>
                    <option value={180}>180°</option>
                    <option value={270}>270°</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-slate-400">
                  <span>Gear Y (m)</span>
                  <input
                    type="number"
                    step="0.05"
                    value={glbGearOffsetY}
                    onChange={(e) => setGlbGearOffsetY(Number(e.target.value) || 0)}
                    className="bg-[#060910] border border-slate-700 rounded px-2 py-1 text-slate-100 font-mono-tabular"
                  />
                </label>
              </div>

              <label className="flex items-center justify-center gap-2 py-2 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-xs font-semibold text-slate-100 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                <span>Load Local .GLB File</span>
                <input
                  type="file"
                  accept=".glb,.gltf"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setGlbStatus('Aligning gear to runway ground...');
                    const ok = await onUploadGlb(file, {
                      scale: glbScale,
                      rotationYDeg: glbRotY,
                      gearOffsetY: glbGearOffsetY,
                    });
                    setGlbStatus(ok ? `Loaded ${file.name} (wheels grounded at y=0.00m)` : 'Invalid .glb file');
                  }}
                />
              </label>
              {glbStatus && <p className="text-[11px] font-mono-tabular text-emerald-300">{glbStatus}</p>}
            </div>

            {/* One-Click Render.com & GitHub Deploy ZIP */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-slate-200">Deploy to Render.com & GitHub</span>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Download a complete deployable ZIP package containing <code className="text-slate-200">render.yaml</code>,
                WebSocket server, and <code className="text-slate-200">public/models/aircraft/</code>.
              </p>
              <a
                href="/api/export-zip"
                download="aeroglobal-flight-sim-render.zip"
                className="flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Download Render.com ZIP</span>
              </a>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
