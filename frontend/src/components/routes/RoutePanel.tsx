import { useEffect, useRef, useState } from 'react';
import { Check, Navigation, Pencil, Plus, Route, Share2, Trash2, X } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../../api/client';
import type {
  Basket, CoordinateInput, RouteDetail, RouteDraft, RouteLocation, RouteMode, RoutePlan, SavedRoute,
} from '../../api/types';
import {
  amapNavigationUrl, getCurrentRouteLocation, pinRouteLocation, placeRouteLocation,
  ROUTE_MODE_LABELS, ROUTE_STOP_LIMIT, suggestStopOrder,
} from '../../utils/routes';
import { shareTrip } from '../../utils/sharing';
import { OrderedRouteStops } from './OrderedRouteStops';
import { RoutePointPicker } from './RoutePointPicker';
import { RouteResults } from './RouteResults';

interface Props {
  isMobile: boolean;
  basket: Basket;
  initialView: 'edit' | 'saved';
  pickingOnMap: boolean;
  onPickOnMap: (onPicked: (coordinate: CoordinateInput) => void) => void;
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

type PickTarget = { kind: 'origin' | 'destination' | 'add' | 'navigation' } |
  { kind: 'replace'; index: number };

const PICK_LABELS: Record<PickTarget['kind'], string> = {
  origin: '选择起点',
  destination: '选择终点',
  add: '添加途经地点',
  replace: '替换途经地点',
  navigation: '选择实际出发点',
};

const FINISH_TYPES = [
  ['last_stop', '最后一站'],
  ['return_to_origin', '返回起点'],
  ['custom', '自定义终点'],
] as const;

function draftFromEditor(editor: Editor): RouteDraft | null {
  if (!editor.origin?.amapCoordinate ||
    (editor.endKind === 'custom' && !editor.destination?.amapCoordinate) ||
    editor.stops.length === 0 || editor.stops.length > ROUTE_STOP_LIMIT) {
    return null;
  }
  const stopIds = editor.stops.flatMap((stop) => stop.endpoint.kind === 'place' ? [stop.endpoint.placeId] : []);
  return {
    mode: editor.mode,
    origin: editor.origin.endpoint,
    stopIds,
    endKind: editor.endKind,
    destination: editor.endKind === 'custom' ? editor.destination?.endpoint : null,
  };
}

export function RoutePanel({ isMobile, basket, initialView, pickingOnMap, onPickOnMap, onClose }: Props) {
  const [view, setView] = useState<'edit' | 'saved' | 'trip'>(initialView);
  const [editor, setEditor] = useState<Editor>(() => ({
    name: '', mode: 'transit', origin: null, stops: basket.items.map(placeRouteLocation),
    endKind: 'last_stop', destination: null,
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
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const planAbort = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      planAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (view !== 'saved') return;
    const controller = new AbortController();
    setLoadingSaved(true);
    api.listSavedRoutes(controller.signal)
      .then((routes) => { if (!controller.signal.aborted) setSavedRoutes(routes); })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure, '无法加载保存的路线'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingSaved(false); });
    return () => controller.abort();
  }, [view]);

  const draft = draftFromEditor(editor);
  const currentMode = view === 'trip' && trip ? trip.draft.mode : editor.mode;
  const completed = new Set(trip?.completedStopIds);
  const nextIndex = trip?.stops.findIndex((stop) =>
    stop.amapCoordinate && stop.endpoint.kind === 'place' && !completed.has(stop.endpoint.placeId)) ?? -1;
  const next = nextIndex >= 0 ? trip?.stops[nextIndex] :
    trip?.draft.endKind === 'last_stop' ? null : trip?.destination;
  const previous = trip?.stops.slice(0, nextIndex < 0 ? undefined : nextIndex)
    .reverse().find((stop) => stop.amapCoordinate);
  const nextPlace = next?.amapCoordinate ? next : null;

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

