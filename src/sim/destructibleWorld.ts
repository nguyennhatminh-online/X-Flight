import * as THREE from 'three';

export type DestructibleKind =
  | 'runway-light'
  | 'marker-beacon'
  | 'vehicle'
  | 'ship'
  | 'terminal'
  | 'atc-tower'
  | 'twin-tower';

export interface DestructibleObjectDef {
  id: string;
  label: string;
  kind: DestructibleKind;
  /** World-space position of object base (bottom-center) */
  x: number;
  y: number;
  z: number;
  /** Half-extents (meters) for fast AABB/cylinder collision */
  radiusM: number;
  heightM: number;
  /** Structural durability (8 = runway light .. 118 = reinforced skyscraper twin tower) */
  durability: number;
  /** Live 3D Three.js mesh/group representing the intact structure */
  object3d: THREE.Object3D;
  /** Optional stacked structural tiers for realistic mid-floor fracture & progressive collapse */
  tiers?: THREE.Object3D[];
  impactTierIdx?: number;
  impactHeightM?: number;
  collapsePuffTimer?: number;
  collapsed: boolean;
  damaged?: boolean;
  collapseProgress: number;
  collapseTiltAxisX: number;
  collapseTiltAxisZ: number;
  colorHex: string;
}

export type StructureCondition = 'INTACT' | 'DAMAGED' | 'COLLAPSED';

export interface StructureStatusItem {
  id: string;
  label: string;
  kind: DestructibleKind;
  condition: StructureCondition;
  collapsePct: number;
  struckByPlayer: boolean;
}

/**
 * Pure helper summarizing the structural state of Twin Towers & Iconic Landmarks
 * (plus any other struck building) for the compact corner crash status card.
 */
export function buildStructureStatusList(
  destructibles: Pick<DestructibleObjectDef, 'id' | 'label' | 'kind' | 'collapsed' | 'damaged' | 'collapseProgress'>[],
  lastStruckId: string | null,
): StructureStatusItem[] {
  const relevant = destructibles.filter(
    (d) => d.kind === 'twin-tower' || d.id === lastStruckId || d.collapsed || d.damaged,
  );
  // Prioritize struck object first, then Twin Towers / iconic towers, max 4 compact rows
  const sorted = [...relevant].sort((a, b) => {
    if (a.id === lastStruckId) return -1;
    if (b.id === lastStruckId) return 1;
    if (a.collapsed !== b.collapsed) return a.collapsed ? -1 : 1;
    if (a.kind === 'twin-tower' && b.kind !== 'twin-tower') return -1;
    if (b.kind === 'twin-tower' && a.kind !== 'twin-tower') return 1;
    return 0;
  });

  return sorted.slice(0, 4).map((d) => ({
    id: d.id,
    label: d.label,
    kind: d.kind,
    condition: d.collapsed ? 'COLLAPSED' : d.damaged ? 'DAMAGED' : 'INTACT',
    collapsePct: d.collapsed ? Math.round(Math.max(12, d.collapseProgress * 100)) : 0,
    struckByPlayer: d.id === lastStruckId,
  }));
}

export interface ObjectImpactResult {
  objectDestroyed: boolean;
  aircraftDestroyed: boolean;
  /** Hull integrity damage inflicted on the aircraft (0..100) */
  aircraftHullDamagePct: number;
  /** Speed bleed on impact if aircraft survives */
  speedPenaltyKt: number;
  summary: string;
}

/**
 * Pure structural durability collision resolver.
 * Decides whether the struck 3D world object shatters/collapses AND whether the aircraft breaks apart
 * or survives with structural hull damage based on relative durability, aircraft mass, and impact speed.
 */
