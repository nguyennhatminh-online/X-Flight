import * as THREE from 'three';
import { AircraftSpec } from '../data/aircraft';

interface DebrisPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
}

interface FireParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
}

export interface CrashEffectController {
  root: THREE.Group;
  trigger: (pos: THREE.Vector3, headingDeg: number, speedMs: number, spec: AircraftSpec) => void;
  update: (dt: number) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Shatters the aircraft into tumbling 3D wreckage pieces (broken wings, fuselage segments,
 * tail fin, engines) with a zero-GC pooled InstancedMesh fire & smoke explosion burst.
 */
export function createCrashEffectController(): CrashEffectController {
  const root = new THREE.Group();
  root.name = 'crash-wreckage';
  root.visible = false;

  const debris: DebrisPiece[] = [];
  const debrisGroup = new THREE.Group();
  root.add(debrisGroup);

  const PARTICLE_COUNT = 80;
  const particleGeo = new THREE.DodecahedronGeometry(1.4, 0);
  const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const particleInst = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_COUNT);
  particleInst.frustumCulled = false;
  root.add(particleInst);

  const particles: FireParticle[] = Array.from({ length: PARTICLE_COUNT }, () => ({
    pos: new THREE.Vector3(0, -1000, 0),
    vel: new THREE.Vector3(),
    age: 99,
    maxAge: 2,
    size: 1,
  }));

  const dummy = new THREE.Object3D();
  const colorFire = new THREE.Color(0xf97316);
  const colorCore = new THREE.Color(0xfef08a);
  const colorSmoke = new THREE.Color(0x1f2937);
  const tempColor = new THREE.Color();

  let active = false;
  let elapsed = 0;

  const clearDebris = () => {
    for (const d of debris) {
      debrisGroup.remove(d.mesh);
      d.mesh.geometry.dispose();
      (d.mesh.material as THREE.Material).dispose();
    }
    debris.length = 0;
  };

