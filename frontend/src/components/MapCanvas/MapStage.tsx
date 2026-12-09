import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { motion, type MotionValue } from 'motion/react';
import {
  Activity,
  Crosshair,
  Layers,
  Map as MapIcon,
  Minus,
  Navigation,
  Plus,
  Satellite,
} from 'lucide-react';
import type { CoordinateInput, MapConfig, MapLayerMode, PlaceSummary } from '../../api/types';
import { wgs84ToGcj02Display } from '../../utils/format';
import { getPreciseLocation } from '../../utils/location';
import { Magnetic } from '../glass/Magnetic';
import { LiquidGlassLayer } from '../glass/LiquidGlassLayer';
import { TextMorph } from '../glass/TextMorph';
import { AirspaceOverlayCheckbox } from './AirspaceOverlayCheckbox';
import { AmapView } from './AmapView';
import type {
  MapCameraHandle,
  MapDistanceOverlay,
  MapRouteOverlay,
  MapUserLocation,
} from './FallbackCanvasMap';
import { MapModeSheet } from './MapModeSheet';
import { OpenMapView } from './OpenMapView';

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
  mobileControlsBottomPx?: number;
  mobileHomeControls?: {
    bottom: MotionValue<string>;
    opacity: MotionValue<number>;
  };
  hideMobileControls?: boolean;
  onSelectPlace: (placeId: string) => void;
  onClearSelection: () => void;
  onMapPick: (coord: CoordinateInput) => void;
  onCancelPickMode: () => void;
  onLocateFeedback: (message: string, tone?: 'info' | 'error') => void;
  onUserLocationChange?: (loc: { wgsLng: number; wgsLat: number; accuracy: number }) => void;
  onOpenKeyGuide?: () => void;
}

