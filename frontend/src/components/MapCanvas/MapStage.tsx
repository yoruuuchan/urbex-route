import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Crosshair, Layers, Minus, Plus, Map as MapIcon, Satellite } from 'lucide-react';
import type { CoordinateInput, MapConfig, PlaceSummary } from '../../api/types';
import { wgs84ToGcj02Display } from '../../utils/format';
import { getPreciseLocation } from '../../utils/location';
import { Magnetic } from '../glass/Magnetic';
import { TextMorph } from '../glass/TextMorph';
import { AmapView } from './AmapView';
import {
  FallbackCanvasMap,
  type MapCameraHandle,
  type MapDistanceOverlay,
  type MapRouteOverlay,
  type MapUserLocation,
} from './FallbackCanvasMap';

interface MapStageProps {
  mapConfig: MapConfig | null;
  places: PlaceSummary[];
  selectedPlaceId: string | null;
  basketIds: Set<string>;
  pickMode: boolean;
  pickBannerText?: string;
  draftPin: { lng: number; lat: number } | null;
  routeOverlay?: MapRouteOverlay | null;
  distanceOverlay?: MapDistanceOverlay | null;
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
    routeOverlay,
    distanceOverlay,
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
  const [userLocation, setUserLocation] = useState<MapUserLocation | null>(null);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [layerMode, setLayerMode] = useState<'vector' | 'satellite'>('vector');

  const useLiveAmap = Boolean(mapConfig?.sdk && !sdkError);
  const pickSession = useRef({ mode: pickMode, label: pickBannerText, version: 0, onMapPick });
  const previous = pickSession.current;
  const changedPick = previous.mode !== pickMode || previous.label !== pickBannerText;
  pickSession.current = {
    mode: pickMode, label: pickBannerText,
    version: changedPick ? previous.version + 1 : previous.version, onMapPick,
  };

  useImperativeHandle(ref, () => ({
    flyTo: (lng, lat, zoom) => cameraRef.current?.flyTo(lng, lat, zoom),
    zoomIn: () => cameraRef.current?.zoomIn(),
    zoomOut: () => cameraRef.current?.zoomOut(),
    fitPlaces: (list) => cameraRef.current?.fitPlaces(list),
    fitCoordinates: (coords) => cameraRef.current?.fitCoordinates(coords),
  }));

  const handleLocate = useCallback(async () => {
    if (locating) return;
    const session = pickSession.current.version;
    setLocating(true);
    setUserLocation(null);
    try {
      const { coordinate, accuracy } = await getPreciseLocation();
      const [lng, lat] = wgs84ToGcj02Display(coordinate.lng, coordinate.lat);
      setUserLocation({ lng, lat, accuracy });
      if (pickSession.current.mode && pickSession.current.version === session) {
        pickSession.current.onMapPick(coordinate);
      }
      onLocateFeedback(`已定位，精度约 ${Math.ceil(accuracy)} 米`, 'info');
    } catch (error) {
      onLocateFeedback(error instanceof Error ? error.message : '定位失败，请在地图上选点', 'error');
    } finally {
      setLocating(false);
    }
  }, [locating, onLocateFeedback]);

  const handleSdkError = useCallback((reason: string) => {
    setSdkError(reason);
  }, []);

  const mapModeCaption = useLiveAmap
    ? layerMode === 'satellite'
      ? '高德 2.0 · 卫星'
      : '高德 2.0 · 矢量'
    : mapConfig?.mode === 'mock'
      ? 'Mock 示意底图'
      : sdkError
        ? '底图降级模式'
        : '未配高德 JS Key · 示意底图';


  return (
    <div className="map-stage" data-map-layer={useLiveAmap ? layerMode : 'vector'}>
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
          userLocation={userLocation}
          routeOverlay={routeOverlay}
          distanceOverlay={distanceOverlay}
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
          userLocation={userLocation}
          routeOverlay={routeOverlay}
          distanceOverlay={distanceOverlay}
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
        <div className="map-pick-banner ya-glass-strong" data-glass-tier="dew">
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
        <Magnetic>
          <button
            type="button"
            data-glass-tier="dew"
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
        </Magnetic>

        <div className="map-ctrl-layer-wrap">
          <Magnetic>
            <button
              type="button"
              data-glass-tier="dew"
              className={`map-ctrl-btn ya-glass-strong ${layerMenuOpen ? 'active' : ''}`}
              onClick={() => setLayerMenuOpen((v) => !v)}
              title="切换图层"
              aria-label="切换图层"
            >
              <Layers size={18} strokeWidth={1.75} />
            </button>
          </Magnetic>

          {layerMenuOpen && (
            <div
              data-glass-tier="veil"
              className={`map-layer-popover ya-glass-strong ${isMobile ? 'from-right' : 'from-left'}`}
            >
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
                disabled={!useLiveAmap}
                onClick={() => {
                  setLayerMode('satellite');
                  setLayerMenuOpen(false);
                }}
              >
                <Satellite size={15} strokeWidth={1.75} />
                <span>高德卫星影像</span>
              </button>
            </div>
          )}
        </div>

        {!isMobile && (
          <div className="map-zoom-group ya-glass-strong" data-glass-tier="dew">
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
          <span
            className="map-mode-pill ya-glass"
            data-glass-tier="prism"
            title={sdkError || undefined}
          >
            <span className={`ya-dot ${useLiveAmap ? 'success' : 'frost'}`} />
            <TextMorph>{mapModeCaption}</TextMorph>
          </span>
        </div>
      )}
    </div>
  );
});
