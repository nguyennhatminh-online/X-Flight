import * as THREE from 'three';
import { AircraftSpec } from '../data/aircraft';
import { PersistedDebrisChunk, PersistedWreckageSite } from './aircraftSystems';
import { latLonToLocalMeters } from './navigation';

interface DebrisPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  buoyant?: boolean;
  sinkRateMs?: number;
  targetDepthY?: number;
  baseBobY?: number;
  size: [number, number, number];
  colorHex: number;
  molten?: boolean;
  bounces?: number;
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
  trigger: (
    pos: THREE.Vector3,
    headingDeg: number,
    speedMs: number,
    spec: AircraftSpec,
    onDebrisSettled?: (chunks: PersistedDebrisChunk[]) => void,
  ) => void;
  triggerThermalMeltdown: (
    pos: THREE.Vector3,
    headingDeg: number,
    speedMs: number,
    spec: AircraftSpec,
    onDebrisSettled?: (chunks: PersistedDebrisChunk[]) => void,
  ) => void;
  triggerWaterDitch: (
    pos: THREE.Vector3,
    headingDeg: number,
    speedMs: number,
    spec: AircraftSpec,
    waterDepthM: number,
  ) => void;
  syncPersistedWreckage: (
    sites: PersistedWreckageSite[],
    originLat: number,
    originLon: number,
    getTerrainHeight: (x: number, z: number) => number,
  ) => void;
  update: (dt: number, getTerrainHeight?: (x: number, z: number) => number) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Renders:
 * 1) Land/Obstacle/Mid-Air Crashes — tumbling 3D wreckage falling to terrain, bouncing/scattering & saving permanently
 * 2) Thermal Meltdown — glowing molten liquid metal streams dripping downward off the airframe followed by violent explosion
 * 3) Water Ditching (SAR) — ocean splash plume, floating life rafts, visible sinking wreckage & pulsing SAR beacon
 * 4) Persistent Saved Wreckage Sites — all past scattered crash debris preserved across reloads & online sessions
 */
