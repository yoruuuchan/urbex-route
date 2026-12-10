import type { AmapSdk } from '../api/types';
import { loadLocalAmapConfig } from './amapKeys';

declare global {
  interface Window {
    _AMapSecurityConfig?: {
      serviceHost?: string;
      securityJsCode?: string;
    };
    AMap?: any;
  }
}

const sdkLoadCache = new Map<string, Promise<any>>();

export function loadAmapSdk(sdk: AmapSdk): Promise<any> {
  const localCfg = loadLocalAmapConfig();
  const useClientSecurityCode = Boolean(
    localCfg.webJsKey && localCfg.securityJsCode && localCfg.webJsKey === sdk.key,
  );
  const cacheKey = `${sdk.version}:${sdk.key}:${useClientSecurityCode ? 'direct' : sdk.securityProxyPath}`;
  const existing = sdkLoadCache.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise((resolve, reject) => {
    if (window.AMap) {
      resolve(window.AMap);
      return;
    }

    // Use direct client securityJsCode when user configured their own local Key (Android APK / local mode);
    // otherwise use same-origin server security proxy (/_AMapService) for hosted Demo / self-host.
    if (useClientSecurityCode) {
      window._AMapSecurityConfig = {
        securityJsCode: localCfg.securityJsCode,
      };
    } else if (sdk.securityProxyPath) {
      window._AMapSecurityConfig = {
        serviceHost: `${window.location.origin}${sdk.securityProxyPath}`,
      };
    }

    const script = document.createElement('script');
    const plugins = 'AMap.MarkerCluster';
    script.src = `https://webapi.amap.com/maps?v=${encodeURIComponent(sdk.version)}&key=${encodeURIComponent(sdk.key)}&plugin=${plugins}`;
    script.async = true;

    const timer = window.setTimeout(() => {
      sdkLoadCache.delete(cacheKey);
      reject(new Error('高德 JS SDK 加载超时'));
    }, 10000);

    script.onload = () => {
      window.clearTimeout(timer);
      if (window.AMap) {
        resolve(window.AMap);
      } else {
        sdkLoadCache.delete(cacheKey);
        reject(new Error('高德 JS SDK 未正确初始化'));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      sdkLoadCache.delete(cacheKey);
      reject(new Error('高德 JS SDK 脚本加载失败'));
    };
    document.head.appendChild(script);
  });

  sdkLoadCache.set(cacheKey, promise);
  return promise;
}
