import { useEffect, useRef, useState } from 'react';
import {
  Bus,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Crosshair,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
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
import { sharePlace } from '../utils/sharing';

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
  const [coverIndex, setCoverIndex] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);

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
    setCoverIndex(0);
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

  const scrollToSection = (sectionId: string) => {
    if (isMobile && mobileSnap !== 'expanded') {
      onMobileSnapChange('expanded');
      window.setTimeout(() => {
        scrollRef.current?.querySelector(`#${sectionId}`)?.scrollIntoView({ behavior: 'smooth' });
      }, 240);
    } else {
      scrollRef.current?.querySelector(`#${sectionId}`)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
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

    // 1:1 follow downward; rubber-band dampened upward past full expansion
    let visualDy = rawDy;
    if (rawDy < 0) {
      const limit = mobileSnap === 'expanded' ? 38 : 140;
      const abs = Math.abs(rawDy);
      visualDy = -((abs * limit) / (abs + limit));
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
          <div className="inline-menu ya-glass-strong">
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
          <div className="inline-menu wide ya-glass-strong">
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

  // ---------------- MOBILE BOTTOM SHEET (ref-2) ----------------
  if (isMobile) {
    const isExpanded = mobileSnap === 'expanded';
    const activeCover = images[coverIndex] ?? images[0] ?? null;

    const sheetStyle =
      sheetDragY !== 0
        ? {
            transform: `translate3d(0, ${sheetDragY.toFixed(1)}px, 0)`,
          }
        : undefined;

    return (
      <>
        <aside
          className={`mobile-detail-sheet ${isExpanded ? 'expanded' : 'half'} ${sheetDragging ? 'dragging' : ''}`}
          style={sheetStyle}
          aria-label="地点详情"
        >
          {/* 1:1 physical drag handle */}
          <div
            className="sheet-drag-zone"
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={(e) => finishSheetDrag(e, false)}
            onPointerCancel={(e) => finishSheetDrag(e, true)}
          >
            <span className="sheet-handle" />
          </div>

          {!isExpanded && place ? (
            <div className="mobile-half-content">
              {/* Hero cover banner matching ref-2 */}
              {activeCover ? (
                <div className="mobile-hero-wrap">
                  <button
                    type="button"
                    className="mobile-hero-btn"
                    onClick={() => onOpenLightbox(coverIndex)}
                  >
                    <img src={activeCover.url} alt={place.name} />
                    <span className="mobile-hero-counter ya-mono">
                      {coverIndex + 1} / {images.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mobile-hero-close ya-glass-strong"
                    onClick={onClose}
                    aria-label="关闭详情"
                  >
                    <X size={16} strokeWidth={2} />
                  </button>
                </div>
              ) : (
                <div className="mobile-no-cover-bar">
                  <button
                    type="button"
                    className="mobile-add-cover-chip ya-sunken"
                    onClick={() => onMobileSnapChange('expanded')}
                  >
                    <ImagePlus size={14} strokeWidth={1.75} />
                    <span>暂无参考图 · 展开上传</span>
                  </button>
                  <button
                    type="button"
                    className="ya-icon-btn"
                    onClick={onClose}
                    aria-label="关闭详情"
                  >
                    <X size={18} strokeWidth={1.75} />
                  </button>
                </div>
              )}

              <div className="mobile-half-header">
                <div className="mobile-half-titles">
                  <h2 className="detail-name">{place.name}</h2>
                  {statusPills}
                </div>
                <button
                  type="button"
                  className={`ya-btn ${inBasket ? 'ya-btn-sunken' : 'ya-btn-primary'} mobile-basket-cta`}
                  onClick={() => onToggleBasket(place.id)}
                >
                  {inBasket ? (
                    <>
                      <Check size={15} strokeWidth={2.2} />
                      <span>已加入</span>
                    </>
                  ) : (
                    <>
                      <Plus size={15} strokeWidth={2.2} />
                      <span>加入路线</span>
                    </>
                  )}
                </button>
              </div>

              {/* Bottom quick-anchor bar matching ref-2 */}
              <div className="mobile-anchor-bar">
                <button type="button" onClick={() => scrollToSection('detail-sec-note')}>
                  <FileText size={14} strokeWidth={1.75} />
                  <span>备注</span>
                </button>
                <button type="button" onClick={() => scrollToSection('detail-sec-transport')}>
                  <Bus size={14} strokeWidth={1.75} />
                  <span>交通</span>
                </button>
                <button type="button" onClick={() => scrollToSection('detail-sec-links')}>
                  <Link2 size={14} strokeWidth={1.75} />
                  <span>链接</span>
                </button>
                <button type="button" onClick={() => scrollToSection('detail-sec-nearby')}>
                  <MapPin size={14} strokeWidth={1.75} />
                  <span>附近 ({nearby.length})</span>
                </button>
                <button
                  type="button"
                  className="anchor-expand"
                  onClick={() => onMobileSnapChange('expanded')}
                  aria-label="展开完整详情"
                >
                  <ChevronUp size={16} strokeWidth={2} />
                </button>
              </div>
            </div>
          ) : (
            <div className="mobile-expanded-shell">
              <div className="detail-head mobile-exp-head">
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
                    <button
                      type="button"
                      className="ya-icon-btn"
                      onClick={() => onMobileSnapChange('half')}
                      aria-label="收起为半屏"
                    >
                      <ChevronDown size={18} strokeWidth={1.75} />
                    </button>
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
                      <>
                        <Check size={16} strokeWidth={2} />
                        <span>已在路线清单</span>
                      </>
                    ) : (
                      <>
                        <Plus size={16} strokeWidth={2} />
                        <span>加入路线</span>
                      </>
                    )}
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
                    <div className="inline-menu align-right ya-glass-strong">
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
                <>
                  <Check size={16} strokeWidth={2} />
                  <span>已在路线清单</span>
                </>
              ) : (
                <>
                  <Plus size={16} strokeWidth={2} />
                  <span>加入路线</span>
                </>
              )}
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
