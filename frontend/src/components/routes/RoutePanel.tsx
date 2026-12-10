import { useEffect, useMemo, useRef, useState } from 'react';
import NumberFlow from '@number-flow/react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Car,
  Check,
  ChevronRight,
  Flag,
  Footprints,
  MapPin,
  Maximize2,
  Navigation,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Save,
  Share2,
  TrainFront,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../../api/client';
import type {
  Basket,
  CoordinateInput,
  RouteDetail,
  RouteDraft,
  RouteLocation,
  RouteMode,
  RoutePlan,
  SavedRoute,
} from '../../api/types';
import { formatTimestamp } from '../../utils/format';
import { glassHaptics } from '../../utils/glassHaptics';
import {
  amapNavigationUrl,
  getCurrentRouteLocation,
  pinRouteLocation,
  placeRouteLocation,
  ROUTE_MODE_LABELS,
  ROUTE_STOP_LIMIT,
  suggestStopOrder,
} from '../../utils/routes';
import {
  buildRouteExportData,
  canExportRoute,
  routeExportSourceFromDetail,
  type RouteExportData,
} from '../../utils/routeExport';
import type { MapRouteOverlay, MapRoutePoint } from '../MapCanvas/FallbackCanvasMap';
import { LiquidSegmented } from '../LiquidSegmented';
import { TextMorph } from '../glass/TextMorph';
import { OrderedRouteStops } from './OrderedRouteStops';
import { RouteExportSheet } from './RouteExportSheet';
import { RoutePointPicker } from './RoutePointPicker';
import { RouteResults } from './RouteResults';