export function createCrashEffectController(): CrashEffectController {
  const root = new THREE.Group();
  root.name = 'crash-wreckage';
  root.visible = true;

  const activeGroup = new THREE.Group();
  activeGroup.visible = false;
  root.add(activeGroup);

  const persistedGroup = new THREE.Group();
  persistedGroup.name = 'persisted-wreckage-sites';
  root.add(persistedGroup);

  const debris: DebrisPiece[] = [];
  const debrisGroup = new THREE.Group();
  activeGroup.add(debrisGroup);

  const waterExtrasGroup = new THREE.Group();
  waterExtrasGroup.name = 'water-ditch-extras';
  activeGroup.add(waterExtrasGroup);

  const PARTICLE_COUNT = 96;
  const particleGeo = new THREE.DodecahedronGeometry(1.4, 0);
  const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const particleInst = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_COUNT);
  particleInst.frustumCulled = false;
  activeGroup.add(particleInst);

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
  const colorMolten = new THREE.Color(0xff5500);
  const colorWhiteHot = new THREE.Color(0xfff7ed);
  const colorSmoke = new THREE.Color(0x1f2937);
  const colorSpray = new THREE.Color(0xf0f9ff);
  const colorFoam = new THREE.Color(0xbae6fd);
  const colorBubble = new THREE.Color(0x7dd3fc);
  const tempColor = new THREE.Color();

  let active = false;
  let mode: 'land' | 'water' | 'meltdown' = 'land';
  let elapsed = 0;
  let meltExploded = false;
  let crashOrigin = new THREE.Vector3();
  let ditchOrigin = new THREE.Vector3();
  let visualSeafloorY = -12;
  let sarBeaconBeam: THREE.Mesh | null = null;
  let sarBeaconBulb: THREE.Mesh | null = null;
  let sarBeaconRing: THREE.Mesh | null = null;
  let settledCallback: ((chunks: PersistedDebrisChunk[]) => void) | null = null;
  let settledReported = false;
  let lastPersistedSig = '';

  const clearDebris = () => {
    for (const d of debris) {
      debrisGroup.remove(d.mesh);
      d.mesh.geometry.dispose();
      (d.mesh.material as THREE.Material).dispose();
    }
    debris.length = 0;
    settledCallback = null;
    settledReported = false;

    while (waterExtrasGroup.children.length > 0) {
      const child = waterExtrasGroup.children[0];
      waterExtrasGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
    }
    sarBeaconBeam = null;
    sarBeaconBulb = null;
    sarBeaconRing = null;
  };

  const clearPersistedGroup = () => {
    while (persistedGroup.children.length > 0) {
      const child = persistedGroup.children[0];
      persistedGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
    }
  };

  const buildSettledSnapshot = (): PersistedDebrisChunk[] =>
    debris.map((d) => ({
      dxM: Number((d.mesh.position.x - crashOrigin.x).toFixed(2)),
      dyM: Number(d.mesh.position.y.toFixed(2)),
      dzM: Number((d.mesh.position.z - crashOrigin.z).toFixed(2)),
      sx: Number(d.size[0].toFixed(2)),
      sy: Number(d.size[1].toFixed(2)),
      sz: Number(d.size[2].toFixed(2)),
      rotX: Number(d.mesh.rotation.x.toFixed(2)),
      rotY: Number(d.mesh.rotation.y.toFixed(2)),
      rotZ: Number(d.mesh.rotation.z.toFixed(2)),
      colorHex: d.colorHex,
      charred: true,
      molten: Boolean(d.molten),
    }));

  return {
    root,
    trigger(pos, headingDeg, speedMs, spec, onDebrisSettled) {
      clearDebris();
      activeGroup.visible = true;
      active = true;
      mode = 'land';
      elapsed = 0;
      meltExploded = true;
      crashOrigin.copy(pos);
      settledCallback = onDebrisSettled ?? null;
      settledReported = false;

      const hdgRad = THREE.MathUtils.degToRad(headingDeg);
      const fwdX = Math.sin(hdgRad) * Math.min(speedMs, 90) * 0.48;
      const fwdZ = -Math.cos(hdgRad) * Math.min(speedMs, 90) * 0.48;

      const partSpecs = [
        { size: [spec.fuselageRadiusM * 1.9, spec.fuselageRadiusM * 1.9, spec.lengthM * 0.3], color: spec.liveryPrimary },
        { size: [spec.fuselageRadiusM * 1.8, spec.fuselageRadiusM * 1.8, spec.lengthM * 0.28], color: spec.liveryPrimary },
        { size: [spec.wingspanM * 0.42, 0.7, spec.lengthM * 0.14], color: '#cbd5e1' },
        { size: [spec.wingspanM * 0.42, 0.7, spec.lengthM * 0.14], color: '#cbd5e1' },
        { size: [0.6, spec.fuselageRadiusM * 2.8, spec.lengthM * 0.13], color: spec.liveryTail },
        { size: [2.2, 2.2, 4.6], color: '#475569' },
        { size: [2.2, 2.2, 4.6], color: '#475569' },
        { size: [spec.fuselageRadiusM * 1.4, spec.fuselageRadiusM * 1.4, 5.2], color: spec.liveryAccent },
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
          size: [ps.size[0], ps.size[1], ps.size[2]],
          colorHex: new THREE.Color(ps.color).getHex(),
          molten: false,
          bounces: 0,
        });
      });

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

    triggerThermalMeltdown(pos, headingDeg, speedMs, spec, onDebrisSettled) {
      clearDebris();
      activeGroup.visible = true;
      active = true;
      mode = 'meltdown';
      elapsed = 0;
      meltExploded = false;
      crashOrigin.copy(pos);
      settledCallback = onDebrisSettled ?? null;
      settledReported = false;

      const hdgRad = THREE.MathUtils.degToRad(headingDeg);
      const fwdX = Math.sin(hdgRad) * Math.min(speedMs, 140) * 0.52;
      const fwdZ = -Math.cos(hdgRad) * Math.min(speedMs, 140) * 0.52;

      // Phase 1: Glowing white-orange molten liquid metal blobs & melting hull segments dripping downward!
      const moltenCount = 22;
      for (let i = 0; i < moltenCount; i++) {
        const isBlob = i >= 8;
        const sx = isBlob ? 1.1 + (i % 4) * 0.65 : spec.fuselageRadiusM * (1.2 + (i % 3) * 0.3);
        const sy = isBlob ? 1.6 + (i % 3) * 0.95 : spec.fuselageRadiusM * 1.15;
        const sz = isBlob ? 1.1 + (i % 3) * 0.65 : spec.lengthM * 0.16;
        const geo = isBlob
          ? new THREE.SphereGeometry(Math.max(0.75, sx * 0.55), 10, 8)
          : new THREE.BoxGeometry(sx, sy, sz);
        const mat = new THREE.MeshStandardMaterial({
          color: i % 2 === 0 ? '#ff6a00' : '#ffae00',
          emissive: new THREE.Color(i % 3 === 0 ? '#ff4500' : '#ff8c00'),
          emissiveIntensity: 2.4,
          roughness: 0.18,
          metalness: 0.65,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const along = ((i % 9) - 4) * (spec.lengthM * 0.08);
        const across = ((i % 5) - 2) * (spec.wingspanM * 0.07);
        mesh.position.set(
          pos.x + Math.sin(hdgRad) * along + Math.cos(hdgRad) * across,
          Math.max(2, pos.y + ((i % 3) - 1) * 1.2),
          pos.z - Math.cos(hdgRad) * along + Math.sin(hdgRad) * across,
        );
        debrisGroup.add(mesh);
        debris.push({
          mesh,
          vel: new THREE.Vector3(
            fwdX * (0.55 + (i % 4) * 0.12) + ((i % 7) - 3) * 2.2,
            -4 - (i % 6) * 2.4,
            fwdZ * (0.55 + (i % 4) * 0.12) + ((i % 5) - 2) * 2.2,
          ),
          rotVel: new THREE.Vector3(1.4, 2.1, 1.8),
          size: [sx, sy, sz],
          colorHex: 0x3f2414,
          molten: true,
          bounces: 0,
        });
      }

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        const a = (i / PARTICLE_COUNT) * Math.PI * 2;
        p.pos.set(pos.x + Math.cos(a) * 3.2, Math.max(2, pos.y + ((i % 5) - 2) * 1.1), pos.z + Math.sin(a) * 3.2);
        p.vel.set(fwdX * 0.4 + Math.cos(a) * 6, -6 - (i % 8) * 1.5, fwdZ * 0.4 + Math.sin(a) * 6);
        p.age = (i % 6) * 0.08;
        p.maxAge = 1.6 + (i % 5) * 0.35;
        p.size = 1.5 + (i % 4) * 0.85;
      }
    },

    syncPersistedWreckage(sites, originLat, originLon, getTerrainHeight) {
      const sig = `${originLat.toFixed(4)}:${originLon.toFixed(4)}:${sites.map((s) => s.id).join(',')}`;
      if (sig === lastPersistedSig) return;
      lastPersistedSig = sig;
      clearPersistedGroup();

      for (const site of sites) {
        const local = latLonToLocalMeters(originLat, originLon, site.lat, site.lon);
        if (Math.hypot(local.x, local.z) > 85_000) continue;

        const siteGroup = new THREE.Group();
        const groundY = getTerrainHeight(local.x, local.z);

        const craterMesh = new THREE.Mesh(
          new THREE.CircleGeometry(18, 20),
          new THREE.MeshBasicMaterial({
            color: site.melted ? 0x2a1205 : 0x111827,
            transparent: true,
            opacity: 0.65,
            depthWrite: false,
          }),
        );
        craterMesh.rotation.x = -Math.PI / 2;
        craterMesh.position.set(local.x, groundY + 0.14, local.z);
        siteGroup.add(craterMesh);

        for (const c of site.chunks) {
          const wx = local.x + c.dxM;
          const wz = local.z + c.dzM;
          const chunkGroundY = getTerrainHeight(wx, wz);
          const geo = c.molten
            ? new THREE.DodecahedronGeometry(Math.max(0.55, Math.min(2.2, (c.sx + c.sz) * 0.25)), 0)
            : new THREE.BoxGeometry(Math.max(0.4, c.sx), Math.max(0.25, c.sy), Math.max(0.4, c.sz));
          const mat = new THREE.MeshStandardMaterial({
            color: c.molten ? 0x3b1f14 : c.colorHex,
            emissive: c.molten ? new THREE.Color(0x9a3412) : new THREE.Color(0x000000),
            emissiveIntensity: c.molten ? 0.45 : 0,
            roughness: 0.86,
            metalness: 0.22,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(wx, chunkGroundY + Math.max(0.35, c.sy * 0.4), wz);
          mesh.rotation.set(c.rotX, c.rotY, c.rotZ);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          siteGroup.add(mesh);
        }

        persistedGroup.add(siteGroup);
      }
    },

    triggerWaterDitch(pos, headingDeg, speedMs, spec, waterDepthM) {
      clearDebris();
      activeGroup.visible = true;
      active = true;
      mode = 'water';
      elapsed = 0;
      ditchOrigin.set(pos.x, 0, pos.z);
      crashOrigin.set(pos.x, 0, pos.z);

      // Visual seabed depth scaled so deep ocean wrecks remain clearly inspectable through sunlit water
      // while shallow coastal crashes sit visibly close to the surface!
      const clampedDepth = Math.max(4, waterDepthM);
      visualSeafloorY = -Math.min(28, Math.max(4.5, clampedDepth <= 30 ? clampedDepth * 0.48 : 14 + Math.log10(clampedDepth) * 4.2));

      const hdgRad = THREE.MathUtils.degToRad(headingDeg);
      const fwdX = Math.sin(hdgRad);
      const fwdZ = -Math.cos(hdgRad);
      const rightX = Math.cos(hdgRad);
      const rightZ = Math.sin(hdgRad);
      const slideVel = Math.min(24, Math.max(5, speedMs * 0.16));

      // 1. Translucent sunlit turquoise water clarity basin + illuminated sandy seabed below the wreck
      const waterWindowRadius = Math.max(44, spec.wingspanM * 1.45);
      const seabedMesh = new THREE.Mesh(
        new THREE.CircleGeometry(waterWindowRadius, 36),
        new THREE.MeshStandardMaterial({
          color: clampedDepth > 80 ? 0x0c354c : 0x165e73,
          roughness: 0.92,
          metalness: 0.05,
        }),
      );
      seabedMesh.rotation.x = -Math.PI / 2;
      seabedMesh.position.set(pos.x, visualSeafloorY, pos.z);
      waterExtrasGroup.add(seabedMesh);

      // Bathymetric depth contour ring on seabed around wreck
      const depthRing = new THREE.Mesh(
        new THREE.RingGeometry(waterWindowRadius * 0.42, waterWindowRadius * 0.46, 36),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
        }),
      );
      depthRing.rotation.x = -Math.PI / 2;
      depthRing.position.set(pos.x, visualSeafloorY + 0.15, pos.z);
      waterExtrasGroup.add(depthRing);

      // Translucent surface foam slick & impact wake
      const slickMesh = new THREE.Mesh(
        new THREE.CircleGeometry(waterWindowRadius * 0.62, 32),
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
      );
      slickMesh.rotation.x = -Math.PI / 2;
      slickMesh.position.set(pos.x, 0.22, pos.z);
      waterExtrasGroup.add(slickMesh);

      // 2. Clearly visible Aircraft Wreckage Pieces:
      // Forward fuselage half (partially submerged/sinking slowly so livery & cockpit stay clearly recognizable)
      const r = Math.max(1.2, spec.fuselageRadiusM);
      const len = Math.max(10, spec.lengthM);
      const span = Math.max(11, spec.wingspanM);

      const wreckSpecs: Array<{
        size: [number, number, number];
        color: string;
        offsetFwd: number;
        offsetRight: number;
        startY: number;
        buoyant: boolean;
        sinkRate: number;
        restDepthOffset: number;
        yawOffset: number;
        pitchDeg: number;
        rollDeg: number;
      }> = [
        // Forward fuselage + cockpit section (buoyant at first, slowly settles partially submerged so wreck is unmistakable!)
        {
          size: [r * 1.95, r * 1.95, len * 0.44],
          color: spec.liveryPrimary,
          offsetFwd: len * 0.18,
          offsetRight: -1.5,
          startY: 1.1,
          buoyant: clampedDepth < 15,
          sinkRate: clampedDepth < 15 ? 0.18 : 0.34,
          restDepthOffset: Math.max(visualSeafloorY + r * 0.9, -Math.min(3.8, Math.abs(visualSeafloorY) * 0.35)),
          yawOffset: 0.12,
          pitchDeg: -10,
          rollDeg: 16,
        },
        // Aft fuselage + livery stripe
        {
          size: [r * 1.8, r * 1.8, len * 0.36],
          color: spec.liveryPrimary,
          offsetFwd: -len * 0.22,
          offsetRight: 2.8,
          startY: 0.85,
          buoyant: false,
          sinkRate: 0.48,
          restDepthOffset: visualSeafloorY + r * 0.95,
          yawOffset: -0.28,
          pitchDeg: 14,
          rollDeg: -22,
        },
        // Broken Vertical Tail Fin (sticks high above or tilts visibly in the water!)
        {
          size: [0.65, Math.max(3.2, r * 3.1), len * 0.16],
          color: spec.liveryTail,
          offsetFwd: -len * 0.34,
          offsetRight: 4.5,
          startY: 2.1,
          buoyant: true,
          sinkRate: 0.08,
          restDepthOffset: Math.max(-0.4, visualSeafloorY + 2.5),
          yawOffset: -0.35,
          pitchDeg: 18,
          rollDeg: -28,
        },
        // Detached Left Wing floating/settling near surface
        {
          size: [span * 0.45, 0.72, len * 0.16],
          color: '#e2e8f0',
          offsetFwd: 1.5,
          offsetRight: -span * 0.28,
          startY: 0.5,
          buoyant: true,
          sinkRate: 0.06,
          restDepthOffset: -0.15,
          yawOffset: 0.22,
          pitchDeg: 3,
          rollDeg: -9,
        },
        // Detached Right Wing sinking slowly onto seabed
        {
          size: [span * 0.45, 0.72, len * 0.16],
          color: '#cbd5e1',
          offsetFwd: -2.0,
          offsetRight: span * 0.3,
          startY: 0.45,
          buoyant: false,
          sinkRate: 0.55,
          restDepthOffset: visualSeafloorY + 0.55,
          yawOffset: -0.4,
          pitchDeg: -8,
          rollDeg: 14,
        },
        // Detached Engines #1 & #2 resting on seafloor
        {
          size: [2.2, 2.2, 4.5],
          color: '#475569',
          offsetFwd: 4.5,
          offsetRight: -span * 0.16,
          startY: 0.3,
          buoyant: false,
          sinkRate: 0.95,
          restDepthOffset: visualSeafloorY + 1.1,
          yawOffset: 0.6,
          pitchDeg: 12,
          rollDeg: 40,
        },
        {
          size: [2.2, 2.2, 4.5],
          color: '#475569',
          offsetFwd: -4.2,
          offsetRight: span * 0.18,
          startY: 0.3,
          buoyant: false,
          sinkRate: 0.95,
          restDepthOffset: visualSeafloorY + 1.1,
          yawOffset: -0.7,
          pitchDeg: -10,
          rollDeg: -35,
        },
        // Floating Bright International-Orange Survival Life Rafts (2x)
        {
          size: [3.8, 0.85, 3.8],
          color: '#f97316',
          offsetFwd: len * 0.24,
          offsetRight: span * 0.22,
          startY: 0.42,
          buoyant: true,
          sinkRate: 0,
          restDepthOffset: 0.42,
          yawOffset: 0.4,
          pitchDeg: 0,
          rollDeg: 0,
        },
        {
          size: [3.4, 0.8, 3.4],
          color: '#fb923c',
          offsetFwd: -len * 0.14,
          offsetRight: -span * 0.24,
          startY: 0.42,
          buoyant: true,
          sinkRate: 0,
          restDepthOffset: 0.42,
          yawOffset: -0.5,
          pitchDeg: 0,
          rollDeg: 0,
        },
        // Accent Nose Cone floating
        {
          size: [r * 1.4, r * 1.4, 4.6],
          color: spec.liveryAccent,
          offsetFwd: len * 0.45,
          offsetRight: -3.2,
          startY: 0.55,
          buoyant: true,
          sinkRate: 0.04,
          restDepthOffset: 0.15,
          yawOffset: 0.55,
          pitchDeg: -12,
          rollDeg: 18,
        },
      ];

      wreckSpecs.forEach((ws) => {
        const geo = new THREE.BoxGeometry(ws.size[0], ws.size[1], ws.size[2]);
        const mat = new THREE.MeshStandardMaterial({
          color: ws.color,
          roughness: 0.55,
          metalness: 0.18,
          emissive: ws.color === '#f97316' || ws.color === '#fb923c' ? new THREE.Color('#ea580c') : new THREE.Color('#000000'),
          emissiveIntensity: ws.color === '#f97316' || ws.color === '#fb923c' ? 0.35 : 0,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          pos.x + fwdX * ws.offsetFwd + rightX * ws.offsetRight,
          ws.startY,
          pos.z + fwdZ * ws.offsetFwd + rightZ * ws.offsetRight,
        );
        mesh.rotation.set(
          THREE.MathUtils.degToRad(ws.pitchDeg),
          -hdgRad + ws.yawOffset,
          THREE.MathUtils.degToRad(ws.rollDeg),
        );
        mesh.castShadow = true;
        debrisGroup.add(mesh);

        debris.push({
          mesh,
          vel: new THREE.Vector3(fwdX * slideVel * 0.22, 0, fwdZ * slideVel * 0.22),
          rotVel: new THREE.Vector3(0.05, 0.04, 0.06),
          buoyant: ws.buoyant,
          sinkRateMs: ws.sinkRate,
          targetDepthY: ws.restDepthOffset,
          baseBobY: ws.restDepthOffset,
          size: [ws.size[0], ws.size[1], ws.size[2]],
          colorHex: new THREE.Color(ws.color).getHex(),
        });
      });

      // 3. Pulsing ELT SAR Rescue Beacon & Tall Vertical Distress Light Beam
      const beaconX = pos.x + rightX * Math.max(8, span * 0.22);
      const beaconZ = pos.z + rightZ * Math.max(8, span * 0.22);

      const sarFloat = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.8, 0.9, 14),
        new THREE.MeshBasicMaterial({ color: 0xf97316 }),
      );
      sarFloat.position.set(beaconX, 0.5, beaconZ);
      waterExtrasGroup.add(sarFloat);

      sarBeaconBulb = new THREE.Mesh(
        new THREE.SphereGeometry(1.35, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      );
      sarBeaconBulb.position.set(beaconX, 2.2, beaconZ);
      waterExtrasGroup.add(sarBeaconBulb);

      sarBeaconBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 2.8, 220, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.38,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      sarBeaconBeam.position.set(beaconX, 110, beaconZ);
      waterExtrasGroup.add(sarBeaconBeam);

      sarBeaconRing = new THREE.Mesh(
        new THREE.RingGeometry(4.5, 6.2, 32),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      sarBeaconRing.rotation.x = -Math.PI / 2;
      sarBeaconRing.position.set(pos.x, 0.4, pos.z);
      waterExtrasGroup.add(sarBeaconRing);

      // 4. Initial dramatic white ocean splash plume + continuous rising underwater bubbles
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        const a = (i / PARTICLE_COUNT) * Math.PI * 2;
        const spreadR = 4 + (i % 10) * 3.2;
        p.pos.set(pos.x + Math.cos(a) * 3.5, 0.8 + (i % 4) * 0.8, pos.z + Math.sin(a) * 3.5);
        p.vel.set(fwdX * slideVel * 0.35 + Math.cos(a) * spreadR, 9 + (i % 10) * 2.2, fwdZ * slideVel * 0.35 + Math.sin(a) * spreadR);
        p.age = (i % 5) * 0.06;
        p.maxAge = 2.1 + (i % 6) * 0.4;
        p.size = 1.8 + (i % 4) * 1.1;
      }
    },

    update(dt, getTerrainHeight) {
      if (!active) return;
      const clampedDt = Math.min(dt, 0.05);
      elapsed += clampedDt;

      if (mode === 'water') {
        // Animate water ditching wreckage: gentle surface bobbing for buoyant parts + steady underwater sinking to seabed
        for (let i = 0; i < debris.length; i++) {
          const d = debris[i];
          d.vel.multiplyScalar(Math.max(0, 1 - clampedDt * 1.15));
          d.mesh.position.x += d.vel.x * clampedDt;
          d.mesh.position.z += d.vel.z * clampedDt;

          const targetY = d.targetDepthY ?? visualSeafloorY + 1;
          const sinkRate = d.sinkRateMs ?? 0.4;
          if (d.buoyant && targetY > -0.6) {
            const wave = Math.sin(elapsed * 1.9 + i * 1.3) * 0.28;
            if (d.mesh.position.y > targetY + wave) {
              d.mesh.position.y = Math.max(targetY + wave, d.mesh.position.y - Math.max(0.25, sinkRate) * clampedDt);
            } else {
              d.mesh.position.y = targetY + wave;
            }
            d.mesh.rotation.z += Math.sin(elapsed * 1.4 + i) * 0.08 * clampedDt;
          } else {
            if (d.mesh.position.y > targetY) {
              d.mesh.position.y = Math.max(targetY, d.mesh.position.y - sinkRate * clampedDt);
              d.mesh.rotation.x += d.rotVel.x * clampedDt * 0.4;
              d.mesh.rotation.z += d.rotVel.z * clampedDt * 0.4;
            }
          }
        }

        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
        if (sarBeaconBulb) sarBeaconBulb.scale.setScalar(0.85 + pulse * 0.55);
        if (sarBeaconBeam) (sarBeaconBeam.material as THREE.MeshBasicMaterial).opacity = 0.16 + pulse * 0.34;
        if (sarBeaconRing) {
          const ringCycle = (elapsed * 0.48) % 1;
          sarBeaconRing.scale.setScalar(1 + ringCycle * 5.5);
          (sarBeaconRing.material as THREE.MeshBasicMaterial).opacity = (1 - ringCycle) * 0.72;
        }

        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const p = particles[i];
          p.age += clampedDt;
          if (p.age > p.maxAge) {
            const anchor = debris[i % Math.max(1, debris.length)]?.mesh.position ?? ditchOrigin;
            p.pos.set(
              anchor.x + ((i % 7) - 3) * 1.8,
              Math.min(-0.4, anchor.y),
              anchor.z + ((i % 5) - 2) * 1.8,
            );
            p.vel.set(((i % 3) - 1) * 0.5, 2.2 + (i % 4) * 0.75, ((i % 4) - 1.5) * 0.5);
            p.age = 0;
            p.maxAge = 2.6 + (i % 5) * 0.6;
            p.size = 0.55 + (i % 3) * 0.25;
          }

          const t = Math.min(1, p.age / p.maxAge);
          if (elapsed < 3.4 && p.pos.y > 0.15) {
            p.vel.y -= 16.5 * clampedDt;
          } else if (p.pos.y >= 0.35) {
            p.vel.y = 0.05;
          }
          p.pos.addScaledVector(p.vel, clampedDt);
          p.vel.x *= Math.max(0, 1 - clampedDt * 0.8);
          p.vel.z *= Math.max(0, 1 - clampedDt * 0.8);

          const scale = elapsed < 3.4 ? p.size * (0.7 + t * 1.8) * (1 - t * 0.55) : p.size * (0.5 + t * 0.7) * (1 - t * 0.45);
          dummy.position.copy(p.pos);
          dummy.scale.setScalar(Math.max(0.01, scale));
          dummy.updateMatrix();
          particleInst.setMatrixAt(i, dummy.matrix);

          if (elapsed < 3.4) tempColor.copy(colorSpray).lerp(colorFoam, t);
          else tempColor.copy(colorBubble).lerp(colorSpray, t);
          particleInst.setColorAt(i, tempColor);
        }

        particleInst.instanceMatrix.needsUpdate = true;
        if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
        return;
      }

      // Phase 2 of Thermal Meltdown: After 1.15s of dripping molten liquid metal, violent mid-air thermal explosion!
      if (mode === 'meltdown' && !meltExploded && elapsed >= 1.15) {
        meltExploded = true;
        for (let i = 0; i < debris.length; i++) {
          const d = debris[i];
          const a = (i / Math.max(1, debris.length)) * Math.PI * 2;
          const blast = 26 + (i % 6) * 9;
          d.vel.x += Math.cos(a) * blast;
          d.vel.y += 10 + (i % 5) * 6;
          d.vel.z += Math.sin(a) * blast;
          d.rotVel.set((i % 2 ? 1 : -1) * 4.5, (i % 3 ? -1 : 1) * 3.8, 4.2);
        }
        const center = debris[0]?.mesh.position ?? crashOrigin;
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const p = particles[i];
          const a = (i / PARTICLE_COUNT) * Math.PI * 2;
          const elev = ((i % 7) - 3) * 0.35;
          const r = 14 + (i % 9) * 5.2;
          p.pos.copy(center);
          p.vel.set(Math.cos(a) * r, Math.sin(elev) * r + 8, Math.sin(a) * r);
          p.age = 0;
          p.maxAge = 2.4 + (i % 5) * 0.5;
          p.size = 2.8 + (i % 4) * 1.4;
        }
      }

      // Land & Meltdown Debris Falling, Scattering, Stretching & Settling on True Terrain Surface
      let settledCount = 0;
      for (let i = 0; i < debris.length; i++) {
        const d = debris[i];
        d.vel.y -= 18.8 * clampedDt;
        // Mild aerodynamic drag while falling so high-altitude crash debris scatters realistically across ground below
        const airDrag = Math.max(0, 1 - clampedDt * 0.18);
        d.vel.x *= airDrag;
        d.vel.z *= airDrag;
        d.mesh.position.addScaledVector(d.vel, clampedDt);
        d.mesh.rotation.x += d.rotVel.x * clampedDt;
        d.mesh.rotation.y += d.rotVel.y * clampedDt;
        d.mesh.rotation.z += d.rotVel.z * clampedDt;

        // Molten liquid metal stretches vertically while dripping & cools gradually on impact
        if (d.molten) {
          const mat = d.mesh.material as THREE.MeshStandardMaterial;
          if (!meltExploded) {
            d.mesh.scale.set(0.72, 1.85 + Math.sin(elapsed * 9 + i) * 0.3, 0.72);
          } else {
            const coolT = Math.min(1, Math.max(0, (elapsed - 1.15) / 8));
            mat.emissiveIntensity = Math.max(0.35, 2.4 * (1 - coolT * 0.85));
            d.mesh.scale.set(1.0 + coolT * 0.25, Math.max(0.45, 1.3 - coolT * 0.85), 1.0 + coolT * 0.25);
          }
        }

        const floorY = (getTerrainHeight ? getTerrainHeight(d.mesh.position.x, d.mesh.position.z) : 0) + Math.max(0.45, d.size[1] * 0.42);
        if (d.mesh.position.y <= floorY) {
          d.mesh.position.y = floorY;
          if (Math.abs(d.vel.y) > 2.2 && (d.bounces ?? 0) < 3) {
            d.vel.y = Math.abs(d.vel.y) * 0.32;
            // Scatter laterally on terrain impact!
            d.vel.x = d.vel.x * 0.68 + Math.cos(i * 1.9) * 3.5;
            d.vel.z = d.vel.z * 0.68 + Math.sin(i * 1.9) * 3.5;
            d.rotVel.multiplyScalar(0.65);
            d.bounces = (d.bounces ?? 0) + 1;
          } else {
            d.vel.y = 0;
            d.vel.x *= Math.max(0, 1 - clampedDt * 5.2);
            d.vel.z *= Math.max(0, 1 - clampedDt * 5.2);
            d.rotVel.multiplyScalar(Math.max(0, 1 - clampedDt * 6));
            if (Math.hypot(d.vel.x, d.vel.z) < 0.8) settledCount++;
          }
        }
      }

      // Once debris has fallen & scattered on the ground (or after 9s max for high-altitude falls), save wreckage permanently!
      if (!settledReported && settledCallback && debris.length > 0 && (settledCount >= Math.floor(debris.length * 0.75) || elapsed > 9.0)) {
        settledReported = true;
        // Re-center crashOrigin to actual settled ground scatter center so saved chunks stay tight on the impact site
        let sumX = 0;
        let sumZ = 0;
        for (const d of debris) {
          sumX += d.mesh.position.x;
          sumZ += d.mesh.position.z;
        }
        crashOrigin.set(sumX / debris.length, 0, sumZ / debris.length);
        settledCallback(buildSettledSnapshot());
      }

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        p.age += clampedDt;
        if (p.age > p.maxAge && elapsed < 14) {
          const anchor = debris[i % Math.max(1, debris.length)]?.mesh.position;
          if (anchor) {
            p.pos.set(anchor.x + ((i % 5) - 2) * 0.9, Math.max(0.8, anchor.y), anchor.z + ((i % 7) - 3) * 0.9);
            p.vel.set(
              ((i % 3) - 1) * 2.4,
              mode === 'meltdown' && !meltExploded ? -8 - (i % 4) * 2 : 6 + (i % 5) * 1.5,
              ((i % 4) - 1.5) * 2.4,
            );
            p.age = 0;
          }
        }
        const t = Math.min(1, p.age / p.maxAge);
        p.pos.addScaledVector(p.vel, clampedDt);
        p.vel.multiplyScalar(Math.max(0, 1 - clampedDt * 0.82));
        if (mode === 'meltdown' && !meltExploded) {
          p.vel.y -= 12 * clampedDt; // Glowing liquid droplets fall downward!
        } else {
          p.vel.y += 1.6 * clampedDt;
        }

        const scale = p.size * (0.65 + t * 2.5) * (1 - t * 0.45);
        dummy.position.copy(p.pos);
        dummy.scale.setScalar(Math.max(0.01, scale));
        dummy.updateMatrix();
        particleInst.setMatrixAt(i, dummy.matrix);

        if (mode === 'meltdown' && !meltExploded) {
          tempColor.copy(colorWhiteHot).lerp(colorMolten, t);
        } else if (t < 0.2) {
          tempColor.copy(mode === 'meltdown' ? colorWhiteHot : colorCore).lerp(colorFire, t / 0.2);
        } else if (t < 0.48) {
          tempColor.copy(colorFire).lerp(colorSmoke, (t - 0.2) / 0.28);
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
      activeGroup.visible = false;
      clearDebris();
    },
    dispose() {
      clearDebris();
      clearPersistedGroup();
      particleGeo.dispose();
      particleMat.dispose();
    },
  };
}
