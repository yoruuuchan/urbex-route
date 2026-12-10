import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, GripVertical, Minus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { PlaceSummary, RouteLocation } from '../../api/types';
import { GLASS_SPRING } from '../../utils/glassOptics';
import { GlassMenu } from '../glass/GlassMenu';

interface Props {
  places: RouteLocation[];
  placeMetaById?: Map<string, PlaceSummary>;
  reordering?: boolean;
  onMove: (from: number, to: number) => void;
  onReplace: (index: number) => void;
  onRemove: (index: number) => void;
  onFocusCoordinate?: (lng: number, lat: number) => void;
}

export function OrderedRouteStops({
  places,
  placeMetaById,
  reordering = false,
  onMove,
  onReplace,
  onRemove,
  onFocusCoordinate,
}: Props) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<{ index: number; pointer: number } | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  useEffect(() => {
    if (reordering) setOpenMenuKey(null);
  }, [reordering]);

  useEffect(() => {
    if (!openMenuKey) return;
    const onDocPointer = (e: PointerEvent) => {
      if (e.target instanceof Element && !e.target.closest('.am-more-wrap')) {
        setOpenMenuKey(null);
      }
    };
    document.addEventListener('pointerdown', onDocPointer);
    return () => document.removeEventListener('pointerdown', onDocPointer);
  }, [openMenuKey]);

  const stopDragging = () => {
    drag.current = null;
    setDraggingIndex(null);
  };

  return (
    <ol
      className={`am-route-stops-list ${reordering ? 'is-reordering' : ''}`}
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
      }}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onLostPointerCapture={stopDragging}
    >
      {places.map((place, index) => {
        const deleted = !place.amapCoordinate;
        const isDragging = draggingIndex === index;
        const placeId = place.endpoint.kind === 'place' ? place.endpoint.placeId : null;
        const meta = placeId ? placeMetaById?.get(placeId) : undefined;
        const subtitle = deleted
          ? '已删除 · 算路时自动跳过'
          : [meta?.category, meta?.address].filter(Boolean).join(' · ') || '途经地点';
        const rowKey = placeId ?? `${place.name}-${index}`;
        const menuOpen = openMenuKey === rowKey;

        return (
          <motion.li
            layout="position"
            animate={
              isDragging
                ? { scale: 1.02, y: -2, zIndex: 12 }
                : { scale: 1, y: 0, zIndex: 1 }
            }
            transition={{ layout: GLASS_SPRING, scale: GLASS_SPRING, y: GLASS_SPRING }}
            className={`am-route-stop-row ${isDragging ? 'dragging' : ''} ${deleted ? 'deleted' : ''}`}
            data-route-index={index}
            key={rowKey}
          >
            {reordering && (
              <button
                type="button"
                className="am-route-minus-btn"
                aria-label={`移除「${place.name}」`}
                onClick={() => onRemove(index)}
              >
                <Minus size={13} strokeWidth={2.8} />
              </button>
            )}

            <span className={`am-route-node-dot step ya-mono ${deleted ? 'deleted' : ''}`}>
              {index + 1}
            </span>

            {place.amapCoordinate && onFocusCoordinate && !reordering ? (
              <button
                type="button"
                className="am-route-stop-main"
                onClick={() => {
                  setOpenMenuKey(null);
                  onFocusCoordinate(place.amapCoordinate!.lng, place.amapCoordinate!.lat);
                }}
                title="在地图查看该站位置"
              >
                <span className="am-route-row-title">{place.name}</span>
                <span className="am-route-row-sub">{subtitle}</span>
              </button>
            ) : (
              <div className="am-route-stop-main static">
                <span className="am-route-row-title">{place.name}</span>
                <span className={`am-route-row-sub ${deleted ? 'warn' : ''}`}>
                  {deleted && <AlertTriangle size={12} strokeWidth={2} />}
                  <span>{subtitle}</span>
                </span>
              </div>
            )}

            {reordering ? (
              <button
                type="button"
                className="am-route-grip-btn"
                aria-label={`拖动调整「${place.name}」的顺序`}
                title="拖动或使用上下方向键调整顺序"
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  drag.current = { index, pointer: event.pointerId };
                  setDraggingIndex(index);
                  try {
                    list.current?.setPointerCapture(event.pointerId);
                  } catch {
                    // ignore if pointer capture unavailable
                  }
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
                <GripVertical size={18} strokeWidth={2} />
              </button>
            ) : (
              <div className="am-more-wrap">
                <button
                  type="button"
                  className="am-row-more-btn"
                  aria-label={`更多操作：${place.name}`}
                  aria-expanded={menuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuKey(menuOpen ? null : rowKey);
                  }}
                >
                  <MoreHorizontal size={19} strokeWidth={2.2} />
                </button>
                <GlassMenu open={menuOpen} className="am-popover-menu">
                  <button
                    type="button"
                    className="am-popover-item"
                    onClick={() => {
                      setOpenMenuKey(null);
                      onReplace(index);
                    }}
                  >
                    <Pencil size={15} strokeWidth={2} />
                    <span>替换地点</span>
                  </button>
                  <button
                    type="button"
                    className="am-popover-item danger"
                    onClick={() => {
                      setOpenMenuKey(null);
                      onRemove(index);
                    }}
                  >
                    <Trash2 size={15} strokeWidth={2} />
                    <span>移出路线</span>
                  </button>
                </GlassMenu>
              </div>
            )}
          </motion.li>
        );
      })}
    </ol>
  );
}