interface Props {
  isMobile: boolean;
  basket: Basket;
  allowPoiSearch?: boolean;
  initialView: 'edit' | 'saved';
  pickingOnMap: boolean;
  onPickOnMap: (onPicked: (coordinate: CoordinateInput) => void) => void;
  onRoutePreviewChange: (overlay: MapRouteOverlay | null) => void;
  onFocusCoordinate: (lng: number, lat: number) => void;
  onFitCoordinates: (coords: Array<{ lng: number; lat: number }>) => void;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

interface Editor {
  id?: string;
  name: string;
  mode: RouteMode;
  origin: RouteLocation | null;
  stops: RouteLocation[];
  endKind: RouteDraft['endKind'];
  destination: RouteLocation | null;
}

type PickTarget =
  | { kind: 'origin' | 'destination' | 'add' | 'navigation' }
  | { kind: 'replace'; index: number };

const PICK_LABELS: Record<PickTarget['kind'], string> = {
  origin: '选择起点',
  destination: '选择终点',
  add: '添加途经地点',
  replace: '替换途经地点',
  navigation: '选择实际出发点',
};

const MODE_META: Array<{ mode: RouteMode; label: string; shortLabel: string }> = [
  { mode: 'transit', label: '公交 / 地铁', shortLabel: '公交地铁' },
  { mode: 'walking', label: '步行', shortLabel: '步行' },
  { mode: 'driving', label: '驾车 / 打车', shortLabel: '驾车打车' },
];

const FINISH_TYPES = [
  { value: 'last_stop' as const, label: '最后一站' },
  { value: 'return_to_origin' as const, label: '返回起点' },
  { value: 'custom' as const, label: '自定义终点' },
];

function ModeIcon({ mode, size = 14 }: { mode: RouteMode; size?: number }) {
  if (mode === 'walking') return <Footprints size={size} strokeWidth={1.85} />;
  if (mode === 'driving') return <Car size={size} strokeWidth={1.85} />;
  return <TrainFront size={size} strokeWidth={1.85} />;
}

function FinishIcon({ kind, size = 13 }: { kind: RouteDraft['endKind']; size?: number }) {
  if (kind === 'return_to_origin') return <Undo2 size={size} strokeWidth={1.85} />;
  if (kind === 'custom') return <MapPin size={size} strokeWidth={1.85} />;
  return <Flag size={size} strokeWidth={1.85} />;
}

function draftFromEditor(editor: Editor): RouteDraft | null {
  if (
    !editor.origin?.amapCoordinate ||
    (editor.endKind === 'custom' && !editor.destination?.amapCoordinate) ||
    editor.stops.length === 0 ||
    editor.stops.length > ROUTE_STOP_LIMIT
  ) {
    return null;
  }
  const stopIds = editor.stops.flatMap((stop) =>
    stop.endpoint.kind === 'place' ? [stop.endpoint.placeId] : [],
  );
  return {
    mode: editor.mode,
    origin: editor.origin.endpoint,
    stopIds,
    endKind: editor.endKind,
    destination: editor.endKind === 'custom' ? editor.destination?.endpoint : null,
  };
}

function buildOverlayFromPoints(params: {
  mode: RouteMode;
  origin: RouteLocation | null;
  stops: RouteLocation[];
  endKind: RouteDraft['endKind'];
  destination: RouteLocation | null;
  completedIds?: Set<string>;
  nextIndex?: number;
}): MapRouteOverlay | null {
  const { mode, origin, stops, endKind, destination, completedIds, nextIndex = -1 } = params;
  const points: MapRoutePoint[] = [];

  if (origin?.amapCoordinate) {
    points.push({
      key: 'route-origin',
      kind: 'origin',
      name: origin.name,
      lng: origin.amapCoordinate.lng,
      lat: origin.amapCoordinate.lat,
    });
  }

  stops.forEach((stop, idx) => {
    if (!stop.amapCoordinate) return;
    const placeId = stop.endpoint.kind === 'place' ? stop.endpoint.placeId : undefined;
    points.push({
      key: `route-stop-${placeId ?? idx}`,
      kind: 'stop',
      index: idx + 1,
      name: stop.name,
      lng: stop.amapCoordinate.lng,
      lat: stop.amapCoordinate.lat,
      completed: placeId ? completedIds?.has(placeId) : false,
      isNext: idx === nextIndex,
      placeId,
    });
  });

  if (endKind === 'custom' && destination?.amapCoordinate) {
    points.push({
      key: 'route-destination',
      kind: 'destination',
      name: destination.name,
      lng: destination.amapCoordinate.lng,
      lat: destination.amapCoordinate.lat,
    });
  } else if (endKind === 'return_to_origin' && origin?.amapCoordinate && points.length > 1) {
    points.push({
      key: 'route-return-origin',
      kind: 'origin',
      name: origin.name,
      lng: origin.amapCoordinate.lng,
      lat: origin.amapCoordinate.lat,
    });
  }

  return points.length > 0 ? { points, mode } : null;
}

export function RoutePanel({
  isMobile,
  basket,
  allowPoiSearch = true,
  initialView,
  pickingOnMap,
  onPickOnMap,
  onRoutePreviewChange,
  onFocusCoordinate,
  onFitCoordinates,
  onNotify,
  onClose,
}: Props) {
  const [view, setView] = useState<'edit' | 'saved' | 'trip'>(initialView);
  const [editor, setEditor] = useState<Editor>(() => ({
    name: '',
    mode: 'transit',
    origin: null,
    stops: basket.items.map(placeRouteLocation),
    endKind: 'last_stop',
    destination: null,
  }));
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
  const [trip, setTrip] = useState<RouteDetail | null>(null);
  const [pick, setPick] = useState<PickTarget | null>(null);
  const [plan, setPlan] = useState<RoutePlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [retrying, setRetrying] = useState<number | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [navigationFallback, setNavigationFallback] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [suggestedStops, setSuggestedStops] = useState<RouteLocation[] | null>(null);
  const [exportTarget, setExportTarget] = useState<
    { kind: 'live' } | { kind: 'saved'; data: RouteExportData } | null
  >(null);
  const [exportingSavedId, setExportingSavedId] = useState<string | null>(null);
  const planAbort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const autoFittedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      planAbort.current?.abort();
      onRoutePreviewChange(null);
    };
  }, [onRoutePreviewChange]);

  useEffect(() => {
    if (view !== 'saved') return;
    const controller = new AbortController();
    setLoadingSaved(true);
    api
      .listSavedRoutes(controller.signal)
      .then((routes) => {
        if (!controller.signal.aborted) setSavedRoutes(routes);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(getFriendlyErrorMessage(failure, '无法加载保存的路线'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSaved(false);
      });
    return () => controller.abort();
  }, [view]);

  const draft = draftFromEditor(editor);
  const currentMode = view === 'trip' && trip ? trip.draft.mode : editor.mode;
  const completed = useMemo(() => new Set(trip?.completedStopIds), [trip?.completedStopIds]);
  const nextIndex =
    trip?.stops.findIndex(
      (stop) =>
        stop.amapCoordinate &&
        stop.endpoint.kind === 'place' &&
        !completed.has(stop.endpoint.placeId),
    ) ?? -1;
  const next =
    nextIndex >= 0
      ? trip?.stops[nextIndex]
      : trip?.draft.endKind === 'last_stop'
        ? null
        : trip?.destination;
  const previous = trip?.stops
    .slice(0, nextIndex < 0 ? undefined : nextIndex)
    .reverse()
    .find((stop) => stop.amapCoordinate);
  const nextPlace = next?.amapCoordinate ? next : null;

  const validTripStops = trip?.stops.filter((stop) => Boolean(stop.amapCoordinate)) ?? [];
  const completedCount = validTripStops.filter(
    (stop) => stop.endpoint.kind === 'place' && completed.has(stop.endpoint.placeId),
  ).length;
  const progressPct =
    validTripStops.length > 0 ? Math.round((completedCount / validTripStops.length) * 100) : 0;

  const liveExportData = useMemo<RouteExportData | null>(() => {
    if (view === 'trip' && trip) {
      return buildRouteExportData(routeExportSourceFromDetail(trip, plan));
    }
    if (view === 'edit') {
      return buildRouteExportData({
        name: editor.name,
        mode: editor.mode,
        origin: editor.origin,
        stops: editor.stops,
        endKind: editor.endKind,
        destination: editor.destination,
        plan,
      });
    }
    return null;
  }, [view, trip, editor, plan]);

  const activeExportData =
    exportTarget?.kind === 'saved'
      ? exportTarget.data
      : exportTarget?.kind === 'live'
        ? liveExportData
        : null;

  const canExportLive = liveExportData !== null && canExportRoute(liveExportData);

  // Build active map overlay from current edit/trip state
  const activeOverlay = useMemo<MapRouteOverlay | null>(() => {
    if (view === 'saved') return null;
    if (view === 'trip' && trip) {
      return buildOverlayFromPoints({
        mode: trip.draft.mode,
        origin: trip.origin,
        stops: trip.stops,
        endKind: trip.draft.endKind,
        destination: trip.draft.endKind === 'custom' ? trip.destination : null,
        completedIds: completed,
        nextIndex,
      });
    }
    return buildOverlayFromPoints({
      mode: editor.mode,
      origin: editor.origin,
      stops: editor.stops,
      endKind: editor.endKind,
      destination: editor.destination,
    });
  }, [view, trip, completed, nextIndex, editor]);

  // Sync overlay to map
  useEffect(() => {
    onRoutePreviewChange(activeOverlay);
  }, [activeOverlay, onRoutePreviewChange]);

  // Auto-fit map when opening a trip or first entering edit with stops
  useEffect(() => {
    if (!activeOverlay || activeOverlay.points.length === 0) return;
    const fitKey =
      view === 'trip' && trip
        ? `trip:${trip.id}`
        : view === 'edit'
          ? `edit:${editor.id ?? 'draft'}`
          : null;
    if (fitKey && autoFittedKeyRef.current !== fitKey) {
      autoFittedKeyRef.current = fitKey;
      onFitCoordinates(activeOverlay.points.map((pt) => ({ lng: pt.lng, lat: pt.lat })));
    }
  }, [activeOverlay, view, trip, editor.id, onFitCoordinates]);

  function clearPlan() {
    planAbort.current?.abort();
    setPlan(null);
    setPlanning(false);
    setRetrying(null);
    setError('');
    setSuggestedStops(null);
  }

  function changeEditor(change: (current: Editor) => Editor) {
    clearPlan();
    setEditor(change);
  }

  async function calculate(body: RouteDraft, userTriggered = false) {
    clearPlan();
    const controller = new AbortController();
    planAbort.current = controller;
    setPlanning(true);
    try {
      const result = await api.planRoute(body, controller.signal);
      if (!controller.signal.aborted) {
        setPlan(result);
        if (userTriggered) glassHaptics.confirm();
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (userTriggered) glassHaptics.reject();
        setError(getFriendlyErrorMessage(failure, '路线计算失败'));
      }
    } finally {
      if (!controller.signal.aborted) setPlanning(false);
    }
  }

  async function retryLeg(index: number) {
    const leg = plan?.legs[index];
    if (!leg || retrying !== null) return;
    const controller = new AbortController();
    planAbort.current?.abort();
    planAbort.current = controller;
    setRetrying(index);
    setError('');
    try {
      const result = await api.planRouteLeg(
        {
          mode: currentMode,
          origin: leg.origin.endpoint,
          destination: leg.destination.endpoint,
          waypoints: leg.waypoints.map((point) => point.endpoint),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        glassHaptics.confirm();
        setPlan(
          (current) =>
            current && {
              ...current,
              legs: current.legs.map((item, at) => (at === index ? result : item)),
            },
        );
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        glassHaptics.reject();
        setError(getFriendlyErrorMessage(failure));
      }
    } finally {
      if (!controller.signal.aborted) setRetrying(null);
    }
  }

  function showSaved() {
    clearPlan();
    setExportTarget(null);
    setPick(null);
    setDeleteId(null);
    setNavigationFallback(null);
    setView('saved');
  }

  function startNewDraft() {
    clearPlan();
    setPick(null);
    setExportTarget(null);
    setNavigationFallback(null);
    autoFittedKeyRef.current = null;
    setEditor({
      name: '',
      mode: 'transit',
      origin: null,
      stops: basket.items.map(placeRouteLocation),
      endKind: 'last_stop',
      destination: null,
    });
    setView('edit');
  }

  async function openTrip(id: string) {
    setBusy(true);
    setError('');
    setExportTarget(null);
    try {
      const result = await api.getSavedRoute(id);
      if (!mounted.current) return;
      autoFittedKeyRef.current = null;
      setTrip(result);
      setView('trip');
      void calculate(result.draft);
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法打开保存的路线'));
    } finally {
      setBusy(false);
    }
  }

  async function quickExportSavedRoute(id: string) {
    setExportingSavedId(id);
    setError('');
    try {
      const detail = await api.getSavedRoute(id);
      if (!mounted.current) return;
      const data = buildRouteExportData(routeExportSourceFromDetail(detail, null));
      if (!canExportRoute(data)) {
        onNotify?.('这条路线里已没有可导出的有效地点', 'info');
        return;
      }
      setExportTarget({ kind: 'saved', data });
    } catch (failure) {
      if (mounted.current) {
        setError(getFriendlyErrorMessage(failure, '无法读取路线详情以导出'));
      }
    } finally {
      if (mounted.current) setExportingSavedId(null);
    }
  }

  async function save() {
    if (!draft || !editor.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.saveRoute({ name: editor.name, draft }, editor.id);
      if (!mounted.current) return;
      setTrip(result);
      setView('trip');
      glassHaptics.confirm();
      onNotify?.(`已保存路线「${result.name}」`, 'ok');
      if (!plan) void calculate(result.draft, false);
    } catch (failure) {
      glassHaptics.reject();
      setError(getFriendlyErrorMessage(failure, '无法保存路线'));
    } finally {
      setBusy(false);
    }
  }

  async function removeSavedRoute(id: string) {
    setBusy(true);
    setError('');
    try {
      await api.deleteSavedRoute(id);
      setSavedRoutes((current) => current.filter((route) => route.id !== id));
      setDeleteId(null);
      glassHaptics.confirm();
      onNotify?.('已删除路线', 'info');
    } catch (failure) {
      glassHaptics.reject();
      setError(getFriendlyErrorMessage(failure, '无法删除路线'));
    } finally {
      setBusy(false);
    }
  }

  function editTrip() {
    if (!trip) return;
    clearPlan();
    setExportTarget(null);
    setEditor({
      id: trip.id,
      name: trip.name,
      mode: trip.draft.mode,
      origin: trip.origin,
      stops: trip.stops,
      endKind: trip.draft.endKind,
      destination: trip.draft.endKind === 'custom' ? trip.destination : null,
    });
    setNavigationFallback(null);
    setView('edit');
  }

  async function markProgress(id: string, checked: boolean) {
    if (!trip) return;
    setBusy(true);
    setError('');
    try {
      setTrip(await api.setRouteProgress(trip.id, id, checked));
      setNavigationFallback(null);
      if (checked) glassHaptics.confirm();
      else glassHaptics.selection();
    } catch (failure) {
      glassHaptics.reject();
      setError(getFriendlyErrorMessage(failure, '无法更新出行进度'));
    } finally {
      setBusy(false);
    }
  }

  function openNavigation(origin: RouteLocation) {
    if (!nextPlace || !trip) return;
    const url = amapNavigationUrl(origin, nextPlace, trip.draft.mode);
    if (url) window.location.assign(url);
  }

  async function navigateFromGps() {
    setBusy(true);
    setError('');
    setNavigationFallback(null);
    try {
      const location = await getCurrentRouteLocation();
      if (mounted.current) openNavigation(location);
    } catch (failure) {
      if (mounted.current) setNavigationFallback(getFriendlyErrorMessage(failure, '定位不可用'));
    } finally {
      setBusy(false);
    }
  }

  function choose(point: RouteLocation) {
    if (!pick) return;
    setPick(null);
    if (pick.kind === 'navigation') {
      openNavigation(point);
      return;
    }
    switch (pick.kind) {
      case 'origin':
        changeEditor((current) => ({ ...current, origin: point }));
        if (point.amapCoordinate) onFocusCoordinate(point.amapCoordinate.lng, point.amapCoordinate.lat);
        break;
      case 'destination':
        changeEditor((current) => ({ ...current, endKind: 'custom', destination: point }));
        if (point.amapCoordinate) onFocusCoordinate(point.amapCoordinate.lng, point.amapCoordinate.lat);
        break;
      case 'replace':
        changeEditor((current) => ({
          ...current,
          stops: current.stops.map((stop, index) => (index === pick.index ? point : stop)),
        }));
        break;
      case 'add':
        changeEditor((current) => ({ ...current, stops: [...current.stops, point] }));
        break;
    }
  }

  if (pickingOnMap) return null;

  const title =
    view === 'trip'
      ? (trip?.name ?? '路线行程')
      : view === 'saved'
        ? '保存的路线'
        : editor.id
          ? '编辑路线'
          : '规划路线';

  const subtitle =
    view === 'trip' && trip
      ? `${ROUTE_MODE_LABELS[trip.draft.mode]} · 已完成 ${completedCount} / ${validTripStops.length} 站`
      : view === 'saved'
        ? `共 ${savedRoutes.length} 条已保存行程`
        : `${ROUTE_MODE_LABELS[editor.mode]} · ${editor.stops.length} 个途经地点`;

  const handleBack = () => {
    if (pick) {
      setPick(null);
      return;
    }
    if (view === 'trip') {
      showSaved();
      return;
    }
    if (view === 'edit' && editor.id && trip) {
      setView('trip');
      if (!plan && !planning) void calculate(trip.draft);
      return;
    }
    onClose();
  };

  const content = (
    <div className={`basket-panel route-panel ${isMobile ? 'mobile-sheet-body' : 'desktop-side-panel'}`}>
      {isMobile && <div className="sheet-handle" />}

      <div className="basket-head route-head">
        <div className="route-head-left">
          <button
            type="button"
            className="ya-icon-btn"
            onClick={handleBack}
            aria-label={view === 'trip' ? '返回保存的路线' : '返回上一页'}
            title={view === 'trip' ? '返回保存的路线' : '返回'}
          >
            <ArrowLeft size={18} strokeWidth={1.75} />
          </button>
          <div className="route-head-titles">
            <h2 className="basket-title">{title}</h2>
            <p className="basket-sub">{subtitle}</p>
          </div>
        </div>

        <div className="detail-head-actions">
          {activeOverlay && activeOverlay.points.length > 0 && (
            <button
              type="button"
              className="ya-icon-btn"
              onClick={() =>
                onFitCoordinates(activeOverlay.points.map((pt) => ({ lng: pt.lng, lat: pt.lat })))
              }
              title="在地图框选整条路线"
              aria-label="在地图框选整条路线"
            >
              <Maximize2 size={16} strokeWidth={1.75} />
            </button>
          )}
          <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭路线面板">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="basket-scroll">
        {error && (
          <p className="form-error-banner" role="alert">
            <AlertTriangle size={14} strokeWidth={2} />
            <span>{error}</span>
          </p>
        )}

        {pick ? (
          <RoutePointPicker
            key={pick.kind}
            label={PICK_LABELS[pick.kind]}
            stopOnly={pick.kind === 'add' || pick.kind === 'replace'}
            excludedIds={
              pick.kind === 'add' || pick.kind === 'replace'
                ? editor.stops.flatMap((stop) =>
                    stop.endpoint.kind === 'place' ? [stop.endpoint.placeId] : [],
                  )
                : undefined
            }
            allowLocation={pick.kind !== 'navigation'}
            allowPoiSearch={allowPoiSearch}
            onChoose={choose}
            onCancel={() => setPick(null)}
            onMap={() => onPickOnMap((coordinate) => choose(pinRouteLocation('地图选点', coordinate)))}
          />
        ) : view === 'saved' ? (
          <>
            <div className="route-toolbar">
              <button
                type="button"
                className="ya-btn ya-btn-secondary ya-btn-sm"
                onClick={startNewDraft}
              >
                <Plus size={14} strokeWidth={2} />
                <span>{basket.count > 0 ? `从清单新建（${basket.count} 站）` : '新建空白路线'}</span>
              </button>
            </div>

            {loadingSaved && (
              <div className="route-status-row" role="status">
                <span className="ya-breathe" />
                <span>正在读取保存的路线…</span>
              </div>
            )}

            {!loadingSaved && savedRoutes.length === 0 && !error && (
              <div className="basket-empty ya-sunken">
                <Route size={24} strokeWidth={1.6} />
                <div className="basket-empty-title">还没有保存的路线</div>
                <div className="basket-empty-sub">
                  先把顺路想去的地点收进路线清单，排好顺序算出时间后就能保存下来，出门直接拿手机跟着走。
                </div>
              </div>
            )}

            {savedRoutes.length > 0 && (
              <ul className="basket-list ya-sunken">
                {savedRoutes.map((route) => (
                  <li className="basket-item route-saved" key={route.id}>
                    {deleteId === route.id ? (
                      <div className="route-delete-inline">
                        <span className="route-grow">确定删除「{route.name}」？</span>
                        <div className="route-toolbar">
                          <button
                            type="button"
                            className="ya-btn ya-btn-ghost ya-btn-sm"
                            onClick={() => setDeleteId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="ya-btn ya-btn-danger ya-btn-sm"
                            disabled={busy}
                            onClick={() => void removeSavedRoute(route.id)}
                          >
                            确认删除
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="basket-item-main"
                          disabled={busy}
                          onClick={() => void openTrip(route.id)}
                        >
                          <span className="route-saved-icon">
                            <ModeIcon mode={route.draft.mode} size={15} />
                          </span>
                          <div className="route-grow">
                            <div className="basket-item-name">{route.name}</div>
                            <span className="basket-item-sub">
                              {ROUTE_MODE_LABELS[route.draft.mode]} · {route.draft.stopIds.length} 站 ·{' '}
                              {formatTimestamp(route.updatedAt)}
                            </span>
                          </div>
                          <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                        </button>
                        <button
                          type="button"
                          className="ya-icon-btn compact"
                          aria-label={`导出路线「${route.name}」`}
                          title="导出路线"
                          disabled={busy || exportingSavedId !== null}
                          onClick={() => void quickExportSavedRoute(route.id)}
                        >
                          {exportingSavedId === route.id ? (
                            <span className="ya-breathe" />
                          ) : (
                            <Share2 size={14} strokeWidth={1.75} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="ya-icon-btn compact"
                          aria-label={`删除路线「${route.name}」`}
                          title="删除路线"
                          disabled={busy || exportingSavedId !== null}
                          onClick={() => setDeleteId(route.id)}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : view === 'edit' ? (
          <fieldset className="route-fields" disabled={busy}>
            {/* Name & Transport Mode */}
            <div className="route-field">
              <label className="form-label" htmlFor="route-name-input">
                路线名称
              </label>
              <input
                id="route-name-input"
                className="ya-input"
                value={editor.name}
                maxLength={160}
                placeholder="如：周六南岸废墟线（保存时必填）"
                onChange={(event) =>
                  setEditor((current) => ({ ...current, name: event.target.value }))
                }
              />
            </div>

            <div className="route-field">
              <span className="form-label">交通方式</span>
              <LiquidSegmented
                className="ya-sunken"
                ariaLabel="交通方式"
                value={editor.mode}
                disabled={busy}
                onChange={(mode) => changeEditor((current) => ({ ...current, mode }))}
                options={MODE_META.map(({ mode, shortLabel }) => ({
                  value: mode,
                  label: (
                    <>
                      <ModeIcon mode={mode} size={14} />
                      <span>{shortLabel}</span>
                    </>
                  ),
                }))}
              />
            </div>

            {/* Origin Endpoint */}
            <div className="route-field">
              <span className="form-label">出发起点</span>
              <button
                type="button"
                className={`route-endpoint-trigger ya-sunken ${editor.origin ? 'filled' : ''}`}
                onClick={() => setPick({ kind: 'origin' })}
              >
                <span className="route-endpoint-badge origin">起</span>
                <span className="route-grow">
                  {editor.origin?.name ?? '选择起点（当前位置 / 地图 / 常用出发点）'}
                  {editor.origin && !editor.origin.amapCoordinate ? ' · 已删除' : ''}
                </span>
                <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
              </button>
            </div>

            {/* Ordered Stops */}
            <div className="route-section-head">
              <h3>
                途经地点{' '}
                <span className="route-count-meta ya-mono">
                  {editor.stops.length} / {ROUTE_STOP_LIMIT}
                </span>
              </h3>
              <div className="route-toolbar">
                <button
                  type="button"
                  className="ya-btn ya-btn-ghost ya-btn-sm"
                  disabled={
                    !editor.origin?.amapCoordinate ||
                    editor.stops.filter((stop) => stop.amapCoordinate).length < 2
                  }
                  onClick={() =>
                    editor.origin &&
                    setSuggestedStops(suggestStopOrder(editor.origin, editor.stops))
                  }
                  title="从起点按直线距离逐站推荐顺序"
                >
                  <ArrowDownUp size={13} strokeWidth={1.85} />
                  <span>建议顺序</span>
                </button>
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={() => setPick({ kind: 'add' })}
                  disabled={editor.stops.length >= ROUTE_STOP_LIMIT}
                >
                  <Plus size={14} strokeWidth={2} />
                  <span>加地点</span>
                </button>
              </div>
            </div>

            {suggestedStops && (
              <section className="route-suggest-card ya-sunken" aria-label="路线顺序建议">
                <div className="route-suggest-head">
                  <strong>推荐访问顺序</strong>
                  <span className="route-muted">从起点按直线距离逐站最近推算</span>
                </div>
                <ol className="route-order-preview">
                  {suggestedStops.map((stop, idx) => (
                    <li
                      key={
                        stop.endpoint.kind === 'place'
                          ? stop.endpoint.placeId
                          : `${stop.name}-${idx}`
                      }
                    >
                      <span className="route-mini-idx ya-mono">{idx + 1}</span>
                      <span>
                        {stop.name}
                        {!stop.amapCoordinate && '（已删除）'}
                      </span>
                    </li>
                  ))}
                </ol>
                <div className="route-toolbar">
                  <button
                    type="button"
                    className="ya-btn ya-btn-primary ya-btn-sm"
                    onClick={() => {
                      glassHaptics.snap();
                      changeEditor((current) => ({ ...current, stops: suggestedStops }));
                    }}
                  >
                    应用建议顺序
                  </button>
                  <button
                    type="button"
                    className="ya-btn ya-btn-ghost ya-btn-sm"
                    onClick={() => setSuggestedStops(null)}
                  >
                    保持原顺序
                  </button>
                </div>
              </section>
            )}

            {editor.stops.length > ROUTE_STOP_LIMIT && (
              <p className="form-error-banner">
                <AlertTriangle size={14} strokeWidth={2} />
                <span>一条路线最多 {ROUTE_STOP_LIMIT} 站，请先移除多余地点。</span>
              </p>
            )}

            {editor.stops.length > 0 ? (
              <OrderedRouteStops
                places={editor.stops}
                onMove={(from, to) =>
                  changeEditor((current) => {
                    const stops = [...current.stops];
                    const [point] = stops.splice(from, 1);
                    stops.splice(to, 0, point);
                    return { ...current, stops };
                  })
                }
                onReplace={(index) => setPick({ kind: 'replace', index })}
                onRemove={(index) =>
                  changeEditor((current) => ({
                    ...current,
                    stops: current.stops.filter((_, at) => at !== index),
                  }))
                }
                onFocusCoordinate={onFocusCoordinate}
              />
            ) : (
              <div className="route-empty-well ya-sunken">
                <span>还没有途经地点，点击右上角「加地点」加入收藏</span>
              </div>
            )}

            {/* Destination */}
            <div className="route-field">
              <span className="form-label">终点安排</span>
              <LiquidSegmented
                className="ya-sunken"
                ariaLabel="终点类型"
                value={editor.endKind}
                disabled={busy}
                onChange={(value) => {
                  changeEditor((current) => ({ ...current, endKind: value }));
                  if (value === 'custom' && !editor.destination) {
                    setPick({ kind: 'destination' });
                  }
                }}
                options={FINISH_TYPES.map(({ value, label }) => ({
                  value,
                  label: (
                    <>
                      <FinishIcon kind={value} />
                      <span>{label}</span>
                    </>
                  ),
                }))}
              />
              {editor.endKind === 'custom' && (
                <button
                  type="button"
                  className={`route-endpoint-trigger ya-sunken ${editor.destination ? 'filled' : ''}`}
                  onClick={() => setPick({ kind: 'destination' })}
                >
                  <span className="route-endpoint-badge dest">终</span>
                  <span className="route-grow">
                    {editor.destination?.name ?? '选择自定义终点'}
                    {editor.destination && !editor.destination.amapCoordinate ? ' · 已删除' : ''}
                  </span>
                  <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                </button>
              )}
            </div>
          </fieldset>
        ) : (
          trip && (
            <>
              {/* Trip Progress & Quick Actions Card */}
              <div className="trip-overview ya-sunken">
                <div className="trip-overview-top">
                  <span className="ya-badge primary">
                    <ModeIcon mode={trip.draft.mode} size={13} />
                    <span>{ROUTE_MODE_LABELS[trip.draft.mode]}</span>
                  </span>
                  <span className="trip-progress-text ya-mono">
                    <NumberFlow value={completedCount} /> / {validTripStops.length} 站已完成
                  </span>
                </div>
                <div className="trip-progress-track" aria-hidden="true">
                  <div className="trip-progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
                <div className="trip-action-row">
                  <button
                    type="button"
                    className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={editTrip}
                    disabled={busy}
                  >
                    <Pencil size={13} strokeWidth={1.85} />
                    <span>编辑路线</span>
                  </button>
                  <button
                    type="button"
                    className="ya-btn ya-btn-secondary ya-btn-sm"
                    disabled={!canExportLive || busy}
                    onClick={() => setExportTarget({ kind: 'live' })}
                  >
                    <Share2 size={13} strokeWidth={1.85} />
                    <span>导出</span>
                  </button>
                  <button
                    type="button"
                    className="ya-btn ya-btn-ghost ya-btn-sm"
                    onClick={showSaved}
                    disabled={busy}
                  >
                    全部路线
                  </button>
                </div>
              </div>

              {/* Hero Navigation CTA */}
              {nextPlace ? (
                <button
                  type="button"
                  className="ya-btn ya-btn-primary route-nav-hero"
                  disabled={busy}
                  onClick={() => void navigateFromGps()}
                >
                  {busy ? (
                    <span className="ya-breathe" />
                  ) : (
                    <Navigation size={16} strokeWidth={1.85} />
                  )}
                  <span>从当前位置导航到 {nextPlace.name}</span>
                </button>
              ) : (
                <div className="trip-done-banner ya-sunken">
                  <Check size={16} strokeWidth={2.2} />
                  <span>
                    {trip.stops.some((stop) => stop.amapCoordinate)
                      ? '这条路线的所有可用站点都已打卡完成'
                      : '路线里的地点均已删除，可点击「编辑路线」替换站点'}
                  </span>
                </div>
              )}

              {navigationFallback && (
                <div className="route-nav-fallback ya-sunken" role="status">
                  <div className="route-fallback-title">
                    <AlertTriangle size={14} strokeWidth={2} />
                    <span>无法获取当前位置，请选择出发点</span>
                  </div>
                  <p className="route-muted">{navigationFallback}</p>
                  <div className="route-toolbar">
                    <button
                      type="button"
                      className="ya-btn ya-btn-secondary ya-btn-sm"
                      onClick={() =>
                        onPickOnMap((coord) => openNavigation(pinRouteLocation('地图选点', coord)))
                      }
                    >
                      地图选点
                    </button>
                    <button
                      type="button"
                      className="ya-btn ya-btn-secondary ya-btn-sm"
                      onClick={() => setPick({ kind: 'navigation' })}
                    >
                      搜索出发点
                    </button>
                    {previous && (
                      <button
                        type="button"
                        className="ya-btn ya-btn-secondary ya-btn-sm"
                        onClick={() => openNavigation(previous)}
                      >
                        使用上一站
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Trip Stop Timeline Rail */}
              <div className="trip-timeline ya-sunken">
                <div className="trip-rail-row endpoint">
                  <span className="trip-rail-node origin">起</span>
                  <button
                    type="button"
                    className="trip-stop-focus"
                    disabled={!trip.origin.amapCoordinate}
                    onClick={() =>
                      trip.origin.amapCoordinate &&
                      onFocusCoordinate(trip.origin.amapCoordinate.lng, trip.origin.amapCoordinate.lat)
                    }
                  >
                    <span className="trip-endpoint-label">计划起点</span>
                    <span className="trip-stop-name">
                      {trip.origin.name}
                      {!trip.origin.amapCoordinate ? '（已删除）' : ''}
                    </span>
                  </button>
                </div>

                {trip.stops.map((stop, index) => {
                  if (stop.endpoint.kind !== 'place') return null;
                  const id = stop.endpoint.placeId;
                  const done = completed.has(id);
                  const isNext = index === nextIndex;
                  const deleted = !stop.amapCoordinate;
                  return (
                    <div
                      key={id}
                      className={`trip-rail-row stop ${done ? 'done' : ''} ${isNext ? 'next' : ''} ${deleted ? 'deleted' : ''}`}
                      aria-current={isNext ? 'step' : undefined}
                    >
                      <span
                        className={`trip-rail-node ya-mono ${done ? 'done' : isNext ? 'next' : ''}`}
                      >
                        {done ? <Check size={12} strokeWidth={2.5} /> : index + 1}
                      </span>
                      <button
                        type="button"
                        className="trip-stop-focus"
                        disabled={deleted}
                        onClick={() =>
                          stop.amapCoordinate &&
                          onFocusCoordinate(stop.amapCoordinate.lng, stop.amapCoordinate.lat)
                        }
                      >
                        <span className="trip-stop-name">{stop.name}</span>
                        <span className="trip-stop-state">
                          {deleted ? '已删除' : done ? '已完成' : isNext ? '下一站' : '待到访'}
                        </span>
                      </button>
                      {!deleted && (
                        <button
                          type="button"
                          data-glass-tier={done ? undefined : 'dew'}
                          className={`trip-check-btn ${done ? 'checked' : ''}`}
                          aria-pressed={done}
                          aria-label={`${done ? '取消完成' : '标记完成'}「${stop.name}」`}
                          onClick={() => void markProgress(id, !done)}
                          disabled={busy}
                        >
                          <Check size={14} strokeWidth={2.2} />
                          <TextMorph>{done ? '已去' : '打卡'}</TextMorph>
                        </button>
                      )}
                    </div>
                  );
                })}

                {trip.draft.endKind !== 'last_stop' && trip.destination && (
                  <div className="trip-rail-row endpoint">
                    <span className="trip-rail-node dest">终</span>
                    <button
                      type="button"
                      className="trip-stop-focus"
                      disabled={!trip.destination.amapCoordinate}
                      onClick={() =>
                        trip.destination?.amapCoordinate &&
                        onFocusCoordinate(
                          trip.destination.amapCoordinate.lng,
                          trip.destination.amapCoordinate.lat,
                        )
                      }
                    >
                      <span className="trip-endpoint-label">
                        {trip.draft.endKind === 'return_to_origin' ? '终点（返回起点）' : '计划终点'}
                      </span>
                      <span className="trip-stop-name">
                        {trip.destination.name}
                        {!trip.destination.amapCoordinate ? '（已删除）' : ''}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div className="route-section-head">
                <h3>交通时间估算</h3>
                <button
                  type="button"
                  className="ya-btn ya-btn-ghost ya-btn-sm"
                  disabled={planning || retrying !== null}
                  onClick={() => void calculate(trip.draft, true)}
                >
                  {planning ? <span className="ya-breathe" /> : <RotateCcw size={13} strokeWidth={1.85} />}
                  <span>{planning ? '算路中…' : '重新估算'}</span>
                </button>
              </div>
            </>
          )
        )}

        {!pick && view !== 'saved' && plan && (
          <RouteResults
            plan={plan}
            retrying={retrying}
            onRetry={(i) => void retryLeg(i)}
            onFocusCoordinate={onFocusCoordinate}
          />
        )}
      </div>

      {/* Sticky footer for route editor */}
      {!pick && view === 'edit' && (
        <div className="panel-footer-bar route-edit-footer">
          <button
            type="button"
            className="ya-btn ya-btn-primary panel-footer-main"
            disabled={!draft || planning || busy}
            onClick={() => {
              if (draft) void calculate(draft, true);
            }}
          >
            {planning ? <span className="ya-breathe" /> : <Route size={15} strokeWidth={1.85} />}
            <span>{planning ? '计算中…' : '计算路线'}</span>
          </button>
          <button
            type="button"
            className="ya-btn ya-btn-secondary"
            disabled={!draft || !editor.name.trim() || busy || planning || retrying !== null}
            onClick={() => void save()}
          >
            <Save size={15} strokeWidth={1.85} />
            <span>{busy ? '保存中…' : '保存'}</span>
          </button>
          <button
            type="button"
            className="ya-btn ya-btn-secondary"
            disabled={!canExportLive || busy}
            onClick={() => setExportTarget({ kind: 'live' })}
          >
            <Share2 size={15} strokeWidth={1.85} />
            <span>导出</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {isMobile ? (
        <div className="modal-scrim bottom" onClick={onClose}>
          <div
            className="mobile-overlay-sheet"
            role="dialog"
            aria-label={title}
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            {content}
          </div>
        </div>
      ) : (
        content
      )}

      {activeExportData && (
        <RouteExportSheet
          isMobile={isMobile}
          data={activeExportData}
          onNotify={onNotify}
          onClose={() => setExportTarget(null)}
        />
      )}
    </>
  );
}
