import assert from 'node:assert/strict';
import test from 'node:test';
import { getAircraftById } from '../data/aircraft';
import { getAirportByIcao, resolveRunwayEnd } from '../data/airports';
import {
  computeAtmosphereSample,
  getAircraftPressurizationLimits,
  hpaToInHg,
  stepCabinPressurization,
} from './atmosphereAndPressurization';
import {
  evaluateConflictZoneThreat,
  GLOBAL_CONFLICT_ZONES,
  resolveAntiAirEngagement,
} from './conflictZones';
import {
  createInitialFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  stepFlightPhysics,
} from './flightPhysics';
import { evaluateMidAirCollision } from './midAirCollision';
import { sampleLocalTerrainY } from './terrainElevation';

test('OAT, TAT, real barometric altimeter offset (QNH vs STD), and air density altitude', () => {
  const sampleLow = computeAtmosphereSample({
    trueAltFt: 10000,
    groundElevationFt: 0,
    surfaceTempC: 25,
    qnhHpa: 1003,
    baroSettingHpa: 1013.25,
    baroStd: true,
    mach: 0.78,
    cloudCoverPct: 80,
    precipMm: 0,
    condition: 'OVC',
  });

  // At 10,000 ft with surface 25°C, lapse rate ~1.98°C/1000ft -> OAT ~ +5.2°C
  assert.ok(sampleLow.oatC > 3 && sampleLow.oatC < 7.5, `expected OAT ~5.2°C, got ${sampleLow.oatC}`);
  // Ram heating at M0.78 makes TAT significantly warmer than OAT
  assert.ok(sampleLow.tatC > sampleLow.oatC + 20, `expected TAT > OAT+20, got ${sampleLow.tatC}`);
  // Baro STD (1013.25) when actual QNH is 1003 reads higher than true altitude (~+280 ft: "High to Low, Look Out Below")
  assert.ok(
    sampleLow.indicatedAltFt > 10240 && sampleLow.indicatedAltFt < 10320,
    `expected indicatedAlt ~10280 ft, got ${sampleLow.indicatedAltFt}`,
  );
  assert.ok(Math.abs(hpaToInHg(1013.25) - 29.92) < 0.02);

  // Hot high-altitude day reduces air density ratio vs cold day
  const coldSample = computeAtmosphereSample({
    trueAltFt: 5000,
    groundElevationFt: 0,
    surfaceTempC: -10,
    qnhHpa: 1025,
    baroSettingHpa: 1025,
    baroStd: false,
    mach: 0.25,
    cloudCoverPct: 10,
    precipMm: 0,
    condition: 'FEW',
  });
  const hotSample = computeAtmosphereSample({
    trueAltFt: 5000,
    groundElevationFt: 0,
    surfaceTempC: 42,
    qnhHpa: 995,
    baroSettingHpa: 995,
    baroStd: false,
    mach: 0.25,
    cloudCoverPct: 10,
    precipMm: 0,
    condition: 'FEW',
  });
  assert.ok(
    hotSample.densitySigma < coldSample.densitySigma - 0.1,
    'hot low-pressure air must be noticeably less dense than cold high-pressure air',
  );
});

