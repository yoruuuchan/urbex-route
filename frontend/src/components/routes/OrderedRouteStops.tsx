import { useRef } from 'react';
import { GripVertical, Pencil, X } from 'lucide-react';
import type { RouteLocation } from '../../api/types';

interface Props {
  places: RouteLocation[];
  onMove: (from: number, to: number) => void;
  onReplace: (index: number) => void;
  onRemove: (index: number) => void;
}

export function OrderedRouteStops({ places, onMove, onReplace, onRemove }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<{ index: number; pointer: number } | null>(null);

  return (
    <ol className="basket-list ya-sunken route-stops" ref={list}
      onPointerMove={(event) => {
        const held = drag.current;
        if (!held || held.pointer !== event.pointerId) return;
        const target = document.elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>('[data-route-index]');
        if (!target || !list.current?.contains(target)) return;
        const index = Number(target.dataset.routeIndex);
        if (index === held.index) return;
        onMove(held.index, index);
        held.index = index;
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onLostPointerCapture={() => { drag.current = null; }}
    >
      {places.map((place, index) => (
        <li className="basket-item route-stop" data-route-index={index}
          key={place.endpoint.kind === 'place' ? place.endpoint.placeId : index}>
          <button type="button" className="ya-icon-btn route-grip"
            aria-label={`调整「${place.name}」的顺序`}
            title="拖动或使用上下方向键调整顺序"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              drag.current = { index, pointer: event.pointerId };
              list.current?.setPointerCapture(event.pointerId);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              const next = index + (event.key === 'ArrowUp' ? -1 : 1);
              if (next >= 0 && next < places.length) {
                event.preventDefault();
                onMove(index, next);
              }
            }}>
            <GripVertical size={17} strokeWidth={1.75} />
          </button>
          <span className="basket-index ya-mono">{index + 1}</span>
          <div className="route-grow">
            <div className="basket-item-name">{place.name}</div>
            {!place.amapCoordinate && <span className="route-muted">已删除 · 算路时跳过</span>}
          </div>
          <button type="button" className="ya-icon-btn" aria-label={`替换「${place.name}」`} onClick={() => onReplace(index)}>
            <Pencil size={15} strokeWidth={1.75} />
          </button>
          <button type="button" className="ya-icon-btn" aria-label={`移除「${place.name}」`} onClick={() => onRemove(index)}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </li>
      ))}
    </ol>
  );
}
