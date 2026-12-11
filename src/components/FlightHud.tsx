import {
  Camera,
  ChevronDown,
  ChevronUp,
  FastForward,
  Gamepad2,
  Map as MapIcon,
  MousePointer2,
  Pause,
  Plane,
  Radio,
  Radar,
  Route,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AircraftSpec } from '../data/aircraft';
import { AirportSpec, RunwaySpec } from '../data/airports';
import { FlightControlsInput, WeatherState } from '../sim/flightPhysics';
import { GraphicsQuality } from '../sim/satelliteWorld';
import { CameraMode, HudTelemetrySnapshot, TimeScale } from './FlightCanvas';

export type ActiveDrawer = null | 'atc' | 'flpn' | 'tcas' | 'map' | 'hangar' | 'settings';

interface FlightHudProps {
  callsign: string;
  airport: AirportSpec;
  runway: RunwaySpec;
  aircraft: AircraftSpec;
  weather: WeatherState;
  cameraMode: CameraMode;
  onlineCount: number;
  mpConnected: boolean;
  muted: boolean;
  hudCollapsed: boolean;
  mouseControlEnabled: boolean;
  touchJoystickEnabled: boolean;
  lnavEnabled: boolean;
  timeScale: TimeScale;
  graphicsQuality: GraphicsQuality;
  activeDrawer: ActiveDrawer;
  telemetry: HudTelemetrySnapshot;
  onToggleDrawer: (drawer: ActiveDrawer) => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onToggleHudCollapse: () => void;
  onToggleMouseControl: () => void;
  onToggleTouchJoystick: () => void;
  onToggleLnav: () => void;
  onCycleTimeScale: () => void;
  onControlPatch: (patch: Partial<FlightControlsInput>) => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  cockpit: '3D Cockpit',
  chase: 'Chase Cam',
  wing: 'Wing View',
  tower: 'ATC Tower',
};

