import { AircraftSpec } from '../data/aircraft';
import { haversineNm } from './navigation';

export type ConflictZoneStatus = 'ACTIVE_WARZONE' | 'RESTRICTED_AIR_DEFENSE';
export type ConflictThreatLevel = 'EXTREME' | 'HIGH' | 'MODERATE';

export interface ConflictZoneSpec {
  id: string;
  name: string;
  region: string;
  status: ConflictZoneStatus;
  threatLevel: ConflictThreatLevel;
  lat: number;
  lon: number;
  /** Active air-defense engagement radius in nautical miles */
  radiusNm: number;
  /** Maximum engagement ceiling (ft MSL) for SAM batteries */
  maxAltFt: number;
  /** Air defense weapon types active in this zone */
  defenses: string;
  advisory: string;
}

export interface ConflictZoneAssessment {
  insideZone: ConflictZoneSpec | null;
  nearestZone: ConflictZoneSpec | null;
  nearestDistNm: number;
  /** Warning state for RWR / HUD */
  rwrState: 'CLEAR' | 'APPROACHING' | 'LOCKED' | 'MISSILE_LAUNCH';
  /** Probability per second of SAM/AAA engagement while inside active zone */
  engagementRiskPct: number;
  warningText: string;
}

/**
 * Global Active Conflict & High-Threat Air Defense Zones (exact real-world coordinates).
 * Flying through an ACTIVE_WARZONE or unauthorized RESTRICTED_AIR_DEFENSE triggers RWR radar locks,
 * visible 3D SAM missile trails / AAA flak bursts, and a real chance of being shot down or damaged!
 */
export const GLOBAL_CONFLICT_ZONES: readonly ConflictZoneSpec[] = [
  {
    id: 'warzone-eastern-europe',
    name: 'Eastern Europe Frontline (Donbas / Black Sea)',
    region: 'Europe',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'EXTREME',
    lat: 48.05,
    lon: 37.6,
    radiusNm: 165,
    maxAltFt: 58000,
    defenses: 'S-300 / Patriot / Buk SAM & AAA',
    advisory: 'ACTIVE CONFLICT AIRSPACE — NOTAM CLOSED — EXTREME SAM THREAT',
  },
  {
    id: 'warzone-levant-east-med',
    name: 'Levant / Eastern Mediterranean Corridor',
    region: 'Middle East',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'HIGH',
    lat: 33.4,
    lon: 35.85,
    radiusNm: 110,
    maxAltFt: 50000,
    defenses: 'Long-Range SAM & Iron Dome / AAA',
    advisory: 'ACTIVE CONFLICT ZONE — HIGH SAM / INTERCEPT RISK',
  },
  {
    id: 'warzone-red-sea-bab-el-mandeb',
    name: 'Red Sea / Bab el-Mandeb Air Corridor',
    region: 'Middle East',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'HIGH',
    lat: 14.3,
    lon: 42.9,
    radiusNm: 120,
    maxAltFt: 42000,
    defenses: 'Coastal SAM Batteries & Naval Air Defense',
    advisory: 'ACTIVE MARITIME CONFLICT ZONE — SAM ENGAGEMENT RISK',
  },
  {
    id: 'warzone-khartoum-sudan',
    name: 'Khartoum / Sudan Conflict Airspace',
    region: 'Africa',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'HIGH',
    lat: 15.55,
    lon: 32.55,
    radiusNm: 95,
    maxAltFt: 32000,
    defenses: 'MANPADS & Heavy AAA Batteries',
    advisory: 'ACTIVE CONFLICT AIRSPACE — ANTI-AIRCRAFT FIRE REPORTED',
  },
  {
    id: 'warzone-myanmar-shan',
    name: 'Northern Myanmar / Shan Airspace',
    region: 'Asia',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'MODERATE',
    lat: 22.35,
    lon: 97.1,
    radiusNm: 80,
    maxAltFt: 24000,
    defenses: 'Mobile AAA & Tactical MANPADS',
    advisory: 'ACTIVE CONFLICT ZONE — LOW/MEDIUM ALTITUDE AAA RISK',
  },
  {
    id: 'restricted-korean-dmz',
    name: 'Korean Peninsula DMZ Buffer',
    region: 'Asia',
    status: 'ACTIVE_WARZONE',
    threatLevel: 'HIGH',
    lat: 38.05,
    lon: 127.1,
    radiusNm: 26,
    maxAltFt: 52000,
    defenses: 'Integrated SAM & Border AAA',
    advisory: 'RESTRICTED DEMILITARIZED ZONE — HIGH AIR DEFENSE ALERT',
  },
  {
    id: 'restricted-area51-r4808n',
    name: 'Area 51 Restricted Airspace (R-4808N)',
    region: 'United States',
    status: 'RESTRICTED_AIR_DEFENSE',
    threatLevel: 'MODERATE',
    lat: 37.235,
    lon: -115.8111,
    radiusNm: 18,
    maxAltFt: 65000,
    defenses: 'Classified Flight Test Air Defense / Intercept',
    advisory: 'RESTRICTED R-4808N (GROOM LAKE) — AUTHORIZED TEST FLIGHTS ONLY',
  },
];

/**
 * Evaluates live conflict zone status & RWR threat level for any aircraft position.
 */
