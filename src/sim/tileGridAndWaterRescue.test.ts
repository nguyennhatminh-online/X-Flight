import assert from 'node:assert/strict';
import test from 'node:test';
import { getAirportByIcao, getAllKnownAirports } from '../data/airports';
import { createDefaultAircraftLights } from './flightPhysics';
import { planLodSatelliteTiles, TILE_GRID_SPECS } from './tileGridConfig';
import {
  assessWaterSurface,
  evaluateManualWaterRescue,
  evaluateServerWaterDistressPings,
  WATER_RESCUE_WINDOW_MS,
  WaterDistressPing,
} from './waterRescue';

test('Massive satellite tile grid covers 100% of Low 30x30, Medium 40x40, High 60x60, Ultra 100x100 with zero gaps/overlaps', () => {
  assert.equal(TILE_GRID_SPECS.low.gridSize, 30);
  assert.equal(TILE_GRID_SPECS.low.totalBaseTiles, 900);
  assert.equal(TILE_GRID_SPECS.medium.gridSize, 40);
  assert.equal(TILE_GRID_SPECS.medium.totalBaseTiles, 1600);
  assert.equal(TILE_GRID_SPECS.high.gridSize, 60);
  assert.equal(TILE_GRID_SPECS.high.totalBaseTiles, 3600);
  assert.equal(TILE_GRID_SPECS.ultra.gridSize, 100);
  assert.equal(TILE_GRID_SPECS.ultra.totalBaseTiles, 10000);

  const baseZoom = 14;
  const cx = 13008;
  const cy = 7204;

  for (const quality of ['low', 'medium', 'high', 'ultra'] as const) {
    const spec = TILE_GRID_SPECS[quality];
    const tiles = planLodSatelliteTiles(cx, cy, baseZoom, quality, false);
    assert.ok(tiles.length > 10 && tiles.length < 260, `${quality} should stay lightweight (${tiles.length} meshes)`);

    // Verify every single base tile inside the exact gridSize x gridSize footprint is covered ONCE (no gaps, no overlaps)
    const half = spec.gridSize / 2;
    const minBx = cx - half;
    const maxBx = cx + half - 1;
    const minBy = cy - half;
    const maxBy = cy + half - 1;

    const covered = new Map<string, number>();
    for (const t of tiles) {
      const span = t.spanBaseTiles;
      const bx0 = t.tx * span;
      const by0 = t.ty * span;
      for (let bx = bx0; bx < bx0 + span; bx++) {
        for (let by = by0; by < by0 + span; by++) {
          const k = `${bx},${by}`;
          covered.set(k, (covered.get(k) ?? 0) + 1);
        }
      }
    }

    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let by = minBy; by <= maxBy; by++) {
        const hits = covered.get(`${bx},${by}`) ?? 0;
        assert.equal(hits, 1, `${quality} base tile (${bx},${by}) expected coverage=1, got ${hits}`);
      }
    }
  }
});

test('Water bathymetry detects coastal ocean zones & open seas with realistic depth and rejects runways/land', () => {
  const allAirports = getAllKnownAirports();
  const vvdn = getAirportByIcao('VVDN'); // Da Nang coastal airport
  assert.ok(vvdn.coastalOcean, 'VVDN should have a coastal ocean zone');

  // Runway center must NOT be water
  const onRunway = assessWaterSurface(vvdn.lat, vvdn.lon, vvdn, 0, 0, allAirports, 0);
  assert.equal(onRunway.isWater, false);

  // Inside Da Nang coastal ocean center (matching safeDist offset) must be water with realistic shelf depth
  const { offsetX, offsetZ, radiusM } = vvdn.coastalOcean;
  const rawDist = Math.hypot(offsetX, offsetZ);
  const safeDist = Math.max(rawDist, radiusM * 1.12 + 2600);
  const oceanX = (offsetX / rawDist) * safeDist;
  const oceanZ = (offsetZ / rawDist) * safeDist;
  const inCoastalOcean = assessWaterSurface(
    vvdn.lat - oceanZ / 111320,
    vvdn.lon + oceanX / (111320 * Math.cos((vvdn.lat * Math.PI) / 180)),
    vvdn,
    oceanX,
    oceanZ,
    allAirports,
    0,
  );
  assert.equal(inCoastalOcean.isWater, true);
  assert.ok(inCoastalOcean.waterDepthM >= 10 && inCoastalOcean.waterDepthM <= 480, `unexpected depth ${inCoastalOcean.waterDepthM}`);

  // Deep South China Sea / Pacific open ocean far from airports must be water with deep bathymetry
  const openOcean = assessWaterSurface(14.5, 114.2, vvdn, 500000, 150000, allAirports, 0);
  assert.equal(openOcean.isWater, true);
  assert.ok(openOcean.waterDepthM >= 150, `expected deep sea, got ${openOcean.waterDepthM}m`);
});

