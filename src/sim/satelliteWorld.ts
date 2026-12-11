import * as THREE from 'three';
import { AirportSpec, RunwaySpec } from '../data/airports';
import { WeatherState } from './flightPhysics';
import { latLonToLocalMeters, latLonToTile, tileToLatLonBounds } from './navigation';

export interface SatelliteWorldRig {
  root: THREE.Group;
  update: (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    aglFt: number,
    weather: WeatherState,
    dt: number,
  ) => void;
  rebuildAirport: (airport: AirportSpec) => void;
  dispose: () => void;
}

function createProceduralSatelliteTile(seedX: number, seedY: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Rich aerial landscape base (fields, urban grids, waterways)
  const hash = (n: number) => {
    const x = Math.sin(n * 127.1 + seedX * 311.7 + seedY * 74.7) * 43758.5453;
    return x - Math.floor(x);
  };

  ctx.fillStyle = '#3f533b';
  ctx.fillRect(0, 0, 256, 256);

  // Agricultural & terrain patches
  for (let i = 0; i < 28; i++) {
    const x = hash(i * 3 + 1) * 256;
    const y = hash(i * 3 + 2) * 256;
    const w = 24 + hash(i * 3 + 3) * 68;
    const h = 24 + hash(i * 3 + 4) * 68;
    const palette = ['#364a34', '#495e41', '#4f5d47', '#5d5c48', '#2f4335', '#4c5750'];
    ctx.fillStyle = palette[Math.floor(hash(i * 7 + 5) * palette.length)];
    ctx.fillRect(x, y, w, h);
  }

  // Subtle road / highway network lines
  ctx.strokeStyle = 'rgba(180, 188, 178, 0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    const pos = hash(i + 90) * 256;
    if (i % 2 === 0) {
      ctx.moveTo(0, pos);
      ctx.lineTo(256, pos + (hash(i + 120) - 0.5) * 40);
    } else {
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos + (hash(i + 140) - 0.5) * 40, 256);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRunwayTexture(rwy: RunwaySpec, maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 2048;
  const ctx = c.getContext('2d')!;

  // Dark weathered asphalt surface
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 512, 2048);

  // Subtle tire rubber skid marks near touchdown zones
  ctx.fillStyle = 'rgba(12, 14, 18, 0.55)';
  ctx.fillRect(156, 260, 200, 320);
  ctx.fillRect(156, 1468, 200, 320);

  // White edge lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(18, 20, 12, 2008);
  ctx.fillRect(482, 20, 12, 2008);

  // Threshold piano keys (both ends)
  const drawThreshold = (yStart: number) => {
    for (let i = 0; i < 8; i++) {
      const x = 56 + i * 52;
      if (i === 3 || i === 4) continue;
      ctx.fillRect(x, yStart, 28, 120);
    }
  };
  drawThreshold(36);
  drawThreshold(1892);

  // Painted 2026 Runway Designators (Bottom = active departure end, Top = reciprocal)
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 112px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Bottom end (aircraft faces -Z, which maps to canvas top; bottom of canvas is threshold behind plane)
  ctx.save();
  ctx.translate(256, 1785);
  ctx.fillText(rwy.id, 0, 0);
  ctx.restore();

  // Top end (reciprocal runway number rotated 180 deg)
  ctx.save();
  ctx.translate(256, 263);
  ctx.rotate(Math.PI);
  ctx.fillText(rwy.reciprocalId, 0, 0);
  ctx.restore();

  // Aiming point blocks
  ctx.fillRect(108, 430, 54, 120);
  ctx.fillRect(350, 430, 54, 120);
  ctx.fillRect(108, 1498, 54, 120);
  ctx.fillRect(350, 1498, 54, 120);

  // Centerline dashes
  for (let y = 360; y < 1680; y += 92) {
    ctx.fillRect(249, y, 14, 52);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Builds the 2D Free Satellite Tile Scenery + 3D 2026 Airport Runways, Terminal, Control Tower,
 * PAPI lights, and dynamic Weather Clouds & Rain.
 */
export function buildSatelliteWorld(
  initialAirport: AirportSpec,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): SatelliteWorldRig {
  const root = new THREE.Group();
  root.name = 'satellite-world';

  // Wide horizon ground backdrop underneath satellite tiles (deeply separated on Y to prevent Z-fighting)
  const horizonBase = new THREE.Mesh(
    new THREE.PlaneGeometry(180000, 180000),
    new THREE.MeshStandardMaterial({ color: '#394c38', roughness: 0.96, metalness: 0 }),
  );
  horizonBase.rotation.x = -Math.PI / 2;
  horizonBase.position.y = -6.0;
  horizonBase.renderOrder = 0;
  root.add(horizonBase);

  // 5x5 Free Satellite Tile Grid (proxied via /api/tiles/:z/:y/:x -> Esri World Imagery)
  const tileGroup = new THREE.Group();
  root.add(tileGroup);
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  const tileMeshes = new Map<string, { mesh: THREE.Mesh; texture: THREE.Texture }>();
  const tileGeo = new THREE.PlaneGeometry(1, 1);
  tileGeo.rotateX(-Math.PI / 2);

  let lastCenterKey = '';
  let currentZoom = 14;

  const updateSatelliteTiles = (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    aglFt: number,
  ) => {
    // Hysteresis prevents rapid zoom swapping / flicker around altitude thresholds
    if (currentZoom === 14 && aglFt > 3600) currentZoom = 12;
    else if (currentZoom === 12 && aglFt < 2600) currentZoom = 14;
    else if (currentZoom === 12 && aglFt > 10500) currentZoom = 11;
    else if (currentZoom === 11 && aglFt < 8200) currentZoom = 12;

    const zoom = currentZoom;
    const center = latLonToTile(lat, lon, zoom);
    const centerKey = `${zoom}/${center.x}/${center.y}`;
    if (centerKey === lastCenterKey) return;
    lastCenterKey = centerKey;

    const radius = isSoftwareGl ? 2 : 2; // 5x5 tile coverage around aircraft
    const neededKeys = new Set<string>();

    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const tx = center.x + dx;
        const ty = center.y + dy;
        const key = `${zoom}/${tx}/${ty}`;
        neededKeys.add(key);

        if (!tileMeshes.has(key)) {
          const bounds = tileToLatLonBounds(tx, ty, zoom);
          const nw = latLonToLocalMeters(originLat, originLon, bounds.north, bounds.west);
          const se = latLonToLocalMeters(originLat, originLon, bounds.south, bounds.east);
          const widthM = Math.max(10, Math.abs(se.x - nw.x));
          const heightM = Math.max(10, Math.abs(se.z - nw.z));

          const fallbackTex = createProceduralSatelliteTile(tx, ty);
          fallbackTex.anisotropy = maxAnisotropy;
          fallbackTex.wrapS = THREE.ClampToEdgeWrapping;
          fallbackTex.wrapT = THREE.ClampToEdgeWrapping;

          const mat = new THREE.MeshStandardMaterial({
            map: fallbackTex,
            color: 0xffffff,
            roughness: 0.92,
            metalness: 0.02,
            polygonOffset: true,
            polygonOffsetFactor: 2,
            polygonOffsetUnits: 2,
          });
          const mesh = new THREE.Mesh(tileGeo, mat);
          // Exact tile dimensions (no +1.5m overlap that caused coplanar seam Z-fighting!)
          mesh.scale.set(widthM, 1, heightM);
          mesh.position.set((nw.x + se.x) / 2, -1.2, (nw.z + se.z) / 2);
          mesh.renderOrder = 1;
          mesh.receiveShadow = true;
          tileGroup.add(mesh);

          tileMeshes.set(key, { mesh, texture: fallbackTex });

          // Stream real free Esri World Imagery 2D satellite tile through our same-origin proxy
          const tileUrl = `/api/tiles/${zoom}/${ty}/${tx}`;
          textureLoader.load(
            tileUrl,
            (satTex) => {
              const entry = tileMeshes.get(key);
              if (!entry) {
                satTex.dispose();
                return;
              }
              satTex.colorSpace = THREE.SRGBColorSpace;
              satTex.anisotropy = maxAnisotropy;
              satTex.wrapS = THREE.ClampToEdgeWrapping;
              satTex.wrapT = THREE.ClampToEdgeWrapping;
              const mMat = entry.mesh.material as THREE.MeshStandardMaterial;
              mMat.map = satTex;
              mMat.needsUpdate = true;
              entry.texture.dispose();
              entry.texture = satTex;
            },
            undefined,
            () => {
              // Offline or blocked upstream: keep procedural satellite fallback silently
            },
          );
        }
      }
    }

    // Evict out-of-range tiles to keep memory bounded
    for (const [key, entry] of tileMeshes.entries()) {
      if (!neededKeys.has(key)) {
        tileGroup.remove(entry.mesh);
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
        tileMeshes.delete(key);
      }
    }
  };

  // Airport 3D Infrastructure Group (Runways, Taxiways, Terminal, ATC Tower, PAPI)
  const airportGroup = new THREE.Group();
  root.add(airportGroup);
  const airportDisposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] } = {
    geometries: [],
    materials: [],
    textures: [],
  };

  const clearAirport = () => {
    while (airportGroup.children.length > 0) {
      airportGroup.remove(airportGroup.children[0]);
    }
    airportDisposables.geometries.forEach((g) => g.dispose());
    airportDisposables.materials.forEach((m) => m.dispose());
    airportDisposables.textures.forEach((t) => t.dispose());
    airportDisposables.geometries = [];
    airportDisposables.materials = [];
    airportDisposables.textures = [];
  };

  const rebuildAirport = (airport: AirportSpec) => {
    clearAirport();
    lastCenterKey = ''; // Force satellite tiles to re-anchor at new airport

    const apronMat = new THREE.MeshStandardMaterial({ color: '#333a45', roughness: 0.88, metalness: 0.05 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.72, metalness: 0.1 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.12, metalness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.6, metalness: 0.28 });
    const papiRed = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const papiWhite = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const edgeLightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    airportDisposables.materials.push(apronMat, concreteMat, glassMat, roofMat, papiRed, papiWhite, edgeLightMat);

    // Build all 2026 Runways for this airport
    airport.runways.forEach((rwy, idx) => {
      const rwyGroup = new THREE.Group();
      rwyGroup.position.set(rwy.offsetX, 0, rwy.offsetZ);
      rwyGroup.rotation.y = -THREE.MathUtils.degToRad(rwy.headingDeg);

      const tex = createRunwayTexture(rwy, maxAnisotropy);
      airportDisposables.textures.push(tex);

      const rwyGeo = new THREE.PlaneGeometry(rwy.widthM, rwy.lengthM);
      rwyGeo.rotateX(-Math.PI / 2);
      const rwyMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        roughness: 0.85,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      airportDisposables.geometries.push(rwyGeo);
      airportDisposables.materials.push(rwyMat);

      const rwyMesh = new THREE.Mesh(rwyGeo, rwyMat);
      rwyMesh.position.y = 0.0; // Exact y=0.00m runway datum
      rwyMesh.renderOrder = 3;
      rwyMesh.receiveShadow = true;
      rwyGroup.add(rwyMesh);

      // Parallel taxiway & connectors for primary runway
      if (idx === 0) {
        const taxiGeo = new THREE.PlaneGeometry(24, rwy.lengthM * 0.92);
        taxiGeo.rotateX(-Math.PI / 2);
        airportDisposables.geometries.push(taxiGeo);
        const taxiMesh = new THREE.Mesh(taxiGeo, apronMat);
        taxiMesh.position.set(rwy.widthM * 1.9, -0.25, 0);
        taxiMesh.renderOrder = 2;
        taxiMesh.receiveShadow = true;
        rwyGroup.add(taxiMesh);

        // Terminal Complex beside taxiway (composite multi-part landmark)
        const termGroup = new THREE.Group();
        termGroup.position.set(rwy.widthM * 4.5, 0, -rwy.lengthM * 0.08);

        const baseGeo = new THREE.BoxGeometry(85, 18, 280);
        const roofGeo = new THREE.BoxGeometry(92, 3, 290);
        const facadeGeo = new THREE.BoxGeometry(86.2, 10, 268);
        airportDisposables.geometries.push(baseGeo, roofGeo, facadeGeo);

        const termBody = new THREE.Mesh(baseGeo, concreteMat);
        termBody.position.y = 9;
        termBody.castShadow = true;
        termGroup.add(termBody);

        const termGlass = new THREE.Mesh(facadeGeo, glassMat);
        termGlass.position.y = 11;
        termGroup.add(termGlass);

        const termRoof = new THREE.Mesh(roofGeo, roofMat);
        termRoof.position.y = 19.5;
        termGroup.add(termRoof);
        rwyGroup.add(termGroup);

        // Iconic Tall ATC Control Tower Landmark (visible right ahead-right from spawn!)
        const towerGroup = new THREE.Group();
        towerGroup.position.set(rwy.widthM * 3.2, 0, rwy.lengthM * 0.18);

        const shaftGeo = new THREE.CylinderGeometry(4.5, 6.8, 52, 12);
        const cabGeo = new THREE.CylinderGeometry(11.5, 8.2, 8.5, 12);
        const capGeo = new THREE.ConeGeometry(12.2, 4.5, 12);
        const radarGeo = new THREE.SphereGeometry(2.8, 12, 10);
        airportDisposables.geometries.push(shaftGeo, cabGeo, capGeo, radarGeo);

        const shaft = new THREE.Mesh(shaftGeo, concreteMat);
        shaft.position.y = 26;
        shaft.castShadow = true;
        towerGroup.add(shaft);

        const cab = new THREE.Mesh(cabGeo, glassMat);
        cab.position.y = 55;
        towerGroup.add(cab);

        const cap = new THREE.Mesh(capGeo, roofMat);
        cap.position.y = 61.5;
        towerGroup.add(cap);

        const radome = new THREE.Mesh(radarGeo, concreteMat);
        radome.position.y = 65;
        towerGroup.add(radome);
        rwyGroup.add(towerGroup);
      }

      // PAPI Approach Lights (4-light bar on left of touchdown zone)
      const papiGeo = new THREE.BoxGeometry(1.8, 1.2, 1.8);
      airportDisposables.geometries.push(papiGeo);
      for (let p = 0; p < 4; p++) {
        const lamp = new THREE.Mesh(papiGeo, p < 2 ? papiWhite : papiRed);
        lamp.position.set(-(rwy.widthM / 2 + 12 + p * 4.5), 0.6, rwy.lengthM * 0.32);
        rwyGroup.add(lamp);
      }

      // Instanced Runway Edge Lights
      const numPairs = Math.floor(rwy.lengthM / 120);
      const lightGeo = new THREE.BoxGeometry(0.9, 0.7, 0.9);
      airportDisposables.geometries.push(lightGeo);
      const edgeInst = new THREE.InstancedMesh(lightGeo, edgeLightMat, numPairs * 2);
      const dummy = new THREE.Object3D();
      let idxLight = 0;
      for (let i = 0; i < numPairs; i++) {
        const lz = -rwy.lengthM / 2 + 60 + i * 120;
        for (const side of [-1, 1]) {
          dummy.position.set(side * (rwy.widthM / 2 + 1.8), 0.35, lz);
          dummy.updateMatrix();
          edgeInst.setMatrixAt(idxLight++, dummy.matrix);
        }
      }
      edgeInst.instanceMatrix.needsUpdate = true;
      edgeInst.computeBoundingSphere();
      rwyGroup.add(edgeInst);

      airportGroup.add(rwyGroup);
    });
  };

  // Dynamic Cumulus Cloud Layer (3-puff organic cloud clusters following aircraft horizontally)
  const cloudClusterCount = 36;
  const puffsPerCluster = 3;
  const cloudCount = cloudClusterCount * puffsPerCluster;
  const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.96,
    metalness: 0,
    transparent: true,
    opacity: 0.72,
  });
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudInst.frustumCulled = false;

  const cloudOffsets: { dx: number; dz: number; y: number; sx: number; sy: number; sz: number }[] = [];
  for (let i = 0; i < cloudClusterCount; i++) {
    const angle = (i / cloudClusterCount) * Math.PI * 2 + (i % 7) * 0.37;
    const radius = 1900 + ((i * 521) % 8500);
    const baseDx = Math.cos(angle) * radius;
    const baseDz = Math.sin(angle) * radius;
    const baseY = 920 + ((i * 197) % 1600);
    const baseS = 180 + ((i * 43) % 240);
    // Center puff + two flank puffs for natural cumulus silhouette
    cloudOffsets.push({ dx: baseDx, dz: baseDz, y: baseY + 18, sx: baseS, sy: baseS * 0.28, sz: baseS * 0.85 });
    cloudOffsets.push({
      dx: baseDx - baseS * 0.55,
      dz: baseDz + baseS * 0.2,
      y: baseY,
      sx: baseS * 0.72,
      sy: baseS * 0.22,
      sz: baseS * 0.68,
    });
    cloudOffsets.push({
      dx: baseDx + baseS * 0.52,
      dz: baseDz - baseS * 0.18,
      y: baseY - 6,
      sx: baseS * 0.68,
      sy: baseS * 0.2,
      sz: baseS * 0.65,
    });
  }
  root.add(cloudInst);

  // Weather Rain Streaks (visible only when precipMm > 0)
  const rainCount = 120;
  const rainGeo = new THREE.CylinderGeometry(0.06, 0.06, 5.5, 4);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.45,
  });
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainInst.frustumCulled = false;
  rainInst.visible = false;
  const rainOffsets = Array.from({ length: rainCount }, (_, i) => ({
    x: (((i * 73) % 100) - 50) * 1.4,
    y: ((i * 41) % 60) - 10,
    z: (((i * 97) % 100) - 50) * 1.4,
  }));
  root.add(rainInst);

  const dummy = new THREE.Object3D();

  rebuildAirport(initialAirport);

  return {
    root,
    rebuildAirport,
    update(lat, lon, originLat, originLon, aglFt, weather, dt) {
      updateSatelliteTiles(lat, lon, originLat, originLon, aglFt);

      // Anchor cloud deck around aircraft horizontal position
      const local = latLonToLocalMeters(originLat, originLon, lat, lon);
      const visibleClouds = Math.max(4, Math.round((weather.cloudCoverPct / 100) * cloudCount));
      cloudMat.color.setHex(weather.condition === 'STORM' || weather.condition === 'RAIN' ? 0x94a3b8 : 0xf8fafc);

      for (let i = 0; i < cloudCount; i++) {
        const c = cloudOffsets[i];
        if (i < visibleClouds) {
          dummy.position.set(local.x + c.dx, c.y, local.z + c.dz);
          dummy.scale.set(c.sx, c.sy, c.sz);
        } else {
          dummy.position.set(0, -5000, 0);
          dummy.scale.set(0.01, 0.01, 0.01);
        }
        dummy.updateMatrix();
        cloudInst.setMatrixAt(i, dummy.matrix);
      }
      cloudInst.instanceMatrix.needsUpdate = true;

      // Rain effect when precipitating
      const isRaining = weather.precipMm > 0.2 || weather.condition === 'RAIN' || weather.condition === 'STORM';
      rainInst.visible = isRaining;
      if (isRaining) {
        const altM = aglFt / 3.28084;
        for (let i = 0; i < rainCount; i++) {
          const r = rainOffsets[i];
          r.y -= 55 * dt;
          if (r.y < -15) r.y = 45;
          dummy.position.set(local.x + r.x, Math.max(1, altM + r.y), local.z + r.z);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          rainInst.setMatrixAt(i, dummy.matrix);
        }
        rainInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      clearAirport();
      for (const entry of tileMeshes.values()) {
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
      }
      tileMeshes.clear();
      tileGeo.dispose();
      horizonBase.geometry.dispose();
      (horizonBase.material as THREE.Material).dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
