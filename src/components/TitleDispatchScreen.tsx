import { useEffect, useState } from 'react';
import { AIRCRAFT_FLEET, AircraftId, AircraftSpec } from '../data/aircraft';
import { AIRPORTS, AirportSpec, REGION_LABELS, RegionCode, RunwaySpec } from '../data/airports';

interface TitleDispatchScreenProps {
  callsign: string;
  onCallsignChange: (val: string) => void;
  selectedAirport: AirportSpec;
  selectedRunway: RunwaySpec;
  selectedAircraft: AircraftSpec;
  onlineCount: number;
  onSelectAirport: (icao: string) => void;
  onSelectRunway: (runwayId: string) => void;
  onSelectAircraft: (id: AircraftId) => void;
  onStartFlight: () => void;
}

const REGIONS: RegionCode[] = ['VN', 'TH', 'JP', 'UK', 'US'];

export function TitleDispatchScreen({
  callsign,
  onCallsignChange,
  selectedAirport,
  selectedRunway,
  selectedAircraft,
  onlineCount,
  onSelectAirport,
  onSelectRunway,
  onSelectAircraft,
  onStartFlight,
}: TitleDispatchScreenProps) {
  const [activeRegion, setActiveRegion] = useState<RegionCode>(selectedAirport.region);

  // Enter / Space starts flight immediately from Title state (unless typing in callsign input)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStartFlight();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStartFlight]);

  const regionAirports = AIRPORTS.filter((a) => a.region === activeRegion);

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-8 pointer-events-none">
      {/* Subtle left-side scrim so left dispatch panel reads crisply while right 65% shows live 3D aircraft & 2026 runway */}
      <div className="fixed inset-y-0 left-0 w-full max-w-[560px] bg-gradient-to-r from-[#070b12]/95 via-[#070b12]/78 to-transparent pointer-events-none" />

      {/* Left-Anchored Flight Dispatch Panel */}
      <main className="relative z-10 w-full max-w-[440px] flex flex-col gap-5 pointer-events-auto my-auto">
        {/* Custom Inline SVG Emblem + Display Title Lockup */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <svg
              viewBox="0 0 48 48"
              className="w-11 h-11 shrink-0"
              aria-hidden="true"
            >
              <circle cx="24" cy="24" r="21" fill="#0b1322" stroke="#38bdf8" strokeWidth="2" />
              <path
                d="M24 8L27 21L40 26L40 29L27 26.5L26.5 35L31 38L31 40.5L24 38.5L17 40.5L17 38L21.5 35L21 26.5L8 29L8 26L21 21L24 8Z"
                fill="#f8fafc"
              />
              <circle cx="24" cy="24" r="15" fill="none" stroke="#38bdf8" strokeWidth="1" strokeDasharray="3 4" opacity="0.6" />
            </svg>
            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-50 leading-none">
                AeroGlobal 3D
              </h1>
              <p className="text-xs text-slate-400 mt-1 font-mono-tabular">
                Global Multiplayer · 2026 AIRAC · {onlineCount} Pilot{onlineCount === 1 ? '' : 's'} Online
              </p>
            </div>
          </div>
        </div>

        {/* Flight Configuration Block (Solid flight-deck surface, zero backdrop-blur) */}
        <div className="bg-[#0c121e]/92 border border-slate-700/60 rounded-xl p-4 flex flex-col gap-4 shadow-2xl">
          {/* Callsign */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dispatch-callsign" className="text-xs font-semibold text-slate-300 whitespace-nowrap">
              Callsign
            </label>
            <input
              id="dispatch-callsign"
              type="text"
              maxLength={10}
              value={callsign}
              onChange={(e) => onCallsignChange(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
              className="w-40 bg-[#070b12] border border-slate-700 rounded-lg px-3 py-1.5 text-sm font-mono-tabular font-semibold text-sky-300 focus:outline-none focus:border-sky-400"
              placeholder="HVN320"
            />
          </div>

          {/* Region Tabs + 12 Global Airports */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Departure Airport (2026)</span>
              <span className="text-xs text-slate-400 font-mono-tabular">
                {selectedAirport.icao} · RWY {selectedRunway.id}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 p-1 bg-[#070b12] rounded-lg border border-slate-800">
              {REGIONS.map((reg) => (
                <button
                  key={reg}
                  type="button"
                  onClick={() => {
                    setActiveRegion(reg);
                    const first = AIRPORTS.find((a) => a.region === reg);
                    if (first) onSelectAirport(first.icao);
                  }}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    activeRegion === reg
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {reg}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {regionAirports.map((ap) => (
                <button
                  key={ap.icao}
                  type="button"
                  onClick={() => onSelectAirport(ap.icao)}
                  className={`text-left px-2.5 py-2 rounded-lg border transition-colors ${
                    selectedAirport.icao === ap.icao
                      ? 'bg-sky-950/80 border-sky-500 text-slate-50'
                      : 'bg-[#070b12]/80 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-mono-tabular text-xs font-bold text-sky-400">{ap.icao}</span>
                    <span className="text-[11px] text-slate-400 truncate">{ap.city}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">{ap.name}</div>
                </button>
              ))}
            </div>

            {/* Active 2026 Runway selector */}
            <div className="flex items-center gap-2 pt-0.5 min-w-0">
              <label htmlFor="dispatch-runway" className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                Runway:
              </label>
              <select
                id="dispatch-runway"
                value={selectedRunway.id}
                onChange={(e) => onSelectRunway(e.target.value)}
                className="flex-1 min-w-0 w-full truncate bg-[#070b12] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-sky-400"
              >
                {selectedAirport.runways.map((r) => (
                  <option key={r.id} value={r.id}>
                    RWY {r.id}/{r.reciprocalId} · {r.lengthM}m · HDG {String(r.headingDeg).padStart(3, '0')}°
                    {r.note2026 ? ` (${r.note2026})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 11 Aircraft Fleet Selector */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label htmlFor="dispatch-aircraft" className="text-xs font-semibold text-slate-300">
                Aircraft Fleet (11 Models)
              </label>
              <span className="text-xs text-slate-400 font-mono-tabular">
                {selectedAircraft.engines}x ENG · M{selectedAircraft.maxMach.toFixed(2)}
              </span>
            </div>
            <select
              id="dispatch-aircraft"
              value={selectedAircraft.id}
              onChange={(e) => onSelectAircraft(e.target.value as AircraftId)}
              className="w-full min-w-0 bg-[#070b12] border border-slate-700 rounded-lg px-3 py-2 text-sm font-medium text-slate-100 focus:outline-none focus:border-sky-400"
            >
              {AIRCRAFT_FLEET.map((ac) => (
                <option key={ac.id} value={ac.id}>
                  {ac.name} ({ac.category} · {ac.controlType === 'sidestick' ? 'Sidestick' : 'Yoke'})
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between text-xs text-slate-400 font-mono-tabular">
              <span>Span {selectedAircraft.wingspanM}m</span>
              <span aria-hidden="true">·</span>
              <span>Vr {selectedAircraft.rotateSpeedKt} kt</span>
              <span aria-hidden="true">·</span>
              <span>Max {selectedAircraft.maxSpeedKt} kt</span>
              <span aria-hidden="true">·</span>
              <span>{REGION_LABELS[activeRegion]}</span>
            </div>
          </div>

          {/* Primary Start Action */}
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartFlight();
            }}
            className="w-full py-3 px-5 bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 font-display font-bold text-base tracking-wide rounded-lg transition-colors cursor-pointer"
          >
            Start Flight
          </button>
        </div>
      </main>

      {/* Bottom Safe-Margin Flat Inline Control Hint with crisp high-contrast backing */}
      <div className="relative z-10 self-start bg-[#070b12]/85 border border-slate-800/80 rounded-md px-3 py-1 text-xs text-slate-200 font-mono-tabular">
        W/S Pitch · A/D Roll · Q/E Yaw · Shift/Ctrl Throttle · C 3D Cockpit · G Gear · F/V Flaps · Z Autopilot · Esc Pause
      </div>
    </div>
  );
}
