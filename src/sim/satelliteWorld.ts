import * as THREE from 'three';
import {
  AirportSpec,
  getAllKnownAirports,
  RunwaySpec,
  RunwaySurface,
  TerminalShape,
  TwinTowerTheme,
} from '../data/airports';
import { DestructibleObjectDef } from './destructibleWorld';
import {
  buildSingleIconicLandmark,
  getNearbyUniqueLandmarks,
  landmarkLatLonToLocal,
} from './iconicLandmarks';
import { WeatherState } from './flightPhysics';
import { evaluatePapiLights, MARKER_BEACON_DIST_NM } from './ilsAndMarkers';
import { haversineNm, latLonToLocalMeters, latLonToTile, tileToLatLonBounds } from './navigation';
import { buildOceanMarineZone, OceanMarineRig } from './oceanAndMarine';
import { SolarEnvironment } from './solarTime';
import { getElevationVertexTint, sampleLocalTerrainY } from './terrainElevation';
import { planLodSatelliteTiles } from './tileGridConfig';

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
  setGpuCartState: (connected: boolean, x: number, z: number, headingDeg: number) => void;
  getDestructibles: () => DestructibleObjectDef[];
  dispose: () => void;
}

interface GroundVehicleUnit {
  group: THREE.Group;
  roadAxis: 'z' | 'x';
  baseX: number;
  baseZ: number;
  rangeM: number;
  pos: number;
  speedMs: number;
  rwyHeadingRad: number;
  rwyOriginX: number;
  rwyOriginZ: number;
  destructible: DestructibleObjectDef;
}

interface PapiArrayUnit {
  /** Aiming point in world coordinates relative to origin airport */
  aimWorldX: number;
  aimWorldZ: number;
  /** Unit forward vector along landing runway heading (+sin, -cos) */
  fwdX: number;
  fwdZ: number;
  /** 4 lamp lens meshes ordered outermost (#0) -> innermost (#3); left & optional right side share the same 4 index slots */
  lampGroups: [THREE.Mesh[], THREE.Mesh[], THREE.Mesh[], THREE.Mesh[]];
}

interface AlsRabbitUnit {
  strobeMesh: THREE.Mesh;
  startZ: number;
  endZ: number;
}

