import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  MapPin,
  MessageSquareWarning,
  MoreHorizontal,
  Pin,
  Plus,
  RefreshCw,
  Route,
  Search,
  Share,
  SlidersHorizontal,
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
import { applyRubberBand } from '../../utils/glassOptics';
import { isTodayTimestamp, type RecentPlaceEntry } from '../../utils/recentSearches';
import { useUserProfile } from '../../utils/userProfile';
import { CategoryBadge } from '../CategoryBadge';

export type MobileHomeSnap = 'collapsed' | 'half' | 'expanded';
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
  onShareMyLocation: () => Promise<void>;
  onMarkMyLocation: () => Promise<void>;
  onOpenFeedback: () => void;
  onToast: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onVisualStateChange?: (state: { heightPx: number; isCollapsed: boolean }) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getSnapHeights(viewportH: number) {
  const collapsed = 74;
  const half = Math.max(320, Math.round(viewportH * 0.52));
  const expanded = Math.max(half + 140, Math.round(viewportH * 0.92));
  return { collapsed, half, expanded };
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
  onShareMyLocation,
  onMarkMyLocation,
  onOpenFeedback,
  onToast,
  onVisualStateChange,
}: MobileHomeSheetProps) {
  const [subview, setSubview] = useState<HomeSubview>('home');
  const { avatarUrl, pinnedIds, togglePin } = useUserProfile();
  const [viewportH, setViewportH] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 844,
  );
  const [dragging, setDragging] = useState(false);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [locActionBusy, setLocActionBusy] = useState<'share' | 'mark' | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const versionTapsRef = useRef<{ count: number; lastTap: number }>({ count: 0, lastTap: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (snap === 'collapsed') {
      setSubview('home');
      setOpenMenuId(null);
    }
  }, [snap]);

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
  const targetHeight =
    snap === 'expanded' ? heights.expanded : snap === 'half' ? heights.half : heights.collapsed;
  const currentHeight = dragHeight ?? targetHeight;

  // Continuous interpolation:
  // detachProgress: 0 (floating pill in 图1) -> 1 (bottom-anchored sheet in 图3/图4)
  // opaqueProgress: 0 (translucent frosted glass in 图3) -> 1 (solid opaque sheet in 图4)
  const detachProgress = clamp((currentHeight - heights.collapsed) / 68, 0, 1);
  const opaqueProgress = clamp(
    (currentHeight - heights.half) / Math.max(1, heights.expanded - heights.half),
    0,
    1,
  );
  const isCollapsed = snap === 'collapsed' && dragHeight === null;

  useEffect(() => {
    onVisualStateChange?.({ heightPx: currentHeight, isCollapsed });
  }, [currentHeight, isCollapsed, onVisualStateChange]);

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

  // Build route list cards (candidate basket + saved routes)
  const routeCards = useMemo(() => {
    const basketCover = basket.items.find((i) => i.coverImageUrl)?.coverImageUrl ?? null;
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
        subtitle: basket.count > 0 ? `${basket.count} 个待排地点` : '从地图挑选地点加入',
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
      const stopCover = stopIds.map((id) => placeCoverById.get(id)).find(Boolean) ?? null;
      const coverUrl =
        stopCover ??
        places.find((p) => p.coverImageUrl)?.coverImageUrl ??
        basketCover ??
        null;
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
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: currentHeight,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      moved: false,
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
    const instantVy = (e.clientY - drag.lastY) / dt;
    drag.velocityY = drag.velocityY * 0.5 + instantVy * 0.5;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const rawHeight = drag.startHeight - dy;
    let visualHeight = rawHeight;
    if (rawHeight > heights.expanded) {
      visualHeight = heights.expanded + applyRubberBand(rawHeight - heights.expanded, 34);
    } else if (rawHeight < heights.collapsed) {
      visualHeight = heights.collapsed + applyRubberBand(rawHeight - heights.collapsed, 24);
    }
    setDragHeight(visualHeight);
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

    const finalHeight = dragHeight ?? drag.startHeight;
    const vy = drag.velocityY;
    const moved = drag.moved;
    setDragging(false);
    setDragHeight(null);

    if (cancelled) return;
    if (!moved) {
      onSnapChange(snap === 'collapsed' ? 'half' : snap === 'half' ? 'expanded' : 'collapsed');
      return;
    }

    // Velocity-aware 3-stop snap
    if (vy < -0.4) {
      onSnapChange(finalHeight > heights.half * 0.85 ? 'expanded' : 'half');
      return;
    }
    if (vy > 0.36) {
      onSnapChange(finalHeight < heights.half * 1.15 ? 'collapsed' : 'half');
      return;
    }

    // Also allow gentle downward drag from half (> 55px) to collapse cleanly
    if (snap === 'half' && drag.startHeight - finalHeight > 55) {
      onSnapChange('collapsed');
      return;
    }

    const dCollapsed = Math.abs(finalHeight - heights.collapsed);
    const dHalf = Math.abs(finalHeight - heights.half);
    const dExpanded = Math.abs(finalHeight - heights.expanded);
    if (dCollapsed <= dHalf && dCollapsed <= dExpanded) {
      onSnapChange('collapsed');
    } else if (dExpanded <= dHalf) {
      onSnapChange('expanded');
    } else {
      onSnapChange('half');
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

    if (tracker.count === 10) {
      tracker.count = 0;
      onToast('✦ 彩蛋位已触发（连点 10 次）— 惊喜内容待你钦定！', 'ok');
    } else if (tracker.count >= 7) {
      onToast(`再点 ${10 - tracker.count} 次触发隐藏惊喜…`, 'info');
    }
  };

  const sheetSideMargin = (1 - detachProgress) * 12;
  const sheetBottomMargin = (1 - detachProgress) * 12;
  const sheetBottomRadius = (1 - detachProgress) * 34;
  const sheetAlpha = 0.74 + opaqueProgress * 0.25;
  const sheetBlur = Math.round(22 * (1 - opaqueProgress * 0.72));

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
          <CategoryBadge category={item.category} status={item.status} size={38} />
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
            <MoreHorizontal size={18} strokeWidth={2.2} />
          </button>

          {menuOpen && (
            <div className="am-popover-menu" data-glass-tier="veil" role="menu">
              <button
                type="button"
                className="am-popover-item"
                onClick={() => {
                  setOpenMenuId(null);
                  const pinned = togglePin(item.placeId);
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
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      className={`am-home-sheet ${isCollapsed ? 'is-collapsed' : ''} ${dragging ? 'is-dragging' : ''} ${opaqueProgress > 0.85 ? 'is-opaque' : ''}`}
      data-glass-tier={isCollapsed ? 'prism' : undefined}
      style={
        {
          height: `calc(${Math.round(currentHeight)}px + ${isCollapsed ? '0px' : 'env(safe-area-inset-bottom)'})`,
          left: `${sheetSideMargin.toFixed(1)}px`,
          right: `${sheetSideMargin.toFixed(1)}px`,
          bottom: `calc(${sheetBottomMargin.toFixed(1)}px + ${isCollapsed ? 'env(safe-area-inset-bottom)' : '0px'})`,
          borderTopLeftRadius: '34px',
          borderTopRightRadius: '34px',
          borderBottomLeftRadius: `${sheetBottomRadius.toFixed(1)}px`,
          borderBottomRightRadius: `${sheetBottomRadius.toFixed(1)}px`,
          '--am-sheet-alpha': sheetAlpha.toFixed(3),
          '--am-sheet-blur': `${sheetBlur}px`,
        } as React.CSSProperties
      }
      aria-label="地图主控抽屉"
    >
      {/* Grabber + Top Bar (1:1 draggable across collapsed / half / expanded) */}
      <div
        className="am-sheet-header-drag"
        onPointerDown={handleGrabPointerDown}
        onPointerMove={handleGrabPointerMove}
        onPointerUp={(e) => finishGrabDrag(e, false)}
        onPointerCancel={(e) => finishGrabDrag(e, true)}
      >
        <div className="am-grabber-bar" aria-hidden="true" />

        {subview === 'home' ? (
          <div className="am-search-row">
            <div className="am-search-pill">
              <Search size={16} strokeWidth={2} className="am-search-ico" />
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
                aria-label="搜索我的收藏地点"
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
                  <SlidersHorizontal size={15} strokeWidth={2} />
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
            <div className="am-subview-body">
              {pinnedPlaces.length === 0 ? (
                <div className="am-card am-empty-card">
                  <p>还没有置顶地点。在地点详情底部或列表右侧「•••」里点「置顶」即可快速固定到这里和主页。</p>
                </div>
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
            <div className="am-subview-body">
              {places.length === 0 ? (
                <div className="am-card am-empty-card">
                  <p>暂无已存地点。</p>
                </div>
              ) : (
                <div className="am-card am-grouped-list">
                  {places.map((place) =>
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
                  {pinnedPlaces.map((place) => (
                    <button
                      key={`pin-circle-${place.id}`}
                      type="button"
                      className="am-quick-circle-item"
                      onClick={() => onSelectPlace(place.id)}
                    >
                      <CategoryBadge category={place.category} status={place.status} size={64} />
                      <span className="am-quick-circle-label">{place.name}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    className="am-quick-circle-item"
                    onClick={onOpenAddSheet}
                  >
                    <span className="am-quick-circle primary-soft">
                      <Plus size={26} strokeWidth={2.2} />
                    </span>
                    <span className="am-quick-circle-label">添加</span>
                  </button>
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

              {/* 4. 底部操作胶囊与版本号彩蛋（图9） */}
              <section className="am-bottom-actions">
                <button
                  type="button"
                  className="am-soft-pill-btn"
                  disabled={locActionBusy !== null}
                  onClick={() => {
                    setLocActionBusy('share');
                    void onShareMyLocation().finally(() => setLocActionBusy(null));
                  }}
                >
                  <Share size={17} strokeWidth={2} />
                  <span>{locActionBusy === 'share' ? '正在获取位置…' : '共享我的位置'}</span>
                </button>

                <button
                  type="button"
                  className="am-soft-pill-btn"
                  disabled={locActionBusy !== null}
                  onClick={() => {
                    setLocActionBusy('mark');
                    void onMarkMyLocation().finally(() => setLocActionBusy(null));
                  }}
                >
                  <MapPin size={17} strokeWidth={2} />
                  <span>{locActionBusy === 'mark' ? '正在定位落针…' : '标记我的位置'}</span>
                </button>

                <div className="am-split-pill-row">
                  <button
                    type="button"
                    className="am-soft-pill-btn half"
                    onClick={onOpenFeedback}
                  >
                    <MessageSquareWarning size={16} strokeWidth={2} />
                    <span>报告问题</span>
                  </button>
                  <button
                    type="button"
                    className="am-soft-pill-btn half"
                    disabled={checkingUpdate}
                    onClick={() => void handleCheckUpdate()}
                  >
                    <RefreshCw size={16} strokeWidth={2} className={checkingUpdate ? 'am-spin' : ''} />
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
                    <ChevronRight size={13} strokeWidth={2.2} />
                  </a>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* 图8：你的路线清单全屏子页底部居中悬浮玻璃双钮 [ + | ⊞ ] */}
      {!isCollapsed && subview === 'routes' && (
        <div className="am-floating-pill-dock">
          <div className="am-glass-action-pill dual" data-glass-tier="prism">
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
    </section>
  );
}