export function resolveObjectImpact(params: {
  aircraftDurability: number;
  aircraftMassFactor: number;
  aircraftHullIntegrityPct: number;
  impactSpeedKt: number;
  objectDurability: number;
  objectKind: DestructibleKind;
  objectLabel: string;
}): ObjectImpactResult {
  const {
    aircraftDurability,
    aircraftMassFactor,
    aircraftHullIntegrityPct,
    impactSpeedKt,
    objectDurability,
    objectKind,
    objectLabel,
  } = params;

  // Kinetic impact energy delivered by the aircraft onto the structure
  const speedNorm = Math.max(0.25, impactSpeedKt / 140);
  const aircraftStrikePower =
    speedNorm * (56 * Math.sqrt(Math.max(0.14, aircraftMassFactor))) +
    aircraftDurability * 0.72 +
    (speedNorm > 1.5 ? (speedNorm - 1.5) * 48 * Math.sqrt(Math.max(0.2, aircraftMassFactor)) : 0);

  // Structural shock delivered back onto the aircraft airframe
  const returnShock =
    (objectDurability * (0.72 + Math.min(1.6, speedNorm * 0.45))) /
    Math.max(0.55, Math.sqrt(aircraftMassFactor));

  const objectDestroyed = aircraftStrikePower >= objectDurability * 0.85;

  // Compute hull damage percentage from durability ratio
  const durabilityRatio = returnShock / Math.max(20, aircraftDurability);
  let aircraftHullDamagePct = 0;

  if (objectKind === 'runway-light') {
    aircraftHullDamagePct = Math.min(14, Math.round(durabilityRatio * 18));
  } else if (objectKind === 'marker-beacon' || objectKind === 'vehicle') {
    aircraftHullDamagePct = Math.min(68, Math.round(durabilityRatio * 48));
  } else {
    aircraftHullDamagePct = Math.min(100, Math.round(durabilityRatio * 88));
  }

  const remainingHull = Math.max(0, aircraftHullIntegrityPct - aircraftHullDamagePct);
  const aircraftDestroyed = remainingHull <= 0 || durabilityRatio >= 1.12;
  const speedPenaltyKt = aircraftDestroyed
    ? impactSpeedKt
    : Math.min(impactSpeedKt * 0.45, objectDurability * 0.45);

  let summary = '';
  if (objectDestroyed && aircraftDestroyed) {
    summary = `${objectLabel} shattered & collapsed on impact`;
  } else if (objectDestroyed && !aircraftDestroyed) {
    summary = `Clipped ${objectLabel} (destroyed) — Hull ${Math.round(remainingHull)}%`;
  } else if (!objectDestroyed && aircraftDestroyed) {
    summary = `Aircraft shattered against ${objectLabel} (structure held)`;
  } else {
    summary = `Glanced ${objectLabel} — Hull ${Math.round(remainingHull)}%`;
  }

  return {
    objectDestroyed,
    aircraftDestroyed,
    aircraftHullDamagePct,
    speedPenaltyKt,
    summary,
  };
}

interface FallingChunk {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
}

interface DustPuff {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  isFire: boolean;
}

