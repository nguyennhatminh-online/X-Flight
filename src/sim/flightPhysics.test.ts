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
  apTargetHeadingDeg: 110,
  apTargetAltFt: 10000,
  apTargetSpeedKt: 250,
};

test('all 11 requested aircraft exist with positive gear ground height', () => {
  const required = ['a320', 'a321', 'b737', 'concorde', 'b747', 'b767', 'b777', 'b787', 'a330', 'a340', 'a380'];
  assert.equal(AIRCRAFT_FLEET.length, 11);
  for (const id of required) {
    const ac = getAircraftById(id);
    assert.equal(ac.id, id);
    assert.ok(ac.gearHeightM > 2.5, `Aircraft ${id} gearHeightM should keep fuselage above ground`);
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

