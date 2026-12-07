import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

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

/**
 * Tactile segmented control with a physically sliding translucent glass lens thumb.
 * Glides with spring overshoot and subtly swells mid-flight like a liquid droplet.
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
  const prevValueRef = useRef<T>(value);
  const glideTimerRef = useRef<number | null>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 4,
    width: 0,
    ready: false,
  });
  const [gliding, setGliding] = useState(false);

  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );

  const measure = () => {
    const btn = btnRefs.current[activeIndex];
    if (!btn) return;
    setThumb({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setGliding(true);
      if (glideTimerRef.current !== null) window.clearTimeout(glideTimerRef.current);
      glideTimerRef.current = window.setTimeout(() => {
        setGliding(false);
        glideTimerRef.current = null;
      }, 280);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, options.length, value]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => {
      observer.disconnect();
      if (glideTimerRef.current !== null) window.clearTimeout(glideTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, options.length]);

  return (
    <div
      ref={trackRef}
      className={`ya-segmented ${className}`.trim()}
      role={roleMode}
      aria-label={ariaLabel}
    >
      <span
        className={`ya-seg-thumb ${thumb.ready ? 'ready' : ''} ${gliding ? 'gliding' : ''}`}
        style={{
          width: thumb.width > 0 ? `${thumb.width}px` : undefined,
          transform: `translate3d(${thumb.left}px, 0, 0)`,
        }}
        aria-hidden="true"
      />
      {options.map((opt, idx) => {
        const isActive = opt.value === value;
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
            className={`ya-seg-btn ${isActive ? 'active' : ''}`}
            disabled={isDisabled}
            onClick={() => {
              if (!isDisabled && opt.value !== value) onChange(opt.value);
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
