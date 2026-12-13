/**
 * Pure 3D 6-DOF Quaternion Attitude & Body-Frame Kinematics (Zero Gimbal Lock, Zero Pitch/Roll Clamps)
 *
 * Coordinate convention (matches Three.js right-handed Y-up world frame):
 * - World: +X = East, +Y = Up, +Z = South (-Z = North)
 * - Aircraft local body frame (at heading=0° North, pitch=0°, roll=0°):
 *   - Local +X = Right wing
 *   - Local +Y = Dorsal / Pilot's head (Up)
 *   - Local -Z = Nose (Forward)
 *
 * Body-frame angular rate conventions:
 * - pitchRateDegSec > 0 (pull stick back): rotates nose toward local +Y (around local +X right wing)
 *   -> Upright (bank 0°): nose pitches UP toward sky
 *   -> Banked 90° right: nose carves RIGHT around horizon
 *   -> Inverted (bank 180°): nose pitches DOWN toward earth (Split-S!)
 * - rollRateDegSec > 0 (stick right): rolls right wing down (rotates around local +Z tail / -roll around forward)
 * - yawRateDegSec > 0 (right rudder): yaws nose toward local +X right (rotates around local -Y)
 */

import { normalizeHeading } from './navigation';

export interface Quat4 {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AttitudeBasis {
  forward: Vec3;
  up: Vec3;
  right: Vec3;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  /** True when aircraft dorsal (+Y) vector points downward (|roll| > 90°) */
  inverted: boolean;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function normalizeQuat(q: Quat4): Quat4 {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-9) return { x: 0, y: 0, z: 0, w: 1 };
  const inv = 1 / len;
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
}

export function multiplyQuat(a: Quat4, b: Quat4): Quat4 {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Build unit quaternion from axis-angle (axis must be unit length) */
export function quatFromAxisAngle(ax: number, ay: number, az: number, angleRad: number): Quat4 {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/** Rotate local vector (vx, vy, vz) by unit quaternion q */
export function rotateVecByQuat(q: Quat4, vx: number, vy: number, vz: number): Vec3 {
  const ix = q.w * vx + q.y * vz - q.z * vy;
  const iy = q.w * vy + q.z * vx - q.x * vz;
  const iz = q.w * vz + q.x * vy - q.y * vx;
  const iw = -q.x * vx - q.y * vy - q.z * vz;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/**
 * Construct exact Three.js 'YXZ' quaternion from aviation (headingDeg, pitchDeg, rollDeg):
 * Matches THREE.Euler(degToRad(pitchDeg), degToRad(-headingDeg), degToRad(-rollDeg), 'YXZ').
 */
export function quatFromHeadingPitchRoll(headingDeg: number, pitchDeg: number, rollDeg: number): Quat4 {
  const qYaw = quatFromAxisAngle(0, 1, 0, -headingDeg * DEG2RAD);
  const qPitch = quatFromAxisAngle(1, 0, 0, pitchDeg * DEG2RAD);
  const qRoll = quatFromAxisAngle(0, 0, 1, -rollDeg * DEG2RAD);
  return normalizeQuat(multiplyQuat(multiplyQuat(qYaw, qPitch), qRoll));
}

/**
 * Integrate unconstrained 3D aircraft body angular rates (deg/s) into unit quaternion.
 * Uses exact local-frame post-multiplication: q_next = q * dq_body.
 * Zero gimbal lock, zero pitch/roll clamps — supports full 360° loops, barrel rolls, Split-S, and inverted flight!
 */
export function integrateBodyRates(
  q: Quat4,
  bodyPitchRateDegSec: number,
  bodyRollRateDegSec: number,
  bodyYawRateDegSec: number,
  dt: number,
): Quat4 {
  // Body angular velocity vector in local aircraft coordinates (rad/s):
  // +wx = pitch up toward pilot head (+X right-wing axis)
  // +wy = yaw left (+Y dorsal axis), so right yaw is -bodyYawRate
  // +wz = roll left (+Z tail axis), so right bank is -bodyRollRate
  const wx = bodyPitchRateDegSec * DEG2RAD;
  const wy = -bodyYawRateDegSec * DEG2RAD;
  const wz = -bodyRollRateDegSec * DEG2RAD;

  const omegaMag = Math.hypot(wx, wy, wz);
  if (omegaMag * dt < 1e-8) return normalizeQuat(q);

  const angle = omegaMag * dt;
  const inv = 1 / omegaMag;
  const dq = quatFromAxisAngle(wx * inv, wy * inv, wz * inv, angle);
  return normalizeQuat(multiplyQuat(q, dq));
}

/**
 * Apply a world-frame rotation around world Y (+Up) axis (e.g., gravity-induced banking turn yaw).
 * Pre-multiplies: q_next = dq_worldY * q.
 */
export function applyWorldYawDeg(q: Quat4, deltaHeadingDeg: number): Quat4 {
  if (Math.abs(deltaHeadingDeg) < 1e-7) return q;
  const dq = quatFromAxisAngle(0, 1, 0, -deltaHeadingDeg * DEG2RAD);
  return normalizeQuat(multiplyQuat(dq, q));
}

/**
 * Extract world-space aircraft basis vectors (forward, up, right) and aviation display angles
 * (headingDeg 0..360, pitchDeg -90..+90, rollDeg -180..+180) smoothly without NaN or vertical flip spikes.
 */
export function extractBasisAndAngles(q: Quat4, fallbackHeadingDeg = 0): AttitudeBasis {
  const nq = normalizeQuat(q);
  const forward = rotateVecByQuat(nq, 0, 0, -1);
  const up = rotateVecByQuat(nq, 0, 1, 0);
  const right = rotateVecByQuat(nq, 1, 0, 0);

  const fyClamped = Math.max(-1, Math.min(1, forward.y));
  const pitchDeg = Math.asin(fyClamped) * RAD2DEG;

  // Heading from horizontal projection of forward; when nearly vertical (|fy| > 0.992),
  // seamlessly fall back to dorsal/ventral horizontal projection so heading never jitters.
  const horizFwd = Math.hypot(forward.x, forward.z);
  let headingDeg = fallbackHeadingDeg;
  if (horizFwd > 0.08) {
    headingDeg = normalizeHeading(Math.atan2(forward.x, -forward.z) * RAD2DEG);
  } else {
    // Straight up: pilot's belly (-up) points toward the horizon direction we're looping toward;
    // Straight down: pilot's head (+up) points toward the horizon direction
    const refX = forward.y >= 0 ? -up.x : up.x;
    const refZ = forward.y >= 0 ? -up.z : up.z;
    if (Math.hypot(refX, refZ) > 0.05) {
      headingDeg = normalizeHeading(Math.atan2(refX, -refZ) * RAD2DEG);
    }
  }

  // Exact bank angle in [-180°, +180°]:
  // Project world-up (0,1,0) onto the aircraft's (right, up) transverse plane:
  // right.y = -sin(roll) * cos(pitch), up.y = cos(roll) * cos(pitch)
  // => atan2(-right.y, up.y) gives exact signed bank angle even when inverted (±180°)!
  const rollDeg = Math.atan2(-right.y, up.y) * RAD2DEG;

  return {
    forward,
    up,
    right,
    headingDeg,
    pitchDeg,
    rollDeg,
    inverted: up.y < 0,
  };
}