test('Server SAR Water Rescue resolves proximity rescue within 5 minutes and converts to normal crash after 5 minutes', () => {
  const now = 1_700_000_000_000;
  const pings = new Map<string, WaterDistressPing>();
  pings.set('pilot-victim', {
    pilotId: 'pilot-victim',
    callsign: 'HVN320',
    aircraftId: 'a320',
    lat: 16.05,
    lon: 108.26,
    waterDepthM: 54,
    seaZoneName: 'Da Nang Coastal Sea',
    startedAtMs: now,
    expiresAtMs: now + WATER_RESCUE_WINDOW_MS,
    status: 'ACTIVE',
  });

  // 1. Far away pilot does not rescue yet
  const noneYet = evaluateServerWaterDistressPings(
    pings,
    [
      { id: 'pilot-rescuer', callsign: 'SAR01', lat: 16.25, lon: 108.26, altFt: 1200, crashed: false },
    ],
    now + 30_000,
  );
  assert.equal(noneYet.length, 0);
  assert.equal(pings.get('pilot-victim')?.status, 'ACTIVE');

  // 2. Rescuer flies within 0.85 NM and < 2600 ft -> auto rescued!
  const rescued = evaluateServerWaterDistressPings(
    pings,
    [
      { id: 'pilot-rescuer', callsign: 'SAR01', lat: 16.055, lon: 108.26, altFt: 950, crashed: false },
    ],
    now + 60_000,
  );
  assert.equal(rescued.length, 1);
  assert.equal(rescued[0].outcome, 'RESCUED');
  assert.equal(rescued[0].rescuerCallsign, 'SAR01');
  assert.equal(pings.get('pilot-victim')?.status, 'RESCUED');

  // 3. Unrescued pilot after exact 5 minutes (300,000 ms) -> EXPIRED (normal crash)
  pings.set('pilot-unrescued', {
    pilotId: 'pilot-unrescued',
    callsign: 'BAV101',
    aircraftId: 'b737',
    lat: 16.05,
    lon: 108.26,
    waterDepthM: 88,
    seaZoneName: 'South China Sea',
    startedAtMs: now,
    expiresAtMs: now + WATER_RESCUE_WINDOW_MS,
    status: 'ACTIVE',
  });
  const expired = evaluateServerWaterDistressPings(pings, [], now + WATER_RESCUE_WINDOW_MS);
  assert.equal(expired.length, 1);
  assert.equal(expired[0].outcome, 'EXPIRED');
  assert.equal(pings.get('pilot-unrescued')?.status, 'EXPIRED');

  // 4. Manual rescue button within 1.65 NM works cleanly
  const manualPing: WaterDistressPing = {
    pilotId: 'pilot-manual',
    callsign: 'SIA22',
    aircraftId: 'a350',
    lat: 1.35,
    lon: 104.05,
    waterDepthM: 32,
    seaZoneName: 'Singapore Strait',
    startedAtMs: now,
    expiresAtMs: now + WATER_RESCUE_WINDOW_MS,
    status: 'ACTIVE',
  };
  pings.set('pilot-manual', manualPing);
  const manualRes = evaluateManualWaterRescue(
    manualPing,
    { id: 'pilot-helper', callsign: 'CG99', lat: 1.365, lon: 104.05, altFt: 1500, crashed: false },
    now + 10_000,
  );
  assert.ok(manualRes);
  assert.equal(manualRes.outcome, 'RESCUED');
  assert.equal(manualRes.rescuerCallsign, 'CG99');
  assert.equal(manualPing.status, 'RESCUED');
});

test('Aircraft lights defaults turn all lights OFF in Cold & Dark Gate spawn and ON for active spawns', () => {
  const active = createDefaultAircraftLights(false);
  assert.equal(active.landing, true);
  assert.equal(active.taxi, true);
  assert.equal(active.strobe, true);
  assert.equal(active.beacon, true);
  assert.equal(active.nav, true);
  assert.equal(active.wingLogo, true);
  assert.equal(active.cabinPanel, true);

  const coldDark = createDefaultAircraftLights(true);
  assert.equal(coldDark.landing, false);
  assert.equal(coldDark.taxi, false);
  assert.equal(coldDark.strobe, false);
  assert.equal(coldDark.beacon, false);
  assert.equal(coldDark.nav, false);
  assert.equal(coldDark.wingLogo, false);
  assert.equal(coldDark.cabinPanel, false);
});