export function FlightHud({
  callsign,
  airport,
  runway,
  aircraft,
  weather,
  cameraMode,
  onlineCount,
  mpConnected,
  muted,
  hudCollapsed,
  mouseControlEnabled,
  touchJoystickEnabled,
  lnavEnabled,
  timeScale,
  graphicsQuality,
  activeDrawer,
  telemetry,
  onToggleDrawer,
  onCycleCamera,
  onToggleMute,
  onTogglePause,
  onToggleHudCollapse,
  onToggleMouseControl,
  onToggleTouchJoystick,
  onToggleLnav,
  onCycleTimeScale,
  onControlPatch,
}: FlightHudProps) {
  const { state, controls, tcas, gpws, ils, lnav, solar, mouseDeflection, hoveredControlLabel } =
    telemetry;
  const isTcasWarning = tcas.highestLevel === 'TA' || tcas.highestLevel.startsWith('RA');
  const hasGpwsAlert = gpws.severity !== 'NONE' && !state.crashed;
  const effectiveThrottlePct = Math.round(
    (controls.autothrottle ? state.effectiveThrottle : controls.throttle) * 100,
  );

  // Clamp ILS needle offsets into -1..+1 range for HUD display
  const locPct = Math.max(-1, Math.min(1, ils.locDots / 2.5));
  const gsPct = Math.max(-1, Math.min(1, ils.gsDots / 2.5));

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Subtle Center Mouse-Fly Yoke Reticle (only visible when Mouse Control is ON) */}
      {mouseControlEnabled && !state.crashed && (
        <div
          data-testid="mouse-fly-reticle"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
        >
          <div className="relative w-28 h-28 rounded-full border border-sky-400/35 flex items-center justify-center">
            <div className="w-2 h-2 rounded-full border border-sky-300/70" />
            <div
              style={{
                transform: `translate3d(${mouseDeflection.x * 48}px, ${mouseDeflection.y * 48}px, 0)`,
              }}
              className="absolute w-3 h-3 rounded-full bg-sky-400/90 border border-white"
            />
          </div>
        </div>
      )}

      {/* Top Perimeter Row: Left Flight Strip + Right Utility Controls */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left Flight Telemetry Header */}
        <div className="bg-[#0a101b]/90 border border-slate-700/60 rounded-lg px-3 py-1.5 pointer-events-auto max-w-[660px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular">
            <span className="font-display font-bold text-sm text-sky-400">{callsign}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-slate-100 font-semibold">{aircraft.shortName}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-slate-200">{airport.icao} {runway.id}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className={mpConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {mpConnected ? `Online (${onlineCount})` : 'Local'}
            </span>
            {cameraMode === 'cockpit' && (
              <>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-sky-300 font-semibold" data-testid="hud-tas">
                  {Math.round(state.tasKt)} KT
                </span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-cyan-300 font-semibold" data-testid="hud-gs">
                  GS {Math.round(state.groundSpeedKmh)} km/h
                </span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-emerald-300 font-semibold" data-testid="hud-alt">
                  {Math.round(state.altFt)} FT
                </span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-slate-200 font-semibold" data-testid="hud-km">
                  {state.distanceFlownKm.toFixed(1)} km
                </span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400 font-mono-tabular mt-0.5">
            <span
              data-testid="hud-solar-time"
              className={
                solar.phase === 'NIGHT'
                  ? 'text-indigo-300 font-semibold'
                  : solar.phase === 'GOLDEN' || solar.phase === 'TWILIGHT'
                    ? 'text-amber-300 font-semibold'
                    : 'text-sky-200'
              }
            >
              {solar.localTimeStr} {solar.tzLabel} · {solar.phase}
            </span>
            <span aria-hidden="true">·</span>
            <span>{weather.condition}</span>
            <span aria-hidden="true">·</span>
            <span>Wind {String(Math.round(weather.windDirDeg)).padStart(3, '0')}/{Math.round(weather.windSpeedKt)}kt</span>
            <span aria-hidden="true">·</span>
            <span>QNH {Math.round(weather.qnhHpa)}</span>
            {lnav && lnav.active && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-fuchsia-300">
                  LNAV {lnav.waypointId} ({lnav.distToWpNm.toFixed(1)} NM · XTE {lnav.xteNm >= 0 ? '+' : ''}
                  {lnav.xteNm.toFixed(2)})
                </span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right Tactical Drawers & Utility Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label="Switch Camera View"
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#0a101b]/90 hover:bg-slate-800 border border-slate-700/70 rounded-lg text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span>{CAMERA_LABELS[cameraMode]}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'atc' ? null : 'atc');
            }}
            aria-label="Open ATC Radio"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDrawer === 'atc'
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>ATC</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'flpn' ? null : 'flpn');
            }}
            aria-label="Open Flight Plan and Weather"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDrawer === 'flpn'
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            <span>FLPN</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'map' ? null : 'map');
            }}
            aria-label="Open Live Satellite Map and Flight Trace"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDrawer === 'map'
                ? 'bg-cyan-600 border-cyan-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Map</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'tcas' ? null : 'tcas');
            }}
            aria-label="Open Traffic and TCAS Radar"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isTcasWarning
                ? 'bg-red-600 border-red-400 text-white'
                : activeDrawer === 'tcas'
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>TCAS ({tcas.targets.length})</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'hangar' ? null : 'hangar');
            }}
            aria-label="Open Hangar, Custom GLB, and Render Export"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDrawer === 'hangar'
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Hangar</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="open-settings"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'settings' ? null : 'settings');
            }}
            aria-label="Open Graphics, Solar Time, and MCP Settings"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDrawer === 'settings'
                ? 'bg-amber-600 border-amber-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-100'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            <span className="uppercase">{graphicsQuality}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-1.5 bg-[#0a101b]/90 hover:bg-slate-800 border border-slate-700/70 rounded-lg text-slate-200 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-sky-400" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label="Pause Flight"
            className="p-1.5 bg-[#0a101b]/90 hover:bg-slate-800 border border-slate-700/70 rounded-lg text-slate-200 transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top-Center Independent ILS Localizer / Glideslope Strip (keeps aircraft & horizon unobstructed) */}
      {controls.ilsEnabled && !state.crashed && (
        <div
          data-testid="ils-hud-indicator"
          className="fixed top-[68px] left-1/2 -translate-x-1/2 z-20 bg-[#08101c]/90 border border-fuchsia-500/60 rounded-lg px-3.5 py-1.5 flex flex-col items-center gap-1 font-mono-tabular text-[11px] pointer-events-none"
        >
          <div className="flex items-center gap-2 text-fuchsia-300 font-semibold whitespace-nowrap">
            <span>
              ILS {ils.airportIcao} RWY {ils.runwayId}
            </span>
            <span className="text-slate-400">{ils.ilsFreq}</span>
            <span className="text-sky-300">DME {ils.dmeNm.toFixed(1)} NM</span>
            {ils.locCaptured && <span className="text-emerald-400 font-bold">LOC</span>}
            {ils.gsCaptured && <span className="text-emerald-400 font-bold">G/S</span>}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-400">LOC</span>
              <div className="relative w-24 h-2 bg-slate-900 border border-slate-700 rounded flex items-center justify-center">
                <div className="w-px h-2 bg-slate-400" />
                <div
                  style={{ left: `${50 + locPct * 44}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-fuchsia-400 border border-white"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-400">G/S 3°</span>
              <div className="relative w-20 h-2 bg-slate-900 border border-slate-700 rounded flex items-center justify-center">
                <div className="w-px h-2 bg-slate-400" />
                <div
                  style={{ left: `${50 + gsPct * 44}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-fuchsia-400 border border-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Center Alert Stack (Marker Beacons / GPWS / TCAS / Stall / Overspeed) */}
      <div className="flex flex-col items-center gap-2 my-auto pointer-events-none">
        {/* Marker Beacon Annunciator (OM Blue / MM Amber / IM White) */}
        {ils.markerBeacon && !state.crashed && (
          <div
            data-testid="marker-beacon-badge"
            className={`px-4 py-1.5 rounded-lg border-2 font-display font-bold text-sm tracking-widest animate-pulse ${
              ils.markerBeacon === 'OM'
                ? 'bg-sky-950/95 border-sky-400 text-sky-200'
                : ils.markerBeacon === 'MM'
                  ? 'bg-amber-950/95 border-amber-400 text-amber-200'
                  : 'bg-slate-100/95 border-white text-slate-950'
            }`}
          >
            {ils.markerBeacon === 'OM'
              ? 'OM · OUTER MARKER'
              : ils.markerBeacon === 'MM'
                ? 'MM · MIDDLE MARKER'
                : 'IM · INNER MARKER'}
          </div>
        )}

        {hasGpwsAlert && (
          <div
            role="alert"
            data-testid="gpws-banner"
            className={`px-5 py-2 rounded-lg border-2 font-display font-bold text-sm sm:text-base tracking-wider ${
              gpws.severity === 'WARNING'
                ? 'bg-red-950/95 border-red-500 text-red-100'
                : gpws.severity === 'CAUTION'
                  ? 'bg-amber-950/95 border-amber-500 text-amber-100'
                  : 'bg-[#082032]/95 border-cyan-400 text-cyan-100'
            }`}
          >
            GPWS · {gpws.text}
          </div>
        )}

        {isTcasWarning && (
          <div
            role="alert"
            className={`px-5 py-2 rounded-lg border-2 font-display font-bold text-sm sm:text-base tracking-wider ${
              tcas.highestLevel.startsWith('RA')
                ? 'bg-red-950/95 border-red-500 text-red-100'
                : 'bg-amber-950/95 border-amber-500 text-amber-100'
            }`}
          >
            TCAS {tcas.highestLevel.startsWith('RA') ? 'RA' : 'TA'} · {tcas.advisoryText}
            {tcas.closestTarget && (
              <span className="ml-2 font-mono-tabular text-xs opacity-90">
                ({tcas.closestTarget.callsign} {tcas.closestTarget.distanceNm} NM /{' '}
                {tcas.closestTarget.relAltFt >= 0 ? '+' : ''}
                {tcas.closestTarget.relAltFt} ft)
              </span>
            )}
          </div>
        )}

        {state.stalling && !state.crashed && (
          <div className="px-4 py-1.5 rounded bg-red-950/92 border border-red-500 font-display font-bold text-sm text-red-200">
            STALL WARNING · LOWER NOSE & INCREASE THRUST
          </div>
        )}

        {state.overspeed && !state.crashed && (
          <div className="px-4 py-1.5 rounded bg-amber-950/92 border border-amber-500 font-display font-bold text-sm text-amber-200">
            OVERSPEED · REDUCE THROTTLE
          </div>
        )}
      </div>

      {/* Bottom Consolidated Control Dock + Telemetry Strip */}
      <div className="flex flex-col items-center gap-2">
        {/* 3D Cockpit Interactive Hover Cue */}
        {cameraMode === 'cockpit' && hoveredControlLabel && (
          <div className="px-3 py-1 bg-[#0a101b]/95 border border-sky-500/60 rounded text-xs font-mono-tabular text-sky-300">
            {hoveredControlLabel}
          </div>
        )}

        {/* Primary Flight Instruments Strip (external cameras) */}
        {cameraMode !== 'cockpit' && (
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-5 px-4 py-1.5 bg-[#0a101b]/88 border border-slate-700/60 rounded-lg font-mono-tabular">
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">TAS / MACH</span>
              <span className="text-base sm:text-lg font-bold text-sky-300 leading-tight" data-testid="hud-tas">
                {Math.round(state.tasKt)} <span className="text-[10px] font-normal text-slate-400">KT</span>{' '}
                <span className="text-[11px] text-amber-300">M{state.mach.toFixed(2)}</span>
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">GROUND SPD</span>
              <span className="text-base sm:text-lg font-bold text-cyan-300 leading-tight" data-testid="hud-gs">
                {Math.round(state.groundSpeedKmh)}{' '}
                <span className="text-[10px] font-normal text-slate-400">km/h</span>
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">ALT</span>
              <span className="text-base sm:text-lg font-bold text-emerald-300 leading-tight" data-testid="hud-alt">
                {Math.round(state.altFt)} <span className="text-[10px] font-normal text-slate-400">FT</span>
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">HDG</span>
              <span className="text-base sm:text-lg font-bold text-slate-100 leading-tight">
                {String(Math.round(state.headingDeg)).padStart(3, '0')}°
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">V/S</span>
              <span className="text-sm font-semibold text-slate-200 leading-tight">
                {state.vsFpm >= 0 ? '+' : ''}
                {Math.round(state.vsFpm)}
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">DIST</span>
              <span className="text-sm font-semibold text-emerald-200 leading-tight" data-testid="hud-km">
                {state.distanceFlownKm.toFixed(1)} km
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">ENG N1</span>
              <span className="text-sm font-semibold text-amber-300 leading-tight">{Math.round(state.engineN1Pct)}%</span>
            </div>
          </div>
        )}

        {/* Collapsible Flight Controls Dock */}
        <div className="flex flex-col items-center pointer-events-auto max-w-[96vw]">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleHudCollapse();
            }}
            className="flex items-center gap-1 px-3 py-0.5 bg-[#0a101b]/90 border border-b-0 border-slate-700/70 rounded-t-md text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            {hudCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{hudCollapsed ? 'Show Controls' : 'Hide Controls'}</span>
          </button>

          {!hudCollapsed && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 bg-[#0a101b]/92 border border-slate-700/70 rounded-lg">
              {/* Throttle Slider */}
              <div className="flex items-center gap-1.5">
                <label htmlFor="hud-throttle" className="text-[11px] font-semibold text-slate-300">
                  THR
                </label>
                <input
                  id="hud-throttle"
                  type="range"
                  min={0}
                  max={100}
                  value={effectiveThrottlePct}
                  onChange={(e) => {
                    const thr = Number(e.target.value) / 100;
                    onControlPatch({
                      throttle: thr,
                      autothrottle: false,
                      ...(thr > 0.25 ? { parkingBrake: false } : {}),
                    });
                  }}
                  className="w-20 sm:w-24 accent-sky-400 cursor-pointer"
                />
                <span className="text-xs font-mono-tabular text-sky-300 w-9">
                  {effectiveThrottlePct}%
                </span>
              </div>

              <div className="h-5 w-px bg-slate-700 hidden sm:block" />

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ gearDown: !controls.gearDown });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.gearDown
                    ? 'bg-emerald-700/90 text-white border border-emerald-500'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                GEAR {controls.gearDown ? 'DN' : 'UP'}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ flaps: ((controls.flaps + 1) % 4) as 0 | 1 | 2 | 3 });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.flaps > 0
                    ? 'bg-sky-700/90 text-white border border-sky-500'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                FLAPS {controls.flaps * 10}°
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ speedbrake: !controls.speedbrake });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.speedbrake
                    ? 'bg-amber-700/90 text-white border border-amber-500'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                SPLR
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ parkingBrake: !controls.parkingBrake });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.parkingBrake
                    ? 'bg-red-700/90 text-white border border-red-500'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                BRK
              </button>

              <div className="h-5 w-px bg-slate-700 hidden sm:block" />

              {/* Independent Autopilot (Pitch/Roll/Alt) */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-ap"
                onClick={(e) => {
                  e.currentTarget.blur();
                  const nextAp = !controls.autopilot;
                  onControlPatch({
                    autopilot: nextAp,
                    ...(nextAp
                      ? {
                          apTargetHeadingDeg: Math.round(state.headingDeg),
                          apTargetAltFt: Math.max(3000, Math.round(state.altFt / 500) * 500),
                        }
                      : {}),
                  });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.autopilot
                    ? 'bg-emerald-600 text-white border border-emerald-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                AP {controls.autopilot ? 'ON' : 'OFF'}
              </button>

              {/* Independent Autothrottle (Speed Hold only) */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-at"
                onClick={(e) => {
                  e.currentTarget.blur();
                  const nextAt = !controls.autothrottle;
                  onControlPatch({
                    autothrottle: nextAt,
                    ...(nextAt
                      ? {
                          apTargetSpeedKt: Math.max(
                            Math.round(aircraft.stallSpeedKt + 30),
                            Math.min(aircraft.maxSpeedKt, Math.round(state.tasKt > 180 ? state.tasKt : aircraft.cruiseSpeedKt)),
                          ),
                        }
                      : {}),
                  });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.autothrottle
                    ? 'bg-cyan-600 text-white border border-cyan-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                A/T {controls.autothrottle ? `${Math.round(controls.apTargetSpeedKt)}` : 'OFF'}
              </button>

              {/* Independent LNAV (Route Cross-Track Guidance) */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-lnav"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleLnav();
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  lnavEnabled
                    ? 'bg-fuchsia-700 text-white border border-fuchsia-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                LNAV
              </button>

              {/* Independent ILS (LOC + 3° Glideslope + Marker Beacons) */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-ils"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ ilsEnabled: !controls.ilsEnabled });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.ilsEnabled
                    ? 'bg-violet-600 text-white border border-violet-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                ILS
              </button>

              <div className="h-5 w-px bg-slate-700 hidden sm:block" />

              {/* Timelapse Speed (1x / 2x / 5x / 10x / 20x) [T] */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-timelapse"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleTimeScale();
                }}
                aria-label="Cycle Timelapse Speed"
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  timeScale > 1
                    ? 'bg-amber-600 text-white border border-amber-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>{timeScale}x</span>
              </button>

              {/* Mouse Control Flight Yoke Switch [Y] */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-mouse-fly"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMouseControl();
                }}
                aria-label="Toggle Mouse Control Flight Mode"
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  mouseControlEnabled
                    ? 'bg-sky-600 text-white border border-sky-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                <span>MOUSE</span>
              </button>

              {/* Touchscreen Virtual Joystick Switch */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-touch-stick"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleTouchJoystick();
                }}
                aria-label="Toggle Touchscreen Virtual Joystick"
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  touchJoystickEnabled
                    ? 'bg-cyan-600 text-white border border-cyan-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>STICK</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
