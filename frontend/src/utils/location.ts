import { Geolocation } from '@capacitor/geolocation';
import type { Wgs84 } from '../api/types';
import { isNativeApp } from '../local/amapKeys';

const USABLE_ACCURACY_METERS = 150;
const LOCATION_TIMEOUT_MS = 10000;

export interface DeviceLocation {
  coordinate: Wgs84;
  accuracy: number;
}

/**
 * Fast, silent, non-blocking location lookup used by the orbital Earth-to-FPV dive.
 * Returns null cleanly if permission is missing, insecure context, or lookup exceeds timeoutMs.
 */
export async function getQuickLocationSilent(timeoutMs = 1100): Promise<Wgs84 | null> {
  if (isNativeApp()) {
    try {
      const perms = await Geolocation.checkPermissions();
      if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') return null;
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 60_000,
      });
      const { longitude, latitude } = pos.coords;
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
      return { lng: longitude, lat: latitude, coordinateSystem: 'WGS84' };
    } catch {
      return null;
    }
  }

  if (typeof window === 'undefined' || !window.isSecureContext || !navigator.geolocation) {
    return null;
  }

  // Only auto-probe silently if permission is already granted (avoid blocking the dive with a browser prompt).
  try {
    if (navigator.permissions?.query) {
      const state = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (state.state !== 'granted') return null;
    }
  } catch {
    // Permissions API unsupported; proceed with short timeout
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: Wgs84 | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => done(null), timeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (
            Number.isFinite(coords.longitude) &&
            Number.isFinite(coords.latitude) &&
            Math.abs(coords.latitude) <= 90 &&
            Math.abs(coords.longitude) <= 180
          ) {
            done({ lng: coords.longitude, lat: coords.latitude, coordinateSystem: 'WGS84' });
          } else {
            done(null);
          }
        },
        () => done(null),
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: timeoutMs },
      );
    } catch {
      done(null);
    }
  });
}

export async function getPreciseLocation(): Promise<DeviceLocation> {
  if (isNativeApp()) {
    try {
      const perms = await Geolocation.checkPermissions();
      if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          throw new Error('定位权限未授予，请在系统应用权限中开启位置权限，或在地图上选点');
        }
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: LOCATION_TIMEOUT_MS,
        maximumAge: 3000,
      });
      const { longitude, latitude, accuracy } = pos.coords;
      return {
        coordinate: { lng: longitude, lat: latitude, coordinateSystem: 'WGS84' },
        accuracy: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 25,
      };
    } catch (err) {
      if (err instanceof Error && err.message) {
        throw err;
      }
      throw new Error('设备定位暂时不可用，请确认系统定位已开启，或在地图上选点');
    }
  }

  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(new Error('定位需要通过 HTTPS 或本机地址访问，请在地图上选点'));
      return;
    }
    const geolocation = navigator.geolocation;
    if (!geolocation) {
      reject(new Error('这个浏览器没有提供定位功能，请在地图上选点'));
      return;
    }

    let best: DeviceLocation | null = null;
    let watchId: number | undefined;
    let finished = false;
    const timer = window.setTimeout(() => finish(), LOCATION_TIMEOUT_MS);

    function finish(message?: string) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      if (watchId !== undefined) geolocation.clearWatch(watchId);
      if (best && best.accuracy <= USABLE_ACCURACY_METERS) {
        resolve(best);
      } else if (best) {
        const radius =
          best.accuracy >= 1000
            ? `${(best.accuracy / 1000).toFixed(1)} 公里`
            : `${Math.ceil(best.accuracy)} 米`;
        reject(new Error(`设备回报的定位精度约 ${radius}，请到开阔处重试或在地图上选点`));
      } else {
        reject(new Error(message ?? '设备暂时没有提供可用位置，请检查系统定位或在地图上选点'));
      }
    }

    try {
      watchId = geolocation.watchPosition(
        ({ coords }) => {
          const { accuracy, latitude, longitude } = coords;
          if (
            !Number.isFinite(accuracy) ||
            accuracy <= 0 ||
            !Number.isFinite(latitude) ||
            Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) ||
            Math.abs(longitude) > 180
          ) {
            return;
          }
          if (!best || accuracy < best.accuracy) {
            best = {
              accuracy,
              coordinate: { lng: longitude, lat: latitude, coordinateSystem: 'WGS84' },
            };
          }
          if (accuracy <= USABLE_ACCURACY_METERS) finish();
        },
        (failure) => {
          if (failure.code === 1) finish('定位权限不可用，请检查系统和站点权限，或在地图上选点');
          if (failure.code === 3) finish();
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: LOCATION_TIMEOUT_MS },
      );
      if (finished) geolocation.clearWatch(watchId);
    } catch {
      finish('设备定位未启动，请检查系统定位或在地图上选点');
    }
  });
}
