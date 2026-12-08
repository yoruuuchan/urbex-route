import { Capacitor } from '@capacitor/core';

export type PreferredMapEngine = 'auto' | 'open' | 'amap';

export interface LocalAmapConfig {
  webJsKey: string;
  securityJsCode: string;
  webServiceKey: string;
  preferredEngine: PreferredMapEngine;
  remoteGatewayUrl: string;
}

const STORAGE_KEY = 'urbex-local-amap-config-v1';
const DEFAULT_REMOTE_GATEWAY =
  (import.meta.env.VITE_GATEWAY_URL as string | undefined)?.trim() ||
  'https://urbex.yoru-and-akari.dev';

const ENV_WEB_JS_KEY = (import.meta.env.VITE_AMAP_WEB_JS_KEY as string | undefined)?.trim() || '';
const ENV_SECURITY_CODE =
  (import.meta.env.VITE_AMAP_WEB_JS_SECURITY_CODE as string | undefined)?.trim() || '';
const ENV_WEB_SERVICE_KEY =
  (import.meta.env.VITE_AMAP_WEB_SERVICE_KEY as string | undefined)?.trim() || '';

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function loadLocalAmapConfig(): LocalAmapConfig {
  const defaults: LocalAmapConfig = {
    webJsKey: ENV_WEB_JS_KEY,
    securityJsCode: ENV_SECURITY_CODE,
    webServiceKey: ENV_WEB_SERVICE_KEY,
    preferredEngine: 'auto',
    remoteGatewayUrl: DEFAULT_REMOTE_GATEWAY,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<LocalAmapConfig>;
    return {
      webJsKey: typeof parsed.webJsKey === 'string' && parsed.webJsKey.trim()
        ? parsed.webJsKey.trim()
        : defaults.webJsKey,
      securityJsCode: typeof parsed.securityJsCode === 'string' && parsed.securityJsCode.trim()
        ? parsed.securityJsCode.trim()
        : defaults.securityJsCode,
      webServiceKey: typeof parsed.webServiceKey === 'string' && parsed.webServiceKey.trim()
        ? parsed.webServiceKey.trim()
        : defaults.webServiceKey,
      preferredEngine:
        parsed.preferredEngine === 'open' || parsed.preferredEngine === 'amap'
          ? parsed.preferredEngine
          : 'auto',
      remoteGatewayUrl:
        typeof parsed.remoteGatewayUrl === 'string' && parsed.remoteGatewayUrl.trim()
          ? parsed.remoteGatewayUrl.trim().replace(/\/+$/, '')
          : defaults.remoteGatewayUrl,
    };
  } catch {
    return defaults;
  }
}

export function saveLocalAmapConfig(next: Partial<LocalAmapConfig>): LocalAmapConfig {
  const merged: LocalAmapConfig = {
    ...loadLocalAmapConfig(),
    ...next,
  };
  merged.webJsKey = merged.webJsKey.trim();
  merged.securityJsCode = merged.securityJsCode.trim();
  merged.webServiceKey = merged.webServiceKey.trim();
  merged.remoteGatewayUrl = (merged.remoteGatewayUrl || DEFAULT_REMOTE_GATEWAY)
    .trim()
    .replace(/\/+$/, '');
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
  return merged;
}

export function hasLocalAmapJsKey(cfg: LocalAmapConfig = loadLocalAmapConfig()): boolean {
  return Boolean(cfg.webJsKey && cfg.securityJsCode);
}

export function hasLocalAmapWebServiceKey(cfg: LocalAmapConfig = loadLocalAmapConfig()): boolean {
  return Boolean(cfg.webServiceKey);
}

/**
 * Resolve remote gateway base URL for stateless endpoints (/api/v1/feedback, /api/v1/links/parse).
 * - Native Android APK: calls configured remoteGatewayUrl (default https://urbex.yoru-and-akari.dev)
 * - Web browser: uses same-origin ('') so online Demo & local dev proxy seamlessly
 */
export function resolveGatewayBaseUrl(): string {
  if (isNativeApp()) {
    return loadLocalAmapConfig().remoteGatewayUrl || DEFAULT_REMOTE_GATEWAY;
  }
  return '';
}