test('Cabin pressurization AUTO stays safe while MAN + closed outflow + relief override triggers structural explosion', () => {
  const a320 = getAircraftById('a320');
  const limits = getAircraftPressurizationLimits(a320);
  assert.equal(limits.pressurized, true);
  assert.ok(limits.criticalBurstDiffPsi > limits.maxOperatingDiffPsi + 2);

  // 1) AUTO mode at FL360 stays within normal operating ΔP and NEVER bursts
  const cruiseAtmo = computeAtmosphereSample({
    trueAltFt: 36000,
    groundElevationFt: 0,
    surfaceTempC: 15,
    qnhHpa: 1013,
    baroSettingHpa: 1013,
    baroStd: true,
    mach: 0.78,
    cloudCoverPct: 10,
    precipMm: 0,
    condition: 'FEW',
  });

  let cabinAlt = 6500;
  let lastRes = stepCabinPressurization(a320, {
    currentCabinAltFt: cabinAlt,
    trueAltFt: 36000,
    groundElevationFt: 0,
    ambientPressurePsi: cruiseAtmo.ambientPressurePsi,
    onGround: false,
    enginesRunning: true,
    apuRunning: false,
    mode: 'AUTO',
    packsOn: true,
    outflowValvePct: 45,
    reliefValveOverride: false,
    dt: 1,
  });
  for (let i = 0; i < 40; i++) {
    lastRes = stepCabinPressurization(a320, {
      currentCabinAltFt: cabinAlt,
      trueAltFt: 36000,
      groundElevationFt: 0,
      ambientPressurePsi: cruiseAtmo.ambientPressurePsi,
      onGround: false,
      enginesRunning: true,
      apuRunning: false,
      mode: 'AUTO',
      packsOn: true,
      outflowValvePct: 45,
      reliefValveOverride: false,
      dt: 1,
    });
    cabinAlt = lastRes.cabinAltFt;
  }
  assert.equal(lastRes.structuralExplosion, false);
  assert.ok(lastRes.pressDiffPsi <= limits.reliefValvePsi + 0.1);

  // 2) MAN mode + outflow closed (0%) + safety relief valve overridden -> explosive fuselage burst!
  const ap = getAirportByIcao('KEDW');
  const rwy = resolveRunwayEnd(ap, '17');
  let st = createInitialFlightState(ap, rwy, a320);
  st = {
    ...st,
    onGround: false,
    altFt: 39000,
    aglFt: 36700,
    y: 11887,
    speedMs: 225,
    tasKt: 440,
    iasKt: 260,
    cabinAltFt: -1200,
  };
  const ctrl: FlightControlsInput = {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0.78,
    flaps: 0,
    gearDown: false,
    speedbrake: false,
    brakes: false,
    parkingBrake: false,
    autopilot: false,
    autothrottle: false,
    ilsEnabled: false,
    apTargetHeadingDeg: 170,
    apTargetAltFt: 39000,
    apTargetSpeedKt: 440,
    enginesRunning: true,
    batteryOn: true,
    pressMode: 'MAN',
    packsOn: true,
    outflowValvePct: 0,
    reliefValveOverride: true,
  };

  for (let step = 0; step < 30 && !st.crashed; step++) {
    st = stepFlightPhysics(st, ctrl, a320, DEFAULT_WEATHER, 1.0);
  }
  assert.equal(st.crashed, true, 'exceeding critical cabin differential pressure must explode fuselage');
  assert.match(st.crashReason ?? '', /OVERPRESSURE|BURST|PRESSUR/i);
});

test('Gol 1907-style tiered mid-air collision: wingtip clip remains flyable with roll bias, direct core hit breaks up', () => {
  // Wingtip clip (outer span ~31m lateral offset for 35.8m + 35.8m wingspan)
  const wingClip = evaluateMidAirCollision({
    ownX: 0,
    ownY: 11000,
    ownZ: 0,
    ownWingspanM: 35.8,
    ownDurability: 82,
    ownHullIntegrityPct: 100,
    ownSpeedKt: 430,
    ownHeadingDeg: 0,
    otherX: 29,
    otherY: 11001,
    otherZ: 0,
    otherWingspanM: 35.8,
    otherSpeedKt: 420,
    otherHeadingDeg: 180,
    otherCallsign: 'N600XL',
    otherAircraftId: 'b737',
  });
  assert.equal(wingClip.collided, true);
  assert.equal(wingClip.fatal, false, 'outer wingtip clip must NOT instantly destroy the aircraft (Gol 1907 physics)');
  assert.ok(wingClip.severity === 'WING_CLIP_FLYABLE' || wingClip.severity === 'GRAZE_INTACT');
  assert.ok(wingClip.rollBiasDegPerSec > 0, 'right wing clip must induce asymmetric right roll torque');

  // Direct center-fuselage head-on collision -> catastrophic breakup
  const directHit = evaluateMidAirCollision({
    ownX: 0,
    ownY: 11000,
    ownZ: 0,
    ownWingspanM: 35.8,
    ownDurability: 82,
    ownHullIntegrityPct: 100,
    ownSpeedKt: 450,
    ownHeadingDeg: 0,
    otherX: 2,
    otherY: 11000,
    otherZ: 1,
    otherWingspanM: 64.4,
    otherSpeedKt: 450,
    otherHeadingDeg: 180,
    otherCallsign: 'B747',
    otherAircraftId: 'b747',
  });
  assert.equal(directHit.collided, true);
  assert.equal(directHit.fatal, true);
  assert.equal(directHit.severity, 'CATASTROPHIC_BREAKUP');
});

