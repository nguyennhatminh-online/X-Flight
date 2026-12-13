import { AlertTriangle, Clock, CloudRain, Flame, Gauge, Monitor, RotateCcw, Ruler, Sun, Thermometer, Wind, X } from 'lucide-react';
import { AircraftSpec } from '../data/aircraft';
import {
  convertAltitudeValue,
  convertBaroPressureValue,
  convertSpeedValue,
  formatBaroPressure,
  getAircraftCapabilities,
  getUnitLabels,
  UnitSystem,
} from '../sim/aircraftSystems';
import { hpaToInHg } from '../sim/atmosphereAndPressurization';
import { FlightControlsInput, FlightState, WeatherState } from '../sim/flightPhysics';
import { GraphicsQuality } from '../sim/satelliteWorld';
import { SolarEnvironment } from '../sim/solarTime';
import { RollingDigitalReadout } from './RollingDigitalReadout';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  aircraft: AircraftSpec;
  state: FlightState;
  weather: WeatherState;
  graphicsQuality: GraphicsQuality;
  onChangeGraphicsQuality: (q: GraphicsQuality) => void;
  unitSystem: UnitSystem;
  onChangeUnitSystem: (u: UnitSystem) => void;
  solar: SolarEnvironment;
  timeOffsetHours: number;
  onChangeTimeOffsetHours: (hours: number) => void;
  controls: FlightControlsInput;
  onControlPatch: (patch: Partial<FlightControlsInput>) => void;
}

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string; detail: string }[] = [
  { id: 'low', label: 'Low', detail: '30×30 Tiles (900) · 1x DPR · Fast · No Shadows' },
  { id: 'medium', label: 'Medium', detail: '40×40 Tiles (1,600) · 1.25x DPR · Balanced' },
  { id: 'high', label: 'High', detail: '60×60 Tiles (3,600) · 1.75x DPR · Sharp · Shadows' },
  { id: 'ultra', label: 'Ultra', detail: '100×100 Tiles (10,000) · 2x DPR · Max Horizon' },
];

