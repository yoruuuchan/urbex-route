import { CapacitorHttp } from '@capacitor/core';
import type {
  AmapSdk,
  CoordinateInput,
  Gcj02,
  Poi,
  PoiPage,
  ReverseGeocode,
  RouteEstimate,
  RouteMode,
} from '../api/types';
import { ApiClientError } from '../api/client';
import { hasLocalAmapJsKey, isNativeApp, loadLocalAmapConfig } from './amapKeys';
import { loadAmapSdk } from './amapSdk';
import { gcj02ToWgs84, haversineMeters, toAmapGcj02 } from './coords';

async function getJson(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  if (isNativeApp()) {
    const res = await CapacitorHttp.get({
      url,
      connectTimeout: 8000,
      readTimeout: 10000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new ApiClientError(502, 'MAP_UPSTREAM_ERROR', `高德接口 HTTP ${res.status}`);
    }
    if (typeof res.data === 'string') {
      return JSON.parse(res.data) as Record<string, unknown>;
    }
    return (res.data ?? {}) as Record<string, unknown>;
  }

  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiClientError(502, 'MAP_UPSTREAM_ERROR', '浏览器无法直连高德 Web 服务，请在安卓 App 内使用');
  }
  if (!response.ok) {
    throw new ApiClientError(502, 'MAP_UPSTREAM_ERROR', `高德接口 HTTP ${response.status}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

function asNonEmptyString(val: unknown): string | null {
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string' && val[0].trim()) {
    return val[0].trim();
  }
  return null;
}

function parseAmapLocation(raw: unknown): { lng: number; lat: number } | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return null;
  }
  return { lng: parts[0], lat: parts[1] };
}

export async function searchPoiDirect(
  params: { q: string; region?: string; page?: number; pageSize?: number },
  signal?: AbortSignal,
): Promise<PoiPage> {
  const { webServiceKey } = loadLocalAmapConfig();
  if (!webServiceKey) {
    throw new ApiClientError(
      503,
      'MAP_NOT_CONFIGURED',
      '请先在「设置 → 高德地图 Key」填入 Web 服务 Key，即可直接搜索高德地点',
    );
  }
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 10;
  const qs = new URLSearchParams({
    key: webServiceKey,
    keywords: params.q,
    page: String(page),
    offset: String(pageSize),
    extensions: 'base',
  });
  if (params.region?.trim()) {
    qs.set('city', params.region.trim());
  }

  const data = await getJson(`https://restapi.amap.com/v3/place/text?${qs.toString()}`, signal);
  if (data.status !== '1') {
    const info = String(data.info || '高德 POI 搜索失败');
    if (info.includes('LIMIT') || info.includes('QPS')) {
      throw new ApiClientError(429, 'MAP_QUOTA_EXCEEDED', info);
    }
    throw new ApiClientError(502, 'MAP_UPSTREAM_ERROR', info);
  }

  const rawPois = Array.isArray(data.pois) ? (data.pois as Array<Record<string, unknown>>) : [];
  const items: Poi[] = [];
  for (const row of rawPois) {
    const loc = parseAmapLocation(row.location);
    if (!loc) continue;
    const wgs = gcj02ToWgs84(loc.lng, loc.lat);
    items.push({
      providerId: String(row.id || `${loc.lng},${loc.lat}`),
      name: asNonEmptyString(row.name) || '未命名地点',
      address: asNonEmptyString(row.address),
      province: asNonEmptyString(row.pname),
      city: asNonEmptyString(row.cityname),
      district: asNonEmptyString(row.adname),
      adcode: asNonEmptyString(row.adcode),
      coordinate: wgs,
      amapCoordinate: { lng: loc.lng, lat: loc.lat, coordinateSystem: 'GCJ02' },
    });
  }
  const totalCount = Number(data.count || 0);
  return {
    items,
    page,
    pageSize,
    hasMore: page * pageSize < totalCount,
  };
}

export async function reverseGeocodeDirect(
  coordinate: CoordinateInput,
  signal?: AbortSignal,
): Promise<ReverseGeocode> {
  const { webServiceKey } = loadLocalAmapConfig();
  if (!webServiceKey) {
    throw new ApiClientError(
      503,
      'MAP_NOT_CONFIGURED',
      '请先在「设置 → 高德地图 Key」填入 Web 服务 Key 以启用逆地理编码',
    );
  }
  const gcj = toAmapGcj02(coordinate);
  const qs = new URLSearchParams({
    key: webServiceKey,
    location: `${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}`,
    extensions: 'base',
  });
  const data = await getJson(`https://restapi.amap.com/v3/geocode/regeo?${qs.toString()}`, signal);
  if (data.status !== '1') {
    throw new ApiClientError(502, 'MAP_UPSTREAM_ERROR', String(data.info || '逆地理编码失败'));
  }
  const regeo = (data.regeocode ?? {}) as Record<string, unknown>;
  const comp = (regeo.addressComponent ?? {}) as Record<string, unknown>;
  const province = asNonEmptyString(comp.province);
  const city = asNonEmptyString(comp.city) ?? province;
  return {
    address: asNonEmptyString(regeo.formatted_address),
    province,
    city,
    district: asNonEmptyString(comp.district),
    adcode: asNonEmptyString(comp.adcode),
  };
}

function amapEstimate(distance: unknown, duration: unknown, lines: string[]): RouteEstimate | null {
  const meters = typeof distance === 'number' ? distance : Number(asNonEmptyString(distance) ?? NaN);
  const seconds = typeof duration === 'number' ? duration : Number(asNonEmptyString(duration) ?? NaN);
  if (!Number.isFinite(meters) || meters < 0 || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const transitLines = lines.map((line) => line.replace(/\(.*?\)/g, '').trim()).filter(Boolean);
  return {
    distanceMeters: Math.max(1, meters),
    durationSeconds: Math.max(60, seconds),
    transitLines: Array.from(new Set(transitLines)).slice(0, 4),
    source: 'amap',
  };
}

async function estimateViaWebService(
  key: string,
  mode: RouteMode,
  origin: Gcj02,
  destination: Gcj02,
  city: string,
  signal?: AbortSignal,
): Promise<RouteEstimate | null> {
  const query = new URLSearchParams({
    key,
    origin: `${origin.lng.toFixed(6)},${origin.lat.toFixed(6)}`,
    destination: `${destination.lng.toFixed(6)},${destination.lat.toFixed(6)}`,
  });
  if (mode === 'transit') query.set('city', city);
  if (mode !== 'walking') query.set('strategy', '0');

  const path = mode === 'transit' ? 'transit/integrated' : mode;
  const data = await getJson(`https://restapi.amap.com/v3/direction/${path}?${query}`, signal);
  if (data.status !== '1') return null;

  const route = data.route as Record<string, unknown> | undefined;
  if (mode !== 'transit') {
    const first = (route?.paths as Array<Record<string, unknown>> | undefined)?.[0];
    return first ? amapEstimate(first.distance, first.duration, []) : null;
  }

  const first = (route?.transits as Array<Record<string, unknown>> | undefined)?.[0];
  if (!first) return null;
  const lines: string[] = [];
  const segments = (first.segments as Array<Record<string, unknown>> | undefined) ?? [];
  for (const segment of segments) {
    const bus = segment.bus as Record<string, unknown> | undefined;
    for (const line of (bus?.buslines as Array<Record<string, unknown>> | undefined) ?? []) {
      const name = asNonEmptyString(line.name);
      if (name) lines.push(name);
    }
  }
  return amapEstimate(first.distance, first.duration, lines);
}

type AmapTransferPlan = {
  time: number;
  distance: number;
  segments?: Array<{ transit?: { lines?: Array<{ name?: string }> } }>;
};

function waitForAmap<T>(start: (complete: (result: T) => void) => void, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const cancel = () => finish(() => reject(signal?.reason));
    const timeout = window.setTimeout(() => finish(() => reject(new Error('高德公交算路超时'))), 10000);
    function finish(settle: () => void) {
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      settle();
    }
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      start((result) => finish(() => resolve(result)));
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

async function loadTransitEstimator(sdk: AmapSdk, city: string, signal?: AbortSignal) {
  const amap = await loadAmapSdk(sdk);
  await waitForAmap<void>((complete) => amap.plugin('AMap.Transfer', complete), signal);
  const transfer = new amap.Transfer({ city, policy: amap.TransferPolicy.LEAST_TIME });
  return (origin: Gcj02, destination: Gcj02) => waitForAmap<RouteEstimate | null>((complete) => {
    transfer.search(
      new amap.LngLat(origin.lng, origin.lat),
      new amap.LngLat(destination.lng, destination.lat),
      (status: string, result?: { plans?: AmapTransferPlan[] }) => {
        const first = status === 'complete' ? result?.plans?.[0] : undefined;
        if (!first) {
          complete(null);
          return;
        }
        const lines = first.segments?.flatMap((segment) => (
          segment.transit?.lines?.flatMap((line) => line.name ? [line.name] : []) ?? []
        )) ?? [];
        complete(amapEstimate(first.distance, first.time, lines));
      },
    );
  }, signal);
}

function estimateOffline(mode: RouteMode, origin: Gcj02, destination: Gcj02): RouteEstimate {
  const straightMeters = Math.max(50, haversineMeters(origin, destination));
  const roadMeters = Math.round(straightMeters * 1.28);
  const speedMps = mode === 'walking' ? 1.25 : mode === 'driving' ? 8.8 : 5.2;
  const overhead = mode === 'transit' ? 480 : 90;
  return {
    distanceMeters: roadMeters,
    durationSeconds: Math.max(120, Math.round(roadMeters / speedMps) + overhead),
    transitLines: [],
    source: 'offline',
  };
}

export function createRouteLegEstimator(
  mode: RouteMode,
  city: string,
  serverSdk: AmapSdk | null,
  signal?: AbortSignal,
) {
  const config = loadLocalAmapConfig();
  const sdk: AmapSdk | null = hasLocalAmapJsKey(config)
    ? { version: '2.0', key: config.webJsKey, securityProxyPath: '/_AMapService' }
    : serverSdk;
  let transitEstimator: Promise<Awaited<ReturnType<typeof loadTransitEstimator>> | null> | undefined;

  return async (origin: Gcj02, destination: Gcj02): Promise<RouteEstimate> => {
    signal?.throwIfAborted();
    if (config.webServiceKey) {
      const estimate = await estimateViaWebService(
        config.webServiceKey, mode, origin, destination, city, signal,
      ).catch(() => null);
      signal?.throwIfAborted();
      if (estimate) return estimate;
    }

    if (mode === 'transit' && sdk) {
      transitEstimator ??= loadTransitEstimator(sdk, city, signal).catch(() => null);
      const estimateTransit = await transitEstimator;
      const estimate = await estimateTransit?.(origin, destination).catch(() => null);
      signal?.throwIfAborted();
      if (estimate) return estimate;
    }

    return estimateOffline(mode, origin, destination);
  };
}