const LAYER_LABELS: Record<MapLayerMode, string> = {
  vector: '标准',
  traffic: '路况',
  satellite: '卫星',
};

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
    mobileControlsBottomPx,
    mobileHomeControls,
    hideMobileControls = false,
    onSelectPlace,
    onClearSelection,
    onMapPick,
    onCancelPickMode,
    onLocateFeedback,
    onUserLocationChange,
    onOpenKeyGuide,
  },
  ref,
) {
  const cameraRef = useRef<MapCameraHandle | null>(null);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [scaleLabel, setScaleLabel] = useState('1 km');
  const [locating, setLocating] = useState(false);
  const [userLocation, setUserLocation] = useState<MapUserLocation | null>(null);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [layerMode, setLayerMode] = useState<MapLayerMode>('vector');
  const [airspaceOverlayEnabled, setAirspaceOverlayEnabled] = useState(false);

  const useLiveAmap = Boolean(mapConfig?.sdk && !sdkError);
  const isLayerControlActive = layerMenuOpen || layerMode !== 'vector' || airspaceOverlayEnabled;

  const toggleAirspaceOverlay = useCallback(() => {
    setAirspaceOverlayEnabled((enabled) => !enabled);
  }, []);

  useEffect(() => {
    setSdkError(null);
  }, [mapConfig?.sdk?.key, mapConfig?.sdk?.securityProxyPath]);
  const pickSession = useRef({ mode: pickMode, label: pickBannerText, version: 0, onMapPick });
  const previous = pickSession.current;
  const changedPick = previous.mode !== pickMode || previous.label !== pickBannerText;
  pickSession.current = {
    mode: pickMode,
    label: pickBannerText,
    version: changedPick ? previous.version + 1 : previous.version,
    onMapPick,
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
      onUserLocationChange?.({ wgsLng: coordinate.lng, wgsLat: coordinate.lat, accuracy });
      if (pickSession.current.mode && pickSession.current.version === session) {
        pickSession.current.onMapPick(coordinate);
      }
      onLocateFeedback(`已定位，精度约 ${Math.ceil(accuracy)} 米`, 'info');
    } catch (error) {
      onLocateFeedback(
        error instanceof Error ? error.message : '定位失败，请在地图上选点',
        'error',
      );
    } finally {
      setLocating(false);
    }
  }, [locating, onLocateFeedback, onUserLocationChange]);

  const handleSdkError = useCallback((reason: string) => {
    setSdkError(reason);
  }, []);

  const mapModeCaption = useLiveAmap
    ? `高德 2.0 · ${LAYER_LABELS[layerMode]}`
    : sdkError
      ? `开源真实底图（高德降级）· ${LAYER_LABELS[layerMode]}`
      : `开源免费地图 · ${LAYER_LABELS[layerMode]}`;

  const resolvedMobileBottom =
    mobileControlsBottomPx !== undefined
      ? mobileControlsBottomPx
      : bottomInsetPx > 0
        ? Math.min(bottomInsetPx + 16, 440)
        : 92;

  return (
    <div className="map-stage" data-map-layer={layerMode}>
      {useLiveAmap && mapConfig?.sdk ? (
        <AmapView
          ref={cameraRef}
          sdk={mapConfig.sdk}
          mapLayerMode={layerMode}
          airspaceOverlayEnabled={airspaceOverlayEnabled}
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
        <OpenMapView
          ref={cameraRef}
          mapLayerMode={layerMode}
          airspaceOverlayEnabled={airspaceOverlayEnabled}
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
          onOpenKeyGuide={onOpenKeyGuide}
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

      {/* Mobile: Apple Maps iOS 26 unified vertical glass capsule (图1) */}
      {isMobile ? (
        !hideMobileControls && (
          <motion.div
            className="am-map-fab-stack"
            data-glass-host=""
            data-follows-home-sheet={mobileHomeControls ? '' : undefined}
            style={{
              bottom: mobileHomeControls?.bottom ?? `calc(${resolvedMobileBottom}px + env(safe-area-inset-bottom))`,
              opacity: mobileHomeControls?.opacity,
            }}
          >
            <LiquidGlassLayer tier="prism" live />
            <button
              type="button"
              className={`am-map-fab-btn ${isLayerControlActive ? 'active' : ''}`}
              onClick={() => setLayerMenuOpen((v) => !v)}
              title="地图模式"
              aria-label="地图模式"
            >
              <MapIcon size={19} strokeWidth={1.85} />
            </button>
            <span className="am-map-fab-divider" aria-hidden="true" />
            <button
              type="button"
              className={`am-map-fab-btn locate ${userLocation ? 'located' : ''}`}
              onClick={handleLocate}
              disabled={locating}
              title="定位到当前位置"
              aria-label="定位到当前位置"
            >
              {locating ? (
                <span className="ya-breathe" />
              ) : (
                <Navigation size={18} strokeWidth={2} />
              )}
            </button>
          </motion.div>
        )
      ) : (
        /* Desktop: bottom-left floating controls */
        <div className="map-controls desktop">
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
                className={`map-ctrl-btn ya-glass-strong ${isLayerControlActive ? 'active' : ''}`}
                onClick={() => setLayerMenuOpen((v) => !v)}
                title="地图模式"
                aria-label="切换地图模式"
              >
                <Layers size={18} strokeWidth={1.75} />
              </button>
            </Magnetic>

            {layerMenuOpen && (
              <div data-glass-tier="veil" className="map-layer-popover ya-glass-strong from-left">
                <div className="layer-pop-head">地图模式</div>
                <button
                  type="button"
                  className={`layer-option ${layerMode === 'vector' ? 'selected' : ''}`}
                  onClick={() => {
                    setLayerMode('vector');
                    setLayerMenuOpen(false);
                  }}
                >
                  <MapIcon size={15} strokeWidth={1.75} />
                  <span>标准底图</span>
                </button>
                <button
                  type="button"
                  className={`layer-option ${layerMode === 'traffic' ? 'selected' : ''}`}
                  onClick={() => {
                    setLayerMode('traffic');
                    setLayerMenuOpen(false);
                  }}
                >
                  <Activity size={15} strokeWidth={1.75} />
                  <span>实时路况</span>
                </button>
                <button
                  type="button"
                  className={`layer-option ${layerMode === 'satellite' ? 'selected' : ''}`}
                  onClick={() => {
                    setLayerMode('satellite');
                    setLayerMenuOpen(false);
                  }}
                >
                  <Satellite size={15} strokeWidth={1.75} />
                  <span>卫星影像</span>
                </button>
                <AirspaceOverlayCheckbox enabled={airspaceOverlayEnabled} onToggle={toggleAirspaceOverlay} />
              </div>
            )}
          </div>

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
        </div>
      )}

      {/* Mobile Map Mode Bottom Sheet (图2) */}
      {isMobile && (
        <MapModeSheet
          open={layerMenuOpen}
          mode={layerMode}
          useLiveAmap={useLiveAmap}
          airspaceOverlayEnabled={airspaceOverlayEnabled}
          onToggleAirspaceOverlay={toggleAirspaceOverlay}
          onSelect={setLayerMode}
          onClose={() => setLayerMenuOpen(false)}
          onOpenKeyGuide={onOpenKeyGuide}
        />
      )}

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
