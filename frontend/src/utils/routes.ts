import type { CoordinateInput, PlaceSummary, RouteLocation, RouteMode } from '../api/types';
import { wgs84ToGcj02Display } from './format';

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

export function getCurrentRouteLocation(): Promise<RouteLocation> {
  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new Error('无法获取当前位置，请选择出发点'));
    if (!navigator.geolocation) {
      unavailable();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(pinRouteLocation('当前位置', {
        lng: coords.longitude,
        lat: coords.latitude,
        coordinateSystem: 'WGS84',
      })),
      unavailable,
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 0 },
    );
  });
}

export function formatRouteDuration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} 分钟`;
  return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours} 小时`;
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