export function SettingsDrawer({
  open,
  onClose,
  aircraft,
  state,
  weather,
  graphicsQuality,
  onChangeGraphicsQuality,
  unitSystem,
  onChangeUnitSystem,
  solar,
  timeOffsetHours,
  onChangeTimeOffsetHours,
  controls,
  onControlPatch,
}: SettingsDrawerProps) {
  if (!open) return null;

  const unitLabels = getUnitLabels(unitSystem);
  const sysCaps = getAircraftCapabilities(aircraft);
  const minTargetKt = Math.max(120, Math.round(aircraft.stallSpeedKt + 25));
  const maxTargetKt = Math.round(aircraft.maxSpeedKt);

  const baroHpa = controls.baroStd ? 1013.25 : (controls.baroSettingHpa ?? weather.qnhHpa ?? 1013);
  const baroInHg = hpaToInHg(baroHpa);
  const pressMode = controls.pressMode ?? 'AUTO';
  const packsOn = controls.packsOn ?? true;
  const outflowPct = Math.round(controls.outflowValvePct ?? state.outflowValveEffectivePct ?? 45);
  const reliefOverride = Boolean(controls.reliefValveOverride);
  const diffRatio =
    state.pressCriticalBurstPsi > 0
      ? Math.max(0, Math.min(1, state.pressDiffPsi / state.pressCriticalBurstPsi))
      : 0;
  const maxOpRatio =
    state.pressCriticalBurstPsi > 0
      ? Math.max(0, Math.min(1, state.pressMaxDiffPsi / state.pressCriticalBurstPsi))
      : 0.7;
  const airDensitySigma =
    (state.ambientPressureHpa / 1013.25) * (288.15 / Math.max(190, state.oatC + 273.15));

  return (
    <aside
      aria-label="Systems, Atmosphere, Pressurization & MCP Settings"
      data-testid="settings-drawer"
      className="fixed top-16 right-4 bottom-24 z-30 w-[390px] max-w-[92vw] bg-[#0b111d]/96 border border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <h2 className="font-display font-bold text-sm text-slate-100">
          Systems, Pressurization, Baro & Graphics
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Settings"
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">
        {/* 0. Units System Switcher (Standard Aviation vs Metric) & Aircraft Systems Capabilities */}
        <section className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Ruler className="w-3.5 h-3.5 text-cyan-400" />
              Units System (Standard / Metric)
            </span>
            <span className="text-[10px] font-mono-tabular uppercase text-cyan-300">
              {unitSystem === 'metric' ? 'KM/H · M · MB' : 'KT · FT · INHG'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-xs">
            <button
              type="button"
              data-testid="units-standard"
              onClick={() => onChangeUnitSystem('standard')}
              className={`py-2 px-2 rounded-lg font-semibold border transition-colors cursor-pointer ${
                unitSystem === 'standard'
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-[#060910] border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              Standard (KT / FT / inHg)
            </button>
            <button
              type="button"
              data-testid="units-metric"
              onClick={() => onChangeUnitSystem('metric')}
              className={`py-2 px-2 rounded-lg font-semibold border transition-colors cursor-pointer ${
                unitSystem === 'metric'
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-[#060910] border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              Metric (KM/H / M / mb)
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1 font-mono-tabular text-[10px] text-center">
            <span className={`py-0.5 rounded border ${sysCaps.hasReverseThrust ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
              REV {sysCaps.hasReverseThrust ? 'YES' : 'NO'}
            </span>
            <span className={`py-0.5 rounded border ${sysCaps.hasApu ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
              APU {sysCaps.hasApu ? 'YES' : 'NO'}
            </span>
            <span className={`py-0.5 rounded border ${sysCaps.hasFlaps ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
              FLAP {sysCaps.hasFlaps ? 'YES' : 'NO'}
            </span>
            <span className={`py-0.5 rounded border ${sysCaps.hasSpoilers ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
              SPLR {sysCaps.hasSpoilers ? 'YES' : 'NO'}
            </span>
          </div>
        </section>

        {/* 1. OAT, Airframe Skin Thermal Limit, Barometric Pressure & Live Global Clouds/Rain */}
        <section className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
              OAT, Skin Thermal & Live Earth Weather
            </span>
            <span className="text-[10px] font-mono-tabular text-emerald-300">
              {weather.source}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[11px]">
            <div className="bg-[#060910] border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">OAT / TAT</div>
              <div className="text-cyan-300 font-bold" data-testid="settings-oat">
                {Math.round(state.oatC)}° / {Math.round(state.tatC)}°C
              </div>
            </div>
            <div className="bg-[#060910] border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">STATIC BARO</div>
              <div className="text-sky-300 font-bold" data-testid="settings-static-baro">
                {unitSystem === 'metric'
                  ? `${Math.round(state.ambientPressureHpa)} mb`
                  : `${hpaToInHg(state.ambientPressureHpa).toFixed(2)} inHg`}
              </div>
            </div>
            <div className="bg-[#060910] border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">AIR DENSITY / ICE</div>
              <div className={state.icingSeverity > 0.2 ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
                {Math.round(airDensitySigma * 100)}% · {Math.round(state.icingSeverity * 100)}%
              </div>
            </div>
          </div>

          {/* Airframe Skin Temperature & Melt Limit + Live Cloud Deck / Rain */}
          <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-[11px]">
            <div className="bg-[#060910] border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <Flame className="w-3 h-3 text-orange-400" />
                SKIN TEMP / MELT
              </div>
              <div
                data-testid="settings-skin-temp"
                className={
                  state.skinThermalRatio >= 0.92
                    ? 'text-red-400 font-bold'
                    : state.skinTempWarning
                      ? 'text-amber-300 font-bold'
                      : 'text-emerald-300 font-bold'
                }
              >
                {Math.round(state.skinTempC)}° / {Math.round(state.maxSkinTempC)}°C
              </div>
            </div>
            <div className="bg-[#060910] border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <CloudRain className="w-3 h-3 text-sky-400" />
                LIVE CLOUDS / RAIN
              </div>
              <div className="text-sky-200 font-bold">
                {Math.round(weather.cloudCoverPct)}% · {(weather.rainMm ?? weather.precipMm ?? 0).toFixed(1)}mm
              </div>
            </div>
          </div>

          {/* Altimeter Barometer Controls (QNH / STD — Rolling inHg in Standard, mb in Metric) */}
          <div className="bg-[#060910] border border-slate-800 rounded-lg p-2.5 flex flex-col gap-2 font-mono-tabular text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Altimeter Baro</span>
              <div className="flex items-center gap-1.5">
                <RollingDigitalReadout
                  value={convertBaroPressureValue(baroHpa, unitSystem)}
                  mode={unitSystem === 'metric' ? 'baro_mb_1' : 'baro_inhg_001'}
                  prefix={controls.baroStd ? 'STD' : undefined}
                  suffix={unitLabels.pressure}
                  testId="settings-baro-readout"
                  className="text-sky-300 font-bold text-xs"
                />
                <span className="text-[10px] text-slate-500">
                  ({unitSystem === 'metric' ? `${baroInHg.toFixed(2)}"` : `${Math.round(baroHpa)} mb`})
                </span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1 text-[11px] text-slate-400">
              <span>
                Ind:{' '}
                <strong className="text-slate-100">
                  {Math.round(convertAltitudeValue(state.indicatedAltFt, unitSystem))} {unitLabels.altitude}
                </strong>
              </span>
              <span>
                MSL:{' '}
                <strong className="text-slate-300">
                  {Math.round(convertAltitudeValue(state.altFt, unitSystem))} {unitLabels.altitude}
                </strong>
              </span>
              <span data-testid="settings-radio-alt">
                RA:{' '}
                <strong className={state.aglFt < 400 ? 'text-amber-300' : 'text-lime-300'}>
                  {state.aglFt <= 2500
                    ? `${Math.round(convertAltitudeValue(Math.max(0, state.aglFt), unitSystem))} ${unitLabels.altitude}`
                    : '---'}
                </strong>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                data-testid="baro-dec"
                onClick={() => {
                  const deltaHpa = unitSystem === 'metric' ? 1 : 1 / 2.9529983;
                  onControlPatch({
                    baroStd: false,
                    baroSettingHpa: Math.max(940, Number((baroHpa - deltaHpa).toFixed(2))),
                  });
                }}
                className="py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                {unitSystem === 'metric' ? '-1 mb' : '-0.01"'}
              </button>
              <button
                type="button"
                data-testid="baro-inc"
                onClick={() => {
                  const deltaHpa = unitSystem === 'metric' ? 1 : 1 / 2.9529983;
                  onControlPatch({
                    baroStd: false,
                    baroSettingHpa: Math.min(1060, Number((baroHpa + deltaHpa).toFixed(2))),
                  });
                }}
                className="py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                {unitSystem === 'metric' ? '+1 mb' : '+0.01"'}
              </button>
              <button
                type="button"
                data-testid="baro-std-btn"
                onClick={() => onControlPatch({ baroStd: !controls.baroStd })}
                className={`py-1 border rounded font-semibold cursor-pointer ${
                  controls.baroStd
                    ? 'bg-cyan-600 border-cyan-400 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                STD
              </button>
              <button
                type="button"
                data-testid="baro-sync-qnh"
                onClick={() =>
                  onControlPatch({
                    baroStd: false,
                    baroSettingHpa: Number((weather.qnhHpa || 1013).toFixed(2)),
                  })
                }
                className="py-1 bg-emerald-900/70 hover:bg-emerald-800 border border-emerald-600/70 rounded text-emerald-200 cursor-pointer truncate px-1"
              >
                {formatBaroPressure(weather.qnhHpa || 1013, unitSystem, false)}
              </button>
            </div>
          </div>
        </section>

        {/* 2. Cabin Pressurization Controller & Differential Pressure (ΔP PSI) */}
        <section className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Wind className="w-3.5 h-3.5 text-emerald-400" />
              Cabin Pressurization & Differential (ΔP)
            </span>
            <span
              data-testid="settings-press-status"
              className={`text-[10px] font-mono-tabular font-bold px-1.5 py-0.5 rounded ${
                state.pressStatus === 'CRITICAL_OVERPRESS'
                  ? 'bg-red-900 text-red-200 animate-pulse'
                  : state.pressStatus === 'HIGH_DIFF'
                    ? 'bg-amber-900 text-amber-200'
                    : state.pressStatus === 'UNPRESSURIZED'
                      ? 'bg-slate-800 text-slate-400'
                      : 'bg-emerald-950 text-emerald-300'
              }`}
            >
              {state.pressStatus}
            </span>
          </div>

          {/* Live ΔP Gauge Bar with Max Op and Critical Burst Marker */}
          <div className="bg-[#060910] border border-slate-800 rounded-lg p-2.5 flex flex-col gap-2 font-mono-tabular text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">
                Cabin Alt:{' '}
                <strong className="text-slate-100" data-testid="settings-cabin-alt">
                  {Math.round(convertAltitudeValue(state.cabinAltFt, unitSystem))} {unitLabels.altitude}
                </strong>
              </span>
              <span
                data-testid="settings-press-diff"
                className={
                  state.pressStatus === 'CRITICAL_OVERPRESS'
                    ? 'text-red-400 font-bold'
                    : state.pressStatus === 'HIGH_DIFF'
                      ? 'text-amber-300 font-bold'
                      : 'text-emerald-300 font-bold'
                }
              >
                ΔP {state.pressDiffPsi.toFixed(2)} PSI
              </span>
            </div>
            <div className="relative h-2.5 bg-slate-900 border border-slate-700 rounded overflow-hidden">
              <div
                style={{ width: `${Math.round(diffRatio * 100)}%` }}
                className={`h-full transition-all ${
                  state.pressStatus === 'CRITICAL_OVERPRESS'
                    ? 'bg-red-500'
                    : state.pressStatus === 'HIGH_DIFF'
                      ? 'bg-amber-400'
                      : 'bg-emerald-500'
                }`}
              />
              {/* Normal Max Operating Limit Tick */}
              <div
                style={{ left: `${Math.round(maxOpRatio * 100)}%` }}
                className="absolute top-0 bottom-0 w-0.5 bg-amber-300"
                title={`Max Operating ΔP ${state.pressMaxDiffPsi.toFixed(1)} PSI`}
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>0 PSI</span>
              <span>MAX OP {state.pressMaxDiffPsi.toFixed(1)} PSI</span>
              <span className="text-red-400 font-semibold">BURST {state.pressCriticalBurstPsi.toFixed(1)} PSI</span>
            </div>
          </div>

          {/* AUTO/MAN + Bleed Packs */}
          <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-xs">
            <button
              type="button"
              data-testid="press-mode-toggle"
              onClick={() => onControlPatch({ pressMode: pressMode === 'AUTO' ? 'MAN' : 'AUTO' })}
              className={`py-1.5 rounded border font-semibold cursor-pointer ${
                pressMode === 'AUTO'
                  ? 'bg-emerald-700 border-emerald-400 text-white'
                  : 'bg-amber-700 border-amber-400 text-white'
              }`}
            >
              MODE: {pressMode}
            </button>
            <button
              type="button"
              data-testid="press-packs-toggle"
              onClick={() => onControlPatch({ packsOn: !packsOn })}
              className={`py-1.5 rounded border font-semibold cursor-pointer ${
                packsOn
                  ? 'bg-sky-700 border-sky-400 text-white'
                  : 'bg-slate-800 border-slate-600 text-slate-300'
              }`}
            >
              BLEED PACKS: {packsOn ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Outflow Valve Slider (0% Closed -> max pressure build-up, 100% Open -> dump) */}
          <div className="flex flex-col gap-1 bg-[#060910] border border-slate-800 rounded-lg p-2.5 font-mono-tabular text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Outflow Valve ({pressMode === 'AUTO' ? 'Auto' : 'Manual'})</span>
              <span className="text-cyan-300 font-bold">{outflowPct}% OPEN</span>
            </div>
            <input
              type="range"
              aria-label="Cabin Outflow Valve Open Percentage"
              data-testid="press-outflow-slider"
              min={0}
              max={100}
              step={5}
              value={outflowPct}
              onChange={(e) =>
                onControlPatch({
                  pressMode: 'MAN',
                  outflowValvePct: Number(e.target.value),
                })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>0% CLOSED (PRESSURIZE)</span>
              <span>100% OPEN (DUMP)</span>
            </div>
          </div>

          {/* Safety Relief Valve Override (allows testing explosive fuselage rupture if ΔP exceeds critical burst) */}
          <button
            type="button"
            data-testid="press-relief-override"
            onClick={() => onControlPatch({ reliefValveOverride: !reliefOverride })}
            className={`flex items-center justify-between px-3 py-2 rounded-lg border font-mono-tabular text-xs cursor-pointer ${
              reliefOverride
                ? 'bg-red-950/90 border-red-500 text-red-100'
                : 'bg-[#060910] border-slate-800 text-slate-300 hover:border-slate-600'
            }`}
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className={`w-3.5 h-3.5 ${reliefOverride ? 'text-red-400' : 'text-slate-400'}`} />
              Safety Relief Valve
            </span>
            <span className={reliefOverride ? 'text-red-300 font-bold' : 'text-emerald-400 font-semibold'}>
              {reliefOverride ? 'OVERRIDDEN (BURST RISK)' : 'ARMED'}
            </span>
          </button>
        </section>

        {/* 3. Graphics Quality Preset */}
        <section className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Monitor className="w-3.5 h-3.5 text-sky-400" />
              Graphics Quality Mode
            </span>
            <span className="text-[11px] font-mono-tabular uppercase text-sky-300">
              {graphicsQuality}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`gfx-${opt.id}`}
                onClick={() => onChangeGraphicsQuality(opt.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  graphicsQuality === opt.id
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-[#060910] border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <p className="text-[11px] text-slate-400 font-mono-tabular">
            {QUALITY_OPTIONS.find((q) => q.id === graphicsQuality)?.detail}
          </p>
        </section>

        {/* 4. Real-Time Timestamp & Timezone Day/Night Cycle */}
        <section className="flex flex-col gap-2.5 border-b border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              Solar Day / Night (Real-Time TZ)
            </span>
            <button
              type="button"
              data-testid="solar-live-reset"
              onClick={() => onChangeTimeOffsetHours(0)}
              className={`flex items-center gap-1 text-[11px] font-mono-tabular px-2 py-0.5 rounded border cursor-pointer ${
                Math.abs(timeOffsetHours) < 0.05
                  ? 'bg-emerald-950/80 border-emerald-500/70 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-500'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Live UTC</span>
            </button>
          </div>

          <div className="flex items-center justify-between bg-[#060910] border border-slate-800 rounded-lg px-3 py-2 font-mono-tabular text-xs">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-slate-100 font-bold" data-testid="settings-local-time">
                {solar.localTimeStr}
              </span>
              <span className="text-slate-400">{solar.tzLabel}</span>
            </div>
            <span
              className={`font-semibold ${
                solar.phase === 'NIGHT'
                  ? 'text-indigo-300'
                  : solar.phase === 'GOLDEN' || solar.phase === 'TWILIGHT'
                    ? 'text-amber-300'
                    : 'text-sky-300'
              }`}
            >
              {solar.phase} ({Math.round(solar.sunElevationDeg)}°)
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-400">
              <span>Time Shift Offset</span>
              <span className="text-slate-200">
                {timeOffsetHours === 0
                  ? 'LIVE (0h)'
                  : `${timeOffsetHours > 0 ? '+' : ''}${timeOffsetHours.toFixed(1)}h`}
              </span>
            </div>
            <input
              type="range"
              aria-label="Solar Time Offset Hours"
              data-testid="solar-offset-slider"
              min={-12}
              max={12}
              step={0.5}
              value={timeOffsetHours}
              onChange={(e) => onChangeTimeOffsetHours(Number(e.target.value))}
              className="w-full accent-amber-400 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
              <span>-12h</span>
              <span>Live Now</span>
              <span>+12h</span>
            </div>
          </div>
        </section>

        {/* 5. Independent MCP Targets (Autothrottle Speed, AP Altitude, AP Heading) */}
        <section className="flex flex-col gap-3">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            MCP Targets (Independent AP / A/T / ILS)
          </span>

          {/* A/T Target Speed */}
          <div className="flex flex-col gap-1 bg-[#060910] border border-slate-800 rounded-lg p-2.5">
            <div className="flex items-center justify-between text-xs font-mono-tabular">
              <span className="text-slate-400">A/T Target Speed</span>
              <span className="text-cyan-300 font-bold">
                {Math.round(convertSpeedValue(controls.apTargetSpeedKt, unitSystem))} {unitLabels.speed}
              </span>
            </div>
            <input
              type="range"
              aria-label="Autothrottle Target Speed Knots"
              min={minTargetKt}
              max={maxTargetKt}
              step={5}
              value={Math.min(maxTargetKt, Math.max(minTargetKt, Math.round(controls.apTargetSpeedKt)))}
              onChange={(e) => onControlPatch({ apTargetSpeedKt: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
              <span>{Math.round(convertSpeedValue(minTargetKt, unitSystem))} {unitLabels.speed}</span>
              <span>CRZ {Math.round(convertSpeedValue(aircraft.cruiseSpeedKt, unitSystem))} {unitLabels.speed}</span>
              <span>MAX {Math.round(convertSpeedValue(maxTargetKt, unitSystem))} {unitLabels.speed}</span>
            </div>
          </div>

          {/* AP Target Altitude */}
          <div className="flex items-center justify-between bg-[#060910] border border-slate-800 rounded-lg px-3 py-2 font-mono-tabular text-xs">
            <span className="text-slate-400">AP Altitude ({unitLabels.altitude})</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onControlPatch({
                    apTargetAltFt: Math.max(1000, controls.apTargetAltFt - 1000),
                  })
                }
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                -1k
              </button>
              <span className="w-16 text-center text-emerald-300 font-bold">
                {Math.round(convertAltitudeValue(controls.apTargetAltFt, unitSystem))}
              </span>
              <button
                type="button"
                onClick={() =>
                  onControlPatch({
                    apTargetAltFt: Math.min(aircraft.ceilingFt, controls.apTargetAltFt + 1000),
                  })
                }
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                +1k
              </button>
            </div>
          </div>

          {/* AP Heading Select */}
          <div className="flex items-center justify-between bg-[#060910] border border-slate-800 rounded-lg px-3 py-2 font-mono-tabular text-xs">
            <span className="text-slate-400">AP Heading</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onControlPatch({
                    apTargetHeadingDeg: (Math.round(controls.apTargetHeadingDeg) + 350) % 360,
                  })
                }
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                -10°
              </button>
              <span className="w-16 text-center text-sky-300 font-bold">
                {String(Math.round(controls.apTargetHeadingDeg)).padStart(3, '0')}°
              </span>
              <button
                type="button"
                onClick={() =>
                  onControlPatch({
                    apTargetHeadingDeg: (Math.round(controls.apTargetHeadingDeg) + 10) % 360,
                  })
                }
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200 cursor-pointer"
              >
                +10°
              </button>
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
