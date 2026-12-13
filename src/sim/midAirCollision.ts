export type MidAirSeverity = 'NONE' | 'GRAZE_INTACT' | 'WING_CLIP_FLYABLE' | 'SEVERE_DAMAGE_FLYABLE' | 'CATASTROPHIC_BREAKUP';

export interface MidAirCollisionParams {
  ownX: number;
  ownY: number;
  ownZ: number;
  ownWingspanM: number;
  ownDurability: number;
  ownHullIntegrityPct: number;
  ownSpeedKt: number;
  ownHeadingDeg: number;
  otherX: number;
  otherY: number;
  otherZ: number;
  otherWingspanM: number;
  otherSpeedKt: number;
  otherHeadingDeg: number;
  otherCallsign: string;
  otherAircraftId: string;
}

export interface MidAirCollisionResult {
  collided: boolean;
  severity: MidAirSeverity;
  fatal: boolean;
  hullDamagePct: number;
  /** Persistent asymmetric roll torque induced by sheared wingtip/aileron (like Gol 1907!) */
  rollBiasDegPerSec: number;
  /** Pitch trim bias from horizontal stabilizer damage */
  pitchBiasDegPerSec: number;
  /** Additional aerodynamic drag ratio (0..0.45) */
  dragPenalty: number;
  /** Which side of the airframe was clipped */
  damagedSide: 'none' | 'left' | 'right' | 'center';
  summary: string;
}

/**
 * Realistic Tiered Mid-Air Collision Physics (inspired by Gol 1907 / Legacy 600):
 * - Direct center-fuselage high-energy impact -> catastrophic breakup (fatal).
 * - Wingtip / outer-wing clip -> shears winglet / damages wing, induces roll torque & hull damage,
 *   but aircraft REMAINS FLYABLE so the pilot can fight roll or limp back (or lose control if unrecovered!).
 * - Light grazing brush -> minor structural scuff, aircraft stays intact & fully flyable!
 */
