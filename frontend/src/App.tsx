import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getFriendlyErrorMessage, setUnauthorizedListener } from './api/client';
import type {
  AccessStatus,
  Basket,
  CoordinateInput,
  MapConfig,
  NearbyPlace,
  PlaceCollection,
  PlaceDetail,
  PlaceFilters,
  PlaceStatus,
  PlaceSummary,
} from './api/types';
import { AuthGate } from './components/AuthGate';
import { BasketPanel } from './components/BasketPanel';
import { FilterPopover, countActiveFilters, type ActiveFilters } from './components/FilterPopover';
import { FloatingControls } from './components/FloatingControls';
import { ImageLightbox } from './components/ImageLightbox';
import { LibraryPanel, type LibrarySection } from './components/LibraryPanel';
import type {
  MapCameraHandle,
  MapDistanceOverlay,
  MapRouteOverlay,
} from './components/MapCanvas/FallbackCanvasMap';
import { MapStage } from './components/MapCanvas/MapStage';
import { PlaceDetailPanel, type MobileSheetSnap } from './components/PlaceDetailPanel';
import { PlaceFormSheet, type PlaceFormInitialCoord } from './components/PlaceFormSheet';
import { RoutePanel } from './components/routes/RoutePanel';
import { SettingsModal } from './components/SettingsModal';
import { ToastStack, type ToastMessage } from './components/ToastStack';
import { useMediaQuery } from './hooks/useMediaQuery';
import { formatNowHHMM, wgs84ToGcj02Display } from './utils/format';

const EMPTY_FILTERS: ActiveFilters = {
  status: [],
  category: [],
  tag: [],
  accessStatus: [],
  city: [],
  district: [],
  collectionId: null,
  updatedWithinDays: null,
  radiusMeters: null,
  distanceCenter: null,
};

type RightSurface =
  | { kind: 'none' }
  | { kind: 'detail'; placeId: string }
  | { kind: 'create' }
  | { kind: 'edit'; place: PlaceDetail }
  | { kind: 'basket' }
  | { kind: 'library'; section: LibrarySection }
  | { kind: 'routes'; initialView: 'edit' | 'saved' };

