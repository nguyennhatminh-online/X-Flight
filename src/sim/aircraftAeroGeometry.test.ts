import assert from 'node:assert/strict';
import test from 'node:test';
import { AIRCRAFT_FLEET, getAircraftById } from '../data/aircraft';
import {
  computeControlSurfaceDeflections,
  evaluateWingSpanStation,
  getAircraftAeroGeometry,
  sampleNoseProfileRadii,
} from './aircraftAeroGeometry';

test('Every fleet aircraft has authentic nose bluntness: airliners/cargo round, fighters sharp, supersonic needle', () => {
  for (const spec of AIRCRAFT_FLEET) {
    const aero = getAircraftAeroGeometry(spec);
    assert.equal(aero.id, spec.id);
    assert.ok(aero.noseLengthRatio >= 0.12 && aero.noseLengthRatio <= 0.34, `${spec.id} noseLengthRatio out of range`);
    assert.ok(aero.wingRootChordM > aero.wingTipChordM, `${spec.id} root chord must exceed tip chord`);
    assert.ok(aero.engineRadiusM > 0.3 && aero.engineLengthM > 1.0, `${spec.id} engine dimensions invalid`);

    // Verify smooth LatheGeometry nose radii connect cleanly from tip to full fuselage radius
    const samples = sampleNoseProfileRadii(spec.fuselageRadiusM, spec.lengthM * aero.noseLengthRatio, aero.noseStyle, aero.noseBluntness, 12);
    assert.equal(samples.length, 13);
    assert.equal(samples[samples.length - 1].r, spec.fuselageRadiusM);
    assert.equal(samples[samples.length - 1].y, 0);
  }

  // Round Airbus / Boeing airliner noses must be dramatically fuller at 20% from tip than Concorde / F-16 sharp noses!
  const a320 = getAircraftById('a320');
  const a320Aero = getAircraftAeroGeometry(a320);
  const a320Samples = sampleNoseProfileRadii(1.0, 5.0, a320Aero.noseStyle, a320Aero.noseBluntness, 10);

  const concorde = getAircraftById('concorde');
  const concAero = getAircraftAeroGeometry(concorde);
  const concSamples = sampleNoseProfileRadii(1.0, 5.0, concAero.noseStyle, concAero.noseBluntness, 10);

  const f16 = getAircraftById('f16');
  const f16Aero = getAircraftAeroGeometry(f16);
  const f16Samples = sampleNoseProfileRadii(1.0, 5.0, f16Aero.noseStyle, f16Aero.noseBluntness, 10);

  // At 20% axial distance from tip (index 2 of 10): round A320 dome is wide (> 0.48), sharp F-16/Concorde stays slim (< 0.34)
  assert.ok(a320Samples[2].r > 0.48, `A320 round nose too pointy: ${a320Samples[2].r}`);
  assert.ok(f16Samples[2].r < 0.34, `F-16 nose should be sharp: ${f16Samples[2].r}`);
  assert.ok(concSamples[2].r < 0.28, `Concorde nose should be razor needle: ${concSamples[2].r}`);
  assert.ok(a320Samples[2].r > concSamples[2].r * 1.9);
});

