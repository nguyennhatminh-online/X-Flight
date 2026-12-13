import { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  FastForward,
  Gamepad2,
  Hand,
  LifeBuoy,
  Lightbulb,
  Map as MapIcon,
  MousePointer2,
  Pause,
  Plane,
  Radio,
  Radar,
  Route,
  Settings,
  Thermometer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AircraftSpec, getAircraftAvionicsStyle, hasAircraftFlightEngineer } from '../data/aircraft';
import { AirportSpec, RunwaySpec } from '../data/airports';
import {
  computePassengerWindowTouchFeel,
  CONCORDE_NOSE_MODES,
  ConcordeNoseMode,
  convertAltitudeValue,
  convertBaroPressureValue,
  convertDistanceValue,
  convertSpeedValue,
  convertVerticalSpeedValue,
  getAircraftCapabilities,
  getConcordeNoseKinematics,
  getUnitLabels,
  UnitSystem,
} from '../sim/aircraftSystems';
import {
  AircraftLightsState,
  createDefaultAircraftLights,
  FlightControlsInput,
  WeatherState,
} from '../sim/flightPhysics';
import { haversineNm, initialBearingDeg } from '../sim/navigation';
import { GraphicsQuality } from '../sim/satelliteWorld';
import { TrafficContact } from '../sim/tcas';
import { WaterDistressPing } from '../sim/waterRescue';
import { CameraMode, HudTelemetrySnapshot, TimeScale } from './FlightCanvas';
import { RollingDigitalReadout } from './RollingDigitalReadout';

export type ActiveDrawer = null | 'atc' | 'flpn' | 'tcas' | 'map' | 'hangar' | 'settings';

interface FlightHudProps {
  callsign: string;
  selfId: string | null;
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
  unitSystem: UnitSystem;
  activeDrawer: ActiveDrawer;
  boardedContact: TrafficContact | null;
  distressPings: WaterDistressPing[];
  telemetry: HudTelemetrySnapshot;
  onToggleDrawer: (drawer: ActiveDrawer) => void;
  onCycleCamera: () => void;
  onSelectCamera: (mode: CameraMode) => void;
  onLeaveBoardedPilot: () => void;
  onRescuePilot: (targetPilotId: string) => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onToggleHudCollapse: () => void;
  onToggleMouseControl: () => void;
  onToggleTouchJoystick: () => void;
  onToggleLnav: () => void;
  onToggleUnitSystem: () => void;
  onCycleTimeScale: () => void;
  onResetCockpitView: () => void;
  onControlPatch: (patch: Partial<FlightControlsInput>) => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  cockpit: '3D Cockpit',
  engineer: 'F/E Seat',
  window: 'Window View',
  chase: 'Chase Cam',
  wing: 'Wing View',
  tower: 'ATC Tower',
  satellite: 'Satellite',
};

