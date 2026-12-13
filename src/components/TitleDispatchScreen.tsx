import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import {
  AIRCRAFT_FLEET,
  AircraftId,
  AircraftSpec,
  AVIONICS_STYLE_LABELS,
  getAircraftAvionicsStyle,
  hasAircraftFlightEngineer,
  PROPULSION_LABELS,
  PropulsionClass,
} from '../data/aircraft';
import { getVariantsForAircraft } from '../data/aircraftVariants';
import {
  AIRPORTS,
  AirportSpec,
  getSelectableRunwayEnds,
  REGION_LABELS,
  RegionCode,
  registerDynamicAirport,
  RUNWAY_SURFACE_CODES,
  RunwaySpec,
  searchAirportsLocal,
} from '../data/airports';

import { SpawnMode } from '../sim/flightPhysics';
import { evaluateAutolandCapability } from '../sim/ilsAndMarkers';

interface TitleDispatchScreenProps {
  callsign: string;
  onCallsignChange: (val: string) => void;
  selectedAirport: AirportSpec;
  selectedRunway: RunwaySpec;
  selectedAircraft: AircraftSpec;
  selectedVariantId: string;
  spawnMode: SpawnMode;
  onlineCount: number;
  onSelectAirport: (icao: string, dynamicAirport?: AirportSpec) => void;
  onSelectRunway: (runwayId: string) => void;
  onSelectAircraft: (id: AircraftId) => void;
  onSelectVariant: (variantId: string) => void;
  onSelectSpawnMode: (mode: SpawnMode) => void;
  onStartFlight: () => void;
}

const REGIONS: RegionCode[] = ['VN', 'TH', 'JP', 'UK', 'US', 'EU', 'ME', 'APAC'];
const PROPULSION_ORDER: PropulsionClass[] = ['prop', 'jet', 'military', 'supersonic'];

