import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { AmapSdk, CoordinateInput, MapLayerMode, PlaceSummary } from '../../api/types';
import { loadLocalAmapConfig } from '../../local/amapKeys';
import { gcj02ToWgs84, wgs84ToGcj02 } from '../../local/coords';
import { AIRSPACE_TILE_BASE_URL, airspaceTileBounds, visibleAirspaceTiles } from './airspaceTiles';
import { djiRequestBounds } from './djiZones';
import type { MapCameraHandle, MapCanvasCommonProps } from './FallbackCanvasMap';
import { buildMarkerSvgHtml, getMarkerVisual } from './markerStyle';

declare global {
  interface Window {
    _AMapSecurityConfig?: {
      serviceHost?: string;
      securityJsCode?: string;
    };
    AMap?: any;
  }
}

interface AmapViewProps extends MapCanvasCommonProps {
  sdk: AmapSdk;
  mapLayerMode: MapLayerMode;
  airspaceOverlayEnabled: boolean;
  onSdkError: (reason: string) => void;
  onGeolocateResult?: (coord: CoordinateInput) => void;
}

const sdkLoadCache = new Map<string, Promise<any>>();

function loadAmapSdk(sdk: AmapSdk): Promise<any> {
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeScaleFromMap(map: any): string {
  try {
    const zoom = map.getZoom();
    const center = map.getCenter();
    const lat = center ? center.getLat() : 29.55;
    const metersPerPx = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
    const raw = metersPerPx * 84;
    const steps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
    let best = steps[0];
    for (const s of steps) {
      if (s <= raw * 1.25) best = s;
    }
    return best >= 1000 ? `${best / 1000} km` : `${best} m`;
  } catch {
    return '1 km';
  }
}

export const AmapView = forwardRef<MapCameraHandle, AmapViewProps>(function AmapView(
  {
    sdk,
    mapLayerMode,
    airspaceOverlayEnabled,
    places,
    selectedPlaceId,
    basketIds,
    pickMode,
    draftPin,
    userLocation,
    routeOverlay,
    distanceOverlay,
    theme,
    isMobile,
    rightInsetPx,
    bottomInsetPx,
    onSelectPlace,
    onClearSelection,
    onMapPick,
    onScaleChange,
    onSdkError,
  },
  ref,
) {
  const { key: sdkKey, version: sdkVersion, securityProxyPath } = sdk;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<any>(null);
  const clusterRef = useRef<any>(null);
  const selectedMarkerRef = useRef<any>(null);
  const draftMarkerRef = useRef<any>(null);
  const userOverlaysRef = useRef<any[]>([]);
  const routeOverlaysRef = useRef<any[]>([]);
  const distanceOverlaysRef = useRef<any[]>([]);
  const satelliteLayerRef = useRef<any>(null);
  const roadNetLayerRef = useRef<any>(null);
  const trafficLayerRef = useRef<any>(null);
  const stopAirspaceOverlayRef = useRef<(() => void) | null>(null);
  const stopDjiOverlayRef = useRef<(() => void) | null>(null);
  const hasFittedRef = useRef(false);

  const pickModeRef = useRef(pickMode);
  pickModeRef.current = pickMode;
  const insetRef = useRef({ isMobile, rightInsetPx, bottomInsetPx });
  insetRef.current = { isMobile, rightInsetPx, bottomInsetPx };
  const callbacksRef = useRef({ onSelectPlace, onClearSelection, onMapPick, onScaleChange });
  callbacksRef.current = { onSelectPlace, onClearSelection, onMapPick, onScaleChange };

  useImperativeHandle(ref, () => ({
    flyTo: (lng: number, lat: number, zoom?: number) => {
      if (!map) return;
      const targetZoom = zoom ?? Math.max(map.getZoom(), 14.2);
      map.setZoomAndCenter(targetZoom, [lng, lat], true);
      const { isMobile: mob, rightInsetPx: rIn, bottomInsetPx: bIn } = insetRef.current;
      if (!mob && rIn > 0) {
        map.panBy(-Math.round(rIn / 2), 0, 220);
      } else if (mob && bIn > 0) {
        map.panBy(0, -Math.round(bIn / 2), 220);
      }
    },
    zoomIn: () => {
      map?.zoomIn();
    },
    zoomOut: () => {
      map?.zoomOut();
    },
    fitPlaces: (list: PlaceSummary[]) => {
      const AMap = window.AMap;
      if (!map || !AMap || list.length === 0) return;
      if (list.length === 1) {
        const c = list[0].amapCoordinate;
        map.setZoomAndCenter(14.5, [c.lng, c.lat]);
        return;
      }
      const lngs = list.map((p) => p.amapCoordinate.lng);
      const lats = list.map((p) => p.amapCoordinate.lat);
      const bounds = new AMap.Bounds(
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      );
      const { isMobile: mob, rightInsetPx: rIn, bottomInsetPx: bIn } = insetRef.current;
      map.setBounds(bounds, false, [90, mob ? 72 : rIn + 90, mob ? bIn + 80 : 90, 90]);
    },
    fitCoordinates: (coords: Array<{ lng: number; lat: number }>) => {
      const AMap = window.AMap;
      if (!map || !AMap || coords.length === 0) return;
      if (coords.length === 1) {
        map.setZoomAndCenter(14.5, [coords[0].lng, coords[0].lat]);
        return;
      }
      const lngs = coords.map((p) => p.lng);
      const lats = coords.map((p) => p.lat);
      const bounds = new AMap.Bounds(
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      );
      const { isMobile: mob, rightInsetPx: rIn, bottomInsetPx: bIn } = insetRef.current;
      map.setBounds(bounds, false, [90, mob ? 72 : rIn + 90, mob ? bIn + 80 : 90, 90]);
    },
  }));

  // Initialize Amap instance
  useEffect(() => {
    let cancelled = false;
    let instance: any;
    let pressTimer: number | null = null;
    let pressMoved = false;

    loadAmapSdk({ key: sdkKey, version: sdkVersion, securityProxyPath })
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        const map = new AMap.Map(containerRef.current, {
          zoom: 12.5,
          center: [106.5715, 29.5473],
          viewMode: '2D',
          mapStyle: theme === 'yoru' ? 'amap://styles/darkblue' : 'amap://styles/whitesmoke',
          showBuildingBlock: false,
        });
        instance = map;
        setMap(map);

        const updateScale = () => {
          callbacksRef.current.onScaleChange?.(computeScaleFromMap(map));
        };
        updateScale();
        map.on('zoomend', updateScale);
        map.on('moveend', updateScale);

        map.on('click', (ev: any) => {
          if (!ev?.lnglat) return;
          if (pickModeRef.current) {
            callbacksRef.current.onMapPick({
              lng: ev.lnglat.getLng(),
              lat: ev.lnglat.getLat(),
              coordinateSystem: 'GCJ02',
            });
          } else {
            callbacksRef.current.onClearSelection();
          }
        });

        // Support long-press on Amap to drop a pin anytime
        map.on('mousedown', (ev: any) => {
          if (pickModeRef.current || !ev?.lnglat) return;
          pressMoved = false;
          pressTimer = window.setTimeout(() => {
            if (!pressMoved) {
              callbacksRef.current.onMapPick({
                lng: ev.lnglat.getLng(),
                lat: ev.lnglat.getLat(),
                coordinateSystem: 'GCJ02',
              });
            }
          }, 550);
        });
        map.on('touchstart', (ev: any) => {
          if (pickModeRef.current || !ev?.lnglat) return;
          pressMoved = false;
          pressTimer = window.setTimeout(() => {
            if (!pressMoved) {
              callbacksRef.current.onMapPick({
                lng: ev.lnglat.getLng(),
                lat: ev.lnglat.getLat(),
                coordinateSystem: 'GCJ02',
              });
            }
          }, 550);
        });
        const cancelPress = () => {
          pressMoved = true;
          if (pressTimer !== null) {
            window.clearTimeout(pressTimer);
            pressTimer = null;
          }
        };
        map.on('dragstart', cancelPress);
        map.on('mouseup', cancelPress);
        map.on('touchend', cancelPress);
      })
      .catch((err) => {
        if (!cancelled) {
          onSdkError(err instanceof Error ? err.message : '高德底图加载失败');
        }
      });

    return () => {
      cancelled = true;
      if (pressTimer !== null) window.clearTimeout(pressTimer);
      clusterRef.current?.setMap(null);
      clusterRef.current = null;
      selectedMarkerRef.current = null;
      draftMarkerRef.current = null;
      userOverlaysRef.current = [];
      routeOverlaysRef.current = [];
      distanceOverlaysRef.current = [];
      satelliteLayerRef.current = null;
      roadNetLayerRef.current = null;
      trafficLayerRef.current = null;
      hasFittedRef.current = false;
      if (instance) {
        stopAirspaceOverlayRef.current?.();
        stopDjiOverlayRef.current?.();
        instance.destroy();
        setMap(null);
      }
    };
  }, [sdkKey, sdkVersion, securityProxyPath, onSdkError]);

  // Sync map style with akari / yoru theme
  useEffect(() => {
    if (!map) return;
    try {
      map.setMapStyle(theme === 'yoru' ? 'amap://styles/darkblue' : 'amap://styles/whitesmoke');
    } catch {
      // ignore if map is still booting
    }
  }, [map, theme]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;
    if (userOverlaysRef.current.length) {
      map.remove(userOverlaysRef.current);
      userOverlaysRef.current = [];
    }
    if (!userLocation) return;
    const { lng, lat, accuracy } = userLocation;
    const center = [lng, lat];
    const circle = new AMap.Circle({
      center, radius: accuracy, fillColor: '#4f6ce8', fillOpacity: 0.16,
      strokeColor: '#4f6ce8', strokeOpacity: 0.7, strokeWeight: 1, bubble: true, zIndex: 70,
    });
    const dot = new AMap.Marker({
      position: center,
      offset: new AMap.Pixel(-8, -8),
      zIndex: 80,
      title: `当前位置，精度约 ${Math.ceil(accuracy)} 米`,
      content: '<div class="map-user-dot-amap"><span class="map-user-dot-core"></span></div>',
    });
    userOverlaysRef.current = [circle, dot];
    map.add(userOverlaysRef.current);
    map.setZoomAndCenter(Math.max(map.getZoom(), 16), center);
  }, [map, userLocation]);

  // Sync distance filter circle overlay
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;
    if (distanceOverlaysRef.current.length) {
      map.remove(distanceOverlaysRef.current);
      distanceOverlaysRef.current = [];
    }
    if (!distanceOverlay) return;
    const center = [distanceOverlay.lng, distanceOverlay.lat];
    const circle = new AMap.Circle({
      center,
      radius: distanceOverlay.radiusMeters,
      fillColor: '#1ea8a0',
      fillOpacity: 0.11,
      strokeColor: '#188078',
      strokeOpacity: 0.68,
      strokeWeight: 1.75,
      strokeStyle: 'dashed',
      bubble: true,
      zIndex: 65,
    });
    const anchor = new AMap.Marker({
      position: center,
      offset: new AMap.Pixel(-7, -7),
      zIndex: 75,
      content:
        '<div class="map-distance-anchor-amap"><span class="map-distance-anchor-ring"></span><span class="map-distance-anchor-core"></span></div>',
    });
    distanceOverlaysRef.current = [circle, anchor];
    map.add(distanceOverlaysRef.current);
  }, [map, distanceOverlay]);

  // Sync route preview polyline & ordered stop markers
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;
    if (routeOverlaysRef.current.length) {
      map.remove(routeOverlaysRef.current);
      routeOverlaysRef.current = [];
    }
    if (!routeOverlay || routeOverlay.points.length === 0) return;

    const overlays: any[] = [];
    if (routeOverlay.points.length >= 2 && AMap.Polyline) {
      const path = routeOverlay.points.map((pt) => [pt.lng, pt.lat]);
      const casing = new AMap.Polyline({
        path,
        strokeColor: theme === 'yoru' ? '#0b1020' : '#ffffff',
        strokeOpacity: 0.85,
        strokeWeight: 7,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 92,
      });
      const stroke = new AMap.Polyline({
        path,
        strokeColor: theme === 'yoru' ? '#7a95fa' : '#4f6ce8',
        strokeOpacity: 0.92,
        strokeWeight: 3.5,
        strokeStyle: routeOverlay.mode === 'driving' ? 'solid' : 'dashed',
        strokeDasharray: routeOverlay.mode === 'walking' ? [7, 7] : [12, 6],
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 94,
      });
      overlays.push(casing, stroke);
    }

    const seen = new Set<string>();
    for (const node of routeOverlay.points) {
      if (seen.has(node.key)) continue;
      seen.add(node.key);
      const badge =
        node.kind === 'origin'
          ? '起'
          : node.kind === 'destination'
            ? '终'
            : String(node.index ?? '');
      const stateClass = node.completed ? 'done' : node.isNext ? 'next' : node.kind;
      const el = document.createElement('div');
      el.className = `map-route-pin amap ${stateClass}`;
      el.innerHTML = `
        ${node.isNext ? '<span class="map-route-pin-pulse"></span>' : ''}
        <span class="map-route-pin-dot ya-mono">${escapeHtml(badge)}</span>
        <span class="map-route-pin-label">${escapeHtml(node.name)}</span>
      `;
      const marker = new AMap.Marker({
        position: [node.lng, node.lat],
        offset: new AMap.Pixel(-14, -14),
        zIndex: node.isNext ? 135 : node.kind === 'stop' ? 130 : 126,
        content: el,
      });
      marker.on('click', () => {
        map.setZoomAndCenter(Math.max(map.getZoom(), 14), [node.lng, node.lat], true);
      });
      overlays.push(marker);
    }

    routeOverlaysRef.current = overlays;
    map.add(overlays);
  }, [map, routeOverlay, theme]);

  // Toggle 3-mode map layers: vector (标准) / traffic (路况) / satellite (卫星)
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;

    if (mapLayerMode === 'satellite') {
      if (!satelliteLayerRef.current && AMap.TileLayer?.Satellite) {
        satelliteLayerRef.current = new AMap.TileLayer.Satellite();
      }
      if (!roadNetLayerRef.current && AMap.TileLayer?.RoadNet) {
        roadNetLayerRef.current = new AMap.TileLayer.RoadNet({ zIndex: 11 });
      }
      if (satelliteLayerRef.current) map.add(satelliteLayerRef.current);
      if (roadNetLayerRef.current) map.add(roadNetLayerRef.current);
    } else {
      if (satelliteLayerRef.current) map.remove(satelliteLayerRef.current);
      if (roadNetLayerRef.current) map.remove(roadNetLayerRef.current);
    }

    if (mapLayerMode === 'traffic') {
      if (!trafficLayerRef.current && AMap.TileLayer?.Traffic) {
        trafficLayerRef.current = new AMap.TileLayer.Traffic({
          zIndex: 10,
          autoRefresh: true,
          interval: 180,
        });
      }
      if (trafficLayerRef.current) map.add(trafficLayerRef.current);
    } else if (trafficLayerRef.current) {
      map.remove(trafficLayerRef.current);
    }
  }, [map, mapLayerMode]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap || !airspaceOverlayEnabled) return;

    const layersByTile = new Map<string, object>();
    const updateAirspaceTiles = () => {
      const bounds = map.getBounds();
      if (!bounds) return;

      const southwest = bounds.getSouthWest();
      const northeast = bounds.getNorthEast();
      const wgsSouthwest = gcj02ToWgs84(southwest.getLng(), southwest.getLat());
      const wgsNortheast = gcj02ToWgs84(northeast.getLng(), northeast.getLat());
      const visibleKeys = new Set<string>();
      const entering: object[] = [];

      for (const tile of visibleAirspaceTiles(map.getZoom(), wgsSouthwest, wgsNortheast)) {
        const key = `${tile.z}/${tile.x}/${tile.y}`;
        visibleKeys.add(key);
        if (layersByTile.has(key)) continue;

        const { west, south, east, north } = airspaceTileBounds(tile);
        const sw = wgs84ToGcj02(west, south);
        const ne = wgs84ToGcj02(east, north);
        const layer = new AMap.ImageLayer({
          url: `${AIRSPACE_TILE_BASE_URL}/${key}.png`,
          bounds: new AMap.Bounds([sw.lng, sw.lat], [ne.lng, ne.lat]),
          // Above base, road and traffic layers, below route and distance overlays.
          zIndex: 20,
        });
        layersByTile.set(key, layer);
        entering.push(layer);
      }

      const leaving: object[] = [];
      for (const [key, layer] of layersByTile) {
        if (visibleKeys.has(key)) continue;
        layersByTile.delete(key);
        leaving.push(layer);
      }
      if (leaving.length) map.remove(leaving);
      if (entering.length) map.add(entering);
    };

    const events = ['complete', 'moveend', 'zoomend', 'resize'] as const;
    for (const event of events) map.on(event, updateAirspaceTiles);
    updateAirspaceTiles();

    const stop = () => {
      if (stopAirspaceOverlayRef.current !== stop) return;
      stopAirspaceOverlayRef.current = null;
      for (const event of events) map.off(event, updateAirspaceTiles);
      if (layersByTile.size) map.remove([...layersByTile.values()]);
      layersByTile.clear();
    };
    stopAirspaceOverlayRef.current = stop;
    return stop;
  }, [map, airspaceOverlayEnabled]);

  // DJI FlySafe restricted zones: backend polygons are WGS84, Amap draws GCJ-02.
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap || !airspaceOverlayEnabled) return;

    let overlays: any[] = [];
    let controller: AbortController | null = null;
    let timer: number | null = null;

    const clear = () => {
      if (overlays.length) map.remove(overlays);
      overlays = [];
    };

    const refresh = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const visible = map.getBounds();
      if (!visible) return;
      const southWest = visible.getSouthWest();
      const northEast = visible.getNorthEast();
      const wgsSouthWest = gcj02ToWgs84(southWest.getLng(), southWest.getLat());
      const wgsNorthEast = gcj02ToWgs84(northEast.getLng(), northEast.getLat());
      const bounds = djiRequestBounds({
        west: wgsSouthWest.lng,
        south: wgsSouthWest.lat,
        east: wgsNorthEast.lng,
        north: wgsNorthEast.lat,
      });
      if (!bounds) {
        clear();
        return;
      }
      api
        .getDjiAirspaceZones(bounds, request.signal)
        .then(({ zones }) => {
          if (request.signal.aborted) return;
          clear();
          overlays = zones.flatMap((zone) =>
            zone.polygons.map((polygon) => {
              const path = polygon.map(([lng, lat]) => {
                const gcj = wgs84ToGcj02(lng, lat);
                return [gcj.lng, gcj.lat];
              });
              return new AMap.Polygon({
                path,
                strokeColor: zone.color,
                strokeOpacity: 0.8,
                strokeWeight: 1,
                fillColor: zone.color,
                fillOpacity: 0.18,
                zIndex: 30,
                bubble: true,
              });
            }),
          );
          if (overlays.length) map.add(overlays);
        })
        .catch(() => {
          if (!request.signal.aborted) clear();
        });
    };

    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 280);
    };

    map.on('moveend', schedule);
    map.on('zoomend', schedule);
    refresh();

    const stop = () => {
      if (stopDjiOverlayRef.current !== stop) return;
      stopDjiOverlayRef.current = null;
      map.off('moveend', schedule);
      map.off('zoomend', schedule);
      if (timer !== null) window.clearTimeout(timer);
      controller?.abort();
      clear();
    };
    stopDjiOverlayRef.current = stop;
    return stop;
  }, [map, airspaceOverlayEnabled]);

  // Sync markers and AMap.MarkerCluster
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;

    if (clusterRef.current) {
      clusterRef.current.setMap(null);
      clusterRef.current = null;
    }
    if (selectedMarkerRef.current) {
      map.remove(selectedMarkerRef.current);
      selectedMarkerRef.current = null;
    }

    const unselected = places.filter((p) => p.id !== selectedPlaceId);
    const selected = places.find((p) => p.id === selectedPlaceId) ?? null;

    const points = unselected.map((place) => ({
      lnglat: [place.amapCoordinate.lng, place.amapCoordinate.lat],
      weight: 1,
      place,
    }));

    if (points.length > 0 && AMap.MarkerCluster) {
      clusterRef.current = new AMap.MarkerCluster(map, points, {
        gridSize: 56,
        renderClusterMarker: (context: any) => {
          const count = context.count;
          const div = document.createElement('div');
          div.className = 'amap-cluster-dot';
          div.textContent = String(count);
          context.marker.setOffset(new AMap.Pixel(-18, -18));
          context.marker.setContent(div);
          context.marker.on('click', () => {
            const pos = context.marker.getPosition();
            if (pos) {
              map.setZoomAndCenter(Math.min(18, map.getZoom() + 2), pos);
            }
          });
        },
        renderMarker: (context: any) => {
          const place: PlaceSummary | undefined = context.data?.[0]?.place;
          if (!place) return;
          const visual = getMarkerVisual(place.category, place.status);
          const inBasket = basketIds.has(place.id);
          const el = document.createElement('div');
          el.className = `amap-pin-wrap ${inBasket ? 'in-basket' : ''}`;
          el.innerHTML = `
            <span class="map-pin-head" style="background:${visual.color}">
              ${buildMarkerSvgHtml(visual.iconKey, 14)}
              ${inBasket ? '<span class="map-pin-basket-pip"></span>' : ''}
            </span>
            <span class="map-pin-tip" style="border-top-color:${visual.color}"></span>
            <span class="map-pin-label amap-hover-label">${escapeHtml(place.name)}</span>
          `;
          context.marker.setOffset(new AMap.Pixel(-16, -38));
          context.marker.setContent(el);
          context.marker.on('click', () => {
            callbacksRef.current.onSelectPlace(place.id);
          });
        },
      });
    }

    if (selected) {
      const visual = getMarkerVisual(selected.category, selected.status);
      const inBasket = basketIds.has(selected.id);
      const el = document.createElement('div');
      el.className = 'amap-pin-wrap selected';
      el.innerHTML = `
        <span class="map-pin-pulse" style="background:${visual.color}"></span>
        <span class="map-pin-head" style="background:var(--ember-500)">
          ${buildMarkerSvgHtml(visual.iconKey, 16)}
          ${inBasket ? '<span class="map-pin-basket-pip"></span>' : ''}
        </span>
        <span class="map-pin-tip" style="border-top-color:var(--ember-500)"></span>
        <span class="map-pin-label selected">${escapeHtml(selected.name)}</span>
      `;
      selectedMarkerRef.current = new AMap.Marker({
        position: [selected.amapCoordinate.lng, selected.amapCoordinate.lat],
        offset: new AMap.Pixel(-18, -42),
        zIndex: 120,
        content: el,
      });
      selectedMarkerRef.current.on('click', () => {
        callbacksRef.current.onSelectPlace(selected.id);
      });
      map.add(selectedMarkerRef.current);
    }

    if (!hasFittedRef.current && places.length > 0) {
      hasFittedRef.current = true;
      if (places.length === 1) {
        const c = places[0].amapCoordinate;
        map.setZoomAndCenter(14.5, [c.lng, c.lat]);
      } else {
        const lngs = places.map((p) => p.amapCoordinate.lng);
        const lats = places.map((p) => p.amapCoordinate.lat);
        const bounds = new AMap.Bounds(
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        );
        map.setBounds(bounds, false, [90, 90, 90, 90]);
      }
    }
  }, [map, places, selectedPlaceId, basketIds]);

  // Sync draggable draft pin
  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !AMap) return;

    if (!draftPin) {
      if (draftMarkerRef.current) {
        map.remove(draftMarkerRef.current);
        draftMarkerRef.current = null;
      }
      return;
    }

    if (draftMarkerRef.current) {
      draftMarkerRef.current.setPosition([draftPin.lng, draftPin.lat]);
    } else {
      const el = document.createElement('div');
      el.className = 'amap-draft-pin';
      el.innerHTML = `
        <span class="map-draft-ring"></span>
        <span class="map-draft-head"><span class="map-draft-dot"></span></span>
        <span class="map-draft-tip"></span>
        <span class="map-draft-tag">新位置 · 可拖动</span>
      `;
      draftMarkerRef.current = new AMap.Marker({
        position: [draftPin.lng, draftPin.lat],
        offset: new AMap.Pixel(-16, -42),
        draggable: true,
        zIndex: 140,
        content: el,
      });
      draftMarkerRef.current.on('dragend', (ev: any) => {
        if (!ev?.lnglat) return;
        callbacksRef.current.onMapPick({
          lng: ev.lnglat.getLng(),
          lat: ev.lnglat.getLat(),
          coordinateSystem: 'GCJ02',
        });
      });
      map.add(draftMarkerRef.current);
    }
  }, [map, draftPin]);

  return (
    <div
      ref={containerRef}
      className={`map-surface ${pickMode ? 'pick-cursor' : ''}`}
      aria-label="高德交互地图"
    />
  );
});
