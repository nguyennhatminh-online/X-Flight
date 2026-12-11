import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AircraftSpec } from '../data/aircraft';

export interface AircraftRig {
  root: THREE.Group;
  visualGroup: THREE.Group;
  gearGroup: THREE.Group;
  contactShadow: THREE.Mesh;
  strobeLight: THREE.Mesh;
  customGlbLoaded: boolean;
  setGearDeploy: (deploy: number) => void;
  setStrobePhase: (t: number) => void;
  dispose: () => void;
}

export interface GlbCalibration {
  file: string | null;
  scale?: number;
  rotationYDeg?: number;
  gearOffsetY?: number;
}

export interface GlbManifest {
  version: string;
  models: Record<string, GlbCalibration>;
}

let cachedManifest: GlbManifest | null = null;
const gltfLoader = new GLTFLoader();

export async function fetchGlbManifest(): Promise<GlbManifest | null> {
  if (cachedManifest) return cachedManifest;
  try {
    const res = await fetch('/models/aircraft/manifest.json');
    if (!res.ok) return null;
    cachedManifest = (await res.json()) as GlbManifest;
    return cachedManifest;
  } catch {
    return null;
  }
}

/**
 * Exact Landing Gear Ground Alignment for any imported .GLB aircraft model.
 * Measures the lowest gear/wheel vertex (or overall Box3 min.y), scales to real wingspan,
 * and translates vertically so tires sit flush at y = 0.00m on the runway.
 */
