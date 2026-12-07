const GLASS_SELECTOR = [
  '.ctrl-pill',
  '.mobile-basket-pill',
  '.map-ctrl-btn',
  '.ya-btn-primary',
  '.ya-btn-secondary',
  '.ya-btn-danger',
  '.ya-seg-btn.active',
  '.theme-opt.active',
  '.ya-chip.selected',
  '.trip-check-btn',
  '.interactive-pill',
].join(',');

/**
 * Lightweight delegated pointer catchlight for liquid-glass buttons and options.
 * Updates CSS custom properties (--lg-x / --lg-y) only on the hovered control,
 * avoiding WebGL context overhead and keeping Amap 2.0 pan/zoom at full speed.
 */
export function initLiquidGlassPointer(): void {
  if (typeof window === 'undefined') return;
  const finePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (!finePointer || reducedMotion) return;

  let activeEl: HTMLElement | null = null;

  const clearActive = () => {
    if (!activeEl) return;
    activeEl.style.removeProperty('--lg-x');
    activeEl.style.removeProperty('--lg-y');
    activeEl.style.removeProperty('--lg-glow');
    activeEl = null;
  };

  window.addEventListener(
    'pointermove',
    (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(GLASS_SELECTOR) : null;
      if (target !== activeEl) {
        clearActive();
        activeEl = target;
      }
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const xPct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
      target.style.setProperty('--lg-x', `${xPct.toFixed(1)}%`);
      target.style.setProperty('--lg-y', `${yPct.toFixed(1)}%`);
      target.style.setProperty('--lg-glow', '1');
    },
    { passive: true },
  );

  window.addEventListener('pointerleave', clearActive, { passive: true });
  window.addEventListener('blur', clearActive, { passive: true });
}
