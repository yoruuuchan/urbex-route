const INTERACTIVE_SELECTOR = [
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

/** Elements that receive live crystal-clear Snell bevel refraction lenses */
const REFRACT_SELECTOR = [
  '.ctrl-pill',
  '.mobile-basket-pill',
  '.map-ctrl-btn',
  '.map-zoom-group',
  '.search-shell',
  '.map-mode-pill',
  '.map-pick-banner',
  '.ya-seg-thumb',
  '.ya-btn-secondary',
  '.trip-check-btn',
].join(',');

const SVG_NS = 'http://www.w3.org/2000/svg';

function isChromiumEngine(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /(Chrome|Chromium|Edg)\//.test(ua) && !/Firefox\//.test(ua);
}

/** Signed distance to a rounded box centered at (0,0) with half-extents (bx, by) and radius r. */
function sdRoundedBox(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

interface LensFilterSpec {
  id: string;
}

const filterCache = new Map<string, LensFilterSpec>();
let defsRoot: SVGDefsElement | null = null;

function ensureDefs(): SVGDefsElement {
  if (defsRoot && document.body.contains(defsRoot)) return defsRoot;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('id', 'ya-liquid-refract-svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'fixed';
  svg.style.width = '0';
  svg.style.height = '0';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'hidden';
  const defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  defsRoot = defs;
  return defs;
}

/**
 * Generates an exact convex-bevel Snell's law displacement map + Fresnel rim specular overlay
 * for a rounded-rect glass lens of size (w, h) with corner radius r.
 * Center pixels stay neutral (R=128, G=128) => 100% crystal-clear transparent center.
 * Perimeter bevel bends incoming backdrop rays inward with subtle chromatic dispersion.
 */
function getOrCreateRefractFilter(
  rawW: number,
  rawH: number,
  rawR: number,
  bevelPx: number,
  scalePx: number,
): string {
  const w = Math.max(24, Math.round(rawW / 2) * 2);
  const h = Math.max(20, Math.round(rawH / 2) * 2);
  const r = Math.min(Math.round(rawR), Math.floor(Math.min(w, h) / 2));
  const bevel = Math.max(6, Math.min(bevelPx, Math.floor(Math.min(w, h) * 0.38)));
  const key = `${w}x${h}r${r}b${bevel}s${scalePx}`;
  const cached = filterCache.get(key);
  if (cached) return cached.id;

  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = w;
  dispCanvas.height = h;
  const dispCtx = dispCanvas.getContext('2d');

  const specCanvas = document.createElement('canvas');
  specCanvas.width = w;
  specCanvas.height = h;
  const specCtx = specCanvas.getContext('2d');

  if (!dispCtx || !specCtx) return '';

  const dispImg = dispCtx.createImageData(w, h);
  const specImg = specCtx.createImageData(w, h);
  const dData = dispImg.data;
  const sData = specImg.data;

  const halfW = w / 2;
  const halfH = h / 2;
  const eps = 1.0;

  for (let y = 0; y < h; y += 1) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < w; x += 1) {
      const px = x + 0.5 - halfW;
      const idx = (y * w + x) * 4;
      const sd = sdRoundedBox(px, py, halfW, halfH, r);
      const inward = -sd;

      let rChan = 128;
      let gChan = 128;
      let specAlpha = 0;

      if (inward >= 0 && inward < bevel) {
        // Normalized 0 at outer glass border -> 1 at inner flat plateau
        const t = inward / bevel;
        // Compute outward unit normal from SDF gradient
        const gx =
          sdRoundedBox(px + eps, py, halfW, halfH, r) -
          sdRoundedBox(px - eps, py, halfW, halfH, r);
        const gy =
          sdRoundedBox(px, py + eps, halfW, halfH, r) -
          sdRoundedBox(px, py - eps, halfW, halfH, r);
        const gLen = Math.hypot(gx, gy) || 1;
        const nx = gx / gLen;
        const ny = gy / gLen;

        // Smooth convex glass droplet bevel slope (peaks near edge, smoothly decays to 0 at plateau)
        const u = 1 - t;
        const smooth = u * u * (3 - 2 * u);
        // Push rays inward along normal (liquid lens magnification & edge wrap)
        const mag = Math.pow(smooth, 1.35);
        rChan = Math.max(0, Math.min(255, Math.round(128 - nx * mag * 127)));
        gChan = Math.max(0, Math.min(255, Math.round(128 - ny * mag * 127)));

        // Razor-thin Fresnel rim glint on top-left & opposite bottom-right bounce
        if (inward < 4.5) {
          const rimFade = 1 - inward / 4.5;
          const topLeftLight = Math.max(0, -nx * 0.65 - ny * 0.76);
          const bottomRightBounce = Math.max(0, nx * 0.55 + ny * 0.83) * 0.42;
          const glint = Math.pow(topLeftLight, 1.8) + Math.pow(bottomRightBounce, 2.2);
          specAlpha = Math.min(0.62, rimFade * rimFade * (0.12 + glint * 0.65));
        }
      }

      dData[idx] = rChan;
      dData[idx + 1] = gChan;
      dData[idx + 2] = 128;
      dData[idx + 3] = 255;

      sData[idx] = 255;
      sData[idx + 1] = 255;
      sData[idx + 2] = 255;
      sData[idx + 3] = Math.round(specAlpha * 255);
    }
  }

  dispCtx.putImageData(dispImg, 0, 0);
  specCtx.putImageData(specImg, 0, 0);

  const dispUrl = dispCanvas.toDataURL('image/png');
  const specUrl = specCanvas.toDataURL('image/png');
  const id = `ya-lg-${key}`;
  const defs = ensureDefs();

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('x', '0%');
  filter.setAttribute('y', '0%');
  filter.setAttribute('width', '100%');
  filter.setAttribute('height', '100%');
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const mk = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    filter.appendChild(el);
  };

  // Displacement map image
  mk('feImage', {
    href: dispUrl,
    x: '0',
    y: '0',
    width: String(w),
    height: String(h),
    preserveAspectRatio: 'none',
    result: 'dispMap',
  });

  // RGB chromatic refraction along the curved bevel (zero shift in flat transparent center)
  mk('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'dispMap',
    scale: String((scalePx * 1.12).toFixed(1)),
    xChannelSelector: 'R',
    yChannelSelector: 'G',
    result: 'dispR',
  });
  mk('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'dispMap',
    scale: String(scalePx.toFixed(1)),
    xChannelSelector: 'R',
    yChannelSelector: 'G',
    result: 'dispG',
  });
  mk('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'dispMap',
    scale: String((scalePx * 0.88).toFixed(1)),
    xChannelSelector: 'R',
    yChannelSelector: 'G',
    result: 'dispB',
  });

  mk('feColorMatrix', {
    in: 'dispR',
    type: 'matrix',
    values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    result: 'rChan',
  });
  mk('feColorMatrix', {
    in: 'dispG',
    type: 'matrix',
    values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    result: 'gChan',
  });
  mk('feColorMatrix', {
    in: 'dispB',
    type: 'matrix',
    values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
    result: 'bChan',
  });

  mk('feBlend', { in: 'rChan', in2: 'gChan', mode: 'screen', result: 'rg' });
  mk('feBlend', { in: 'rg', in2: 'bChan', mode: 'screen', result: 'chromatic' });

  // Sub-pixel optical clarity polish (NOT foggy frost!)
  mk('feGaussianBlur', { in: 'chromatic', stdDeviation: '0.45', result: 'clearLens' });

  // Crisp Fresnel bevel rim highlight
  mk('feImage', {
    href: specUrl,
    x: '0',
    y: '0',
    width: String(w),
    height: String(h),
    preserveAspectRatio: 'none',
    result: 'fresnelRim',
  });
  mk('feBlend', { in: 'clearLens', in2: 'fresnelRim', mode: 'screen' });

  defs.appendChild(filter);
  filterCache.set(key, { id });
  return id;
}

