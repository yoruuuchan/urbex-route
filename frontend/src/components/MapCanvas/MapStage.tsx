import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Crosshair, Layers, Minus, Plus, Map as MapIcon, Satellite } from 'lucide-react';
import type { CoordinateInput, MapConfig, PlaceSummary } from '../../api/types';
import { wgs84ToGcj02Display } from '../../utils/format';
import { AmapView } from './AmapView';
import { FallbackCanvasMap, type MapCameraHandle } from './FallbackCanvasMap';

interface MapStageProps {
  mapConfig: MapConfig | null;
  places: PlaceSummary[];
  selectedPlaceId: string | null;
  basketIds: Set<string>;
  pickMode: boolean;
  pickBannerText?: string;
  draftPin: { lng: number; lat: number } | null;
  theme: 'akari' | 'yoru';
  isMobile: boolean;
  rightInsetPx: number;
  bottomInsetPx: number;
  onSelectPlace: (placeId: string) => void;
  onClearSelection: () => void;
  onMapPick: (coord: CoordinateInput) => void;
  onCancelPickMode: () => void;
  onLocateFeedback: (message: string, tone?: 'info' | 'error') => void;
}

export const MapStage = forwardRef<MapCameraHandle, MapStageProps>(function MapStage(
  {
    mapConfig,
    places,
    selectedPlaceId,
    basketIds,
    pickMode,
    pickBannerText,
    draftPin,
    theme,
    isMobile,
    rightInsetPx,
    bottomInsetPx,
    onSelectPlace,
    onClearSelection,
    onMapPick,
    onCancelPickMode,
    onLocateFeedback,
  },
  ref,
) {
  const cameraRef = useRef<MapCameraHandle | null>(null);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [scaleLabel, setScaleLabel] = useState('1 km');
  const [locating, setLocating] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [layerMode, setLayerMode] = useState<'vector' | 'satellite'>('vector');

  const useLiveAmap = Boolean(mapConfig?.sdk && !sdkError);

  useImperativeHandle(ref, () => ({
    flyTo: (lng, lat, zoom) => cameraRef.current?.flyTo(lng, lat, zoom),
    zoomIn: () => cameraRef.current?.zoomIn(),
    zoomOut: () => cameraRef.current?.zoomOut(),
    fitPlaces: (list) => cameraRef.current?.fitPlaces(list),
    setUserDot: (lng, lat) => cameraRef.current?.setUserDot(lng, lat),
  }));

  const handleLocate = useCallback(() => {
    if (locating) return;
    setLocating(true);

    const finishWithBrowserGps = () => {
      if (!navigator.geolocation) {
        setLocating(false);
        onLocateFeedback('当前浏览器不支持定位', 'error');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocating(false);
          const [gLng, gLat] = wgs84ToGcj02Display(pos.coords.longitude, pos.coords.latitude);
          cameraRef.current?.setUserDot(gLng, gLat);
          if (pickMode) {
            // Native browser GPS submits WGS84 per contract
            onMapPick({
              lng: pos.coords.longitude,
              lat: pos.coords.latitude,
              coordinateSystem: 'WGS84',
            });
          }
          onLocateFeedback('已定位到当前位置', 'info');
        },
        () => {
          setLocating(false);
          // In mock mode without geolocation permission, center on sample area
          if (mapConfig?.mode === 'mock') {
            cameraRef.current?.setUserDot(106.5715, 29.5473);
            onLocateFeedback('Mock 模拟定位：南岸示例区域', 'info');
          } else {
            onLocateFeedback('无法获取当前位置，请检查定位权限', 'error');
          }
        },
        { enableHighAccuracy: true, timeout: 6500 },
      );
    };

    // Prefer Amap Geolocation when live SDK is loaded (returns GCJ02)
    if (useLiveAmap && window.AMap?.Geolocation) {
      try {
        const geo = new window.AMap.Geolocation({
          enableHighAccuracy: true,
          timeout: 6000,
          needAddress: false,
        });
        geo.getCurrentPosition((status: string, result: any) => {
          if (status === 'complete' && result?.position) {
            setLocating(false);
            const lng = result.position.getLng();
            const lat = result.position.getLat();
            cameraRef.current?.setUserDot(lng, lat);
            if (pickMode) {
              onMapPick({ lng, lat, coordinateSystem: 'GCJ02' });
            }
            onLocateFeedback('已通过高德定位', 'info');
          } else {
            finishWithBrowserGps();
          }
        });
        return;
      } catch {
        // fallback to native GPS
      }
    }

    finishWithBrowserGps();
  }, [locating, useLiveAmap, mapConfig?.mode, pickMode, onMapPick, onLocateFeedback]);

  const handleSdkError = useCallback((reason: string) => {
    setSdkError(reason);
  }, []);

  const mapModeCaption = useLiveAmap
    ? '高德 2.0'
    : mapConfig?.mode === 'mock'
      ? 'Mock 示意底图'
      : sdkError
        ? '底图降级模式'
        : '未配高德 JS Key · 示意底图';

  const satelliteLayers = mapConfig?.satelliteLayers ?? [];

  return (
    <div className="map-stage">
      {useLiveAmap && mapConfig?.sdk ? (
        <AmapView
          ref={cameraRef}
          sdk={mapConfig.sdk}
          mapLayerMode={layerMode}
          places={places}
          selectedPlaceId={selectedPlaceId}
          basketIds={basketIds}
          pickMode={pickMode}
          draftPin={draftPin}
          theme={theme}
          isMobile={isMobile}
          rightInsetPx={rightInsetPx}
          bottomInsetPx={bottomInsetPx}
          onSelectPlace={onSelectPlace}
          onClearSelection={onClearSelection}
          onMapPick={onMapPick}
          onScaleChange={setScaleLabel}
          onSdkError={handleSdkError}
        />
      ) : (
        <FallbackCanvasMap
          ref={cameraRef}
          places={places}
          selectedPlaceId={selectedPlaceId}
          basketIds={basketIds}
          pickMode={pickMode}
          draftPin={draftPin}
          theme={theme}
          isMobile={isMobile}
          rightInsetPx={rightInsetPx}
          bottomInsetPx={bottomInsetPx}
          onSelectPlace={onSelectPlace}
          onClearSelection={onClearSelection}
          onMapPick={onMapPick}
          onScaleChange={setScaleLabel}
        />
      )}

      {/* Pick-location top hint pill */}
      {pickMode && (
        <div className="map-pick-banner ya-glass-strong">
          <span className="ya-dot ember" />
          <span>{pickBannerText || '点击地图任意位置落针'}</span>
          <button
            type="button"
            className="ya-btn ya-btn-ghost ya-btn-sm"
            onClick={onCancelPickMode}
          >
            取消
          </button>
        </div>
      )}

      {/* Map controls: bottom-left on desktop (ref-1), right-mid on mobile (ref-2) */}
      <div
        className={`map-controls ${isMobile ? 'mobile' : 'desktop'}`}
        style={
          isMobile && bottomInsetPx > 0
            ? { bottom: `${Math.min(bottomInsetPx + 18, 430)}px` }
            : undefined
        }
      >
        <button
          type="button"
          className="map-ctrl-btn ya-glass-strong"
          onClick={handleLocate}
          disabled={locating}
          title="定位到当前位置"
          aria-label="定位到当前位置"
        >
          {locating ? (
            <span className="ya-breathe" />
          ) : (
            <Crosshair size={18} strokeWidth={1.75} />
          )}
        </button>

        <div className="map-ctrl-layer-wrap">
          <button
            type="button"
            className={`map-ctrl-btn ya-glass-strong ${layerMenuOpen ? 'active' : ''}`}
            onClick={() => setLayerMenuOpen((v) => !v)}
            title="切换图层"
            aria-label="切换图层"
          >
            <Layers size={18} strokeWidth={1.75} />
          </button>

          {layerMenuOpen && (
            <div className={`map-layer-popover ya-glass-strong ${isMobile ? 'from-right' : 'from-left'}`}>
              <div className="layer-pop-head">底图图层</div>
              <button
                type="button"
                className={`layer-option ${layerMode === 'vector' ? 'selected' : ''}`}
                onClick={() => {
                  setLayerMode('vector');
                  setLayerMenuOpen(false);
                }}
              >
                <MapIcon size={15} strokeWidth={1.75} />
                <span>{mapConfig?.baseMap.name || '高德矢量底图'}</span>
              </button>
              <button
                type="button"
                className={`layer-option ${layerMode === 'satellite' ? 'selected' : ''}`}
                disabled={!useLiveAmap && satelliteLayers.length === 0}
                onClick={() => {
                  setLayerMode('satellite');
                  setLayerMenuOpen(false);
                }}
              >
                <Satellite size={15} strokeWidth={1.75} />
                <span>
                  {satelliteLayers.length > 0
                    ? satelliteLayers[0].name
                    : useLiveAmap
                      ? '高德卫星影像'
                      : '卫星图层（待接入）'}
                </span>
              </button>
              {satelliteLayers.length === 0 && (
                <div className="layer-pop-note">高清卫星图源预留位，后端接入后自动显示</div>
              )}
            </div>
          )}
        </div>

        {!isMobile && (
          <div className="map-zoom-group ya-glass-strong">
            <button
              type="button"
              className="map-zoom-btn"
              onClick={() => cameraRef.current?.zoomIn()}
              title="放大"
              aria-label="放大"
            >
              <Plus size={17} strokeWidth={1.75} />
            </button>
            <div className="map-zoom-divider" />
            <button
              type="button"
              className="map-zoom-btn"
              onClick={() => cameraRef.current?.zoomOut()}
              title="缩小"
              aria-label="缩小"
            >
              <Minus size={17} strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>

      {/* Bottom-left scale & subtle engine indicator (desktop) */}
      {!isMobile && (
        <div className="map-bottom-meta">
          <div className="map-scale-bar">
            <span className="map-scale-text ya-mono">{scaleLabel}</span>
            <span className="map-scale-line" />
          </div>
          <span className="map-mode-pill ya-glass" title={sdkError || undefined}>
            <span className={`ya-dot ${useLiveAmap ? 'success' : 'frost'}`} />
            <span>{mapModeCaption}</span>
          </span>
        </div>
      )}
    </div>
  );
});
