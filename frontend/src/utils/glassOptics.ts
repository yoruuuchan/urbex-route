import type { Transition } from 'motion/react';

export type GlassTier = 'dew' | 'prism' | 'veil';
export type GlassTheme = 'nocturne' | 'daylight';

export interface GlassTierSpec {
  blurPx: number;
  refraction: number;
  dispersion: number;
  tintAlpha: number;
  bevelDepth: number;
  specular: number;
}

/**
 * Authoritative GLASS Design System optical tiers.
 * Source of truth: D:\DESIGN\GLASS Design System\tokens\optics.json & web\optics.ts
 */
export const GLASS_TIERS: Record<GlassTier, GlassTierSpec> = {
  /** Everyday clear optical glass: 0px blur, 85% refraction, 65% dispersion, 5% tint, 72% bevel */
  dew: {
    blurPx: 0,
    refraction: 0.85,
    dispersion: 0.65,
    tintAlpha: 0.05,
    bevelDepth: 0.72,
    specular: 1.15,
  },
  /** Pure high-refraction crystal: 0px blur, 100% refraction, 100% dispersion, 0% tint, 92% bevel */
  prism: {
    blurPx: 0,
    refraction: 1.0,
    dispersion: 1.0,
    tintAlpha: 0.0,
    bevelDepth: 0.92,
    specular: 1.32,
  },
  /** Dense-text legibility guardrail: 4px light veil, 18% tint, gentle edge refraction */
  veil: {
    blurPx: 4,
    refraction: 0.55,
    dispersion: 0.2,
    tintAlpha: 0.18,
    bevelDepth: 0.42,
    specular: 0.9,
  },
};

/** Apple-crisp, interruptible spring used across tabs, pills, toasts, and list FLIP transitions. */
export const GLASS_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 28,
  mass: 0.85,
};

/** Tactile tap-squash return spring for interactive glass controls. */
export const GLASS_TAP_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 22,
  mass: 0.75,
};

/** Physical droplet press-squash proportions. */
export const GLASS_PRESS_SQUASH = {
  scaleX: 1.07,
  scaleY: 0.91,
} as const;

/** Desktop fine-pointer magnetic attraction parameters. */
export const GLASS_MAGNETIC = {
  intensity: 0.42,
  range: 120,
} as const;

/** Overdrag rubber-band resistance factor past bounds (no forced corner snapping). */
export const GLASS_DRAG_RUBBER_BAND = 0.32;

/**
 * Asymptotic rubber-band dampening past drag bounds.
 * Initial slope equals GLASS_DRAG_RUBBER_BAND (0.32) and smoothly approaches `limit`.
 */
export function applyRubberBand(overshoot: number, limit = 16): number {
  if (overshoot === 0) return 0;
  const scaled = Math.abs(overshoot) * GLASS_DRAG_RUBBER_BAND;
  return Math.sign(overshoot) * ((scaled * limit) / (scaled + limit));
}

export function mapAppThemeToGlass(theme: 'akari' | 'yoru'): GlassTheme {
  return theme === 'yoru' ? 'nocturne' : 'daylight';
}
