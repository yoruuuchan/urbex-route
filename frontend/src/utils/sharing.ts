import type { Gcj02, PlaceSummary, RouteDetail } from '../api/types';
import { ROUTE_MODE_LABELS } from './routes';

function markerUrl(name: string, coordinate: Gcj02): string {
  const link = new URL('https://uri.amap.com/marker');
  link.search = new URLSearchParams({
    position: `${coordinate.lng.toFixed(6)},${coordinate.lat.toFixed(6)}`,
    name,
    src: 'urbex-route',
    callnative: '1',
  }).toString();
  return link.href;
}

async function shareText(title: string, content: string, fileName: string): Promise<string | null> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text: content });
      return '已打开分享';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null;
    }
  }
  try {
    await navigator.clipboard.writeText(content);
    return '分享内容已复制';
  } catch {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return '分享内容已保存为文本';
  }
}

export function sharePlace(place: PlaceSummary): Promise<string | null> {
  return shareText(place.name, [
    place.name, place.address, markerUrl(place.name, place.amapCoordinate),
  ].filter(Boolean).join('\n'), '地点分享.txt');
}

export function shareTrip(trip: RouteDetail): Promise<string | null> {
  const stops = trip.stops.filter((stop) => stop.amapCoordinate !== null);
  const origin = trip.origin.amapCoordinate
    ? [`起点 ${trip.origin.name}`, markerUrl(trip.origin.name, trip.origin.amapCoordinate)]
    : [];
  const finish = trip.draft.endKind !== 'last_stop' && trip.destination?.amapCoordinate
    ? [`终点 ${trip.destination.name}`, markerUrl(trip.destination.name, trip.destination.amapCoordinate)]
    : [];
  return shareText(trip.name, [
    trip.name, ROUTE_MODE_LABELS[trip.draft.mode], ...origin,
    ...stops.flatMap((stop, index) => [
      `${index + 1}. ${stop.name}`, markerUrl(stop.name, stop.amapCoordinate!),
    ]),
    ...finish,
  ].join('\n'), '路线分享.txt');
}
