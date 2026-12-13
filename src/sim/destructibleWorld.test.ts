import assert from 'node:assert/strict';
import test from 'node:test';
import { getAircraftById } from '../data/aircraft';
import { resolveObjectImpact } from './destructibleWorld';

test('Commercial jet cleanly shatters fragile runway light with minimal hull damage and survives', () => {
  const a320 = getAircraftById('a320');
  const res = resolveObjectImpact({
    aircraftDurability: a320.structuralDurability,
    aircraftMassFactor: a320.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 140,
    objectDurability: 10,
    objectKind: 'runway-light',
    objectLabel: 'Runway Edge Light',
  });

  assert.equal(res.objectDestroyed, true, 'Runway light must shatter on impact');
  assert.equal(res.aircraftDestroyed, false, 'A320 must survive clipping a runway edge light');
  assert.ok(res.aircraftHullDamagePct < 20, `Expected minor damage, got ${res.aircraftHullDamagePct}%`);
});

test('Light Cessna 172 hitting a reinforced Twin Tower is destroyed while skyscraper remains standing', () => {
  const c172 = getAircraftById('c172');
  const res = resolveObjectImpact({
    aircraftDurability: c172.structuralDurability,
    aircraftMassFactor: c172.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 115,
    objectDurability: 155,
    objectKind: 'twin-tower',
    objectLabel: 'Twin Tower North',
  });

  assert.equal(res.objectDestroyed, false, 'Light Cessna 172 should not bring down a reinforced skyscraper');
  assert.equal(res.aircraftDestroyed, true, 'Cessna 172 must suffer catastrophic hull loss hitting a skyscraper');
});

test('Heavy high-speed wide-body jet hitting a Twin Tower triggers structural collapse of both tower and jet', () => {
  const b747 = getAircraftById('b747');
  const res = resolveObjectImpact({
    aircraftDurability: b747.structuralDurability,
    aircraftMassFactor: b747.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 420,
    objectDurability: 155,
    objectKind: 'twin-tower',
    objectLabel: 'Twin Tower North',
  });

  assert.equal(res.objectDestroyed, true, 'High-speed heavy 747 impact should collapse the skyscraper');
  assert.equal(res.aircraftDestroyed, true, '747 hitting skyscraper at 420 kt must suffer hull loss');
});

test('Armored C-130J military transport survives clipping a ground service vehicle while destroying it', () => {
  const c130 = getAircraftById('c130');
  const res = resolveObjectImpact({
    aircraftDurability: c130.structuralDurability,
    aircraftMassFactor: c130.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 110,
    objectDurability: 28,
    objectKind: 'vehicle',
    objectLabel: 'Airport Fuel Truck',
  });

  assert.equal(res.objectDestroyed, true, 'Ground vehicle should be destroyed by C-130J');
  assert.equal(res.aircraftDestroyed, false, 'High-durability C-130J should survive low-speed truck strike');
  assert.ok(res.aircraftHullDamagePct > 0 && res.aircraftHullDamagePct < 60);
});

test('Commercial A320 and F-16 fighter at flight speed shatter & collapse a Twin Tower (durability 118)', () => {
  const a320 = getAircraftById('a320');
  const a320Res = resolveObjectImpact({
    aircraftDurability: a320.structuralDurability,
    aircraftMassFactor: a320.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 210,
    objectDurability: 118,
    objectKind: 'twin-tower',
    objectLabel: 'World Trade Twin Towers North (Tower 1)',
  });
  assert.equal(a320Res.objectDestroyed, true, 'A320 at 210 kt must shatter & collapse Twin Tower');
  assert.equal(a320Res.aircraftDestroyed, true, 'A320 hitting Twin Tower must suffer hull loss');

  const f16 = getAircraftById('f16');
  const f16Res = resolveObjectImpact({
    aircraftDurability: f16.structuralDurability,
    aircraftMassFactor: f16.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 280,
    objectDurability: 118,
    objectKind: 'twin-tower',
    objectLabel: 'World Trade Twin Towers South (Tower 2)',
  });
  assert.equal(f16Res.objectDestroyed, true, 'F-16 at 280 kt must shatter & collapse Twin Tower');
  assert.equal(f16Res.aircraftDestroyed, true);

  const c172 = getAircraftById('c172');
  const c172Res = resolveObjectImpact({
    aircraftDurability: c172.structuralDurability,
    aircraftMassFactor: c172.massFactor,
    aircraftHullIntegrityPct: 100,
    impactSpeedKt: 115,
    objectDurability: 118,
    objectKind: 'twin-tower',
    objectLabel: 'World Trade Twin Towers North (Tower 1)',
  });
  assert.equal(c172Res.objectDestroyed, false, 'Light Cessna 172 should still not topple a 417m skyscraper');
  assert.equal(c172Res.aircraftDestroyed, true);
});
