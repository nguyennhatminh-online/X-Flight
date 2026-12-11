export type GpwsSeverity = 'NONE' | 'CALLOUT' | 'CAUTION' | 'WARNING';

export interface GpwsAlert {
  code: string;
  text: string;
  speech: string;
  severity: GpwsSeverity;
}

export interface GpwsInput {
  aglFt: number;
  prevAglFt: number;
  vsFpm: number;
  iasKt: number;
  pitchDeg: number;
  rollDeg: number;
  gearDown: boolean;
  flaps: number;
  throttle: number;
  onGround: boolean;
  crashed: boolean;
  isAirbus: boolean;
}

const ALTITUDE_CALLOUTS: { ft: number; label: string; speech: string }[] = [
  { ft: 2500, label: '2500', speech: 'Two thousand five hundred' },
  { ft: 1000, label: '1000', speech: 'One thousand' },
  { ft: 500, label: '500', speech: 'Five hundred' },
  { ft: 400, label: '400', speech: 'Four hundred' },
  { ft: 300, label: '300', speech: 'Three hundred' },
  { ft: 200, label: 'MINIMUMS', speech: 'Minimums, two hundred' },
  { ft: 100, label: '100', speech: 'One hundred' },
  { ft: 50, label: '50', speech: 'Fifty' },
  { ft: 40, label: '40', speech: 'Forty' },
  { ft: 30, label: '30', speech: 'Thirty' },
  { ft: 20, label: '20', speech: 'Twenty' },
  { ft: 10, label: '10', speech: 'Ten' },
];

/**
 * Ground Proximity Warning System (GPWS / EGPWS) Evaluator
 * Checks safety modes (Mode 1-4 + Bank Angle) by priority, then Radio Altimeter descent callouts.
 */
export function evaluateGpws(input: GpwsInput): GpwsAlert {
  if (input.onGround || input.crashed) {
    return { code: 'NONE', text: '', speech: '', severity: 'NONE' };
  }

  const { aglFt, prevAglFt, vsFpm, iasKt, pitchDeg, rollDeg, gearDown, flaps, throttle, isAirbus } = input;

  // Priority 1: Mode 1/2 PULL UP (Severe sink rate or rapid terrain closure)
  const severeSink =
    (aglFt < 1200 && vsFpm < -1800) ||
    (aglFt < 2450 && vsFpm < -2900) ||
    (aglFt < 650 && pitchDeg < -9 && iasKt > 135 && vsFpm < -1200);
  if (severeSink) {
    return {
      code: 'PULL_UP',
      text: 'WHOOP WHOOP · PULL UP',
      speech: 'Pull up! Pull up!',
      severity: 'WARNING',
    };
  }

  // Priority 2: Mode 2 TERRAIN
  if (aglFt < 800 && pitchDeg < -7 && iasKt > 150) {
    return {
      code: 'TERRAIN',
      text: 'TERRAIN · TERRAIN',
      speech: 'Terrain, terrain',
      severity: 'WARNING',
    };
  }

  // Priority 3: Mode 1 SINK RATE
  if (aglFt < 2450 && vsFpm < -1500) {
    return {
      code: 'SINK_RATE',
      text: 'SINK RATE',
      speech: 'Sink rate',
      severity: 'CAUTION',
    };
  }

  // Priority 4: Mode 4 TOO LOW GEAR / FLAPS
  if (aglFt < 500 && vsFpm < -150 && !gearDown && iasKt < 230) {
    return {
      code: 'TOO_LOW_GEAR',
      text: 'TOO LOW · GEAR',
      speech: 'Too low, gear',
      severity: 'CAUTION',
    };
  }
  if (aglFt < 280 && vsFpm < -150 && gearDown && flaps === 0 && iasKt < 190) {
    return {
      code: 'TOO_LOW_FLAPS',
      text: 'TOO LOW · FLAPS',
      speech: 'Too low, flaps',
      severity: 'CAUTION',
    };
  }

  // Priority 5: Mode 3 DON'T SINK (altitude loss right after takeoff with high thrust)
  if (aglFt > 50 && aglFt < 700 && vsFpm < -400 && throttle > 0.65) {
    return {
      code: 'DONT_SINK',
      text: "DON'T SINK",
      speech: "Don't sink",
      severity: 'CAUTION',
    };
  }

  // Priority 6: BANK ANGLE
  if ((aglFt < 1500 && Math.abs(rollDeg) > 35) || Math.abs(rollDeg) > 48) {
    return {
      code: 'BANK_ANGLE',
      text: 'BANK ANGLE',
      speech: 'Bank angle, bank angle',
      severity: 'CAUTION',
    };
  }

  // Priority 7: Airbus RETARD flare reminder below 25ft AGL with throttle above idle
  if (isAirbus && aglFt <= 25 && aglFt > 3 && vsFpm < -50 && throttle > 0.12 && gearDown) {
    return {
      code: 'RETARD',
      text: 'RETARD · RETARD',
      speech: 'Retard, retard',
      severity: 'CALLOUT',
    };
  }

  // Priority 8: Radio Altimeter Descent Callouts (crossing downward across threshold)
  if (vsFpm < -40) {
    for (const c of ALTITUDE_CALLOUTS) {
      if (prevAglFt > c.ft && aglFt <= c.ft) {
        return {
          code: `RA_${c.ft}`,
          text: c.label === 'MINIMUMS' ? 'MINIMUMS · 200 FT' : `${c.label} FT`,
          speech: c.speech,
          severity: 'CALLOUT',
        };
      }
    }
  }

  return { code: 'NONE', text: '', speech: '', severity: 'NONE' };
}