export function FlightHud({
  callsign,
  selfId,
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
  unitSystem,
  activeDrawer,
  boardedContact,
  distressPings,
  telemetry,
  onToggleDrawer,
  onCycleCamera,
  onSelectCamera,
  onLeaveBoardedPilot,
  onRescuePilot,
  onToggleMute,
  onTogglePause,
  onToggleHudCollapse,
  onToggleMouseControl,
  onToggleTouchJoystick,
  onToggleLnav,
  onToggleUnitSystem,
  onCycleTimeScale,
  onResetCockpitView,
  onControlPatch,
}: FlightHudProps) {
  const [lightsOpen, setLightsOpen] = useState(false);
  const [windowTouched, setWindowTouched] = useState(false);

  const {
    state,
    controls,
    tcas,
    gpws,
    ils,
    lnav,
    solar,
    conflict,
    cockpitLookOffset,
    mouseDeflection,
    hoveredControlLabel,
    impactBanner,
  } = telemetry;
  const avionicsStyle = getAircraftAvionicsStyle(aircraft);
  const hasFlightEngineer = hasAircraftFlightEngineer(aircraft);
  const sysCaps = getAircraftCapabilities(aircraft);
  const unitLabels = getUnitLabels(unitSystem);
  const activeBaroHpa = state.baroStd ? 1013.25 : (state.baroSettingHpa || weather.qnhHpa || 1013);
  const baroDisplayVal = convertBaroPressureValue(activeBaroHpa, unitSystem);
  const baroDrumMode = unitSystem === 'metric' ? 'baro_mb_1' : 'baro_inhg_001';
  const ownAglFt = Math.max(0, state.aglFt);
  const raInRange = ownAglFt <= 2500;
  const raDisplayVal = convertAltitudeValue(ownAglFt, unitSystem);
  const cabAltDisplayVal = convertAltitudeValue(Math.max(0, state.cabinAltFt), unitSystem);
  const activeConcordeMode: ConcordeNoseMode = controls.concordeNoseMode ?? state.concordeNoseMode ?? '5';
  const windowTouchFeel = (() => {
    if (boardedContact) {
      const estOat = Math.max(-56.5, 15 - boardedContact.altFt * 0.00198);
      const estMach = boardedContact.mach ?? boardedContact.speedKt / 620;
      const estSkin = (estOat + 273.15) * (1 + 0.89 * 0.2 * estMach * estMach) - 273.15;
      return computePassengerWindowTouchFeel({
        skinTempC: estSkin,
        oatC: estOat,
        mach: estMach,
        altFt: boardedContact.altFt,
        maxSkinTempC: 155,
        cabinPressurized: true,
        packsOn: true,
      });
    }
    return computePassengerWindowTouchFeel({
      skinTempC: state.skinTempC,
      oatC: state.oatC,
      mach: state.mach,
      altFt: state.altFt,
      maxSkinTempC: state.maxSkinTempC,
      cabinPressurized: state.pressStatus !== 'UNPRESSURIZED',
      packsOn: controls.packsOn ?? true,
    });
  })();
  const isTcasWarning = tcas.highestLevel === 'TA' || tcas.highestLevel.startsWith('RA');
  const hasGpwsAlert = gpws.severity !== 'NONE' && !state.crashed && !state.waterDitched;
  const showGroundOps =
    !boardedContact &&
    !state.crashed &&
    !state.waterDitched &&
    state.onGround &&
    (state.coldAndDark || !state.enginesRunning || state.gpuConnected || state.apuRunning);
  const effectiveThrottlePct = Math.round(
    (controls.autothrottle ? state.effectiveThrottle : controls.throttle) * 100,
  );
  const activeLights: AircraftLightsState = controls.lights ?? createDefaultAircraftLights(state.coldAndDark);
  const anyLightsOn =
    activeLights.landing ||
    activeLights.taxi ||
    activeLights.strobe ||
    activeLights.beacon ||
    activeLights.nav ||
    activeLights.wingLogo;

  const toggleLightKey = (key: keyof AircraftLightsState) => {
    onControlPatch({
      lights: {
        ...activeLights,
        [key]: !activeLights[key],
      },
    });
  };

  const setAllLights = (enabled: boolean) => {
    onControlPatch({
      lights: {
        landing: enabled,
        taxi: enabled,
        strobe: enabled,
        beacon: enabled,
        nav: enabled,
        wingLogo: enabled,
        cabinPanel: enabled,
      },
    });
  };

  const formatCountdown = (expiresAtMs: number | null) => {
    if (!expiresAtMs) return '05:00';
    const remSec = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
    const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
    const ss = String(remSec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const otherDistressPings = distressPings.filter((p) => p.pilotId !== selfId);

  // Clamp ILS needle offsets into -1..+1 range for HUD display
  const locPct = Math.max(-1, Math.min(1, ils.locDots / 2.5));
  const gsPct = Math.max(-1, Math.min(1, ils.gsDots / 2.5));

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Subtle Non-Blocking Glass Thermal Rim Cue when touching the Passenger Window in Window View */}
      {windowTouched && cameraMode === 'window' && !state.crashed && (
        <div
          data-testid="window-thermal-rim"
          className={`fixed inset-0 pointer-events-none z-10 border-[6px] transition-opacity duration-300 ${
            windowTouchFeel.accentColor === 'red'
              ? 'border-red-500/70'
              : windowTouchFeel.accentColor === 'orange'
                ? 'border-orange-400/65'
                : windowTouchFeel.accentColor === 'amber'
                  ? 'border-amber-400/55'
                  : windowTouchFeel.accentColor === 'cyan'
                    ? 'border-cyan-300/65'
                    : windowTouchFeel.accentColor === 'sky'
                      ? 'border-sky-300/50'
                      : 'border-slate-300/35'
          }`}
        />
      )}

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
        <div className="bg-[#0a101b]/90 border border-slate-700/60 rounded-lg px-2.5 py-1.5 pointer-events-auto max-w-[575px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular">
            <span className="font-display font-bold text-sm text-sky-400">{callsign}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-slate-100 font-semibold">{aircraft.shortName}</span>
            <span className="text-[10px] text-amber-300/90 uppercase">{avionicsStyle}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-slate-200">{airport.icao} {runway.id}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className={mpConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {mpConnected ? `Online (${onlineCount})` : 'Connecting...'}
            </span>
            {cameraMode === 'cockpit' && (
              <>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <RollingDigitalReadout
                  value={convertSpeedValue(state.tasKt, unitSystem)}
                  mode="ias_1"
                  suffix={unitLabels.speed}
                  testId="hud-tas"
                  className="text-sky-300 font-semibold text-[11px]"
                />
                <span className="text-slate-500" aria-hidden="true">·</span>
                <RollingDigitalReadout
                  value={convertAltitudeValue(state.altFt, unitSystem)}
                  mode="altimeter_20"
                  suffix={unitLabels.altitude}
                  testId="hud-alt"
                  className="text-emerald-300 font-semibold text-[11px]"
                />
                <span className="text-slate-500" aria-hidden="true">·</span>
                {raInRange ? (
                  <RollingDigitalReadout
                    value={raDisplayVal}
                    mode="radio_alt_1"
                    prefix="RA"
                    suffix={unitLabels.altitude}
                    testId="hud-ra"
                    className={`font-semibold text-[11px] ${ownAglFt < 400 ? 'text-amber-300' : 'text-lime-300'}`}
                  />
                ) : (
                  <span data-testid="hud-ra" className="text-slate-400 font-semibold text-[11px]">
                    RA ---
                  </span>
                )}
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-slate-200 font-semibold" data-testid="hud-km">
                  {convertDistanceValue(state.distanceFlownNm, unitSystem).toFixed(1)} {unitLabels.distance}
                </span>
              </>
            )}
            {state.hullIntegrityPct < 100 && !state.crashed && (
              <>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span
                  data-testid="hud-hull"
                  className={
                    state.hullIntegrityPct < 45
                      ? 'text-red-400 font-bold'
                      : 'text-amber-300 font-semibold'
                  }
                >
                  HULL {Math.round(state.hullIntegrityPct)}%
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
            <span data-testid="hud-oat" className={state.oatC < -25 ? 'text-cyan-300' : 'text-slate-200'}>
              OAT {Math.round(state.oatC)}°C
            </span>
            <span aria-hidden="true">·</span>
            <span
              data-testid="hud-skin-temp"
              className={
                state.skinThermalRatio >= 0.92
                  ? 'text-red-400 font-bold animate-pulse'
                  : state.skinTempWarning
                    ? 'text-amber-300 font-semibold'
                    : 'text-slate-300'
              }
            >
              SKIN {Math.round(state.skinTempC)}°C
            </span>
            {cameraMode !== 'window' && !state.crashed && !state.waterDitched && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="btn-touch-window-quick"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setWindowTouched((v) => !v);
                  }}
                  aria-label="Touch Passenger Window to Feel Temperature"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                    windowTouched
                      ? 'bg-sky-600/90 border-sky-300 text-white'
                      : 'bg-slate-800/80 hover:bg-slate-700 border-slate-600/80 text-sky-200'
                  }`}
                >
                  <Hand className="w-3 h-3" />
                  <span>Touch Window</span>
                </button>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span data-testid="hud-baro" className={`inline-flex items-center gap-1 ${state.baroStd ? 'text-cyan-300 font-semibold' : 'text-slate-200'}`}>
              <span>{state.baroStd ? 'STD' : 'BARO'}</span>
              <RollingDigitalReadout
                value={baroDisplayVal}
                mode={baroDrumMode}
                suffix={unitLabels.pressure}
                className="text-[11px]"
              />
            </span>
            {state.pressStatus !== 'UNPRESSURIZED' && (
              <>
                <span aria-hidden="true">·</span>
                <span data-testid="hud-cabin-alt" className="text-sky-200">
                  CAB {Math.round(cabAltDisplayVal)} {unitLabels.altitude}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  data-testid="hud-press-diff"
                  className={
                    state.pressStatus === 'CRITICAL_OVERPRESS'
                      ? 'text-red-400 font-bold animate-pulse'
                      : state.pressStatus === 'HIGH_DIFF'
                        ? 'text-amber-300 font-semibold'
                        : 'text-emerald-300'
                  }
                >
                  ΔP {(Math.abs(state.pressDiffPsi) < 0.05 ? 0 : state.pressDiffPsi).toFixed(1)} PSI
                </span>
              </>
            )}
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
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-end gap-1 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            data-testid="cycle-camera"
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label="Switch Camera View"
            className="flex items-center gap-1 px-1.5 py-1.5 bg-[#0a101b]/90 hover:bg-slate-800 border border-slate-700/70 rounded-lg text-[11px] font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span>{CAMERA_LABELS[cameraMode]}</span>
          </button>

          {hasFlightEngineer && !boardedContact && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="cam-engineer"
              onClick={(e) => {
                e.currentTarget.blur();
                onSelectCamera(cameraMode === 'engineer' ? 'cockpit' : 'engineer');
              }}
              className={`px-1.5 py-1.5 border rounded-lg text-[11px] font-semibold font-mono-tabular transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'engineer'
                  ? 'bg-amber-600 border-amber-400 text-white'
                  : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-amber-300'
              }`}
            >
              F/E
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="cam-window"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectCamera(cameraMode === 'window' ? 'cockpit' : 'window');
            }}
            className={`px-1.5 py-1.5 border rounded-lg text-[11px] font-semibold font-mono-tabular transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cameraMode === 'window'
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-slate-200'
            }`}
          >
            WIN
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="cam-satellite"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectCamera(cameraMode === 'satellite' ? 'chase' : 'satellite');
            }}
            className={`px-1.5 py-1.5 border rounded-lg text-[11px] font-semibold font-mono-tabular transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cameraMode === 'satellite'
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-emerald-300'
            }`}
          >
            SAT
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer(activeDrawer === 'atc' ? null : 'atc');
            }}
            aria-label="Open ATC Radio"
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            data-testid="toggle-unit-system"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleUnitSystem();
            }}
            aria-label="Switch Metric or Standard Units"
            className={`px-1.5 py-1.5 border rounded-lg text-[11px] font-semibold font-mono-tabular transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              unitSystem === 'metric'
                ? 'bg-emerald-700 border-emerald-400 text-white'
                : 'bg-[#0a101b]/90 hover:bg-slate-800 border-slate-700/70 text-cyan-300'
            }`}
          >
            {unitSystem === 'metric' ? 'METRIC' : 'STD'}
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
            className={`flex items-center gap-1 px-2 py-1.5 border rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            {muted ? <VolumeX className="w-3.5 h-3.5 text-slate-400" /> : <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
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
            <Pause className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Top-Center Independent ILS Localizer / Glideslope / PAPI / Marker Beacons / CAT III Autoland Strip */}
      {controls.ilsEnabled && !state.crashed && (
        <div
          data-testid="ils-hud-indicator"
          className="fixed top-[84px] left-1/2 -translate-x-1/2 z-20 bg-[#08101c]/92 border border-fuchsia-500/60 rounded-lg px-3.5 py-1.5 flex flex-col items-center gap-1 font-mono-tabular text-[11px] pointer-events-none"
        >
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-fuchsia-300 font-semibold whitespace-nowrap">
            <span>
              ILS {ils.airportIcao} RWY {ils.runwayId}
            </span>
            <span className="text-slate-400">{ils.ilsFreq}</span>
            <span className="text-sky-300">DME {ils.dmeNm.toFixed(1)} NM</span>
            {ils.locCaptured && <span className="text-emerald-400 font-bold">LOC</span>}
            {ils.gsCaptured && <span className="text-emerald-400 font-bold">G/S</span>}
            {/* CAT III Autoland FMA Annunciator */}
            <span
              data-testid="ils-autoland-fma"
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                ils.autolandPhase === 'FLARE'
                  ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/70'
                  : ils.autolandPhase === 'ROLLOUT' || ils.autolandPhase === 'COMPLETE'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/70'
                    : ils.autolandPhase === 'LAND_3' || ils.autolandPhase === 'LAND_ARMED'
                      ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/60'
                      : ils.autolandPhase === 'UNAVAILABLE'
                        ? 'bg-amber-950/90 text-amber-300 border border-amber-500/60'
                        : 'bg-slate-800 text-slate-300 border border-slate-600'
              }`}
            >
              {ils.autolandPhase === 'FLARE'
                ? 'CAT III FLARE'
                : ils.autolandPhase === 'ROLLOUT'
                  ? 'CAT III ROLLOUT'
                  : ils.autolandPhase === 'COMPLETE'
                    ? 'AUTOLAND COMPLETE'
                    : ils.autolandPhase === 'LAND_3'
                      ? 'CAT III LAND 3'
                      : ils.autolandPhase === 'LAND_ARMED'
                        ? 'AUTOLAND ARMED'
                        : ils.autolandPhase === 'UNAVAILABLE'
                          ? ils.autolandReason
                          : 'AUTOLAND STBY'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            {/* Localizer Bar */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-400">LOC</span>
              <div className="relative w-20 h-2 bg-slate-900 border border-slate-700 rounded flex items-center justify-center">
                <div className="w-px h-2 bg-slate-400" />
                <div
                  style={{ left: `${50 + locPct * 44}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-fuchsia-400 border border-white"
                />
              </div>
            </div>

            {/* Glideslope Bar */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-400">G/S 3°</span>
              <div className="relative w-18 h-2 bg-slate-900 border border-slate-700 rounded flex items-center justify-center">
                <div className="w-px h-2 bg-slate-400" />
                <div
                  style={{ left: `${50 + gsPct * 44}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-fuchsia-400 border border-white"
                />
              </div>
            </div>

            {/* Live 4-Unit Optical PAPI Readout */}
            <div
              data-testid="ils-papi-indicator"
              className="flex items-center gap-1 border-l border-slate-700/80 pl-2.5"
            >
              <span className="text-[10px] text-slate-400">PAPI</span>
              <div className="flex items-center gap-0.5 bg-slate-950 border border-slate-700 rounded px-1 py-0.5">
                {ils.papi.lamps.map((lamp, idx) => (
                  <span
                    key={idx}
                    className={`w-2 h-2 rounded-full ${
                      lamp === 'WHITE' ? 'bg-slate-50' : 'bg-red-500'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[10px] text-slate-300">{ils.papi.glideAngleDeg.toFixed(1)}°</span>
            </div>

            {/* OM / MM / IM Marker Beacons Status */}
            <div
              data-testid="ils-markers-bar"
              className="flex items-center gap-1 border-l border-slate-700/80 pl-2.5 text-[10px]"
            >
              <span
                className={`px-1 rounded font-bold ${
                  ils.markerBeacon === 'OM'
                    ? 'bg-sky-500 text-slate-950 animate-pulse'
                    : ils.markers.omPassed
                      ? 'bg-sky-950/70 text-sky-400/70 border border-sky-700/50'
                      : 'bg-slate-900 text-slate-400 border border-slate-700'
                }`}
              >
                OM{!ils.markers.omPassed && ils.markers.omDistNm > 0 ? ` ${ils.markers.omDistNm.toFixed(1)}` : ''}
              </span>
              <span
                className={`px-1 rounded font-bold ${
                  ils.markerBeacon === 'MM'
                    ? 'bg-amber-400 text-slate-950 animate-pulse'
                    : ils.markers.mmPassed
                      ? 'bg-amber-950/70 text-amber-400/70 border border-amber-700/50'
                      : 'bg-slate-900 text-slate-400 border border-slate-700'
                }`}
              >
                MM
              </span>
              <span
                className={`px-1 rounded font-bold ${
                  ils.markerBeacon === 'IM'
                    ? 'bg-white text-slate-950 animate-pulse'
                    : ils.markers.imPassed
                      ? 'bg-slate-700/80 text-slate-200 border border-slate-500'
                      : 'bg-slate-900 text-slate-400 border border-slate-700'
                }`}
              >
                IM
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Boarded Another Live Online Player's Aircraft Banner */}
      {boardedContact && (
        <div
          data-testid="boarded-banner"
          className="fixed top-[72px] left-1/2 -translate-x-1/2 z-30 bg-[#071626]/95 border border-sky-400/80 rounded-lg px-3.5 py-1.5 flex flex-wrap items-center gap-2 font-mono-tabular text-xs pointer-events-auto shadow-xl"
        >
          <span className="text-sky-300 font-bold">
            PASSENGER ON {boardedContact.callsign} ({boardedContact.aircraftId.toUpperCase()})
          </span>
          <span className="text-slate-300">
            {Math.round(boardedContact.speedKt)} KT · {Math.round(boardedContact.altFt)} FT
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSelectCamera('window')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                cameraMode === 'window' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-200'
              }`}
            >
              Window
            </button>
            <button
              type="button"
              onClick={() => onSelectCamera('cockpit')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                cameraMode === 'cockpit' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-200'
              }`}
            >
              Jumpseat
            </button>
            <button
              type="button"
              onClick={() => onSelectCamera('chase')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                cameraMode === 'chase' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-200'
              }`}
            >
              Chase
            </button>
            <button
              type="button"
              data-testid="btn-disembark"
              onClick={onLeaveBoardedPilot}
              className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
            >
              Disembark
            </button>
          </div>
        </div>
      )}

      {/* Non-Blocking Top-Right Notification Stack (ZERO center-screen obstructions!) */}
      <div
        data-testid="top-right-notifications"
        className={`fixed top-[56px] z-30 flex flex-col items-end gap-1.5 w-[310px] max-w-[82vw] pointer-events-none transition-all ${
          activeDrawer ? 'right-[408px] hidden sm:flex' : 'right-3 sm:right-4'
        }`}
      >
        {/* Ownship Water Ditching SAR Countdown Card */}
        {state.waterDitched && !state.crashed && (
          <div
            role="alert"
            data-testid="water-ditch-banner"
            className="w-full px-3 py-2 rounded-lg border border-orange-400/90 bg-[#1a0d05]/95 text-orange-100 shadow-lg pointer-events-auto"
          >
            <div className="flex items-center justify-between gap-2 font-display font-bold text-xs">
              <span className="flex items-center gap-1.5 text-orange-300">
                <LifeBuoy className="w-3.5 h-3.5 text-orange-400 animate-spin" />
                WATER DITCH · SAR PING
              </span>
              <span className="font-mono-tabular text-sm text-amber-300" data-testid="water-ditch-timer">
                {formatCountdown(state.waterRescueExpiresMs)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] font-mono-tabular text-slate-200">
              <span>Độ sâu: <strong className="text-cyan-300">{Math.round(state.waterDepthM)}m</strong></span>
              <span className="truncate max-w-[160px] text-slate-400">{state.waterSeaZone || 'Open Sea'}</span>
            </div>
            <p className="mt-1 text-[10px] text-orange-200/85 leading-snug">
              Đã ping vị trí SOS cho máy bay khác tới vớt. Hết 5 phút sẽ tính là crash bình thường.
            </p>
          </div>
        )}

        {/* Other Online Pilots' Active Water Ditching MAYDAY SAR Pings */}
        {otherDistressPings.map((ping) => {
          const distNm = haversineNm(state.lat, state.lon, ping.lat, ping.lon);
          const brg = Math.round(initialBearingDeg(state.lat, state.lon, ping.lat, ping.lon));
          const inManualRescueRange = distNm <= 1.65 && !state.crashed && !state.waterDitched;
          return (
            <div
              key={ping.pilotId}
              data-testid={`sar-ping-${ping.pilotId}`}
              className="w-full px-3 py-2 rounded-lg border border-amber-400/85 bg-[#191107]/95 text-amber-100 shadow-lg pointer-events-auto"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular">
                <span className="font-display font-bold text-amber-300 flex items-center gap-1">
                  <LifeBuoy className="w-3.5 h-3.5 text-orange-400" />
                  SOS {ping.callsign}
                </span>
                <span className="text-orange-300 font-bold">{formatCountdown(ping.expiresAtMs)}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono-tabular text-slate-300">
                <span>
                  {distNm.toFixed(1)} NM · BRG {String(brg).padStart(3, '0')}°
                </span>
                <span className="text-cyan-300">Depth {Math.round(ping.waterDepthM)}m</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400 truncate">{ping.seaZoneName}</span>
                {inManualRescueRange ? (
                  <button
                    type="button"
                    data-testid={`btn-rescue-${ping.pilotId}`}
                    onClick={() => onRescuePilot(ping.pilotId)}
                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-[10px] cursor-pointer"
                  >
                    VỚT / RESCUE
                  </button>
                ) : (
                  <span className="text-[10px] text-amber-300/80 font-mono-tabular">Fly &lt;0.85 NM</span>
                )}
              </div>
            </div>
          );
        })}

        {/* Passenger Window Touch Thermal Sensation Card (non-blocking top-right stack) */}
        {windowTouched && !state.crashed && (
          <div
            data-testid="window-touch-card"
            className={`w-full px-3 py-2.5 rounded-lg border shadow-xl pointer-events-auto ${
              windowTouchFeel.accentColor === 'red'
                ? 'bg-[#1c0709]/95 border-red-400/90 text-red-100'
                : windowTouchFeel.accentColor === 'orange'
                  ? 'bg-[#1b0e05]/95 border-orange-400/90 text-orange-100'
                  : windowTouchFeel.accentColor === 'amber'
                    ? 'bg-[#1a1306]/95 border-amber-400/85 text-amber-100'
                    : windowTouchFeel.accentColor === 'cyan'
                      ? 'bg-[#051824]/95 border-cyan-400/90 text-cyan-100'
                      : windowTouchFeel.accentColor === 'sky'
                        ? 'bg-[#071525]/95 border-sky-400/80 text-sky-100'
                        : 'bg-[#0b1220]/95 border-slate-500/80 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-display font-bold text-[11px] tracking-wide uppercase">
                <Hand className="w-3.5 h-3.5 shrink-0" />
                <span>Cửa sổ hành khách · Window Touch</span>
              </span>
              <button
                type="button"
                tabIndex={-1}
                data-testid="close-window-touch"
                aria-label="Release Window Touch"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setWindowTouched(false);
                }}
                className="p-0.5 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono-tabular">
              <div className="flex items-baseline gap-1.5">
                <Thermometer className="w-4 h-4 self-center opacity-90" />
                <span data-testid="window-inner-temp" className="text-lg font-bold leading-none">
                  {windowTouchFeel.innerPaneTempC >= 0 ? '+' : ''}
                  {windowTouchFeel.innerPaneTempC.toFixed(1)}°C
                </span>
                <span className="text-[11px] opacity-80">
                  ({Math.round(windowTouchFeel.innerPaneTempF)}°F)
                </span>
              </div>
              <span
                data-testid="window-thermal-level"
                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/35 border border-current/30"
              >
                {windowTouchFeel.level}
              </span>
            </div>

            <div data-testid="window-sensation-title" className="mt-1 text-xs font-semibold">
              {windowTouchFeel.sensationTitle}
            </div>
            <p className="mt-0.5 text-[11px] opacity-85 leading-snug">
              {windowTouchFeel.sensationDesc}
            </p>

            <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono-tabular opacity-85">
              <span>Cabin {Math.round(windowTouchFeel.cabinAirTempC)}°C</span>
              <span>Skin {Math.round(windowTouchFeel.outerSkinTempC)}°C</span>
              <span>OAT {Math.round(windowTouchFeel.oatC)}°C</span>
            </div>

            {cameraMode !== 'window' && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-jump-window-view"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectCamera('window');
                }}
                className="mt-2 w-full py-1 rounded bg-sky-600/90 hover:bg-sky-500 text-white font-semibold text-[11px] transition-colors cursor-pointer"
              >
                Mở góc nhìn cửa sổ (Window View)
              </button>
            )}
          </div>
        )}

        {impactBanner && !state.crashed && (
          <div
            role="alert"
            data-testid="impact-banner"
            className="w-full px-3 py-1.5 rounded-lg border border-orange-400/80 bg-orange-950/94 font-display font-bold text-[11px] text-orange-100 shadow-lg"
          >
            {impactBanner}
          </div>
        )}

        {conflict && conflict.rwrState !== 'CLEAR' && !state.crashed && !state.waterDitched && (
          <div
            role="alert"
            data-testid="rwr-conflict-banner"
            className={`w-full px-3 py-1.5 rounded-lg border font-display font-bold text-[11px] tracking-wide shadow-lg ${
              conflict.rwrState === 'MISSILE_LAUNCH'
                ? 'bg-red-950/95 border-red-400 text-red-100 animate-pulse'
                : conflict.rwrState === 'LOCKED'
                  ? 'bg-orange-950/94 border-orange-400 text-orange-100'
                  : 'bg-amber-950/92 border-amber-400 text-amber-100'
            }`}
          >
            RWR {conflict.rwrState === 'MISSILE_LAUNCH' ? 'LAUNCH' : conflict.rwrState} · {conflict.warningText}
          </div>
        )}

        {state.skinTempWarning && !state.crashed && !state.waterDitched && (
          <div
            role="alert"
            data-testid="skin-temp-banner"
            className={`w-full px-3 py-1.5 rounded-lg border font-display font-bold text-[11px] tracking-wide ${
              state.skinThermalRatio >= 0.92
                ? 'bg-red-950/95 border-red-400 text-red-100 animate-pulse'
                : 'bg-orange-950/94 border-orange-400 text-orange-100'
            }`}
          >
            {state.skinThermalRatio >= 0.92
              ? `CRITICAL SKIN MELT · ${Math.round(state.skinTempC)}°/${Math.round(state.maxSkinTempC)}°C`
              : `HIGH SKIN TEMP · ${Math.round(state.skinTempC)}°/${Math.round(state.maxSkinTempC)}°C`}
          </div>
        )}

        {(state.pressStatus === 'CRITICAL_OVERPRESS' || state.pressStatus === 'HIGH_DIFF') && !state.crashed && !state.waterDitched && (
          <div
            role="alert"
            data-testid="cabin-press-banner"
            className={`w-full px-3 py-1.5 rounded-lg border font-display font-bold text-[11px] tracking-wide ${
              state.pressStatus === 'CRITICAL_OVERPRESS'
                ? 'bg-red-950/95 border-red-500 text-red-100 animate-pulse'
                : 'bg-amber-950/92 border-amber-400 text-amber-100'
            }`}
          >
            {state.pressStatus === 'CRITICAL_OVERPRESS'
              ? `OVERPRESSURE · ΔP ${state.pressDiffPsi.toFixed(1)}/${state.pressCriticalBurstPsi.toFixed(1)} PSI`
              : `HIGH CABIN ΔP · ${state.pressDiffPsi.toFixed(1)} PSI`}
          </div>
        )}

        {Math.abs(state.damageRollBiasDegSec) > 0.5 && !state.crashed && !state.waterDitched && (
          <div
            data-testid="wing-damage-banner"
            className="w-full px-3 py-1 rounded-lg border border-orange-400/80 bg-orange-950/92 font-mono-tabular font-bold text-[11px] text-orange-100"
          >
            WING DMG · ROLL {state.damageRollBiasDegSec > 0 ? 'R' : 'L'} · HULL {Math.round(state.hullIntegrityPct)}%
          </div>
        )}

        {hasGpwsAlert && (
          <div
            role="alert"
            data-testid="gpws-banner"
            className={`w-full px-3 py-1.5 rounded-lg border font-display font-bold text-xs tracking-wide ${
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

        {isTcasWarning && !state.crashed && !state.waterDitched && (
          <div
            role="alert"
            className={`w-full px-3 py-1.5 rounded-lg border font-display font-bold text-xs tracking-wide ${
              tcas.highestLevel.startsWith('RA')
                ? 'bg-red-950/95 border-red-500 text-red-100'
                : 'bg-amber-950/95 border-amber-500 text-amber-100'
            }`}
          >
            TCAS {tcas.highestLevel.startsWith('RA') ? 'RA' : 'TA'} · {tcas.advisoryText}
            {tcas.closestTarget && (
              <span className="block font-mono-tabular text-[10px] opacity-90">
                {tcas.closestTarget.callsign} · {tcas.closestTarget.distanceNm} NM /{' '}
                {tcas.closestTarget.relAltFt >= 0 ? '+' : ''}
                {tcas.closestTarget.relAltFt} ft
              </span>
            )}
          </div>
        )}

        {state.stalling && !state.crashed && !state.waterDitched && (
          <div className="w-full px-3 py-1 rounded-lg bg-red-950/92 border border-red-500 font-display font-bold text-xs text-red-200">
            STALL · LOWER NOSE &amp; ADD THRUST
          </div>
        )}

        {state.overspeed && !state.crashed && !state.waterDitched && (
          <div className="w-full px-3 py-1 rounded-lg bg-amber-950/92 border border-amber-500 font-display font-bold text-xs text-amber-200">
            OVERSPEED · REDUCE THRUST
          </div>
        )}

        {ils.markerBeacon && !state.crashed && !state.waterDitched && (
          <div
            data-testid="marker-beacon-badge"
            className={`w-full px-3 py-1 rounded-lg border font-display font-bold text-xs tracking-wider ${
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

        {state.sonicBoomActive && !state.crashed && !state.waterDitched && (
          <div
            data-testid="sonic-boom-badge"
            className="w-full px-3 py-1 rounded-lg border border-cyan-300 bg-sky-950/92 font-display font-bold text-xs tracking-wider text-cyan-100 shadow-lg"
          >
            SONIC BOOM · MACH {state.mach.toFixed(2)}
          </div>
        )}
      </div>

      {/* Bottom Consolidated Control Dock + Telemetry Strip (hidden on crash/water ditch so wreckage stays unobstructed) */}
      {!state.crashed && !state.waterDitched && (
      <div className="flex flex-col items-center gap-2">
        {/* 3D Cockpit & Flight Engineer Interactive Hover Cue + Free Look Reset + Passenger Window Touch Control */}
        <div className="flex items-center gap-2">
          {cameraMode === 'window' && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="btn-touch-window"
              onClick={(e) => {
                e.currentTarget.blur();
                setWindowTouched((v) => !v);
              }}
              aria-label="Touch Passenger Window"
              className={`pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-display font-bold tracking-wide transition-colors cursor-pointer shadow-lg ${
                windowTouched
                  ? windowTouchFeel.accentColor === 'red'
                    ? 'bg-red-600 border-red-300 text-white'
                    : windowTouchFeel.accentColor === 'orange'
                      ? 'bg-orange-600 border-orange-300 text-white'
                      : windowTouchFeel.accentColor === 'amber'
                        ? 'bg-amber-600 border-amber-300 text-slate-950'
                        : 'bg-sky-600 border-sky-300 text-white'
                  : 'bg-[#0a101b]/95 hover:bg-slate-800 border-sky-400/75 text-sky-200'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span>
                {windowTouched
                  ? `Touching Window · ${windowTouchFeel.innerPaneTempC >= 0 ? '+' : ''}${windowTouchFeel.innerPaneTempC.toFixed(1)}°C`
                  : 'Touch Window'}
              </span>
            </button>
          )}
          {(cameraMode === 'cockpit' || cameraMode === 'engineer') && hoveredControlLabel && (
            <div className="px-3 py-1 bg-[#0a101b]/95 border border-sky-500/60 rounded text-xs font-mono-tabular text-sky-300">
              {hoveredControlLabel}
            </div>
          )}
          {(cameraMode === 'cockpit' || cameraMode === 'engineer' || cameraMode === 'window') &&
            cockpitLookOffset &&
            (Math.abs(cockpitLookOffset.yawDeg) > 4 || Math.abs(cockpitLookOffset.pitchDeg) > 4) && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="reset-cockpit-look"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetCockpitView();
                }}
                className="pointer-events-auto px-2.5 py-1 bg-[#0a101b]/95 hover:bg-slate-800 border border-cyan-500/70 rounded text-xs font-mono-tabular text-cyan-200 cursor-pointer"
              >
                Reset Look ({Math.round(cockpitLookOffset.yawDeg)}°/{Math.round(cockpitLookOffset.pitchDeg)}°) [R]
              </button>
            )}
        </div>

        {/* Cold & Dark / Gate Ground Operations Bar (Call 3D GPU, Battery, APU, Engine Start) */}
        {showGroundOps && (
          <div
            data-testid="ground-ops-bar"
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0a101b]/95 border border-amber-500/60 rounded-lg font-mono-tabular text-xs"
          >
            <span className="text-amber-300 font-bold mr-1">
              {!state.electricalPowerOn
                ? 'COLD & DARK'
                : !state.enginesRunning
                  ? 'EXT/APU PWR READY'
                  : 'GROUND OPS'}
            </span>
            <button
              type="button"
              tabIndex={-1}
              data-testid="btn-call-gpu"
              onClick={(e) => {
                e.currentTarget.blur();
                onControlPatch({ gpuConnected: !controls.gpuConnected });
              }}
              className={`px-2.5 py-1 rounded font-semibold border cursor-pointer ${
                controls.gpuConnected
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-amber-600 hover:bg-amber-500 border-amber-400 text-slate-950'
              }`}
            >
              {controls.gpuConnected ? 'GPU CONNECTED' : 'CALL GPU'}
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="btn-battery"
              onClick={(e) => {
                e.currentTarget.blur();
                onControlPatch({ batteryOn: !controls.batteryOn });
              }}
              className={`px-2 py-1 rounded font-semibold border cursor-pointer ${
                controls.batteryOn
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-slate-800 border-slate-600 text-slate-300'
              }`}
            >
              BAT {controls.batteryOn ? 'ON' : 'OFF'}
            </button>
            {sysCaps.hasApu ? (
              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-apu"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({ apuRunning: !controls.apuRunning, batteryOn: true });
                }}
                className={`px-2 py-1 rounded font-semibold border cursor-pointer ${
                  controls.apuRunning
                    ? 'bg-cyan-600 border-cyan-400 text-white'
                    : 'bg-slate-800 border-slate-600 text-slate-300'
                }`}
              >
                APU {controls.apuRunning ? 'ON' : 'OFF'}
              </button>
            ) : (
              <span
                data-testid="no-apu-badge"
                className="px-2 py-1 rounded font-semibold border bg-slate-900/90 border-slate-700 text-slate-400"
              >
                NO APU · GPU REQ
              </span>
            )}
            <button
              type="button"
              tabIndex={-1}
              data-testid="btn-start-eng"
              onClick={(e) => {
                e.currentTarget.blur();
                if (controls.enginesRunning) {
                  onControlPatch({ enginesRunning: false, throttle: 0 });
                } else {
                  onControlPatch({
                    batteryOn: true,
                    ...(sysCaps.hasApu
                      ? { apuRunning: controls.gpuConnected ? controls.apuRunning : true }
                      : { gpuConnected: true, apuRunning: false }),
                    enginesRunning: true,
                  });
                }
              }}
              className={`px-2.5 py-1 rounded font-semibold border cursor-pointer ${
                controls.enginesRunning
                  ? 'bg-emerald-700 border-emerald-400 text-white'
                  : 'bg-sky-500 hover:bg-sky-400 border-sky-300 text-slate-950'
              }`}
            >
              {controls.enginesRunning ? 'ENG RUNNING' : 'START ENG'}
            </button>
          </div>
        )}

        {/* Concorde 4-Position Droop Nose & Retractable Heat Visor Selector (UP / VISOR / 5° / 12.5°) */}
        {sysCaps.hasDroopNoseVisor && !boardedContact && !hudCollapsed && (
          <div
            data-testid="concorde-nose-bar"
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 bg-[#0a101b]/94 border border-sky-500/60 rounded-lg font-mono-tabular text-[11px]"
          >
            <span className="text-sky-300 font-bold mr-1">NOSE / VISOR</span>
            {CONCORDE_NOSE_MODES.map((mode) => {
              const kin = getConcordeNoseKinematics(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  tabIndex={-1}
                  data-testid={`concorde-nose-${mode}`}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onControlPatch({ concordeNoseMode: mode });
                  }}
                  className={`px-2 py-0.5 rounded font-bold border transition-colors cursor-pointer ${
                    activeConcordeMode === mode
                      ? 'bg-sky-500 border-sky-300 text-slate-950'
                      : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {kin.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Primary Flight Instruments Strip (external cameras — sliding digital rolling counters!) */}
        {cameraMode !== 'cockpit' && cameraMode !== 'engineer' && (
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 px-4 py-1.5 bg-[#0a101b]/88 border border-slate-700/60 rounded-lg font-mono-tabular">
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[10px] text-slate-400">TAS / MACH</span>
              <div className="flex items-center gap-1.5" data-testid="hud-tas">
                <RollingDigitalReadout
                  value={convertSpeedValue(boardedContact ? boardedContact.speedKt : state.tasKt, unitSystem)}
                  mode="ias_1"
                  suffix={unitLabels.speed}
                  className="text-sm sm:text-base font-bold text-sky-300"
                />
                <RollingDigitalReadout
                  value={boardedContact ? boardedContact.mach ?? boardedContact.speedKt / 620 : state.mach}
                  mode="mach_0001"
                  prefix="M"
                  className="text-xs font-bold text-amber-300"
                />
              </div>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[10px] text-slate-400">ALT</span>
              <RollingDigitalReadout
                value={convertAltitudeValue(boardedContact ? boardedContact.altFt : state.altFt, unitSystem)}
                mode="altimeter_20"
                suffix={unitLabels.altitude}
                testId="hud-alt"
                className="text-sm sm:text-base font-bold text-emerald-300"
              />
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[10px] text-slate-400">RADIO ALT (RA)</span>
              {boardedContact ? (
                <span className="text-sm font-bold text-lime-300 leading-tight" data-testid="hud-ra">
                  {Math.round(convertAltitudeValue(Math.max(0, boardedContact.altFt - airport.elevationFt), unitSystem))}{' '}
                  <span className="text-[10px] font-normal text-slate-400">{unitLabels.altitude}</span>
                </span>
              ) : raInRange ? (
                <RollingDigitalReadout
                  value={raDisplayVal}
                  mode="radio_alt_1"
                  suffix={unitLabels.altitude}
                  testId="hud-ra"
                  className={`text-sm sm:text-base font-bold ${ownAglFt < 400 ? 'text-amber-300' : 'text-lime-300'}`}
                />
              ) : (
                <span className="text-sm font-bold text-slate-400 leading-tight" data-testid="hud-ra">
                  --- {unitLabels.altitude}
                </span>
              )}
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">HDG</span>
              <span className="text-base sm:text-lg font-bold text-slate-100 leading-tight">
                {String(Math.round(boardedContact ? boardedContact.headingDeg : state.headingDeg)).padStart(3, '0')}°
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400">V/S ({unitLabels.verticalSpeed})</span>
              <span className="text-sm font-semibold text-slate-200 leading-tight">
                {(() => {
                  const vs = convertVerticalSpeedValue(boardedContact ? boardedContact.vsFpm : state.vsFpm, unitSystem);
                  return `${vs >= 0 ? '+' : ''}${unitSystem === 'metric' ? vs.toFixed(1) : Math.round(vs)}`;
                })()}
              </span>
            </div>
            {!boardedContact && (
              <>
                <div className="flex flex-col items-center">
                  <span className="text-[10px] text-slate-400">CAB ALT</span>
                  <span className="text-sm font-semibold text-sky-200 leading-tight" data-testid="hud-cabin-alt-strip">
                    {Math.round(cabAltDisplayVal)} {unitLabels.altitude}
                  </span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[10px] text-slate-400">DIST</span>
                  <span className="text-sm font-semibold text-emerald-200 leading-tight" data-testid="hud-km">
                    {convertDistanceValue(state.distanceFlownNm, unitSystem).toFixed(1)} {unitLabels.distance}
                  </span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[10px] text-slate-400">ENG N1</span>
                  <span className="text-sm font-semibold text-amber-300 leading-tight">
                    {Math.round(state.engineN1Pct)}%{state.reverseThrustActive ? ' REV' : ''}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Collapsible Flight Controls Dock (hidden when riding as passenger on another pilot's aircraft) */}
        {!boardedContact && (
        <div className="flex flex-col items-center pointer-events-auto max-w-[96vw]">
          {/* Aircraft Exterior & Cockpit Overhead Lighting Control Popover */}
          {lightsOpen && !hudCollapsed && (
            <div
              data-testid="lights-control-panel"
              className="mb-1.5 px-3 py-2 bg-[#080e1a]/96 border border-amber-500/50 rounded-lg shadow-2xl flex flex-wrap items-center justify-center gap-1.5 font-mono-tabular text-[11px]"
            >
              <span className="text-amber-300 font-bold mr-1 flex items-center gap-1">
                <Lightbulb className="w-3.5 h-3.5" />
                LIGHTS
              </span>
              {(
                [
                  { key: 'landing', label: 'LDG', onClass: 'bg-amber-500 text-slate-950 border-amber-300' },
                  { key: 'taxi', label: 'TAXI', onClass: 'bg-sky-500 text-slate-950 border-sky-300' },
                  { key: 'strobe', label: 'STRB', onClass: 'bg-slate-100 text-slate-950 border-white' },
                  { key: 'beacon', label: 'BCN', onClass: 'bg-red-600 text-white border-red-400' },
                  { key: 'nav', label: 'NAV', onClass: 'bg-emerald-600 text-white border-emerald-400' },
                  { key: 'wingLogo', label: 'LOGO', onClass: 'bg-yellow-500 text-slate-950 border-yellow-300' },
                  { key: 'cabinPanel', label: 'PANEL', onClass: 'bg-cyan-600 text-white border-cyan-400' },
                ] as const
              ).map((sw) => {
                const isOn = activeLights[sw.key];
                return (
                  <button
                    key={sw.key}
                    type="button"
                    tabIndex={-1}
                    data-testid={`light-switch-${sw.key}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      toggleLightKey(sw.key);
                    }}
                    className={`px-2 py-1 rounded font-bold border transition-colors cursor-pointer ${
                      isOn ? sw.onClass : 'bg-slate-800/90 text-slate-400 border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {sw.label} {isOn ? 'ON' : 'OFF'}
                  </button>
                );
              })}
              <div className="h-4 w-px bg-slate-700 mx-0.5" />
              <button
                type="button"
                tabIndex={-1}
                data-testid="light-all-on"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setAllLights(true);
                }}
                className="px-2 py-1 rounded bg-emerald-800/90 hover:bg-emerald-700 text-emerald-100 border border-emerald-500/70 font-semibold cursor-pointer"
              >
                ALL ON
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="light-all-off"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setAllLights(false);
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 font-semibold cursor-pointer"
              >
                ALL OFF
              </button>
            </div>
          )}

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

              {sysCaps.hasReverseThrust && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="toggle-rev-thrust"
                  title={state.onGround ? 'Toggle Reverse Thrust [X / F2]' : 'Reverse Thrust available on ground'}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    if (!state.onGround || !state.enginesRunning) return;
                    const nextRev = !controls.reverseThrust;
                    onControlPatch({
                      reverseThrust: nextRev,
                      ...(nextRev ? { throttle: 0, autothrottle: false } : {}),
                    });
                  }}
                  className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                    state.reverseThrustActive || controls.reverseThrust
                      ? 'bg-orange-600 text-white border border-orange-300'
                      : state.onGround && state.enginesRunning
                        ? 'bg-slate-800 text-amber-200 border border-slate-600 hover:border-amber-400'
                        : 'bg-slate-900/70 text-slate-500 border border-slate-700/70 cursor-not-allowed'
                  }`}
                >
                  REV {state.reverseThrustActive ? 'ON' : ''}
                </button>
              )}

              {sysCaps.hasFlaps && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="toggle-flaps"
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
              )}

              {sysCaps.hasSpoilers && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="toggle-spoilers"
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
              )}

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

              {/* Aircraft Exterior & Cockpit Lights Overhead Popover Toggle */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-lights-panel"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setLightsOpen((v) => !v);
                }}
                aria-label="Toggle Aircraft Light Controls"
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  lightsOpen
                    ? 'bg-amber-500 text-slate-950 border border-amber-300'
                    : anyLightsOn
                      ? 'bg-amber-900/75 text-amber-200 border border-amber-500/70'
                      : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>LTS</span>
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

              {/* Quick Barometer STD (1013 hPa) / Local QNH Toggle */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-baro-std"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onControlPatch({
                    baroStd: !controls.baroStd,
                    ...(controls.baroStd ? { baroSettingHpa: Math.round(weather.qnhHpa || 1013) } : {}),
                  });
                }}
                className={`px-2 py-1.5 rounded text-xs font-semibold font-mono-tabular transition-colors cursor-pointer ${
                  controls.baroStd
                    ? 'bg-cyan-700 text-white border border-cyan-400'
                    : 'bg-slate-800 text-slate-300 border border-slate-600'
                }`}
              >
                {controls.baroStd
                  ? 'STD'
                  : unitSystem === 'metric'
                    ? `${Math.round(activeBaroHpa)}mb`
                    : `${baroDisplayVal.toFixed(2)}"`}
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
        )}
      </div>
      )}
    </div>
  );
}
