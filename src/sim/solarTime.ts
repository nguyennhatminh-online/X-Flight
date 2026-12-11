export type DaylightPhase = 'DAY' | 'GOLDEN' | 'TWILIGHT' | 'NIGHT';

export interface SolarEnvironment {
  timestampMs: number;
  utcOffsetHours: number;
  localTimeStr: string;
  tzLabel: string;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  /** Unit vector pointing toward sun in Three.js world space (+X East, +Y Up, +Z South) */
  sunDir: { x: number; y: number; z: number };
  /** 0 = deep night, 1 = bright daylight */
  dayFactor: number;
  /** 0..1 intensity of golden sunset/sunrise glow */
  twilightFactor: number;
  /** True when runway/city/cockpit night lighting should be illuminated */
  lightsOn: boolean;
  phase: DaylightPhase;
}

/**
 * Determine standard timezone UTC offset in hours from longitude / major flight regions.
 */
export function getTimezoneOffsetHours(lat: number, lon: number): number {
  // Exact regional mappings for our 5 flight regions
  if (lat > 5 && lat < 25 && lon > 97 && lon < 112) return 7; // Vietnam & Thailand (UTC+7)
  if (lat > 28 && lat < 46 && lon > 128 && lon < 147) return 9; // Japan (UTC+9)
  if (lat > 49 && lat < 60 && lon > -8 && lon < 2) return 0; // UK (UTC+0)
  if (lat > 30 && lat < 49 && lon > -126 && lon < -114) return -8; // US Pacific (UTC-8)
  return Math.max(-12, Math.min(14, Math.round(lon / 15)));
}

/**
 * Compute real astronomical sun elevation, azimuth, local clock, and day/night lighting parameters
 * from a UTC epoch timestamp (ms) and geodetic position (lat, lon).
 */
export function computeSolarEnvironment(
  timestampMs: number,
  lat: number,
  lon: number,
  manualOffsetHours = 0,
): SolarEnvironment {
  const effectiveMs = timestampMs + manualOffsetHours * 3600_000;
  const date = new Date(effectiveMs);
  const utcOffsetHours = getTimezoneOffsetHours(lat, lon);

  // Format local clock at the aircraft's current timezone
  const localMs = effectiveMs + utcOffsetHours * 3600_000;
  const localDate = new Date(localMs);
  const hh = String(localDate.getUTCHours()).padStart(2, '0');
  const mm = String(localDate.getUTCMinutes()).padStart(2, '0');
  const localTimeStr = `${hh}:${mm}`;
  const tzLabel = `UTC${utcOffsetHours >= 0 ? '+' : ''}${utcOffsetHours}`;

  // Day of year (1..366)
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((effectiveMs - startOfYear) / 86_400_000) + 1;

  // Solar declination angle (degrees)
  const declDeg = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const declRad = (declDeg * Math.PI) / 180;
  const latRad = (Math.max(-89, Math.min(89, lat)) * Math.PI) / 180;

  // Fractional UTC hour -> Local Solar Time via exact longitude (15° per hour)
  const utcHours =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const solarTimeHours = (((utcHours + lon / 15) % 24) + 24) % 24;
  const hourAngleDeg = (solarTimeHours - 12) * 15;
  const haRad = (hourAngleDeg * Math.PI) / 180;

  // Solar elevation angle
  const sinElev =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const elevRad = Math.asin(Math.max(-1, Math.min(1, sinElev)));
  const sunElevationDeg = (elevRad * 180) / Math.PI;

  // Solar azimuth (0=North, 90=East, 180=South, 270=West)
  const cosElev = Math.max(0.0001, Math.cos(elevRad));
  const cosAz =
    (Math.sin(declRad) - Math.sin(latRad) * sinElev) /
    (Math.max(0.0001, Math.cos(latRad)) * cosElev);
  let azDeg = (Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180) / Math.PI;
  if (hourAngleDeg > 0) {
    azDeg = 360 - azDeg;
  }
  const azRad = (azDeg * Math.PI) / 180;

  // Convert azimuth/elevation into Three.js world unit vector (+X East, +Y Up, -Z North, +Z South)
  const sunDir = {
    x: Math.cos(elevRad) * Math.sin(azRad),
    y: Math.sin(elevRad),
    z: -Math.cos(elevRad) * Math.cos(azRad),
  };

  // Smooth daylight & golden-hour curves
  const dayFactor = Math.max(0, Math.min(1, (sunElevationDeg + 6) / 20));
  const twilightFactor = Math.max(0, 1 - Math.abs(sunElevationDeg - 2) / 11);
  const lightsOn = sunElevationDeg < 5;

  let phase: DaylightPhase = 'DAY';
  if (sunElevationDeg < -6) phase = 'NIGHT';
  else if (sunElevationDeg < 0) phase = 'TWILIGHT';
  else if (sunElevationDeg < 11) phase = 'GOLDEN';

  return {
    timestampMs: effectiveMs,
    utcOffsetHours,
    localTimeStr,
    tzLabel,
    sunElevationDeg,
    sunAzimuthDeg: azDeg,
    sunDir,
    dayFactor,
    twilightFactor,
    lightsOn,
    phase,
  };
}
