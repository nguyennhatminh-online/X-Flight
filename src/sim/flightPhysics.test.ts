import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_FLEET, getAircraftById } from '../data/aircraft';
import { getAirportByIcao } from '../data/airports';
import {
  checkMidAirCollision,
  createInitialFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  stepFlightPhysics,
} from './flightPhysics';

const BASE_INPUT: FlightControlsInput = {
  pitchInput: 0,
  rollInput: 0,
  yawInput: 0,
  throttle: 0,
  flaps: 0,
  gearDown: true,
  speedbrake: false,
  brakes: false,
  parkingBrake: false,
  autopilot: false,
  autothrottle: false,
  ilsEnabled: false,
  apTargetHeadingDeg: 110,
  apTargetAltFt: 10000,
  apTargetSpeedKt: 250,
};

test('all 20 fleet aircraft exist across prop, jet, military, and supersonic classes with valid gear height', () => {
  const required = [
    'c172', 'atr72', 'c130',
    'a320', 'a321', 'a350', 'b737', 'b747', 'b767', 'b777', 'b787', 'a330', 'a340', 'a380', 'g650',
    'f16', 'f22', 'su57', 'concorde', 'sr71',
  ];
  assert.equal(AIRCRAFT_FLEET.length, 20);
  const classes = new Set(AIRCRAFT_FLEET.map((a) => a.propulsion));
  assert.equal(classes.size, 4, 'Expected prop, jet, military, and supersonic classes');
  for (const id of required) {
    const ac = getAircraftById(id);
    assert.equal(ac.id, id);
    assert.ok(ac.gearHeightM >= 1.2, `Aircraft ${id} gearHeightM should keep fuselage above ground`);
    assert.ok(ac.structuralDurability >= 20 && ac.structuralDurability <= 150);
  }
});

test('aircraft accelerates at full throttle and lifts off when rotated past Vr', () => {
  const airport = getAirportByIcao('VVNB');
  const a320 = getAircraftById('a320');
  let state = createInitialFlightState(airport, airport.runways[0], a320);

  assert.equal(state.onGround, true);
  assert.equal(state.y, 0);

  // Full throttle ground roll for 30 seconds
  for (let i = 0; i < 600; i++) {
    const pitchInput = state.iasKt >= a320.rotateSpeedKt ? 0.65 : 0;
    state = stepFlightPhysics(
      state,
      { ...BASE_INPUT, throttle: 1, flaps: 1, pitchInput },
      a320,
      DEFAULT_WEATHER,
      0.05,
    );
  }

  assert.equal(state.onGround, false, 'A320 should have lifted off the runway');
  assert.ok(state.aglFt > 50, `Expected positive altitude, got ${state.aglFt}`);
  assert.equal(state.crashed, false);
});

test('hard impact or gear-up belly touchdown triggers crash shatter state', () => {
  const airport = getAirportByIcao('VVNB');
  const b737 = getAircraftById('b737');
  const airborne = {
    ...createInitialFlightState(airport, airport.runways[0], b737),
    onGround: false,
    y: 5,
    aglFt: 16,
    speedMs: 85,
    iasKt: 165,
    pitchDeg: -18,
    gearDeploy: 0,
  };

  let state = airborne;
  for (let i = 0; i < 40 && !state.crashed; i++) {
    state = stepFlightPhysics(
      state,
      { ...BASE_INPUT, throttle: 0.4, gearDown: false, pitchInput: -0.4 },
      b737,
      DEFAULT_WEATHER,
      0.05,
    );
  }

  assert.equal(state.crashed, true, 'Diving gear-up into ground must crash the aircraft');
  assert.ok(state.crashReason && state.crashReason.length > 5);
});

test('mid-air collision detection detects close aircraft impacts', () => {
  assert.equal(checkMidAirCollision(0, 500, 0, 25, 505, 10, 58), true);
  assert.equal(checkMidAirCollision(0, 500, 0, 300, 500, 0, 58), false);
});

test('realistic physics separates TAS/IAS/Ground Speed with wind and tracks KM distance', () => {
  const airport = getAirportByIcao('VVNB');
  const b777 = getAircraftById('b777');
  const cruiseBase = {
    ...createInitialFlightState(airport, airport.runways[0], b777),
    onGround: false,
    y: 9000, // ~29,500 ft
    altFt: 29500,
    aglFt: 29500,
    headingDeg: 90, // Flying East
    speedMs: 220, // ~427 kt TAS
    gearDeploy: 0,
  };

  // Strong 60kt tailwind from West (270 deg) vs 60kt headwind from East (90 deg)
  const tailwindWeather = { ...DEFAULT_WEATHER, windDirDeg: 270, windSpeedKt: 60 };
  const headwindWeather = { ...DEFAULT_WEATHER, windDirDeg: 90, windSpeedKt: 60 };

  const afterTailwind = stepFlightPhysics(
    cruiseBase,
    { ...BASE_INPUT, throttle: 0.78, gearDown: false },
    b777,
    tailwindWeather,
    0.05,
  );
  const afterHeadwind = stepFlightPhysics(
    cruiseBase,
    { ...BASE_INPUT, throttle: 0.78, gearDown: false },
    b777,
    headwindWeather,
    0.05,
  );

  // At high altitude, TAS > IAS due to lower ISA air density
  assert.ok(afterTailwind.tasKt > afterTailwind.iasKt + 60, 'High-altitude TAS should exceed IAS');
  // Tailwind increases Ground Speed compared to headwind
  assert.ok(
    afterTailwind.groundSpeedKt > afterHeadwind.groundSpeedKt + 40,
    `Expected tailwind GS (${afterTailwind.groundSpeedKt}) > headwind GS (${afterHeadwind.groundSpeedKt})`,
  );
  // Ground speed in km/h matches knots * 1.852 closely
  assert.ok(Math.abs(afterTailwind.groundSpeedKmh - afterTailwind.groundSpeedKt * 1.852) < 1.5);
  // Distance flown accumulates in KM
  assert.ok(afterTailwind.distanceFlownKm > 0.005);
});

