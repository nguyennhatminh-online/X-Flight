import * as THREE from 'three';
import { AircraftSpec } from '../data/aircraft';
import { computeGroundLightProjection } from './aircraftSystems';
import { AircraftLightsState, FlightState, WeatherState } from './flightPhysics';

export interface GroundLightProjectorRig {
  root: THREE.Group;
  update: (
    state: FlightState,
    spec: AircraftSpec,
    lights: AircraftLightsState,
    weather: WeatherState,
    dayFactor: number,
    active: boolean,
  ) => void;
  dispose: () => void;
}

function createGroundPoolTexture(kind: 'landing' | 'taxi'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 512);

  if (kind === 'landing') {
    // Twin wing-root beams merging into a realistic elongated warm-white runway illumination pool
    // Center is slightly aft (y=295) tapering smoothly forward (y=30) with zero hard edges!
    const mainGrad = ctx.createRadialGradient(128, 280, 12, 128, 245, 225);
    mainGrad.addColorStop(0.0, 'rgba(255, 252, 232, 0.96)');
    mainGrad.addColorStop(0.22, 'rgba(254, 246, 205, 0.72)');
    mainGrad.addColorStop(0.5, 'rgba(253, 236, 178, 0.34)');
    mainGrad.addColorStop(0.78, 'rgba(251, 225, 148, 0.10)');
    mainGrad.addColorStop(1.0, 'rgba(251, 225, 148, 0.0)');

    ctx.save();
    ctx.translate(128, 256);
    ctx.scale(0.56, 1.0);
    ctx.translate(-128, -256);
    ctx.fillStyle = mainGrad;
    ctx.fillRect(0, 0, 256, 512);
    ctx.restore();

    // Subtle dual-beam wing-root hotspot lobes
    for (const cx of [100, 156]) {
      const lobe = ctx.createRadialGradient(cx, 305, 4, cx, 260, 130);
      lobe.addColorStop(0.0, 'rgba(255, 254, 244, 0.45)');
      lobe.addColorStop(0.45, 'rgba(254, 245, 200, 0.16)');
      lobe.addColorStop(1.0, 'rgba(254, 245, 200, 0.0)');
      ctx.save();
      ctx.translate(cx, 275);
      ctx.scale(0.48, 1.0);
      ctx.translate(-cx, -275);
      ctx.fillStyle = lobe;
      ctx.fillRect(0, 0, 256, 512);
      ctx.restore();
    }
  } else {
    // Wider, shorter cool-white LED nose-gear taxiway illumination pool
    const taxiGrad = ctx.createRadialGradient(128, 285, 10, 128, 256, 210);
    taxiGrad.addColorStop(0.0, 'rgba(240, 249, 255, 0.92)');
    taxiGrad.addColorStop(0.28, 'rgba(224, 242, 254, 0.62)');
    taxiGrad.addColorStop(0.58, 'rgba(186, 230, 253, 0.24)');
    taxiGrad.addColorStop(0.84, 'rgba(186, 230, 253, 0.06)');
    taxiGrad.addColorStop(1.0, 'rgba(186, 230, 253, 0.0)');

    ctx.save();
    ctx.translate(128, 256);
    ctx.scale(0.76, 0.95);
    ctx.translate(-128, -256);
    ctx.fillStyle = taxiGrad;
    ctx.fillRect(0, 0, 256, 512);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * World-space Ground-Only Landing & Taxi Light Projector Rig.
 * - Renders ONLY the illuminated surface footprint hugging the runway/taxiway/terrain (y = terrainY + 0.08).
 * - ZERO visible 3D light cones in mid-air.
 * - Brightness strictly decreases as illuminated ground area expands (1/A flux conservation)
 *   AND as atmospheric optical resistance (visibility, fog, rain, storm) increases (Beer-Lambert extinction).
 * - Visible seamlessly from both inside the 3D cockpit and all exterior cameras.
 */
export function createGroundLightProjectorRig(): GroundLightProjectorRig {
  const root = new THREE.Group();
  root.name = 'ground_light_pools';

  const landingTex = createGroundPoolTexture('landing');
  const taxiTex = createGroundPoolTexture('taxi');

  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);

  const landingMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    map: landingTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const taxiMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    map: taxiTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const landingPoolMesh = new THREE.Mesh(unitPlaneGeo, landingMat);
  landingPoolMesh.visible = false;
  landingPoolMesh.renderOrder = 6;
  root.add(landingPoolMesh);

  const taxiPoolMesh = new THREE.Mesh(unitPlaneGeo, taxiMat);
  taxiPoolMesh.visible = false;
  taxiPoolMesh.renderOrder = 7;
  root.add(taxiPoolMesh);

  // Single ground-hugging PointLight positioned above the active ground hit pool to cast subtle specular glow onto nearby 3D markers/buildings
  const groundBounceLight = new THREE.PointLight(0xfff7dc, 0, 95, 1.8);
  groundBounceLight.visible = false;
  root.add(groundBounceLight);

  return {
    root,
    update(state, spec, lights, weather, dayFactor, active) {
      if (!active || !state.electricalPowerOn || state.crashed || state.waterDitched) {
        landingPoolMesh.visible = false;
        taxiPoolMesh.visible = false;
        groundBounceLight.visible = false;
        groundBounceLight.intensity = 0;
        return;
      }

      const aglM = Math.max(0, state.y - state.terrainHeightM);
      const groundY = state.terrainHeightM + 0.14;
      // Forward ground-projected direction from aircraft heading (North = -Z, East = +X)
      const hdgRad = THREE.MathUtils.degToRad(state.headingDeg);
      const fwdX = Math.sin(hdgRad);
      const fwdZ = -Math.cos(hdgRad);
      const yawRotY = -hdgRad;

      const precipMm = Math.max(weather.precipMm ?? 0, weather.rainMm ?? 0);

      // 1. Landing Light Ground Footprint
      const ldgProj = computeGroundLightProjection({
        kind: 'landing',
        enabled: lights.landing,
        electricalPowerOn: state.electricalPowerOn,
        aglM,
        lampHeightAboveGearM: Math.max(1.2, spec.gearHeightM * 0.95),
        lampForwardOffsetM: spec.lengthM * 0.08,
        pitchDeg: state.pitchDeg,
        rollDeg: state.rollDeg,
        visibilityM: weather.visibilityM,
        precipMm,
        weatherCondition: weather.condition,
        dayFactor,
      });

      if (ldgProj.visible) {
        landingPoolMesh.visible = true;
        landingPoolMesh.position.set(
          state.x + fwdX * ldgProj.forwardDistM,
          groundY,
          state.z + fwdZ * ldgProj.forwardDistM,
        );
        landingPoolMesh.rotation.set(0, yawRotY, 0);
        landingPoolMesh.scale.set(ldgProj.widthM, 1, ldgProj.lengthM);
        landingMat.opacity = ldgProj.brightness;
      } else {
        landingPoolMesh.visible = false;
      }

      // 2. Nose-Gear Taxi Light Ground Footprint (active only when nose gear is deployed)
      const taxiProj = computeGroundLightProjection({
        kind: 'taxi',
        enabled: lights.taxi && state.gearDeploy > 0.45,
        electricalPowerOn: state.electricalPowerOn,
        aglM,
        lampHeightAboveGearM: Math.max(0.75, spec.gearHeightM * 0.48),
        lampForwardOffsetM: spec.lengthM * 0.36,
        pitchDeg: state.pitchDeg,
        rollDeg: state.rollDeg,
        visibilityM: weather.visibilityM,
        precipMm,
        weatherCondition: weather.condition,
        dayFactor,
      });

      if (taxiProj.visible) {
        taxiPoolMesh.visible = true;
        taxiPoolMesh.position.set(
          state.x + fwdX * taxiProj.forwardDistM,
          groundY + 0.015,
          state.z + fwdZ * taxiProj.forwardDistM,
        );
        taxiPoolMesh.rotation.set(0, yawRotY, 0);
        taxiPoolMesh.scale.set(taxiProj.widthM, 1, taxiProj.lengthM);
        taxiMat.opacity = taxiProj.brightness;
      } else {
        taxiPoolMesh.visible = false;
      }

      // 3. Synchronized Ground-Hugging Bounce PointLight (strictly matches area + atmospheric attenuation)
      const totalBounce = ldgProj.groundPointLightIntensity + taxiProj.groundPointLightIntensity;
      if (totalBounce > 0.4) {
        const useLdg = ldgProj.visible && ldgProj.brightness >= taxiProj.brightness * 0.6;
        const dist = useLdg ? Math.min(48, ldgProj.forwardDistM * 0.65) : Math.min(28, taxiProj.forwardDistM * 0.75);
        groundBounceLight.visible = true;
        groundBounceLight.position.set(
          state.x + fwdX * dist,
          groundY + 2.6,
          state.z + fwdZ * dist,
        );
        groundBounceLight.color.setHex(useLdg ? 0xfff7dc : 0xe0f2fe);
        groundBounceLight.intensity = totalBounce;
        groundBounceLight.distance = useLdg ? Math.max(55, ldgProj.lengthM * 0.9) : Math.max(35, taxiProj.lengthM * 1.1);
      } else {
        groundBounceLight.visible = false;
        groundBounceLight.intensity = 0;
      }
    },
    dispose() {
      unitPlaneGeo.dispose();
      landingMat.dispose();
      taxiMat.dispose();
      landingTex?.dispose();
      taxiTex?.dispose();
    },
  };
}