export function App() {
  const isMobile = useMediaQuery('(max-width: 859px)');
  const [theme, setTheme] = useState<'akari' | 'yoru'>(() => {
    const saved = localStorage.getItem('urbex-theme');
    return saved === 'yoru' ? 'yoru' : 'akari';
  });

  // Auth state
  const [authState, setAuthState] = useState<'checking' | 'unauthenticated' | 'authenticated'>(
    'checking',
  );

  // Core data
  const [mapConfig, setMapConfig] = useState<MapConfig | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [filterOptions, setFilterOptions] = useState<PlaceFilters>({ categories: [], tags: [], areas: [] });
  const [basket, setBasket] = useState<Basket>({ items: [], count: 0 });
  const [collections, setCollections] = useState<PlaceCollection[]>([]);

  // Search & filter state
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeFilters, setActiveFilters] = useState<ActiveFilters>(EMPTY_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);

  // Panels & selection
  const [surface, setSurface] = useState<RightSurface>({ kind: 'none' });
  const [mobileSnap, setMobileSnap] = useState<MobileSheetSnap>('half');
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Selected place detail & nearby
  const [placeDetail, setPlaceDetail] = useState<PlaceDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlace[]>([]);
  const [loadingNearby, setLoadingNearby] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Pin picking, relocation & map overlays
  const [pickMode, setPickMode] = useState(false);
  const [relocatingPlace, setRelocatingPlace] = useState<PlaceDetail | null>(null);
  const [draftPin, setDraftPin] = useState<{ lng: number; lat: number } | null>(null);
  const [routeOverlay, setRouteOverlay] = useState<MapRouteOverlay | null>(null);
  const [pickedFormCoord, setPickedFormCoord] = useState<PlaceFormInitialCoord | null>(null);
  const [mapPickLabel, setMapPickLabel] = useState<string | null>(null);
  const mapPicker = useRef<{
    accept: (coordinate: CoordinateInput) => void;
    cancel?: () => void;
  } | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const mapRef = useRef<MapCameraHandle | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  // Sync theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('urbex-theme', theme);
  }, [theme]);

  // Toast helper
  const pushToast = useCallback(
    (
      text: string,
      options: {
        tone?: 'ok' | 'info' | 'error';
        durationMs?: number;
        actionLabel?: string;
        onAction?: () => void;
      } = {},
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const msg: ToastMessage = {
        id,
        text,
        tone: options.tone ?? 'ok',
        actionLabel: options.actionLabel,
        onAction: options.onAction,
      };
      setToasts((prev) => [...prev.slice(-2), msg]);
      const duration = options.durationMs ?? (options.actionLabel ? 8500 : 2800);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Unauthorized listener
  useEffect(() => {
    setUnauthorizedListener(() => {
      setAuthState('unauthenticated');
      setSurface({ kind: 'none' });
      setPlaceDetail(null);
      setRouteOverlay(null);
      setSettingsOpen(false);
      setFilterOpen(false);
      mapPicker.current = null;
      setMapPickLabel(null);
    });
    return () => setUnauthorizedListener(null);
  }, []);

  // Boot session check
  useEffect(() => {
    api
      .getSession()
      .then((res) => {
        setAuthState(res.authenticated ? 'authenticated' : 'unauthenticated');
      })
      .catch(() => {
        setAuthState('unauthenticated');
      });
  }, []);

  // Debounce private collection search
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchText), 220);
    return () => window.clearTimeout(t);
  }, [searchText]);

  const fetchPlaces = useCallback(
    async (
      qVal = debouncedSearch,
      filtersVal = activeFilters,
    ): Promise<PlaceSummary[] | null> => {
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      setLoadingPlaces(true);
      try {
        const res = await api.listPlaces({ ...filtersVal, q: qVal }, controller.signal);
        if (controller.signal.aborted) return null;
        setPlaces(res.items);
        return res.items;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        pushToast(getFriendlyErrorMessage(err, '加载地点列表失败'), { tone: 'error' });
        return null;
      } finally {
        if (!controller.signal.aborted) setLoadingPlaces(false);
      }
    },
    [debouncedSearch, activeFilters, pushToast],
  );

  const refreshMetadata = useCallback(async () => {
    try {
      const [cfg, flt, bsk, library] = await Promise.all([
        api.getMapConfig(),
        api.getPlaceFilters(),
        api.getBasket(),
        api.listCollections(),
      ]);
      setMapConfig(cfg);
      setFilterOptions(flt);
      setBasket(bsk);
      setCollections(library);
    } catch (err) {
      pushToast(getFriendlyErrorMessage(err, '初始化地图配置失败'), { tone: 'error' });
    }
  }, [pushToast]);

  // Load initial data after authentication
  useEffect(() => {
    if (authState !== 'authenticated') return;
    void refreshMetadata();
  }, [authState, refreshMetadata]);

  // Refetch places whenever search or filters change
  useEffect(() => {
    if (authState !== 'authenticated') return;
    void fetchPlaces(debouncedSearch, activeFilters);
  }, [authState, debouncedSearch, activeFilters, fetchPlaces]);

  // Load detail & nearby for selected place
  const loadPlaceDetail = useCallback(
    async (placeId: string) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      setLoadingDetail(true);
      setLoadingNearby(true);
      setUploadFeedback(null);

      try {
        const detail = await api.getPlace(placeId, controller.signal);
        if (controller.signal.aborted) return;
        setPlaceDetail(detail);
        setLoadingDetail(false);

        const nb = await api.getNearbyPlaces(
          placeId,
          { radiusMeters: 5000, limit: 10 },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setNearbyPlaces(nb.items);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        pushToast(getFriendlyErrorMessage(err, '载入地点详情失败'), { tone: 'error' });
      } finally {
        if (!controller.signal.aborted) {
          setLoadingDetail(false);
          setLoadingNearby(false);
        }
      }
    },
    [pushToast],
  );

  const openPlaceDetail = useCallback(
    (placeId: string, options: { fly?: boolean } = { fly: true }) => {
      setPickMode(false);
      setRelocatingPlace(null);
      setDraftPin(null);
      setFilterOpen(false);
      setSurface({ kind: 'detail', placeId });
      setMobileSnap('half');
      void loadPlaceDetail(placeId);

      if (options.fly !== false) {
        const target =
          places.find((p) => p.id === placeId) ??
          basket.items.find((p) => p.id === placeId) ??
          nearbyPlaces.find((p) => p.id === placeId);
        if (target) {
          mapRef.current?.flyTo(target.amapCoordinate.lng, target.amapCoordinate.lat);
        }
      }
    },
    [loadPlaceDetail, places, basket.items, nearbyPlaces],
  );

  const selectedPlaceId =
    surface.kind === 'detail'
      ? surface.placeId
      : surface.kind === 'edit'
        ? surface.place.id
        : null;

  const basketIds = useMemo(() => new Set(basket.items.map((i) => i.id)), [basket.items]);

  const focusCoordinate = useCallback((lng: number, lat: number) => {
    mapRef.current?.flyTo(lng, lat);
  }, []);

  const fitCoordinates = useCallback((coords: Array<{ lng: number; lat: number }>) => {
    mapRef.current?.fitCoordinates(coords);
  }, []);

  const distanceOverlay = useMemo<MapDistanceOverlay | null>(() => {
    if (!activeFilters.radiusMeters || !activeFilters.distanceCenter) return null;
    const { lng, lat, coordinateSystem } = activeFilters.distanceCenter;
    const [displayLng, displayLat] =
      coordinateSystem === 'WGS84' ? wgs84ToGcj02Display(lng, lat) : [lng, lat];
    return {
      lng: displayLng,
      lat: displayLat,
      radiusMeters: activeFilters.radiusMeters,
    };
  }, [activeFilters.radiusMeters, activeFilters.distanceCenter]);

  const activeFilterCount = countActiveFilters(activeFilters);

  // Toggle basket item
  const handleToggleBasket = async (placeId: string) => {
    const exists = basketIds.has(placeId);
    try {
      const next = exists
        ? await api.removeFromBasket(placeId)
        : await api.addToBasket(placeId);
      setBasket(next);
      pushToast(exists ? '已移出路线清单' : '已加入路线清单', { tone: 'ok' });
    } catch (err) {
      pushToast(getFriendlyErrorMessage(err, '更新路线清单失败'), { tone: 'error' });
    }
  };

  // Quick patch from detail panel (status / access / tags)
  const handleQuickPatch = async (
    placeId: string,
    patch: {
      status?: PlaceStatus;
      accessStatus?: AccessStatus;
      accessInfoDate?: string | null;
      tags?: string[];
    },
  ) => {
    try {
      const updated = await api.updatePlace(placeId, patch);
      setPlaceDetail(updated);
      await Promise.all([
        fetchPlaces(),
        api.getPlaceFilters().then(setFilterOptions),
        api.getBasket().then(setBasket),
      ]);
      pushToast(`已保存 · ${formatNowHHMM()}`, { tone: 'ok' });
    } catch (err) {
      pushToast(getFriendlyErrorMessage(err, '更新失败'), { tone: 'error' });
    }
  };

  // Upload images directly from detail panel
  const handleDetailUploadImages = async (placeId: string, files: File[]) => {
    if (uploadingImages) return;
    setUploadingImages(true);
    setUploadFeedback('正在压缩上传…');
    let okCount = 0;
    let lastError: string | null = null;

    for (const file of files) {
      try {
        await api.uploadPlaceImage(placeId, file);
        okCount += 1;
      } catch (err) {
        lastError = getFriendlyErrorMessage(err, '图片上传失败');
      }
    }

    try {
      const refreshed = await api.getPlace(placeId);
      setPlaceDetail(refreshed);
      await Promise.all([fetchPlaces(), api.getBasket().then(setBasket)]);
    } catch {
      // ignore refresh error
    }

    setUploadingImages(false);
    if (lastError && okCount === 0) {
      setUploadFeedback(lastError);
      pushToast(lastError, { tone: 'error' });
    } else if (lastError) {
      setUploadFeedback(`成功 ${okCount} 张，部分失败：${lastError}`);
      pushToast(`已上传 ${okCount} 张，部分失败：${lastError}`, { tone: 'error' });
    } else {
      setUploadFeedback(`已上传 ${okCount} 张`);
      pushToast(`已上传 ${okCount} 张参考图`, { tone: 'ok' });
    }
  };

  // Delete image from detail or lightbox
  const handleDeleteImage = async (placeId: string, imageId: string) => {
    try {
      await api.deletePlaceImage(placeId, imageId);
      const refreshed = await api.getPlace(placeId);
      setPlaceDetail(refreshed);
      if (refreshed.images.length === 0) {
        setLightboxIndex(null);
      } else if (lightboxIndex !== null && lightboxIndex >= refreshed.images.length) {
        setLightboxIndex(refreshed.images.length - 1);
      }
      await Promise.all([fetchPlaces(), api.getBasket().then(setBasket)]);
      pushToast('已删除参考图，封面已同步更新', { tone: 'ok' });
    } catch (err) {
      pushToast(getFriendlyErrorMessage(err, '删除图片失败'), { tone: 'error' });
    }
  };

  // Soft delete place + short-lived Undo toast
  const handleDeletePlace = async (place: PlaceDetail) => {
    try {
      await api.deletePlace(place.id);
      setSurface({ kind: 'none' });
      setPlaceDetail(null);
      await Promise.all([
        fetchPlaces(),
        api.getPlaceFilters().then(setFilterOptions),
        api.getBasket().then(setBasket),
      ]);
      pushToast(`已删除「${place.name}」`, {
        tone: 'info',
        durationMs: 9000,
        actionLabel: '撤销',
        onAction: () => {
          void (async () => {
            try {
              const restored = await api.restorePlace(place.id);
              await Promise.all([
                fetchPlaces(),
                api.getPlaceFilters().then(setFilterOptions),
                api.getBasket().then(setBasket),
              ]);
              setPlaceDetail(restored);
              setSurface({ kind: 'detail', placeId: restored.id });
              mapRef.current?.flyTo(restored.amapCoordinate.lng, restored.amapCoordinate.lat);
              pushToast(`已撤销删除「${restored.name}」`, { tone: 'ok' });
            } catch (restoreErr) {
              pushToast(getFriendlyErrorMessage(restoreErr, '撤销删除失败'), { tone: 'error' });
            }
          })();
        },
      });
    } catch (err) {
      pushToast(getFriendlyErrorMessage(err, '删除地点失败'), { tone: 'error' });
    }
  };

  // Handle clicking / long-pressing map to pick a coordinate
  const handleMapPick = useCallback(
    async (coord: CoordinateInput) => {
      const displayPair =
        coord.coordinateSystem === 'WGS84'
          ? wgs84ToGcj02Display(coord.lng, coord.lat)
          : ([coord.lng, coord.lat] as [number, number]);

      // Case 1: Quick relocating an existing place from detail panel
      if (relocatingPlace) {
        setPickMode(false);
        setDraftPin(null);
        try {
          const updated = await api.updatePlace(relocatingPlace.id, { coordinate: coord });
          setPlaceDetail(updated);
          setSurface({ kind: 'detail', placeId: updated.id });
          await Promise.all([fetchPlaces(), api.getBasket().then(setBasket)]);
          mapRef.current?.flyTo(updated.amapCoordinate.lng, updated.amapCoordinate.lat);
          pushToast(`已更新「${updated.name}」的位置`, { tone: 'ok' });
        } catch (err) {
          pushToast(getFriendlyErrorMessage(err, '更新坐标失败'), { tone: 'error' });
        } finally {
          setRelocatingPlace(null);
        }
        return;
      }

      // Case 2: Picking coordinate for Create / Edit form (or long-press anywhere)
      setDraftPin({ lng: displayPair[0], lat: displayPair[1] });
      setPickedFormCoord({
        coordinate: coord,
        amapDisplay: { lng: displayPair[0], lat: displayPair[1] },
        triggerReverseGeocode: true,
      });
      setPickMode(false);

      if (surface.kind !== 'create' && surface.kind !== 'edit') {
        setFilterOpen(false);
        setSurface({ kind: 'create' });
      }
    },
    [relocatingPlace, surface.kind, fetchPlaces, pushToast],
  );

  // Saved callback from create/edit form
  const handleFormSaved = async (
    saved: PlaceDetail,
    options: { imageSummary?: string; isNew: boolean },
  ) => {
    setDraftPin(null);
    setPickedFormCoord(null);
    setPickMode(false);
    setPlaceDetail(saved);
    await Promise.all([
      fetchPlaces(),
      api.getPlaceFilters().then(setFilterOptions),
      api.getBasket().then(setBasket),
    ]);
    mapRef.current?.flyTo(saved.amapCoordinate.lng, saved.amapCoordinate.lat, 15);
    if (!options.imageSummary || !options.imageSummary.includes('失败')) {
      setSurface({ kind: 'detail', placeId: saved.id });
      setMobileSnap('half');
      void loadPlaceDetail(saved.id);
    }
    pushToast(
      options.imageSummary ||
        (options.isNew ? `已保存「${saved.name}」` : `已更新「${saved.name}」`),
      { tone: options.imageSummary?.includes('失败') ? 'error' : 'ok' },
    );
  };

  // Full refresh after backup restore
  const handleRestored = async () => {
    setSearchText('');
    setDebouncedSearch('');
    setActiveFilters(EMPTY_FILTERS);
    setSurface({ kind: 'none' });
    setPlaceDetail(null);
    await refreshMetadata();
    const list = await fetchPlaces('', EMPTY_FILTERS);
    if (list && list.length > 0) {
      mapRef.current?.fitPlaces(list);
    }
    pushToast('备份恢复完成，地图数据已刷新', { tone: 'ok' });
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch (error) {
      pushToast(`退出失败，${getFriendlyErrorMessage(error, '请重试')}`, { tone: 'error' });
      return;
    }
    setSettingsOpen(false);
    setSurface({ kind: 'none' });
    setPlaceDetail(null);
    setRouteOverlay(null);
    setFilterOpen(false);
    stopMapPick();
    setAuthState('unauthenticated');
  };

  function startMapPick(
    label: string,
    accept: (coordinate: CoordinateInput) => void,
    cancel?: () => void,
  ) {
    setFilterOpen(false);
    setDraftPin(null);
    mapPicker.current = { accept, cancel };
    setMapPickLabel(label);
  }

  function stopMapPick() {
    mapPicker.current = null;
    setMapPickLabel(null);
  }

  function mapPick(coordinate: CoordinateInput) {
    const picker = mapPicker.current;
    if (picker) {
      stopMapPick();
      picker.accept(coordinate);
      return;
    }
    void handleMapPick(coordinate);
  }

  function pickFilterCenter() {
    const openFilters = () => setFilterOpen(true);
    startMapPick(
      '点击地图选择距离筛选中心',
      (coordinate) => {
        setActiveFilters((current) => ({
          ...current,
          radiusMeters: current.radiusMeters ?? 5000,
          distanceCenter: coordinate,
        }));
        const [displayLng, displayLat] =
          coordinate.coordinateSystem === 'WGS84'
            ? wgs84ToGcj02Display(coordinate.lng, coordinate.lat)
            : [coordinate.lng, coordinate.lat];
        mapRef.current?.flyTo(displayLng, displayLat, 13.5);
        openFilters();
      },
      openFilters,
    );
  }

  // Keep the active map point clear of the side panel and bottom sheet.
  const pickingOnMap = mapPickLabel !== null;
  const desktopRightInset = !isMobile && !pickingOnMap && surface.kind !== 'none' ? 404 : 0;
  const mobileBottomInset =
    isMobile && surface.kind === 'detail' ? (mobileSnap === 'half' ? 310 : 0) : 0;

  // Render auth gate or loading state
  if (authState === 'checking') {
    return (
      <div className="auth-gate">
        <div className="boot-pill ya-surface">
          <span className="ya-breathe" />
          <span>正在检查会话状态…</span>
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <AuthGate
        onAuthenticated={() => {
          setAuthState('authenticated');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Full-viewport interactive map — always the first thing you see */}
      <MapStage
        ref={mapRef}
        mapConfig={mapConfig}
        places={places}
        selectedPlaceId={selectedPlaceId}
        basketIds={basketIds}
        pickMode={pickMode || pickingOnMap}
        pickBannerText={
          mapPickLabel ?? (relocatingPlace
            ? `点击地图新位置，更新「${relocatingPlace.name}」坐标`
            : '点击地图任意位置落针')
        }
        draftPin={draftPin}
        routeOverlay={surface.kind === 'routes' ? routeOverlay : null}
        distanceOverlay={distanceOverlay}
        theme={theme}
        isMobile={isMobile}
        rightInsetPx={desktopRightInset}
        bottomInsetPx={mobileBottomInset}
        onSelectPlace={(id) => {
          if (pickingOnMap) {
            const point = places.find((place) => place.id === id);
            if (point) mapPick(point.amapCoordinate);
          } else {
            openPlaceDetail(id);
          }
        }}
        onClearSelection={() => {
          if (filterOpen) setFilterOpen(false);
          if (surface.kind === 'detail') {
            setSurface({ kind: 'none' });
            setPlaceDetail(null);
          }
        }}
        onMapPick={mapPick}
        onCancelPickMode={() => {
          const onCancel = mapPicker.current?.cancel;
          stopMapPick();
          onCancel?.();
          setPickMode(false);
          setRelocatingPlace(null);
        }}
        onLocateFeedback={(msg, tone) =>
          pushToast(msg, { tone: tone === 'error' ? 'error' : 'info' })
        }
      />

      {/* Floating top controls */}
      {!pickingOnMap && <FloatingControls
        isMobile={isMobile}
        searchText={searchText}
        onSearchChange={setSearchText}
        places={places}
        loadingPlaces={loadingPlaces}
        activeFilterCount={activeFilterCount}
        filterOpen={filterOpen}
        onToggleFilter={() => setFilterOpen((v) => !v)}
        onOpenAdd={() => {
          setFilterOpen(false);
          setRelocatingPlace(null);
          setPickedFormCoord(null);
          setDraftPin(null);
          setSurface({ kind: 'create' });
        }}
        basketCount={basket.count}
        basketOpen={surface.kind === 'basket' || surface.kind === 'routes'}
        onToggleBasket={() => {
          setFilterOpen(false);
          setPickMode(false);
          setSurface((prev) =>
            prev.kind === 'basket' || prev.kind === 'routes' ? { kind: 'none' } : { kind: 'basket' },
          );
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectPlace={(id) => openPlaceDetail(id)}
        rightInsetPx={desktopRightInset}
      />}

      {/* Filter Popover / Mobile Sheet */}
      {filterOpen && (
        <FilterPopover
          isMobile={isMobile}
          filters={filterOptions}
          collections={collections}
          value={activeFilters}
          matchedCount={places.length}
          onChange={setActiveFilters}
          onReset={() => setActiveFilters(EMPTY_FILTERS)}
          onChooseMapCenter={pickFilterCenter}
          onClose={() => setFilterOpen(false)}
        />
      )}

      {/* Detail Panel (Desktop Right / Mobile Bottom Sheet) */}
      {surface.kind === 'detail' && (
        <PlaceDetailPanel
          place={placeDetail}
          loading={loadingDetail}
          nearby={nearbyPlaces}
          loadingNearby={loadingNearby}
          inBasket={placeDetail ? basketIds.has(placeDetail.id) : false}
          basketIds={basketIds}
          isMobile={isMobile}
          mobileSnap={mobileSnap}
          onMobileSnapChange={setMobileSnap}
          onClose={() => {
            setSurface({ kind: 'none' });
            setPlaceDetail(null);
          }}
          onEdit={(place) => {
            setPickedFormCoord(null);
            setDraftPin({ lng: place.amapCoordinate.lng, lat: place.amapCoordinate.lat });
            setSurface({ kind: 'edit', place });
          }}
          onRelocate={(place) => {
            setRelocatingPlace(place);
            setPickMode(true);
            setDraftPin({ lng: place.amapCoordinate.lng, lat: place.amapCoordinate.lat });
            if (isMobile) setMobileSnap('half');
            pushToast(`点击地图任意位置更新「${place.name}」的坐标`, { tone: 'info' });
          }}
          onToggleBasket={(id) => void handleToggleBasket(id)}
          onSelectNearby={(id) => openPlaceDetail(id)}
          onQuickPatch={handleQuickPatch}
          onUploadImages={handleDetailUploadImages}
          onDeleteImage={handleDeleteImage}
          onDeletePlace={handleDeletePlace}
          onOpenLightbox={(idx) => setLightboxIndex(idx)}
          uploadingImages={uploadingImages}
          uploadFeedback={uploadFeedback}
          onCopySuccess={(msg) => pushToast(msg, { tone: 'ok' })}
        />
      )}

      {/* Create / Edit Place Form */}
      {(surface.kind === 'create' || surface.kind === 'edit') && (
        <PlaceFormSheet
          key={surface.kind === 'edit' ? `edit-${surface.place.id}` : 'create-place'}
          mode={surface.kind}
          editingPlace={surface.kind === 'edit' ? surface.place : null}
          isMobile={isMobile}
          mapConfig={mapConfig}
          availableCategories={filterOptions.categories}
          availableTags={filterOptions.tags}
          pickedCoordinate={pickedFormCoord}
          pickMode={pickMode}
          onStartPickMode={() => setPickMode(true)}
          onStopPickMode={() => setPickMode(false)}
          onPreviewPoiCoord={(amapLng, amapLat) => {
            setDraftPin({ lng: amapLng, lat: amapLat });
            mapRef.current?.flyTo(amapLng, amapLat, 15.5);
          }}
          onInspectExistingPlace={(placeId) => openPlaceDetail(placeId)}
          onSaved={(saved, opts) => void handleFormSaved(saved, opts)}
          onClose={() => {
            setPickMode(false);
            setDraftPin(null);
            setPickedFormCoord(null);
            if (surface.kind === 'edit') {
              setSurface({ kind: 'detail', placeId: surface.place.id });
            } else {
              setSurface({ kind: 'none' });
            }
          }}
        />
      )}

      {surface.kind === 'basket' && (
        <BasketPanel
          isMobile={isMobile}
          basket={basket}
          onSelectPlace={(id) => openPlaceDetail(id)}
          onRemovePlace={(id) => void handleToggleBasket(id)}
          onPlan={() => setSurface({ kind: 'routes', initialView: 'edit' })}
          onSavedRoutes={() => setSurface({ kind: 'routes', initialView: 'saved' })}
          onClose={() => setSurface({ kind: 'none' })}
        />
      )}
      {surface.kind === 'routes' && (
        <RoutePanel
          isMobile={isMobile}
          basket={basket}
          initialView={surface.initialView}
          pickingOnMap={pickingOnMap}
          onPickOnMap={(onPicked) => startMapPick('点击地图选择路线位置', onPicked)}
          onRoutePreviewChange={setRouteOverlay}
          onFocusCoordinate={focusCoordinate}
          onFitCoordinates={fitCoordinates}
          onNotify={(msg, tone) => pushToast(msg, { tone: tone ?? 'ok' })}
          onClose={() => {
            stopMapPick();
            setRouteOverlay(null);
            setSurface({ kind: 'basket' });
          }}
        />
      )}
      {surface.kind === 'library' && (
        <LibraryPanel
          section={surface.section}
          isMobile={isMobile}
          pickingOnMap={pickingOnMap}
          collections={collections}
          onSectionChange={(section) => setSurface({ kind: 'library', section })}
          onCollectionsChange={(next) => {
            setCollections(next);
            if (activeFilters.collectionId) {
              if (next.some((item) => item.id === activeFilters.collectionId)) {
                void fetchPlaces();
              } else {
                setActiveFilters((current) => ({ ...current, collectionId: null }));
              }
            }
          }}
          onBrowseCollection={(collectionId) => {
            const target = collections.find((c) => c.id === collectionId);
            setSearchText('');
            setDebouncedSearch('');
            const nextFilters: ActiveFilters = { ...EMPTY_FILTERS, collectionId };
            setActiveFilters(nextFilters);
            setSurface({ kind: 'none' });
            if (target) pushToast(`已筛选合集「${target.name}」`, { tone: 'info' });
            void fetchPlaces('', nextFilters).then((list) => {
              if (list && list.length > 0) mapRef.current?.fitPlaces(list);
            });
          }}
          onFocusCoordinate={focusCoordinate}
          onPickOnMap={(onPicked) => startMapPick('点击地图选择常用出发点', onPicked)}
          onNotify={(msg, tone) => pushToast(msg, { tone: tone ?? 'ok' })}
          onClose={() => {
            stopMapPick();
            setSurface({ kind: 'none' });
          }}
        />
      )}

      {/* Settings & Backup Modal */}
      {settingsOpen && (
        <SettingsModal
          theme={theme}
          onThemeChange={setTheme}
          mapConfig={mapConfig}
          onRestored={handleRestored}
          onOpenLibrary={(section) => {
            setSettingsOpen(false);
            setFilterOpen(false);
            setPickMode(false);
            setSurface({ kind: 'library', section });
          }}
          onGeoJsonImported={async () => {
            await Promise.all([fetchPlaces(), api.getPlaceFilters().then(setFilterOptions)]);
          }}
          onLogout={handleLogout}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Image Lightbox */}
      {lightboxIndex !== null && placeDetail && placeDetail.images.length > 0 && (
        <ImageLightbox
          placeName={placeDetail.name}
          images={placeDetail.images}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onDelete={(imageId) => void handleDeleteImage(placeDetail.id, imageId)}
        />
      )}

      {/* Toast notifications (including Undo Delete) */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