test('Edwards AFB (KEDW 11,917m lakebed) and Area 51 (KXTA 7,093m lakebed) have true dimensions and flat terrain', () => {
  const edwards = getAirportByIcao('KEDW');
  const lakebed17 = edwards.runways.find((r) => r.id === '17');
  assert.ok(lakebed17, 'KEDW must include Rogers Dry Lake runway 17');
  assert.equal(lakebed17.surface, 'LAKEBED');
  assert.ok(lakebed17.lengthM >= 11900 && lakebed17.widthM >= 270);

  const area51 = getAirportByIcao('KXTA');
  const groom14R = area51.runways.find((r) => r.id === '14R');
  assert.ok(groom14R, 'KXTA must include Groom Dry Lake runway 14R');
  assert.equal(groom14R.surface, 'LAKEBED');
  assert.ok(groom14R.lengthM >= 7000 && groom14R.widthM >= 145);

  // Far end of Edwards 11.9 km dry lakebed must sit perfectly flat (0m terrain offset)
  const farEndOffset = sampleLocalTerrainY(edwards, lakebed17.offsetX, lakebed17.offsetZ + 5800);
  assert.equal(farEndOffset, 0, 'entire 11.9 km Edwards dry lakebed must be flat with zero hill bleed');
});

test('Active conflict zones trigger RWR locks, SR-71 flies above SAM ceiling, and anti-air engagement resolves shoot-down/evasion', () => {
  const a320 = getAircraftById('a320');
  const sr71 = getAircraftById('sr71');
  const warzone = GLOBAL_CONFLICT_ZONES.find((z) => z.status === 'ACTIVE_WARZONE');
  assert.ok(warzone, 'must include global active warzones');

  // Airliner at FL320 inside active warzone -> RWR LOCKED with high shoot-down risk
  const threat = evaluateConflictZoneThreat(warzone.lat, warzone.lon, 32000, false, a320, false);
  assert.equal(threat.rwrState, 'LOCKED');
  assert.ok(threat.engagementRiskPct >= 40);

  // SR-71 cruising at FL750 above SAM ceiling -> radar tracks only, not locked for shoot-down
  const highAltThreat = evaluateConflictZoneThreat(warzone.lat, warzone.lon, 75000, false, sr71, false);
  assert.equal(highAltThreat.rwrState, 'APPROACHING');
  assert.ok(highAltThreat.engagementRiskPct <= 10);

  // Direct SAM hit on civilian airliner with high deterministic roll -> shot down!
  const hit = resolveAntiAirEngagement({
    aircraft: a320,
    gForce: 1.0,
    mach: 0.78,
    rollDeg: 0,
    hullIntegrityPct: 80,
    threatLevel: 'EXTREME',
    deterministicRoll: 0.99,
  });
  assert.equal(hit.evaded, false);
  assert.equal(hit.fatal, true);

  // Supersonic high-G stealth evasion with low roll -> evaded!
  const f22 = getAircraftById('f22');
  const evade = resolveAntiAirEngagement({
    aircraft: f22,
    gForce: 4.5,
    mach: 1.8,
    rollDeg: 65,
    hullIntegrityPct: 100,
    threatLevel: 'HIGH',
    deterministicRoll: 0.1,
  });
  assert.equal(evade.evaded, true);
  assert.equal(evade.fatal, false);
});