  return {
    root,
    trigger(pos, headingDeg, speedMs, spec) {
      clearDebris();
      root.visible = true;
      active = true;
      elapsed = 0;

      const hdgRad = THREE.MathUtils.degToRad(headingDeg);
      const fwdX = Math.sin(hdgRad) * Math.min(speedMs, 90) * 0.48;
      const fwdZ = -Math.cos(hdgRad) * Math.min(speedMs, 90) * 0.48;

      const partSpecs = [
        // Forward fuselage shell
        { size: [spec.fuselageRadiusM * 1.9, spec.fuselageRadiusM * 1.9, spec.lengthM * 0.3], color: spec.liveryPrimary },
        // Aft fuselage shell
        { size: [spec.fuselageRadiusM * 1.8, spec.fuselageRadiusM * 1.8, spec.lengthM * 0.28], color: spec.liveryPrimary },
        // Detached Left Wing
        { size: [spec.wingspanM * 0.42, 0.7, spec.lengthM * 0.14], color: '#cbd5e1' },
        // Detached Right Wing
        { size: [spec.wingspanM * 0.42, 0.7, spec.lengthM * 0.14], color: '#cbd5e1' },
        // Broken Vertical Tail Fin
        { size: [0.6, spec.fuselageRadiusM * 2.8, spec.lengthM * 0.13], color: spec.liveryTail },
        // Detached Turbofan Engine #1
        { size: [2.2, 2.2, 4.6], color: '#475569' },
        // Detached Turbofan Engine #2
        { size: [2.2, 2.2, 4.6], color: '#475569' },
        // Shattered Nose Cone
        { size: [spec.fuselageRadiusM * 1.4, spec.fuselageRadiusM * 1.4, 5.2], color: spec.liveryAccent },
        // 6 Structural Hull Shards
        { size: [3.2, 0.4, 4.5], color: '#334155' },
        { size: [2.8, 0.4, 3.8], color: spec.liveryAccent },
        { size: [2.4, 0.5, 3.2], color: '#64748b' },
        { size: [1.8, 1.8, 1.8], color: '#1e293b' },
        { size: [3.5, 0.35, 2.1], color: '#94a3b8' },
        { size: [2.0, 0.35, 2.6], color: spec.liveryPrimary },
      ];

      partSpecs.forEach((ps, i) => {
        const angle = (i / partSpecs.length) * Math.PI * 2 + 0.3;
        const spread = 12 + (i % 5) * 6.5;
        const geo = new THREE.BoxGeometry(ps.size[0], ps.size[1], ps.size[2]);
        const mat = new THREE.MeshStandardMaterial({
          color: ps.color,
          roughness: 0.72,
          metalness: 0.25,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          pos.x + Math.cos(angle) * 2.5,
          Math.max(1.5, pos.y + 2.5 + (i % 3)),
          pos.z + Math.sin(angle) * 2.5,
        );
        mesh.castShadow = true;
        debrisGroup.add(mesh);

        debris.push({
          mesh,
          vel: new THREE.Vector3(
            fwdX + Math.cos(angle) * spread,
            10 + (i % 4) * 5.2,
            fwdZ + Math.sin(angle) * spread,
          ),
          rotVel: new THREE.Vector3(
            (i % 2 === 0 ? 1 : -1) * (1.8 + (i % 3) * 0.9),
            (i % 3 === 0 ? 1 : -1) * 2.1,
            (i % 2 === 0 ? -1 : 1) * 1.5,
          ),
        });
      });

      // Seed pooled fire & smoke particles
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        const a = (i / PARTICLE_COUNT) * Math.PI * 2;
        const r = 4 + (i % 9) * 3.8;
        p.pos.set(pos.x + Math.cos(a) * 1.8, Math.max(1.2, pos.y + 1.5), pos.z + Math.sin(a) * 1.8);
        p.vel.set(fwdX * 0.35 + Math.cos(a) * r, 6 + (i % 11) * 2.4, fwdZ * 0.35 + Math.sin(a) * r);
        p.age = (i % 5) * 0.08;
        p.maxAge = 2.0 + (i % 7) * 0.45;
        p.size = 1.6 + (i % 4) * 1.1;
      }
    },
    update(dt) {
      if (!active) return;
      const clampedDt = Math.min(dt, 0.05);
      elapsed += clampedDt;

      // Step ballistic wreckage chunks
      for (const d of debris) {
        d.vel.y -= 18.5 * clampedDt;
        d.mesh.position.addScaledVector(d.vel, clampedDt);
        d.mesh.rotation.x += d.rotVel.x * clampedDt;
        d.mesh.rotation.y += d.rotVel.y * clampedDt;
        d.mesh.rotation.z += d.rotVel.z * clampedDt;

        if (d.mesh.position.y < 0.7) {
          d.mesh.position.y = 0.7;
          d.vel.y = Math.abs(d.vel.y) * 0.28;
          d.vel.x *= 0.72;
          d.vel.z *= 0.72;
          d.rotVel.multiplyScalar(0.75);
        }
      }

      // Step pooled fire & billowing smoke cloud
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        p.age += clampedDt;
        if (p.age > p.maxAge && elapsed < 12) {
          // Keep burning wreck smoke rising from center debris
          const anchor = debris[i % Math.max(1, debris.length)]?.mesh.position;
          if (anchor) {
            p.pos.set(anchor.x + ((i % 5) - 2) * 0.9, Math.max(1.0, anchor.y), anchor.z + ((i % 7) - 3) * 0.9);
            p.vel.set(((i % 3) - 1) * 2.2, 6 + (i % 5) * 1.4, ((i % 4) - 1.5) * 2.2);
            p.age = 0;
          }
        }
        const t = Math.min(1, p.age / p.maxAge);
        p.pos.addScaledVector(p.vel, clampedDt);
        p.vel.multiplyScalar(Math.max(0, 1 - clampedDt * 0.85));
        p.vel.y += 1.5 * clampedDt; // Buoyant smoke lift

        const scale = p.size * (0.6 + t * 2.6) * (1 - t * 0.45);
        dummy.position.copy(p.pos);
        dummy.scale.setScalar(Math.max(0.01, scale));
        dummy.updateMatrix();
        particleInst.setMatrixAt(i, dummy.matrix);

        if (t < 0.18) {
          tempColor.copy(colorCore).lerp(colorFire, t / 0.18);
        } else if (t < 0.45) {
          tempColor.copy(colorFire).lerp(colorSmoke, (t - 0.18) / 0.27);
        } else {
          tempColor.copy(colorSmoke);
        }
        particleInst.setColorAt(i, tempColor);
      }

      particleInst.instanceMatrix.needsUpdate = true;
      if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
    },
    reset() {
      active = false;
      root.visible = false;
      clearDebris();
    },
    dispose() {
      clearDebris();
      particleGeo.dispose();
      particleMat.dispose();
    },
  };
}
