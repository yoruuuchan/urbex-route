import { CapacitorHttp } from '@capacitor/core';
import type {
  CoordinateInput,
  Poi,
  PoiPage,
  ReverseGeocode,
  RouteLeg,
  RouteMode,
} from '../api/types';

type RouteEstimate = NonNullable<RouteLeg['estimate']>;
import { ApiClientError } from '../api/client';
import { isNativeApp, loadLocalAmapConfig } from './amapKeys';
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

/**
 * Estimate a single route leg via Amap Web Service REST API when key is configured,
 * or fall back to an honest geometric distance + typical speed estimate offline/without key.
 */
export async function estimateRouteLegDirect(
  mode: RouteMode,
  originGcj: { lng: number; lat: number },
  destGcj: { lng: number; lat: number },
  cityHint: string | null,
  signal?: AbortSignal,
): Promise<RouteEstimate> {
  const { webServiceKey } = loadLocalAmapConfig();
  const originStr = `${originGcj.lng.toFixed(6)},${originGcj.lat.toFixed(6)}`;
  const destStr = `${destGcj.lng.toFixed(6)},${destGcj.lat.toFixed(6)}`;

  if (webServiceKey) {
    try {
      if (mode === 'walking') {
        const qs = new URLSearchParams({ key: webServiceKey, origin: originStr, destination: destStr });
        const data = await getJson(`https://restapi.amap.com/v3/direction/walking?${qs.toString()}`, signal);
        const paths = ((data.route as Record<string, unknown> | undefined)?.paths as Array<Record<string, unknown>> | undefined) ?? [];
        if (data.status === '1' && paths.length > 0) {
          return {
            distanceMeters: Math.max(1, Number(paths[0].distance || 0)),
            durationSeconds: Math.max(60, Number(paths[0].duration || 0)),
            transitLines: [],
          };
        }
      } else if (mode === 'driving') {
        const qs = new URLSearchParams({ key: webServiceKey, origin: originStr, destination: destStr, strategy: '0' });
        const data = await getJson(`https://restapi.amap.com/v3/direction/driving?${qs.toString()}`, signal);
        const paths = ((data.route as Record<string, unknown> | undefined)?.paths as Array<Record<string, unknown>> | undefined) ?? [];
        if (data.status === '1' && paths.length > 0) {
          return {
            distanceMeters: Math.max(1, Number(paths[0].distance || 0)),
            durationSeconds: Math.max(60, Number(paths[0].duration || 0)),
            transitLines: [],
          };
        }
      } else {
        const qs = new URLSearchParams({
          key: webServiceKey,
          origin: originStr,
          destination: destStr,
          city: cityHint || '重庆',
          strategy: '0',
        });
        const data = await getJson(
          `https://restapi.amap.com/v3/direction/transit/integrated?${qs.toString()}`,
          signal,
        );
        const transits = ((data.route as Record<string, unknown> | undefined)?.transits as Array<Record<string, unknown>> | undefined) ?? [];
        if (data.status === '1' && transits.length > 0) {
          const first = transits[0];
          const lines: string[] = [];
          const segments = (first.segments as Array<Record<string, unknown>> | undefined) ?? [];
          for (const seg of segments) {
            const buslines = ((seg.bus as Record<string, unknown> | undefined)?.buslines as Array<Record<string, unknown>> | undefined) ?? [];
            for (const line of buslines) {
              const name = asNonEmptyString(line.name);
              if (name) lines.push(name.replace(/\(.*?\)/g, '').trim());
            }
          }
          return {
            distanceMeters: Math.max(1, Number(first.distance || 0)),
            durationSeconds: Math.max(60, Number(first.duration || 0)),
            transitLines: Array.from(new Set(lines)).slice(0, 4),
          };
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fall through to offline geometric estimate if Amap request fails
    }
  }

  // Offline / no-key geometric estimate (clearly usable without server or key)
  const straightMeters = Math.max(50, haversineMeters(originGcj, destGcj));
  const roadMeters = Math.round(straightMeters * 1.28);
  const speedMps = mode === 'walking' ? 1.25 : mode === 'driving' ? 8.8 : 5.2;
  const overhead = mode === 'transit' ? 480 : 90;
  return {
    distanceMeters: roadMeters,
    durationSeconds: Math.max(120, Math.round(roadMeters / speedMps) + overhead),
    transitLines: mode === 'transit' ? ['离线直线估算（填高德 Key 解锁真实公交）'] : [],
  };
}
