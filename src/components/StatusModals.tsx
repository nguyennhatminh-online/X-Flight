import { FlightState } from '../sim/flightPhysics';
import { GamePhase } from './FlightCanvas';

interface StatusModalsProps {
  phase: GamePhase;
  finalState: FlightState | null;
  aircraftName: string;
  airportIcao: string;
  runwayId: string;
  onResume: () => void;
  onRespawn: () => void;
  onBackToTitle: () => void;
}

export function StatusModals({
  phase,
  finalState,
  aircraftName,
  airportIcao,
  runwayId,
  onResume,
  onRespawn,
  onBackToTitle,
}: StatusModalsProps) {
  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isCrash = phase === 'gameover';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isCrash ? 'Aircraft Hull Loss Summary' : 'Flight Paused'}
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="w-full max-w-md bg-[#0b111d] border border-slate-700 rounded-xl p-6 shadow-2xl flex flex-col gap-5">
        <div>
          <h2
            className={`font-display text-2xl font-bold ${
              isCrash ? 'text-red-400' : 'text-slate-100'
            }`}
          >
            {isCrash ? 'Aircraft Destroyed' : 'Flight Paused'}
          </h2>
          <p className="text-sm text-slate-300 mt-1">
            {isCrash
              ? finalState?.crashReason || 'Critical structural impact detected.'
              : `${aircraftName} · ${airportIcao} RWY ${runwayId}`}
          </p>
        </div>

        {isCrash && finalState && (
          <div className="grid grid-cols-3 gap-2.5 bg-[#060910] border border-slate-800 rounded-lg p-3 font-mono-tabular">
            <div>
              <div className="text-[11px] text-slate-400">Impact Speed</div>
              <div className="text-base font-bold text-slate-100">{Math.round(finalState.iasKt)} kt</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Distance</div>
              <div className="text-base font-bold text-slate-100">{finalState.distanceFlownNm.toFixed(1)} NM</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Flight Time</div>
              <div className="text-base font-bold text-slate-100">
                {Math.floor(finalState.flightTimeSec / 60)}m {Math.round(finalState.flightTimeSec % 60)}s
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {!isCrash && (
            <button
              type="button"
              onClick={onResume}
              className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-sm rounded-lg transition-colors cursor-pointer"
            >
              Resume Flight
            </button>
          )}
          <button
            type="button"
            data-start={isCrash ? 'true' : undefined}
            onClick={onRespawn}
            className={`w-full py-2.5 px-4 font-display font-bold text-sm rounded-lg transition-colors cursor-pointer ${
              isCrash
                ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600'
            }`}
          >
            Respawn on Runway {runwayId}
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