test('each aircraft reaches its authentic cruise/max speed (A320 ~450kt, Concorde >1050kt Mach 2)', () => {
  const airport = getAirportByIcao('VVNB');
  const a320 = getAircraftById('a320');
  const concorde = getAircraftById('concorde');

  let stA320 = {
    ...createInitialFlightState(airport, airport.runways[0], a320),
    onGround: false,
    y: 9500,
    altFt: 31000,
    aglFt: 31000,
    speedMs: 140,
    gearDeploy: 0,
  };
  let stConc = {
    ...createInitialFlightState(airport, airport.runways[0], concorde),
    onGround: false,
    y: 16000,
    altFt: 52500,
    aglFt: 52500,
    speedMs: 260,
    gearDeploy: 0,
  };

  const calm = { ...DEFAULT_WEATHER, windSpeedKt: 0 };
  for (let i = 0; i < 1600; i++) {
    stA320 = stepFlightPhysics(
      stA320,
      { ...BASE_INPUT, throttle: 1, gearDown: false },
      a320,
      calm,
      0.05,
    );
    stConc = stepFlightPhysics(
      stConc,
      { ...BASE_INPUT, throttle: 1, gearDown: false },
      concorde,
      calm,
      0.05,
    );
  }

  assert.ok(stA320.tasKt > 430, `Expected A320 TAS > 430 kt, got ${stA320.tasKt}`);
  assert.ok(stConc.tasKt > 1050, `Expected Concorde TAS > 1050 kt, got ${stConc.tasKt}`);
  assert.ok(stConc.mach > 1.8, `Expected Concorde Mach > 1.8, got ${stConc.mach}`);
});

test('pulling back while banked sharply turns the aircraft into the bank direction', () => {
  const airport = getAirportByIcao('VVNB');
  const a320 = getAircraftById('a320');
  const start = {
    ...createInitialFlightState(airport, airport.runways[0], a320),
    onGround: false,
    y: 2500,
    altFt: 8200,
    aglFt: 8200,
    headingDeg: 100,
    rollDeg: 40, // Banked 40 deg right
    pitchDeg: 0,
    speedMs: 150,
    iasKt: 260,
    gearDeploy: 0,
  };

  let levelBank = { ...start };
  let pullBank = { ...start };
  for (let i = 0; i < 40; i++) {
    levelBank = stepFlightPhysics(
      levelBank,
      { ...BASE_INPUT, throttle: 0.7, gearDown: false, pitchInput: 0 },
      a320,
      DEFAULT_WEATHER,
      0.05,
    );
    pullBank = stepFlightPhysics(
      pullBank,
      { ...BASE_INPUT, throttle: 0.7, gearDown: false, pitchInput: 0.85 },
      a320,
      DEFAULT_WEATHER,
      0.05,
    );
  }

  const levelTurn = levelBank.headingDeg - 100;
  const pullTurn = pullBank.headingDeg - 100;
  assert.ok(levelTurn > 2, `Level bank should turn right, got ${levelTurn}`);
  assert.ok(
    pullTurn > levelTurn + 12,
    `Pulling back while banked right must turn significantly faster (${pullTurn}° vs ${levelTurn}°)`,
  );
});

test('Autopilot and Autothrottle operate independently', () => {
  const airport = getAirportByIcao('VVNB');
  const a320 = getAircraftById('a320');
  const airborne = {
    ...createInitialFlightState(airport, airport.runways[0], a320),
    onGround: false,
    y: 3000,
    altFt: 9800,
    aglFt: 9800,
    speedMs: 140,
    iasKt: 240,
    tasKt: 272,
    gearDeploy: 0,
  };

  // AP ON, Autothrottle OFF, manual throttle = 0.2 -> effectiveThrottle stays 0.2!
  const apOnly = stepFlightPhysics(
    airborne,
    { ...BASE_INPUT, autopilot: true, autothrottle: false, throttle: 0.2, apTargetSpeedKt: 420, gearDown: false },
    a320,
    DEFAULT_WEATHER,
    0.05,
  );
  assert.equal(apOnly.effectiveThrottle, 0.2);

  // AP OFF, Autothrottle ON, manual throttle = 0.1, target speed 420kt -> A/T boosts throttle!
  const atOnly = stepFlightPhysics(
    airborne,
    { ...BASE_INPUT, autopilot: false, autothrottle: true, throttle: 0.1, apTargetSpeedKt: 420, gearDown: false },
    a320,
    DEFAULT_WEATHER,
    0.05,
  );
  assert.ok(atOnly.effectiveThrottle > 0.8, `Expected A/T to boost throttle, got ${atOnly.effectiveThrottle}`);
});