export function TitleDispatchScreen({
  callsign,
  onCallsignChange,
  selectedAirport,
  selectedRunway,
  selectedAircraft,
  selectedVariantId,
  spawnMode,
  onlineCount,
  onSelectAirport,
  onSelectRunway,
  onSelectAircraft,
  onSelectVariant,
  onSelectSpawnMode,
  onStartFlight,
}: TitleDispatchScreenProps) {
  const autolandCap = evaluateAutolandCapability(selectedAircraft, selectedRunway);
  const selectableRunwayEnds = getSelectableRunwayEnds(selectedAirport);
  const avionicsStyle = getAircraftAvionicsStyle(selectedAircraft);
  const hasFlightEngineer = hasAircraftFlightEngineer(selectedAircraft);
  const variants = getVariantsForAircraft(selectedAircraft.id);
  const activeVariant = variants.find((v) => v.variantId === selectedVariantId) ?? variants[0];
  const [activeRegion, setActiveRegion] = useState<RegionCode>(selectedAirport.region);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AirportSpec[]>([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);

  // Enter / Space starts flight immediately from Title state (unless typing in an input)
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

  // Live worldwide airport search (instant local curated + debounced global OurAirports API)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchingGlobal(false);
      return;
    }
    setSearchResults(searchAirportsLocal(trimmed, 12));
    if (trimmed.length < 2) return;

    let cancelled = false;
    setSearchingGlobal(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/airports?q=${encodeURIComponent(trimmed)}&limit=16`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { airports?: AirportSpec[] };
          if (Array.isArray(data.airports)) {
            setSearchResults(data.airports);
          }
        }
      } catch {
        // Keep local curated results cleanly
      } finally {
        if (!cancelled) setSearchingGlobal(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const displayedAirports = searchQuery.trim()
    ? searchResults
    : AIRPORTS.filter((a) => a.region === activeRegion);

  const startButtonLabel =
    spawnMode === 'gate'
      ? 'Start at Gate (Cold & Dark)'
      : spawnMode === 'approach10nm'
        ? 'Start 10 NM Approach'
        : spawnMode === 'satellite'
          ? 'Launch Satellite View'
          : `Start Takeoff RWY ${selectedRunway.id}`;

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Subtle left-side scrim so left dispatch panel reads crisply while right 65% shows live 3D aircraft & 2026 runway */}
      <div className="fixed inset-y-0 left-0 w-full max-w-[560px] bg-gradient-to-r from-[#070b12]/95 via-[#070b12]/78 to-transparent pointer-events-none" />

      {/* Left-Anchored Flight Dispatch Panel */}
      <main className="relative z-10 w-full max-w-[464px] flex flex-col gap-3 pointer-events-auto my-auto max-h-[calc(100vh-70px)]">
        {/* Custom Inline SVG Emblem + Display Title Lockup */}
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 48 48" className="w-10 h-10 shrink-0" aria-hidden="true">
            <circle cx="24" cy="24" r="21" fill="#0b1322" stroke="#38bdf8" strokeWidth="2" />
            <path
              d="M24 8L27 21L40 26L40 29L27 26.5L26.5 35L31 38L31 40.5L24 38.5L17 40.5L17 38L21.5 35L21 26.5L8 29L8 26L21 21L24 8Z"
              fill="#f8fafc"
            />
            <circle
              cx="24"
              cy="24"
              r="15"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="1"
              strokeDasharray="3 4"
              opacity="0.6"
            />
          </svg>
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-50 leading-none">
              AeroGlobal 3D
            </h1>
            <p className="text-xs text-slate-400 mt-1 font-mono-tabular">
              SharpMap API 3D · Live Online Only · {onlineCount} Pilot{onlineCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {/* Flight Configuration Block (Solid flight-deck surface, zero backdrop-blur) */}
        <div className="bg-[#0c121e]/94 border border-slate-700/60 rounded-xl p-3.5 flex flex-col gap-3 shadow-2xl overflow-y-auto">
          {/* Callsign */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dispatch-callsign" className="text-xs font-semibold text-slate-300 whitespace-nowrap">
              Online Callsign
            </label>
            <input
              id="dispatch-callsign"
              type="text"
              maxLength={10}
              value={callsign}
              onChange={(e) => onCallsignChange(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
              className="w-40 bg-[#070b12] border border-slate-700 rounded-lg px-3 py-1 text-sm font-mono-tabular font-semibold text-sky-300 focus:outline-none focus:border-sky-400"
              placeholder="HVN320"
            />
          </div>

          {/* Worldwide Airport Search + 8 Region Tabs */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Global Airport (AIRAC 2026)</span>
              <span className="text-xs text-sky-300 font-mono-tabular">
                {selectedAirport.icao} · RWY {selectedRunway.id}
              </span>
            </div>

            {/* Live Worldwide ICAO/City Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="global-airport-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any worldwide ICAO, IATA or city (e.g. KJFK, VTBS, RJTT)..."
                className="w-full bg-[#070b12] border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>

            {!searchQuery.trim() && (
              <div className="grid grid-cols-4 gap-1 p-1 bg-[#070b12] rounded-lg border border-slate-800">
                {REGIONS.map((reg) => (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => {
                      setActiveRegion(reg);
                      const first = AIRPORTS.find((a) => a.region === reg);
                      if (first) onSelectAirport(first.icao);
                    }}
                    className={`py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activeRegion === reg
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {reg}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 max-h-[126px] overflow-y-auto pr-0.5">
              {displayedAirports.length === 0 ? (
                <div className="col-span-2 text-center py-3 text-xs text-slate-400 font-mono-tabular">
                  {searchingGlobal ? 'Searching global airports...' : 'No airports matched'}
                </div>
              ) : (
                displayedAirports.map((ap) => (
                  <button
                    key={ap.icao}
                    type="button"
                    onClick={() => {
                      registerDynamicAirport(ap);
                      onSelectAirport(ap.icao, ap);
                    }}
                    className={`text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                      selectedAirport.icao === ap.icao
                        ? 'bg-sky-950/85 border-sky-500 text-slate-50'
                        : 'bg-[#070b12]/80 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="font-mono-tabular text-xs font-bold text-sky-400">{ap.icao}</span>
                      <span className="text-[10px] text-slate-400 truncate">{ap.city}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{ap.name}</div>
                  </button>
                ))
              )}
            </div>

            {/* Active 2026 Runway End selector (BOTH ends selectable!) */}
            <div className="flex items-center gap-2 pt-0.5 min-w-0">
              <label htmlFor="dispatch-runway" className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                Runway End:
              </label>
              <select
                id="dispatch-runway"
                data-testid="dispatch-runway-select"
                value={selectedRunway.id}
                onChange={(e) => onSelectRunway(e.target.value)}
                className="flex-1 min-w-0 w-full truncate bg-[#070b12] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-sky-400"
              >
                {selectableRunwayEnds.map((r) => (
                  <option key={r.id} value={r.id}>
                    RWY {r.id} (opp {r.reciprocalId}) [{RUNWAY_SURFACE_CODES[r.surface]}] · {r.lengthM}m · HDG{' '}
                    {String(r.headingDeg).padStart(3, '0')}°{r.note2026 ? ` (${r.note2026})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 20 Aircraft Fleet Selector grouped by Propulsion Class */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="dispatch-aircraft" className="text-xs font-semibold text-slate-300">
                Aircraft Fleet ({AIRCRAFT_FLEET.length} Models)
              </label>
              <span className="text-[11px] text-sky-300 font-mono-tabular">
                {AVIONICS_STYLE_LABELS[avionicsStyle]}
                {hasFlightEngineer ? ' · F/E Crew' : ''}
              </span>
            </div>
            <select
              id="dispatch-aircraft"
              value={selectedAircraft.id}
              onChange={(e) => onSelectAircraft(e.target.value as AircraftId)}
              className="w-full min-w-0 bg-[#070b12] border border-slate-700 rounded-lg px-3 py-2 text-sm font-medium text-slate-100 focus:outline-none focus:border-sky-400"
            >
              {PROPULSION_ORDER.map((cls) => (
                <optgroup key={cls} label={PROPULSION_LABELS[cls]}>
                  {AIRCRAFT_FLEET.filter((ac) => ac.propulsion === cls).map((ac) => {
                    const av = getAircraftAvionicsStyle(ac);
                    const fe = hasAircraftFlightEngineer(ac) ? ' + F/E' : '';
                    return (
                      <option key={ac.id} value={ac.id}>
                        {ac.name} ({av.toUpperCase()}
                        {fe} · M{ac.maxMach.toFixed(2)})
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>

            {/* Aircraft Family Variant Selector (3-5 Authentic Variants per Model) */}
            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="dispatch-variant" className="text-[11px] font-semibold text-slate-300">
                  Variant ({variants.length} Configurations)
                </label>
                <span className="text-[10px] text-slate-400 truncate max-w-[230px]">
                  {activeVariant?.tagline}
                </span>
              </div>
              <select
                id="dispatch-variant"
                data-testid="dispatch-variant-select"
                value={activeVariant?.variantId ?? selectedVariantId}
                onChange={(e) => onSelectVariant(e.target.value)}
                className="w-full min-w-0 bg-[#070b12] border border-sky-700/70 rounded-lg px-2.5 py-1.5 text-xs font-medium text-sky-100 focus:outline-none focus:border-sky-400"
              >
                {variants.map((v) => (
                  <option key={v.variantId} value={v.variantId}>
                    {v.label} — {v.tagline}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1 max-h-[82px] overflow-y-auto pr-0.5">
                {variants.map((v) => {
                  const isActive = (activeVariant?.variantId ?? selectedVariantId) === v.variantId;
                  const accent = v.overrides.liveryAccent ?? selectedAircraft.liveryAccent;
                  const tail = v.overrides.liveryTail ?? selectedAircraft.liveryTail;
                  return (
                    <button
                      key={v.variantId}
                      type="button"
                      data-testid={`dispatch-variant-${v.variantId}`}
                      onClick={() => onSelectVariant(v.variantId)}
                      className={`text-left px-2 py-1 rounded-md border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                        isActive
                          ? 'bg-sky-950/90 border-sky-400 text-sky-100'
                          : 'bg-[#070b12]/80 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                        style={{ background: `linear-gradient(135deg, ${accent} 50%, ${tail} 50%)` }}
                      />
                      <span className="text-[11px] font-mono-tabular font-semibold truncate">
                        {v.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-tabular">
              <span>Span {selectedAircraft.wingspanM}m</span>
              <span aria-hidden="true">·</span>
              <span>Max {selectedAircraft.maxSpeedKt} kt</span>
              <span aria-hidden="true">·</span>
              <span>M{selectedAircraft.maxMach.toFixed(2)}</span>
              <span aria-hidden="true">·</span>
              <span>{REGION_LABELS[selectedAirport.region]}</span>
            </div>
          </div>

          {/* 4 Flight Start Positions: Runway End, Gate (Cold & Dark + GPU), Approach 10 NM, Satellite View */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono-tabular">
              <span className="font-sans text-xs font-semibold text-slate-300">Start Position</span>
              <span className={autolandCap.supported ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                {spawnMode === 'gate'
                  ? 'Cold & Dark · Call GPU'
                  : spawnMode === 'satellite'
                    ? 'SharpMap Orbital Cam'
                    : autolandCap.supported
                      ? 'ILS CAT III Autoland Ready'
                      : autolandCap.reason}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#070b12] rounded-lg border border-slate-800">
              <button
                type="button"
                data-testid="spawn-mode-runway"
                onClick={() => onSelectSpawnMode('runway')}
                className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  spawnMode === 'runway'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Runway {selectedRunway.id}
              </button>
              <button
                type="button"
                data-testid="spawn-mode-gate"
                onClick={() => onSelectSpawnMode('gate')}
                className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  spawnMode === 'gate'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Gate (Cold &amp; Dark)
              </button>
              <button
                type="button"
                data-testid="spawn-mode-approach10nm"
                onClick={() => onSelectSpawnMode('approach10nm')}
                className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  spawnMode === 'approach10nm'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Approach (10 NM)
              </button>
              <button
                type="button"
                data-testid="spawn-mode-satellite"
                onClick={() => onSelectSpawnMode('satellite')}
                className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  spawnMode === 'satellite'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Satellite View
              </button>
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
            className="w-full py-2.5 px-5 bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 font-display font-bold text-base tracking-wide rounded-lg transition-colors cursor-pointer"
          >
            {startButtonLabel}
          </button>
        </div>
      </main>

      {/* Bottom Safe-Margin Flat Inline Control Hint */}
      <div className="relative z-10 self-start bg-[#070b12]/88 border border-slate-800/80 rounded-md px-3 py-1 text-xs text-slate-200 font-mono-tabular">
        W/S Pitch · A/D Roll · Q/E Yaw · Shift/Ctrl Throttle · C Views (Cockpit/F-E/Window/Satellite) · G Gear · Esc Pause
      </div>
    </div>
  );
}
