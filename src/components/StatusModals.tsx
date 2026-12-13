import { StructureStatusItem } from '../sim/destructibleWorld';
import { FlightState } from '../sim/flightPhysics';
import { GamePhase } from './FlightCanvas';

interface StatusModalsProps {
  phase: GamePhase;
  finalState: FlightState | null;
  aircraftName: string;
  airportIcao: string;
  runwayId: string;
  structureStatuses: StructureStatusItem[];
  onResume: () => void;
  onRespawn: () => void;
  onRespawnApproach10nm: () => void;
  onBackToTitle: () => void;
}

export function StatusModals({
  phase,
  finalState,
  aircraftName,
  airportIcao,
  runwayId,
  structureStatuses,
  onResume,
  onRespawn,
  onRespawnApproach10nm,
  onBackToTitle,
}: StatusModalsProps) {
  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isCrash = phase === 'gameover';

  // Compact bottom-right corner card on crash so the 3D wreckage & collapsing Twin Towers / landmarks stay 100% visible!
  if (isCrash) {
    return (
      <aside
        role="status"
        aria-label="Aircraft Destroyed Summary"
        data-testid="crash-corner-card"
        className="fixed bottom-3 right-3 z-40 w-[290px] sm:w-[330px] bg-[#070d18]/92 border border-red-500/70 rounded-xl p-3.5 shadow-2xl flex flex-col gap-2.5 text-slate-100"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
              <h2 className="font-display text-sm font-bold text-red-400 tracking-wide uppercase">
                Aircraft Destroyed
              </h2>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-snug line-clamp-2">
              {finalState?.crashReason || 'Critical structural impact detected.'}
            </p>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-red-950/90 border border-red-500/60 font-mono-tabular text-[10px] font-bold text-red-200 shrink-0">
            HULL 0%
          </span>
        </div>

        {/* Live Twin Towers & Iconic Landmarks Structural Condition */}
        {structureStatuses.length > 0 && (
          <div
            data-testid="crash-structure-status"
            className="bg-[#050912]/90 border border-slate-800 rounded-lg p-2 flex flex-col gap-1.5"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Structures / Towers Status
            </div>
            {structureStatuses.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-slate-200 font-medium" title={s.label}>
                  {s.struckByPlayer ? '▸ ' : ''}
                  {s.label}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-mono-tabular text-[9px] font-bold uppercase shrink-0 ${
                    s.condition === 'COLLAPSED'
                      ? 'bg-red-950/90 text-red-300 border border-red-500/60'
                      : s.condition === 'DAMAGED'
                        ? 'bg-amber-950/90 text-amber-300 border border-amber-500/60'
                        : 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/50'
                  }`}
                >
                  {s.condition === 'COLLAPSED'
                    ? s.collapsePct >= 95
                      ? 'COLLAPSED'
                      : `COLLAPSING ${s.collapsePct}%`
                    : s.condition === 'DAMAGED'
                      ? 'DAMAGED · STANDING'
                      : 'INTACT'}
                </span>
              </div>
            ))}
          </div>
        )}

        {finalState && (
          <div className="grid grid-cols-3 gap-1.5 bg-[#050912]/90 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-tabular text-[11px]">
            <div>
              <div className="text-[9px] text-slate-400 uppercase">Speed</div>
              <div className="font-bold text-slate-100">{Math.round(finalState.iasKt)} kt</div>
            </div>
            <div>
              <div className="text-[9px] text-slate-400 uppercase">Dist</div>
              <div className="font-bold text-slate-100">{finalState.distanceFlownNm.toFixed(1)} NM</div>
            </div>
            <div>
              <div className="text-[9px] text-slate-400 uppercase">Time</div>
              <div className="font-bold text-slate-100">
                {Math.floor(finalState.flightTimeSec / 60)}m {Math.round(finalState.flightTimeSec % 60)}s
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            data-start="true"
            onClick={onRespawn}
            className="py-1.5 px-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
          >
            RWY {runwayId}
          </button>
          <button
            type="button"
            onClick={onRespawnApproach10nm}
            className="py-1.5 px-2 bg-violet-700 hover:bg-violet-600 text-white border border-violet-500/70 font-display font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
          >
            10 NM ILS
          </button>
          <button
            type="button"
            onClick={onBackToTitle}
            className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-medium text-[11px] rounded-lg transition-colors cursor-pointer"
          >
            Dispatch
          </button>
        </div>
      </aside>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Flight Paused"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="w-full max-w-md bg-[#0b111d] border border-slate-700 rounded-xl p-6 shadow-2xl flex flex-col gap-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-100">Flight Paused</h2>
          <p className="text-sm text-slate-300 mt-1">
            {aircraftName} · {airportIcao} RWY {runwayId}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Resume Flight
          </button>
          <button
            type="button"
            onClick={onRespawn}
            className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-display font-bold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Respawn on Runway {runwayId}
          </button>
          <button
            type="button"
            onClick={onRespawnApproach10nm}
            className="w-full py-2.5 px-4 bg-violet-700 hover:bg-violet-600 text-white border border-violet-500 font-display font-bold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Start 10 NM ILS Approach (RWY {runwayId})
          </button>
          <button
            type="button"
            onClick={onBackToTitle}
            className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer"
          >
            Return to Flight Dispatch
          </button>
        </div>
      </div>
    </div>
  );
}