function applyRefractionToElement(el: HTMLElement): void {
  const rect = el.getBoundingClientRect();
  if (rect.width < 22 || rect.height < 18) return;
  const style = window.getComputedStyle(el);
  const parsedR = parseFloat(style.borderTopLeftRadius) || 12;
  const radius = Math.min(parsedR, Math.min(rect.width, rect.height) / 2);

  // Segmented lens thumbs & smaller controls get tighter bevel; floating map pills get fuller lens bevel
  const isThumb = el.classList.contains('ya-seg-thumb');
  const isCompact = el.classList.contains('map-mode-pill') || el.classList.contains('trip-check-btn');
  const bevelPx = isThumb ? 10 : isCompact ? 8 : 13;
  const scalePx = isThumb ? 14 : isCompact ? 11 : 19;

  const filterId = getOrCreateRefractFilter(rect.width, rect.height, radius, bevelPx, scalePx);
  if (!filterId) return;

  const nextVal = `url(#${filterId}) saturate(165%) contrast(1.03)`;
  if (el.dataset.lgFilter !== filterId) {
    el.dataset.lgFilter = filterId;
    el.style.backdropFilter = nextVal;
    el.style.setProperty('-webkit-backdrop-filter', nextVal);
  }
}

/**
 * Initializes the crystal-clear Liquid Glass optical engine:
 * 1. On Chromium: attaches live Snell-bevel + chromatic SVG backdrop refraction lenses to
 *    floating map buttons, sliding segmented lenses, and glass controls (zero fog center!).
 * 2. On all browsers: tracks pointer catchlight angle (--lg-x/--lg-y/--lg-angle) and tactile
 *    press glint flash (.lg-flash).
 */
export function initLiquidGlassPointer(): void {
  if (typeof window === 'undefined') return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const enableRefract = isChromiumEngine() && !reducedMotion;

  if (enableRefract) {
    const tracked = new WeakSet<HTMLElement>();
    let pending = false;

    const resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement) {
          applyRefractionToElement(entry.target);
        }
      }
    });

    const scan = () => {
      pending = false;
      const nodes = document.querySelectorAll<HTMLElement>(REFRACT_SELECTOR);
      nodes.forEach((node) => {
        if (!tracked.has(node)) {
          tracked.add(node);
          resizeObs.observe(node);
        }
        applyRefractionToElement(node);
      });
    };

    const scheduleScan = () => {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(scan);
    };

    const mutObs = new MutationObserver(scheduleScan);
    mutObs.observe(document.documentElement, { childList: true, subtree: true });
    scheduleScan();
  }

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
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(INTERACTIVE_SELECTOR)
            : null;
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

  // Tactile specular glint flash on click/tap (desktop & mobile)
  window.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(INTERACTIVE_SELECTOR)
          : null;
      if (!target || target.matches(':disabled')) return;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const xPct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
        const yPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--lg-x', `${xPct.toFixed(1)}%`);
        target.style.setProperty('--lg-y', `${yPct.toFixed(1)}%`);
      }
      target.classList.remove('lg-flash');
      void target.offsetWidth;
      target.classList.add('lg-flash');
      window.setTimeout(() => target.classList.remove('lg-flash'), 460);
    },
    { passive: true },
  );
}
