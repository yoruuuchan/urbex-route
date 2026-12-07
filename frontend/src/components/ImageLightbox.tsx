import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';
import type { PlaceImage } from '../api/types';
import { formatByteSize } from '../utils/format';

interface ImageLightboxProps {
  placeName: string;
  images: PlaceImage[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
  onDelete: (imageId: string) => void;
}

export function ImageLightbox({
  placeName,
  images,
  index,
  onIndexChange,
  onClose,
  onDelete,
}: ImageLightboxProps) {
  const safeIndex = Math.max(0, Math.min(index, images.length - 1));
  const current = images[safeIndex];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && safeIndex > 0) onIndexChange(safeIndex - 1);
      if (e.key === 'ArrowRight' && safeIndex < images.length - 1) onIndexChange(safeIndex + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeIndex, images.length, onIndexChange, onClose]);

  if (!current) return null;

  return (
    <div className="lightbox-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
        <div className="lightbox-meta">
          <span className="lightbox-title">{placeName}</span>
          <span className="lightbox-sub ya-mono">
            {safeIndex + 1} / {images.length} · {current.width}×{current.height} ·{' '}
            {formatByteSize(current.byteSize)}
            {safeIndex === 0 ? ' · 封面' : ''}
          </span>
        </div>
        <div className="lightbox-actions">
          <button
            type="button"
            className="lightbox-btn"
            onClick={() => onDelete(current.id)}
            title="删除这张参考图"
          >
            <Trash2 size={16} strokeWidth={1.75} />
          </button>
          <button type="button" className="lightbox-btn" onClick={onClose} aria-label="关闭预览">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {safeIndex > 0 && (
          <button
            type="button"
            className="lightbox-nav prev"
            onClick={() => onIndexChange(safeIndex - 1)}
            aria-label="上一张"
          >
            <ChevronLeft size={22} strokeWidth={1.75} />
          </button>
        )}

        <img src={current.url} alt={`${placeName} 参考图 ${safeIndex + 1}`} className="lightbox-img" />

        {safeIndex < images.length - 1 && (
          <button
            type="button"
            className="lightbox-nav next"
            onClick={() => onIndexChange(safeIndex + 1)}
            aria-label="下一张"
          >
            <ChevronRight size={22} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}
