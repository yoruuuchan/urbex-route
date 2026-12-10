import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { glassHaptics } from '../utils/glassHaptics';
import { applyRubberBand } from '../utils/glassOptics';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

interface LiquidSegmentedProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  roleMode?: 'group' | 'tablist';
  className?: string;
  disabled?: boolean;
}

interface SlotRect {
  left: number;
  width: number;
}

/**
 * GLASS prism tactile segmented control:
 * - Click any option for spring-glide + mid-flight droplet swell
 * - Press & drag the crystal lens directly across options with 1:1 tracking,
 *   velocity stretch, GLASS rubber-band (0.32) edge resistance, and spring snap
 * - Immediately re-measures on breakpoint/viewport resize without width lag
 */
export function LiquidSegmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  roleMode = 'group',
  className = '',
  disabled = false,
}: LiquidSegmentedProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const slotsRef = useRef<SlotRect[]>([]);
  const prevValueRef = useRef<T>(value);
  const glideTimerRef = useRef<number | null>(null);

  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 4,
    width: 0,
    ready: false,
  });
  const [gliding, setGliding] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const resizeRafRef = useRef<number | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    left: number;
    width: number;
    scaleX: number;
    scaleY: number;
    hoverIndex: number;
  } | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    lastX: number;
    startLeft: number;
    grabOffset: number;
    moved: boolean;
    hoverIndex: number;
    wallHit: boolean;
  } | null>(null);

  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );

  const measure = () => {
    const slots = options.map((_, i) => {
      const btn = btnRefs.current[i];
      return {
        left: btn?.offsetLeft ?? 4,
        width: btn?.offsetWidth ?? 0,
      };
    });
    slotsRef.current = slots;
    const active = slots[activeIndex];
    if (!active || active.width <= 0) return;
    setThumb({
      left: active.left,
      width: active.width,
      ready: true,
    });
  };

  const triggerGlide = () => {
    setGliding(true);
    if (glideTimerRef.current !== null) window.clearTimeout(glideTimerRef.current);
    glideTimerRef.current = window.setTimeout(() => {
      setGliding(false);
      glideTimerRef.current = null;
    }, 300);
  };

  useLayoutEffect(() => {
    measure();
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      triggerGlide();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, options.length, value]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const handleInstantRemeasure = () => {
      setResizing(true);
      measure();
      if (resizeRafRef.current !== null) window.cancelAnimationFrame(resizeRafRef.current);
      resizeRafRef.current = window.requestAnimationFrame(() => {
        measure();
        setResizing(false);
        resizeRafRef.current = null;
      });
    };

    const observer = new ResizeObserver(handleInstantRemeasure);
    observer.observe(track);
    for (const btn of btnRefs.current) {
      if (btn) observer.observe(btn);
    }

    window.addEventListener('resize', handleInstantRemeasure, { passive: true });
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener('resize', handleInstantRemeasure);
      if (resizeRafRef.current !== null) window.cancelAnimationFrame(resizeRafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, options.length]);

  useEffect(() => {
    return () => {
      if (glideTimerRef.current !== null) {
        window.clearTimeout(glideTimerRef.current);
        glideTimerRef.current = null;
      }
    };
  }, []);

  const findNearestEnabledSlot = (centerX: number): number => {
    const slots = slotsRef.current;
    let bestIdx = activeIndex;
    let bestDist = Infinity;
    for (let i = 0; i < slots.length; i += 1) {
      if (options[i]?.disabled) continue;
      const slotCenter = slots[i].left + slots[i].width / 2;
      const dist = Math.abs(centerX - slotCenter);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !event.isPrimary || event.button !== 0) return;
    const track = trackRef.current;
    const slots = slotsRef.current;
    if (!track || slots.length === 0) return;
    const rect = track.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const currentSlot = slots[activeIndex];
    if (!currentSlot) return;

    const insideThumb =
      localX >= currentSlot.left && localX <= currentSlot.left + currentSlot.width;
    const grabOffset = insideThumb ? localX - currentSlot.left : currentSlot.width / 2;

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      startLeft: currentSlot.left,
      grabOffset,
      moved: false,
      hoverIndex: activeIndex,
      wallHit: false,
    };
    setPressing(true);
    try {
      track.setPointerCapture(event.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const track = trackRef.current;
    const slots = slotsRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !track || slots.length === 0) return;

    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 5) return;

    drag.moved = true;
    setDragging(true);

    const rect = track.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const minLeft = slots[0].left;
    const lastSlot = slots[slots.length - 1];
    const maxLeft = lastSlot.left;

    const rawLeft = localX - drag.grabOffset;
    let clampedLeft = rawLeft;
    let overshoot = 0;
    if (rawLeft < minLeft) {
      overshoot = rawLeft - minLeft;
      clampedLeft = minLeft + applyRubberBand(overshoot, 15);
    } else if (rawLeft > maxLeft) {
      overshoot = rawLeft - maxLeft;
      clampedLeft = maxLeft + applyRubberBand(overshoot, 15);
    }

    const vx = event.clientX - drag.lastX;
    drag.lastX = event.clientX;

    const activeWidth = slots[activeIndex]?.width ?? thumb.width;
    const nearestIdx = findNearestEnabledSlot(clampedLeft + activeWidth / 2);
    if (nearestIdx !== drag.hoverIndex) {
      drag.hoverIndex = nearestIdx;
      glassHaptics.selection({ frequent: true });
    }
    if (Math.abs(overshoot) > 10 && !drag.wallHit) {
      drag.wallHit = true;
      glassHaptics.selection();
    } else if (overshoot === 0 && drag.wallHit) {
      drag.wallHit = false;
    }
    const targetWidth = slots[nearestIdx]?.width ?? activeWidth;

    const velocityStretch = Math.min(0.11, Math.abs(vx) * 0.0045);
    const edgeCompress = Math.min(0.06, Math.abs(overshoot) * 0.0022);
    const scaleX = 1.02 + velocityStretch - edgeCompress;
    const scaleY = 1.07 - velocityStretch * 0.35 + edgeCompress * 0.5;

    setDragVisual({
      left: clampedLeft,
      width: targetWidth,
      scaleX,
      scaleY,
      hoverIndex: nearestIdx,
    });
  };

  const finishPointer = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    const track = trackRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    if (track?.hasPointerCapture?.(event.pointerId)) {
      try {
        track.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    }

    const wasDragging = drag.moved;
    const targetIdx = drag.hoverIndex;

    setPressing(false);
    setDragging(false);
    setDragVisual(null);

    if (cancelled) return;

    if (wasDragging) {
      const chosen = options[targetIdx];
      triggerGlide();
      if (chosen && !chosen.disabled && chosen.value !== value) {
        onChange(chosen.value);
      }
      return;
    }

    // Crisp tap/click fallback (in case pointerCapture intercepted native button click)
    if (track) {
      const rect = track.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const clickedIdx = findNearestEnabledSlot(localX);
      const chosen = options[clickedIdx];
      if (chosen && !chosen.disabled && chosen.value !== value) {
        glassHaptics.selection();
        onChange(chosen.value);
      }
    }
  };

  const displayedLeft = dragVisual ? dragVisual.left : thumb.left;
  const displayedWidth = dragVisual ? dragVisual.width : thumb.width;
  const highlightedIndex = dragVisual ? dragVisual.hoverIndex : activeIndex;

  const thumbTransform = dragVisual
    ? `translate3d(${displayedLeft}px, 0, 0) scale(${dragVisual.scaleX.toFixed(3)}, ${dragVisual.scaleY.toFixed(3)})`
    : `translate3d(${displayedLeft}px, 0, 0)${pressing ? ' scale(1.03, 1.06)' : ''}`;

  return (
    <div
      ref={trackRef}
      className={`ya-segmented ${dragging ? 'is-dragging' : ''} ${pressing ? 'is-pressing' : ''} ${className}`.trim()}
      role={roleMode}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
    >
      <span
        data-glass-tier="prism"
        className={`ya-seg-thumb ${thumb.ready ? 'ready' : ''} ${resizing ? 'resizing' : ''} ${gliding ? 'gliding' : ''} ${dragging ? 'dragging' : ''} ${pressing ? 'pressing' : ''}`}
        style={{
          width: displayedWidth > 0 ? `${displayedWidth}px` : undefined,
          transform: thumbTransform,
        }}
        aria-hidden="true"
      />
      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        const isHighlighted = idx === highlightedIndex;
        const isDisabled = disabled || opt.disabled;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={roleMode === 'tablist' ? 'tab' : undefined}
            aria-selected={roleMode === 'tablist' ? isActive : undefined}
            aria-pressed={roleMode === 'group' ? isActive : undefined}
            className={`ya-seg-btn ${isHighlighted ? 'active' : ''}`}
            disabled={isDisabled}
            onClick={() => {
              // Keyboard / assistive activation support
              if (!isDisabled && opt.value !== value) {
                glassHaptics.selection();
                onChange(opt.value);
              }
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
