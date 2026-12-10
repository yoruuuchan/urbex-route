import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  type AnimationPlaybackControls,
  type MotionStyle,
} from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  MapPin,
  MessageSquareWarning,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Route,
  Search,
  Share,
  SlidersHorizontal,
  SquarePlus,
  Trash2,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_RELEASES_API,
  GITHUB_REPO_URL,
  PLACE_STATUS_LABELS,
  type Basket,
  type PlaceCollection,
  type PlaceSummary,
  type SavedRoute,
} from '../../api/types';
import { applyRubberBand, GLASS_SPRING } from '../../utils/glassOptics';
import { fpvHaptics, glassHaptics } from '../../utils/glassHaptics';
import { isTodayTimestamp, type RecentPlaceEntry } from '../../utils/recentSearches';
import { useUserProfile } from '../../utils/userProfile';
import { CategoryBadge } from '../CategoryBadge';
import { GlassConfirmDialog } from '../glass/GlassConfirmDialog';
import { GlassMenu } from '../glass/GlassMenu';
import { LiquidGlassLayer } from '../glass/LiquidGlassLayer';
import { EditablePlacesList } from './EditablePlacesList';
import { PinPlacesSheet } from './PinPlacesSheet';
import { requestFpvGyroPermission } from '../MapCanvas/DroneHudOverlay';
import { preloadEarthDiveBundle } from '../MapCanvas/MapStage';

export type MobileHomeSnap = 'collapsed' | 'half' | 'expanded';
export interface MobileHomeVisualState {
  heightPx: number;
  liftPx: number;
  mapControlsOpacity: number;
}

type HomeSubview = 'home' | 'places' | 'places-pinned' | 'places-saved' | 'recents' | 'routes';

