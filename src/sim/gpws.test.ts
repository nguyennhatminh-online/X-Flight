import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGpws, GpwsInput } from './gpws';

const BASE: GpwsInput = {
  aglFt: 3000,
  prevAglFt: 3020,
  vsFpm: -500,
  iasKt: 160,
  pitchDeg: -2,
  rollDeg: 0,
  gearDown: true,
  flaps: 2,
  throttle: 0.35,
  onGround: false,
  crashed: false,
  isAirbus: true,
};

test('GPWS triggers PULL UP on severe sink rate near ground', () => {
  const res = evaluateGpws({ ...BASE, aglFt: 800, prevAglFt: 840, vsFpm: -2400 });
  assert.equal(res.code, 'PULL_UP');
  assert.equal(res.severity, 'WARNING');
});

test('GPWS triggers TOO LOW GEAR when descending below 500ft without gear', () => {
  const res = evaluateGpws({ ...BASE, aglFt: 420, prevAglFt: 430, vsFpm: -600, gearDown: false });
  assert.equal(res.code, 'TOO_LOW_GEAR');
  assert.equal(res.severity, 'CAUTION');
});

test('GPWS triggers BANK ANGLE on excessive low-altitude bank', () => {
  const res = evaluateGpws({ ...BASE, aglFt: 900, prevAglFt: 900, vsFpm: 0, rollDeg: 40 });
  assert.equal(res.code, 'BANK_ANGLE');
});

test('GPWS triggers radio altimeter callouts when descending through thresholds', () => {
  const c500 = evaluateGpws({ ...BASE, aglFt: 495, prevAglFt: 510, vsFpm: -600 });
  assert.equal(c500.code, 'RA_500');
  assert.equal(c500.severity, 'CALLOUT');

  const c200 = evaluateGpws({ ...BASE, aglFt: 198, prevAglFt: 205, vsFpm: -500 });
  assert.equal(c200.code, 'RA_200');
  assert.ok(c200.text.includes('MINIMUMS'));
});

test('GPWS triggers Airbus RETARD callout near touchdown with throttle up', () => {
  const res = evaluateGpws({ ...BASE, aglFt: 18, prevAglFt: 19, vsFpm: -200, throttle: 0.4, isAirbus: true });
  assert.equal(res.code, 'RETARD');
});

test('GPWS stays silent on ground', () => {
  const res = evaluateGpws({ ...BASE, onGround: true, aglFt: 0, vsFpm: -3000 });
  assert.equal(res.code, 'NONE');
});
