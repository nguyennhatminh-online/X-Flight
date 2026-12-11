import { Clock, Gauge, Monitor, RotateCcw, Sun, X } from 'lucide-react';
import { AircraftSpec } from '../data/aircraft';
import { FlightControlsInput } from '../sim/flightPhysics';
import { GraphicsQuality } from '../sim/satelliteWorld';
import { SolarEnvironment } from '../sim/solarTime';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  aircraft: AircraftSpec;
  graphicsQuality: GraphicsQuality;
  onChangeGraphicsQuality: (q: GraphicsQuality) => void;
  solar: SolarEnvironment;
  timeOffsetHours: number;
  onChangeTimeOffsetHours: (hours: number) => void;
  controls: FlightControlsInput;
  onControlPatch: (patch: Partial<FlightControlsInput>) => void;
}

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string; detail: string }[] = [
  { id: 'low', label: 'Low', detail: '1x DPR · Fast · 3x3 Tiles · No Shadows' },
  { id: 'medium', label: 'Medium', detail: '1.25x DPR · Balanced · 5x5 Tiles' },
  { id: 'high', label: 'High', detail: '1.75x DPR · Sharp · 7x7 Tiles · Shadows' },
  { id: 'ultra', label: 'Ultra', detail: '2x DPR · Max Clouds · 9x9 Tiles · Crisp' },
];

export function SettingsDrawer({
  open,
  onClose,
  aircraft,
  graphicsQuality,
  onChangeGraphicsQuality,
  solar,
  timeOffsetHours,
  onChangeTimeOffsetHours,
  controls,
  onControlPatch,
}: SettingsDrawerProps) {
  if (!open) return null;

  const minTargetKt = Math.max(120, Math.round(aircraft.stallSpeedKt + 25));
  const maxTargetKt = Math.round(aircraft.maxSpeedKt);

  return (
    <aside
      aria-label="Graphics, Solar Time & MCP Settings"
      data-testid="settings-drawer"
      className="fixed top-16 right-4 bottom-24 z-30 w-[370px] max-w-[92vw] bg-[#0b111d]/96 border border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <h2 className="font-display font-bold text-sm text-slate-100">
          Graphics, Day/Night & MCP Avionics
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
        {/* 1. Graphics Quality Preset */}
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

        {/* 2. Real-Time Timestamp & Timezone Day/Night Cycle */}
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

        {/* 3. Independent MCP Targets (Autothrottle Speed, AP Altitude, AP Heading) */}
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
                {Math.round(controls.apTargetSpeedKt)} KT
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
              <span>{minTargetKt} KT</span>
              <span>CRZ {aircraft.cruiseSpeedKt} KT</span>
              <span>MAX {maxTargetKt} KT</span>
            </div>
          </div>

          {/* AP Target Altitude */}
          <div className="flex items-center justify-between bg-[#060910] border border-slate-800 rounded-lg px-3 py-2 font-mono-tabular text-xs">
            <span className="text-slate-400">AP Altitude</span>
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
                {Math.round(controls.apTargetAltFt)}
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