export function evaluateMidAirCollision(p: MidAirCollisionParams): MidAirCollisionResult {
  const dx = p.otherX - p.ownX;
  const dy = p.otherY - p.ownY;
  const dz = p.otherZ - p.ownZ;
  const horizDistM = Math.hypot(dx, dz);
  const vertDistM = Math.abs(dy);
  const dist3dM = Math.hypot(horizDistM, vertDistM);

  const combinedHalfSpanM = (p.ownWingspanM + p.otherWingspanM) * 0.5;
  const verticalEnvelopeM = Math.max(9.5, (p.ownWingspanM + p.otherWingspanM) * 0.14);
  const outerContactRadiusM = Math.max(24, combinedHalfSpanM * 0.96);

  if (horizDistM > outerContactRadiusM || vertDistM > verticalEnvelopeM) {
    return {
      collided: false,
      severity: 'NONE',
      fatal: false,
      hullDamagePct: 0,
      rollBiasDegPerSec: 0,
      pitchBiasDegPerSec: 0,
      dragPenalty: 0,
      damagedSide: 'none',
      summary: '',
    };
  }

  // Compute relative closing velocity vector (head-on closing = much higher kinetic energy than overtaking!)
  const ownRad = (p.ownHeadingDeg * Math.PI) / 180;
  const otherRad = (p.otherHeadingDeg * Math.PI) / 180;
  const relVx = Math.sin(ownRad) * p.ownSpeedKt - Math.sin(otherRad) * p.otherSpeedKt;
  const relVz = -Math.cos(ownRad) * p.ownSpeedKt - -Math.cos(otherRad) * p.otherSpeedKt;
  const closingSpeedKt = Math.hypot(relVx, relVz);

  // Determine left vs right wing hit using cross product against ownship forward heading
  const fwdX = Math.sin(ownRad);
  const fwdZ = -Math.cos(ownRad);
  const rightX = Math.cos(ownRad);
  const rightZ = Math.sin(ownRad);
  const sideDot = dx * rightX + dz * rightZ;
  const forwardDot = dx * fwdX + dz * fwdZ;
  const damagedSide: 'left' | 'right' | 'center' =
    Math.abs(sideDot) < Math.max(4, p.ownWingspanM * 0.12)
      ? 'center'
      : sideDot > 0
        ? 'right'
        : 'left';

  // Core fuselage collision radius (direct body-to-body impact)
  const coreRadiusM = Math.max(8, Math.min(16, combinedHalfSpanM * 0.28));
  const durabilityScale = 85 / Math.max(30, p.ownDurability);
  const energyFactor = Math.max(0.35, Math.min(2.2, closingSpeedKt / 360));

  // Case 1: Direct fuselage core hit at high closing speed -> Catastrophic Breakup
  if (dist3dM <= coreRadiusM && closingSpeedKt >= 160) {
    return {
      collided: true,
      severity: 'CATASTROPHIC_BREAKUP',
      fatal: true,
      hullDamagePct: 100,
      rollBiasDegPerSec: 0,
      pitchBiasDegPerSec: 0,
      dragPenalty: 0,
      damagedSide: 'center',
      summary: `Catastrophic mid-air collision with ${p.otherCallsign} (${p.otherAircraftId.toUpperCase()}) at ${Math.round(closingSpeedKt)} KT closing`,
    };
  }

  // Case 2: Outer wingtip graze (outer 25% of span) -> Aircraft remains nearly intact & fully flyable!
  if (horizDistM >= outerContactRadiusM * 0.74) {
    const dmg = Math.round(Math.max(8, Math.min(22, 12 * energyFactor * durabilityScale)));
    const remaining = p.ownHullIntegrityPct - dmg;
    const fatal = remaining <= 0;
    const sideSign = damagedSide === 'left' ? -1 : damagedSide === 'right' ? 1 : 0;
    return {
      collided: true,
      severity: fatal ? 'CATASTROPHIC_BREAKUP' : 'GRAZE_INTACT',
      fatal,
      hullDamagePct: dmg,
      rollBiasDegPerSec: sideSign * 2.2,
      pitchBiasDegPerSec: 0,
      dragPenalty: 0.05,
      damagedSide,
      summary: fatal
        ? `Structural failure after wingtip graze with ${p.otherCallsign}`
        : `MID-AIR WINGTIP GRAZE WITH ${p.otherCallsign} — ${damagedSide.toUpperCase()} WINGLET DAMAGED · AIRCRAFT INTACT & FLYABLE`,
    };
  }

  // Case 3: Mid-wing / stabilizer clip (Gol 1907-style!) — Heavy asymmetric wing damage & roll torque,
  // aircraft stays airborne & flyable (must fight roll / divert to emergency landing, or risk spiraling into terrain!)
  const isMidSevere = horizDistM < outerContactRadiusM * 0.48 && closingSpeedKt > 420;
  const baseDmg = isMidSevere ? 54 : 34;
  const dmg = Math.round(Math.max(18, Math.min(78, baseDmg * energyFactor * durabilityScale)));
  const remaining = p.ownHullIntegrityPct - dmg;
  const fatal = remaining <= 0;
  const sideSign = damagedSide === 'left' ? -1 : 1;
  // Sheared left wing loses lift on the left -> rolls left (negative roll rate); sheared right wing rolls right
  const rollTorque = sideSign * (isMidSevere ? 11.5 : 6.2);
  const pitchTorque = forwardDot < 0 ? -2.4 : 1.1;

  return {
    collided: true,
    severity: fatal
      ? 'CATASTROPHIC_BREAKUP'
      : isMidSevere
        ? 'SEVERE_DAMAGE_FLYABLE'
        : 'WING_CLIP_FLYABLE',
    fatal,
    hullDamagePct: dmg,
    rollBiasDegPerSec: rollTorque,
    pitchBiasDegPerSec: pitchTorque,
    dragPenalty: isMidSevere ? 0.24 : 0.12,
    damagedSide,
    summary: fatal
      ? `Mid-air breakup after severe collision with ${p.otherCallsign}`
      : isMidSevere
        ? `GOL-1907 STYLE WING SHEAR WITH ${p.otherCallsign} — ${damagedSide.toUpperCase()} WING SEVERELY DAMAGED · FIGHT ROLL & DIVERT!`
        : `MID-AIR CLIP WITH ${p.otherCallsign} — ${damagedSide.toUpperCase()} WING DAMAGED · AIRCRAFT FLYABLE`,
  };
}