  async function calculate(body: RouteDraft) {
    clearPlan();
    const controller = new AbortController();
    planAbort.current = controller;
    setPlanning(true);
    try {
      const result = await api.planRoute(body, controller.signal);
      if (!controller.signal.aborted) setPlan(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure, '路线计算失败'));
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
      const result = await api.planRouteLeg({
        mode: currentMode,
        origin: leg.origin.endpoint,
        destination: leg.destination.endpoint,
        waypoints: leg.waypoints.map((point) => point.endpoint),
      }, controller.signal);
      if (!controller.signal.aborted) {
        setPlan((current) => current && ({
          ...current, legs: current.legs.map((item, at) => at === index ? result : item),
        }));
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure));
    } finally {
      if (!controller.signal.aborted) setRetrying(null);
    }
  }

  function showSaved() {
    clearPlan();
    setShareFeedback(null);
    setPick(null);
    setDeleteId(null);
    setNavigationFallback(null);
    setView('saved');
  }

  async function openTrip(id: string) {
    setBusy(true);
    setError('');
    try {
      const result = await api.getSavedRoute(id);
      if (!mounted.current) return;
      setTrip(result);
      setView('trip');
      void calculate(result.draft);
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法打开保存的路线'));
    } finally {
      setBusy(false);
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
      if (!plan) void calculate(result.draft);
    } catch (failure) {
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
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法删除路线'));
    } finally {
      setBusy(false);
    }
  }

  function editTrip() {
    if (!trip) return;
    clearPlan();
    setEditor({
      id: trip.id, name: trip.name, mode: trip.draft.mode, origin: trip.origin, stops: trip.stops,
      endKind: trip.draft.endKind, destination: trip.draft.endKind === 'custom' ? trip.destination : null,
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
    } catch (failure) {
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
        break;
      case 'destination':
        changeEditor((current) => ({ ...current, endKind: 'custom', destination: point }));
        break;
      case 'replace':
        changeEditor((current) => ({
          ...current, stops: current.stops.map((stop, index) => index === pick.index ? point : stop),
        }));
        break;
      case 'add':
        changeEditor((current) => ({ ...current, stops: [...current.stops, point] }));
        break;
    }
  }

  if (pickingOnMap) return null;

  const title = view === 'trip' ? trip?.name : view === 'saved' ? '保存的路线' : '规划路线';
  const content = (
    <div className={`basket-panel route-panel ${isMobile ? 'mobile-sheet-body' : 'desktop-side-panel'}`}>
      {isMobile && <div className="sheet-handle" />}
      <div className="basket-head">
        <h2 className="basket-title">{title}</h2>
        <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭路线面板">
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>
      <div className="basket-scroll">
        {error && <p className="form-error-banner" role="alert">{error}</p>}

        {pick ? (
          <RoutePointPicker key={pick.kind} label={PICK_LABELS[pick.kind]}
            stopOnly={pick.kind === 'add' || pick.kind === 'replace'}
            excludedIds={pick.kind === 'add' || pick.kind === 'replace'
              ? editor.stops.flatMap((stop) => stop.endpoint.kind === 'place' ? [stop.endpoint.placeId] : [])
              : undefined}
            allowLocation={pick.kind !== 'navigation'}
            onChoose={choose} onCancel={() => setPick(null)}
            onMap={() => onPickOnMap((coordinate) => choose(pinRouteLocation('地图选点', coordinate)))}
          />
        ) : view === 'saved' ? (
          <>
            {loadingSaved && <p role="status" className="route-muted">正在读取保存的路线…</p>}
            {!loadingSaved && savedRoutes.length === 0 && !error &&
              <p className="route-muted">还没有保存的路线</p>}
            {savedRoutes.length > 0 && (
              <ul className="basket-list ya-sunken">
                {savedRoutes.map((route) => (
                  <li className="basket-item route-saved" key={route.id}>
                    {deleteId === route.id ? (
                      <>
                        <span className="route-grow">删除「{route.name}」？</span>
                        <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={() => setDeleteId(null)}>取消</button>
                        <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm" disabled={busy}
                          onClick={() => void removeSavedRoute(route.id)}>确认删除</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="basket-item-main" disabled={busy}
                          onClick={() => void openTrip(route.id)}>
                          <Route size={17} strokeWidth={1.75} />
                          <div className="route-grow">
                            <div className="basket-item-name">{route.name}</div>
                            <span className="route-muted">{ROUTE_MODE_LABELS[route.draft.mode]} · {route.draft.stopIds.length} 站</span>
                          </div>
                        </button>
                        <button type="button" className="ya-icon-btn" aria-label={`删除路线「${route.name}」`}
                          disabled={busy} onClick={() => setDeleteId(route.id)}>
                          <Trash2 size={15} strokeWidth={1.75} />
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
            <label className="route-field">
              路线名称
              <input className="ya-input route-input" value={editor.name} maxLength={160} placeholder="保存时填写"
                onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <div className="route-options" aria-label="交通方式">
              {(Object.keys(ROUTE_MODE_LABELS) as RouteMode[]).map((mode) => (
                <button type="button" key={mode} aria-pressed={editor.mode === mode} disabled={busy}
                  onClick={() => { if (mode !== editor.mode) changeEditor((current) => ({ ...current, mode })); }}>
                  {ROUTE_MODE_LABELS[mode]}
                </button>
              ))}
            </div>
            <div className="route-field">
              起点
              <button type="button" className="ya-btn ya-btn-secondary route-point-button" onClick={() => setPick({ kind: 'origin' })}>
                {editor.origin?.name ?? '选择起点'}{editor.origin && !editor.origin.amapCoordinate ? ' · 已删除' : ''}
              </button>
            </div>
            <div className="route-section-head">
              <h3>途经地点</h3>
              <div className="route-toolbar">
                <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm"
                  disabled={!editor.origin?.amapCoordinate || editor.stops.filter((stop) => stop.amapCoordinate).length < 2}
                  onClick={() => editor.origin && setSuggestedStops(suggestStopOrder(editor.origin, editor.stops))}>
                  建议顺序
                </button>
                <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={() => setPick({ kind: 'add' })}
                  disabled={editor.stops.length >= ROUTE_STOP_LIMIT}>
                  <Plus size={15} strokeWidth={1.75} /> 加地点
                </button>
              </div>
            </div>
            {suggestedStops && (
              <section className="backup-well ya-sunken" aria-label="路线顺序建议">
                <p className="route-muted">从起点按直线距离逐站推荐</p>
                <ol className="route-order-preview">
                  {suggestedStops.map((stop) => (
                    <li key={stop.endpoint.kind === 'place' ? stop.endpoint.placeId : stop.name}>
                      {stop.name}{!stop.amapCoordinate && '（已删除）'}
                    </li>
                  ))}
                </ol>
                <div className="route-toolbar">
                  <button type="button" className="ya-btn ya-btn-primary ya-btn-sm"
                    onClick={() => changeEditor((current) => ({ ...current, stops: suggestedStops }))}>应用顺序</button>
                  <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={() => setSuggestedStops(null)}>取消</button>
                </div>
              </section>
            )}
            {editor.stops.length > ROUTE_STOP_LIMIT &&
              <p className="route-muted">一条路线最多 {ROUTE_STOP_LIMIT} 站，请先移除多出的地点。</p>}
            {editor.stops.length > 0 && (
              <OrderedRouteStops places={editor.stops}
                onMove={(from, to) => changeEditor((current) => {
                  const stops = [...current.stops];
                  const [point] = stops.splice(from, 1);
                  stops.splice(to, 0, point);
                  return { ...current, stops };
                })}
                onReplace={(index) => setPick({ kind: 'replace', index })}
                onRemove={(index) => changeEditor((current) => ({
                  ...current, stops: current.stops.filter((_, at) => at !== index),
                }))}
              />
            )}
            <div className="route-field">
              终点
              <div className="route-options" aria-label="终点类型">
                {FINISH_TYPES.map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={editor.endKind === value}
                    onClick={() => {
                      changeEditor((current) => ({ ...current, endKind: value }));
                      if (value === 'custom' && !editor.destination) setPick({ kind: 'destination' });
                    }}>{label}</button>
                ))}
              </div>
              {editor.endKind === 'custom' && (
                <button type="button" className="ya-btn ya-btn-secondary route-point-button"
                  onClick={() => setPick({ kind: 'destination' })}>
                  {editor.destination?.name ?? '选择终点'}{editor.destination && !editor.destination.amapCoordinate ? ' · 已删除' : ''}
                </button>
              )}
            </div>
            <div className="route-toolbar">
              <button type="button" className="ya-btn ya-btn-primary" disabled={!draft || planning || busy}
                onClick={() => { if (draft) void calculate(draft); }}>{planning ? '计算中…' : '计算路线'}</button>
              <button type="button" className="ya-btn ya-btn-secondary" disabled={!draft || !editor.name.trim() || busy || planning || retrying !== null}
                onClick={() => void save()}>{busy ? '保存中…' : '保存路线'}</button>
            </div>
          </fieldset>
        ) : trip && (
          <>
            <div className="route-toolbar">
              <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={showSaved} disabled={busy}>保存的路线</button>
              <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm" onClick={editTrip} disabled={busy}>
                <Pencil size={14} strokeWidth={1.75} /> 编辑路线
              </button>
              <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm" onClick={() => {
                void shareTrip(trip).then(setShareFeedback);
              }}>
                <Share2 size={14} strokeWidth={1.75} /> 分享路线
              </button>
            </div>
            {shareFeedback && <p className="route-muted" role="status">{shareFeedback}</p>}
            <p className="route-muted">{ROUTE_MODE_LABELS[trip.draft.mode]} · 计划起点 {trip.origin.name}
              {!trip.origin.amapCoordinate ? '（已删除）' : ''}</p>
            <ol className="basket-list ya-sunken">
              {trip.stops.map((stop, index) => {
                if (stop.endpoint.kind !== 'place') return null;
                const id = stop.endpoint.placeId;
                const done = completed.has(id);
                return (
                  <li className="basket-item route-stop" key={id} aria-current={index === nextIndex ? 'step' : undefined}>
                    <span className="basket-index ya-mono">{index + 1}</span>
                    <div className="route-grow">
                      <div className="basket-item-name">{stop.name}</div>
                      <span className="route-muted">{!stop.amapCoordinate ? '已删除' : done ? '已完成' : index === nextIndex ? '下一站' : '待到访'}</span>
                    </div>
                    {stop.amapCoordinate && (
                      <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" aria-pressed={done}
                        aria-label={`${done ? '取消完成' : '标记完成'}「${stop.name}」`}
                        onClick={() => void markProgress(id, !done)} disabled={busy}>
                        <Check size={15} strokeWidth={1.75} /> {done ? '已完成' : '标记完成'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
            {trip.draft.endKind !== 'last_stop' && trip.destination &&
              <p className="route-muted">终点 {trip.destination.name}{trip.destination.amapCoordinate ? '' : '（已删除）'}</p>}
            {nextPlace ? (
              <button type="button" className="ya-btn ya-btn-primary route-nav" disabled={busy}
                onClick={() => void navigateFromGps()}>
                <Navigation size={16} strokeWidth={1.75} /> 从当前位置导航到 {nextPlace.name}
              </button>
            ) : <p className="route-muted">{trip.stops.some((stop) => stop.amapCoordinate)
              ? '所有可用站点已完成' : '路线里的地点已删除，编辑路线可以替换地点'}</p>}
            {navigationFallback && (
              <div className="route-field ya-sunken route-nav-fallback" role="status">
                <span>请选择实际出发点。</span>
                <span className="route-muted">{navigationFallback}</span>
                <div className="route-toolbar">
                  <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={() => onPickOnMap((coord) => openNavigation(pinRouteLocation('地图选点', coord)))}>地图选点</button>
                  <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={() => setPick({ kind: 'navigation' })}>搜索出发点</button>
                  {previous && <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={() => openNavigation(previous)}>使用上一站</button>}
                </div>
              </div>
            )}
            <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" disabled={planning || retrying !== null}
              onClick={() => void calculate(trip.draft)}>{planning ? '正在重新算路…' : '重新计算交通时间'}</button>
          </>
        )}
        {!pick && view !== 'saved' && plan && <RouteResults plan={plan} retrying={retrying} onRetry={(i) => void retryLeg(i)} />}
      </div>
    </div>
  );

  return isMobile ? (
    <div className="modal-scrim bottom" onClick={onClose}>
      <div className="mobile-overlay-sheet" role="dialog" aria-label={title} aria-modal="true"
        onClick={(event) => event.stopPropagation()}>{content}</div>
    </div>
  ) : content;
}