export interface DestructibleWorldController {
  root: THREE.Group;
  spawnCollapse: (obj: DestructibleObjectDef, impactPos: THREE.Vector3, impactHeadingDeg: number) => void;
  spawnScorchImpact: (impactPos: THREE.Vector3) => void;
  update: (dt: number, registered: DestructibleObjectDef[]) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Manages dramatic 3D structural shatter & collapse animations (multi-tier fracturing & pancaking
 * Twin Skyscrapers, snapping runway lights, shattering ATC towers/terminals) + pooled falling
 * aluminum facade slabs, glass shards, and billowing fire/dust plumes.
 */
export function createDestructibleWorldController(): DestructibleWorldController {
  const root = new THREE.Group();
  root.name = 'destructible-debris-fx';

  const chunkGroup = new THREE.Group();
  root.add(chunkGroup);
  const chunks: FallingChunk[] = [];

  const PUFF_COUNT = 128;
  const puffGeo = new THREE.DodecahedronGeometry(1.6, 0);
  const puffMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const puffInst = new THREE.InstancedMesh(puffGeo, puffMat, PUFF_COUNT);
  puffInst.frustumCulled = false;
  root.add(puffInst);

  const puffs: DustPuff[] = Array.from({ length: PUFF_COUNT }, () => ({
    pos: new THREE.Vector3(0, -1000, 0),
    vel: new THREE.Vector3(),
    age: 99,
    maxAge: 3.5,
    size: 1,
    isFire: false,
  }));
  let nextPuffIdx = 0;

  const dummy = new THREE.Object3D();
  const _worldPos = new THREE.Vector3();
  const colFire = new THREE.Color(0xf97316);
  const colBrightFire = new THREE.Color(0xfef08a);
  const colDust = new THREE.Color(0xcbd5e1);
  const colDarkSmoke = new THREE.Color(0x334155);
  const tmpCol = new THREE.Color();

  const clearChunks = () => {
    for (const c of chunks) {
      chunkGroup.remove(c.mesh);
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    }
    chunks.length = 0;
  };

  const emitBurst = (center: THREE.Vector3, count: number, scale: number, includeFire: boolean) => {
    for (let i = 0; i < count; i++) {
      const p = puffs[nextPuffIdx % PUFF_COUNT];
      nextPuffIdx++;
      const a = (i / Math.max(1, count)) * Math.PI * 2 + (i % 5) * 0.19;
      const spread = (4 + (i % 7) * 3.1) * scale;
      p.pos.set(
        center.x + Math.cos(a) * scale * 3.2,
        Math.max(1.5, center.y + ((i % 5) - 2) * scale * 2.2),
        center.z + Math.sin(a) * scale * 3.2,
      );
      p.vel.set(
        Math.cos(a) * spread,
        (5 + (i % 6) * 3.2) * Math.min(2.8, scale),
        Math.sin(a) * spread,
      );
      p.age = 0;
      p.maxAge = 3.2 + (i % 5) * 0.75;
      p.size = (2.2 + (i % 4) * 1.15) * scale;
      p.isFire = includeFire && i % 3 === 0;
    }
  };

  return {
    root,
    spawnCollapse(obj, impactPos, impactHeadingDeg) {
      obj.collapsed = true;
      obj.collapseProgress = 0.001;
      obj.collapsePuffTimer = 0;
      const hdgRad = THREE.MathUtils.degToRad(impactHeadingDeg);
      // Tilt/shear direction aligned with aircraft flight vector
      obj.collapseTiltAxisX = Math.cos(hdgRad);
      obj.collapseTiltAxisZ = Math.sin(hdgRad);
      obj.impactHeightM = THREE.MathUtils.clamp(impactPos.y, 10, obj.heightM * 0.9);

      if (obj.tiers && obj.tiers.length > 0) {
        const tierRatio = THREE.MathUtils.clamp(impactPos.y / Math.max(1, obj.heightM), 0.05, 0.92);
        obj.impactTierIdx = Math.min(obj.tiers.length - 1, Math.floor(tierRatio * obj.tiers.length));
      }

      const isTower = obj.kind === 'twin-tower';
      const isHuge = isTower || obj.kind === 'atc-tower' || obj.kind === 'terminal';
      const chunkCount = isTower ? 28 : isHuge ? 18 : obj.kind === 'runway-light' ? 5 : 9;
      const baseSize = isTower
        ? 16
        : isHuge
          ? Math.min(16, obj.radiusM * 0.55)
          : obj.kind === 'runway-light'
            ? 0.65
            : 2.8;

      // Cap total live chunks for smooth software WebGL performance
      while (chunks.length + chunkCount > 56) {
        const old = chunks.shift();
        if (old) {
          chunkGroup.remove(old.mesh);
          old.mesh.geometry.dispose();
          (old.mesh.material as THREE.Material).dispose();
        }
      }

      const fwdX = Math.sin(hdgRad) * (isTower ? 36 : isHuge ? 24 : 16);
      const fwdZ = -Math.cos(hdgRad) * (isTower ? 36 : isHuge ? 24 : 16);

      obj.object3d.getWorldPosition(_worldPos);

      for (let i = 0; i < chunkCount; i++) {
        const a = (i / chunkCount) * Math.PI * 2 + 0.25;
        const isGlassShard = isTower && i % 4 === 1;
        const isSteelBeam = isTower && i % 4 === 2;
        const w = isSteelBeam ? baseSize * 1.35 : baseSize * (0.55 + (i % 3) * 0.28);
        const h = isSteelBeam ? baseSize * 0.16 : isGlassShard ? baseSize * 0.52 : baseSize * (0.35 + (i % 2) * 0.42);
        const d = isGlassShard ? 0.6 : isSteelBeam ? baseSize * 0.18 : w * 0.78;
        const geo = new THREE.BoxGeometry(w, h, d);
        const mat = new THREE.MeshStandardMaterial({
          color: isGlassShard ? '#64829e' : isSteelBeam ? '#94a3b8' : i % 3 === 0 ? '#e2e8f0' : obj.colorHex,
          roughness: isGlassShard ? 0.22 : 0.68,
          metalness: isGlassShard ? 0.65 : 0.32,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const spawnY = Math.max(
          2.0,
          Math.min(obj.heightM * 0.92, impactPos.y + (i - chunkCount / 2) * (isTower ? 6.5 : isHuge ? 4.2 : 0.7)),
        );
        mesh.position.set(
          _worldPos.x + Math.cos(a) * Math.min(obj.radiusM * 0.75, 22),
          spawnY,
          _worldPos.z + Math.sin(a) * Math.min(obj.radiusM * 0.75, 22),
        );
        chunkGroup.add(mesh);

        chunks.push({
          mesh,
          vel: new THREE.Vector3(
            fwdX + Math.cos(a) * (isTower ? 28 : isHuge ? 18 : 11),
            (isTower ? 18 : isHuge ? 12 : 8) + (i % 6) * 4.0,
            fwdZ + Math.sin(a) * (isTower ? 28 : isHuge ? 18 : 11),
          ),
          rotVel: new THREE.Vector3(
            (i % 2 === 0 ? 1 : -1) * 1.6,
            (i % 3 === 0 ? 1 : -1) * 1.9,
            (i % 2 === 0 ? -1 : 1) * 1.4,
          ),
          age: 0,
        });
      }

      emitBurst(
        impactPos,
        isTower ? 54 : isHuge ? 36 : obj.kind === 'runway-light' ? 8 : 18,
        isTower ? 6.2 : isHuge ? 3.8 : obj.kind === 'runway-light' ? 0.6 : 1.5,
        obj.kind !== 'runway-light',
      );
    },
    spawnScorchImpact(impactPos) {
      emitBurst(impactPos, 28, 2.6, true);
    },
    update(dt, registered) {
      const clampedDt = Math.min(dt, 0.05);

      // Animate collapsing 3D structures
      for (const obj of registered) {
        if (!obj.collapsed || obj.collapseProgress >= 1) continue;
        const speed = obj.kind === 'twin-tower' ? 0.22 : obj.kind === 'runway-light' ? 2.4 : 0.45;
        obj.collapseProgress = Math.min(1, obj.collapseProgress + clampedDt * speed);
        const p = obj.collapseProgress;
        const ease = p * p;

        if (obj.kind === 'runway-light' || obj.kind === 'marker-beacon') {
          obj.object3d.rotation.x = ease * 1.45;
          obj.object3d.scale.set(1, Math.max(0.12, 1 - ease * 0.85), 1);
          if (p >= 0.98) obj.object3d.visible = false;
        } else if (obj.tiers && obj.tiers.length > 0) {
          // Realistic Multi-Tier Skyscraper Breach, Topple-Shear & Progressive Pancake Collapse!
          const impactIdx = obj.impactTierIdx ?? Math.floor(obj.tiers.length / 2);
          const tiltPhase = Math.min(1, p / 0.42);
          const pancakePhase = Math.max(0, (p - 0.22) / 0.78);
          const pancakeEase = pancakePhase * pancakePhase;
          const shearX = -obj.collapseTiltAxisZ;
          const shearZ = obj.collapseTiltAxisX;

          obj.tiers.forEach((tier, ti) => {
            const origY = (tier.userData.baseY as number | undefined) ?? tier.position.y;
            if (ti > impactIdx) {
              // Upper section above the breach tilts violently, shears sideways, and plunges downward
              const upperTilt = tiltPhase * tiltPhase * 0.58 + pancakeEase * 0.28;
              tier.rotation.x = obj.collapseTiltAxisX * upperTilt;
              tier.rotation.z = obj.collapseTiltAxisZ * upperTilt;
              const lateralDrift = (ti - impactIdx) * 14 * tiltPhase + pancakeEase * 24;
              tier.position.x = shearX * lateralDrift;
              tier.position.z = shearZ * lateralDrift;
              tier.position.y = Math.max(3, origY * (1 - pancakeEase * 0.94));
              tier.scale.y = Math.max(0.14, 1 - pancakeEase * 0.84);
            } else if (ti === impactIdx) {
              // Breached impact floor crushes first
              const crush = Math.min(1, p * 1.45);
              tier.scale.set(1 + crush * 0.14, Math.max(0.1, 1 - crush * 0.88), 1 + crush * 0.14);
              tier.position.y = Math.max(2, origY * (1 - pancakeEase * 0.9));
              tier.rotation.x = obj.collapseTiltAxisX * crush * 0.24;
              tier.rotation.z = obj.collapseTiltAxisZ * crush * 0.24;
            } else {
              // Lower floors pancake sequentially as upper mass crashes down through them
              const lowerStart = 0.34 + (impactIdx - ti) * 0.12;
              const lp = Math.max(0, Math.min(1, (p - lowerStart) / Math.max(0.2, 1 - lowerStart)));
              const lEase = lp * lp;
              tier.scale.set(1 + lEase * 0.18, Math.max(0.12, 1 - lEase * 0.86), 1 + lEase * 0.18);
              tier.position.y = origY * (1 - lEase * 0.88);
            }
          });

          // Emit continuous billowing dust & fire plumes as floors collapse downward!
          obj.collapsePuffTimer = (obj.collapsePuffTimer ?? 0) + clampedDt;
          if (obj.collapsePuffTimer >= 0.18 && p < 0.94) {
            obj.collapsePuffTimer = 0;
            obj.object3d.getWorldPosition(_worldPos);
            const activeFrontY = Math.max(8, (obj.impactHeightM ?? obj.heightM * 0.5) * (1 - pancakeEase * 0.88));
            _worldPos.y = activeFrontY;
            emitBurst(_worldPos, 10, 5.2, p < 0.45);
          }
        } else {
          // Standard tall structure / terminal progressive tilt & pancake collapse
          obj.object3d.rotation.x = obj.collapseTiltAxisX * ease * 0.48;
          obj.object3d.rotation.z = obj.collapseTiltAxisZ * ease * 0.48;
          obj.object3d.scale.y = Math.max(0.1, 1 - ease * 0.9);
          obj.object3d.position.y = -ease * obj.heightM * 0.12;
        }
      }

      // Update falling facade slabs, steel beams, and concrete rubble
      for (const c of chunks) {
        c.age += clampedDt;
        c.vel.y -= 21 * clampedDt;
        c.mesh.position.addScaledVector(c.vel, clampedDt);
        c.mesh.rotation.x += c.rotVel.x * clampedDt;
        c.mesh.rotation.y += c.rotVel.y * clampedDt;
        c.mesh.rotation.z += c.rotVel.z * clampedDt;
        if (c.mesh.position.y < 1.0) {
          c.mesh.position.y = 1.0;
          c.vel.y = Math.abs(c.vel.y) * 0.2;
          c.vel.x *= 0.68;
          c.vel.z *= 0.68;
          c.rotVel.multiplyScalar(0.6);
        }
      }

      // Update billowing dust & fireball plumes
      for (let i = 0; i < PUFF_COUNT; i++) {
        const p = puffs[i];
        if (p.age >= p.maxAge) {
          dummy.position.set(0, -1000, 0);
          dummy.scale.setScalar(0.01);
          dummy.updateMatrix();
          puffInst.setMatrixAt(i, dummy.matrix);
          continue;
        }
        p.age += clampedDt;
        const t = Math.min(1, p.age / p.maxAge);
        p.pos.addScaledVector(p.vel, clampedDt);
        p.vel.multiplyScalar(Math.max(0, 1 - clampedDt * 0.62));
        p.vel.y += 1.6 * clampedDt;

        dummy.position.copy(p.pos);
        dummy.scale.setScalar(Math.max(0.01, p.size * (0.7 + t * 2.9) * (1 - t * 0.4)));
        dummy.updateMatrix();
        puffInst.setMatrixAt(i, dummy.matrix);

        if (p.isFire && t < 0.18) {
          tmpCol.copy(colBrightFire).lerp(colFire, t / 0.18);
        } else if (p.isFire && t < 0.45) {
          tmpCol.copy(colFire).lerp(colDarkSmoke, (t - 0.18) / 0.27);
        } else {
          tmpCol.copy(colDust).lerp(colDarkSmoke, t * 0.62);
        }
        puffInst.setColorAt(i, tmpCol);
      }
      puffInst.instanceMatrix.needsUpdate = true;
      if (puffInst.instanceColor) puffInst.instanceColor.needsUpdate = true;
    },
    reset() {
      clearChunks();
      for (const p of puffs) {
        p.age = 99;
        p.pos.set(0, -1000, 0);
      }
    },
    dispose() {
      clearChunks();
      puffGeo.dispose();
      puffMat.dispose();
    },
  };
}