interface MountedAirportEntry {
  group: THREE.Group;
  airport: AirportSpec;
  oceanRig: OceanMarineRig | null;
  vehicles: GroundVehicleUnit[];
  papiArrays: PapiArrayUnit[];
  alsRabbits: AlsRabbitUnit[];
  destructibles: DestructibleObjectDef[];
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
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

function drawRunwayConcreteSlabs(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = '#9aa2aa';
  ctx.fillRect(x0, y0, w, h);

  // Subtle Portland cement slab tonal variations + expansion joint seams
  const cols = 6;
  const slabW = w / cols;
  const slabH = 44;
  for (let row = 0; row * slabH < h; row++) {
    const sy = y0 + row * slabH;
    const sh = Math.min(slabH, y0 + h - sy);
    for (let col = 0; col < cols; col++) {
      const shade = 148 + (((row * 17 + col * 31) % 15) - 7);
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 9})`;
      ctx.fillRect(x0 + col * slabW, sy, slabW, sh);
    }
  }
  ctx.strokeStyle = 'rgba(55, 62, 72, 0.42)';
  ctx.lineWidth = 1.5;
  for (let col = 1; col < cols; col++) {
    ctx.beginPath();
    ctx.moveTo(x0 + col * slabW, y0);
    ctx.lineTo(x0 + col * slabW, y0 + h);
    ctx.stroke();
  }
  for (let sy = y0 + slabH; sy < y0 + h; sy += slabH) {
    ctx.beginPath();
    ctx.moveTo(x0, sy);
    ctx.lineTo(x0 + w, sy);
    ctx.stroke();
  }
}

function drawRunwayAsphaltPavement(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = '#23272f';
  ctx.fillRect(x0, y0, w, h);
  // Longitudinal asphalt paving strips & subtle grooved aggregate texture
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x0 + (w / 8) * i, y0, w / 8, h);
  }
  ctx.strokeStyle = 'rgba(15, 18, 24, 0.35)';
  ctx.lineWidth = 1;
  for (let sy = y0; sy < y0 + h; sy += 24) {
    ctx.beginPath();
    ctx.moveTo(x0, sy);
    ctx.lineTo(x0 + w, sy);
    ctx.stroke();
  }
}

function createRunwayTexture(rwy: RunwaySpec, maxAnisotropy: number): THREE.CanvasTexture {
  const isUltraLong = rwy.lengthM >= 4500 || rwy.surface === 'LAKEBED';
  const W = 512;
  const H = isUltraLong ? 4096 : 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const surface: RunwaySurface = rwy.surface || 'ASPHALT';
  const pxPerMeterY = H / Math.max(600, rwy.lengthM);
  const pxPerMeterX = W / Math.max(18, rwy.widthM);
  // Aspect correction factor so numbers & blocks never look vertically stretched on 11.9 km dry lakebeds!
  const aspectYOverX = Math.max(0.25, Math.min(2.5, pxPerMeterY / pxPerMeterX));

  if (surface === 'LAKEBED') {
    // Authentic Mojave / Rogers & Groom Dry Lakebed alkali clay surface + black tar painted runway borders & numbers!
    ctx.fillStyle = '#c8b493';
    ctx.fillRect(0, 0, W, H);
    // Natural alkali clay dry-lakebed mottling & dust drift streaks
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 200, 168, 0.28)' : 'rgba(168, 144, 110, 0.22)';
      ctx.fillRect((W / 16) * i, 0, W / 16, H);
    }
    for (let i = 0; i < 420; i++) {
      const gx = (i * 89) % W;
      const gy = (i * 293) % H;
      const gw = 16 + (i % 44);
      const gh = 14 + ((i * 7) % 52);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(235, 222, 198, 0.22)' : 'rgba(145, 122, 92, 0.16)';
      ctx.fillRect(gx, gy, gw, gh);
    }
    // Crisp black oil-tar painted perimeter edges (signature of Edwards AFB & Area 51 dry lake runways!)
    ctx.fillStyle = '#1b1d20';
    ctx.fillRect(14, 18, 12, H - 36);
    ctx.fillRect(W - 26, 18, 12, H - 36);
    // Bold black threshold end-bars
    ctx.fillRect(14, 18, W - 28, 14);
    ctx.fillRect(14, H - 32, W - 28, 14);

    // Centerline black dashed stripe + 1,000-ft / 500m black distance-remaining cross-ticks
    const dashStep = Math.max(44, Math.round(90 * pxPerMeterY));
    const dashLen = Math.max(24, Math.round(50 * pxPerMeterY));
    for (let y = Math.round(H * 0.06); y < Math.round(H * 0.94); y += dashStep) {
      ctx.fillStyle = '#1b1d20';
      ctx.fillRect(W / 2 - 7, y, 14, dashLen);
    }
    // Distance remaining cross-bars every 1,000 meters on ultra-long lakebeds
    const kmStepPx = Math.round(1000 * pxPerMeterY);
    if (kmStepPx > 60) {
      for (let y = kmStepPx; y < H - kmStepPx * 0.6; y += kmStepPx) {
        ctx.fillStyle = 'rgba(27, 29, 32, 0.78)';
        ctx.fillRect(36, y - 4, 54, 8);
        ctx.fillRect(W - 90, y - 4, 54, 8);
      }
    }
    // Subtle dark rubber touchdown streaks near both ends
    ctx.fillStyle = 'rgba(42, 36, 30, 0.24)';
    ctx.fillRect(W * 0.34, H * 0.07, W * 0.32, H * 0.09);
    ctx.fillRect(W * 0.34, H * 0.84, W * 0.32, H * 0.09);
  } else if (surface === 'GRASS') {
    ctx.fillStyle = '#36562e';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#3f6336' : '#35542d';
      ctx.fillRect(28 + i * 57, 48, 57, H - 96);
    }
    ctx.fillStyle = 'rgba(110, 95, 62, 0.25)';
    ctx.fillRect(195, 120, 32, H - 240);
    ctx.fillRect(285, 120, 32, H - 240);
  } else if (surface === 'GRAVEL') {
    ctx.fillStyle = '#6c665b';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#857e70';
    ctx.fillRect(28, 48, 456, H - 96);
    for (let i = 0; i < 360; i++) {
      const gx = 32 + ((i * 73) % 448);
      const gy = 54 + ((i * 197) % (H - 108));
      ctx.fillStyle = i % 2 === 0 ? 'rgba(225,218,204,0.22)' : 'rgba(62,58,50,0.26)';
      ctx.fillRect(gx, gy, 5, 5);
    }
  } else if (surface === 'WATER') {
    ctx.fillStyle = '#0f3f60';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#15547d';
    ctx.fillRect(28, 48, 456, H - 96);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 3;
    for (let y = 80; y < H - 68; y += 64) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(472, y + 8);
      ctx.stroke();
    }
  } else if (surface === 'CONCRETE') {
    ctx.fillStyle = '#6c747e';
    ctx.fillRect(0, 0, W, H);
    drawRunwayConcreteSlabs(ctx, 20, 36, W - 40, H - 72);
  } else if (surface === 'ASPHALT_CONCRETE') {
    ctx.fillStyle = '#333942';
    ctx.fillRect(0, 0, W, H);
    drawRunwayAsphaltPavement(ctx, 20, 36, W - 40, H - 72);
    const padH = Math.round(H * 0.19);
    drawRunwayConcreteSlabs(ctx, 20, 36, W - 40, padH);
    drawRunwayConcreteSlabs(ctx, 20, H - 36 - padH, W - 40, padH);
  } else {
    ctx.fillStyle = '#30363f';
    ctx.fillRect(0, 0, W, H);
    drawRunwayAsphaltPavement(ctx, 20, 36, W - 40, H - 72);
  }

  const isPaved = surface === 'ASPHALT' || surface === 'CONCRETE' || surface === 'ASPHALT_CONCRETE';
  if (isPaved) {
    // Blast pad yellow chevrons
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 6;
    for (const baseY of [16, H - 34]) {
      ctx.beginPath();
      ctx.moveTo(76, baseY);
      ctx.lineTo(256, baseY + (baseY < 100 ? 18 : -18));
      ctx.lineTo(436, baseY);
      ctx.stroke();
    }
    // Tire rubber touchdown deposits
    ctx.fillStyle = surface === 'CONCRETE' ? 'rgba(20, 24, 30, 0.44)' : 'rgba(10, 12, 16, 0.56)';
    const tdH = Math.round(H * 0.14);
    ctx.fillRect(154, Math.round(H * 0.12), 204, tdH);
    ctx.fillRect(154, H - Math.round(H * 0.12) - tdH, 204, tdH);
  }

  const needsOutline = surface === 'CONCRETE' || surface === 'GRAVEL';
  const fillMarkedRect = (x: number, y: number, w: number, h: number, lightZone = needsOutline) => {
    if (lightZone) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    }
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y, w, h);
  };

  if (surface === 'WATER') {
    ctx.fillStyle = '#facc15';
    for (let y = 100; y < H - 88; y += 140) {
      ctx.fillRect(36, y, 16, 22);
      ctx.fillRect(460, y, 16, 22);
    }
  } else if (surface === 'GRASS') {
    ctx.fillStyle = '#f8fafc';
    for (let y = 70; y < H - 68; y += 120) {
      ctx.fillRect(36, y, 12, 34);
      ctx.fillRect(464, y, 12, 34);
    }
    ctx.fillRect(60, 68, 392, 14);
    ctx.fillRect(60, H - 82, 392, 14);
  } else if (surface !== 'LAKEBED') {
    // Side stripe edge lines
    fillMarkedRect(32, 44, 10, H - 88, needsOutline);
    fillMarkedRect(470, 44, 10, H - 88, needsOutline);

    // Threshold piano keys (proportioned to real ~45m key length)
    const endIsConcrete = surface === 'CONCRETE' || surface === 'ASPHALT_CONCRETE';
    const keyH = Math.max(46, Math.min(130, Math.round(45 * pxPerMeterY)));
    for (let i = 0; i < 8; i++) {
      const x = 68 + i * 48;
      if (i === 3 || i === 4) continue;
      fillMarkedRect(x, 54, 24, keyH, endIsConcrete);
      fillMarkedRect(x, H - 54 - keyH, 24, keyH, endIsConcrete);
    }

    // Aiming point blocks (~300m from threshold)
    const aimOffset = Math.max(keyH + 170, Math.min(Math.round(H * 0.21), Math.round(300 * pxPerMeterY)));
    const aimH = Math.max(54, Math.min(140, Math.round(55 * pxPerMeterY)));
    fillMarkedRect(108, aimOffset, 64, aimH, endIsConcrete);
    fillMarkedRect(340, aimOffset, 64, aimH, endIsConcrete);
    fillMarkedRect(108, H - aimOffset - aimH, 64, aimH, endIsConcrete);
    fillMarkedRect(340, H - aimOffset - aimH, 64, aimH, endIsConcrete);

    // Centerline dashes
    const dashStep = Math.max(56, Math.min(110, Math.round(62 * pxPerMeterY)));
    const dashLen = Math.max(28, Math.round(dashStep * 0.54));
    const startDash = keyH + 150;
    for (let y = startDash; y < H - startDash; y += dashStep) {
      const dashOnConcrete =
        surface === 'CONCRETE' || (surface === 'ASPHALT_CONCRETE' && (y < H * 0.21 || y > H * 0.79));
      fillMarkedRect(249, y, 14, dashLen, dashOnConcrete);
    }
  }

  // Runway designator numbers — crisp, legible, and aspect-corrected for standard AND ultra-long runways!
  const designatorOffset = surface === 'LAKEBED' ? Math.round(H * 0.045) : Math.max(150, Math.min(280, Math.round(135 * pxPerMeterY)));
  const outlineDesignator = surface === 'CONCRETE' || surface === 'ASPHALT_CONCRETE' || surface === 'GRAVEL';

  const drawDesignator = (text: string, y: number, flip: boolean) => {
    ctx.save();
    ctx.translate(W / 2, y);
    if (flip) ctx.rotate(Math.PI);
    // Compensate vertical UV stretch so runway numerals always look authentically proportioned!
    const yScale = Math.max(0.42, Math.min(1.35, 0.85 / Math.max(0.35, aspectYOverX)));
    ctx.scale(1, yScale);
    ctx.font = surface === 'LAKEBED' ? 'bold 138px monospace' : 'bold 104px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (surface === 'LAKEBED') {
      // Bold black tar painted numbers with light alkali contrast halo (signature of Edwards / Area 51!)
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(242, 232, 210, 0.65)';
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = '#181a1d';
      ctx.fillText(text, 0, 0);
    } else {
      if (outlineDesignator) {
        ctx.lineWidth = 10;
        ctx.strokeStyle = '#111827';
        ctx.strokeText(text, 0, 0);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(text, 0, 0);
    }
    ctx.restore();
  };

  drawDesignator(rwy.id, H - designatorOffset, false);
  drawDesignator(rwy.reciprocalId, designatorOffset, true);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#272d36';
  ctx.fillRect(0, 0, 128, 512);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(6, 0, 4, 512);
  ctx.fillRect(118, 0, 4, 512);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(62, 0, 4, 512);
  ctx.fillStyle = '#f8fafc';
  for (let y = 12; y < 512; y += 44) {
    ctx.fillRect(34, y, 3, 20);
    ctx.fillRect(91, y, 3, 20);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 22);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createTowerFacadeTextures(
  theme: TwinTowerTheme,
  maxAnisotropy: number,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const emC = document.createElement('canvas');
  emC.width = 256;
  emC.height = 512;
  const emCtx = emC.getContext('2d')!;
  emCtx.fillStyle = '#000000';
  emCtx.fillRect(0, 0, 256, 512);

  // Authentic architectural Twin Tower facade palettes (no garish daytime yellow stripes!)
  const palette =
    theme === 'wtc-silver'
      ? {
          base: '#cfd7e2',
          columnLight: '#e6ecf3',
          columnMid: '#c4cedb',
          glass: '#475c74',
          spandrel: '#b6c2d1',
          glow: '#fde68a',
          colStep: 8,
          colWidth: 4,
        }
      : theme === 'gold-spire'
        ? {
            base: '#c7b897',
            columnLight: '#e5d9bd',
            columnMid: '#b5a37e',
            glass: '#486077',
            spandrel: '#a99773',
            glow: '#fef08a',
            colStep: 10,
            colWidth: 4,
          }
        : theme === 'emerald-glass'
          ? {
              base: '#9bb3b8',
              columnLight: '#dce6e8',
              columnMid: '#9eb5ba',
              glass: '#2d6370',
              spandrel: '#88a1a6',
              glow: '#e0f2fe',
              colStep: 12,
              colWidth: 3,
            }
          : {
              base: '#b8c5d6',
              columnLight: '#dce5f0',
              columnMid: '#a7b6c9',
              glass: '#3b5d82',
              spandrel: '#96a8be',
              glow: '#fef3c7',
              colStep: 10,
              colWidth: 4,
            };

  // Base metallic aluminum/steel facade
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, 256, 512);

  // Narrow vertical recessed windows & closely-spaced brushed silver-aluminum exterior columns
  for (let x = 0; x < 256; x += palette.colStep) {
    ctx.fillStyle = palette.columnLight;
    ctx.fillRect(x, 0, Math.max(2, palette.colWidth - 1), 512);
    ctx.fillStyle = palette.columnMid;
    ctx.fillRect(x + Math.max(2, palette.colWidth - 1), 0, 1, 512);
    ctx.fillStyle = palette.glass;
    ctx.fillRect(x + palette.colWidth, 0, palette.colStep - palette.colWidth, 512);
  }

  // Horizontal floor spandrel bands + realistic warm office window lights in emissiveMap (only visible at night!)
  for (let y = 0; y < 512; y += 16) {
    ctx.fillStyle = palette.spandrel;
    ctx.fillRect(0, y, 256, 4);
    for (let x = 0; x < 256; x += palette.colStep) {
      const litHash = (x * 13 + y * 29) % 19;
      if (litHash < 5) {
        emCtx.fillStyle = litHash === 0 ? '#bae6fd' : palette.glow;
        emCtx.fillRect(x + palette.colWidth, y + 5, palette.colStep - palette.colWidth, 9);
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 2);
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(3, 2);
  emissiveMap.anisotropy = maxAnisotropy;

  return { map, emissiveMap };
}

/** Transform a local point inside a rotated runway group into world-space (x, z) */
function localRwyToWorld(
  apX: number,
  apZ: number,
  rwyOffsetX: number,
  rwyOffsetZ: number,
  headingRad: number,
  lx: number,
  lz: number,
): { x: number; z: number } {
  // rwyGroup.rotation.y = -headingRad
  const cos = Math.cos(-headingRad);
  const sin = Math.sin(-headingRad);
  const rx = lx * cos + lz * sin;
  const rz = -lx * sin + lz * cos;
  return {
    x: apX + rwyOffsetX + rx,
    z: apZ + rwyOffsetZ + rz,
  };
}

/**
 * Builds the Global 3D World:
 * - Free 2D Esri Satellite Imagery Tiles
 * - ALL Nearby Global Airports simultaneously with full opaque runway cover
 * - 5 Distinct Shaped Airport Terminals + Jetbridges + Roads + Moving Vehicles
 * - Destructible Twin Skyscrapers, ATC Towers, Terminals, Marker Beacons, & Runway Lights
 * - Animated Coastal Ocean Waves, Marine Life (Whales/Dolphins/Mantas), & Ships
 */
export function buildSatelliteWorld(
  initialAirport: AirportSpec,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): SatelliteWorldRig {
  const root = new THREE.Group();
  root.name = 'satellite-world';

  let graphicsQuality: GraphicsQuality = 'high';
  let currentOriginLat = initialAirport.lat;
  let currentOriginLon = initialAirport.lon;
  let elapsedTimeSec = 0;

  // Horizon Ground Disc (240km radius for 100×100 Ultra tile grid)
  const horizonGeo = new THREE.CircleGeometry(240000, 48);
  horizonGeo.rotateX(-Math.PI / 2);
  const horizonMat = new THREE.MeshStandardMaterial({
    color: '#394c38',
    roughness: 0.96,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  });
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.position.y = -6.0;
  horizonMesh.renderOrder = 0;
  root.add(horizonMesh);

  // Night Starfield Dome
  const starCount = 460;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const u = 0.08 + ((i * 7919) % 1000) / 1080;
    const theta = ((i * 104729) % 3600) * (Math.PI / 1800);
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 38000;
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

  // Google Earth Engine / Global Satellite 3D Displaced Topographic Terrain Grid
  const tileGroup = new THREE.Group();
  root.add(tileGroup);
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  const tileMeshes = new Map<string, { mesh: THREE.Mesh; texture: THREE.Texture; geometry: THREE.BufferGeometry }>();
  let currentOriginAirport: AirportSpec = initialAirport;

  let lastCenterKey = '';
  let currentZoom = 14;

  // Throttled progressive SharpMap satellite tile download queue (closest tiles load first; evicted keys skipped)
  interface PendingTileFetch {
    key: string;
    z: number;
    x: number;
    y: number;
    aniso: number;
  }
  const tileFetchQueue: PendingTileFetch[] = [];
  const queuedTileKeys = new Set<string>();
  let activeTileFetches = 0;
  const MAX_CONCURRENT_TILE_FETCHES = isSoftwareGl ? 4 : 6;

  const pumpTileFetchQueue = () => {
    while (activeTileFetches < MAX_CONCURRENT_TILE_FETCHES && tileFetchQueue.length > 0) {
      const next = tileFetchQueue.shift()!;
      queuedTileKeys.delete(next.key);
      if (!tileMeshes.has(next.key)) continue;

      activeTileFetches++;
      textureLoader.load(
        `/api/tiles/${next.z}/${next.y}/${next.x}`,
        (satTex) => {
          activeTileFetches = Math.max(0, activeTileFetches - 1);
          const entry = tileMeshes.get(next.key);
          if (!entry) {
            satTex.dispose();
            pumpTileFetchQueue();
            return;
          }
          satTex.colorSpace = THREE.SRGBColorSpace;
          satTex.anisotropy = next.aniso;
          satTex.wrapS = THREE.ClampToEdgeWrapping;
          satTex.wrapT = THREE.ClampToEdgeWrapping;
          const prevTex = entry.texture;
          entry.texture = satTex;
          (entry.mesh.material as THREE.MeshStandardMaterial).map = satTex;
          (entry.mesh.material as THREE.MeshStandardMaterial).needsUpdate = true;
          prevTex.dispose();
          pumpTileFetchQueue();
        },
        undefined,
        () => {
          activeTileFetches = Math.max(0, activeTileFetches - 1);
          pumpTileFetchQueue();
        },
      );
    }
  };

  const getQualityAnisotropy = () => {
    if (graphicsQuality === 'low') return 1;
    if (graphicsQuality === 'medium') return Math.min(4, maxAnisotropy);
    if (graphicsQuality === 'high') return Math.min(8, maxAnisotropy);
    return maxAnisotropy;
  };

  const buildDisplacedTerrainTileGeometry = (
    centerX: number,
    centerZ: number,
    widthM: number,
    heightM: number,
    segments: number,
  ): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(widthM, heightM, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const allAirports = getAllKnownAirports();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const worldX = centerX + vx;
      const worldZ = centerZ + vz;
      const elevM = sampleLocalTerrainY(currentOriginAirport, worldX, worldZ, allAirports);
      pos.setY(i, elevM);
      const [r, g, b] = getElevationVertexTint(elevM);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    pos.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  };

  const updateSatelliteTiles = (
    lat: number,
    lon: number,
    originLat: number,
    originLon: number,
    aglFt: number,
  ) => {
    if (currentZoom === 14 && aglFt > 4200) currentZoom = 12;
    else if (currentZoom === 12 && aglFt < 3000) currentZoom = 14;
    else if (currentZoom === 12 && aglFt > 13500) currentZoom = 11;
    else if (currentZoom === 11 && aglFt < 10500) currentZoom = 12;

    const zoom = currentZoom;
    const center = latLonToTile(lat, lon, zoom);
    const centerKey = `${graphicsQuality}/${zoom}/${center.x}/${center.y}`;
    if (centerKey === lastCenterKey) return;
    lastCenterKey = centerKey;

    // Nested zero-gap quadtree covering Low 30×30, Medium 40×40, High 60×60, Ultra 100×100 base tiles!
    const plannedTiles = planLodSatelliteTiles(center.x, center.y, zoom, graphicsQuality, isSoftwareGl);
    const neededKeys = new Set<string>();
    const aniso = getQualityAnisotropy();

    for (const tile of plannedTiles) {
      neededKeys.add(tile.key);

      if (!tileMeshes.has(tile.key)) {
        const levelOffset = Math.max(0, zoom - tile.zoom);
        const bounds = tileToLatLonBounds(tile.tx, tile.ty, tile.zoom);
        const nw = latLonToLocalMeters(originLat, originLon, bounds.north, bounds.west);
        const se = latLonToLocalMeters(originLat, originLon, bounds.south, bounds.east);
        const widthM = Math.max(10, Math.abs(se.x - nw.x));
        const heightM = Math.max(10, Math.abs(se.z - nw.z));
        const cx = (nw.x + se.x) / 2;
        const cz = (nw.z + se.z) / 2;

        const fallbackTex = createProceduralSatelliteTile(tile.tx, tile.ty);
        fallbackTex.anisotropy = aniso;
        fallbackTex.wrapS = THREE.ClampToEdgeWrapping;
        fallbackTex.wrapT = THREE.ClampToEdgeWrapping;

        const mat = new THREE.MeshStandardMaterial({
          map: fallbackTex,
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.9,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetFactor: 2 + levelOffset,
          polygonOffsetUnits: 2 + levelOffset,
        });

        const tileGeom = buildDisplacedTerrainTileGeometry(cx, cz, widthM, heightM, tile.terrainSegments);
        const mesh = new THREE.Mesh(tileGeom, mat);
        // Tiny negative Y step per coarser ring prevents any Z-fighting seam at LOD boundaries
        mesh.position.set(cx, -1.2 - levelOffset * 0.12, cz);
        mesh.renderOrder = 1;
        mesh.receiveShadow = levelOffset === 0;
        tileGroup.add(mesh);

        tileMeshes.set(tile.key, { mesh, texture: fallbackTex, geometry: tileGeom });

        if (!queuedTileKeys.has(tile.key)) {
          queuedTileKeys.add(tile.key);
          tileFetchQueue.push({ key: tile.key, z: tile.zoom, x: tile.tx, y: tile.ty, aniso });
        }
      }
    }

    for (const [key, entry] of tileMeshes.entries()) {
      if (!neededKeys.has(key)) {
        tileGroup.remove(entry.mesh);
        entry.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
        tileMeshes.delete(key);
      }
    }

    pumpTileFetchQueue();
  };

  // Multi-Airport 3D Infrastructure Manager
  const airportsRoot = new THREE.Group();
  root.add(airportsRoot);
  const mountedAirports = new Map<string, MountedAirportEntry>();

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
  const sharedOmMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const sharedMmMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const sharedImMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const sharedTaxiBlueLightMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const sharedRoadTex = createRoadTexture(maxAnisotropy);

  // ICAO Asphalt Taxiway Texture with Crisp Yellow Centerline & Double Yellow Edge Markings
  const createTaxiwayTexture = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#333a44';
    ctx.fillRect(0, 0, 256, 512);
    // Subtle asphalt aggregate grain
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < 512; y += 8) {
      ctx.fillRect(0, y, 256, 2);
    }
    // Double yellow edge stripes
    ctx.fillStyle = '#facc15';
    ctx.fillRect(14, 0, 5, 512);
    ctx.fillRect(23, 0, 5, 512);
    ctx.fillRect(228, 0, 5, 512);
    ctx.fillRect(237, 0, 5, 512);
    // High-visibility black-edged yellow taxiway centerline
    ctx.fillStyle = '#111827';
    ctx.fillRect(120, 0, 16, 512);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(123, 0, 10, 512);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 24);
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  // ICAO Runway Hold-Short Pattern A Marking (2 Solid + 2 Dashed Yellow Bars on Black)
  const createHoldShortTexture = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 20, 256, 14);
    ctx.fillRect(0, 46, 256, 14);
    for (let x = 8; x < 256; x += 48) {
      ctx.fillRect(x, 72, 28, 14);
      ctx.fillRect(x, 98, 28, 14);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  // Painted Apron Gate Stand Pad Texture (Yellow Lead-In Line, Nosewheel Stop Bar, Red Clearance Box & Gate Number)
  const createGateStandTexture = (gateLabel: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#38404b';
    ctx.fillRect(0, 0, 256, 256);

    // Red aircraft safety clearance envelope
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(18, 24, 220, 208);
    ctx.setLineDash([]);

    // Bright yellow taxi lead-in line from apron spine into stand
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(12, 128);
    ctx.lineTo(205, 128);
    ctx.stroke();

    // Nosewheel stop bars (B737 / A320 / B777 / A380)
    ctx.fillStyle = '#facc15';
    ctx.fillRect(162, 102, 8, 52);
    ctx.fillRect(198, 94, 10, 68);

    // Yellow Gate Number Box on apron pavement
    ctx.fillStyle = '#facc15';
    ctx.fillRect(28, 42, 74, 46);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gateLabel, 65, 66);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  // Illuminated Gate Sign Board mounted above each Terminal Jetbridge
  const createGateSignTexture = (gateLabel: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 68px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gateLabel, 128, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  const sharedTaxiwayTex = createTaxiwayTexture();
  const sharedHoldShortTex = createHoldShortTexture();
  const sharedGateLabels = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'] as const;
  const sharedGatePadTextures = sharedGateLabels.map((lbl) => createGateStandTexture(lbl));
  const sharedGateSignTextures = sharedGateLabels.map((lbl) => createGateSignTexture(lbl));
  const sharedGatePadMaterials = sharedGatePadTextures.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.84,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
  );
  const sharedGateSignMaterials = sharedGateSignTextures.map(
    (tex) =>
      new THREE.MeshBasicMaterial({
        map: tex,
      }),
  );
  const sharedTaxiwayMat = new THREE.MeshStandardMaterial({
    map: sharedTaxiwayTex,
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const sharedHoldShortMat = new THREE.MeshStandardMaterial({
    map: sharedHoldShortTex,
    roughness: 0.84,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const sharedYellowLineMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const sharedTowerMaterials = new Map<TwinTowerTheme, THREE.MeshStandardMaterial>();
  const sharedTowerTextures: THREE.CanvasTexture[] = [];
  const getTowerFacadeMaterial = (theme: TwinTowerTheme): THREE.MeshStandardMaterial => {
    const existing = sharedTowerMaterials.get(theme);
    if (existing) return existing;
    const { map, emissiveMap } = createTowerFacadeTextures(theme, maxAnisotropy);
    sharedTowerTextures.push(map, emissiveMap);
    const mat = new THREE.MeshStandardMaterial({
      map,
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.42,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap,
      emissiveIntensity: 0.0,
    });
    sharedTowerMaterials.set(theme, mat);
    return mat;
  };

  const buildShapedTerminal = (
    shape: TerminalShape,
    concreteMat: THREE.Material,
    roofMat: THREE.Material,
    geometries: THREE.BufferGeometry[],
  ): { group: THREE.Group; radiusM: number; heightM: number } => {
    const tg = new THREE.Group();

    const addBlock = (w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0) => {
      const bGeo = new THREE.BoxGeometry(w, h, d);
      const gGeo = new THREE.BoxGeometry(w + 1.4, h * 0.52, d - 8);
      const rGeo = new THREE.BoxGeometry(w + 5, 2.8, d + 6);
      geometries.push(bGeo, gGeo, rGeo);

      const sub = new THREE.Group();
      sub.position.set(x, 0, z);
      sub.rotation.y = rotY;

      const body = new THREE.Mesh(bGeo, concreteMat);
      body.position.y = y;
      body.castShadow = true;
      sub.add(body);

      const glass = new THREE.Mesh(gGeo, sharedGlassMat);
      glass.position.y = y + h * 0.12;
      sub.add(glass);

      const roof = new THREE.Mesh(rGeo, roofMat);
      roof.position.y = y + h / 2 + 1.4;
      sub.add(roof);
      tg.add(sub);
    };

    const addJetbridge = (x: number, z: number, rotY = 0) => {
      const jbGeo = new THREE.BoxGeometry(28, 4.2, 5.2);
      geometries.push(jbGeo);
      const jb = new THREE.Mesh(jbGeo, concreteMat);
      jb.position.set(x, 6.5, z);
      jb.rotation.y = rotY;
      tg.add(jb);
    };

    if (shape === 'curved-wing') {
      // Sweeping curved terminal concourse (Noi Bai T2 / Haneda / Kansai / Incheon / CDG)
      addBlock(62, 22, 120, 0, 11, 0, 0);
      addBlock(48, 17, 130, 28, 8.5, -110, -0.32);
      addBlock(48, 17, 130, 28, 8.5, 110, 0.32);
      for (const z of [-135, -75, -20, 20, 75, 135]) addJetbridge(-42, z);
      return { group: tg, radiusM: 120, heightM: 25 };
    }

    if (shape === 'x-concourse') {
      // Iconic X-shaped international hub (Suvarnabhumi / Heathrow / Changi / Hong Kong / O'Hare / Doha)
      addBlock(72, 24, 150, 0, 12, 0, 0);
      addBlock(38, 18, 160, -45, 9, -95, 0.55);
      addBlock(38, 18, 160, -45, 9, 95, -0.55);
      addBlock(38, 18, 160, 45, 9, -95, -0.55);
      addBlock(38, 18, 160, 45, 9, 95, 0.55);
      for (const z of [-110, -55, 0, 55, 110]) addJetbridge(-52, z);
      return { group: tg, radiusM: 145, heightM: 28 };
    }

    if (shape === 'satellite-horseshoe') {
      // U-shaped Horseshoe + midfield satellite (LAX / SFO / JFK / Narita / Miami)
      addBlock(60, 20, 210, 40, 10, 0, 0);
      addBlock(110, 16, 46, -15, 8, -105, 0);
      addBlock(110, 16, 46, -15, 8, 105, 0);
      addBlock(44, 18, 120, -68, 9, 0, 0);
      for (const z of [-50, 0, 50]) addJetbridge(-96, z);
      return { group: tg, radiusM: 130, heightM: 24 };
    }

    if (shape === 'twin-finger') {
      // Parallel Twin Concourse Fingers (Tan Son Nhat T1+T3 / Frankfurt / Atlanta / Sydney / Shanghai)
      addBlock(55, 20, 260, 45, 10, 0, 0);
      addBlock(42, 16, 220, -35, 8, 0, 0);
      addBlock(85, 12, 34, 5, 6, 0, 0);
      for (const z of [-95, -45, 45, 95]) addJetbridge(-66, z);
      return { group: tg, radiusM: 135, heightM: 24 };
    }

    // Default: Linear Terminal with 3 protruding boarding piers
    addBlock(68, 20, 280, 15, 10, 0, 0);
    for (const z of [-100, 0, 100]) {
      addBlock(65, 14, 28, -40, 7, z, 0);
      addJetbridge(-80, z);
    }
    return { group: tg, radiusM: 130, heightM: 24 };
  };

  const buildGroundVehicleMesh = (
    kind: 'bus' | 'fuel' | 'fire' | 'sedan',
    geometries: THREE.BufferGeometry[],
    materials: THREE.Material[],
  ): THREE.Group => {
    const g = new THREE.Group();
    const color =
      kind === 'fire'
        ? '#dc2626'
        : kind === 'bus'
          ? '#0284c7'
          : kind === 'fuel'
            ? '#eab308'
            : '#e2e8f0';
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.85 });
    materials.push(bodyMat, darkMat);

    const dims =
      kind === 'bus'
        ? [3.2, 3.2, 12.5]
        : kind === 'fuel'
          ? [3.0, 3.4, 10.5]
          : kind === 'fire'
            ? [3.2, 3.6, 11.2]
            : [2.2, 1.8, 5.2];

    const bodyGeo = new THREE.BoxGeometry(dims[0], dims[1], dims[2]);
    const cabGeo = new THREE.BoxGeometry(dims[0] * 0.92, dims[1] * 0.45, dims[2] * 0.35);
    const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, dims[0] + 0.2, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    geometries.push(bodyGeo, cabGeo, wheelGeo);

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = dims[1] / 2 + 0.5;
    g.add(body);

    const cab = new THREE.Mesh(cabGeo, sharedGlassMat);
    cab.position.set(0, dims[1] * 0.85 + 0.5, -dims[2] * 0.26);
    g.add(cab);

    for (const wz of [-dims[2] * 0.32, dims[2] * 0.32]) {
      const w = new THREE.Mesh(wheelGeo, darkMat);
      w.position.set(0, 0.55, wz);
      g.add(w);
    }
    return g;
  };

  const buildSingleAirport = (
    airport: AirportSpec,
    originLat: number,
    originLon: number,
  ): MountedAirportEntry => {
    const group = new THREE.Group();
    group.name = `airport-${airport.icao}`;
    const localPos = latLonToLocalMeters(originLat, originLon, airport.lat, airport.lon);
    group.position.set(localPos.x, 0, localPos.z);

    const disposables = {
      geometries: [] as THREE.BufferGeometry[],
      materials: [] as THREE.Material[],
      textures: [] as THREE.Texture[],
    };
    const destructibles: DestructibleObjectDef[] = [];
    const vehicles: GroundVehicleUnit[] = [];
    const papiArrays: PapiArrayUnit[] = [];
    const alsRabbits: AlsRabbitUnit[] = [];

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
    const roadMat = new THREE.MeshStandardMaterial({
      map: sharedRoadTex,
      roughness: 0.86,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.72, metalness: 0.1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.6, metalness: 0.28 });
    disposables.materials.push(vergeMaskMat, apronMat, roadMat, concreteMat, roofMat);

    // Build EVERY 2026 runway of this airport with exact AIRAC pavement surface & full opaque cover over scenery
    airport.runways.forEach((rwy, idx) => {
      const rwyGroup = new THREE.Group();
      rwyGroup.position.set(rwy.offsetX, 0, rwy.offsetZ);
      const headingRad = THREE.MathUtils.degToRad(rwy.headingDeg);
      rwyGroup.rotation.y = -headingRad;

      // 1. Opaque Runway Shoulder / Overrun Cover Mask tinted to runway surface type
      const isLakebed = rwy.surface === 'LAKEBED';
      const coverPadW = isLakebed ? 120 : 28;
      const coverPadL = isLakebed ? 420 : 220;
      const coverGeo = new THREE.PlaneGeometry(rwy.widthM + coverPadW, rwy.lengthM + coverPadL);
      coverGeo.rotateX(-Math.PI / 2);
      disposables.geometries.push(coverGeo);
      const shoulderHex =
        rwy.surface === 'LAKEBED'
          ? '#bda682'
          : rwy.surface === 'CONCRETE'
            ? '#646c76'
            : rwy.surface === 'GRASS'
              ? '#324e2b'
              : rwy.surface === 'GRAVEL'
                ? '#666055'
                : rwy.surface === 'WATER'
                  ? '#0f3f60'
                  : '#2c333c';
      const rwyVergeMat =
        shoulderHex === '#2c333c'
          ? vergeMaskMat
          : new THREE.MeshStandardMaterial({
              color: shoulderHex,
              roughness: 0.94,
              metalness: 0.02,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
            });
      if (rwyVergeMat !== vergeMaskMat) disposables.materials.push(rwyVergeMat);
      const coverMesh = new THREE.Mesh(coverGeo, rwyVergeMat);
      coverMesh.position.y = isLakebed ? -0.22 : -0.18;
      coverMesh.renderOrder = 2;
      coverMesh.receiveShadow = true;
      rwyGroup.add(coverMesh);

      // 2. Crisp Painted 2026 Runway Surface at EXACT real widthM × lengthM dimensions!
      const tex = createRunwayTexture(rwy, getQualityAnisotropy());
      disposables.textures.push(tex);
      const rwyGeo = new THREE.PlaneGeometry(rwy.widthM, rwy.lengthM);
      rwyGeo.rotateX(-Math.PI / 2);
      const rwyMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        roughness: isLakebed ? 0.92 : 0.84,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: isLakebed ? -2 : -3,
        polygonOffsetUnits: isLakebed ? -2 : -3,
      });
      disposables.geometries.push(rwyGeo);
      disposables.materials.push(rwyMat);

      const rwyMesh = new THREE.Mesh(rwyGeo, rwyMat);
      rwyMesh.position.y = isLakebed ? -0.04 : 0.0;
      rwyMesh.renderOrder = isLakebed ? 2 : 3;
      rwyMesh.receiveShadow = true;
      rwyGroup.add(rwyMesh);

      // 3. Parallel Taxiway + Yellow Centerlines + Cross Connectors + Hold-Short Bars + Blue Taxiway Edge Lights
      const taxiSide = idx % 2 === 0 ? 1 : -1;
      const taxiOffsetX = taxiSide * (rwy.widthM * 1.45 + 34);
      const taxiLen = Math.min(4800, Math.max(900, rwy.lengthM * 0.92));

      // Every airport gets a full taxiway system (for dry lakebeds, place paved taxiway alongside the primary runway!)
      if (!isLakebed || idx === 0) {
        const taxiGeo = new THREE.PlaneGeometry(24, taxiLen);
        taxiGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(taxiGeo);
        const taxiMesh = new THREE.Mesh(taxiGeo, sharedTaxiwayMat);
        taxiMesh.position.set(taxiOffsetX, -0.11, 0);
        taxiMesh.renderOrder = 2;
        taxiMesh.receiveShadow = true;
        rwyGroup.add(taxiMesh);

        // Runway-to-Taxiway Cross Connectors with Painted Yellow Centerlines & ICAO Hold-Short Bars
        const connLen = Math.abs(taxiOffsetX);
        const connGeo = new THREE.PlaneGeometry(connLen, 18);
        connGeo.rotateX(-Math.PI / 2);
        const connLineGeo = new THREE.PlaneGeometry(connLen - rwy.widthM * 0.45, 0.9);
        connLineGeo.rotateX(-Math.PI / 2);
        const holdGeo = new THREE.PlaneGeometry(3.2, 18);
        holdGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(connGeo, connLineGeo, holdGeo);

        const connectorFracs = [-0.42, -0.18, 0.04, 0.24, 0.42];
        for (const frac of connectorFracs) {
          const cz = Math.max(-taxiLen * 0.46, Math.min(taxiLen * 0.46, rwy.lengthM * frac));
          const conn = new THREE.Mesh(connGeo, apronMat);
          conn.position.set(taxiOffsetX * 0.5, -0.13, cz);
          conn.renderOrder = 2;
          rwyGroup.add(conn);

          const cLine = new THREE.Mesh(connLineGeo, sharedYellowLineMat);
          cLine.position.set(taxiOffsetX * 0.5 + taxiSide * rwy.widthM * 0.22, -0.08, cz);
          cLine.renderOrder = 3;
          rwyGroup.add(cLine);

          const hold = new THREE.Mesh(holdGeo, sharedHoldShortMat);
          hold.position.set(taxiSide * (rwy.widthM * 0.5 + 16), -0.07, cz);
          hold.renderOrder = 3;
          rwyGroup.add(hold);
        }

        // Instanced Blue ICAO Taxiway Edge Lights along both sides of parallel taxiway
        const taxiLightStep = 95;
        const taxiLightPairs = Math.max(6, Math.floor(taxiLen / taxiLightStep));
        const taxiLightGeo = new THREE.BoxGeometry(0.42, 0.72, 0.42);
        disposables.geometries.push(taxiLightGeo);
        const taxiBlueInst = new THREE.InstancedMesh(taxiLightGeo, sharedTaxiBlueLightMat, taxiLightPairs * 2);
        const tDummy = new THREE.Object3D();
        let tIdx = 0;
        for (let i = 0; i < taxiLightPairs; i++) {
          const lz = -taxiLen * 0.48 + (i / Math.max(1, taxiLightPairs - 1)) * taxiLen * 0.96;
          for (const side of [-12.6, 12.6]) {
            tDummy.position.set(taxiOffsetX + side, 0.36, lz);
            tDummy.updateMatrix();
            taxiBlueInst.setMatrixAt(tIdx++, tDummy.matrix);
          }
        }
        taxiBlueInst.instanceMatrix.needsUpdate = true;
        rwyGroup.add(taxiBlueInst);
      }

      // 4. Shaped Terminal Complex, 6 Numbered Gates (G1-G6), Yellow Apron Taxi Lines, Roads & ATC Tower
      if (idx === 0) {
        const termX = Math.max(275, rwy.widthM * 5.2 + 70);
        const termZ = 0;

        // Large Paved Terminal & Gate Apron Pad
        const padGeo = new THREE.PlaneGeometry(360, 540);
        padGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(padGeo);
        const padMesh = new THREE.Mesh(padGeo, apronMat);
        padMesh.position.set(termX - 45, -0.13, termZ);
        padMesh.renderOrder = 2;
        padMesh.receiveShadow = true;
        rwyGroup.add(padMesh);

        // Two Apron Entry Taxiways linking Parallel Taxiway -> Apron Yellow Taxiway Spine
        const apronSpineX = 162;
        const linkSpan = Math.max(20, apronSpineX - taxiOffsetX);
        const apronLinkGeo = new THREE.PlaneGeometry(linkSpan, 20);
        apronLinkGeo.rotateX(-Math.PI / 2);
        const apronLinkLineGeo = new THREE.PlaneGeometry(linkSpan, 0.95);
        apronLinkLineGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(apronLinkGeo, apronLinkLineGeo);
        for (const az of [-185, 185]) {
          const linkMesh = new THREE.Mesh(apronLinkGeo, apronMat);
          linkMesh.position.set(taxiOffsetX + linkSpan * 0.5, -0.12, az);
          linkMesh.renderOrder = 2;
          rwyGroup.add(linkMesh);

          const linkLine = new THREE.Mesh(apronLinkLineGeo, sharedYellowLineMat);
          linkLine.position.set(taxiOffsetX + linkSpan * 0.5, -0.07, az);
          linkLine.renderOrder = 3;
          rwyGroup.add(linkLine);
        }

        // Main Apron Yellow Taxiway Spine running along all 6 Gates (G1..G6)
        const spineGeo = new THREE.PlaneGeometry(1.1, 430);
        spineGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(spineGeo);
        const spineLine = new THREE.Mesh(spineGeo, sharedYellowLineMat);
        spineLine.position.set(apronSpineX, -0.07, termZ);
        spineLine.renderOrder = 3;
        rwyGroup.add(spineLine);

        // 6 Numbered Gate Stands (G1-G6) — Gate G1 sits at (x=192, z=+75) matching getGateParkingPosition!
        const gateZPositions = [75, 135, 20, -25, -80, -135];
        const gateStandGeo = new THREE.PlaneGeometry(54, 48);
        gateStandGeo.rotateX(-Math.PI / 2);
        const gateLeadLineGeo = new THREE.PlaneGeometry(34, 0.9);
        gateLeadLineGeo.rotateX(-Math.PI / 2);
        const gateSignBoardGeo = new THREE.BoxGeometry(1.2, 4.4, 8.8);
        const gateBridgeGeo = new THREE.BoxGeometry(36, 4.0, 4.8);
        const gateBridgePostGeo = new THREE.CylinderGeometry(0.45, 0.55, 6.2, 8);
        disposables.geometries.push(gateStandGeo, gateLeadLineGeo, gateSignBoardGeo, gateBridgeGeo, gateBridgePostGeo);

        gateZPositions.forEach((gz, gi) => {
          // Painted Gate Stand Pad with G1..G6 marking, yellow nosewheel stop bar & red safety box
          const pad = new THREE.Mesh(gateStandGeo, sharedGatePadMaterials[gi]);
          pad.position.set(192, -0.08, gz);
          pad.renderOrder = 3;
          pad.receiveShadow = true;
          rwyGroup.add(pad);

          // Yellow lead-in connector from apron taxiway spine into Gate Stand
          const lead = new THREE.Mesh(gateLeadLineGeo, sharedYellowLineMat);
          lead.position.set((apronSpineX + 192) * 0.5, -0.07, gz);
          lead.renderOrder = 3;
          rwyGroup.add(lead);

          // Dedicated Boarding Jetbridge extending from Terminal toward Gate Stand
          const bridgeX = (218 + termX - 28) * 0.5;
          const bridge = new THREE.Mesh(gateBridgeGeo, concreteMat);
          bridge.position.set(bridgeX, 6.4, gz);
          bridge.castShadow = true;
          rwyGroup.add(bridge);

          const post = new THREE.Mesh(gateBridgePostGeo, roofMat);
          post.position.set(222, 3.1, gz);
          rwyGroup.add(post);

          // Illuminated Gate Number Sign (G1..G6) facing the approaching aircraft on the apron!
          const signBoard = new THREE.Mesh(gateSignBoardGeo, sharedGateSignMaterials[gi]);
          signBoard.position.set(220, 10.6, gz);
          rwyGroup.add(signBoard);
        });

        // Shaped Architectural Terminal
        const builtTerm = buildShapedTerminal(
          airport.terminalShape,
          concreteMat,
          roofMat,
          disposables.geometries,
        );
        builtTerm.group.position.set(termX, 0, termZ);
        rwyGroup.add(builtTerm.group);

        const termWorld = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, termX, termZ);
        destructibles.push({
          id: `${airport.icao}-terminal`,
          label: `${airport.icao} Main Terminal`,
          kind: 'terminal',
          x: termWorld.x,
          y: 0,
          z: termWorld.z,
          radiusM: builtTerm.radiusM * 0.65,
          heightM: builtTerm.heightM,
          durability: 112,
          object3d: builtTerm.group,
          collapsed: false,
          collapseProgress: 0,
          collapseTiltAxisX: 0,
          collapseTiltAxisZ: 1,
          colorHex: '#cbd5e1',
        });

        // Airport Access Highway & Service Perimeter Road with Moving Vehicles
        const hwyX = termX + 185;
        const hwyGeo = new THREE.PlaneGeometry(24, rwy.lengthM * 0.95);
        hwyGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(hwyGeo);
        const hwyMesh = new THREE.Mesh(hwyGeo, roadMat);
        hwyMesh.position.set(hwyX, -0.1, 0);
        hwyMesh.renderOrder = 2;
        rwyGroup.add(hwyMesh);

        // Cross Boulevard connecting Terminal to Highway
        const blvdGeo = new THREE.PlaneGeometry(220, 18);
        blvdGeo.rotateX(-Math.PI / 2);
        disposables.geometries.push(blvdGeo);
        const blvdMesh = new THREE.Mesh(blvdGeo, roadMat);
        blvdMesh.position.set(hwyX + 95, -0.11, termZ);
        blvdMesh.renderOrder = 2;
        rwyGroup.add(blvdMesh);

        // Spawn 6 animated 3D Ground Vehicles (Buses, Fuel Trucks, Fire Engine, Sedans)
        const vSpecs: { kind: 'bus' | 'fuel' | 'fire' | 'sedan'; x: number; startZ: number; spd: number }[] = [
          { kind: 'bus', x: hwyX - 5, startZ: -400, spd: 16 },
          { kind: 'sedan', x: hwyX + 5, startZ: 320, spd: -24 },
          { kind: 'sedan', x: hwyX - 5, startZ: 120, spd: 21 },
          { kind: 'fuel', x: taxiOffsetX + 26, startZ: -250, spd: 11 },
          { kind: 'fire', x: taxiOffsetX + 28, startZ: 380, spd: -14 },
          { kind: 'bus', x: hwyX + 5, startZ: -120, spd: -17 },
        ];
        vSpecs.forEach((vs, vi) => {
          const vg = buildGroundVehicleMesh(vs.kind, disposables.geometries, disposables.materials);
          vg.position.set(vs.x, 0, vs.startZ);
          if (vs.spd > 0) vg.rotation.y = Math.PI;
          rwyGroup.add(vg);

          const vw = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, vs.x, vs.startZ);
          const vDest: DestructibleObjectDef = {
            id: `${airport.icao}-veh-${vi}`,
            label:
              vs.kind === 'fire'
                ? 'Airport Fire Engine'
                : vs.kind === 'bus'
                  ? 'Terminal Shuttle Bus'
                  : vs.kind === 'fuel'
                    ? 'Jet Fuel Truck'
                    : 'Highway Vehicle',
            kind: 'vehicle',
            x: vw.x,
            y: 0,
            z: vw.z,
            radiusM: 8,
            heightM: 5,
            durability: vs.kind === 'sedan' ? 24 : 38,
            object3d: vg,
            collapsed: false,
            collapseProgress: 0,
            collapseTiltAxisX: 1,
            collapseTiltAxisZ: 0,
            colorHex: vs.kind === 'fire' ? '#dc2626' : '#eab308',
          };
          destructibles.push(vDest);
          vehicles.push({
            group: vg,
            roadAxis: 'z',
            baseX: vs.x,
            baseZ: 0,
            rangeM: rwy.lengthM * 0.42,
            pos: vs.startZ,
            speedMs: vs.spd,
            rwyHeadingRad: headingRad,
            rwyOriginX: localPos.x + rwy.offsetX,
            rwyOriginZ: localPos.z + rwy.offsetZ,
            destructible: vDest,
          });
        });

        // Tall Destructible ATC Control Tower
        const twrX = rwy.widthM * 3.2 + 24;
        const twrZ = rwy.lengthM * 0.18;
        const towerGroup = new THREE.Group();
        towerGroup.position.set(twrX, 0, twrZ);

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

        const twrWorld = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, twrX, twrZ);
        destructibles.push({
          id: `${airport.icao}-atc-tower`,
          label: `${airport.icao} ATC Control Tower`,
          kind: 'atc-tower',
          x: twrWorld.x,
          y: 0,
          z: twrWorld.z,
          radiusM: 14,
          heightM: 68,
          durability: 128,
          object3d: towerGroup,
          collapsed: false,
          collapseProgress: 0,
          collapseTiltAxisX: 1,
          collapseTiltAxisZ: 0,
          colorHex: '#94a3b8',
        });

      }

      const isPavedRunway =
        rwy.surface !== 'GRASS' &&
        rwy.surface !== 'GRAVEL' &&
        rwy.surface !== 'WATER' &&
        rwy.surface !== 'LAKEBED';

      // 5. Full 3D ILS Marker Beacons (OM 4.0 NM, MM 0.6 NM, IM 0.18 NM) on EVERY paved runway!
      if (isPavedRunway) {
        const beaconHutGeo = new THREE.BoxGeometry(6.5, 3.8, 6.5);
        const beaconMastGeo = new THREE.CylinderGeometry(0.45, 0.7, 22, 8);
        const beaconBeamGeo = new THREE.CylinderGeometry(2.6, 5.2, 26, 10);
        const beaconTopGeo = new THREE.SphereGeometry(3.8, 10, 10);
        disposables.geometries.push(beaconHutGeo, beaconMastGeo, beaconBeamGeo, beaconTopGeo);
        const thresholdZ = rwy.lengthM * 0.42;
        const markerSpecs: { id: 'IM' | 'MM' | 'OM'; nm: number; mat: THREE.Material; colorHex: string }[] = [
          { id: 'IM', nm: MARKER_BEACON_DIST_NM.IM, mat: sharedImMat, colorHex: '#f8fafc' },
          { id: 'MM', nm: MARKER_BEACON_DIST_NM.MM, mat: sharedMmMat, colorHex: '#f59e0b' },
          { id: 'OM', nm: MARKER_BEACON_DIST_NM.OM, mat: sharedOmMat, colorHex: '#38bdf8' },
        ];
        for (const m of markerSpecs) {
          const zPos = thresholdZ + m.nm * 1852;
          const bGroup = new THREE.Group();
          bGroup.position.set(0, 0, zPos);
          const hut = new THREE.Mesh(beaconHutGeo, concreteMat);
          hut.position.y = 1.9;
          bGroup.add(hut);
          const mast = new THREE.Mesh(beaconMastGeo, concreteMat);
          mast.position.y = 11;
          bGroup.add(mast);
          const lamp = new THREE.Mesh(beaconBeamGeo, m.mat);
          lamp.position.y = 15;
          bGroup.add(lamp);
          const topBulb = new THREE.Mesh(beaconTopGeo, m.mat);
          topBulb.position.y = 29;
          bGroup.add(topBulb);
          rwyGroup.add(bGroup);

          if (idx === 0) {
            const bw = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, 0, zPos);
            destructibles.push({
              id: `${airport.icao}-${rwy.id}-marker-${m.id}`,
              label: `RWY ${rwy.id} ${m.id} Marker Beacon`,
              kind: 'marker-beacon',
              x: bw.x,
              y: 0,
              z: bw.z,
              radiusM: 8,
              heightM: 32,
              durability: 22,
              object3d: bGroup,
              collapsed: false,
              collapseProgress: 0,
              collapseTiltAxisX: 1,
              collapseTiltAxisZ: 0,
              colorHex: m.colorHex,
            });
          }
        }

        // 5b. Full ALSF-2 Approach Lighting System (900m centerline barrettes, 300m crossbar, red side bars & sequenced rabbit strobe)
        const alsBarGeo = new THREE.BoxGeometry(7.2, 0.85, 1.8);
        const alsCrossbarGeo = new THREE.BoxGeometry(36, 0.9, 2.0);
        const alsSideRedGeo = new THREE.BoxGeometry(4.2, 0.85, 1.8);
        const alsRabbitGeo = new THREE.SphereGeometry(2.8, 8, 8);
        disposables.geometries.push(alsBarGeo, alsCrossbarGeo, alsSideRedGeo, alsRabbitGeo);

        const alsSteps = 15; // 60m..900m ahead of threshold
        const alsCenterInst = new THREE.InstancedMesh(alsBarGeo, sharedCenterLightMat, alsSteps);
        const alsDummy = new THREE.Object3D();
        for (let s = 0; s < alsSteps; s++) {
          const distAhead = 60 + s * 60;
          alsDummy.position.set(0, 1.1, rwy.lengthM * 0.5 + distAhead);
          alsDummy.updateMatrix();
          alsCenterInst.setMatrixAt(s, alsDummy.matrix);
        }
        alsCenterInst.instanceMatrix.needsUpdate = true;
        alsCenterInst.computeBoundingSphere();
        rwyGroup.add(alsCenterInst);

        // 1,000-ft (300m) wide white decision crossbar
        const crossbar = new THREE.Mesh(alsCrossbarGeo, sharedCenterLightMat);
        crossbar.position.set(0, 1.25, rwy.lengthM * 0.5 + 300);
        rwyGroup.add(crossbar);

        // Red terminating side-row bars (final 300m before threshold)
        const redSideInst = new THREE.InstancedMesh(alsSideRedGeo, sharedThreshRedMat, 10);
        let rsIdx = 0;
        for (let d = 60; d <= 300; d += 60) {
          for (const side of [-1, 1]) {
            alsDummy.position.set(side * (rwy.widthM * 0.38), 1.15, rwy.lengthM * 0.5 + d);
            alsDummy.updateMatrix();
            redSideInst.setMatrixAt(rsIdx++, alsDummy.matrix);
          }
        }
        redSideInst.instanceMatrix.needsUpdate = true;
        redSideInst.computeBoundingSphere();
        rwyGroup.add(redSideInst);

        // Sequenced Flashing Lead-In Strobe ("Rabbit") running from 900m -> threshold
        const rabbitMesh = new THREE.Mesh(alsRabbitGeo, sharedPapiWhiteMat);
        rabbitMesh.position.set(0, 2.2, rwy.lengthM * 0.5 + 900);
        rwyGroup.add(rabbitMesh);
        alsRabbits.push({
          strobeMesh: rabbitMesh,
          startZ: rwy.lengthM * 0.5 + 900,
          endZ: rwy.lengthM * 0.5 + 45,
        });
      }

      // 6. Complete Dynamic Optical PAPI-4 Approach Lights (4-unit left bank + right bank on wide runways)
      // Dynamically shifts Red/White per live approach angle (2W+2R on 3.0° glideslope!)
      const papiHousingGeo = new THREE.BoxGeometry(2.9, 1.05, 1.9);
      const papiLensGeo = new THREE.BoxGeometry(2.35, 0.68, 0.48);
      const papiPadGeo = new THREE.BoxGeometry(28, 0.16, 4.8);
      disposables.geometries.push(papiHousingGeo, papiLensGeo, papiPadGeo);

      const papiPz = rwy.lengthM * 0.5 - Math.min(300, rwy.lengthM * 0.16);
      const papiLampGroups: [THREE.Mesh[], THREE.Mesh[], THREE.Mesh[], THREE.Mesh[]] = [[], [], [], []];
      const papiSides = rwy.widthM >= 44 ? [-1, 1] : [-1];

      for (const side of papiSides) {
        const padCenterX = side * (rwy.widthM / 2 + 23.5);
        const pad = new THREE.Mesh(papiPadGeo, concreteMat);
        pad.position.set(padCenterX, 0.08, papiPz);
        rwyGroup.add(pad);

        // Unit p=0 is outermost (farthest from runway, 2.50°), p=3 is innermost (closest to runway, 3.50°)
        for (let p = 0; p < 4; p++) {
          const distFromEdge = 13.5 + (3 - p) * 6.5;
          const px = side * (rwy.widthM / 2 + distFromEdge);
          const unitGroup = new THREE.Group();
          unitGroup.position.set(px, 0, papiPz);

          const housing = new THREE.Mesh(papiHousingGeo, roofMat);
          housing.position.y = 0.68;
          unitGroup.add(housing);

          const lens = new THREE.Mesh(papiLensGeo, p < 2 ? sharedPapiWhiteMat : sharedPapiRedMat);
          lens.position.set(0, 0.72, 0.92);
          unitGroup.add(lens);
          papiLampGroups[p].push(lens);

          rwyGroup.add(unitGroup);

          if (idx === 0 && side === -1) {
            const pw = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, px, papiPz);
            destructibles.push({
              id: `${airport.icao}-${rwy.id}-papi-${p}`,
              label: `RWY ${rwy.id} PAPI Light #${p + 1}`,
              kind: 'runway-light',
              x: pw.x,
              y: 0,
              z: pw.z,
              radiusM: 4.5,
              heightM: 3.5,
              durability: 8,
              object3d: unitGroup,
              collapsed: false,
              collapseProgress: 0,
              collapseTiltAxisX: 1,
              collapseTiltAxisZ: 0,
              colorHex: '#fef08a',
            });
          }
        }
      }

      const papiAimWorld = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, 0, papiPz);
      papiArrays.push({
        aimWorldX: papiAimWorld.x,
        aimWorldZ: papiAimWorld.z,
        fwdX: Math.sin(headingRad),
        fwdZ: -Math.cos(headingRad),
        lampGroups: papiLampGroups,
      });

      // 7. Runway Edge Lights (destructible posts along primary runway + instanced centerline)
      const numPairs = Math.floor(rwy.lengthM / 110);
      const lightGeo = new THREE.BoxGeometry(1.15, 0.95, 1.15);
      disposables.geometries.push(lightGeo);
      const centerInst = new THREE.InstancedMesh(lightGeo, sharedCenterLightMat, numPairs);
      const dummy = new THREE.Object3D();

      if (idx === 0) {
        // Individual destructible edge light fixtures along primary runway so aircraft can clip & shatter them!
        for (let i = 0; i < numPairs; i++) {
          const lz = -rwy.lengthM / 2 + 55 + i * 110;
          for (const side of [-1, 1]) {
            const lx = side * (rwy.widthM / 2 + 4.5);
            const post = new THREE.Mesh(lightGeo, sharedEdgeLightMat);
            post.position.set(lx, 0.5, lz);
            rwyGroup.add(post);
            // Register every 2nd light pair for fast zero-overhead collision checks
            if (i % 2 === 0) {
              const lw = localRwyToWorld(localPos.x, localPos.z, rwy.offsetX, rwy.offsetZ, headingRad, lx, lz);
              destructibles.push({
                id: `${airport.icao}-${rwy.id}-edge-${i}-${side}`,
                label: `RWY ${rwy.id} Edge Light`,
                kind: 'runway-light',
                x: lw.x,
                y: 0,
                z: lw.z,
                radiusM: 4.0,
                heightM: 3.0,
                durability: 8,
                object3d: post,
                collapsed: false,
                collapseProgress: 0,
                collapseTiltAxisX: 1,
                collapseTiltAxisZ: 0,
                colorHex: '#fef08a',
              });
            }
          }
          dummy.position.set(0, 0.2, lz);
          dummy.updateMatrix();
          centerInst.setMatrixAt(i, dummy.matrix);
        }
      } else {
        const edgeInst = new THREE.InstancedMesh(lightGeo, sharedEdgeLightMat, numPairs * 2);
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
        rwyGroup.add(edgeInst);
      }

      centerInst.instanceMatrix.needsUpdate = true;
      centerInst.computeBoundingSphere();
      rwyGroup.add(centerInst);

      // Threshold green/red light bars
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

    // 8. Global Iconic Landmarks (including WTC Twin Towers & Prince Palace Hotel) are mounted ONCE globally
    //    at their exact real-world lat/lon in `globalLandmarksRoot` below — zero per-airport duplicates!

    // 9. Animated Coastal Ocean with Waves, Marine Life & Ships
    let oceanRig: OceanMarineRig | null = null;
    if (airport.coastalOcean) {
      oceanRig = buildOceanMarineZone(
        airport.icao,
        localPos.x,
        localPos.z,
        airport.coastalOcean.offsetX,
        airport.coastalOcean.offsetZ,
        airport.coastalOcean.radiusM,
      );
      group.add(oceanRig.group);
      destructibles.push(...oceanRig.destructibles);
    }

    return { group, airport, oceanRig, vehicles, papiArrays, alsRabbits, destructibles, disposables };
  };

  // ==================== SINGLE GLOBAL UNIQUE LANDMARK MANAGER (ZERO DUPLICATES) ====================
  const globalLandmarksRoot = new THREE.Group();
  globalLandmarksRoot.name = 'global-unique-landmarks';
  root.add(globalLandmarksRoot);

  interface MountedGlobalLandmark {
    id: string;
    group: THREE.Group;
    destructible: DestructibleObjectDef;
    disposables: {
      geometries: THREE.BufferGeometry[];
      materials: THREE.Material[];
      textures: THREE.Texture[];
    };
  }
  const mountedGlobalLandmarks = new Map<string, MountedGlobalLandmark>();

  const unmountAllGlobalLandmarks = () => {
    for (const lm of mountedGlobalLandmarks.values()) {
      globalLandmarksRoot.remove(lm.group);
      lm.disposables.geometries.forEach((g) => g.dispose());
      lm.disposables.materials.forEach((m) => m.dispose());
      lm.disposables.textures.forEach((t) => t.dispose());
    }
    mountedGlobalLandmarks.clear();
  };

  const syncGlobalLandmarks = (lat: number, lon: number, originLat: number, originLon: number) => {
    const nearby = getNearbyUniqueLandmarks(lat, lon, 62);
    const wantedIds = new Set(nearby.map((s) => s.id));
    const allAirports = getAllKnownAirports();

    for (const spec of nearby) {
      if (!mountedGlobalLandmarks.has(spec.id)) {
        const local = landmarkLatLonToLocal(originLat, originLon, spec.lat, spec.lon);
        const terrainY = sampleLocalTerrainY(currentOriginAirport, local.x, local.z, allAirports);
        const disposables = {
          geometries: [] as THREE.BufferGeometry[],
          materials: [] as THREE.Material[],
          textures: [] as THREE.Texture[],
        };
        const built = buildSingleIconicLandmark(spec, local.x, terrainY, local.z, disposables);
        globalLandmarksRoot.add(built.group);
        mountedGlobalLandmarks.set(spec.id, {
          id: spec.id,
          group: built.group,
          destructible: built.destructible,
          disposables,
        });
      }
    }

    for (const [id, lm] of mountedGlobalLandmarks.entries()) {
      if (!wantedIds.has(id)) {
        globalLandmarksRoot.remove(lm.group);
        lm.disposables.geometries.forEach((g) => g.dispose());
        lm.disposables.materials.forEach((m) => m.dispose());
        lm.disposables.textures.forEach((t) => t.dispose());
        mountedGlobalLandmarks.delete(id);
      }
    }
  };

  // ==================== 3D MOBILE GROUND POWER UNIT (GPU) CART FOR COLD & DARK GATE ====================
  const gpuCartRoot = new THREE.Group();
  gpuCartRoot.name = 'mobile-gpu-cart';
  gpuCartRoot.visible = false;
  const gpuYellowMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.36, metalness: 0.25 });
  const gpuDarkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.45 });
  const gpuCableMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.55, metalness: 0.1 });
  const gpuBeaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const gpuBodyGeo = new THREE.BoxGeometry(3.4, 1.85, 2.0);
  const gpuWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 10);
  gpuWheelGeo.rotateZ(Math.PI / 2);
  const gpuBeaconGeo = new THREE.SphereGeometry(0.24, 8, 8);
  const gpuCableGeo = new THREE.CylinderGeometry(0.11, 0.11, 10.5, 8);
  gpuCableGeo.rotateZ(Math.PI / 2);

  const gpuBody = new THREE.Mesh(gpuBodyGeo, gpuYellowMat);
  gpuBody.position.set(0, 1.35, 0);
  gpuBody.castShadow = true;
  gpuCartRoot.add(gpuBody);

  const gpuGrill = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 1.4), gpuDarkMat);
  gpuGrill.position.set(1.72, 1.35, 0);
  gpuCartRoot.add(gpuGrill);

  const gpuBeacon = new THREE.Mesh(gpuBeaconGeo, gpuBeaconMat);
  gpuBeacon.position.set(0, 2.5, 0);
  gpuCartRoot.add(gpuBeacon);

  for (const wx of [-1.1, 1.1]) {
    for (const wz of [-0.95, 0.95]) {
      const wheel = new THREE.Mesh(gpuWheelGeo, gpuDarkMat);
      wheel.position.set(wx, 0.42, wz);
      gpuCartRoot.add(wheel);
    }
  }
  const gpuCable = new THREE.Mesh(gpuCableGeo, gpuCableMat);
  gpuCable.position.set(-5.8, 0.22, -0.5);
  gpuCable.rotation.y = 0.12;
  gpuCartRoot.add(gpuCable);
  root.add(gpuCartRoot);

  const unmountAllAirports = () => {
    for (const entry of mountedAirports.values()) {
      airportsRoot.remove(entry.group);
      entry.oceanRig?.dispose();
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
    if (Math.abs(originLat - currentOriginLat) > 0.0001 || Math.abs(originLon - currentOriginLon) > 0.0001) {
      currentOriginLat = originLat;
      currentOriginLon = originLon;
      unmountAllAirports();
      unmountAllGlobalLandmarks();
    }

    const allAirports = getAllKnownAirports();
    const wanted = new Set<string>(priorityIcaos);
    for (const ap of allAirports) {
      const distNm = haversineNm(lat, lon, ap.lat, ap.lon);
      if (distNm < 90) {
        wanted.add(ap.icao);
      }
    }

    for (const icao of wanted) {
      if (!mountedAirports.has(icao)) {
        const ap = allAirports.find((a) => a.icao === icao);
        if (ap) {
          const entry = buildSingleAirport(ap, originLat, originLon);
          airportsRoot.add(entry.group);
          mountedAirports.set(icao, entry);
        }
      }
    }

    for (const [icao, entry] of mountedAirports.entries()) {
      if (!wanted.has(icao)) {
        const distNm = haversineNm(lat, lon, entry.airport.lat, entry.airport.lon);
        if (distNm > 130) {
          airportsRoot.remove(entry.group);
          entry.oceanRig?.dispose();
          entry.disposables.geometries.forEach((g) => g.dispose());
          entry.disposables.materials.forEach((m) => m.dispose());
          entry.disposables.textures.forEach((t) => t.dispose());
          mountedAirports.delete(icao);
        }
      }
    }

    syncGlobalLandmarks(lat, lon, originLat, originLon);
  };

  const rebuildAirport = (airport: AirportSpec) => {
    currentOriginAirport = airport;
    currentOriginLat = airport.lat;
    currentOriginLon = airport.lon;
    unmountAllAirports();
    unmountAllGlobalLandmarks();
    // Clear existing terrain tiles so new origin elevation displacement is rebuilt accurately
    for (const entry of tileMeshes.values()) {
      tileGroup.remove(entry.mesh);
      entry.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
      entry.texture.dispose();
    }
    tileMeshes.clear();
    lastCenterKey = '';
    syncNearbyAirports(airport.lat, airport.lon, airport.lat, airport.lon, [airport.icao]);
  };

  // Live Earth Cloud Maps 3D Volumetric Multi-Altitude Cloud System (Low Cumulus + Mid Altocumulus + High Cirrus)
  // Driven directly by real-time Earth 5x5 geographic cloud-cover map from /api/clouds/live!
  interface LiveCloudCell {
    lat: number;
    lon: number;
    totalPct: number;
    lowPct: number;
    midPct: number;
    highPct: number;
    rainMm: number;
  }
  let liveCloudCells: LiveCloudCell[] = [];
  let lastLiveCloudFetchKey = '';
  let lastLiveCloudFetchMs = 0;
  let liveCloudFetchInFlight = false;

  const refreshLiveEarthClouds = (lat: number, lon: number) => {
    const now = Date.now();
    const cellKey = `${lat.toFixed(1)}:${lon.toFixed(1)}`;
    if (liveCloudFetchInFlight) return;
    if (cellKey === lastLiveCloudFetchKey && now - lastLiveCloudFetchMs < 110_000) return;
    liveCloudFetchInFlight = true;
    lastLiveCloudFetchKey = cellKey;
    lastLiveCloudFetchMs = now;
    fetch(`/api/clouds/live?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { cells?: LiveCloudCell[] } | null) => {
        if (data && Array.isArray(data.cells) && data.cells.length > 0) {
          liveCloudCells = data.cells;
        }
      })
      .catch(() => {
        // retain previous live cloud cells cleanly
      })
      .finally(() => {
        liveCloudFetchInFlight = false;
      });
  };

  // 25 live Earth cells * 3 altitude decks * 3 puffs = 225 geographic cloud puffs
  const cloudCount = 225;
  const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.96,
    metalness: 0,
    transparent: true,
    opacity: 0.74,
  });
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudInst.frustumCulled = false;

  // Deterministic per-cell puff geometry layout for smooth geographic cloud banks
  const cloudPuffSeeds = Array.from({ length: cloudCount }, (_, i) => {
    const cellIdx = Math.floor(i / 9) % 25;
    const deck = Math.floor((i % 9) / 3); // 0 = low (~1100m), 1 = mid (~3200m), 2 = high (~7600m)
    const puff = i % 3;
    const angle = (i * 2.39996) % (Math.PI * 2);
    const jitterR = 450 + ((i * 733) % 4200);
    return {
      cellIdx,
      deck,
      puff,
      jx: Math.cos(angle) * jitterR + (puff - 1) * 420,
      jz: Math.sin(angle) * jitterR + (puff === 2 ? 260 : -140),
      baseY: deck === 0 ? 1680 + (i % 5) * 160 : deck === 1 ? 3400 + (i % 4) * 260 : 7600 + (i % 4) * 420,
      sx: deck === 2 ? 1850 + (i % 5) * 260 : deck === 1 ? 1250 + (i % 5) * 210 : 960 + (i % 5) * 180,
      sy: deck === 2 ? 110 : deck === 1 ? 210 : 195,
      sz: deck === 2 ? 1550 + (i % 4) * 240 : deck === 1 ? 1020 + (i % 4) * 190 : 820 + (i % 4) * 160,
    };
  });
  root.add(cloudInst);

  // Real-Time Internet Weather Rain Streaks (wind-slanted volumetric rain field around aircraft)
  const rainCount = 220;
  const rainGeo = new THREE.CylinderGeometry(0.045, 0.045, 6.2, 4);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.52,
  });
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainInst.frustumCulled = false;
  rainInst.visible = false;
  const rainOffsets = Array.from({ length: rainCount }, (_, i) => ({
    x: (((i * 73) % 100) - 50) * 1.65,
    y: ((i * 41) % 70) - 12,
    z: (((i * 97) % 100) - 50) * 1.65,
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
      tileFetchQueue.length = 0;
      queuedTileKeys.clear();
      for (const entry of tileMeshes.values()) {
        tileGroup.remove(entry.mesh);
        entry.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
      }
      tileMeshes.clear();
      lastCenterKey = '';
    },
    setGpuCartState(connected: boolean, x: number, z: number, headingDeg: number) {
      gpuCartRoot.visible = connected;
      if (connected) {
        const hdgRad = (headingDeg * Math.PI) / 180;
        const rightX = Math.cos(hdgRad);
        const rightZ = Math.sin(hdgRad);
        const fwdX = Math.sin(hdgRad);
        const fwdZ = -Math.cos(hdgRad);
        gpuCartRoot.position.set(x + rightX * 11.5 + fwdX * 9.5, 0, z + rightZ * 11.5 + fwdZ * 9.5);
        gpuCartRoot.rotation.y = -hdgRad;
      }
    },
    getDestructibles() {
      const list: DestructibleObjectDef[] = [];
      for (const entry of mountedAirports.values()) {
        list.push(...entry.destructibles);
      }
      for (const lm of mountedGlobalLandmarks.values()) {
        list.push(lm.destructible);
      }
      return list;
    },
    update(lat, lon, originLat, originLon, aglFt, weather, solar, dt, priorityIcaos = []) {
      elapsedTimeSec += dt;
      updateSatelliteTiles(lat, lon, originLat, originLon, aglFt);

      if (gpuCartRoot.visible) {
        gpuBeacon.visible = Math.sin(elapsedTimeSec * 8) > 0;
      }

      airportSyncAccumSec += dt;
      if (airportSyncAccumSec > 1.5 || mountedAirports.size === 0) {
        airportSyncAccumSec = 0;
        syncNearbyAirports(lat, lon, originLat, originLon, priorityIcaos);
      }

      const local = latLonToLocalMeters(originLat, originLon, lat, lon);

      // Update animated Coastal Ocean, Ships, Ground Vehicles, Dynamic Optical PAPI-4 Lights & ALSF-2 Rabbit Strobes
      const aglM = Math.max(0.5, aglFt / 3.28084);
      const rabbitPhase = (elapsedTimeSec * 1.9) % 1;
      for (const entry of mountedAirports.values()) {
        entry.oceanRig?.update(elapsedTimeSec, dt, solar);
        for (const v of entry.vehicles) {
          if (v.destructible.collapsed) continue;
          v.pos += v.speedMs * dt;
          if (v.pos > v.rangeM) v.pos = -v.rangeM;
          if (v.pos < -v.rangeM) v.pos = v.rangeM;
          v.group.position.set(v.baseX, 0, v.pos);
          const cos = Math.cos(-v.rwyHeadingRad);
          const sin = Math.sin(-v.rwyHeadingRad);
          v.destructible.x = v.rwyOriginX + v.baseX * cos + v.pos * sin;
          v.destructible.z = v.rwyOriginZ - v.baseX * sin + v.pos * cos;
        }

        // Dynamic real-time optical PAPI-4 Red/White switching based on aircraft elevation angle
        for (const papi of entry.papiArrays) {
          const rx = local.x - papi.aimWorldX;
          const rz = local.z - papi.aimWorldZ;
          const distAheadM = -(rx * papi.fwdX + rz * papi.fwdZ);
          const glideAngleDeg =
            distAheadM > 15 ? (Math.atan2(aglM, distAheadM) * 180) / Math.PI : 3.0;
          const status = evaluatePapiLights(glideAngleDeg);
          for (let p = 0; p < 4; p++) {
            const mat = status.lamps[p] === 'WHITE' ? sharedPapiWhiteMat : sharedPapiRedMat;
            for (const mesh of papi.lampGroups[p]) {
              if (mesh.material !== mat) mesh.material = mat;
            }
          }
        }

        // Sequenced Flashing Approach Strobe ("Rabbit") sweeping from 900m -> threshold
        for (const rab of entry.alsRabbits) {
          rab.strobeMesh.position.z = rab.startZ + (rab.endZ - rab.startZ) * rabbitPhase;
        }
      }

      // Day/Night Horizon, Starfield, & Airport Night Lights
      horizonMat.color.copy(nightHorizonCol).lerp(dayHorizonCol, solar.dayFactor);
      starField.position.set(local.x, 0, local.z);
      starMat.opacity = Math.max(0, (0.35 - solar.dayFactor) / 0.35) * 0.92;
      starField.visible = starMat.opacity > 0.02;

      sharedGlassMat.emissiveIntensity = solar.lightsOn ? 1.15 : 0.12;
      const towerEmissive = solar.lightsOn ? 0.95 : 0.0;
      for (const mat of sharedTowerMaterials.values()) {
        mat.emissiveIntensity = towerEmissive;
      }
      sharedEdgeLightMat.color.setHex(solar.lightsOn ? 0xfef08a : 0xd9c97a);
      sharedCenterLightMat.color.setHex(solar.lightsOn ? 0xffffff : 0x94a3b8);

      // Refresh Live Earth Cloud Map grid around aircraft position
      refreshLiveEarthClouds(lat, lon);

      const qualityCloudScale =
        graphicsQuality === 'low' ? 0.45 : graphicsQuality === 'medium' ? 0.72 : 1.0;

      const isRainWeather =
        weather.condition === 'RAIN' ||
        weather.condition === 'STORM' ||
        weather.precipMm > 0.1 ||
        (weather.rainMm ?? 0) > 0.05;

      _tmpCol.copy(isRainWeather ? stormCloudCol : dayCloudCol);
      if (solar.twilightFactor > 0.15) {
        _tmpCol.lerp(duskCloudCol, solar.twilightFactor * 0.45);
      }
      _tmpCol.lerp(nightCloudCol, 1 - solar.dayFactor);
      cloudMat.color.copy(_tmpCol);

      // Gentle real-time wind drift so live Earth cloud systems move organically with live wind
      const windRad = ((weather.windDirDeg + 180) * Math.PI) / 180;
      const windDriftX = Math.sin(windRad) * weather.windSpeedKt * 0.45 * (elapsedTimeSec % 600);
      const windDriftZ = -Math.cos(windRad) * weather.windSpeedKt * 0.45 * (elapsedTimeSec % 600);

      for (let i = 0; i < cloudCount; i++) {
        const seed = cloudPuffSeeds[i];
        const cell = liveCloudCells[seed.cellIdx];
        const deckPct = cell
          ? seed.deck === 0
            ? Math.max(cell.lowPct, cell.totalPct * 0.65)
            : seed.deck === 1
              ? Math.max(cell.midPct, cell.totalPct * 0.5)
              : Math.max(cell.highPct, cell.totalPct * 0.45)
          : seed.deck === 0
            ? (weather.cloudCoverLowPct ?? weather.cloudCoverPct)
            : seed.deck === 1
              ? (weather.cloudCoverMidPct ?? weather.cloudCoverPct * 0.6)
              : (weather.cloudCoverHighPct ?? weather.cloudCoverPct * 0.5);

        const puffThreshold = (seed.puff + 1) * 24;
        const qualityKeep = (i % 10) / 10 < qualityCloudScale;
        if (qualityKeep && deckPct >= puffThreshold) {
          const densityScale = 0.65 + (Math.min(100, deckPct) / 100) * 0.85;
          let cx = local.x + seed.jx;
          let cz = local.z + seed.jz;
          if (cell) {
            const cellLocal = latLonToLocalMeters(originLat, originLon, cell.lat, cell.lon);
            // Keep geographic cell coordinates anchored to true Earth map positions around aircraft
            const dx = cellLocal.x - local.x;
            const dz = cellLocal.z - local.z;
            if (Math.hypot(dx, dz) < 55_000) {
              cx = cellLocal.x + seed.jx * 0.55 + windDriftX;
              cz = cellLocal.z + seed.jz * 0.55 + windDriftZ;
            }
          }
          dummy.position.set(cx, seed.baseY, cz);
          dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
          dummy.scale.set(seed.sx * densityScale, seed.sy * densityScale, seed.sz * densityScale);
        } else {
          dummy.position.set(0, -10000, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.01, 0.01, 0.01);
        }
        dummy.updateMatrix();
        cloudInst.setMatrixAt(i, dummy.matrix);
      }
      cloudInst.instanceMatrix.needsUpdate = true;

      // Live Internet Rain Streaks (only appears below cloud base when real internet weather reports rain/showers/storm!)
      const centerLiveRain = liveCloudCells.length >= 13 ? liveCloudCells[12]?.rainMm ?? 0 : 0;
      const effectivePrecipMm = Math.max(weather.precipMm, weather.rainMm ?? 0, centerLiveRain);
      const isRaining = (isRainWeather || effectivePrecipMm > 0.1) && aglFt < 14000;
      rainInst.visible = isRaining;
      if (isRaining) {
        const aircraftY = Math.max(5, aglFt / 3.28084);
        const activeRainCount = Math.min(rainCount, Math.max(75, Math.round(90 + effectivePrecipMm * 40)));
        const rainSlantX = Math.sin(windRad) * Math.min(0.32, weather.windSpeedKt * 0.012);
        const rainSlantZ = -Math.cos(windRad) * Math.min(0.32, weather.windSpeedKt * 0.012);
        rainMat.opacity = Math.min(0.68, 0.34 + effectivePrecipMm * 0.08);
        for (let i = 0; i < rainCount; i++) {
          const ro = rainOffsets[i];
          if (i < activeRainCount) {
            ro.y -= dt * (58 + effectivePrecipMm * 5);
            if (ro.y < -16) ro.y = 52;
            dummy.position.set(local.x + ro.x, aircraftY + ro.y, local.z + ro.z);
            dummy.rotation.set(rainSlantZ, 0, -rainSlantX);
            dummy.scale.set(1, 1, 1);
          } else {
            dummy.position.set(0, -10000, 0);
            dummy.scale.set(0.01, 0.01, 0.01);
          }
          dummy.updateMatrix();
          rainInst.setMatrixAt(i, dummy.matrix);
        }
        rainInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      unmountAllAirports();
      unmountAllGlobalLandmarks();
      for (const entry of tileMeshes.values()) {
        entry.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        entry.texture.dispose();
      }
      tileMeshes.clear();
      gpuBodyGeo.dispose();
      gpuWheelGeo.dispose();
      gpuBeaconGeo.dispose();
      gpuCableGeo.dispose();
      gpuYellowMat.dispose();
      gpuDarkMat.dispose();
      gpuCableMat.dispose();
      gpuBeaconMat.dispose();
      horizonGeo.dispose();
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
      sharedTaxiBlueLightMat.dispose();
      sharedRoadTex.dispose();
      sharedTaxiwayTex.dispose();
      sharedHoldShortTex.dispose();
      sharedTaxiwayMat.dispose();
      sharedHoldShortMat.dispose();
      sharedYellowLineMat.dispose();
      sharedGatePadTextures.forEach((t) => t.dispose());
      sharedGateSignTextures.forEach((t) => t.dispose());
      sharedGatePadMaterials.forEach((m) => m.dispose());
      sharedGateSignMaterials.forEach((m) => m.dispose());
      for (const mat of sharedTowerMaterials.values()) mat.dispose();
      sharedTowerMaterials.clear();
      sharedTowerTextures.forEach((t) => t.dispose());
    },
  };
}
