import * as THREE from 'three';
import { DestructibleObjectDef } from './destructibleWorld';
import { SolarEnvironment } from './solarTime';

export interface OceanMarineRig {
  group: THREE.Group;
  destructibles: DestructibleObjectDef[];
  update: (timeSec: number, dt: number, solar: SolarEnvironment) => void;
  dispose: () => void;
}

interface MovingShip {
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  orbitR: number;
  angle: number;
  speed: number;
  destructible: DestructibleObjectDef;
}

interface MarineCreature {
  group: THREE.Group;
  kind: 'whale' | 'dolphin' | 'manta';
  centerX: number;
  centerZ: number;
  orbitR: number;
  angle: number;
  speed: number;
  phase: number;
  spout?: THREE.Mesh;
}

/**
 * Builds an animated coastal/island 3D Ocean with GPU Gerstner-style wave displacement,
 * composite 3D Ships (Container Vessel, Aircraft Carrier, Cruise Ship),
 * and animated Marine Life (Breaching Dolphins, Whales with water spouts, Manta Rays).
 */
export function buildOceanMarineZone(
  airportIcao: string,
  baseWorldX: number,
  baseWorldZ: number,
  offsetX: number,
  offsetZ: number,
  radiusM: number,
): OceanMarineRig {
  const group = new THREE.Group();
  group.name = `ocean-${airportIcao}`;

  // Guarantee the coastal ocean shoreline stays >= 2.6 km offshore so waves NEVER clip runways or terminals
  const rawDist = Math.hypot(offsetX, offsetZ);
  const dirX = rawDist > 1 ? offsetX / rawDist : 1;
  const dirZ = rawDist > 1 ? offsetZ / rawDist : 0;
  const safeDist = Math.max(rawDist, radiusM * 1.12 + 2600);
  const safeOffsetX = dirX * safeDist;
  const safeOffsetZ = dirZ * safeDist;
  group.position.set(safeOffsetX, 0, safeOffsetZ);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const destructibles: DestructibleObjectDef[] = [];

  // 1. Animated PBR Ocean Surface using MeshStandardMaterial + onBeforeCompile wave shader
  const oceanUniforms = {
    uTime: { value: 0 },
  };
  const oceanGeo = new THREE.PlaneGeometry(radiusM * 2, radiusM * 2, 42, 42);
  oceanGeo.rotateX(-Math.PI / 2);
  geometries.push(oceanGeo);

  const oceanMat = new THREE.MeshStandardMaterial({
    color: '#0c4a6e',
    roughness: 0.16,
    metalness: 0.35,
    transparent: true,
    opacity: 0.94,
  });

  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\nvarying float vWaveHeight;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float w1 = sin(transformed.x * 0.014 + uTime * 1.35) * 0.85;
         float w2 = cos(transformed.z * 0.018 - uTime * 1.05) * 0.7;
         float w3 = sin((transformed.x + transformed.z) * 0.025 + uTime * 1.9) * 0.4;
         float waveY = w1 + w2 + w3;
         transformed.y += waveY;
         vWaveHeight = waveY;`,
      );
    shader.fragmentShader =
      `varying float vWaveHeight;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float crest = smoothstep(0.95, 1.85, vWaveHeight);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.91, 0.99), crest * 0.48);`,
      );
  };
  materials.push(oceanMat);

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -1.4;
  oceanMesh.renderOrder = 1;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // Shared ship & marine materials
  const hullRedMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.65, metalness: 0.2 });
  const hullNavyMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.35 });
  const hullWhiteMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.38, metalness: 0.12 });
  const deckGreyMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.85, metalness: 0.1 });
  const containerCols = ['#dc2626', '#2563eb', '#d97706', '#059669'].map((c) => {
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25 });
    materials.push(m);
    return m;
  });
  const whaleMat = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.32, metalness: 0.12 });
  const dolphinMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.26, metalness: 0.18 });
  const mantaMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4, metalness: 0.15 });
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65 });
  materials.push(hullRedMat, hullNavyMat, hullWhiteMat, deckGreyMat, whaleMat, dolphinMat, mantaMat, foamMat);

  // 2. Composite 3D Ships (Container Cargo Ship, Aircraft Carrier, Cruise Ship)
  const ships: MovingShip[] = [];

  const buildContainerShip = (): THREE.Group => {
    const g = new THREE.Group();
    const hullGeo = new THREE.BoxGeometry(24, 10, 145);
    const bowGeo = new THREE.ConeGeometry(14, 24, 4);
    bowGeo.rotateY(Math.PI / 4);
    bowGeo.rotateX(-Math.PI / 2);
    const bridgeGeo = new THREE.BoxGeometry(20, 22, 18);
    const stackGeo = new THREE.BoxGeometry(18, 9, 24);
    const wakeGeo = new THREE.PlaneGeometry(26, 70);
    wakeGeo.rotateX(-Math.PI / 2);
    geometries.push(hullGeo, bowGeo, bridgeGeo, stackGeo, wakeGeo);

    const hull = new THREE.Mesh(hullGeo, hullRedMat);
    hull.position.y = 4;
    g.add(hull);

    const bow = new THREE.Mesh(bowGeo, hullRedMat);
    bow.position.set(0, 4.5, -82);
    g.add(bow);

    const bridge = new THREE.Mesh(bridgeGeo, hullWhiteMat);
    bridge.position.set(0, 19, 48);
    g.add(bridge);

    for (let i = 0; i < 4; i++) {
      const box = new THREE.Mesh(stackGeo, containerCols[i % containerCols.length]);
      box.position.set(0, 13.5, -45 + i * 26);
      g.add(box);
    }

    const wake = new THREE.Mesh(wakeGeo, foamMat);
    wake.position.set(0, 0.35, 105);
    g.add(wake);
    return g;
  };

  const buildAircraftCarrier = (): THREE.Group => {
    const g = new THREE.Group();
    const hullGeo = new THREE.BoxGeometry(36, 14, 220);
    const deckGeo = new THREE.BoxGeometry(54, 3, 240);
    const islandGeo = new THREE.BoxGeometry(10, 24, 34);
    const stripeGeo = new THREE.PlaneGeometry(3, 220);
    stripeGeo.rotateX(-Math.PI / 2);
    geometries.push(hullGeo, deckGeo, islandGeo, stripeGeo);

    const hull = new THREE.Mesh(hullGeo, hullNavyMat);
    hull.position.y = 6;
    g.add(hull);

    const deck = new THREE.Mesh(deckGeo, deckGreyMat);
    deck.position.y = 14.5;
    g.add(deck);

    const stripe = new THREE.Mesh(stripeGeo, foamMat);
    stripe.position.set(-4, 16.2, 0);
    g.add(stripe);

    const island = new THREE.Mesh(islandGeo, hullNavyMat);
    island.position.set(20, 27, 15);
    g.add(island);
    return g;
  };

  const buildCruiseShip = (): THREE.Group => {
    const g = new THREE.Group();
    const hullGeo = new THREE.BoxGeometry(26, 11, 165);
    const upper1Geo = new THREE.BoxGeometry(24, 14, 130);
    const upper2Geo = new THREE.BoxGeometry(20, 10, 95);
    const funnelGeo = new THREE.CylinderGeometry(4, 5, 12, 10);
    geometries.push(hullGeo, upper1Geo, upper2Geo, funnelGeo);

    const hull = new THREE.Mesh(hullGeo, hullNavyMat);
    hull.position.y = 4.5;
    g.add(hull);

    const u1 = new THREE.Mesh(upper1Geo, hullWhiteMat);
    u1.position.y = 16;
    g.add(u1);

    const u2 = new THREE.Mesh(upper2Geo, hullWhiteMat);
    u2.position.y = 26;
    g.add(u2);

    const funnel = new THREE.Mesh(funnelGeo, containerCols[0]);
    funnel.position.set(0, 35, 22);
    g.add(funnel);
    return g;
  };

  const shipSpecs: {
    id: string;
    label: string;
    builder: () => THREE.Group;
    orbitR: number;
    angle: number;
    speed: number;
    radiusM: number;
    heightM: number;
    durability: number;
  }[] = [
    {
      id: `${airportIcao}-ship-cargo`,
      label: 'Container Cargo Ship',
      builder: buildContainerShip,
      orbitR: Math.min(1800, radiusM * 0.34),
      angle: 0.4,
      speed: 0.016,
      radiusM: 38,
      heightM: 30,
      durability: 84,
    },
    {
      id: `${airportIcao}-ship-carrier`,
      label: 'Naval Aircraft Carrier',
      builder: buildAircraftCarrier,
      orbitR: Math.min(2500, radiusM * 0.48),
      angle: 2.3,
      speed: -0.011,
      radiusM: 58,
      heightM: 38,
      durability: 140,
    },
    {
      id: `${airportIcao}-ship-cruise`,
      label: 'Ocean Cruise Liner',
      builder: buildCruiseShip,
      orbitR: Math.min(1300, radiusM * 0.24),
      angle: 4.1,
      speed: 0.019,
      radiusM: 42,
      heightM: 36,
      durability: 88,
    },
  ];

  for (const s of shipSpecs) {
    const meshGroup = s.builder();
    const sx = Math.cos(s.angle) * s.orbitR;
    const sz = Math.sin(s.angle) * s.orbitR;
    meshGroup.position.set(sx, 0, sz);
    group.add(meshGroup);

    const dest: DestructibleObjectDef = {
      id: s.id,
      label: s.label,
      kind: 'ship',
      x: baseWorldX + offsetX + sx,
      y: 0,
      z: baseWorldZ + offsetZ + sz,
      radiusM: s.radiusM,
      heightM: s.heightM,
      durability: s.durability,
      object3d: meshGroup,
      collapsed: false,
      collapseProgress: 0,
      collapseTiltAxisX: 0,
      collapseTiltAxisZ: 1,
      colorHex: '#475569',
    };
    destructibles.push(dest);
    ships.push({
      group: meshGroup,
      centerX: 0,
      centerZ: 0,
      orbitR: s.orbitR,
      angle: s.angle,
      speed: s.speed,
      destructible: dest,
    });
  }

  // 3. Animated 3D Marine Life (Whales with water spouts, Leaping Dolphins, Gliding Manta Rays)
  const creatures: MarineCreature[] = [];

  const whaleBodyGeo = new THREE.CapsuleGeometry(3.2, 16, 6, 12);
  whaleBodyGeo.rotateX(Math.PI / 2);
  const whaleFlukeGeo = new THREE.BoxGeometry(9.5, 0.8, 3.8);
  const spoutGeo = new THREE.ConeGeometry(2.6, 12, 8);
  const dolphinBodyGeo = new THREE.CapsuleGeometry(0.9, 4.2, 5, 10);
  dolphinBodyGeo.rotateX(Math.PI / 2);
  const dolphinFinGeo = new THREE.BoxGeometry(0.35, 1.4, 1.5);
  const mantaGeo = new THREE.ConeGeometry(4.5, 0.5, 4);
  mantaGeo.rotateY(Math.PI / 4);
  geometries.push(whaleBodyGeo, whaleFlukeGeo, spoutGeo, dolphinBodyGeo, dolphinFinGeo, mantaGeo);

  // 2 Whales
  for (let i = 0; i < 2; i++) {
    const wg = new THREE.Group();
    const body = new THREE.Mesh(whaleBodyGeo, whaleMat);
    wg.add(body);
    const fluke = new THREE.Mesh(whaleFlukeGeo, whaleMat);
    fluke.position.set(0, 0.2, 10.5);
    wg.add(fluke);
    const spout = new THREE.Mesh(spoutGeo, foamMat);
    spout.position.set(0, 7.5, -5.5);
    wg.add(spout);
    group.add(wg);

    creatures.push({
      group: wg,
      kind: 'whale',
      centerX: (i === 0 ? -1 : 1) * 420,
      centerZ: (i === 0 ? 1 : -1) * 320,
      orbitR: 380 + i * 260,
      angle: i * 3.1,
      speed: 0.035,
      phase: i * 2.1,
      spout,
    });
  }

  // Pod of 6 Leaping Dolphins
  for (let i = 0; i < 6; i++) {
    const dg = new THREE.Group();
    const body = new THREE.Mesh(dolphinBodyGeo, dolphinMat);
    dg.add(body);
    const fin = new THREE.Mesh(dolphinFinGeo, dolphinMat);
    fin.position.set(0, 1.1, 0);
    dg.add(fin);
    group.add(dg);

    creatures.push({
      group: dg,
      kind: 'dolphin',
      centerX: -240 + (i % 3) * 180,
      centerZ: 180 - Math.floor(i / 3) * 260,
      orbitR: 160 + i * 55,
      angle: i * 1.05,
      speed: 0.14,
      phase: i * 0.85,
    });
  }

  // 4 Gliding Manta Rays
  for (let i = 0; i < 4; i++) {
    const mg = new THREE.Group();
    const wing = new THREE.Mesh(mantaGeo, mantaMat);
    mg.add(wing);
    group.add(mg);
    creatures.push({
      group: mg,
      kind: 'manta',
      centerX: 280 - i * 160,
      centerZ: -260 + i * 140,
      orbitR: 220 + i * 70,
      angle: i * 1.6,
      speed: -0.075,
      phase: i * 1.3,
    });
  }

  const dayOceanCol = new THREE.Color('#0c547e');
  const duskOceanCol = new THREE.Color('#1e3a5f');
  const nightOceanCol = new THREE.Color('#051426');

  return {
    group,
    destructibles,
    update(timeSec, dt, solar) {
      oceanUniforms.uTime.value = timeSec;

      // Adapt ocean color smoothly to astronomical day/twilight/night
      oceanMat.color.copy(nightOceanCol).lerp(dayOceanCol, solar.dayFactor);
      if (solar.twilightFactor > 0.15) {
        oceanMat.color.lerp(duskOceanCol, solar.twilightFactor * 0.45);
      }

      // Advance Ships & update live collision coordinates
      for (const s of ships) {
        if (s.destructible.collapsed) continue;
        s.angle = (s.angle + s.speed * dt) % (Math.PI * 2);
        const lx = s.centerX + Math.cos(s.angle) * s.orbitR;
        const lz = s.centerZ + Math.sin(s.angle) * s.orbitR;
        const bobY = Math.sin(timeSec * 1.2 + s.angle * 3) * 0.65;
        s.group.position.set(lx, bobY, lz);
        // Face forward along circular sea lane
        const heading = s.angle + (s.speed > 0 ? Math.PI / 2 : -Math.PI / 2);
        s.group.rotation.y = -heading + Math.PI / 2;
        s.group.rotation.z = Math.sin(timeSec * 1.1 + s.angle) * 0.03;

        s.destructible.x = baseWorldX + offsetX + lx;
        s.destructible.z = baseWorldZ + offsetZ + lz;
      }

      // Animate Marine Life (leaping dolphins, surfacing whales with spouts, gliding mantas)
      for (const c of creatures) {
        c.angle = (c.angle + c.speed * dt) % (Math.PI * 2);
        const lx = c.centerX + Math.cos(c.angle) * c.orbitR;
        const lz = c.centerZ + Math.sin(c.angle) * c.orbitR;
        const tangent = c.angle + (c.speed > 0 ? Math.PI / 2 : -Math.PI / 2);

        if (c.kind === 'dolphin') {
          const arc = Math.sin(timeSec * 2.4 + c.phase);
          const y = arc > 0 ? arc * 5.2 - 0.3 : -1.5;
          c.group.position.set(lx, y, lz);
          c.group.rotation.y = -tangent + Math.PI / 2;
          c.group.rotation.x = Math.cos(timeSec * 2.4 + c.phase) * 0.55;
        } else if (c.kind === 'whale') {
          const surge = Math.sin(timeSec * 0.65 + c.phase);
          c.group.position.set(lx, surge * 1.2 - 0.6, lz);
          c.group.rotation.y = -tangent + Math.PI / 2;
          if (c.spout) {
            const spoutActive = surge > 0.55;
            c.spout.visible = spoutActive;
            if (spoutActive) {
              c.spout.scale.setScalar(0.6 + (surge - 0.55) * 2.1);
            }
          }
        } else {
          c.group.position.set(lx, -0.25 + Math.sin(timeSec * 1.4 + c.phase) * 0.2, lz);
          c.group.rotation.y = -tangent + Math.PI / 2;
        }
      }
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
