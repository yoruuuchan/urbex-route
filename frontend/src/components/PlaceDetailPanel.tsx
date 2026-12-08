import { useEffect, useRef, useState } from 'react';
import {
  Bus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  MapPin,
  MessageSquareWarning,
  MoreHorizontal,
  Navigation,
  Pencil,
  Pin,
  Plus,
  Route,
  Share,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACCESS_STATUS_DETAIL_LABELS,
  ACCESS_STATUS_LABELS,
  ACCESS_STATUS_ORDER,
  PLACE_STATUS_LABELS,
  PLACE_STATUS_ORDER,
  type AccessStatus,
  type NearbyPlace,
  type PlaceCollection,
  type PlaceDetail,
  type PlaceStatus,
} from '../api/types';
import {
  formatAccessDate,
  formatCoordPair,
  formatDistance,
  formatDomainLabel,
  getAccessBadgeTone,
  getStatusBadgeTone,
} from '../utils/format';
import { applyRubberBand } from '../utils/glassOptics';
import { sharePlace } from '../utils/sharing';
import { useUserProfile } from '../utils/userProfile';
import { CategoryBadge } from './CategoryBadge';
import { TextMorph } from './glass/TextMorph';

function haversineMeters(
  a: { lng: number; lat: number },
  b: { lng: number; lat: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * sinLng * sinLng;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function buildDirectAmapNavUrl(place: PlaceDetail): string {
  const uri = new URL('https://uri.amap.com/navigation');
  uri.search = new URLSearchParams({
    to: `${place.amapCoordinate.lng.toFixed(6)},${place.amapCoordinate.lat.toFixed(6)},${place.name.replaceAll(',', '，')}`,
    mode: 'bus',
    src: 'urbex-route',
    callnative: '1',
  }).toString();
  return uri.href;
}

export type MobileSheetSnap = 'half' | 'expanded';

interface PlaceDetailPanelProps {
  place: PlaceDetail | null;
  loading: boolean;
  nearby: NearbyPlace[];
  loadingNearby: boolean;
  inBasket: boolean;
  basketIds: Set<string>;
  isMobile: boolean;
  mobileSnap: MobileSheetSnap;
  onMobileSnapChange: (snap: MobileSheetSnap) => void;
  onClose: () => void;
  onEdit: (place: PlaceDetail) => void;
  onRelocate: (place: PlaceDetail) => void;
  onToggleBasket: (placeId: string) => void;
  onSelectNearby: (placeId: string) => void;
  onQuickPatch: (
    placeId: string,
    patch: {
      status?: PlaceStatus;
      accessStatus?: AccessStatus;
      accessInfoDate?: string | null;
      tags?: string[];
    },
  ) => Promise<void>;
  onUploadImages: (placeId: string, files: File[]) => Promise<void>;
  onDeleteImage: (placeId: string, imageId: string) => Promise<void>;
  onDeletePlace: (place: PlaceDetail) => Promise<void>;
  onOpenLightbox: (index: number) => void;
  uploadingImages: boolean;
  uploadFeedback: string | null;
  onCopySuccess: (msg: string) => void;
  userWgsCoord?: { lng: number; lat: number } | null;
  collections?: PlaceCollection[];
  onOpenRoutes?: () => void;
  onReportIssue?: (placeName: string) => void;
}

export function PlaceDetailPanel({
  place,
  loading,
  nearby,
  loadingNearby,
  inBasket,
  basketIds,
  isMobile,
  mobileSnap,
  onMobileSnapChange,
  onClose,
  onEdit,
  onRelocate,
  onToggleBasket,
  onSelectNearby,
  onQuickPatch,
  onUploadImages,
  onDeleteImage,
  onDeletePlace,
  onOpenLightbox,
  uploadingImages,
  uploadFeedback,
  onCopySuccess,
  userWgsCoord,
  collections = [],
  onOpenRoutes,
  onReportIssue,
}: PlaceDetailPanelProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [accessMenuOpen, setAccessMenuOpen] = useState(false);
  const [accessDateDraft, setAccessDateDraft] = useState('');
  const [visitedPrompt, setVisitedPrompt] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [mobileScrolled, setMobileScrolled] = useState(false);
  const { avatarUrl, pinnedIds, togglePin } = useUserProfile();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sheetDragRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setStatusMenuOpen(false);
    setAccessMenuOpen(false);
    setVisitedPrompt(false);
    setAddingTag(false);
    setTagDraft('');
    setConfirmDelete(false);
    setMobileScrolled(false);
    setAccessDateDraft(place?.accessInfoDate || '');
  }, [place?.id, place?.accessInfoDate]);

  if (!place && !loading) return null;

  const images = place?.images ?? [];
  const remainingImageSlots = Math.max(0, 5 - images.length);

  const handleStatusPick = async (nextStatus: PlaceStatus) => {
    if (!place) return;
    setStatusMenuOpen(false);
    if (nextStatus === place.status) return;
    const shouldNudge =
      place.status !== 'visited' &&
      nextStatus === 'visited' &&
      place.accessStatus !== 'unknown';
    await onQuickPatch(place.id, { status: nextStatus });
    if (shouldNudge) {
      setVisitedPrompt(true);
    }
  };

  const handleAccessPick = async (nextAccess: AccessStatus) => {
    if (!place) return;
    if (nextAccess === 'unknown') {
      setAccessMenuOpen(false);
      await onQuickPatch(place.id, { accessStatus: 'unknown', accessInfoDate: null });
      return;
    }
    const cleanDate = accessDateDraft.trim();
    const validDate = /^\d{4}-\d{2}(-\d{2})?$/.test(cleanDate) ? cleanDate : null;
    await onQuickPatch(place.id, {
      accessStatus: nextAccess,
      accessInfoDate: validDate,
    });
    setAccessMenuOpen(false);
  };

  const handleQuickAddTag = async () => {
    if (!place) return;
    const trimmed = tagDraft.trim();
    if (!trimmed) {
      setAddingTag(false);
      return;
    }
    if (!place.tags.includes(trimmed)) {
      await onQuickPatch(place.id, { tags: [...place.tags, trimmed] });
    }
    setTagDraft('');
    setAddingTag(false);
  };

  const handleRemoveTag = async (tag: string) => {
    if (!place) return;
    await onQuickPatch(place.id, { tags: place.tags.filter((t) => t !== tag) });
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!place) return;
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    await onUploadImages(place.id, files);
  };

  const handleConfirmDelete = async () => {
    if (!place || deleting) return;
    setDeleting(true);
    try {
      await onDeletePlace(place);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button, input, a')) return;
    sheetDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      moved: false,
    };
    setSheetDragging(true);
    setSheetDragY(0);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sheetDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rawDy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(rawDy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    const instantVy = (e.clientY - drag.lastY) / dt;
    drag.velocityY = drag.velocityY * 0.55 + instantVy * 0.45;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    // 1:1 follow downward; GLASS rubber-band (0.32) dampened upward past full expansion
    let visualDy = rawDy;
    if (rawDy < 0) {
      const limit = mobileSnap === 'expanded' ? 38 : 140;
      visualDy = applyRubberBand(rawDy, limit);
    }
    setSheetDragY(visualDy);
  };

  const finishSheetDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = sheetDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    sheetDragRef.current = null;

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    const rawDy = e.clientY - drag.startY;
    const vy = drag.velocityY;
    const moved = drag.moved;

    setSheetDragging(false);
    setSheetDragY(0);

    if (cancelled) return;
    if (!moved) {
      onMobileSnapChange(mobileSnap === 'expanded' ? 'half' : 'expanded');
      return;
    }

    if (mobileSnap === 'half') {
      if (vy < -0.42 || rawDy < -48) {
        onMobileSnapChange('expanded');
      } else if (vy > 0.48 || rawDy > 86) {
        onClose();
      }
    } else {
      if ((vy > 0.85 && rawDy > 90) || rawDy > 240) {
        onClose();
      } else if (vy > 0.35 || rawDy > 64) {
        onMobileSnapChange('half');
      }
    }
  };

  const renderAccessIcon = (acc: AccessStatus) => {
    if (acc === 'allowed') return <ShieldCheck size={13} strokeWidth={2} />;
    if (acc === 'blocked') return <ShieldAlert size={13} strokeWidth={2} />;
    return <ShieldQuestion size={13} strokeWidth={2} />;
  };

  const fullBody = place ? (
    <>
      {/* Visited nudge prompt (PRD §11) */}
      {visitedPrompt && (
        <div className="detail-nudge ya-sunken">
          <div className="detail-nudge-text">
            已标记为「去过」。要不要顺便更新「能不能进」或现场备注？
          </div>
          <div className="detail-nudge-actions">
            <button
              type="button"
              className="ya-btn ya-btn-primary ya-btn-sm"
              onClick={() => {
                setVisitedPrompt(false);
                onEdit(place);
              }}
            >
              去更新
            </button>
            <button
              type="button"
              className="ya-btn ya-btn-ghost ya-btn-sm"
              onClick={() => setVisitedPrompt(false)}
            >
              跳过
            </button>
          </div>
        </div>
      )}

      {/* Photo Collage (Desktop & Mobile Expanded) */}
      <div className="detail-gallery-section">
        {images.length > 0 ? (
          <div className={`detail-collage count-${Math.min(images.length, 5)}`}>
            <button
              type="button"
              className="collage-main"
              onClick={() => onOpenLightbox(0)}
              aria-label="查看封面大图"
            >
              <img src={images[0].url} alt={place.name} />
              <span className="collage-count-pill ya-mono">1 / {images.length}</span>
            </button>
            {images.length > 1 && (
              <div className={`collage-side items-${Math.min(images.length - 1, 4)}`}>
                {images.slice(1, 5).map((img, idx) => (
                  <div key={img.id} className="collage-thumb-wrap">
                    <button
                      type="button"
                      className="collage-thumb"
                      onClick={() => onOpenLightbox(idx + 1)}
                      aria-label={`查看第 ${idx + 2} 张参考图`}
                    >
                      <img src={img.url} alt={`${place.name} 参考图 ${idx + 2}`} />
                    </button>
                    <button
                      type="button"
                      className="collage-thumb-del"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteImage(place.id, img.id);
                      }}
                      title="删除图片"
                      aria-label="删除图片"
                    >
                      <X size={12} strokeWidth={2.2} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="detail-photo-empty ya-sunken"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingImages}
          >
            <ImagePlus size={18} strokeWidth={1.75} />
            <span>添加参考图（最多 5 张，首张自动作为封面）</span>
          </button>
        )}

        {/* Inline photo upload toolbar */}
        <div className="detail-photo-bar">
          <span className="detail-photo-meta">
            参考图 {images.length} / 5
            {uploadFeedback ? ` · ${uploadFeedback}` : ''}
          </span>
          {remainingImageSlots > 0 && (
            <button
              type="button"
              className="ya-btn ya-btn-ghost ya-btn-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingImages}
            >
              <ImagePlus size={14} strokeWidth={1.75} />
              <span>{uploadingImages ? '上传中…' : '上传图片'}</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
            multiple
            hidden
            onChange={handleFilePicked}
          />
        </div>
      </div>

      {/* Additional categories & Tags row (below photo collage to match ref-1) */}
      <div className="detail-tags-row">
        {place.additionalCategories.map((cat) => (
          <span key={`extra-${cat}`} className="ya-badge neutral detail-extra-cat">
            {cat}
          </span>
        ))}
        {place.tags.map((tag) => (
          <span key={tag} className="detail-tag ya-sunken">
            <span># {tag}</span>
            <button
              type="button"
              className="detail-tag-x"
              onClick={() => handleRemoveTag(tag)}
              aria-label={`移除标签 ${tag}`}
            >
              <X size={11} strokeWidth={2.2} />
            </button>
          </span>
        ))}
        {addingTag ? (
          <input
            type="text"
            className="ya-input detail-tag-input"
            placeholder="输入标签回车"
            value={tagDraft}
            autoFocus
            maxLength={64}
            onChange={(e) => setTagDraft(e.target.value)}
            onBlur={handleQuickAddTag}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleQuickAddTag();
              } else if (e.key === 'Escape') {
                setAddingTag(false);
                setTagDraft('');
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="detail-tag-add"
            onClick={() => setAddingTag(true)}
            title="添加标签"
            aria-label="添加标签"
          >
            <Plus size={13} strokeWidth={2} />
            {place.tags.length === 0 && <span>标签</span>}
          </button>
        )}
      </div>

      {/* Recessed Information Well (inset-before-raised per design system) */}
      <div className="detail-info-well ya-sunken">
        {/* Address & Coordinates */}
        <div className="detail-info-row">
          <div className="detail-info-key">
            <MapPin size={15} strokeWidth={1.75} />
            <span>位置</span>
          </div>
          <div className="detail-info-val">
            <div className="detail-addr-line">
              {place.address ||
                [place.city, place.district].filter(Boolean).join(' ') ||
                '暂无地址信息'}
            </div>
            <div className="detail-coord-row">
              <span className="ya-mono detail-coord-text">
                {formatCoordPair(place.coordinate.lng, place.coordinate.lat)}
              </span>
              <button
                type="button"
                className="detail-inline-act"
                onClick={() => {
                  const coordStr = `${place.coordinate.lat.toFixed(6)}, ${place.coordinate.lng.toFixed(6)}`;
                  navigator.clipboard?.writeText(coordStr);
                  onCopySuccess('坐标已复制');
                }}
                title="复制坐标"
              >
                <Copy size={12} strokeWidth={1.85} />
              </button>
              <button
                type="button"
                className="detail-inline-act"
                onClick={() => onRelocate(place)}
                title="在地图上微调坐标"
              >
                <Crosshair size={12} strokeWidth={1.85} />
                <span>改坐标</span>
              </button>
            </div>
          </div>
        </div>

        {/* Normal Note */}
        <div className="detail-info-row" id="detail-sec-note">
          <div className="detail-info-key">
            <FileText size={15} strokeWidth={1.75} />
            <span>备注</span>
          </div>
          <div className="detail-info-val">
            {place.note ? (
              <p className="detail-note-text">{place.note}</p>
            ) : (
              <span className="detail-placeholder">暂无备注，点底部「编辑」补充现场记录</span>
            )}
          </div>
        </div>

        {/* Transport Note */}
        <div className="detail-info-row" id="detail-sec-transport">
          <div className="detail-info-key">
            <Bus size={15} strokeWidth={1.75} />
            <span>交通备注</span>
          </div>
          <div className="detail-info-val">
            {place.transportNote ? (
              <p className="detail-note-text">{place.transportNote}</p>
            ) : (
              <span className="detail-placeholder">未填写最后一公里交通说明</span>
            )}
          </div>
        </div>

        {/* External Links */}
        <div className="detail-info-row" id="detail-sec-links">
          <div className="detail-info-key">
            <Link2 size={15} strokeWidth={1.75} />
            <span>链接</span>
          </div>
          <div className="detail-info-val">
            {place.links.length > 0 ? (
              <div className="detail-links-list">
                {place.links.map((link, idx) => (
                  <a
                    key={`${link.url}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="detail-link-row"
                  >
                    <ChevronRight size={13} strokeWidth={2} className="detail-link-chev" />
                    <span className="detail-link-title">
                      {link.title
                        ? `${formatDomainLabel(link.url)} · ${link.title}`
                        : `${formatDomainLabel(link.url)} · ${link.url}`}
                    </span>
                    <ExternalLink size={13} strokeWidth={1.75} className="detail-link-ext" />
                  </a>
                ))}
              </div>
            ) : (
              <span className="detail-placeholder">暂无外部链接</span>
            )}
          </div>
        </div>
      </div>

      {/* Nearby Saved Places */}
      <div className="detail-nearby-section" id="detail-sec-nearby">
        <div className="detail-section-head">
          <div className="detail-section-title">
            <MapPin size={15} strokeWidth={1.85} />
            <span>附近收藏（{nearby.length}）</span>
          </div>
          <span className="detail-section-meta">直线距离 5 km 内</span>
        </div>

        {loadingNearby ? (
          <div className="detail-nearby-empty ya-sunken">
            <span className="ya-breathe" />
            <span>正在查找附近收藏…</span>
          </div>
        ) : nearby.length === 0 ? (
          <div className="detail-nearby-empty ya-sunken">5 km 内还没有其他收藏地点</div>
        ) : (
          <div className="detail-nearby-list ya-sunken">
            {nearby.map((item) => {
              const itemInBasket = basketIds.has(item.id);
              return (
                <div key={item.id} className="nearby-row">
                  <button
                    type="button"
                    className="nearby-main"
                    onClick={() => onSelectNearby(item.id)}
                  >
                    <div className="nearby-thumb">
                      {item.coverImageUrl ? (
                        <img src={item.coverImageUrl} alt={item.name} />
                      ) : (
                        <MapPin size={15} strokeWidth={1.75} />
                      )}
                    </div>
                    <div className="nearby-info">
                      <div className="nearby-name">{item.name}</div>
                      <div className="nearby-sub">
                        <span className="ya-mono">{formatDistance(item.distanceMeters)}</span>
                        <span>·</span>
                        <span>{item.category || '未分类'}</span>
                        <span>·</span>
                        <span>{PLACE_STATUS_LABELS[item.status]}</span>
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className={`nearby-basket-btn ${itemInBasket ? 'active' : ''}`}
                    onClick={() => onToggleBasket(item.id)}
                    title={itemInBasket ? '移出路线清单' : '加入路线清单'}
                    aria-label={itemInBasket ? '移出路线清单' : '加入路线清单'}
                  >
                    {itemInBasket ? (
                      <Check size={14} strokeWidth={2.2} />
                    ) : (
                      <Plus size={14} strokeWidth={2.2} />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  ) : (
    <div className="detail-loading">
      <span className="ya-breathe" />
      <span>正在载入地点详情…</span>
    </div>
  );

  // Quick status + access pills shared between desktop and mobile
  const statusPills = place ? (
    <div className="detail-pills-row">
      {/* Category + Status quick selector */}
      <div className="pill-dropdown-wrap">
        <button
          type="button"
          className={`ya-badge ${getStatusBadgeTone(place.status)} interactive-pill`}
          onClick={() => {
            setStatusMenuOpen((v) => !v);
            setAccessMenuOpen(false);
          }}
        >
          <span>
            {place.category || '未分类'} · {PLACE_STATUS_LABELS[place.status]}
          </span>
          <ChevronDown size={13} strokeWidth={2} />
        </button>

        {statusMenuOpen && (
          <div className="inline-menu ya-glass-strong" data-glass-tier="veil">
            <div className="inline-menu-head">切换个人状态</div>
            {PLACE_STATUS_ORDER.map((st) => (
              <button
                key={st}
                type="button"
                className={`inline-menu-item ${place.status === st ? 'selected' : ''}`}
                onClick={() => handleStatusPick(st)}
              >
                <span>{PLACE_STATUS_LABELS[st]}</span>
                {place.status === st && <Check size={14} strokeWidth={2.2} />}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Access status + info date quick selector */}
      <div className="pill-dropdown-wrap">
        <button
          type="button"
          className={`ya-badge ${getAccessBadgeTone(place.accessStatus)} interactive-pill`}
          onClick={() => {
            setAccessMenuOpen((v) => !v);
            setStatusMenuOpen(false);
          }}
        >
          {renderAccessIcon(place.accessStatus)}
          <span>
            {ACCESS_STATUS_DETAIL_LABELS[place.accessStatus]}
            {place.accessStatus !== 'unknown' && place.accessInfoDate
              ? ` · 情报 ${formatAccessDate(place.accessInfoDate)}`
              : ''}
          </span>
          <ChevronDown size={13} strokeWidth={2} />
        </button>

        {accessMenuOpen && (
          <div className="inline-menu wide ya-glass-strong" data-glass-tier="veil">
            <div className="inline-menu-head">能不能进与情报时间</div>
            <div className="inline-menu-date">
              <label htmlFor="quick-access-date">情报时间（可选，如 2026-11）</label>
              <input
                id="quick-access-date"
                type="text"
                className="ya-input"
                placeholder="YYYY-MM 或 YYYY-MM-DD"
                value={accessDateDraft}
                onChange={(e) => setAccessDateDraft(e.target.value)}
              />
            </div>
            {ACCESS_STATUS_ORDER.map((acc) => (
              <button
                key={acc}
                type="button"
                className={`inline-menu-item ${place.accessStatus === acc ? 'selected' : ''}`}
                onClick={() => handleAccessPick(acc)}
              >
                <span>{ACCESS_STATUS_LABELS[acc]}（{ACCESS_STATUS_DETAIL_LABELS[acc]}）</span>
                {place.accessStatus === acc && <Check size={14} strokeWidth={2.2} />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null;

  // Delete confirmation modal
  const deleteModal = confirmDelete && place && (
    <div className="modal-scrim center" onClick={() => setConfirmDelete(false)}>
      <div className="confirm-dialog ya-surface" onClick={(e) => e.stopPropagation()}>
        <h3>删除「{place.name}」？</h3>
        <p>删除后地点会先移出地图和路线清单，几秒内仍可以通过提示栏撤销恢复。</p>
        <div className="confirm-actions">
          <button
            type="button"
            className="ya-btn ya-btn-secondary"
            onClick={() => setConfirmDelete(false)}
            disabled={deleting}
          >
            取消
          </button>
          <button
            type="button"
            className="ya-btn ya-btn-danger"
            onClick={handleConfirmDelete}
            disabled={deleting}
          >
            <Trash2 size={15} strokeWidth={1.75} />
            <span>{deleting ? '删除中…' : '确认删除'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  // ---------------- MOBILE APPLE MAPS BOTTOM SHEET (图11–图14) ----------------
  if (isMobile) {
    const isExpanded = mobileSnap === 'expanded';
    const distanceFromUser =
      place && userWgsCoord ? haversineMeters(userWgsCoord, place.coordinate) : null;
    const matchedCollections = place
      ? collections.filter((col) => col.placeIds?.includes(place.id))
      : [];

    const dragAlpha = isExpanded
      ? Math.max(0.76, 0.99 - Math.max(0, sheetDragY) / 420)
      : Math.min(0.99, 0.76 + Math.max(0, -sheetDragY) / 260);

    const sheetStyle = {
      ...(sheetDragY !== 0 ? { transform: `translate3d(0, ${sheetDragY.toFixed(1)}px, 0)` } : {}),
      '--am-sheet-alpha': dragAlpha.toFixed(3),
    } as React.CSSProperties;

    return (
      <>
        <aside
          className={`am-detail-sheet ${isExpanded ? 'expanded' : 'half'} ${sheetDragging ? 'dragging' : ''}`}
          style={sheetStyle}
          aria-label="地点详情"
        >
          {/* 1:1 physical drag zone + Apple Maps centered header / sticky bar (图11–14) */}
          <div
            className={`am-detail-top ${mobileScrolled && isExpanded ? 'scrolled' : ''}`}
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={(e) => finishSheetDrag(e, false)}
            onPointerCancel={(e) => finishSheetDrag(e, true)}
          >
            <div className="am-grabber-bar" aria-hidden="true" />
            <div className="am-detail-nav-bar">
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                disabled={!place}
                aria-label="分享地点"
                onClick={() => {
                  if (!place) return;
                  void sharePlace(place).then((result) => {
                    if (result) onCopySuccess(result);
                  });
                }}
              >
                <Share size={17} strokeWidth={2} />
              </button>

              <div className="am-detail-title-center">
                <h2>{place?.name || '载入中…'}</h2>
                {place && (
                  <p>
                    {place.category || '未分类'}
                    {place.city || place.district
                      ? ` · ${[place.city, place.district].filter(Boolean).join('')}`
                      : ''}
                  </p>
                )}
              </div>

              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="关闭详情"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>
          </div>

          <div
            className="am-detail-scroll"
            ref={scrollRef}
            onScroll={(e) => {
              const scrolled = e.currentTarget.scrollTop > 36;
              if (scrolled !== mobileScrolled) setMobileScrolled(scrolled);
            }}
          >
            {place ? (
              <div className="am-detail-body">
                {/* Big Apple Maps blue primary CTA pill */}
                <a
                  href={buildDirectAmapNavUrl(place)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="am-detail-primary-cta"
                >
                  <Navigation size={16} strokeWidth={2.2} />
                  <span>高德导航 · 去这里</span>
                  {distanceFromUser !== null && (
                    <span className="am-detail-cta-dist ya-mono">
                      · {formatDistance(distanceFromUser)}
                    </span>
                  )}
                </a>

                {/* Three-column metrics strip (图11 / 图12): 能不能进 | 个人状态 | 直线距离 */}
                <div className="am-metrics-row">
                  <div className="am-metric-col">
                    <button
                      type="button"
                      className="am-metric-btn"
                      onClick={() => {
                        setAccessMenuOpen((v) => !v);
                        setStatusMenuOpen(false);
                      }}
                    >
                      <span className="am-metric-k">能不能进</span>
                      <span className={`am-metric-v tone-${getAccessBadgeTone(place.accessStatus)}`}>
                        {ACCESS_STATUS_LABELS[place.accessStatus]}
                      </span>
                    </button>
                  </div>

                  <span className="am-metric-sep" aria-hidden="true" />

                  <div className="am-metric-col">
                    <button
                      type="button"
                      className="am-metric-btn"
                      onClick={() => {
                        setStatusMenuOpen((v) => !v);
                        setAccessMenuOpen(false);
                      }}
                    >
                      <span className="am-metric-k">个人状态</span>
                      <span className={`am-metric-v tone-${getStatusBadgeTone(place.status)}`}>
                        {PLACE_STATUS_LABELS[place.status]}
                      </span>
                    </button>
                  </div>

                  <span className="am-metric-sep" aria-hidden="true" />

                  <div className="am-metric-col">
                    <button
                      type="button"
                      className="am-metric-btn"
                      onClick={() => {
                        const coordStr = `${place.coordinate.lat.toFixed(6)}, ${place.coordinate.lng.toFixed(6)}`;
                        navigator.clipboard?.writeText(coordStr);
                        onCopySuccess('坐标已复制');
                      }}
                    >
                      <span className="am-metric-k">
                        {distanceFromUser !== null ? '直线距离' : '所在区域'}
                      </span>
                      <span className="am-metric-v ya-mono">
                        {distanceFromUser !== null
                          ? formatDistance(distanceFromUser)
                          : place.district || place.city || '复制坐标'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Inline quick-switch drawer when tapping metrics */}
                {statusMenuOpen && (
                  <div className="am-card am-quick-picker">
                    <div className="am-quick-picker-head">
                      <span>切换个人状态</span>
                      <button type="button" onClick={() => setStatusMenuOpen(false)}>
                        完成
                      </button>
                    </div>
                    <div className="am-quick-picker-chips">
                      {PLACE_STATUS_ORDER.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`ya-chip ${place.status === st ? 'selected' : ''}`}
                          onClick={() => void handleStatusPick(st)}
                        >
                          {PLACE_STATUS_LABELS[st]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {accessMenuOpen && (
                  <div className="am-card am-quick-picker">
                    <div className="am-quick-picker-head">
                      <span>能不能进 · 情报时间</span>
                      <button type="button" onClick={() => setAccessMenuOpen(false)}>
                        完成
                      </button>
                    </div>
                    <input
                      type="text"
                      className="ya-input"
                      placeholder="情报时间（可选，如 2026-12）"
                      value={accessDateDraft}
                      onChange={(e) => setAccessDateDraft(e.target.value)}
                    />
                    <div className="am-quick-picker-chips">
                      {ACCESS_STATUS_ORDER.map((acc) => (
                        <button
                          key={acc}
                          type="button"
                          className={`ya-chip ${place.accessStatus === acc ? 'selected' : ''}`}
                          onClick={() => void handleAccessPick(acc)}
                        >
                          {ACCESS_STATUS_DETAIL_LABELS[acc]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {visitedPrompt && (
                  <div className="am-card am-nudge-card">
                    <div className="detail-nudge-text">
                      已标记为「去过」。要不要顺便更新「能不能进」或现场备注？
                    </div>
                    <div className="detail-nudge-actions">
                      <button
                        type="button"
                        className="ya-btn ya-btn-primary ya-btn-sm"
                        onClick={() => {
                          setVisitedPrompt(false);
                          onEdit(place);
                        }}
                      >
                        去更新
                      </button>
                      <button
                        type="button"
                        className="ya-btn ya-btn-ghost ya-btn-sm"
                        onClick={() => setVisitedPrompt(false)}
                      >
                        跳过
                      </button>
                    </div>
                  </div>
                )}

                {/* Personal Note Card (图11 / 图12 white rounded card — synced with user custom avatar) */}
                <button
                  type="button"
                  className="am-card am-note-card"
                  onClick={() => onEdit(place)}
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="我的头像" className="am-note-avatar-img" />
                  ) : (
                    <span className="brand-mark am-note-avatar" aria-hidden="true" />
                  )}
                  <span className="am-note-card-main">
                    <span className="am-note-card-title">
                      {place.note || place.transportNote ? '个人备注' : '添加备注'}
                    </span>
                    <span className="am-note-card-text">
                      {place.note ||
                        place.transportNote ||
                        '只有你可以查看此处所写内容 · 点击补充现场与交通记录'}
                    </span>
                    {place.note && place.transportNote && (
                      <span className="am-note-card-sub">交通：{place.transportNote}</span>
                    )}
                  </span>
                </button>

                {/* Horizontal Rounded-Square Photo Gallery (图12) */}
                <div className="am-photo-strip">
                  {images.map((img, idx) => (
                    <div key={img.id} className="am-photo-card">
                      <button
                        type="button"
                        className="am-photo-btn"
                        onClick={() => onOpenLightbox(idx)}
                        aria-label={`查看第 ${idx + 1} 张参考图`}
                      >
                        <img src={img.url} alt={`${place.name} 参考图 ${idx + 1}`} />
                        {idx === 0 && (
                          <span className="am-photo-badge ya-mono">
                            1 / {images.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="am-photo-del"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteImage(place.id, img.id);
                        }}
                        aria-label="删除参考图"
                      >
                        <X size={12} strokeWidth={2.3} />
                      </button>
                    </div>
                  ))}

                  {remainingImageSlots > 0 && (
                    <button
                      type="button"
                      className="am-photo-upload-card"
                      disabled={uploadingImages}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus size={22} strokeWidth={1.8} />
                      <span>{uploadingImages ? '上传中…' : `上传参考图 (${images.length}/5)`}</span>
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                    multiple
                    hidden
                    onChange={handleFilePicked}
                  />
                </div>
                {uploadFeedback && <div className="am-upload-hint">{uploadFeedback}</div>}

                {/* 图13：在你的路线与合集中 */}
                <section className="am-detail-section">
                  <div className="am-detail-sec-head">
                    <h3>在你的路线与合集中</h3>
                  </div>
                  <div className="am-card am-grouped-list">
                    <div className="am-list-row-wrap">
                      <button
                        type="button"
                        className="am-list-row"
                        onClick={() => (inBasket && onOpenRoutes ? onOpenRoutes() : onToggleBasket(place.id))}
                      >
                        <span className="am-action-icon-circle">
                          <Route size={18} strokeWidth={1.9} />
                        </span>
                        <span className="am-list-main">
                          <span className="am-list-title">
                            {inBasket ? '已在待规划路线清单中' : '加入待规划路线清单'}
                          </span>
                          <span className="am-list-sub">
                            {inBasket ? '点击查看并计算交通时间 / 快捷导出' : '一键加入，稍后统一排线算路'}
                          </span>
                        </span>
                        <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                      </button>
                    </div>

                    {matchedCollections.map((col) => (
                      <div key={col.id} className="am-list-row-wrap">
                        <div className="am-list-row static">
                          <CategoryBadge category={place.category} size={38} />
                          <span className="am-list-main">
                            <span className="am-list-title">{col.name}</span>
                            <span className="am-list-sub">地点合集 · {col.placeIds.length} 个地点</span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 图13：附近收藏横滑图文卡 */}
                <section className="am-detail-section">
                  <div className="am-detail-sec-head">
                    <h3>附近收藏</h3>
                    <span className="am-detail-sec-meta">5 km 内 · {nearby.length} 个</span>
                  </div>

                  {loadingNearby ? (
                    <div className="am-card am-empty-card">正在查找附近收藏…</div>
                  ) : nearby.length === 0 ? (
                    <div className="am-card am-empty-card">5 km 内还没有其他收藏地点</div>
                  ) : (
                    <div className="am-nearby-carousel">
                      {nearby.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="am-nearby-card"
                          onClick={() => onSelectNearby(item.id)}
                        >
                          <div className="am-nearby-cover">
                            {item.coverImageUrl ? (
                              <img src={item.coverImageUrl} alt={item.name} />
                            ) : (
                              <CategoryBadge category={item.category} status={item.status} size={40} />
                            )}
                          </div>
                          <div className="am-nearby-meta">
                            <div className="am-nearby-name">{item.name}</div>
                            <div className="am-nearby-sub">
                              <span className="ya-mono">{formatDistance(item.distanceMeters)}</span>
                              <span>·</span>
                              <span>{item.category || '未分类'}</span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* 图14：详细信息分组卡 */}
                <section className="am-detail-section">
                  <div className="am-detail-sec-head">
                    <h3>详细信息</h3>
                    <button
                      type="button"
                      className="am-link-blue-btn"
                      onClick={() => onEdit(place)}
                    >
                      编辑
                    </button>
                  </div>

                  <div className="am-card am-info-card">
                    <div className="am-info-item">
                      <span className="am-info-label">地址</span>
                      <span className="am-info-val">
                        {place.address ||
                          [place.city, place.district].filter(Boolean).join(' ') ||
                          '暂无地址信息'}
                      </span>
                    </div>

                    <div className="am-info-item">
                      <span className="am-info-label">坐标</span>
                      <div className="am-info-val-row">
                        <span className="ya-mono">
                          {formatCoordPair(place.coordinate.lng, place.coordinate.lat)}
                        </span>
                        <button
                          type="button"
                          className="am-link-blue-btn"
                          onClick={() => {
                            const coordStr = `${place.coordinate.lat.toFixed(6)}, ${place.coordinate.lng.toFixed(6)}`;
                            navigator.clipboard?.writeText(coordStr);
                            onCopySuccess('坐标已复制');
                          }}
                        >
                          复制
                        </button>
                      </div>
                    </div>

                    {place.accessStatus !== 'unknown' && place.accessInfoDate && (
                      <div className="am-info-item">
                        <span className="am-info-label">情报日期</span>
                        <span className="am-info-val ya-mono">
                          {formatAccessDate(place.accessInfoDate)}
                        </span>
                      </div>
                    )}

                    <div className="am-info-item">
                      <span className="am-info-label">标签与分类</span>
                      <div className="detail-tags-row">
                        {place.additionalCategories.map((cat) => (
                          <span key={`m-extra-${cat}`} className="ya-badge neutral">
                            {cat}
                          </span>
                        ))}
                        {place.tags.map((tag) => (
                          <span key={`m-tag-${tag}`} className="detail-tag ya-sunken">
                            <span># {tag}</span>
                            <button
                              type="button"
                              className="detail-tag-x"
                              onClick={() => void handleRemoveTag(tag)}
                              aria-label={`移除标签 ${tag}`}
                            >
                              <X size={11} strokeWidth={2.2} />
                            </button>
                          </span>
                        ))}
                        {addingTag ? (
                          <input
                            type="text"
                            className="ya-input detail-tag-input"
                            placeholder="输入标签回车"
                            value={tagDraft}
                            autoFocus
                            maxLength={64}
                            onChange={(e) => setTagDraft(e.target.value)}
                            onBlur={() => void handleQuickAddTag()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleQuickAddTag();
                              } else if (e.key === 'Escape') {
                                setAddingTag(false);
                                setTagDraft('');
                              }
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="detail-tag-add"
                            onClick={() => setAddingTag(true)}
                          >
                            <Plus size={13} strokeWidth={2} />
                            <span>标签</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {place.links.length > 0 && (
                      <div className="am-info-item">
                        <span className="am-info-label">外部链接</span>
                        <div className="detail-links-list">
                          {place.links.map((link, idx) => (
                            <a
                              key={`m-link-${link.url}-${idx}`}
                              href={link.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="detail-link-row"
                            >
                              <span className="detail-link-title">
                                {link.title
                                  ? `${formatDomainLabel(link.url)} · ${link.title}`
                                  : formatDomainLabel(link.url)}
                              </span>
                              <ExternalLink size={13} strokeWidth={1.75} className="detail-link-ext" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* 图14：底部淡蓝操作横条（置顶 / 修改坐标 / 报告问题） */}
                <div className="am-detail-bottom-pills">
                  <button
                    type="button"
                    className="am-soft-pill-btn"
                    onClick={() => {
                      const pinned = togglePin(place.id);
                      onCopySuccess(
                        pinned ? `已置顶「${place.name}」到主页` : `已取消置顶「${place.name}」`,
                      );
                    }}
                  >
                    <Pin size={16} strokeWidth={2} />
                    <span>{pinnedIds.includes(place.id) ? '取消置顶' : '置顶'}</span>
                  </button>
                  <button
                    type="button"
                    className="am-soft-pill-btn"
                    onClick={() => onRelocate(place)}
                  >
                    <Crosshair size={16} strokeWidth={2} />
                    <span>在地图上修改坐标</span>
                  </button>
                  {onReportIssue && (
                    <button
                      type="button"
                      className="am-soft-pill-btn"
                      onClick={() => onReportIssue(place.name)}
                    >
                      <MessageSquareWarning size={16} strokeWidth={2} />
                      <span>报告问题</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="detail-loading">
                <span className="ya-breathe" />
                <span>正在载入地点详情…</span>
              </div>
            )}
          </div>

          {/* 图11–14：底部居中悬浮玻璃三连胶囊 [ ✓ 标记去过 | ☆ 加入路线 | ••• 更多 ] */}
          {place && (
            <div className="am-floating-pill-dock">
              {menuOpen && (
                <div className="am-dock-popover" data-glass-tier="veil" role="menu">
                  <button
                    type="button"
                    className="am-popover-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit(place);
                    }}
                  >
                    <Pencil size={15} strokeWidth={2} />
                    <span>编辑地点资料</span>
                  </button>
                  <button
                    type="button"
                    className="am-popover-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onRelocate(place);
                    }}
                  >
                    <Crosshair size={15} strokeWidth={2} />
                    <span>修改地图坐标</span>
                  </button>
                  <button
                    type="button"
                    className="am-popover-item danger"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(true);
                    }}
                  >
                    <Trash2 size={15} strokeWidth={2} />
                    <span>删除地点</span>
                  </button>
                </div>
              )}

              <div className="am-glass-action-pill tri" data-glass-tier="prism">
                <button
                  type="button"
                  className={`am-dock-icon-btn ${place.status === 'visited' ? 'active-ok' : ''}`}
                  aria-label={place.status === 'visited' ? '取消标记去过' : '标记为去过'}
                  title={place.status === 'visited' ? '已去过' : '标记去过'}
                  onClick={() =>
                    void handleStatusPick(place.status === 'visited' ? 'want_to_go' : 'visited')
                  }
                >
                  <Check size={20} strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  className={`am-dock-icon-btn ${inBasket ? 'active-star' : ''}`}
                  aria-label={inBasket ? '移出路线清单' : '加入路线清单'}
                  title={inBasket ? '已在路线清单' : '加入路线清单'}
                  onClick={() => onToggleBasket(place.id)}
                >
                  <Star size={19} strokeWidth={2.1} fill={inBasket ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  className={`am-dock-icon-btn ${menuOpen ? 'active' : ''}`}
                  aria-label="更多操作"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <MoreHorizontal size={20} strokeWidth={2.2} />
                </button>
              </div>
            </div>
          )}
        </aside>
        {deleteModal}
      </>
    );
  }

  // ---------------- DESKTOP RIGHT SIDE PANEL (ref-1) ----------------
  return (
    <>
      <aside className="desktop-detail-panel" aria-label="地点详情">
        <div className="detail-head">
          <div className="detail-head-top">
            <h2 className="detail-name">{place?.name || '载入中…'}</h2>
            <div className="detail-head-actions">
              {place && (
                <button
                  type="button"
                  className="ya-icon-btn"
                  aria-label="分享地点"
                  title="分享地点"
                  onClick={() => {
                    void sharePlace(place).then((result) => {
                      if (result) onCopySuccess(result);
                    });
                  }}
                >
                  <Share2 size={16} strokeWidth={1.75} />
                </button>
              )}
              {place && (
                <div className="pill-dropdown-wrap">
                  <button
                    type="button"
                    className="ya-icon-btn"
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label="更多操作"
                  >
                    <MoreHorizontal size={18} strokeWidth={1.75} />
                  </button>
                  {menuOpen && (
                    <div className="inline-menu align-right ya-glass-strong" data-glass-tier="veil">
                      <button
                        type="button"
                        className="inline-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          void sharePlace(place).then((result) => {
                            if (result) onCopySuccess(result);
                          });
                        }}
                      >
                        <Share2 size={14} strokeWidth={1.75} />
                        <span>分享地点</span>
                      </button>
                      <button
                        type="button"
                        className="inline-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onEdit(place);
                        }}
                      >
                        <Pencil size={14} strokeWidth={1.75} />
                        <span>编辑地点资料</span>
                      </button>
                      <button
                        type="button"
                        className="inline-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onRelocate(place);
                        }}
                      >
                        <Crosshair size={14} strokeWidth={1.75} />
                        <span>在地图上修改坐标</span>
                      </button>
                      <button
                        type="button"
                        className="inline-menu-item danger"
                        onClick={() => {
                          setMenuOpen(false);
                          setConfirmDelete(true);
                        }}
                      >
                        <Trash2 size={14} strokeWidth={1.75} />
                        <span>删除地点</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                className="ya-icon-btn"
                onClick={onClose}
                aria-label="关闭详情"
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          {statusPills}
        </div>

        <div className="detail-scroll" ref={scrollRef}>
          {fullBody}
        </div>

        {place && (
          <div className="detail-footer">
            <button
              type="button"
              className={`ya-btn ${inBasket ? 'ya-btn-sunken' : 'ya-btn-primary'} detail-cta-main`}
              onClick={() => onToggleBasket(place.id)}
            >
              {inBasket ? (
                <Check size={16} strokeWidth={2} />
              ) : (
                <Plus size={16} strokeWidth={2} />
              )}
              <TextMorph>{inBasket ? '已在路线清单' : '加入路线'}</TextMorph>
            </button>
            <button
              type="button"
              className="ya-btn ya-btn-secondary"
              onClick={() => onEdit(place)}
            >
              <Pencil size={15} strokeWidth={1.75} />
              <span>编辑</span>
            </button>
            <button
              type="button"
              className="ya-icon-btn raised"
              onClick={() => setConfirmDelete(true)}
              title="删除地点"
              aria-label="删除地点"
            >
              <Trash2 size={16} strokeWidth={1.75} />
            </button>
          </div>
        )}
      </aside>
      {deleteModal}
    </>
  );
}
