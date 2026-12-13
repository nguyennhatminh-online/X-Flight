import {
  computeRollingDigitOffsets,
  computeRollingDrumState,
  RollingDrumMode,
} from '../sim/aircraftSystems';

interface RollingDigitalReadoutProps {
  value: number;
  mode: RollingDrumMode;
  className?: string;
  fineClassName?: string;
  prefix?: string;
  suffix?: string;
  testId?: string;
}

/**
 * Smooth vertical sliding digital counter (authentic aviation PFD / HUD rolling meter).
 * Direction strictly matches real aircraft rolling drums & tapes:
 * - Value INCREASES -> digits slide DOWNWARD (higher digit enters from TOP, current exits BOTTOM).
 * - Value DECREASES -> digits slide UPWARD (lower digit enters from BOTTOM, current exits TOP).
 */
export function RollingDigitalReadout({
  value,
  mode,
  className = '',
  fineClassName = 'text-amber-200',
  prefix,
  suffix,
  testId,
}: RollingDigitalReadoutProps) {
  const display = computeRollingDrumState(value, mode);

  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center font-mono-tabular leading-none select-none ${className}`}
    >
      {prefix ? <span className="mr-0.5">{prefix}</span> : null}
      <span className="relative inline-flex items-center bg-[#040914] border border-slate-700/80 rounded px-1 py-0.5 shadow-inner overflow-hidden">
        {display.columns.map((col, idx) => {
          const isWide = col.currentLabel.length > 1;
          const offsets = computeRollingDigitOffsets(col.scrollFrac, 100);
          return (
            <span key={idx} className="inline-flex items-center">
              <span
                className={`relative inline-block overflow-hidden text-center h-[1.22em] ${
                  isWide ? 'w-[1.58em]' : 'w-[0.74em]'
                } ${idx > 0 ? 'border-l border-slate-800/80' : ''} ${
                  col.isFineDrum ? fineClassName : ''
                }`}
              >
                {/* Higher digit enters from TOP (-100% -> 0%) and moves DOWN as value increases */}
                <span
                  data-role="next"
                  style={{
                    transform: `translate3d(0, ${offsets.nextY.toFixed(2)}%, 0)`,
                    willChange: 'transform',
                  }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  {col.nextLabel}
                </span>
                {/* Current digit sits at center (0% -> +100%), moving DOWN on increase and UP on decrease */}
                <span
                  data-role="current"
                  style={{
                    transform: `translate3d(0, ${offsets.currentY.toFixed(2)}%, 0)`,
                    willChange: 'transform',
                  }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  {col.currentLabel}
                </span>
                {/* Lower digit enters from BOTTOM (+100% -> 0%) and moves UP as value decreases */}
                <span
                  data-role="prev"
                  style={{
                    transform: `translate3d(0, ${offsets.prevY.toFixed(2)}%, 0)`,
                    willChange: 'transform',
                  }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  {col.prevLabel}
                </span>
              </span>
              {display.decimalAfterIndex === idx ? (
                <span className="px-[1px] font-bold opacity-90">.</span>
              ) : null}
            </span>
          );
        })}
        {/* Subtle top & bottom cylinder depth vignette so vertical roll direction is crisp and unmistakable */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded"
          style={{
            background:
              'linear-gradient(180deg, rgba(2,6,23,0.48) 0%, rgba(2,6,23,0) 24%, rgba(2,6,23,0) 76%, rgba(2,6,23,0.48) 100%)',
          }}
        />
      </span>
      {suffix ? <span className="ml-1 text-[0.72em] opacity-80">{suffix}</span> : null}
    </span>
  );
}