test('Wing sweep, chord taper, dihedral, and engine dimensions reflect real aircraft differences', () => {
  const c172 = getAircraftById('c172');
  const a320 = getAircraftById('a320');
  const b777 = getAircraftById('b777');
  const b747 = getAircraftById('b747');
  const f22 = getAircraftById('f22');
  const concorde = getAircraftById('concorde');

  const c172Aero = getAircraftAeroGeometry(c172);
  const a320Aero = getAircraftAeroGeometry(a320);
  const b777Aero = getAircraftAeroGeometry(b777);
  const b747Aero = getAircraftAeroGeometry(b747);
  const f22Aero = getAircraftAeroGeometry(f22);
  const concAero = getAircraftAeroGeometry(concorde);

  // Sweep progression: C172 (0°) < A320 (25°) < B747 (37.5°) < F-22 (42°) < Concorde (58°)
  assert.equal(c172Aero.wingSweepDeg, 0);
  assert.ok(a320Aero.wingSweepDeg < b747Aero.wingSweepDeg);
  assert.ok(b747Aero.wingSweepDeg < f22Aero.wingSweepDeg);
  assert.ok(f22Aero.wingSweepDeg < concAero.wingSweepDeg);

  // B777 GE90 engines must be substantially larger than A320 engines
  assert.ok(b777Aero.engineRadiusM > a320Aero.engineRadiusM * 1.45);
  assert.equal(b747Aero.engineSpanFractions.length, 2); // 2 per side = 4 engines

  // Swept wing tip leading edge must be well aft of root leading edge on swept jets, flat on C172
  const c172Root = evaluateWingSpanStation(c172, c172Aero, 0);
  const c172Tip = evaluateWingSpanStation(c172, c172Aero, 1);
  assert.ok(Math.abs(c172Tip.leadZ - c172Root.leadZ) < 0.01);

  const b747Root = evaluateWingSpanStation(b747, b747Aero, 0);
  const b747Tip = evaluateWingSpanStation(b747, b747Aero, 1);
  assert.ok(b747Tip.leadZ - b747Root.leadZ > 22, 'B747 37.5° sweep should sweep wingtip > 22m aft');
  assert.ok(b747Tip.dihedralY > 2.5, 'B747 wing dihedral should lift wingtip cleanly');
});

test('Articulated control surfaces deflect with correct aerodynamic signs across ailerons, flaps, spoilers, elevator, rudder, and Concorde droop nose', () => {
  const a320Aero = getAircraftAeroGeometry(getAircraftById('a320'));

  // Roll right (+1), Pitch up (+1), Yaw right (+1), Full flaps (1), Spoilers deployed
  const def = computeControlSurfaceDeflections(a320Aero, {
    pitchInput: 1,
    rollInput: 1,
    yawInput: 1,
    flaps: 1,
    spoilers: true,
    gearDeploy: 1,
  });

  // Left aileron DOWN (> 0), Right aileron UP (< 0) for roll right
  assert.ok(def.leftAileronRad > 0.3);
  assert.ok(def.rightAileronRad < -0.3);
  // Elevator trailing edge UP (< 0) for pitch up
  assert.ok(def.elevatorRad < -0.3);
  // Flaps pitched DOWN (> 0) and Fowler extended
  assert.ok(def.flapPitchRad > 0.5);
  assert.equal(def.flapExtendFactor, 1);
  // Spoilers popped UP (< 0 around leading-edge hinge)
  assert.ok(def.leftSpoilerRad < -0.7);
  assert.ok(def.rightSpoilerRad < -0.7);
  // Rudder deflected right (> 0)
  assert.ok(def.rudderRad > 0.35);
  // A320 has no droop nose
  assert.equal(def.droopNoseRad, 0);

  // Concorde droop nose tilts DOWN (< 0) when gear is down, streamlines to 0 when clean
  const concAero = getAircraftAeroGeometry(getAircraftById('concorde'));
  const concLanding = computeControlSurfaceDeflections(concAero, {
    pitchInput: 1,
    rollInput: 0,
    yawInput: 0,
    flaps: 0,
    spoilers: false,
    gearDeploy: 1,
  });
  assert.ok(concLanding.droopNoseRad < -0.15, 'Concorde nose should droop on landing gear down');
  // Tailless delta elevons mix pitch into aileron surfaces!
  assert.ok(concLanding.leftAileronRad < -0.2 && concLanding.rightAileronRad < -0.2);

  const concCruise = computeControlSurfaceDeflections(concAero, {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    flaps: 0,
    spoilers: false,
    gearDeploy: 0,
  });
  assert.equal(concCruise.droopNoseRad, 0);
});