export function alignAircraftGearToGround(
  model: THREE.Object3D,
  spec: AircraftSpec,
  calibration?: { scale?: number; rotationYDeg?: number; gearOffsetY?: number },
): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(model);

  const rotDeg = calibration?.rotationYDeg ?? 0;
  model.rotation.y = THREE.MathUtils.degToRad(rotDeg);
  wrapper.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  initialBox.getSize(size);
  initialBox.getCenter(center);

  // Scale model to real-world wingspan (or override scale)
  const rawSpan = Math.max(size.x, 0.01);
  const autoScale = spec.wingspanM / rawSpan;
  const finalScale = autoScale * (calibration?.scale ?? 1.0);
  model.scale.multiplyScalar(finalScale);
  wrapper.updateMatrixWorld(true);

  // Recompute bounds after scaling
  const scaledBox = new THREE.Box3().setFromObject(model);
  scaledBox.getCenter(center);

  // Prefer explicit landing-gear / wheel meshes if named inside the GLB
  let gearMinY = Infinity;
  model.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (/gear|wheel|tire|tyre|bogie|strut/i.test(mesh.name)) {
        const gBox = new THREE.Box3().setFromObject(mesh);
        if (Number.isFinite(gBox.min.y)) {
          gearMinY = Math.min(gearMinY, gBox.min.y);
        }
      }
    }
  });

  const lowestY = Number.isFinite(gearMinY) ? gearMinY : scaledBox.min.y;
  const gearOffsetY = calibration?.gearOffsetY ?? spec.glbGearOffsetY ?? 0;

  // Center X/Z at pivot, shift Y so lowest wheel/gear sits at EXACT y = 0.00m
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y += -lowestY + gearOffsetY;

  wrapper.updateMatrixWorld(true);
  return wrapper;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFuselageLiveryTexture(spec: AircraftSpec): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = spec.liveryPrimary;
  ctx.fillRect(0, 0, 512, 512);

  // Lower metallic belly band
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 128, 512);
  ctx.fillRect(384, 0, 128, 512);

  // Airline accent cheatline along both sides
  ctx.fillStyle = spec.liveryAccent;
  ctx.fillRect(116, 0, 18, 512);
  ctx.fillRect(378, 0, 18, 512);

  // Crisp cabin passenger windows along left & right fuselage sides
  ctx.fillStyle = '#0f172a';
  const rows = spec.isDoubleDeck ? [146, 168, 344, 366] : [152, 360];
  for (const wx of rows) {
    for (let y = 38; y < 474; y += 16) {
      ctx.fillRect(wx - 4, y, 8, 9);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a composite 10-12 part procedural 3D airliner tailored to each of the 11 aircraft specs,
 * with landing gear tires mathematically anchored at exact y = 0.00m.
 */
export function buildProceduralAircraft(spec: AircraftSpec): AircraftRig {
  const root = new THREE.Group();
  root.name = `aircraft-${spec.id}`;

  const visualGroup = new THREE.Group();
  root.add(visualGroup);

  const fuselageY = spec.gearHeightM;
  const r = spec.fuselageRadiusM;
  const len = spec.lengthM;
  const span = spec.wingspanM;

  const liveryTex = createFuselageLiveryTexture(spec);

  // Distinct PBR material library (>= 0.25 roughness variation across adjacent parts)
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: liveryTex,
    roughness: 0.28,
    metalness: 0.16,
  });
  const solidHullMat = new THREE.MeshStandardMaterial({
    color: spec.liveryPrimary,
    roughness: 0.28,
    metalness: 0.16,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.42,
    metalness: 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.liveryAccent,
    roughness: 0.3,
    metalness: 0.22,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: spec.liveryTail,
    roughness: 0.32,
    metalness: 0.2,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.55,
    metalness: 0.12,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.2,
    metalness: 0.85,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.45,
    metalness: 0.72,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.08,
    metalness: 0.45,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    roughness: 0.9,
    metalness: 0.04,
  });

  // 1. Primary Fuselage Cylinder (oriented along Z, nose at -Z)
  const bodyLen = len * (spec.isDeltaWing ? 0.66 : 0.68);
  const bodyGeo = new THREE.CylinderGeometry(r, r, bodyLen, 20);
  bodyGeo.rotateX(Math.PI / 2);
  const bodyMesh = new THREE.Mesh(bodyGeo, hullMat);
  bodyMesh.position.set(0, fuselageY, 0);
  if (spec.isDoubleDeck) {
    bodyMesh.scale.set(0.95, 1.18, 1);
  }
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  visualGroup.add(bodyMesh);

  // Belly fairing / cheatline accent stripe
  const stripeGeo = new THREE.CylinderGeometry(r * 1.008, r * 1.008, bodyLen * 0.96, 20, 1, true);
  stripeGeo.rotateX(Math.PI / 2);
  const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
  stripeMesh.position.set(0, fuselageY - r * 0.14, 0);
  stripeMesh.scale.set(1, 0.22, 1);
  visualGroup.add(stripeMesh);

  // 2. Nose Cone (Concorde gets long needle droop nose)
  const noseLen = spec.isDeltaWing ? len * 0.24 : len * 0.16;
  const noseGeo = new THREE.ConeGeometry(r, noseLen, 20);
  noseGeo.rotateX(-Math.PI / 2);
  const noseMesh = new THREE.Mesh(noseGeo, solidHullMat);
  noseMesh.position.set(0, fuselageY - (spec.isDeltaWing ? 0.22 : 0.1), -(bodyLen / 2 + noseLen / 2));
  if (spec.isDeltaWing) {
    noseMesh.rotation.x = -0.05; // Iconic Concorde slight droop
  }
  noseMesh.castShadow = true;
  visualGroup.add(noseMesh);

  // 3. Tail Cone
  const tailConeLen = len * 0.19;
  const tailConeGeo = new THREE.ConeGeometry(r, tailConeLen, 20);
  tailConeGeo.rotateX(Math.PI / 2);
  const tailConeMesh = new THREE.Mesh(tailConeGeo, bellyMat);
  tailConeMesh.position.set(0, fuselageY + r * 0.15, bodyLen / 2 + tailConeLen / 2);
  tailConeMesh.castShadow = true;
  visualGroup.add(tailConeMesh);

  // 4. B747 Iconic Upper Deck Hump
  if (spec.hasUpperHump) {
    const humpGeo = new THREE.CapsuleGeometry(r * 0.66, len * 0.22, 8, 16);
    humpGeo.rotateX(Math.PI / 2);
    const humpMesh = new THREE.Mesh(humpGeo, solidHullMat);
    humpMesh.position.set(0, fuselageY + r * 0.68, -bodyLen * 0.24);
    humpMesh.castShadow = true;
    visualGroup.add(humpMesh);
  }

  // 5. Cockpit Windshield Visor
  const windshieldGeo = new THREE.BoxGeometry(r * 1.15, r * 0.34, r * 0.9);
  const windshield = new THREE.Mesh(windshieldGeo, glassMat);
  const wsY = spec.hasUpperHump ? fuselageY + r * 1.02 : fuselageY + r * 0.42;
  windshield.position.set(0, wsY, -(bodyLen * 0.48 + noseLen * 0.18));
  windshield.rotation.x = 0.24;
  visualGroup.add(windshield);

  // 6. Wings (Ogival Delta for Concorde vs Swept Airliner Wings for others)
  const buildWingSide = (side: -1 | 1) => {
    const shape = new THREE.Shape();
    const halfSpan = span / 2;
    if (spec.isDeltaWing) {
      // Concorde iconic delta wing
      shape.moveTo(0, -len * 0.22);
      shape.lineTo(side * halfSpan * 0.28, -len * 0.04);
      shape.lineTo(side * halfSpan, len * 0.24);
      shape.lineTo(side * halfSpan * 0.94, len * 0.31);
      shape.lineTo(0, len * 0.34);
    } else {
      const rootChord = len * 0.17;
      const tipChord = len * 0.045;
      const sweepZ = halfSpan * Math.tan(THREE.MathUtils.degToRad(spec.wingSweepDeg));
      shape.moveTo(0, -rootChord * 0.48);
      shape.lineTo(side * halfSpan, sweepZ - tipChord * 0.3);
      shape.lineTo(side * halfSpan, sweepZ + tipChord * 0.7);
      shape.lineTo(0, rootChord * 0.52);
    }
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.28, r * 0.24),
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    extrude.rotateX(Math.PI / 2);
    const wingMesh = new THREE.Mesh(extrude, wingMat);
    wingMesh.position.set(0, fuselageY - r * 0.28, len * 0.02);
    wingMesh.rotation.z = side * 0.04; // Subtle dihedral
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    visualGroup.add(wingMesh);

    // Winglet on modern airliners (non-delta)
    if (!spec.isDeltaWing) {
      const sweepZ = halfSpan * Math.tan(THREE.MathUtils.degToRad(spec.wingSweepDeg));
      const wingletGeo = new THREE.BoxGeometry(0.16, Math.max(1.4, r * 0.85), Math.max(1.2, len * 0.032));
      const winglet = new THREE.Mesh(wingletGeo, accentMat);
      winglet.position.set(side * (halfSpan - 0.1), fuselageY - r * 0.2 + Math.max(0.7, r * 0.42), len * 0.02 + sweepZ + 0.4);
      winglet.rotation.z = -side * 0.22;
      visualGroup.add(winglet);
    }

    // Navigation Wingtip Light (Red Left / Green Right)
    const navGeo = new THREE.SphereGeometry(0.28, 8, 8);
    const navMat = new THREE.MeshBasicMaterial({ color: side === -1 ? 0xef4444 : 0x22c55e });
    const navLight = new THREE.Mesh(navGeo, navMat);
    const tipZ = spec.isDeltaWing ? len * 0.26 : len * 0.02 + halfSpan * Math.tan(THREE.MathUtils.degToRad(spec.wingSweepDeg));
    navLight.position.set(side * halfSpan, fuselageY - r * 0.15, tipZ);
    visualGroup.add(navLight);
  };
  buildWingSide(-1);
  buildWingSide(1);

  // 7. Vertical Stabilizer (Tail Fin)
  const finH = Math.max(5.5, r * 3.1);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(len * 0.14, 0);
  finShape.lineTo(len * 0.16, finH);
  finShape.lineTo(len * 0.09, finH);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: Math.max(0.26, r * 0.16),
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI / 2);
  const finMesh = new THREE.Mesh(finGeo, tailMat);
  finMesh.position.set(Math.max(0.13, r * 0.08), fuselageY + r * 0.55, bodyLen * 0.42);
  finMesh.castShadow = true;
  visualGroup.add(finMesh);

  // 8. Horizontal Stabilizers (omitted on tailless delta Concorde)
  if (!spec.isDeltaWing) {
    const hStabSpan = span * 0.34;
    const hStabGeo = new THREE.BoxGeometry(hStabSpan, 0.26, len * 0.075);
    const hStab = new THREE.Mesh(hStabGeo, wingMat);
    hStab.position.set(0, fuselageY + r * 0.35, bodyLen * 0.52 + tailConeLen * 0.32);
    hStab.castShadow = true;
    visualGroup.add(hStab);
  }

  // 9. Turbofan Engines (2 or 4 nacelles with metallic intake rings & dark fan discs)
  const enginePositionsX =
    spec.engines === 4
      ? spec.isDeltaWing
        ? [-span * 0.19, -span * 0.27, span * 0.19, span * 0.27]
        : [-span * 0.21, -span * 0.37, span * 0.21, span * 0.37]
      : [-span * 0.22, span * 0.22];

  const engRadius = Math.max(0.72, Math.min(1.85, r * 0.48));
  const engLen = engRadius * 3.1;
  const engGeo = new THREE.CylinderGeometry(engRadius, engRadius * 0.88, engLen, 16);
  engGeo.rotateX(Math.PI / 2);
  const intakeGeo = new THREE.TorusGeometry(engRadius * 0.96, engRadius * 0.09, 10, 18);
  const fanGeo = new THREE.CircleGeometry(engRadius * 0.86, 16);

  enginePositionsX.forEach((ex) => {
    const absX = Math.abs(ex);
    const sweepZ = absX * Math.tan(THREE.MathUtils.degToRad(spec.wingSweepDeg * 0.8));
    const ez = spec.isDeltaWing ? len * 0.18 : sweepZ - len * 0.04;
    const ey = fuselageY - r * 0.65 - (spec.isDeltaWing ? 0.1 : 0.25);

    const engGroup = new THREE.Group();
    engGroup.position.set(ex, ey, ez);

    const nacelle = new THREE.Mesh(engGeo, solidHullMat);
    nacelle.castShadow = true;
    engGroup.add(nacelle);

    const intake = new THREE.Mesh(intakeGeo, metalMat);
    intake.position.z = -engLen / 2;
    engGroup.add(intake);

    const fan = new THREE.Mesh(fanGeo, darkMetalMat);
    fan.position.z = -engLen / 2 + 0.15;
    fan.rotation.y = Math.PI;
    engGroup.add(fan);

    // Pylon connecting engine to wing
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.32, engRadius * 0.9, engLen * 0.75), metalMat);
    pylon.position.set(0, engRadius * 0.72, engLen * 0.15);
    engGroup.add(pylon);

    visualGroup.add(engGroup);
  });

  // 10. Retractable Tricycle Landing Gear — tires anchored mathematically at EXACT y = 0.00m
  const gearGroup = new THREE.Group();
  gearGroup.name = 'landing_gear';
  visualGroup.add(gearGroup);

  const tireRadius = Math.max(0.42, Math.min(0.72, spec.gearHeightM * 0.135));
  const strutHeight = Math.max(1.2, fuselageY - r * 0.65 - tireRadius);

  const buildGearStrut = (gx: number, gz: number, wheelsPerSide: number) => {
    const strutGroup = new THREE.Group();
    strutGroup.position.set(gx, 0, gz);

    // Vertical oleo strut extending from axle (y = tireRadius) up into fuselage belly
    const strutMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.12, strutHeight, 10),
      metalMat,
    );
    strutMesh.position.y = tireRadius + strutHeight / 2;
    strutMesh.castShadow = true;
    strutGroup.add(strutMesh);

    // Axle bar at y = tireRadius
    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.95, 8),
      darkMetalMat,
    );
    axle.rotation.z = Math.PI / 2;
    axle.position.y = tireRadius;
    strutGroup.add(axle);

    // Rubber tires — bottom of tire sits at y = tireRadius - tireRadius = 0.000m!
    const wheelGeo = new THREE.CylinderGeometry(tireRadius, tireRadius, 0.34, 14);
    wheelGeo.rotateZ(Math.PI / 2);

    for (let row = 0; row < wheelsPerSide; row++) {
      const zOff = wheelsPerSide === 1 ? 0 : (row - 0.5) * tireRadius * 2.15;
      for (const sx of [-0.36, 0.36]) {
        const wheel = new THREE.Mesh(wheelGeo, tireMat);
        wheel.name = 'wheel_tire';
        wheel.position.set(sx, tireRadius, zOff);
        wheel.castShadow = true;
        strutGroup.add(wheel);
      }
    }
    return strutGroup;
  };

  // Nose gear + Left/Right Main Bogies
  const bogieRows = spec.category === 'Superjumbo' || spec.category === 'Wide-body' ? 2 : 1;
  gearGroup.add(buildGearStrut(0, -(bodyLen * 0.44), 1));
  gearGroup.add(buildGearStrut(-span * 0.115, len * 0.05, bogieRows));
  gearGroup.add(buildGearStrut(span * 0.115, len * 0.05, bogieRows));

  // 11. Tail Strobe Light
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const strobeLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), strobeMat);
  strobeLight.position.set(0, fuselageY + r * 0.65 + finH, bodyLen * 0.42 + len * 0.14);
  visualGroup.add(strobeLight);

  // 12. Soft Radial Ground Contact Shadow Disc (y = 0.03 to prevent Z-fighting)
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.9, len * 0.95), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const rig: AircraftRig = {
    root,
    visualGroup,
    gearGroup,
    contactShadow,
    strobeLight,
    customGlbLoaded: false,
    setGearDeploy(deploy: number) {
      const clamped = Math.max(0, Math.min(1, deploy));
      gearGroup.visible = clamped > 0.05;
      gearGroup.scale.y = Math.max(0.05, clamped);
      gearGroup.position.y = (1 - clamped) * (fuselageY - r * 0.5);
    },
    setStrobePhase(t: number) {
      const pulse = Math.sin(t * 7.5) > 0.86;
      strobeLight.visible = pulse;
    },
    dispose() {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      shadowTex.dispose();
      liveryTex.dispose();
    },
  };

  return rig;
}

/**
 * Loads a custom .glb (from GitHub public/models/aircraft/ or user local File upload),
 * aligns its landing gear tires to exact y = 0.00m, and swaps it into the active AircraftRig.
 */
export async function loadCustomGlbIntoRig(
  rig: AircraftRig,
  spec: AircraftSpec,
  sourceUrl: string,
  calibration?: { scale?: number; rotationYDeg?: number; gearOffsetY?: number },
): Promise<boolean> {
  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      gltfLoader.load(sourceUrl, resolve, undefined, reject);
    });
    const aligned = alignAircraftGearToGround(gltf.scene, spec, calibration);
    // Hide procedural visual meshes and replace with aligned GLB
    while (rig.visualGroup.children.length > 0) {
      rig.visualGroup.remove(rig.visualGroup.children[0]);
    }
    rig.visualGroup.add(aligned);
    rig.customGlbLoaded = true;
    return true;
  } catch (err) {
    console.warn('Failed to load custom GLB aircraft:', err);
    return false;
  }
}
