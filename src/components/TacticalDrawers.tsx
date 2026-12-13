import { useState } from 'react';
import { Cloud, Download, RefreshCw, Search, Send, Upload, X } from 'lucide-react';
import {
  AIRCRAFT_FLEET,
  AircraftId,
  AircraftSpec,
  PROPULSION_LABELS,
  PropulsionClass,
} from '../data/aircraft';
import { getVariantsForAircraft } from '../data/aircraftVariants';
import {
  AirportSpec,
  getAllKnownAirports,
  getSelectableRunwayEnds,
  registerDynamicAirport,
  RUNWAY_SURFACE_CODES,
  RunwaySpec,
  searchAirportsLocal,
} from '../data/airports';
import { AtcMessage, AtcRequestType } from '../sim/atc';
import { SpawnMode, WeatherState } from '../sim/flightPhysics';
import { FlightPlan } from '../sim/navigation';
import { TcasAssessment, TrafficContact } from '../sim/tcas';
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
  // TCAS & Live Online Pilots Boarding
  tcas: TcasAssessment;
  onlineCount: number;
  trafficContacts: TrafficContact[];
  boardedHostId: string | null;
  onBoardPilot: (hostId: string) => void;
  onLeaveBoardedPilot: () => void;
  // Hangar & GLB & Render ZIP
  aircraft: AircraftSpec;
  selectedVariantId: string;
  customGlbActive: boolean;
  onSwitchAirportRunway: (
    icao: string,
    runwayId: string,
    dynamicAirport?: AirportSpec,
    modeOverride?: SpawnMode,
  ) => void;
  onStartApproach10nm: () => void;
  onSwitchAircraft: (id: AircraftId) => void;
  onSwitchVariant: (variantId: string) => void;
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
  trafficContacts,
  boardedHostId,
  onBoardPilot,
  onLeaveBoardedPilot,
  aircraft,
  selectedVariantId,
  customGlbActive,
  onSwitchAirportRunway,
  onStartApproach10nm,
  onSwitchAircraft,
  onSwitchVariant,
  onUploadGlb,
}: TacticalDrawersProps) {
  const [radioInput, setRadioInput] = useState('');
  const [flpnDep, setFlpnDep] = useState(airport.icao);
  const [flpnArr, setFlpnArr] = useState(airport.icao === 'VVNB' ? 'VVTS' : 'VVNB');
  const [flpnAlt, setFlpnAlt] = useState(34000);

  // Hangar global airport search
  const [hangarQuery, setHangarQuery] = useState('');
  const [hangarResults, setHangarResults] = useState<AirportSpec[]>([]);
  const [hangarSearching, setHangarSearching] = useState(false);

  // GLB calibration controls
  const [glbScale, setGlbScale] = useState(1.0);
  const [glbRotY, setGlbRotY] = useState(0);
  const [glbGearOffsetY, setGlbGearOffsetY] = useState(0.0);
  const [glbStatus, setGlbStatus] = useState<string | null>(null);

  if (!activeDrawer || activeDrawer === 'map' || activeDrawer === 'settings') return null;

  const knownAirports = getAllKnownAirports();
  const propulsionOrder: PropulsionClass[] = ['prop', 'jet', 'military', 'supersonic'];

  const runHangarSearch = async (query: string) => {
    setHangarQuery(query);
    const trimmed = query.trim();
    if (!trimmed) {
      setHangarResults([]);
      return;
    }
    setHangarResults(searchAirportsLocal(trimmed, 12));
    if (trimmed.length < 2) return;
    setHangarSearching(true);
    try {
      const res = await fetch(`/api/airports?q=${encodeURIComponent(trimmed)}&limit=12`);
      if (res.ok) {
        const data = (await res.json()) as { airports?: AirportSpec[] };
        if (Array.isArray(data.airports)) setHangarResults(data.airports);
      }
    } catch {
      // Keep local search matches
    } finally {
      setHangarSearching(false);
    }
  };

  const titles: Record<Exclude<ActiveDrawer, null | 'map' | 'settings'>, string> = {
    atc: 'ATC Radio & Clearances',
    flpn: 'Flight Plan (FLPN) & Live Weather',
    tcas: 'Live Online Pilots & TCAS II',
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
                    {knownAirports.map((a) => (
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
                    {knownAirports.map((a) => (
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

        {/* 3. LIVE ONLINE PILOTS (BOARD OTHER PLANES) & TCAS II DRAWER — ZERO AI */}
        {activeDrawer === 'tcas' && (
          <>
            <div className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#060910] border border-slate-800">
              <div>
                <div className="text-[11px] text-slate-400">TCAS II · Live Online Only</div>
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
                <div className="text-emerald-400 font-semibold">{onlineCount} Online</div>
                <div className="text-slate-400">{trafficContacts.length} other pilot(s)</div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-semibold text-slate-300">
                Live Multiplayer Aircraft (Board as Passenger)
              </div>
              {trafficContacts.length === 0 ? (
                <p className="text-xs text-slate-400 bg-[#060910] border border-slate-800 rounded-lg p-3 leading-relaxed">
                  No other live online pilots connected right now (AI traffic is disabled). Open another browser tab
                  or invite a friend to fly together and board their aircraft in Window or Cockpit view.
                </p>
              ) : (
                trafficContacts.map((c) => {
                  const tcasInfo = tcas.targets.find((t) => t.id === c.id);
                  const isBoarded = boardedHostId === c.id;
                  return (
                    <div
                      key={c.id}
                      data-testid={`online-pilot-${c.callsign}`}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-mono-tabular ${
                        isBoarded
                          ? 'bg-sky-950/80 border-sky-400 text-sky-100'
                          : tcasInfo?.level.startsWith('RA')
                            ? 'bg-red-950/60 border-red-500 text-red-100'
                            : 'bg-[#060910] border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-sky-300">{c.callsign}</span>
                          <span className="text-slate-400">{c.aircraftId.toUpperCase()}</span>
                          {(c.passengersCount ?? 0) > 0 && (
                            <span className="text-[10px] text-emerald-300">· {c.passengersCount} pax</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {Math.round(c.altFt)} ft · {Math.round(c.speedKt)} kt
                          {tcasInfo ? ` · ${tcasInfo.distanceNm} NM` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={isBoarded ? 'btn-disembark-drawer' : 'btn-board-pilot'}
                        onClick={() => {
                          if (isBoarded) {
                            onLeaveBoardedPilot();
                          } else {
                            onBoardPilot(c.id);
                            onClose();
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold shrink-0 cursor-pointer ${
                          isBoarded
                            ? 'bg-red-600 hover:bg-red-500 text-white'
                            : 'bg-sky-600 hover:bg-sky-500 text-white'
                        }`}
                      >
                        {isBoarded ? 'Disembark' : 'Board Plane'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* 4. HANGAR, CUSTOM .GLB & RENDER.COM ZIP DRAWER */}
        {activeDrawer === 'hangar' && (
          <>
            {/* Quick Global Airport Search & Runway Switcher */}
            <div className="flex flex-col gap-2 border-b border-slate-800 pb-4">
              <label htmlFor="hangar-airport" className="text-xs font-semibold text-slate-200">
                Relocate Worldwide Airport (2026 Runways)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={hangarQuery}
                  onChange={(e) => void runHangarSearch(e.target.value)}
                  placeholder="Search global ICAO / city (e.g. LOWW, Zurich, Tokyo)..."
                  className="w-full bg-[#060910] border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
              </div>

              {hangarQuery.trim().length > 0 && (
                <div className="max-h-32 overflow-y-auto flex flex-col gap-1 bg-[#060910] border border-slate-800 rounded-lg p-1.5">
                  {hangarResults.length === 0 ? (
                    <span className="text-[11px] text-slate-400 px-2 py-1">
                      {hangarSearching ? 'Searching global index...' : 'No global airports matched'}
                    </span>
                  ) : (
                    hangarResults.map((ap) => (
                      <button
                        key={ap.icao}
                        type="button"
                        onClick={() => {
                          registerDynamicAirport(ap);
                          onSwitchAirportRunway(ap.icao, ap.runways[0].id, ap);
                          setHangarQuery('');
                          setHangarResults([]);
                        }}
                        className="text-left px-2 py-1 rounded hover:bg-sky-900/60 text-xs font-mono-tabular text-slate-200 cursor-pointer flex justify-between gap-2"
                      >
                        <span className="text-sky-400 font-bold">{ap.icao}</span>
                        <span className="truncate text-slate-300">{ap.name} ({ap.city})</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <select
                id="hangar-airport"
                value={airport.icao}
                onChange={(e) => {
                  const ap = knownAirports.find((a) => a.icao === e.target.value);
                  if (ap) onSwitchAirportRunway(ap.icao, ap.runways[0].id, ap);
                }}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-slate-100"
              >
                {knownAirports.map((ap) => (
                  <option key={ap.icao} value={ap.icao}>
                    [{ap.region}] {ap.icao} — {ap.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select 2026 Runway End"
                value={runway.id}
                onChange={(e) => onSwitchAirportRunway(airport.icao, e.target.value)}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200"
              >
                {getSelectableRunwayEnds(airport).map((r) => (
                  <option key={r.id} value={r.id}>
                    RWY {r.id} (opp {r.reciprocalId}) [{RUNWAY_SURFACE_CODES[r.surface]}] · {r.lengthM}m · HDG{' '}
                    {String(r.headingDeg).padStart(3, '0')}°
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onSwitchAirportRunway(airport.icao, runway.id, undefined, 'runway')}
                  className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-semibold text-slate-100 cursor-pointer"
                >
                  RWY {runway.id}
                </button>
                <button
                  type="button"
                  data-testid="hangar-gate-cold"
                  onClick={() => {
                    onSwitchAirportRunway(airport.icao, runway.id, undefined, 'gate');
                    onClose();
                  }}
                  className="py-1.5 px-2 bg-amber-600 hover:bg-amber-500 border border-amber-400 rounded-lg text-[11px] font-semibold text-slate-950 cursor-pointer"
                >
                  Gate C&amp;D
                </button>
                <button
                  type="button"
                  data-testid="hangar-approach-10nm"
                  onClick={onStartApproach10nm}
                  className="py-1.5 px-2 bg-violet-600 hover:bg-violet-500 border border-violet-400 rounded-lg text-[11px] font-semibold text-white cursor-pointer"
                >
                  10 NM App
                </button>
              </div>
            </div>

            {/* Quick Aircraft Fleet Switcher (20 Models across Prop/Jet/Military/Supersonic) */}
            <div className="flex flex-col gap-2 border-b border-slate-800 pb-4">
              <label htmlFor="hangar-aircraft" className="text-xs font-semibold text-slate-200">
                Switch Aircraft ({AIRCRAFT_FLEET.length} Models · Prop / Jet / Military / Mach 3)
              </label>
              <select
                id="hangar-aircraft"
                value={aircraft.id}
                onChange={(e) => onSwitchAircraft(e.target.value as AircraftId)}
                className="bg-[#060910] border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-100"
              >
                {propulsionOrder.map((cls) => (
                  <optgroup key={cls} label={PROPULSION_LABELS[cls]}>
                    {AIRCRAFT_FLEET.filter((ac) => ac.propulsion === cls).map((ac) => (
                      <option key={ac.id} value={ac.id}>
                        {ac.name} ({ac.category} · Hull {ac.structuralDurability})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {(() => {
                const variants = getVariantsForAircraft(aircraft.id);
                const activeVar = variants.find((v) => v.variantId === selectedVariantId) ?? variants[0];
                return (
                  <div className="flex flex-col gap-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="hangar-variant" className="font-semibold text-slate-300">
                        Variant ({variants.length} Options)
                      </label>
                      <span className="text-sky-300 font-mono-tabular truncate max-w-[180px]">
                        {activeVar?.shortName}
                      </span>
                    </div>
                    <select
                      id="hangar-variant"
                      data-testid="hangar-variant-select"
                      value={activeVar?.variantId ?? selectedVariantId}
                      onChange={(e) => onSwitchVariant(e.target.value)}
                      className="bg-[#060910] border border-sky-700/70 rounded-lg px-2.5 py-1.5 text-xs font-medium text-sky-100"
                    >
                      {variants.map((v) => (
                        <option key={v.variantId} value={v.variantId}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-1">
                      {variants.map((v) => {
                        const isActive = (activeVar?.variantId ?? selectedVariantId) === v.variantId;
                        const accent = v.overrides.liveryAccent ?? aircraft.liveryAccent;
                        const tail = v.overrides.liveryTail ?? aircraft.liveryTail;
                        return (
                          <button
                            key={v.variantId}
                            type="button"
                            data-testid={`hangar-variant-${v.variantId}`}
                            onClick={() => onSwitchVariant(v.variantId)}
                            className={`text-left px-2 py-1 rounded border text-[11px] font-mono-tabular flex items-center gap-1.5 truncate cursor-pointer ${
                              isActive
                                ? 'bg-sky-950/90 border-sky-400 text-sky-100'
                                : 'bg-[#060910] border-slate-800 text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                              style={{ background: `linear-gradient(135deg, ${accent} 50%, ${tail} 50%)` }}
                            />
                            <span className="truncate">{v.shortName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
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