export function evaluateConflictZoneThreat(
  lat: number,
  lon: number,
  altFt: number,
  onGround: boolean,
  aircraft: AircraftSpec,
  missileInbound: boolean,
): ConflictZoneAssessment {
  let insideZone: ConflictZoneSpec | null = null;
  let nearestZone: ConflictZoneSpec | null = null;
  let nearestDistNm = Infinity;

  for (const z of GLOBAL_CONFLICT_ZONES) {
    const d = haversineNm(lat, lon, z.lat, z.lon);
    if (d < nearestDistNm) {
      nearestDistNm = d;
      nearestZone = z;
    }
    if (d <= z.radiusNm && (!insideZone || z.threatLevel === 'EXTREME')) {
      insideZone = z;
    }
  }

  if (!insideZone) {
    // Buffer warning within 35 NM of any active warzone perimeter
    if (nearestZone && nearestDistNm <= nearestZone.radiusNm + 35 && nearestZone.status === 'ACTIVE_WARZONE') {
      return {
        insideZone: null,
        nearestZone,
        nearestDistNm,
        rwrState: 'APPROACHING',
        engagementRiskPct: 0,
        warningText: `APPROACHING ACTIVE WARZONE: ${nearestZone.name} (${Math.max(1, Math.round(nearestDistNm - nearestZone.radiusNm))} NM)`,
      };
    }
    return {
      insideZone: null,
      nearestZone,
      nearestDistNm,
      rwrState: 'CLEAR',
      engagementRiskPct: 0,
      warningText: '',
    };
  }

  // On the ground at Area 51 / Groom Lake test base -> cleared as authorized test flight (no friendly-fire on runway!)
  if (onGround && insideZone.status === 'RESTRICTED_AIR_DEFENSE') {
    return {
      insideZone,
      nearestZone,
      nearestDistNm,
      rwrState: 'APPROACHING',
      engagementRiskPct: 0,
      warningText: `R-4808N TEST BASE · ${insideZone.name}`,
    };
  }

  // Above SAM ceiling (e.g. SR-71 at FL750) -> radar tracks, cannot shoot down!
  if (altFt > insideZone.maxAltFt) {
    return {
      insideZone,
      nearestZone,
      nearestDistNm,
      rwrState: 'APPROACHING',
      engagementRiskPct: 5,
      warningText: `ABOVE SAM CEILING (${Math.round(insideZone.maxAltFt / 100)}00 FT) · ${insideZone.name}`,
    };
  }

  const baseRisk =
    insideZone.threatLevel === 'EXTREME'
      ? 85
      : insideZone.threatLevel === 'HIGH'
        ? 62
        : insideZone.status === 'RESTRICTED_AIR_DEFENSE'
          ? 28
          : 42;
  // Stealth fighters & supersonic jets have reduced radar lock probability
  const stealthReduction =
    aircraft.id === 'f22' || aircraft.id === 'su57'
      ? 0.45
      : aircraft.id === 'sr71'
        ? 0.35
        : aircraft.propulsion === 'military'
          ? 0.68
          : 1.0;

  const engagementRiskPct = Math.round(Math.max(10, Math.min(95, baseRisk * stealthReduction)));

  return {
    insideZone,
    nearestZone,
    nearestDistNm,
    rwrState: missileInbound ? 'MISSILE_LAUNCH' : 'LOCKED',
    engagementRiskPct,
    warningText: missileInbound
      ? `MISSILE LAUNCH! SAM INBOUND — ${insideZone.name}`
      : `RWR SAM LOCK · ${insideZone.name} (${insideZone.defenses})`,
  };
}

/**
 * Evaluates whether an inbound SAM/AAA shot hits or misses (high-G evasive maneuvers or high Mach can evade!).
 */
export function resolveAntiAirEngagement(params: {
  aircraft: AircraftSpec;
  gForce: number;
  mach: number;
  rollDeg: number;
  hullIntegrityPct: number;
  threatLevel: ConflictThreatLevel;
  deterministicRoll?: number; // 0..1 for unit tests
}): {
  evaded: boolean;
  fatal: boolean;
  hullDamagePct: number;
  summary: string;
} {
  const roll = params.deterministicRoll ?? Math.random();
  // Evasion bonus from pulling hard G's, banking steeply, flying supersonic, or stealth airframe
  const evadeChance = Math.min(
    0.78,
    (params.gForce > 2.2 ? 0.28 : 0) +
      (Math.abs(params.rollDeg) > 42 ? 0.16 : 0) +
      (params.mach > 1.2 ? 0.22 : 0) +
      (params.aircraft.id === 'f22' || params.aircraft.id === 'su57' ? 0.22 : 0) +
      (params.threatLevel === 'MODERATE' ? 0.2 : params.threatLevel === 'HIGH' ? 0.08 : 0.02),
  );

  if (roll < evadeChance) {
    return {
      evaded: true,
      fatal: false,
      hullDamagePct: 0,
      summary: 'SAM / AAA PROXIMITY MISS — EVADED!',
    };
  }

  const baseDmg = params.threatLevel === 'EXTREME' ? 88 : params.threatLevel === 'HIGH' ? 66 : 45;
  const armorScale = 90 / Math.max(30, params.aircraft.structuralDurability);
  const hullDamagePct = Math.round(Math.max(25, Math.min(100, baseDmg * armorScale)));
  const fatal = params.hullIntegrityPct - hullDamagePct <= 0;

  return {
    evaded: false,
    fatal,
    hullDamagePct,
    summary: fatal
      ? `SHOT DOWN BY AIR DEFENSE SAM / AAA (${params.threatLevel} THREAT)`
      : `SAM SHRAPNEL HIT — HULL -${hullDamagePct}% · EMERGENCY DIVERT!`,
  };
}
