import * as THREE from 'three';
import { AIRPORTS, AirportSpec, RunwaySpec } from '../data/airports';
import { WeatherState } from './flightPhysics';
import { haversineNm, latLonToLocalMeters, latLonToTile, tileToLatLonBounds } from './navigation';
import { SolarEnvironment } from './solarTime';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface SatelliteWorldRig {
  root: THREE.Group;
  update: (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    aglFt: number,
    weather: WeatherState,
    solar: SolarEnvironment,
    dt: number,
    priorityIcaos?: string[],
  ) => void;
  rebuildAirport: (airport: AirportSpec) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  dispose: () => void;
}

function createProceduralSatelliteTile(seedX: number, seedY: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const hash = (n: number) => {
    const x = Math.sin(n * 127.1 + seedX * 311.7 + seedY * 74.7) * 43758.5453;
    return x - Math.floor(x);
  };

  ctx.fillStyle = '#3f533b';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 28; i++) {
    const x = hash(i * 3 + 1) * 256;
    const y = hash(i * 3 + 2) * 256;
    const w = 24 + hash(i * 3 + 3) * 68;
    const h = 24 + hash(i * 3 + 4) * 68;
    const palette = ['#364a34', '#495e41', '#4f5d47', '#5d5c48', '#2f4335', '#4c5750'];
    ctx.fillStyle = palette[Math.floor(hash(i * 7 + 5) * palette.length)];
    ctx.fillRect(x, y, w, h);
  }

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

  // Paved asphalt shoulder border (outer edges) so the runway fully covers underlying imagery
  ctx.fillStyle = '#30363f';
  ctx.fillRect(0, 0, 512, 2048);

  // Main dark weathered runway asphalt surface
  ctx.fillStyle = '#22262e';
  ctx.fillRect(28, 48, 456, 1952);

  // Yellow blast-pad chevrons at both overrun ends
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 6;
  for (const baseY of [20, 2010]) {
    ctx.beginPath();
    ctx.moveTo(80, baseY);
    ctx.lineTo(256, baseY + (baseY < 100 ? 22 : -22));
    ctx.lineTo(432, baseY);
    ctx.stroke();
  }

  // Tire rubber skid marks near touchdown zones
  ctx.fillStyle = 'rgba(10, 12, 16, 0.58)';
  ctx.fillRect(156, 260, 200, 320);
  ctx.fillRect(156, 1468, 200, 320);

  // White edge lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(36, 56, 12, 1936);
  ctx.fillRect(464, 56, 12, 1936);

  // Threshold piano keys (both ends)
  const drawThreshold = (yStart: number) => {
    for (let i = 0; i < 8; i++) {
      const x = 68 + i * 48;
      if (i === 3 || i === 4) continue;
      ctx.fillRect(x, yStart, 26, 118);
    }
  };
  drawThreshold(68);
  drawThreshold(1862);

  // Painted 2026 Runway Designators
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 108px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.save();
  ctx.translate(256, 1756);
  ctx.fillText(rwy.id, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(256, 292);
  ctx.rotate(Math.PI);
  ctx.fillText(rwy.reciprocalId, 0, 0);
  ctx.restore();

  // Aiming point blocks
  ctx.fillRect(114, 438, 52, 120);
  ctx.fillRect(346, 438, 52, 120);
  ctx.fillRect(114, 1490, 52, 120);
  ctx.fillRect(346, 1490, 52, 120);

  // Centerline dashes
  for (let y = 370; y < 1670; y += 92) {
    ctx.fillRect(249, y, 14, 52);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

interface MountedAirportEntry {
  group: THREE.Group;
  airport: AirportSpec;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

/**
 * Builds the 2D Free Satellite Tile Scenery + ALL Nearby Global 2026 Airport Runways
 * (with opaque shoulder/apron masks covering scenery runways completely),
 * 3D ILS Marker Beacons (OM/MM/IM), Starfield Night Dome, Dynamic Clouds & Rain,
 * and Live Graphics Quality Settings.
 */
export function buildSatelliteWorld(
  initialAirport: AirportSpec,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): SatelliteWorldRig {
  const root = new THREE.Group();
  root.name = 'satellite-world';

  let graphicsQuality: GraphicsQuality = isSoftwareGl ? 'medium' : 'high';
  let currentOriginLat = initialAirport.lat;
  let currentOriginLon = initialAirport.lon;

  // Wide horizon ground backdrop underneath satellite tiles
  const horizonMat = new THREE.MeshStandardMaterial({ color: '#394c38', roughness: 0.96, metalness: 0 });
  const horizonBase = new THREE.Mesh(new THREE.PlaneGeometry(240000, 240000), horizonMat);
  horizonBase.rotation.x = -Math.PI / 2;
  horizonBase.position.y = -6.0;
  horizonBase.renderOrder = 0;
  root.add(horizonBase);

  // Night Starfield Dome (visible smoothly during twilight & night)
  const starCount = 900;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = ((i * 2.3999632) % (Math.PI * 2));
    const u = 0.08 + ((i * 0.6180339) % 1) * 0.92; // upper hemisphere only
    const r = 38000;
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
    starPositions[i * 3] = Math.cos(theta) * sinPhi * r;
    starPositions[i * 3 + 1] = u * r;
    starPositions[i * 3 + 2] = Math.sin(theta) * sinPhi * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xe2e8f0,
    size: 165,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  root.add(starField);

  // Free Satellite Tile Grid (proxied via /api/tiles/:z/:y/:x -> Esri World Imagery)
  const tileGroup = new THREE.Group();
  root.add(tileGroup);
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  const tileMeshes = new Map<string, { mesh: THREE.Mesh; texture: THREE.Texture }>();
  const tileGeo = new THREE.PlaneGeometry(1, 1);
  tileGeo.rotateX(-Math.PI / 2);

  let lastCenterKey = '';
  let currentZoom = 14;

  const getTileRadius = () => {
    if (isSoftwareGl) return graphicsQuality === 'low' ? 1 : 2;
    if (graphicsQuality === 'low') return 1;
    if (graphicsQuality === 'ultra') return 3;
    return 2;
  };

  const getQualityAnisotropy = () => {
    if (graphicsQuality === 'low') return 1;
    if (graphicsQuality === 'medium') return Math.min(4, maxAnisotropy);
    if (graphicsQuality === 'high') return Math.min(8, maxAnisotropy);
    return maxAnisotropy;
  };

  const updateSatelliteTiles = (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    aglFt: number,
  ) => {
    if (currentZoom === 14 && aglFt > 3600) currentZoom = 12;
    else if (currentZoom === 12 && aglFt < 2600) currentZoom = 14;
    else if (currentZoom === 12 && aglFt > 10500) currentZoom = 11;
    else if (currentZoom === 11 && aglFt < 8200) currentZoom = 12;

    const zoom = currentZoom;
    const radius = getTileRadius();
    const center = latLonToTile(lat, lon, zoom);
    const centerKey = `${zoom}/${radius}/${center.x}/${center.y}`;
    if (centerKey === lastCenterKey) return;
    lastCenterKey = centerKey;

    const neededKeys = new Set<string>();
    const aniso = getQualityAnisotropy();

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
          fallbackTex.anisotropy = aniso;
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
          mesh.scale.set(widthM, 1, heightM);
          mesh.position.set((nw.x + se.x) / 2, -1.2, (nw.z + se.z) / 2);
          mesh.renderOrder = 1;
          mesh.receiveShadow = true;
          tileGroup.add(mesh);

          tileMeshes.set(key, { mesh, texture: fallbackTex });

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
              satTex.anisotropy = getQualityAnisotropy();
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
              // Keep procedural fallback cleanly
            },
          );
        }
      }
    }

    for (const [key, entry] of tileMeshes.entries()) {
      if (!neededKeys.has(key)) {
        tileGroup.remove(entry.mesh);
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
        tileMeshes.delete(key);
      }
    }
  };

  // Multi-Airport 3D Infrastructure Manager (ALL nearby + flight-plan airports mounted simultaneously!)
  const airportsRoot = new THREE.Group();
  root.add(airportsRoot);
  const mountedAirports = new Map<string, MountedAirportEntry>();

  // Shared night-reactive emissive materials for airport lighting
  const sharedEdgeLightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const sharedCenterLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sharedThreshGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const sharedThreshRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const sharedPapiRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const sharedPapiWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const sharedGlassMat = new THREE.MeshStandardMaterial({
    color: '#0284c7',
    roughness: 0.14,
    metalness: 0.65,
    emissive: new THREE.Color('#0c4a6e'),
    emissiveIntensity: 0.15,
  });
  const sharedOmMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 }); // Outer Marker Blue
  const sharedMmMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b }); // Middle Marker Amber
  const sharedImMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc }); // Inner Marker White

  const buildSingleAirport = (airport: AirportSpec, originLat: number, originLon: number): MountedAirportEntry => {
    const group = new THREE.Group();
    group.name = `airport-${airport.icao}`;
    const localPos = latLonToLocalMeters(originLat, originLon, airport.lat, airport.lon);
    group.position.set(localPos.x, 0, localPos.z);

    const disposables = {
      geometries: [] as THREE.BufferGeometry[],
      materials: [] as THREE.Material[],
      textures: [] as THREE.Texture[],
    };

    // Graded opaque tarmac & shoulder skirt material to completely cover underlying satellite runways
    const vergeMaskMat = new THREE.MeshStandardMaterial({
      color: '#2c333c',
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#343b46',
      roughness: 0.88,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.72, metalness: 0.1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.6, metalness: 0.28 });
    disposables.materials.push(vergeMaskMat, apronMat, concreteMat, roofMat);

    // Build EVERY 2026 runway of this airport with full opaque cover over scenery!
    airport.runways.forEach((rwy, idx) => {
      const rwyGroup = new THREE.Group();
      rwyGroup.position.set(rwy.offsetX, 0, rwy.offsetZ);
      rwyGroup.rotation.y = -THREE.MathUtils.degToRad(rwy.headingDeg);

      // 1. Wide Opaque Runway Shoulder / Overrun Cover Mask (completely covers scenery runway underneath!)
      const coverWidth = rwy.widthM + 54;
      const coverLength = rwy.lengthM + 340;
      const coverGeo = new THREE.PlaneGeometry(coverWidth, coverLength);
      coverGeo.rotateX(-Math.PI / 2);
      disposables.geometries.push(coverGeo);
      const coverMesh = new THREE.Mesh(coverGeo, vergeMaskMat);
      coverMesh.position.y = -0.18;
      coverMesh.renderOrder = 2;
      coverMesh.receiveShadow = true;
      rwyGroup.add(coverMesh);

      // 2. Crisp Painted 2026 Runway Surface (slightly wider + blast pads to cleanly seal edges)
      const tex = createRunwayTexture(rwy, getQualityAnisotropy());
      disposables.textures.push(tex);
      const rwyGeo = new THREE.PlaneGeometry(rwy.widthM + 12, rwy.lengthM + 110);
      rwyGeo.rotateX(-Math.PI / 2);
      const rwyMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        roughness: 0.84,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      disposables.geometries.push(rwyGeo);
      disposables.materials.push(rwyMat);

      const rwyMesh = new THREE.Mesh(rwyGeo, rwyMat);
      rwyMesh.position.y = 0.0; // Exact y=0.00m datum
      rwyMesh.renderOrder = 3;
      rwyMesh.receiveShadow = true;
      rwyGroup.add(rwyMesh);

      // 3. Parallel Taxiway + High-Speed Exit Connectors for EVERY runway
      const taxiSide = idx % 2 === 0 ? 1 : -1;
      const taxiOffsetX = taxiSide * (rwy.widthM * 1.6 + 32);
      const taxiGeo = new THREE.PlaneGeometry(26, rwy.lengthM * 0.94);
      taxiGeo.rotateX(-Math.PI / 2);
      disposables.geometries.push(taxiGeo);
      const taxiMesh = new THREE.Mesh(taxiGeo, apronMat);
      taxiMesh.position.set(taxiOffsetX, -0.14, 0);
      taxiMesh.renderOrder = 2;
      taxiMesh.receiveShadow = true;
      rwyGroup.add(taxiMesh);

      // Taxiway cross-connectors
      const connGeo = new THREE.PlaneGeometry(Math.abs(taxiOffsetX), 20);
      connGeo.rotateX(-Math.PI / 2);
      disposables.geometries.push(connGeo);
      for (const frac of [-0.42, -0.15, 0.15, 0.42]) {
        const conn = new THREE.Mesh(connGeo, apronMat);
        conn.position.set(taxiOffsetX * 0.5, -0.14, rwy.lengthM * frac);
        conn.renderOrder = 2;
        rwyGroup.add(conn);
      }

      // 4. Terminal Complex & Tall ATC Tower beside primary runway
      if (idx === 0) {
        const termGroup = new THREE.Group();
        termGroup.position.set(rwy.widthM * 4.5 + 30, 0, -rwy.lengthM * 0.08);

        const baseGeo = new THREE.BoxGeometry(85, 18, 280);
        const roofGeo = new THREE.BoxGeometry(92, 3, 290);
        const facadeGeo = new THREE.BoxGeometry(86.4, 10, 268);
        disposables.geometries.push(baseGeo, roofGeo, facadeGeo);

        const termBody = new THREE.Mesh(baseGeo, concreteMat);
        termBody.position.y = 9;
        termBody.castShadow = true;
        termGroup.add(termBody);

        const termGlass = new THREE.Mesh(facadeGeo, sharedGlassMat);
        termGlass.position.y = 11;
        termGroup.add(termGlass);

        const termRoof = new THREE.Mesh(roofGeo, roofMat);
        termRoof.position.y = 19.5;
        termGroup.add(termRoof);
        rwyGroup.add(termGroup);

        // Tall ATC Control Tower
        const towerGroup = new THREE.Group();
        towerGroup.position.set(rwy.widthM * 3.2 + 24, 0, rwy.lengthM * 0.18);

        const shaftGeo = new THREE.CylinderGeometry(4.5, 6.8, 52, 12);
        const cabGeo = new THREE.CylinderGeometry(11.5, 8.2, 8.5, 12);
        const capGeo = new THREE.ConeGeometry(12.2, 4.5, 12);
        const radarGeo = new THREE.SphereGeometry(2.8, 12, 10);
        disposables.geometries.push(shaftGeo, cabGeo, capGeo, radarGeo);

        const shaft = new THREE.Mesh(shaftGeo, concreteMat);
        shaft.position.y = 26;
        shaft.castShadow = true;
        towerGroup.add(shaft);

        const cab = new THREE.Mesh(cabGeo, sharedGlassMat);
        cab.position.y = 55;
        towerGroup.add(cab);

        const cap = new THREE.Mesh(capGeo, roofMat);
        cap.position.y = 61.5;
        towerGroup.add(cap);

        const radome = new THREE.Mesh(radarGeo, concreteMat);
        radome.position.y = 65;
        towerGroup.add(radome);
        rwyGroup.add(towerGroup);

        // 5. 3D ILS Marker Beacons along extended approach centerline (OM 4.0 NM, MM 0.6 NM, IM 0.18 NM)
        const beaconHutGeo = new THREE.BoxGeometry(5, 3.2, 5);
        const beaconBeamGeo = new THREE.CylinderGeometry(1.1, 2.2, 14, 8);
        disposables.geometries.push(beaconHutGeo, beaconBeamGeo);
        const thresholdZ = rwy.lengthM * 0.42;
        const markerSpecs: { nm: number; mat: THREE.Material }[] = [
          { nm: 0.18, mat: sharedImMat }, // Inner Marker
          { nm: 0.6, mat: sharedMmMat }, // Middle Marker
          { nm: 4.0, mat: sharedOmMat }, // Outer Marker
        ];
        for (const m of markerSpecs) {
          const zPos = thresholdZ + m.nm * 1852;
          const hut = new THREE.Mesh(beaconHutGeo, concreteMat);
          hut.position.set(0, 1.6, zPos);
          rwyGroup.add(hut);

          const lamp = new THREE.Mesh(beaconBeamGeo, m.mat);
          lamp.position.set(0, 10.2, zPos);
          rwyGroup.add(lamp);
        }
      }

      // 6. PAPI Approach Lights (both ends so approaches from either direction see PAPI!)
      const papiGeo = new THREE.BoxGeometry(2.2, 1.4, 2.2);
      disposables.geometries.push(papiGeo);
      for (let p = 0; p < 4; p++) {
        const lamp = new THREE.Mesh(papiGeo, p < 2 ? sharedPapiWhiteMat : sharedPapiRedMat);
        lamp.position.set(-(rwy.widthM / 2 + 14 + p * 4.8), 0.7, rwy.lengthM * 0.34);
        rwyGroup.add(lamp);
      }

      // 7. Instanced Runway Edge Lights, Centerline Lights, and Threshold Green/Red Bars
      const numPairs = Math.floor(rwy.lengthM / 110);
      const lightGeo = new THREE.BoxGeometry(1.15, 0.85, 1.15);
      disposables.geometries.push(lightGeo);
      const edgeInst = new THREE.InstancedMesh(lightGeo, sharedEdgeLightMat, numPairs * 2);
      const centerInst = new THREE.InstancedMesh(lightGeo, sharedCenterLightMat, numPairs);
      const dummy = new THREE.Object3D();
      let idxLight = 0;
      for (let i = 0; i < numPairs; i++) {
        const lz = -rwy.lengthM / 2 + 55 + i * 110;
        for (const side of [-1, 1]) {
          dummy.position.set(side * (rwy.widthM / 2 + 4.5), 0.45, lz);
          dummy.updateMatrix();
          edgeInst.setMatrixAt(idxLight++, dummy.matrix);
        }
        dummy.position.set(0, 0.2, lz);
        dummy.updateMatrix();
        centerInst.setMatrixAt(i, dummy.matrix);
      }
      edgeInst.instanceMatrix.needsUpdate = true;
      edgeInst.computeBoundingSphere();
      centerInst.instanceMatrix.needsUpdate = true;
      centerInst.computeBoundingSphere();
      rwyGroup.add(edgeInst);
      rwyGroup.add(centerInst);

      // Threshold green lights (approach end) + red end lights (departure end)
      const threshBarGeo = new THREE.BoxGeometry(rwy.widthM * 0.9, 0.75, 1.6);
      disposables.geometries.push(threshBarGeo);
      const greenBar = new THREE.Mesh(threshBarGeo, sharedThreshGreenMat);
      greenBar.position.set(0, 0.4, rwy.lengthM * 0.5);
      rwyGroup.add(greenBar);

      const redBar = new THREE.Mesh(threshBarGeo, sharedThreshRedMat);
      redBar.position.set(0, 0.4, -rwy.lengthM * 0.5);
      rwyGroup.add(redBar);

      group.add(rwyGroup);
    });

    return { group, airport, disposables };
  };

  const unmountAllAirports = () => {
    for (const entry of mountedAirports.values()) {
      airportsRoot.remove(entry.group);
      entry.disposables.geometries.forEach((g) => g.dispose());
      entry.disposables.materials.forEach((m) => m.dispose());
      entry.disposables.textures.forEach((t) => t.dispose());
    }
    mountedAirports.clear();
  };

  const syncNearbyAirports = (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    priorityIcaos: string[] = [],
  ) => {
    // Re-anchor all mounted airports if origin changed
    if (Math.abs(originLat - currentOriginLat) > 0.0001 || Math.abs(originLon - currentOriginLon) > 0.0001) {
      currentOriginLat = originLat;
      currentOriginLon = originLon;
      unmountAllAirports();
    }

    const wanted = new Set<string>(priorityIcaos);
    for (const ap of AIRPORTS) {
      const distNm = haversineNm(lat, lon, ap.lat, ap.lon);
      if (distNm < 90) {
        wanted.add(ap.icao);
      }
    }

    // Mount any newly wanted airports
    for (const icao of wanted) {
      if (!mountedAirports.has(icao)) {
        const ap = AIRPORTS.find((a) => a.icao === icao);
        if (ap) {
          const entry = buildSingleAirport(ap, originLat, originLon);
          airportsRoot.add(entry.group);
          mountedAirports.set(icao, entry);
        }
      }
    }

    // Unmount faraway airports (> 130 NM and not in priority list)
    for (const [icao, entry] of mountedAirports.entries()) {
      if (!wanted.has(icao)) {
        const distNm = haversineNm(lat, lon, entry.airport.lat, entry.airport.lon);
        if (distNm > 130) {
          airportsRoot.remove(entry.group);
          entry.disposables.geometries.forEach((g) => g.dispose());
          entry.disposables.materials.forEach((m) => m.dispose());
          entry.disposables.textures.forEach((t) => t.dispose());
          mountedAirports.delete(icao);
        }
      }
    }
  };

  const rebuildAirport = (airport: AirportSpec) => {
    currentOriginLat = airport.lat;
    currentOriginLon = airport.lon;
    unmountAllAirports();
    lastCenterKey = '';
    syncNearbyAirports(airport.lat, airport.lon, airport.lat, airport.lon, [airport.icao]);
  };

  // Dynamic Cumulus Cloud Layer
  const cloudClusterCount = 42;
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
    const radius = 1900 + ((i * 521) % 9000);
    const baseDx = Math.cos(angle) * radius;
    const baseDz = Math.sin(angle) * radius;
    const baseY = 920 + ((i * 197) % 1600);
    const baseS = 180 + ((i * 43) % 240);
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

  // Weather Rain Streaks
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
  const dayHorizonCol = new THREE.Color('#394c38');
  const nightHorizonCol = new THREE.Color('#090f1a');
  const dayCloudCol = new THREE.Color('#f8fafc');
  const stormCloudCol = new THREE.Color('#94a3b8');
  const duskCloudCol = new THREE.Color('#f59e0b');
  const nightCloudCol = new THREE.Color('#1e293b');
  const _tmpCol = new THREE.Color();

  rebuildAirport(initialAirport);

  let airportSyncAccumSec = 0;

  return {
    root,
    rebuildAirport,
    setGraphicsQuality(quality: GraphicsQuality) {
      graphicsQuality = quality;
      lastCenterKey = ''; // Trigger tile grid radius / anisotropy refresh
    },
    update(lat, lon, originLat, originLon, aglFt, weather, solar, dt, priorityIcaos = []) {
      updateSatelliteTiles(lat, lon, originLat, originLon, aglFt);

      // Periodically sync all nearby global airports (every ~1.5s)
      airportSyncAccumSec += dt;
      if (airportSyncAccumSec > 1.5 || mountedAirports.size === 0) {
        airportSyncAccumSec = 0;
        syncNearbyAirports(lat, lon, originLat, originLon, priorityIcaos);
      }

      const local = latLonToLocalMeters(originLat, originLon, lat, lon);

      // Day/Night Horizon, Starfield, & Airport Night Lights
      horizonMat.color.copy(nightHorizonCol).lerp(dayHorizonCol, solar.dayFactor);
      starField.position.set(local.x, 0, local.z);
      starMat.opacity = Math.max(0, (0.35 - solar.dayFactor) / 0.35) * 0.92;
      starField.visible = starMat.opacity > 0.02;

      // Brighten terminal/tower window glow and runway lights at dusk/night
      sharedGlassMat.emissiveIntensity = solar.lightsOn ? 1.15 : 0.12;
      sharedEdgeLightMat.color.setHex(solar.lightsOn ? 0xfef08a : 0xd9c97a);
      sharedCenterLightMat.color.setHex(solar.lightsOn ? 0xffffff : 0x94a3b8);

      // Cloud density scaled by Graphics Quality preset
      const qualityCloudScale =
        graphicsQuality === 'low'
          ? 0.35
          : graphicsQuality === 'medium'
            ? 0.65
            : graphicsQuality === 'high'
              ? 1.0
              : 1.0;
      const visibleClouds = Math.max(
        4,
        Math.round((weather.cloudCoverPct / 100) * cloudCount * qualityCloudScale),
      );

      _tmpCol.copy(weather.condition === 'STORM' || weather.condition === 'RAIN' ? stormCloudCol : dayCloudCol);
      if (solar.twilightFactor > 0.15) {
        _tmpCol.lerp(duskCloudCol, solar.twilightFactor * 0.45);
      }
      _tmpCol.lerp(nightCloudCol, 1 - solar.dayFactor);
      cloudMat.color.copy(_tmpCol);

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

      // Rain streaks
      const isRaining = weather.precipMm > 0.2 || weather.condition === 'RAIN' || weather.condition === 'STORM';
      rainInst.visible = isRaining && graphicsQuality !== 'low';
      if (rainInst.visible) {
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
      unmountAllAirports();
      for (const entry of tileMeshes.values()) {
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
      }
      tileMeshes.clear();
      tileGeo.dispose();
      horizonBase.geometry.dispose();
      horizonMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      sharedEdgeLightMat.dispose();
      sharedCenterLightMat.dispose();
      sharedThreshGreenMat.dispose();
      sharedThreshRedMat.dispose();
      sharedPapiRedMat.dispose();
      sharedPapiWhiteMat.dispose();
      sharedGlassMat.dispose();
      sharedOmMat.dispose();
      sharedMmMat.dispose();
      sharedImMat.dispose();
    },
  };
}
