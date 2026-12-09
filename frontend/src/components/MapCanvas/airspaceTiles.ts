import type { Wgs84 } from '../../api/types';

export const AIRSPACE_TILE_BASE_URL = 'https://wherecanfly.com/static/airspace_png_tiles';
export const AIRSPACE_MIN_ZOOM = 6;
export const AIRSPACE_MAX_NATIVE_ZOOM = 13;

const MERCATOR_LAT_LIMIT = 85.0511287798;

interface AirspaceTile {
  z: number;
  x: number;
  y: number;
}

export function* visibleAirspaceTiles(zoom: number, southwest: Wgs84, northeast: Wgs84) {
  // Overzoom the last available tiles when inspecting a place at street level.
  const z = Math.min(Math.round(zoom), AIRSPACE_MAX_NATIVE_ZOOM);
  if (z < AIRSPACE_MIN_ZOOM) return;

  const size = 2 ** z;
  const tileX = (lng: number) => (lng + 180) / 360 * size;
  const tileY = (lat: number) => {
    const clamped = Math.max(-MERCATOR_LAT_LIMIT, Math.min(MERCATOR_LAT_LIMIT, lat));
    return (1 - Math.asinh(Math.tan(clamped * Math.PI / 180)) / Math.PI) / 2 * size;
  };
  const firstX = Math.floor(tileX(southwest.lng));
  const east = northeast.lng < southwest.lng ? northeast.lng + 360 : northeast.lng;
  const lastX = Math.min(Math.ceil(tileX(east)) - 1, firstX + size - 1);
  const firstY = Math.max(0, Math.floor(tileY(northeast.lat)));
  const lastY = Math.min(size - 1, Math.ceil(tileY(southwest.lat)) - 1);

  for (let column = firstX; column <= lastX; column += 1) {
    const x = ((column % size) + size) % size;
    for (let y = firstY; y <= lastY; y += 1) {
      yield { z, x, y };
    }
  }
}

export function airspaceTileBounds({ z, x, y }: AirspaceTile) {
  const size = 2 ** z;
  const longitude = (column: number) => column / size * 360 - 180;
  const latitude = (row: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / size))) * 180 / Math.PI;

  return {
    west: longitude(x),
    south: latitude(y + 1),
    east: longitude(x + 1),
    north: latitude(y),
  };
}
