/**
 * SharpMap API / BruTile GlobalSphericalMercator (EPSG:3857) Tile & WMS BBOX Engine
 *
 * Converts Web Mercator XYZ tile indices into exact EPSG:3857 metric bounding boxes
 * compatible with SharpMap WMS (`GetMap`) and SharpMap/BruTile `HttpTileSource` endpoints.
 */

export interface Epsg3857Bbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const WEB_MERCATOR_HALF_WORLD_M = 20037508.342789244;

/** Convert XYZ tile coordinates (z, x, y) into an exact EPSG:3857 metric bounding box for SharpMap WMS */
export function tileToEpsg3857Bbox(z: number, x: number, y: number): Epsg3857Bbox {
  const numTiles = Math.pow(2, z);
  const tileSpanM = (WEB_MERCATOR_HALF_WORLD_M * 2) / numTiles;
  const minX = -WEB_MERCATOR_HALF_WORLD_M + x * tileSpanM;
  const maxX = minX + tileSpanM;
  const maxY = WEB_MERCATOR_HALF_WORLD_M - y * tileSpanM;
  const minY = maxY - tileSpanM;
  return { minX, minY, maxX, maxY };
}

/**
 * Resolve a SharpMap API upstream URL for tile (z, x, y):
 * - Supports SharpMap BruTile XYZ templates (`{z}`, `{x}`, `{y}`)
 * - Supports SharpMap WMS `GetMap` templates (`{bbox}`, `{minx}`, `{miny}`, `{maxx}`, `{maxy}`)
 * - Appends `?SERVICE=WMS&REQUEST=GetMap&SRS=EPSG:3857&BBOX=...` if a bare SharpMap WMS base URL is supplied
 */
export function buildSharpMapTileUrl(
  sharpMapApiUrl: string,
  z: number,
  x: number,
  y: number,
  apiKey = '',
): string {
  const trimmed = sharpMapApiUrl.trim();
  const bbox = tileToEpsg3857Bbox(z, x, y);
  const bboxStr = `${bbox.minX.toFixed(4)},${bbox.minY.toFixed(4)},${bbox.maxX.toFixed(4)},${bbox.maxY.toFixed(4)}`;

  let url: string;
  if (trimmed.includes('{z}') || trimmed.includes('{x}') || trimmed.includes('{y}')) {
    url = trimmed
      .replace(/\{z\}/gi, String(z))
      .replace(/\{x\}/gi, String(x))
      .replace(/\{y\}/gi, String(y));
  } else if (trimmed.includes('{bbox}') || trimmed.includes('{minx}')) {
    url = trimmed
      .replace(/\{bbox\}/gi, bboxStr)
      .replace(/\{minx\}/gi, bbox.minX.toFixed(4))
      .replace(/\{miny\}/gi, bbox.minY.toFixed(4))
      .replace(/\{maxx\}/gi, bbox.maxX.toFixed(4))
      .replace(/\{maxy\}/gi, bbox.maxY.toFixed(4));
  } else {
    const sep = trimmed.includes('?') ? '&' : '?';
    url = `${trimmed}${sep}SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=satellite&STYLES=&FORMAT=image/jpeg&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bboxStr}`;
  }

  if (apiKey && !url.includes('key=') && !url.includes('apikey=')) {
    const sep = url.includes('?') ? '&' : '?';
    url = `${url}${sep}apikey=${encodeURIComponent(apiKey)}`;
  }
  return url;
}

/**
 * Standard SharpMap / BruTile GlobalSphericalMercator public satellite fallback URL
 * (matches the canonical SharpMap `HttpTileSource(new GlobalSphericalMercator(0, 19), ...)` layer).
 */
export function buildBruTileSatelliteFallbackUrl(z: number, x: number, y: number): string {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}
