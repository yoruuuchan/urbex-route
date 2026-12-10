import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, GripVertical, Pencil, X } from 'lucide-react';
import type { RouteLocation } from '../../api/types';
import { glassHaptics } from '../../utils/glassHaptics';
import { GLASS_SPRING } from '../../utils/glassOptics';

interface Props {
  places: RouteLocation[];
  onMove: (from: number, to: number) => void;
  onReplace: (index: number) => void;
  onRemove: (index: number) => void;
  onFocusCoordinate?: (lng: number, lat: number) => void;
}

export function OrderedRouteStops({
  places,
  onMove,
  onReplace,
  onRemove,
  onFocusCoordinate,
}: Props) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<{ index: number; pointer: number } | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const stopDragging = (cancelled: boolean) => {
    const wasDragging = drag.current !== null;
    drag.current = null;
    setDraggingIndex(null);
    if (wasDragging && !cancelled) {
      glassHaptics.drop();
    }
  };

  return (
    <ol
      className="basket-list ya-sunken route-stops"
      ref={list}
      onPointerMove={(event) => {
        const held = drag.current;
        if (!held || held.pointer !== event.pointerId) return;
        const target = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>('[data-route-index]');
        if (!target || !list.current?.contains(target)) return;
        const index = Number(target.dataset.routeIndex);
        if (index === held.index) return;
        onMove(held.index, index);
        held.index = index;
        setDraggingIndex(index);
        glassHaptics.selection({ frequent: true });
      }}
      onPointerUp={() => stopDragging(false)}
      onPointerCancel={() => stopDragging(true)}
      onLostPointerCapture={() => stopDragging(true)}
    >
      {places.map((place, index) => {
        const deleted = !place.amapCoordinate;
        const isDragging = draggingIndex === index;
        return (
          <motion.li
            layout="position"
            animate={
              isDragging
                ? { scale: 1.03, y: -2, zIndex: 12 }
                : { scale: 1, y: 0, zIndex: 1 }
            }
            transition={{ layout: GLASS_SPRING, scale: GLASS_SPRING, y: GLASS_SPRING }}
            className={`basket-item route-stop ${isDragging ? 'dragging' : ''} ${deleted ? 'deleted' : ''}`}
            data-route-index={index}
            key={place.endpoint.kind === 'place' ? place.endpoint.placeId : `${place.name}-${index}`}
          >
            <button
              type="button"
              className="ya-icon-btn route-grip"
              aria-label={`调整「${place.name}」的顺序`}
              title="拖动或使用上下方向键调整顺序"
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                drag.current = { index, pointer: event.pointerId };
                setDraggingIndex(index);
                glassHaptics.pickup();
                list.current?.setPointerCapture(event.pointerId);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                const next = index + (event.key === 'ArrowUp' ? -1 : 1);
                if (next >= 0 && next < places.length) {
                  event.preventDefault();
                  onMove(index, next);
                }
              }}
            >
              <GripVertical size={16} strokeWidth={1.75} />
            </button>

            <span className={`basket-index ya-mono ${deleted ? 'deleted' : ''}`}>
              {index + 1}
            </span>

            {place.amapCoordinate && onFocusCoordinate ? (
              <button
                type="button"
                className="route-stop-main"
                onClick={() => onFocusCoordinate(place.amapCoordinate!.lng, place.amapCoordinate!.lat)}
                title="在地图查看该站位置"
              >
                <span className="basket-item-name">{place.name}</span>
              </button>
            ) : (
              <div className="route-grow">
                <div className="basket-item-name">{place.name}</div>
                {deleted && (
                  <span className="route-deleted-note">
                    <AlertTriangle size={12} strokeWidth={2} />
                    <span>已删除 · 算路时跳过</span>
                  </span>
                )}
              </div>
            )}

            <div className="route-stop-actions">
              <button
                type="button"
                className="ya-icon-btn compact"
                aria-label={`替换「${place.name}」`}
                title="替换为其他地点"
                onClick={() => onReplace(index)}
              >
                <Pencil size={14} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="ya-icon-btn compact"
                aria-label={`移除「${place.name}」`}
                title="从路线移除"
                onClick={() => onRemove(index)}
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}
