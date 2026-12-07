import type { CoordinateInput, PlaceSummary, RouteLocation, RouteMode } from '../api/types';
import { wgs84ToGcj02Display } from './format';
import { getPreciseLocation } from './location';

export const ROUTE_STOP_LIMIT = 16;

export const ROUTE_MODE_LABELS: Record<RouteMode, string> = {
  transit: '公交 / 地铁',
  walking: '步行',
  driving: '驾车 / 打车',
};

const AMAP_TRAVEL_MODES: Record<RouteMode, string> = {
  transit: 'bus',
  walking: 'walk',
  driving: 'car',
};

export function placeRouteLocation(place: PlaceSummary): RouteLocation {
  return {
    endpoint: { kind: 'place', placeId: place.id },
    name: place.name,
    amapCoordinate: place.amapCoordinate,
  };
}

export function pinRouteLocation(name: string, coordinate: CoordinateInput): RouteLocation {
  const [lng, lat] = coordinate.coordinateSystem === 'WGS84'
    ? wgs84ToGcj02Display(coordinate.lng, coordinate.lat)
    : [coordinate.lng, coordinate.lat];
  return {
    endpoint: { kind: 'pin', name, coordinate },
    name,
    amapCoordinate: { lng, lat, coordinateSystem: 'GCJ02' },
  };
}

export async function getCurrentRouteLocation(): Promise<RouteLocation> {
  const { coordinate } = await getPreciseLocation();
  return pinRouteLocation('当前位置', coordinate);
}

export function formatRouteDuration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} 分钟`;
  return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours} 小时`;
}

function distanceOrder(a: NonNullable<RouteLocation['amapCoordinate']>, b: NonNullable<RouteLocation['amapCoordinate']>) {
  const rad = Math.PI / 180;
  const lat = Math.sin((a.lat - b.lat) * rad / 2);
  const lng = Math.sin((a.lng - b.lng) * rad / 2);
  return lat * lat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * lng * lng;
}

export function suggestStopOrder(origin: RouteLocation, stops: RouteLocation[]): RouteLocation[] {
  let nextFrom = origin.amapCoordinate;
  if (!nextFrom) return stops;
  const available = stops.flatMap((stop) => stop.amapCoordinate
    ? [{ stop, position: stop.amapCoordinate }]
    : []);
  const suggestion: RouteLocation[] = [];
  while (available.length) {
    let closest = 0;
    for (let index = 1; index < available.length; index += 1) {
      if (distanceOrder(nextFrom, available[index].position) <
        distanceOrder(nextFrom, available[closest].position)) closest = index;
    }
    const [next] = available.splice(closest, 1);
    suggestion.push(next.stop);
    nextFrom = next.position;
  }
  let index = 0;
  return stops.map((stop) => stop.amapCoordinate ? suggestion[index++] : stop);
}

export function amapNavigationUrl(
  origin: RouteLocation,
  destination: RouteLocation,
  mode: RouteMode,
): string | null {
  if (!origin.amapCoordinate || !destination.amapCoordinate) return null;
  const point = ({ lng, lat }: NonNullable<RouteLocation['amapCoordinate']>, label: string) =>
    `${lng.toFixed(6)},${lat.toFixed(6)},${label.replaceAll(',', '，')}`;
  const uri = new URL('https://uri.amap.com/navigation');
  uri.search = new URLSearchParams({
    from: point(origin.amapCoordinate, origin.name),
    to: point(destination.amapCoordinate, destination.name),
    mode: AMAP_TRAVEL_MODES[mode],
    src: 'urbex-route',
    callnative: '1',
  }).toString();
  return uri.href;
}
