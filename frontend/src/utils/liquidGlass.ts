const GLASS_SELECTOR = [
  '.ctrl-pill',
  '.mobile-basket-pill',
  '.map-ctrl-btn',
  '.map-zoom-group',
  '.ya-btn-primary',
  '.ya-btn-secondary',
  '.ya-btn-danger',
  '.ya-chip',
  '.trip-check-btn',
  '.interactive-pill',
  '.ya-segmented',
].join(',');

/**
 * Lightweight delegated interaction layer for Apple-inspired Liquid Glass controls.
 * - Tracks pointer position (--lg-x, --lg-y) and rim highlight angle (--lg-angle) on hover
 * - Fires a brief diagonal glass sheen flash (.lg-flash) & tactile press state on pointerdown
 * Uses pure GPU CSS variables — zero WebGL conflicts and 60fps over live Amap 2.0.
 */
export function initLiquidGlassPointer(): void {
  if (typeof window === 'undefined') return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reducedMotion) return;

  const finePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
  let activeEl: HTMLElement | null = null;

  const clearActive = () => {
    if (!activeEl) return;
    activeEl.style.removeProperty('--lg-x');
    activeEl.style.removeProperty('--lg-y');
    activeEl.style.removeProperty('--lg-glow');
    activeEl.style.removeProperty('--lg-angle');
    activeEl = null;
  };

  if (finePointer) {
    window.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
        const target =
          event.target instanceof Element ? event.target.closest<HTMLElement>(GLASS_SELECTOR) : null;
        if (target !== activeEl) {
          clearActive();
          activeEl = target;
        }
        if (!target) return;
        const rect = target.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const relX = (event.clientX - rect.left) / rect.width;
        const relY = (event.clientY - rect.top) / rect.height;
        const xPct = Math.max(0, Math.min(100, relX * 100));
        const yPct = Math.max(0, Math.min(100, relY * 100));
        const angleDeg = (Math.atan2(relY - 0.5, relX - 0.5) * 180) / Math.PI + 90;

        target.style.setProperty('--lg-x', `${xPct.toFixed(1)}%`);
        target.style.setProperty('--lg-y', `${yPct.toFixed(1)}%`);
        target.style.setProperty('--lg-angle', `${angleDeg.toFixed(1)}deg`);
        target.style.setProperty('--lg-glow', '1');
      },
      { passive: true },
    );

    window.addEventListener('pointerleave', clearActive, { passive: true });
    window.addEventListener('blur', clearActive, { passive: true });
  }

  // Tactile specular glint flash on click/tap (works on both desktop and mobile)
  window.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>(GLASS_SELECTOR) : null;
      if (!target || target.matches(':disabled')) return;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const xPct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
        const yPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--lg-x', `${xPct.toFixed(1)}%`);
        target.style.setProperty('--lg-y', `${yPct.toFixed(1)}%`);
      }
      target.classList.remove('lg-flash');
      // Force restart animation cleanly
      void target.offsetWidth;
      target.classList.add('lg-flash');
      window.setTimeout(() => target.classList.remove('lg-flash'), 480);
    },
    { passive: true },
  );
}
