import type { MapBoundsWgs84 } from '../../api/types';

// FlySafe rejects rectangles much wider than a city view: a 6.5° square still
// answers, while 7° returns "Bad Request". Stay under the measured limit so a
// zoomed-out viewport hides the layer instead of repeating failing requests.
export const DJI_MAX_VIEW_SPAN_DEGREES = 6;

export function djiRequestBounds(bounds: MapBoundsWgs84): MapBoundsWgs84 | null {
  if (
    !Number.isFinite(bounds.west) ||
    !Number.isFinite(bounds.south) ||
    !Number.isFinite(bounds.east) ||
    !Number.isFinite(bounds.north)
  ) {
    return null;
  }
  const west = Math.max(bounds.west, -180);
  const east = Math.min(bounds.east, 180);
  const south = Math.max(bounds.south, -90);
  const north = Math.min(bounds.north, 90);
  if (west >= east || south >= north) return null;
  if (east - west > DJI_MAX_VIEW_SPAN_DEGREES || north - south > DJI_MAX_VIEW_SPAN_DEGREES) {
    return null;
  }
  return { west, south, east, north };
}