interface MobileHomeSheetProps {
  snap: MobileHomeSnap;
  onSnapChange: (snap: MobileHomeSnap) => void;
  searchText: string;
  onSearchChange: (value: string) => void;
  places: PlaceSummary[];
  loadingPlaces: boolean;
  activeFilterCount: number;
  onOpenFilter: () => void;
  onOpenSettings: () => void;
  onOpenAddSheet: () => void;
  onOpenLibrary: (section: 'collections' | 'departures') => void;
  onOpenRoutePlanner: () => void;
  onOpenSavedRoutes: () => void;
  onSelectPlace: (placeId: string) => void;
  basket: Basket;
  basketIds: Set<string>;
  onToggleBasket: (placeId: string) => void;
  savedRoutes: SavedRoute[];
  collections: PlaceCollection[];
  recentPlaces: RecentPlaceEntry[];
  onRemoveRecent: (id: string) => void;
  onClearRecentScope: (scope: 'today' | 'earlier') => void;
  onSharePlaceSummary: (placeId: string, fallbackName: string) => void;
  onDeletePlaces: (targets: Array<{ id: string; name: string }>) => Promise<void>;
  onShareMyLocation: () => Promise<void>;
  onMarkMyLocation: () => Promise<void>;
  onOpenFeedback: () => void;
  onToast: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onActivateDroneHud?: () => void;
  onVisualStateChange?: (state: MobileHomeVisualState) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const COLLAPSED_BOTTOM_MARGIN = 24;
const COLLAPSED_HEIGHT = 60;
const OPEN_SHEET_INSET = 8;
const DOCK_TRAVEL = 84 - (COLLAPSED_BOTTOM_MARGIN - OPEN_SHEET_INSET);
const OPAQUE_VIEWPORT_RATIO = 0.64;
const MAP_CONTROLS_FADE_FRACTION = 0.3;

export const initialMobileHomeVisualState: MobileHomeVisualState = {
  heightPx: COLLAPSED_HEIGHT,
  liftPx: COLLAPSED_HEIGHT + COLLAPSED_BOTTOM_MARGIN,
  mapControlsOpacity: 1,
};

function getSnapHeights(viewportH: number) {
  const collapsed = COLLAPSED_HEIGHT;
  const half = Math.max(320, Math.round(viewportH * 0.52));
  const expanded = Math.max(half + 140, Math.round(viewportH * 0.92));
  return { collapsed, half, expanded };
}

// Lift includes the floating inset so the grabber follows the pointer as that inset closes.
function getPanelHeight(lift: number, collapsedLift: number): number {
  const dock = clamp((lift - collapsedLift) / DOCK_TRAVEL, 0, 1);
  return lift - (OPEN_SHEET_INSET + (1 - dock) * (COLLAPSED_BOTTOM_MARGIN - OPEN_SHEET_INSET));
}

export function MobileHomeSheet({
  snap,
  onSnapChange,
  searchText,
  onSearchChange,
  places,
  loadingPlaces,
  activeFilterCount,
  onOpenFilter,
  onOpenSettings,
  onOpenAddSheet,
  onOpenLibrary,
  onOpenRoutePlanner,
  onOpenSavedRoutes,
  onSelectPlace,
  basket,
  basketIds,
  onToggleBasket,
  savedRoutes,
  collections,
  recentPlaces,
  onRemoveRecent,
  onClearRecentScope,
  onSharePlaceSummary,
  onDeletePlaces,
  onShareMyLocation,
  onMarkMyLocation,
  onOpenFeedback,
  onToast,
  onActivateDroneHud,
  onVisualStateChange,
}: MobileHomeSheetProps) {
  const [subview, setSubview] = useState<HomeSubview>('home');
  const {
    avatarUrl,
    pinnedIds,
    savedOrderIds,
    togglePin,
    setPinnedOrder,
    addPinnedMany,
    removePinnedMany,
    setSavedOrder,
  } = useUserProfile();
  const [viewportH, setViewportH] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 844,
  );
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editingSubview, setEditingSubview] = useState<'places-pinned' | 'places-saved' | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedEditIds, setSelectedEditIds] = useState<Set<string>>(() => new Set());
  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    scope: 'places-pinned' | 'places-saved';
    items: PlaceSummary[];
  } | null>(null);
  const [deletingPending, setDeletingPending] = useState(false);
  const [locActionBusy, setLocActionBusy] = useState<'share' | 'mark' | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const versionTapsRef = useRef<{ count: number; lastTap: number }>({ count: 0, lastTap: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startLift: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
    halfZone: 'below' | 'above' | 'at';
  } | null>(null);
  const settleAnimation = useRef<AnimationPlaybackControls | null>(null);
  const releaseVelocity = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (snap === 'collapsed') {
      setSubview('home');
      setOpenMenuId(null);
      setEditingSubview(null);
      setMultiSelectMode(false);
      setSelectedEditIds(new Set());
      setPinSheetOpen(false);
      setPendingDelete(null);
    }
  }, [snap]);

  useEffect(() => {
    if (editingSubview && editingSubview !== subview) {
      setEditingSubview(null);
      setMultiSelectMode(false);
      setSelectedEditIds(new Set());
      setPendingDelete(null);
    }
    if (subview !== 'places-pinned') {
      setPinSheetOpen(false);
    }
  }, [subview, editingSubview]);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocPointer = (e: PointerEvent) => {
      if (e.target instanceof Element && !e.target.closest('.am-more-wrap')) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('pointerdown', onDocPointer);
    return () => document.removeEventListener('pointerdown', onDocPointer);
  }, [openMenuId]);

  const heights = useMemo(() => getSnapHeights(viewportH), [viewportH]);
  const opaqueHeight = clamp(viewportH * OPAQUE_VIEWPORT_RATIO, heights.collapsed + 1, heights.expanded);
  const mapControlsFadeDistance = (heights.expanded - heights.half) * MAP_CONTROLS_FADE_FRACTION;
  const collapsedLift = heights.collapsed + COLLAPSED_BOTTOM_MARGIN;
  const targetLift = snap === 'collapsed' ? collapsedLift : heights[snap] + OPEN_SHEET_INSET;
  const visualLift = useMotionValue(targetLift);
  const isMoving = dragging || settling;
  const isCollapsed = snap === 'collapsed' && !isMoving;
  const isOpaque = snap === 'expanded' && !isMoving;

  useLayoutEffect(() => {
    if (dragging) return;
    const distance = targetLift - visualLift.get();
    const momentum = releaseVelocity.current ?? visualLift.getVelocity();
    releaseVelocity.current = null;
    if (reduceMotion || (Math.abs(distance) < 0.25 && Math.abs(momentum) < 6)) {
      visualLift.jump(targetLift);
      setSettling(false);
      return;
    }

    setSettling(true);
    const maxVelocity = momentum * distance < 0 ? 310 : Math.min(1450, 140 + Math.abs(distance) * 12);
    const animation = animate(visualLift, targetLift, {
      ...GLASS_SPRING,
      velocity: clamp(momentum, -maxVelocity, maxVelocity),
      restDelta: 0.25,
      restSpeed: 6,
      onComplete: () => {
        settleAnimation.current = null;
        setSettling(false);
      },
    });
    settleAnimation.current = animation;
    return () => animation.stop();
  }, [dragging, reduceMotion, targetLift, visualLift]);

  const reportLift = useCallback((lift: number) => {
    const heightPx = getPanelHeight(lift, collapsedLift);
    const fade = clamp((heightPx - heights.half) / mapControlsFadeDistance, 0, 1);
    onVisualStateChange?.({
      heightPx,
      liftPx: lift,
      mapControlsOpacity: 1 - fade * fade * (3 - 2 * fade),
    });
  }, [collapsedLift, heights.half, mapControlsFadeDistance, onVisualStateChange]);
  useMotionValueEvent(visualLift, 'change', reportLift);

  useEffect(() => {
    reportLift(visualLift.get());
  }, [reportLift, visualLift]);

  const placeCoverById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of places) {
      if (p.coverImageUrl) map.set(p.id, p.coverImageUrl);
    }
    for (const item of basket.items) {
      if (item.coverImageUrl) map.set(item.id, item.coverImageUrl);
    }
    return map;
  }, [places, basket.items]);

  // Filter out stale recent entries whose place no longer exists in the library
  const activePlaceIds = useMemo(() => new Set(places.map((p) => p.id)), [places]);
  const validRecentPlaces = useMemo(
    () =>
      activePlaceIds.size > 0
        ? recentPlaces.filter((entry) => activePlaceIds.has(entry.placeId))
        : recentPlaces,
    [recentPlaces, activePlaceIds],
  );

  const pinnedPlaces = useMemo(() => {
    const byId = new Map(places.map((p) => [p.id, p]));
    return pinnedIds.map((id) => byId.get(id)).filter((p): p is PlaceSummary => Boolean(p));
  }, [places, pinnedIds]);

  const orderedSavedPlaces = useMemo(() => {
    if (savedOrderIds.length === 0) return places;
    const rank = new Map(savedOrderIds.map((id, index) => [id, index]));
    const known: PlaceSummary[] = [];
    const newlyAdded: PlaceSummary[] = [];
    for (const place of places) {
      if (rank.has(place.id)) known.push(place);
      else newlyAdded.push(place);
    }
    known.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    return [...newlyAdded, ...known];
  }, [places, savedOrderIds]);

  const isManagedPlacesSubview = subview === 'places-pinned' || subview === 'places-saved';
  const isEditingPlaces = isManagedPlacesSubview && editingSubview === subview;
  const activeEditablePlaces = subview === 'places-pinned' ? pinnedPlaces : orderedSavedPlaces;

  useEffect(() => {
    if (!isEditingPlaces) return;
    const validIds = new Set(activeEditablePlaces.map((place) => place.id));
    if (validIds.size === 0) {
      setEditingSubview(null);
      setMultiSelectMode(false);
      setSelectedEditIds(new Set());
      return;
    }
    setSelectedEditIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [isEditingPlaces, activeEditablePlaces]);

  const handleReorderPlaces = useCallback(
    (scope: 'places-pinned' | 'places-saved', fromIndex: number, toIndex: number) => {
      const source = scope === 'places-pinned' ? pinnedPlaces : orderedSavedPlaces;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= source.length ||
        toIndex >= source.length
      ) {
        return;
      }
      const nextIds = source.map((place) => place.id);
      const [moved] = nextIds.splice(fromIndex, 1);
      nextIds.splice(toIndex, 0, moved);
      if (scope === 'places-pinned') {
        setPinnedOrder(nextIds);
      } else {
        setSavedOrder(nextIds);
      }
    },
    [pinnedPlaces, orderedSavedPlaces, setPinnedOrder, setSavedOrder],
  );

  const handleToggleSelectPlace = useCallback((placeId: string) => {
    setSelectedEditIds((prev) => {
      const next = new Set(prev);
      if (next.has(placeId)) next.delete(placeId);
      else next.add(placeId);
      return next;
    });
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    glassHaptics.selection();
    const allIds = activeEditablePlaces.map((place) => place.id);
    setSelectedEditIds((prev) => {
      const allSelected = allIds.length > 0 && allIds.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(allIds);
    });
  }, [activeEditablePlaces]);

  const handleConfirmPendingDelete = useCallback(async () => {
    if (!pendingDelete || deletingPending) return;
    const { scope, items } = pendingDelete;
    const ids = items.map((item) => item.id);
    if (ids.length === 0) {
      setPendingDelete(null);
      return;
    }

    if (scope === 'places-pinned') {
      removePinnedMany(ids);
      glassHaptics.confirm();
      setPendingDelete(null);
      setSelectedEditIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      if (multiSelectMode) {
        setMultiSelectMode(false);
      }
      onToast(
        items.length === 1
          ? `已取消置顶「${items[0].name}」`
          : `已取消置顶 ${items.length} 个地点`,
        'ok',
      );
      return;
    }

    setDeletingPending(true);
    try {
      await onDeletePlaces(items.map((item) => ({ id: item.id, name: item.name })));
      setPendingDelete(null);
      setSelectedEditIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      if (multiSelectMode) {
        setMultiSelectMode(false);
      }
    } finally {
      setDeletingPending(false);
    }
  }, [pendingDelete, deletingPending, removePinnedMany, multiSelectMode, onToast, onDeletePlaces]);

  const allEditableSelected =
    activeEditablePlaces.length > 0 &&
    activeEditablePlaces.every((place) => selectedEditIds.has(place.id));

  const selectedEditablePlaces = useMemo(
    () => activeEditablePlaces.filter((place) => selectedEditIds.has(place.id)),
    [activeEditablePlaces, selectedEditIds],
  );

  const pinnedIdSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const unpinnedSelectedPlaces = useMemo(
    () => selectedEditablePlaces.filter((place) => !pinnedIdSet.has(place.id)),
    [selectedEditablePlaces, pinnedIdSet],
  );
  const allSelectedArePinned =
    selectedEditablePlaces.length > 0 && unpinnedSelectedPlaces.length === 0;

  const handleBatchTogglePin = useCallback(() => {
    if (selectedEditablePlaces.length === 0) return;
    if (allSelectedArePinned) {
      const ids = selectedEditablePlaces.map((place) => place.id);
      removePinnedMany(ids);
      glassHaptics.selection();
      setSelectedEditIds(new Set());
      setMultiSelectMode(false);
      onToast(
        selectedEditablePlaces.length === 1
          ? `已取消置顶「${selectedEditablePlaces[0].name}」`
          : `已取消置顶 ${selectedEditablePlaces.length} 个地点`,
        'ok',
      );
      return;
    }
    const idsToPin = unpinnedSelectedPlaces.map((place) => place.id);
    const added = addPinnedMany(idsToPin);
    if (added > 0) glassHaptics.snap();
    setSelectedEditIds(new Set());
    setMultiSelectMode(false);
    if (added === 1 && selectedEditablePlaces.length === 1) {
      onToast(`已置顶「${unpinnedSelectedPlaces[0].name}」`, 'ok');
    } else if (added < selectedEditablePlaces.length) {
      onToast(`已新置顶 ${added} 个地点（共 ${selectedEditablePlaces.length} 个已置顶）`, 'ok');
    } else if (added > 0) {
      onToast(`已置顶 ${added} 个地点`, 'ok');
    }
  }, [
    selectedEditablePlaces,
    allSelectedArePinned,
    unpinnedSelectedPlaces,
    removePinnedMany,
    addPinnedMany,
    onToast,
  ]);

  const confirmDialogCopy = useMemo(() => {
    if (!pendingDelete) return null;
    const { scope, items } = pendingDelete;
    const count = items.length;
    if (scope === 'places-pinned') {
      return count === 1
        ? {
            title: `取消置顶「${items[0].name}」？`,
            description: '仅从「已置顶」列表移除，不会删除地点本身，仍可在「已存地点」中查看。',
            confirmLabel: '取消置顶',
          }
        : {
            title: `取消置顶选中的 ${count} 个地点？`,
            description: '仅从「已置顶」列表移除，地点仍会保留在「已存地点」中。',
            confirmLabel: `取消置顶 (${count})`,
          };
    }
    return count === 1
      ? {
          title: `删除地点「${items[0].name}」？`,
          description: '删除后将从收藏地图与路线清单中移出，可在顶部提示中立即撤销。',
          confirmLabel: '删除',
        }
      : {
          title: `删除选中的 ${count} 个地点？`,
          description: '删除后将从收藏地图与路线清单中移出，可在顶部提示中立即撤销。',
          confirmLabel: `删除 (${count})`,
        };
  }, [pendingDelete]);

  const collectionNamesByPlaceId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const col of collections) {
      for (const pid of col.placeIds ?? []) {
        const list = map.get(pid) ?? [];
        list.push(col.name);
        map.set(pid, list);
      }
    }
    return map;
  }, [collections]);

  const previewRecents: RecentPlaceEntry[] = useMemo(() => {
    if (validRecentPlaces.length > 0) return validRecentPlaces.slice(0, 3);
    return places.slice(0, 3).map((place) => ({
      id: `fallback-${place.id}`,
      placeId: place.id,
      name: place.name,
      subtitle: place.address || place.category || '我的收藏',
      category: place.category ?? null,
      status: place.status,
      timestamp: Date.now(),
    }));
  }, [validRecentPlaces, places]);

  const todayRecents = useMemo(
    () => validRecentPlaces.filter((item) => isTodayTimestamp(item.timestamp)),
    [validRecentPlaces],
  );
  const earlierRecents = useMemo(
    () => validRecentPlaces.filter((item) => !isTodayTimestamp(item.timestamp)),
    [validRecentPlaces],
  );

  // Build route list cards (candidate basket + saved routes) with distinct covers per card
  const routeCards = useMemo(() => {
    const usedCovers = new Set<string>();
    const basketCover = basket.items.find((i) => i.coverImageUrl)?.coverImageUrl ?? null;
    if (basketCover) usedCovers.add(basketCover);

    const cards: Array<{
      id: string;
      kind: 'basket' | 'saved';
      title: string;
      count: number;
      subtitle: string;
      coverUrl: string | null;
      palette: string;
    }> = [
      {
        id: 'candidate-basket',
        kind: 'basket',
        title: '待规划路线清单',
        count: basket.count,
        subtitle: basket.count > 0 ? `${basket.count} 个地点` : '从地图挑选地点加入',
        coverUrl: basketCover,
        palette: 'linear-gradient(145deg, #4f6ce8 0%, #38bdf8 100%)',
      },
    ];

    const palettes = [
      'linear-gradient(145deg, #e06824 0%, #f59e0b 100%)',
      'linear-gradient(145deg, #1ea8a0 0%, #34d399 100%)',
      'linear-gradient(145deg, #6366f1 0%, #ec4899 100%)',
      'linear-gradient(145deg, #334155 0%, #64748b 100%)',
    ];

    savedRoutes.forEach((route, idx) => {
      const stopIds = route.draft.stopIds ?? [];
      const stopCount = stopIds.length;
      const doneCount = route.completedStopIds?.length ?? 0;
      const stopCovers = stopIds
        .map((id) => placeCoverById.get(id))
        .filter((url): url is string => Boolean(url));
      const uniqueStopCover = stopCovers.find((url) => !usedCovers.has(url));
      const fallbackPlaceCover = places
        .map((p) => p.coverImageUrl)
        .filter((url): url is string => Boolean(url))
        .find((url) => !usedCovers.has(url));
      const coverUrl =
        uniqueStopCover ??
        fallbackPlaceCover ??
        stopCovers[0] ??
        basketCover ??
        null;
      if (coverUrl) usedCovers.add(coverUrl);
      cards.push({
        id: route.id,
        kind: 'saved',
        title: route.name,
        count: stopCount,
        subtitle:
          doneCount > 0 ? `${stopCount} 个地点 · 已打卡 ${doneCount}` : `${stopCount} 个地点`,
        coverUrl,
        palette: palettes[idx % palettes.length],
      });
    });

    return cards;
  }, [basket, savedRoutes, places, placeCoverById]);

  const handleGrabPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button, input, a')) return;
    settleAnimation.current?.stop();
    const startLift = visualLift.get();
    const startHeight = getPanelHeight(startLift, collapsedLift);
    const halfZone: 'below' | 'above' | 'at' =
      startHeight <= heights.half - 12
        ? 'below'
        : startHeight >= heights.half + 12
          ? 'above'
          : 'at';
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startLift,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      moved: false,
      halfZone,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
  };

  const handleGrabPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    const instantVy = dt < 100 ? (e.clientY - drag.lastY) / dt : 0;
    drag.velocityY = drag.velocityY * 0.5 + instantVy * 0.5;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const lift = drag.startLift - dy;
    const expandedLift = heights.expanded + OPEN_SHEET_INSET;
    const nextLift =
      lift > expandedLift
        ? expandedLift + applyRubberBand(lift - expandedLift, 34)
        : lift < collapsedLift
          ? collapsedLift + applyRubberBand(lift - collapsedLift, 24)
          : lift;
    visualLift.set(nextLift);

    // Subtle mid-detent crossing tick when dragging past the half snap threshold
    const curHeight = getPanelHeight(nextLift, collapsedLift);
    if (drag.halfZone === 'below' && curHeight >= heights.half + 12) {
      drag.halfZone = 'above';
      glassHaptics.selection();
    } else if (drag.halfZone === 'above' && curHeight <= heights.half - 12) {
      drag.halfZone = 'below';
      glassHaptics.selection();
    } else if (drag.halfZone === 'at') {
      if (curHeight <= heights.half - 16) drag.halfZone = 'below';
      else if (curHeight >= heights.half + 16) drag.halfZone = 'above';
    }
  };

  const finishGrabDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    const finalHeight = getPanelHeight(visualLift.get(), collapsedLift);
    const vy = !cancelled && drag.moved && performance.now() - drag.lastTime < 90 ? drag.velocityY : 0;
    const moved = drag.moved;
    releaseVelocity.current = -vy * 1000;
    setDragging(false);

    if (cancelled) return;
    const commitUserSnap = (nextSnap: MobileHomeSnap) => {
      if (nextSnap !== snap) {
        glassHaptics.snap();
      }
      onSnapChange(nextSnap);
    };

    if (!moved) {
      commitUserSnap(snap === 'collapsed' ? 'half' : snap === 'half' ? 'expanded' : 'collapsed');
      return;
    }

    // Velocity-aware 3-stop snap
    if (vy < -0.4) {
      commitUserSnap(finalHeight > heights.half * 0.85 ? 'expanded' : 'half');
      return;
    }
    if (vy > 0.36) {
      commitUserSnap(finalHeight < heights.half * 1.15 ? 'collapsed' : 'half');
      return;
    }

    // Also allow gentle downward drag from half (> 55px) to collapse cleanly
    if (snap === 'half' && getPanelHeight(drag.startLift, collapsedLift) - finalHeight > 55) {
      commitUserSnap('collapsed');
      return;
    }

    const dCollapsed = Math.abs(finalHeight - heights.collapsed);
    const dHalf = Math.abs(finalHeight - heights.half);
    const dExpanded = Math.abs(finalHeight - heights.expanded);
    if (dCollapsed <= dHalf && dCollapsed <= dExpanded) {
      commitUserSnap('collapsed');
    } else if (dExpanded <= dHalf) {
      commitUserSnap('expanded');
    } else {
      commitUserSnap('half');
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const response = await fetch(GITHUB_RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (response.status === 404) {
        onToast(`当前已是最新版本 v${APP_VERSION}（暂未发布新 Release）`, 'info');
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { tag_name?: string; html_url?: string };
      const latest = (data.tag_name || '').replace(/^v/i, '');
      if (!latest || latest === APP_VERSION) {
        onToast(`当前已是最新版本 v${APP_VERSION}`, 'ok');
      } else {
        onToast(`发现新版本 v${latest}，可前往 GitHub Releases 更新`, 'info');
      }
    } catch {
      onToast(`检查更新失败，当前版本 v${APP_VERSION}`, 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleVersionTap = () => {
    const now = Date.now();
    const tracker = versionTapsRef.current;
    if (now - tracker.lastTap > 1400) {
      tracker.count = 1;
    } else {
      tracker.count += 1;
    }
    tracker.lastTap = now;

    if (tracker.count === 3) {
      // Silently warm up Three.js chunk and Earth textures well ahead of the 10th tap.
      preloadEarthDiveBundle();
    }
    if (tracker.count === 10) {
      tracker.count = 0;
      // Keep taps 1-9 completely silent; fire a single sudden ignition cue on the 10th tap.
      fpvHaptics.play('ignition');
      // Trigger iOS DeviceOrientation permission inside the user tap gesture before entering FPV mode.
      void requestFpvGyroPermission();
      setSubview('home');
      onSnapChange('collapsed');
      onActivateDroneHud?.();
    }
  };

  const renderPlaceRow = (
    item: {
      menuKey: string;
      placeId: string;
      name: string;
      subtitle: string;
      category: string | null;
      status?: PlaceSummary['status'];
      collectionTag?: string | null;
      removableRecentId?: string;
    },
  ) => {
    const inBasket = basketIds.has(item.placeId);
    const isPinned = pinnedIds.includes(item.placeId);
    const menuOpen = openMenuId === item.menuKey;
    return (
      <div key={item.menuKey} className="am-list-row-wrap">
        <button
          type="button"
          className="am-list-row"
          onClick={() => {
            setOpenMenuId(null);
            onSelectPlace(item.placeId);
          }}
        >
          <CategoryBadge category={item.category} status={item.status} size={40} />
          <span className="am-list-main">
            <span className="am-list-title">{item.name}</span>
            <span className="am-list-sub">{item.subtitle}</span>
            {item.collectionTag && (
              <span className="am-list-collection-tag">
                <Check size={12} strokeWidth={2.4} />
                <span>{item.collectionTag}</span>
              </span>
            )}
          </span>
        </button>

        <div className="am-more-wrap">
          <button
            type="button"
            className="am-row-more-btn"
            aria-label={`更多操作：${item.name}`}
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(menuOpen ? null : item.menuKey);
            }}
          >
            <MoreHorizontal size={20} strokeWidth={2.4} />
          </button>

          <GlassMenu open={menuOpen} className="am-popover-menu">
            <button
              type="button"
              className="am-popover-item"
              onClick={() => {
                setOpenMenuId(null);
                const pinned = togglePin(item.placeId);
                if (pinned) glassHaptics.snap();
                else glassHaptics.selection();
                onToast(pinned ? `已置顶「${item.name}」` : `已取消置顶「${item.name}」`, 'ok');
              }}
            >
              <Pin size={15} strokeWidth={2} />
              <span>{isPinned ? '取消置顶' : '置顶到主页'}</span>
            </button>
            <button
              type="button"
              className="am-popover-item"
              onClick={() => {
                setOpenMenuId(null);
                onSharePlaceSummary(item.placeId, item.name);
              }}
            >
              <Share size={15} strokeWidth={2} />
              <span>分享</span>
            </button>
            <button
              type="button"
              className="am-popover-item"
              onClick={() => {
                setOpenMenuId(null);
                onToggleBasket(item.placeId);
              }}
            >
              {inBasket ? <Check size={15} strokeWidth={2.2} /> : <Plus size={15} strokeWidth={2.2} />}
              <span>{inBasket ? '移出路线清单' : '加入路线清单'}</span>
            </button>
            {item.removableRecentId && (
              <button
                type="button"
                className="am-popover-item danger"
                onClick={() => {
                  setOpenMenuId(null);
                  onRemoveRecent(item.removableRecentId!);
                }}
              >
                <Trash2 size={15} strokeWidth={2} />
                <span>清除</span>
              </button>
            )}
          </GlassMenu>
        </div>
      </div>
    );
  };

  return (
    <motion.section
      className={`am-home-sheet ${isCollapsed ? 'is-collapsed' : ''} ${isMoving ? 'is-moving' : ''} ${isOpaque ? 'is-opaque' : ''}`}
      style={
        {
          '--am-home-lift': visualLift,
          '--am-home-collapsed-lift': collapsedLift,
          '--am-home-collapsed-height': heights.collapsed,
          '--am-home-half-height': heights.half,
          '--am-home-opaque-height': opaqueHeight,
          '--am-home-dock-travel': DOCK_TRAVEL,
          '--am-home-floating-inset': COLLAPSED_BOTTOM_MARGIN,
          '--am-home-open-inset': OPEN_SHEET_INSET,
        } as MotionStyle
      }
      aria-label="地图主控抽屉"
    >
      {/* Grabber + Top Bar (1:1 draggable across collapsed / half / expanded) */}
      <div
        className={`am-sheet-header-drag${subview !== 'home' ? ' is-subview' : ''}`}
        onPointerDown={handleGrabPointerDown}
        onPointerMove={handleGrabPointerMove}
        onPointerUp={(e) => finishGrabDrag(e, false)}
        onPointerCancel={(e) => finishGrabDrag(e, true)}
        onLostPointerCapture={(e) => finishGrabDrag(e, true)}
      >
        <div className="am-grabber-bar" aria-hidden="true" />

        {subview === 'home' ? (
          <div className="am-search-row">
            <div className="am-search-pill" data-glass-host="">
              <LiquidGlassLayer tier="prism" live />
              <Search size={18} strokeWidth={2.25} className="am-search-ico" />
              <input
                type="text"
                className="am-search-input"
                placeholder="搜索地点或地址"
                value={searchText}
                onFocus={() => {
                  if (snap === 'collapsed') onSnapChange('half');
                }}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (snap === 'collapsed') onSnapChange('half');
                }}
                aria-label="搜索地点或地址"
              />
              {loadingPlaces && <span className="ya-breathe" />}
              {searchText ? (
                <button
                  type="button"
                  className="am-input-clear"
                  onClick={() => onSearchChange('')}
                  aria-label="清空搜索"
                >
                  <X size={13} strokeWidth={2.2} />
                </button>
              ) : (
                <button
                  type="button"
                  className={`am-search-filter-btn ${activeFilterCount > 0 ? 'active' : ''}`}
                  onClick={onOpenFilter}
                  aria-label="筛选收藏地点"
                  title="筛选"
                >
                  <SlidersHorizontal size={18} strokeWidth={2.15} />
                  {activeFilterCount > 0 && (
                    <span className="am-filter-dot ya-mono">{activeFilterCount}</span>
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              className={`am-avatar-btn ${avatarUrl ? 'has-photo' : ''}`}
              onClick={onOpenSettings}
              aria-label="设置与个人头像"
              title="设置与个人头像"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt="我的头像" className="am-avatar-img" />
              ) : (
                <span className="brand-mark am-avatar-mark" aria-hidden="true" />
              )}
            </button>
          </div>
        ) : isEditingPlaces ? (
          <div className="am-subview-header is-editing">
            <button
              type="button"
              className="am-edit-header-pill"
              data-glass-host=""
              onClick={() => {
                if (multiSelectMode) {
                  handleToggleSelectAll();
                } else {
                  setMultiSelectMode(true);
                  setSelectedEditIds(new Set());
                }
              }}
            >
              <LiquidGlassLayer tier="dew" live />
              <span>{multiSelectMode ? (allEditableSelected ? '取消全选' : '全选') : '多选'}</span>
            </button>

            <h2 className="am-edit-header-title">
              {multiSelectMode
                ? selectedEditIds.size > 0
                  ? `已选 ${selectedEditIds.size} 项`
                  : '选择地点'
                : subview === 'places-pinned'
                  ? '已置顶'
                  : '已存地点'}
            </h2>

            {multiSelectMode ? (
              <button
                type="button"
                className="am-edit-header-pill"
                data-glass-host=""
                onClick={() => {
                  setMultiSelectMode(false);
                  setSelectedEditIds(new Set());
                }}
              >
                <LiquidGlassLayer tier="dew" live />
                <span>取消</span>
              </button>
            ) : (
              <span className="am-edit-head-spacer" aria-hidden="true" />
            )}
          </div>
        ) : (
          <div className="am-subview-header">
            <div className="am-subview-title-group">
              {(subview === 'places-pinned' || subview === 'places-saved') && (
                <button
                  type="button"
                  className="am-circle-close"
                  data-glass-tier="dew"
                  onClick={() => {
                    setOpenMenuId(null);
                    setSubview('places');
                  }}
                  aria-label="返回地点"
                >
                  <ChevronLeft size={19} strokeWidth={2.2} />
                </button>
              )}
              <h2>
                {subview === 'places'
                  ? '地点'
                  : subview === 'places-pinned'
                    ? '已置顶'
                    : subview === 'places-saved'
                      ? '已存地点'
                      : subview === 'recents'
                        ? '最近搜索'
                        : '你的路线清单'}
              </h2>
            </div>
            <button
              type="button"
              className="am-circle-close"
              data-glass-tier="dew"
              onClick={() => {
                setOpenMenuId(null);
                setSubview('home');
              }}
              aria-label="返回主页"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>

      {/* Sheet Scrollable Content (visible once expanded past collapsed) */}
      {!isCollapsed && (
        <div className="am-sheet-scroll">
          {subview === 'places' ? (
            /* ==================== 图8：地点完整子页（目录卡片 + 最近添加） ==================== */
            <div className="am-subview-body">
              <div className="am-card am-grouped-list am-dir-list">
                <button
                  type="button"
                  className="am-dir-row"
                  onClick={() => setSubview('places-pinned')}
                >
                  <Pin size={20} strokeWidth={1.9} className="am-dir-icon" />
                  <span className="am-dir-label">已置顶</span>
                  <span className="am-dir-count ya-mono">{pinnedPlaces.length} 个</span>
                  <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                </button>

                <button
                  type="button"
                  className="am-dir-row"
                  onClick={() => setSubview('places-saved')}
                >
                  <MapPin size={20} strokeWidth={1.9} className="am-dir-icon" />
                  <span className="am-dir-label">已存地点</span>
                  <span className="am-dir-count ya-mono">{places.length} 个</span>
                  <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                </button>

                <button
                  type="button"
                  className="am-dir-row"
                  onClick={() => onOpenLibrary('collections')}
                >
                  <FolderOpen size={20} strokeWidth={1.9} className="am-dir-icon" />
                  <span className="am-dir-label">合集与出发点</span>
                  <span className="am-dir-count ya-mono">{collections.length} 个合集</span>
                  <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                </button>

                <button
                  type="button"
                  className="am-dir-row"
                  onClick={() => setSubview('routes')}
                >
                  <Route size={20} strokeWidth={1.9} className="am-dir-icon" />
                  <span className="am-dir-label">路线</span>
                  <span className="am-dir-count ya-mono">{savedRoutes.length} 条</span>
                  <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                </button>
              </div>

              <section className="am-section">
                <h3 className="am-section-heading">最近添加</h3>
                {places.length === 0 ? (
                  <div className="am-card am-empty-card">
                    <p>还没有收藏任何地点，点击主页「+ 添加」开始记录。</p>
                  </div>
                ) : (
                  <div className="am-card am-grouped-list">
                    {places.slice(0, 20).map((place) => {
                      const cols = collectionNamesByPlaceId.get(place.id);
                      return renderPlaceRow({
                        menuKey: `recent-added-${place.id}`,
                        placeId: place.id,
                        name: place.name,
                        subtitle: [place.category || '未分类', place.address].filter(Boolean).join(' · '),
                        category: place.category ?? null,
                        status: place.status,
                        collectionTag: cols?.[0] ?? null,
                      });
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : subview === 'places-pinned' ? (
            <div
              className={`am-subview-body am-has-floating-dock${pinnedPlaces.length === 0 ? ' am-pinned-empty' : ''}`}
            >
              {pinnedPlaces.length === 0 ? (
                <p>还没有置顶地点。</p>
              ) : isEditingPlaces ? (
                <EditablePlacesList
                  places={pinnedPlaces}
                  collectionNamesByPlaceId={collectionNamesByPlaceId}
                  multiSelect={multiSelectMode}
                  selectedIds={selectedEditIds}
                  deleteActionLabel="取消置顶"
                  onToggleSelect={handleToggleSelectPlace}
                  onRequestDeleteOne={(place) =>
                    setPendingDelete({ scope: 'places-pinned', items: [place] })
                  }
                  onReorder={(from, to) => handleReorderPlaces('places-pinned', from, to)}
                />
              ) : (
                <div className="am-card am-grouped-list">
                  {pinnedPlaces.map((place) =>
                    renderPlaceRow({
                      menuKey: `pinned-${place.id}`,
                      placeId: place.id,
                      name: place.name,
                      subtitle: [place.category || '未分类', place.address].filter(Boolean).join(' · '),
                      category: place.category ?? null,
                      status: place.status,
                      collectionTag: collectionNamesByPlaceId.get(place.id)?.[0] ?? null,
                    }),
                  )}
                </div>
              )}
            </div>
          ) : subview === 'places-saved' ? (
            <div
              className={`am-subview-body am-has-floating-dock${orderedSavedPlaces.length === 0 ? ' am-pinned-empty' : ''}`}
            >
              {orderedSavedPlaces.length === 0 ? (
                <p>暂无已存地点。</p>
              ) : isEditingPlaces ? (
                <EditablePlacesList
                  places={orderedSavedPlaces}
                  collectionNamesByPlaceId={collectionNamesByPlaceId}
                  multiSelect={multiSelectMode}
                  selectedIds={selectedEditIds}
                  deleteActionLabel="删除"
                  onToggleSelect={handleToggleSelectPlace}
                  onRequestDeleteOne={(place) =>
                    setPendingDelete({ scope: 'places-saved', items: [place] })
                  }
                  onReorder={(from, to) => handleReorderPlaces('places-saved', from, to)}
                />
              ) : (
                <div className="am-card am-grouped-list">
                  {orderedSavedPlaces.map((place) =>
                    renderPlaceRow({
                      menuKey: `saved-${place.id}`,
                      placeId: place.id,
                      name: place.name,
                      subtitle: [place.category || '未分类', place.address].filter(Boolean).join(' · '),
                      category: place.category ?? null,
                      status: place.status,
                      collectionTag: collectionNamesByPlaceId.get(place.id)?.[0] ?? null,
                    }),
                  )}
                </div>
              )}
            </div>
          ) : subview === 'recents' ? (
            /* ==================== 图6：最近搜索完整页 ==================== */
            <div className="am-subview-body">
              {validRecentPlaces.length === 0 ? (
                places.length > 0 ? (
                  <div className="am-group-block">
                    <div className="am-group-head">
                      <span>收藏地点（点击后将记录到最近搜索）</span>
                    </div>
                    <div className="am-card am-grouped-list">
                      {places.slice(0, 12).map((place) =>
                        renderPlaceRow({
                          menuKey: `rec-fb-${place.id}`,
                          placeId: place.id,
                          name: place.name,
                          subtitle: place.address || place.category || '我的收藏',
                          category: place.category ?? null,
                          status: place.status,
                        }),
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="am-card am-empty-card">
                    还没有最近搜索记录。在顶部搜索或点击地图上的收藏地点后会自动记在这里。
                  </div>
                )
              ) : (
                <>
                  {todayRecents.length > 0 && (
                    <div className="am-group-block">
                      <div className="am-group-head">
                        <span>今天</span>
                        <button
                          type="button"
                          className="am-link-blue-btn"
                          onClick={() => onClearRecentScope('today')}
                        >
                          清除
                        </button>
                      </div>
                      <div className="am-card am-grouped-list">
                        {todayRecents.map((entry) =>
                          renderPlaceRow({
                            menuKey: `rec-t-${entry.id}`,
                            placeId: entry.placeId,
                            name: entry.name,
                            subtitle: entry.subtitle,
                            category: entry.category,
                            status: entry.status,
                            removableRecentId: entry.id,
                          }),
                        )}
                      </div>
                    </div>
                  )}

                  {earlierRecents.length > 0 && (
                    <div className="am-group-block">
                      <div className="am-group-head">
                        <span>更早</span>
                        <button
                          type="button"
                          className="am-link-blue-btn"
                          onClick={() => onClearRecentScope('earlier')}
                        >
                          清除
                        </button>
                      </div>
                      <div className="am-card am-grouped-list">
                        {earlierRecents.map((entry) =>
                          renderPlaceRow({
                            menuKey: `rec-e-${entry.id}`,
                            placeId: entry.placeId,
                            name: entry.name,
                            subtitle: entry.subtitle,
                            category: entry.category,
                            status: entry.status,
                            removableRecentId: entry.id,
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : subview === 'routes' ? (
            /* ==================== 图8：你的路线清单完整页 ==================== */
            <div className="am-subview-body am-routes-subview-body">
              <div className="am-routes-vertical-list">
                {routeCards.map((card) => (
                  <div key={card.id} className="am-card am-route-row-card">
                    <button
                      type="button"
                      className="am-route-row-main"
                      onClick={() =>
                        card.kind === 'basket' ? onOpenRoutePlanner() : onOpenSavedRoutes()
                      }
                    >
                      <span
                        className="am-route-row-thumb"
                        style={card.coverUrl ? undefined : { background: card.palette }}
                      >
                        {card.coverUrl ? (
                          <img src={card.coverUrl} alt={card.title} />
                        ) : (
                          <Route size={22} strokeWidth={1.9} />
                        )}
                      </span>
                      <span className="am-route-row-info">
                        <span className="am-list-title">{card.title}</span>
                        <span className="am-list-sub">{card.subtitle}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="am-row-more-btn"
                      aria-label={`打开${card.title}`}
                      onClick={() =>
                        card.kind === 'basket' ? onOpenRoutePlanner() : onOpenSavedRoutes()
                      }
                    >
                      <MoreHorizontal size={18} strokeWidth={2.2} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : searchText.trim().length > 0 ? (
            /* ==================== Live Private Search Results ==================== */
            <div className="am-subview-body">
              <div className="am-group-head">
                <span>收藏匹配 · {places.length}</span>
                <span className="am-muted-caption">仅搜索我的收藏</span>
              </div>
              {places.length === 0 ? (
                <div className="am-card am-empty-card">
                  没有匹配的收藏地点。可以点「+ 添加」直接新增或粘贴链接。
                </div>
              ) : (
                <div className="am-card am-grouped-list">
                  {places.slice(0, 15).map((place) =>
                    renderPlaceRow({
                      menuKey: `srch-${place.id}`,
                      placeId: place.id,
                      name: place.name,
                      subtitle: `${place.category || '未分类'} · ${PLACE_STATUS_LABELS[place.status]}${
                        place.address ? ` · ${place.address}` : ''
                      }`,
                      category: place.category ?? null,
                      status: place.status,
                    }),
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ==================== 图3 / 图4 / 图9：主页内容 ==================== */
            <div className="am-home-sections">
              {/* 1. 地点 > （图7：仅保留 + 添加 及已置顶地点圆钮，点击标题进图8） */}
              <section className="am-section">
                <button
                  type="button"
                  className="am-section-title-btn"
                  onClick={() => {
                    onSnapChange('expanded');
                    setSubview('places');
                  }}
                >
                  <span>地点</span>
                  <ChevronRight size={17} strokeWidth={2.2} className="am-muted-chevron" />
                </button>
                <div className="am-quick-circles">
                  <button
                    type="button"
                    className="am-quick-circle-item"
                    onClick={onOpenAddSheet}
                  >
                    <span className="am-quick-circle primary-soft">
                      <Plus size={32} strokeWidth={2.6} />
                    </span>
                    <span className="am-quick-circle-label">添加</span>
                  </button>

                  {pinnedPlaces.map((place) => (
                    <button
                      key={`pin-circle-${place.id}`}
                      type="button"
                      className="am-quick-circle-item"
                      onClick={() => onSelectPlace(place.id)}
                    >
                      <CategoryBadge category={place.category} status={place.status} size={76} />
                      <span className="am-quick-circle-label">{place.name}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* 2. 最近搜索 > （图4 -> 图6 & 图7） */}
              <section className="am-section">
                <button
                  type="button"
                  className="am-section-title-btn"
                  onClick={() => {
                    onSnapChange('expanded');
                    setSubview('recents');
                  }}
                >
                  <span>最近搜索</span>
                  <ChevronRight size={17} strokeWidth={2.2} className="am-muted-chevron" />
                </button>

                {previewRecents.length === 0 ? (
                  <div className="am-card am-empty-card">还没有收藏或搜索过的地点</div>
                ) : (
                  <div className="am-card am-grouped-list">
                    {previewRecents.map((entry) =>
                      renderPlaceRow({
                        menuKey: `home-${entry.id}`,
                        placeId: entry.placeId,
                        name: entry.name,
                        subtitle: entry.subtitle,
                        category: entry.category,
                        status: entry.status,
                        removableRecentId: entry.id.startsWith('recent-') ? entry.id : undefined,
                      }),
                    )}
                  </div>
                )}
              </section>

              {/* 3. 你的路线清单 > （替代图4「你的指南」-> 图8） */}
              <section className="am-section">
                <button
                  type="button"
                  className="am-section-title-btn"
                  onClick={() => {
                    onSnapChange('expanded');
                    setSubview('routes');
                  }}
                >
                  <span>你的路线清单</span>
                  <ChevronRight size={17} strokeWidth={2.2} className="am-muted-chevron" />
                </button>

                <div className="am-guide-carousel">
                  {routeCards.map((card) => (
                    <div
                      key={card.id}
                      className="am-guide-card"
                      onClick={() =>
                        card.kind === 'basket' ? onOpenRoutePlanner() : onOpenSavedRoutes()
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (card.kind === 'basket') onOpenRoutePlanner();
                          else onOpenSavedRoutes();
                        }
                      }}
                    >
                      <div
                        className="am-guide-cover"
                        style={card.coverUrl ? undefined : { background: card.palette }}
                      >
                        {card.coverUrl ? (
                          <img src={card.coverUrl} alt={card.title} />
                        ) : (
                          <Route size={32} strokeWidth={1.6} className="am-guide-cover-ico" />
                        )}
                        <div className="am-guide-cover-fade" aria-hidden="true" />
                        <span className="am-guide-card-more" aria-hidden="true">
                          <MoreHorizontal size={15} strokeWidth={2.2} />
                        </span>
                      </div>
                      <div className="am-guide-meta">
                        <div className="am-guide-title">{card.title}</div>
                        <div className="am-guide-sub">{card.subtitle}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 4. 底部操作胶囊与版本入口（1:1 对齐苹果地图图2：3 个全宽胶囊 + 居中灰字底栏） */}
              <section className="am-bottom-actions">
                <button
                  type="button"
                  className="am-home-pill-btn"
                  disabled={locActionBusy !== null}
                  onClick={() => {
                    setLocActionBusy('share');
                    void onShareMyLocation().finally(() => setLocActionBusy(null));
                  }}
                >
                  <Share size={20} strokeWidth={2.1} />
                  <span>{locActionBusy === 'share' ? '正在获取位置…' : '共享我的位置'}</span>
                </button>

                <button
                  type="button"
                  className="am-home-pill-btn"
                  disabled={locActionBusy !== null}
                  onClick={() => {
                    setLocActionBusy('mark');
                    void onMarkMyLocation().finally(() => setLocActionBusy(null));
                  }}
                >
                  <MapPin size={20} strokeWidth={2.1} />
                  <span>{locActionBusy === 'mark' ? '正在定位落针…' : '标记我的位置'}</span>
                </button>

                <div className="am-split-pill-row">
                  <button
                    type="button"
                    className="am-home-pill-btn half"
                    onClick={onOpenFeedback}
                  >
                    <MessageSquareWarning size={18} strokeWidth={2.1} />
                    <span>报告问题</span>
                  </button>
                  <button
                    type="button"
                    className="am-home-pill-btn half"
                    disabled={checkingUpdate}
                    onClick={() => void handleCheckUpdate()}
                  >
                    <RefreshCw size={18} strokeWidth={2.1} className={checkingUpdate ? 'am-spin' : ''} />
                    <span>{checkingUpdate ? '检查中…' : '检查更新'}</span>
                  </button>
                </div>

                <div className="am-version-footer">
                  <button
                    type="button"
                    className="am-version-btn ya-mono"
                    onClick={handleVersionTap}
                  >
                    v{APP_VERSION}
                  </button>
                  <span className="am-version-dot" aria-hidden="true">·</span>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="am-github-link"
                  >
                    <span>GitHub</span>
                    <ChevronRight size={13} strokeWidth={2.4} />
                  </a>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* 图1 / 图3：已置顶 & 已存地点 底部悬浮玻璃双钮 / 编辑完成钮 / 多选批量删除栏 */}
      {!isCollapsed && isManagedPlacesSubview && !isEditingPlaces && (
        <div className="am-floating-pill-dock">
          <div className="am-glass-action-pill dual" data-glass-host="">
            <LiquidGlassLayer tier="prism" live />
            <button
              type="button"
              className="am-dock-icon-btn"
              onClick={() => {
                setOpenMenuId(null);
                if (subview === 'places-pinned') {
                  setPinSheetOpen(true);
                } else {
                  onOpenAddSheet();
                }
              }}
              title={subview === 'places-pinned' ? '添加置顶' : '添加地点'}
              aria-label={subview === 'places-pinned' ? '添加置顶' : '添加地点'}
            >
              <SquarePlus size={21} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="am-dock-icon-btn"
              disabled={activeEditablePlaces.length === 0}
              onClick={() => {
                setOpenMenuId(null);
                setMultiSelectMode(false);
                setSelectedEditIds(new Set());
                setEditingSubview(subview);
              }}
              title={subview === 'places-pinned' ? '编辑已置顶地点' : '编辑已存地点'}
              aria-label={subview === 'places-pinned' ? '编辑已置顶地点' : '编辑已存地点'}
            >
              <Pencil size={19} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}

      {!isCollapsed && isEditingPlaces && !multiSelectMode && (
        <button
          type="button"
          className="am-edit-done-fab"
          aria-label="完成编辑"
          title="完成编辑"
          onClick={() => {
            setEditingSubview(null);
            setMultiSelectMode(false);
            setSelectedEditIds(new Set());
          }}
        >
          <Check size={24} strokeWidth={2.7} />
        </button>
      )}

      {!isCollapsed && isEditingPlaces && multiSelectMode && (
        <div className="am-floating-pill-dock">
          <div className="am-glass-action-pill am-multiselect-dock-pill" data-glass-host="">
            <LiquidGlassLayer tier="prism" live />
            {subview === 'places-saved' ? (
              <>
                <button
                  type="button"
                  className="am-multiselect-action-btn am-multiselect-pin-btn"
                  disabled={selectedEditablePlaces.length === 0}
                  onClick={handleBatchTogglePin}
                >
                  {allSelectedArePinned ? (
                    <PinOff size={16} strokeWidth={2.1} />
                  ) : (
                    <Pin size={16} strokeWidth={2.1} />
                  )}
                  <span>
                    {selectedEditablePlaces.length > 0
                      ? allSelectedArePinned
                        ? `取消置顶 (${selectedEditablePlaces.length})`
                        : `置顶 (${selectedEditablePlaces.length})`
                      : '置顶'}
                  </span>
                </button>
                <span className="am-multiselect-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="am-multiselect-action-btn am-multiselect-delete-btn"
                  disabled={selectedEditablePlaces.length === 0}
                  onClick={() => {
                    if (selectedEditablePlaces.length === 0) return;
                    setPendingDelete({
                      scope: 'places-saved',
                      items: selectedEditablePlaces,
                    });
                  }}
                >
                  <Trash2 size={16} strokeWidth={2.1} />
                  <span>
                    {selectedEditablePlaces.length > 0
                      ? `删除 (${selectedEditablePlaces.length})`
                      : '删除'}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="am-multiselect-action-btn am-multiselect-delete-btn"
                disabled={selectedEditablePlaces.length === 0}
                onClick={() => {
                  if (selectedEditablePlaces.length === 0) return;
                  setPendingDelete({
                    scope: 'places-pinned',
                    items: selectedEditablePlaces,
                  });
                }}
              >
                <PinOff size={17} strokeWidth={2.1} />
                <span>
                  {selectedEditablePlaces.length > 0
                    ? `取消置顶 (${selectedEditablePlaces.length})`
                    : '选择要取消置顶的地点'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 图8：你的路线清单全屏子页底部居中悬浮玻璃双钮 [ + | ⊞ ] */}
      {!isCollapsed && subview === 'routes' && (
        <div className="am-floating-pill-dock">
          <div className="am-glass-action-pill dual" data-glass-host="">
            <LiquidGlassLayer tier="prism" live />
            <button
              type="button"
              className="am-dock-icon-btn"
              onClick={onOpenRoutePlanner}
              title="新建与规划路线"
              aria-label="新建与规划路线"
            >
              <Plus size={20} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              className="am-dock-icon-btn"
              onClick={() => onOpenLibrary('collections')}
              title="查看地点合集"
              aria-label="查看地点合集"
            >
              <LayoutGrid size={19} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}

      {/* 图2：添加置顶子弹层 */}
      <PinPlacesSheet
        open={pinSheetOpen}
        places={orderedSavedPlaces}
        pinnedIds={pinnedIds}
        onTogglePin={(place) => {
          togglePin(place.id);
        }}
        onOpenAddNewPlace={onOpenAddSheet}
        onClose={() => setPinSheetOpen(false)}
      />

      {/* 删除 / 取消置顶 玻璃样式交互确认框 */}
      <GlassConfirmDialog
        open={pendingDelete !== null && confirmDialogCopy !== null}
        title={confirmDialogCopy?.title ?? ''}
        description={confirmDialogCopy?.description}
        confirmLabel={confirmDialogCopy?.confirmLabel ?? '确认'}
        tone="danger"
        busy={deletingPending}
        onConfirm={handleConfirmPendingDelete}
        onCancel={() => {
          if (!deletingPending) setPendingDelete(null);
        }}
      />
    </motion.section>
  );
}
